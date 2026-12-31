import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AddressInfo } from 'node:net';

import {
  LiteAnimeClient,
  LiteAnimeError,
  validateResolvedRecord,
  isSyntheticSample,
  parseRetryAfterMs,
  loadOfflineSnapshotAPI,
  dryRunMigrateProgress,
  rollbackProgressMigration,
  reconcileWatchProgress,
  redactSecrets,
  translateFromResolved,
  normalizeLiteAnimeBlogsPayload,
  isSafePublicHttpsUrl,
  type LiteAnimeResolvedRecord,
} from '../server/liteanime.ts';
import {
  LITEANIME_EXPECTED_AUTH_ORIGIN,
  buildLiteAnimeAuthorizationUrl,
  createOAuthState,
  consumeOAuthState,
  consumeAuthorizationCode,
  clearUsedAuthorizationCodesForTest,
  generatePkcePair,
  createRateLimiter,
  isAllowedRequestOrigin,
  isExactRedirectUriMatch,
  getExpectedOrigin,
  saveSessionToken,
  getSessionToken,
  deleteSessionToken,
  validateLiteAnimeAuthBaseUrl,
} from '../server/oauthHelpers.ts';
import { createApp } from '../server/app.ts';

function startMockUpstream(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

describe('LiteAnime validation & redaction', () => {
  it('accepts a valid Cowboy Bebop resolution and translates locally', () => {
    const raw = {
      id: '00',
      title: 'Cowboy Bebop',
      mal: 1,
      anilist: 1,
      tmdb: 30991,
      anidb: 23,
      season: 0,
      sample: false,
      tmdbMappings: [{ id: 30991, kind: 'tv', season: 1, offset: 0 }],
    };
    const validated = validateResolvedRecord(raw);
    assert.equal(validated.id, '00');
    assert.equal(validated.title, 'Cowboy Bebop');
    assert.equal(validated.mal, 1);
    assert.equal(validated.anilist, 1);
    assert.equal(validated.tmdb, 30991);

    assert.equal(translateFromResolved(validated, 'mal', 'id'), 1);
    assert.equal(translateFromResolved(validated, 'anilist', 'id'), 1);
    assert.equal(translateFromResolved(validated, 'tmdb', 'id'), 30991);
    assert.equal(translateFromResolved(validated, 'lite', 'text'), '00');
  });

  it('rejects missing IDs and distinguishes missing mappings from outages', () => {
    const partial = validateResolvedRecord({
      id: '01',
      title: 'Partial Anime',
      mal: 55,
      anilist: null,
      tmdb: 0,
    });
    assert.equal(partial.mal, 55);
    assert.equal(partial.anilist, null);
    assert.equal(partial.tmdb, null);

    assert.throws(
      () => translateFromResolved(partial, 'tmdb', 'id'),
      (err: unknown) => err instanceof LiteAnimeError && err.kind === 'MISSING_MAPPING',
    );
    assert.throws(
      () => translateFromResolved(partial, 'anilist', 'id'),
      (err: unknown) => err instanceof LiteAnimeError && err.kind === 'MISSING_MAPPING',
    );
  });

  it('rejects malformed records and synthetic sample entries (6£ / 6£2)', () => {
    assert.equal(isSyntheticSample({ id: '6£', base: 1598 }), true);
    assert.equal(isSyntheticSample({ id: '6£2', base: 1598 }), true);
    assert.equal(isSyntheticSample({ id: '00', base: 0, sample: true }), true);
    assert.equal(isSyntheticSample({ id: '00', base: 0, sample: false }), false);

    assert.throws(
      () =>
        validateResolvedRecord({
          id: '6£',
          title: 'LiteAnime example show',
          mal: 900001,
          anilist: 900011,
          tmdb: 900021,
          sample: true,
        }),
      (err: unknown) => err instanceof LiteAnimeError && err.kind === 'SYNTHETIC_SAMPLE',
    );

    assert.throws(
      () => validateResolvedRecord({ id: 'INVALID_ID_LONG', title: 'Bad', mal: 1, anilist: 1, tmdb: 1 }),
      (err: unknown) => err instanceof LiteAnimeError && err.kind === 'MALFORMED_RESPONSE',
    );

    assert.throws(
      () => validateResolvedRecord({ id: '00', title: '', mal: 1, anilist: 1, tmdb: 1 }),
      (err: unknown) => err instanceof LiteAnimeError && err.kind === 'MALFORMED_RESPONSE',
    );

    assert.throws(
      () => validateResolvedRecord({ id: '00', title: 'Bad ID', mal: -5, anilist: 1, tmdb: 1 }),
      (err: unknown) => err instanceof LiteAnimeError && err.kind === 'MALFORMED_RESPONSE',
    );

    assert.throws(
      () => validateResolvedRecord({ id: '00', title: 'Float ID', mal: 1.5, anilist: 1, tmdb: 1 }),
      (err: unknown) => err instanceof LiteAnimeError && err.kind === 'MALFORMED_RESPONSE',
    );

    assert.throws(
      () => validateResolvedRecord(null),
      (err: unknown) => err instanceof LiteAnimeError && err.kind === 'MALFORMED_RESPONSE',
    );
  });

  it('redacts credentials, tokens, cookies and PKCE verifiers from logs', () => {
    const raw =
      'Bearer super_secret_api_key code_verifier=abc123def456 access_token=tok_xyz client_secret=shhh';
    const safe = redactSecrets(raw, ['super_secret_api_key']);
    assert.ok(!safe.includes('super_secret_api_key'));
    assert.ok(!safe.includes('abc123def456'));
    assert.ok(!safe.includes('tok_xyz'));
    assert.ok(!safe.includes('shhh'));
    assert.ok(safe.includes('[REDACTED]'));
  });

  it('parses Retry-After seconds and HTTP dates cleanly', () => {
    const now = Date.UTC(2026, 11, 27, 0, 0, 0);
    assert.equal(parseRetryAfterMs('3', now), 3000);
    assert.equal(parseRetryAfterMs('0', now), 0);
    const futureDate = new Date(now + 5000).toUTCString();
    assert.equal(parseRetryAfterMs(futureDate, now), 5000);
    assert.equal(parseRetryAfterMs('not-a-date', now), null);
  });
});

describe('LiteAnime live HTTP client behavior', () => {
  it('sends Authorization Bearer and configured Origin on /api/resolve and caches for local translation', async () => {
    let calls = 0;
    let seenAuth = '';
    let seenOrigin = '';
    const upstream = await startMockUpstream((req, res) => {
      calls += 1;
      seenAuth = String(req.headers['authorization'] || '');
      seenOrigin = String(req.headers['origin'] || '');
      if (req.url?.startsWith('/api/resolve')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: '00',
            title: 'Cowboy Bebop',
            mal: 1,
            anilist: 1,
            tmdb: 30991,
            anidb: 23,
            sample: false,
          }),
        );
        return;
      }
      res.writeHead(404).end(JSON.stringify({ error: 'Not found' }));
    });

    try {
      const client = new LiteAnimeClient({
        apiKey: 'test_server_key_only',
        origin: 'https://larpanime.xyz',
        baseUrl: upstream.url,
        maxRetries: 1,
        baseBackoffMs: 5,
      });

      const resolved = await client.resolveByTitle('Cowboy Bebop');
      assert.equal(calls, 1);
      assert.equal(seenAuth, 'Bearer test_server_key_only');
      assert.equal(seenOrigin, 'https://larpanime.xyz');
      assert.equal(resolved.mal, 1);
      assert.equal(resolved.anilist, 1);
      assert.equal(resolved.tmdb, 30991);

      // Reuses cached resolution with zero extra upstream calls
      const cachedAgain = await client.resolveByTitle('Cowboy Bebop');
      assert.equal(calls, 1);
      assert.equal(client.translateCached(cachedAgain.id, 'tmdb', 'id'), 30991);
    } finally {
      await upstream.close();
    }
  });

  it('stops immediately without retry on 401 and 403', async () => {
    for (const status of [401, 403]) {
      let calls = 0;
      const upstream = await startMockUpstream((_req, res) => {
        calls += 1;
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Denied' }));
      });
      try {
        const client = new LiteAnimeClient({
          apiKey: 'bad_key',
          origin: 'https://larpanime.xyz',
          baseUrl: upstream.url,
          maxRetries: 3,
          baseBackoffMs: 5,
        });
        await assert.rejects(
          () => client.resolveByTitle('Cowboy Bebop'),
          (err: unknown) =>
            err instanceof LiteAnimeError &&
            err.kind === 'AUTH_ERROR' &&
            err.status === status,
        );
        assert.equal(calls, 1, `Expected single attempt on HTTP ${status}`);
      } finally {
        await upstream.close();
      }
    }
  });

  it('verifies delegated AI scope via GET /api/ai/me and stops on 401/403', async () => {
    let seenUrl = '';
    const upstream = await startMockUpstream((req, res) => {
      seenUrl = req.url || '';
      if (req.headers['authorization'] === 'Bearer valid_ai_tok') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ role: 'node', scopes: ['read:resolve'], expiresAt: Date.now() + 300_000 }));
        return;
      }
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Scope denied' }));
    });
    try {
      const okClient = new LiteAnimeClient({
        apiKey: 'unused',
        aiToken: 'valid_ai_tok',
        origin: 'https://larpanime.xyz',
        baseUrl: upstream.url,
      });
      const me = await okClient.verifyAiScope();
      assert.equal(seenUrl, '/api/ai/me');
      assert.equal(me.role, 'node');

      const badClient = new LiteAnimeClient({
        apiKey: 'unused',
        aiToken: 'expired_ai_tok',
        origin: 'https://larpanime.xyz',
        baseUrl: upstream.url,
        maxRetries: 3,
      });
      await assert.rejects(
        () => badClient.verifyAiScope(),
        (err: unknown) => err instanceof LiteAnimeError && err.kind === 'AUTH_ERROR' && err.status === 403,
      );
    } finally {
      await upstream.close();
    }
  });

  it('distinguishes 404 missing mappings from 503 upstream outages', async () => {
    const missingUpstream = await startMockUpstream((_req, res) => {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
    });
    const outageUpstream = await startMockUpstream((_req, res) => {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Temporarily unavailable' }));
    });
    try {
      const missingClient = new LiteAnimeClient({
        apiKey: 'k',
        origin: 'https://larpanime.xyz',
        baseUrl: missingUpstream.url,
        maxRetries: 2,
        baseBackoffMs: 5,
      });
      await assert.rejects(
        () => missingClient.resolveByTitle('Nonexistent Anime 99999'),
        (err: unknown) => err instanceof LiteAnimeError && err.kind === 'MISSING_MAPPING',
      );

      const outageClient = new LiteAnimeClient({
        apiKey: 'k',
        origin: 'https://larpanime.xyz',
        baseUrl: outageUpstream.url,
        maxRetries: 1,
        baseBackoffMs: 5,
      });
      await assert.rejects(
        () => outageClient.resolveByTitle('Cowboy Bebop'),
        (err: unknown) => err instanceof LiteAnimeError && err.kind === 'UPSTREAM_OUTAGE',
      );
    } finally {
      await missingUpstream.close();
      await outageUpstream.close();
    }
  });

  it('respects Retry-After on 429 and bounds retries with jitter', async () => {
    let attempts = 0;
    const sleeps: number[] = [];
    const upstream = await startMockUpstream((_req, res) => {
      attempts += 1;
      if (attempts <= 2) {
        res.writeHead(429, { 'Retry-After': '1', 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Rate limited' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: '00', title: 'Cowboy Bebop', mal: 1, anilist: 1, tmdb: 30991 }));
    });
    try {
      const client = new LiteAnimeClient({
        apiKey: 'k',
        origin: 'https://larpanime.xyz',
        baseUrl: upstream.url,
        maxRetries: 2,
        baseBackoffMs: 5,
        maxRetryAfterMs: 5000,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
        random: () => 0.5,
      });
      const rec = await client.resolveByTitle('Cowboy Bebop');
      assert.equal(rec.id, '00');
      assert.equal(attempts, 3);
      assert.equal(sleeps.length, 2);
      assert.ok(sleeps[0] >= 1000 && sleeps[0] <= 1250);

      // Exceeding retry cap surfaces RATE_LIMITED
      attempts = 0;
      const always429 = await startMockUpstream((_req, res) => {
        attempts += 1;
        res.writeHead(429, { 'Retry-After': '0' });
        res.end(JSON.stringify({ error: 'Quota exceeded' }));
      });
      try {
        const capped = new LiteAnimeClient({
          apiKey: 'k',
          origin: 'https://larpanime.xyz',
          baseUrl: always429.url,
          maxRetries: 2,
          sleep: async () => {},
        });
        await assert.rejects(
          () => capped.resolveByTitle('Cowboy Bebop'),
          (err: unknown) => err instanceof LiteAnimeError && err.kind === 'RATE_LIMITED',
        );
        assert.equal(attempts, 3); // 1 initial + 2 retries
      } finally {
        await always429.close();
      }
    } finally {
      await upstream.close();
    }
  });

  it('never retries non-idempotent POST writes blindly on 5xx/timeout', async () => {
    let calls = 0;
    const upstream = await startMockUpstream((_req, res) => {
      calls += 1;
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Server error' }));
    });
    try {
      const client = new LiteAnimeClient({
        apiKey: 'k',
        origin: 'https://larpanime.xyz',
        baseUrl: upstream.url,
        maxRetries: 3,
      });
      await assert.rejects(
        () => client.requestJson('/api/progress', { method: 'POST', body: JSON.stringify({ id: '00' }) }),
        (err: unknown) =>
          err instanceof LiteAnimeError && err.kind === 'UPSTREAM_OUTAGE' && err.uncertainWrite === true,
      );
      assert.equal(calls, 1);
    } finally {
      await upstream.close();
    }
  });
});

describe('Offline /catalogue.lat.gz snapshot & loadAPI', () => {
  it('loads real catalogue.lat.gz via loadAPI, translates 00 -> mal 1, and excludes synthetic samples', async () => {
    const snapshotPath = path.resolve('public/catalogue.lat.gz');
    const modPath = path.resolve('public/liteanime.mjs');
    const { loadAPI } = (await import(pathToFileURL(modPath).href)) as {
      loadAPI: (url?: string) => Promise<(reqPath: string) => unknown>;
    };

    const origFetch = globalThis.fetch;
    const fs = await import('node:fs');
    const snapshotBytes = fs.readFileSync(snapshotPath);
    globalThis.fetch = (async (input: string | URL | Request) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === '/catalogue.lat.gz') {
        return new Response(snapshotBytes, { status: 200 });
      }
      throw new Error(`Unexpected network call in offline test: ${url}`);
    }) as typeof fetch;

    try {
      const api = await loadAPI('/catalogue.lat.gz');
      assert.equal(api('/v1/translate?from=lite&id=00&to=mal&format=id'), 1);

      const sampleRes = api('/v1/translate?from=lite&id=6£&to=mal&format=json') as { sample?: boolean };
      assert.equal(sampleRes.sample, true);
    } finally {
      globalThis.fetch = origFetch;
    }

    // Adapter wrapper must exclude synthetic samples
    const wrapped = await loadOfflineSnapshotAPI(snapshotPath);
    assert.equal(wrapped.translate({ from: 'lite', id: '00', to: 'mal', format: 'id' }), 1);
    assert.throws(
      () => wrapped.translate({ from: 'lite', id: '6£', to: 'mal', format: 'id' }),
      (err: unknown) => err instanceof LiteAnimeError && err.kind === 'SYNTHETIC_SAMPLE',
    );
    assert.throws(
      () => wrapped.translate({ from: 'tmdb', id: '999999999', to: 'mal', format: 'id' }),
      (err: unknown) => err instanceof LiteAnimeError && err.kind === 'MISSING_MAPPING',
    );
  });
});

describe('OAuth PKCE, CSRF state & auth rate limiting', () => {
  it('generates S256 PKCE pairs and enforces single-use browser-bound state', () => {
    const pkce = generatePkcePair();
    assert.ok(pkce.verifier.length >= 43);
    const expected = crypto.createHash('sha256').update(pkce.verifier, 'ascii').digest('base64url');
    assert.equal(pkce.challenge, expected);
    assert.equal(pkce.method, 'S256');

    const { state, nonce } = createOAuthState({ codeVerifier: pkce.verifier });
    const bad = consumeOAuthState(state, 'wrong_nonce');
    assert.equal(bad, null);

    // State was consumed (single-use), replaying with correct nonce must still fail
    assert.equal(consumeOAuthState(state, nonce), null);

    const second = createOAuthState({ codeVerifier: pkce.verifier });
    const ok = consumeOAuthState(second.state, second.nonce);
    assert.ok(ok);
    assert.equal(ok.codeVerifier, pkce.verifier);
  });

  it('limits authentication requests to 10 req/s per integration key', () => {
    const allow = createRateLimiter(10, 1000);
    const now = 1_700_000_000_000;
    for (let i = 0; i < 10; i += 1) {
      assert.equal(allow('liteanime-auth', now + i), true);
    }
    assert.equal(allow('liteanime-auth', now + 50), false);
    assert.equal(allow('liteanime-auth', now + 1001), true);
  });

  it('stores and cleans up session tokens without leaking them', () => {
    const sid = 'sess_' + crypto.randomBytes(8).toString('hex');
    saveSessionToken(sid, 'opaque_access_token');
    assert.equal(getSessionToken(sid), 'opaque_access_token');
    deleteSessionToken(sid);
    assert.equal(getSessionToken(sid), null);
  });

  it('validates exact Origin matching APP_URL', () => {
    const prev = process.env['APP_URL'];
    process.env['APP_URL'] = 'https://larpanime.xyz/';
    try {
      assert.equal(getExpectedOrigin(), 'https://larpanime.xyz');
      assert.equal(isAllowedRequestOrigin('https://larpanime.xyz'), true);
      assert.equal(isAllowedRequestOrigin('https://evil.example'), false);
      assert.equal(isAllowedRequestOrigin(undefined), false);
    } finally {
      if (prev === undefined) delete process.env['APP_URL'];
      else process.env['APP_URL'] = prev;
    }
  });
});

describe('Reversible watch progress migration & reconciliation', () => {
  it('migrates continue.v3 records while preserving legacy IDs for rollback and flags conflicts', async () => {
    const wrapped = await loadOfflineSnapshotAPI(path.resolve('public/catalogue.lat.gz'));
    const legacyContinue = [
      { id: 30991, type: 'tv', title: 'Cowboy Bebop', season: 1, episode: 4, progress: 612, ts: 1000 },
      { id: 900021, type: 'tv', title: 'LiteAnime example show', season: 1, episode: 1, progress: 10, ts: 2000 },
      { id: 88888888, type: 'tv', title: 'Unknown Unmapped Show', season: 1, episode: 1, progress: 50, ts: 3000 },
    ];

    const plan = dryRunMigrateProgress(legacyContinue, wrapped);
    assert.equal(plan.summary.total, 3);
    assert.equal(plan.summary.matched, 1);
    assert.equal(plan.summary.excludedSamples, 1);
    assert.equal(plan.summary.unmatched, 1);

    const matched = plan.migrated.find((m) => m.legacy_id === 30991);
    assert.ok(matched);
    assert.equal(matched.lite_id, '00');
    assert.equal(matched.mal_id, 1);
    assert.equal(matched.anilist_id, 1);
    assert.equal(matched.tmdb_id, 30991);
    assert.equal(matched.legacy_type, 'tv');

    // Lossless rollback restores exact legacy items
    const restored = rollbackProgressMigration(plan.migrated, plan.rollbackMap);
    assert.equal(restored.length, 3);
    assert.equal(restored[0].id, 30991);
    assert.equal(restored[0].progress, 612);

    // Reconciliation flags contradictory AniList vs MAL progress without overwriting
    const recon = await reconcileWatchProgress(
      wrapped,
      { data: { MediaListCollection: { lists: [{ entries: [{ mediaId: 1, progress: 4 }] }] } } },
      { data: [{ node: { id: 1 }, list_status: { num_episodes_watched: 7 } }] },
    );
    assert.equal(recon.items.length, 1);
    assert.equal(recon.items[0].lite, '00');
    assert.equal(recon.items[0].conflict, true);
    assert.equal(recon.items[0].anilist, 4);
    assert.equal(recon.items[0].mal, 7);
  });
});

describe('Express API integration tests', () => {
  let upstream: { url: string; close: () => Promise<void> };
  let server: http.Server;
  let baseUrl: string;
  let prevAppUrl: string | undefined;

  before(async () => {
    prevAppUrl = process.env['APP_URL'];
    process.env['APP_URL'] = 'https://larpanime.xyz';

    upstream = await startMockUpstream((req, res) => {
      if (req.url?.startsWith('/api/resolve?title=Cowboy%20Bebop')) {
        if (req.headers['authorization'] !== 'Bearer live_test_key') {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Unauthorized' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: '00',
            title: 'Cowboy Bebop',
            mal: 1,
            anilist: 1,
            tmdb: 30991,
            anidb: 23,
            sample: false,
          } satisfies Partial<LiteAnimeResolvedRecord>),
        );
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'No match' }));
    });

    const app = createApp({
      client: new LiteAnimeClient({
        apiKey: 'live_test_key',
        origin: 'https://larpanime.xyz',
        baseUrl: upstream.url,
      }),
      snapshotPath: path.resolve('public/catalogue.lat.gz'),
      enabledLicenses: [],
      clientId: '',
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((done) => server.close(() => done()));
    await upstream.close();
    if (prevAppUrl === undefined) delete process.env['APP_URL'];
    else process.env['APP_URL'] = prevAppUrl;
  });

  it('serves status without exposing secrets', async () => {
    const r = await fetch(`${baseUrl}/api/liteanime/status`);
    assert.equal(r.status, 200);
    const body = (await r.json()) as Record<string, unknown>;
    assert.equal(body['configured'], true);
    assert.equal(body['origin'], 'https://larpanime.xyz');
    assert.deepEqual(body['enabledLicenses'], []);
    assert.equal(JSON.stringify(body).includes('live_test_key'), false);
  });

  it('resolves Cowboy Bebop on server and translates locally via /api/liteanime/translate', async () => {
    const r = await fetch(`${baseUrl}/api/liteanime/resolve?title=Cowboy%20Bebop`);
    assert.equal(r.status, 200);
    const data = (await r.json()) as { source: string; record: LiteAnimeResolvedRecord };
    assert.equal(data.source, 'live');
    assert.equal(data.record.id, '00');
    assert.equal(data.record.mal, 1);

    const t = await fetch(`${baseUrl}/api/liteanime/translate?from=lite&id=00&to=mal&format=id`);
    assert.equal(t.status, 200);
    const tData = (await t.json()) as { value: number };
    assert.equal(tData.value, 1);
  });

  it('blocks synthetic sample lookup and returns 404 for missing mappings', async () => {
    const s = await fetch(`${baseUrl}/api/liteanime/translate?from=lite&id=${encodeURIComponent('6£')}&to=mal&format=id`);
    assert.equal(s.status, 422);

    const m = await fetch(`${baseUrl}/api/liteanime/resolve?title=DefinitelyNotAnAnimeXYZ`);
    assert.equal(m.status, 404);
    const mBody = (await m.json()) as { errorKind: string };
    assert.equal(mBody.errorKind, 'MISSING_MAPPING');
  });

  it('executes dry-run migration without upstream writes and enforces CSRF Origin on logout', async () => {
    const dry = await fetch(`${baseUrl}/api/liteanime/migration/dry-run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: [{ id: 30991, type: 'tv', title: 'Cowboy Bebop', season: 1, episode: 2, progress: 120 }],
      }),
    });
    assert.equal(dry.status, 200);
    const plan = (await dry.json()) as { dryRun: boolean; summary: { matched: number } };
    assert.equal(plan.dryRun, true);
    assert.equal(plan.summary.matched, 1);

    const badLogout = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(badLogout.status, 403);
  });

  it('returns clear 403 LICENSE_DISABLED from /api/auth/url when login license is disabled', async () => {
    const r = await fetch(`${baseUrl}/api/auth/url`);
    assert.equal(r.status, 403);
    const body = (await r.json()) as { errorKind: string; configured: boolean };
    assert.equal(body.configured, false);
    assert.equal(body.errorKind, 'LICENSE_DISABLED');
  });

  it('searches by exact leading-zero ID and title with season filtering and excludes synthetic samples', async () => {
    const byId = await fetch(`${baseUrl}/api/liteanime/search?q=00`);
    assert.equal(byId.status, 200);
    const idBody = (await byId.json()) as { candidates: Array<{ id: string; mal: number | null }> };
    assert.equal(idBody.candidates[0]?.id, '00');
    assert.equal(idBody.candidates[0]?.mal, 1);

    const sampleSearch = await fetch(`${baseUrl}/api/liteanime/search?q=${encodeURIComponent('6£')}`);
    assert.equal(sampleSearch.status, 200);
    const sampleBody = (await sampleSearch.json()) as { candidates: Array<{ id: string }> };
    assert.equal(sampleBody.candidates.length, 0);

    const titleSearch = await fetch(`${baseUrl}/api/liteanime/search?q=Cowboy%20Bebop`);
    assert.equal(titleSearch.status, 200);
    const titleBody = (await titleSearch.json()) as { seasonOptions: number[]; candidates: Array<{ id: string }> };
    assert.ok(titleBody.seasonOptions.length >= 1);
    assert.ok(titleBody.candidates.length >= 1);
  });

  it('enforces license disabled on /api/liteanime/lexie when inference license is off', async () => {
    const r = await fetch(`${baseUrl}/api/liteanime/lexie`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'Cowboy Bebop',
        privacyConsentAccepted: true,
        privacyConsentVersion: '2026-12-27',
      }),
    });
    assert.equal(r.status, 403);
    const body = (await r.json()) as { errorKind: string };
    assert.equal(body.errorKind, 'LICENSE_DISABLED');
  });
});

describe('Lexie inference license, privacy consent v2026-12-27, rate limits & AI dashboard proposal', () => {
  let upstream: { url: string; close: () => Promise<void> };
  let server: http.Server;
  let baseUrl: string;
  let seenProposalBody: unknown = null;
  let seenConsentHeader = '';

  before(async () => {
    upstream = await startMockUpstream((req, res) => {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        if (req.url === '/api/ai/propose' && req.method === 'POST') {
          if (req.headers['authorization'] !== 'Bearer ai_temp_tok') {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Unauthorized' }));
            return;
          }
          seenProposalBody = JSON.parse(raw || '{}');
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ reviewUrl: 'https://liteanime-console.pages.dev/review/prop_123', status: 'pending' }));
          return;
        }
        if (req.url === '/api/inference/lexie' && req.method === 'POST') {
          seenConsentHeader = String(req.headers['x-liteanime-privacy-consent-version'] || '');
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ model: 'lexie-nemotron', match: 'Cowboy Bebop', id: '00' }));
          return;
        }
        res.writeHead(404).end(JSON.stringify({ error: 'Not found' }));
      });
    });

    const app = createApp({
      client: new LiteAnimeClient({
        apiKey: 'lexie_key',
        aiToken: 'ai_temp_tok',
        origin: 'https://larpanime.xyz',
        baseUrl: upstream.url,
      }),
      snapshotPath: path.resolve('public/catalogue.lat.gz'),
      enabledLicenses: ['inference'],
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((done) => server.close(() => done()));
    await upstream.close();
  });

  it('requires privacy consent version 2026-12-27 and rejects sensitive data', async () => {
    const missingConsent = await fetch(`${baseUrl}/api/liteanime/lexie`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Cowboy Bebop', privacyConsentAccepted: false, privacyConsentVersion: '2026-12-27' }),
    });
    assert.equal(missingConsent.status, 403);
    const mcBody = (await missingConsent.json()) as { errorKind: string };
    assert.equal(mcBody.errorKind, 'CONSENT_REQUIRED');

    const badVer = await fetch(`${baseUrl}/api/liteanime/lexie`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Cowboy Bebop', privacyConsentAccepted: true, privacyConsentVersion: '2025-01-01' }),
    });
    assert.equal(badVer.status, 403);

    const sensitive = await fetch(`${baseUrl}/api/liteanime/lexie`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'find shows for user@example.com', privacyConsentAccepted: true, privacyConsentVersion: '2026-12-27' }),
    });
    assert.equal(sensitive.status, 400);
  });

  it('forwards privacy consent version 2026-12-27 and enforces 3/min rate limit', async () => {
    for (let i = 0; i < 3; i += 1) {
      const ok = await fetch(`${baseUrl}/api/liteanime/lexie`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'Cowboy Bebop', privacyConsentAccepted: true, privacyConsentVersion: '2026-12-27' }),
      });
      assert.equal(ok.status, 200);
      const data = (await ok.json()) as { source: string; privacyConsentVersion: string };
      assert.equal(data.source, 'lexie_live');
      assert.equal(data.privacyConsentVersion, '2026-12-27');
      assert.equal(seenConsentHeader, '2026-12-27');
    }

    const limited = await fetch(`${baseUrl}/api/liteanime/lexie`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Cowboy Bebop', privacyConsentAccepted: true, privacyConsentVersion: '2026-12-27' }),
    });
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('retry-after'), '60');
  });

  it('submits dashboard personalization proposal via POST /api/ai/propose and returns reviewUrl', async () => {
    const r = await fetch(`${baseUrl}/api/liteanime/ai/propose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dashboard: {
          widgets: ['api', 'activity', 'status', 'versions', 'security'],
          columns: 2,
          density: 'compact',
        },
      }),
    });
    assert.equal(r.status, 200);
    const body = (await r.json()) as { ok: boolean; reviewUrl: string };
    assert.equal(body.ok, true);
    assert.equal(body.reviewUrl, 'https://liteanime-console.pages.dev/review/prop_123');
    assert.deepEqual(seenProposalBody, {
      dashboard: {
        widgets: ['api', 'activity', 'status', 'versions', 'security'],
        columns: 2,
        density: 'compact',
      },
    });
  });
});

describe('Secret-free PKCE public client OAuth, redirect/code checks & credentialRequest polling', () => {
  let upstream: { url: string; close: () => Promise<void> };
  let server: http.Server;
  let baseUrl: string;
  let unconfServer: http.Server;
  let unconfBaseUrl: string;
  let seenTokenParams: URLSearchParams | null = null;
  let seenProposeBodies: Array<Record<string, unknown>> = [];
  let seenPolledId = '';

  before(async () => {
    clearUsedAuthorizationCodesForTest();

    upstream = await startMockUpstream((req, res) => {
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        if (req.url === '/api/oauth/token' && req.method === 'POST') {
          assert.equal(req.headers['origin'], 'https://anilarp.ai.studio');
          seenTokenParams = new URLSearchParams(raw);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              access_token: 'pkce_server_only_tok',
              expires_in: 3600,
              scope: 'watchlist:read',
              token_type: 'Bearer',
            }),
          );
          return;
        }
        if (req.url?.startsWith('/api/oauth/userinfo?')) {
          const uUrl = new URL(req.url, 'http://127.0.0.1');
          assert.equal(uUrl.searchParams.get('client_id'), 'lac_4ab1b055c202defcb7318d519c7a5fa84835');
          assert.equal(req.headers['origin'], 'https://anilarp.ai.studio');
          if (req.headers['authorization'] !== 'Bearer pkce_server_only_tok') {
            res.writeHead(401).end(JSON.stringify({ error: 'Unauthorized' }));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ sub: 'u_42', watchlist: [{ id: '00', title: 'Cowboy Bebop' }] }));
          return;
        }
        if (req.url === '/api/ai/propose' && req.method === 'POST') {
          const parsed = JSON.parse(raw || '{}') as Record<string, unknown>;
          seenProposeBodies.push(parsed);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              requestId: 'req_cred_789',
              reviewUrl: 'https://liteanime-console.pages.dev/review/req_cred_789',
              status: 'pending_owner_approval',
            }),
          );
          return;
        }
        if (req.url?.startsWith('/api/ai/requests?id=')) {
          seenPolledId = new URL(req.url, 'http://127.0.0.1').searchParams.get('id') || '';
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ id: seenPolledId, status: 'approved' }));
          return;
        }
        res.writeHead(404).end(JSON.stringify({ error: 'Not found' }));
      });
    });

    const app = createApp({
      client: new LiteAnimeClient({
        apiKey: '',
        aiToken: 'temp_ai_mgmt_bearer',
        origin: 'https://anilarp.ai.studio',
        baseUrl: upstream.url,
      }),
      snapshotPath: path.resolve('public/catalogue.lat.gz'),
      clientId: 'lac_4ab1b055c202defcb7318d519c7a5fa84835',
      oauthScopes: 'watchlist:read',
      redirectUri: 'https://anilarp.ai.studio/auth/callback',
      isDevOAuth: false, // allow multi-step callback tests within same second
    });

    const unconfApp = createApp({
      client: new LiteAnimeClient({ apiKey: '', origin: 'https://anilarp.ai.studio', baseUrl: upstream.url }),
      snapshotPath: path.resolve('public/catalogue.lat.gz'),
      clientId: '',
    });

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        resolve();
      });
    });
    await new Promise<void>((resolve) => {
      unconfServer = unconfApp.listen(0, '127.0.0.1', () => {
        unconfBaseUrl = `http://127.0.0.1:${(unconfServer.address() as AddressInfo).port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((done) => server.close(() => done()));
    await new Promise<void>((done) => unconfServer.close(() => done()));
    await upstream.close();
  });

  it('defaults enabled licenses without LITEANIME_ENABLED_LICENSES and returns 501 only when clientId is missing', async () => {
    const statusRes = await fetch(`${baseUrl}/api/liteanime/status`);
    assert.equal(statusRes.status, 200);
    const status = (await statusRes.json()) as Record<string, unknown>;
    assert.equal(status['oauthConfigured'], true);
    assert.equal(status['oauthMode'], 'pkce_public_client');
    assert.equal(status['loginEnabled'], true);
    assert.equal(status['aiManagementEnabled'], true);
    assert.equal(status['inferenceEnabled'], true);
    assert.equal(status['oauthScopes'], 'watchlist:read');
    assert.equal(status['redirectUri'], 'https://anilarp.ai.studio/auth/callback');

    const missClient = await fetch(`${unconfBaseUrl}/api/auth/url`);
    assert.equal(missClient.status, 501);
  });

  it('exchanges PKCE code with code_verifier and NO client_secret, proxies watchlist without leaking token, and rejects wrong redirect_uri and reused codes', async () => {
    assert.equal(isExactRedirectUriMatch('https://anilarp.ai.studio/auth/callback', 'https://evil.example/cb'), false);
    assert.equal(isExactRedirectUriMatch('https://anilarp.ai.studio/auth/callback', 'https://anilarp.ai.studio/auth/callback'), true);
    assert.equal(consumeAuthorizationCode('code_once_1'), true);
    assert.equal(consumeAuthorizationCode('code_once_1'), false);

    // 1. Start OAuth flow
    const start1 = await fetch(`${baseUrl}/api/auth/url`);
    assert.equal(start1.status, 200);
    const startBody1 = (await start1.json()) as { url: string; redirectUri: string; scope: string };
    const authUrl1 = new URL(startBody1.url);
    assert.equal(authUrl1.pathname, '/');
    assert.equal(authUrl1.searchParams.get('client_id'), 'lac_4ab1b055c202defcb7318d519c7a5fa84835');
    assert.equal(authUrl1.searchParams.get('redirect_uri'), 'https://anilarp.ai.studio/auth/callback');
    assert.equal(authUrl1.searchParams.get('scope'), 'watchlist:read');
    assert.equal(authUrl1.searchParams.get('code_challenge_method'), 'S256');
    assert.ok((authUrl1.searchParams.get('code_challenge') || '').length >= 43);
    const nonceCookie1 = (start1.headers.getSetCookie?.()[0] || start1.headers.get('set-cookie') || '').split(';')[0];
    const state1 = authUrl1.searchParams.get('state') || '';

    // 2. Reject wrong redirect_uri on callback
    const badRedir = await fetch(
      `${baseUrl}/auth/callback?code=code_bad_redir&state=${encodeURIComponent(state1)}&redirect_uri=${encodeURIComponent('https://evil.example/callback')}`,
      { headers: { Cookie: nonceCookie1 } },
    );
    assert.equal(badRedir.status, 400);
    assert.ok((await badRedir.text()).includes('Redirect URI mismatch'));

    // 3. Valid secret-free PKCE exchange
    const start2 = await fetch(`${baseUrl}/api/auth/url`);
    const body2 = (await start2.json()) as { url: string };
    const state2 = new URL(body2.url).searchParams.get('state') || '';
    const nonceCookie2 = (start2.headers.getSetCookie?.()[0] || start2.headers.get('set-cookie') || '').split(';')[0];

    const cbOk = await fetch(
      `${baseUrl}/auth/callback?code=code_valid_pkce&state=${encodeURIComponent(state2)}`,
      { headers: { Cookie: nonceCookie2 } },
    );
    assert.equal(cbOk.status, 200);
    assert.ok(seenTokenParams);
    assert.equal(seenTokenParams?.get('client_secret'), null);
    assert.equal(seenTokenParams?.get('client_id'), 'lac_4ab1b055c202defcb7318d519c7a5fa84835');
    assert.equal(seenTokenParams?.get('redirect_uri'), 'https://anilarp.ai.studio/auth/callback');
    assert.ok((seenTokenParams?.get('code_verifier') || '').length >= 43);

    const rawSessionCookie = (cbOk.headers.getSetCookie?.() || [cbOk.headers.get('set-cookie') || ''])
      .find((c) => c.startsWith('oauth_session=')) || '';
    const sessionCookie = rawSessionCookie.split(';')[0] || '';
    assert.ok(sessionCookie.startsWith('oauth_session='));
    assert.ok(/max-age=3600\b/i.test(rawSessionCookie), `Expected 1-hour Max-Age=3600, got: ${rawSessionCookie}`);

    // 4. Reject reused authorization code even with a fresh valid state
    const start3 = await fetch(`${baseUrl}/api/auth/url`);
    const body3 = (await start3.json()) as { url: string };
    const state3 = new URL(body3.url).searchParams.get('state') || '';
    const nonceCookie3 = (start3.headers.getSetCookie?.()[0] || start3.headers.get('set-cookie') || '').split(';')[0];

    const reused = await fetch(
      `${baseUrl}/auth/callback?code=code_valid_pkce&state=${encodeURIComponent(state3)}`,
      { headers: { Cookie: nonceCookie3 } },
    );
    assert.equal(reused.status, 400);
    assert.ok((await reused.text()).includes('already been used'));

    // 5. Watchlist proxy requires session and never leaks bearer token
    const wlUnauth = await fetch(`${baseUrl}/api/liteanime/watchlist`);
    assert.equal(wlUnauth.status, 401);

    const wlOk = await fetch(`${baseUrl}/api/liteanime/watchlist`, {
      headers: { Cookie: sessionCookie },
    });
    assert.equal(wlOk.status, 200);
    const wlText = await wlOk.text();
    assert.equal(wlText.includes('pkce_server_only_tok'), false);
    assert.ok(wlText.includes('Cowboy Bebop'));
  });

  it('enforces 1 req/s dev rate limit on /api/auth/url for lac_ dev client IDs', async () => {
    const devApp = createApp({
      authBaseUrl: LITEANIME_EXPECTED_AUTH_ORIGIN,
      snapshotPath: path.resolve('public/catalogue.lat.gz'),
      clientId: 'lac_4ab1b055c202defcb7318d519c7a5fa84835',
      isDevOAuth: true,
    });
    const devSrv = devApp.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => devSrv.once('listening', resolve));
    const devUrl = `http://127.0.0.1:${(devSrv.address() as AddressInfo).port}`;
    try {
      const r1 = await fetch(`${devUrl}/api/auth/url`);
      assert.equal(r1.status, 200);
      const b1 = (await r1.json()) as { url: string };
      assert.equal(new URL(b1.url).origin, LITEANIME_EXPECTED_AUTH_ORIGIN);
      const r2 = await fetch(`${devUrl}/api/auth/url`);
      assert.equal(r2.status, 429);
      assert.equal(r2.headers.get('retry-after'), '1');
    } finally {
      await new Promise<void>((done) => devSrv.close(() => done()));
    }
  });

  it('constructs /api/auth/url exclusively from LITEANIME_BASE_URL and rejects app/production/invalid domains', async () => {
    const params = new URLSearchParams({
      client_id: 'lac_test',
      redirect_uri: 'https://anilarp.ai.studio/auth/callback',
      response_type: 'code',
      scope: 'watchlist:read',
      state: 'st_1',
    });

    const ctx = {
      appUrl: 'https://ais-dev-example.europe-west2.run.app',
      liteAnimeOrigin: 'https://anilarp.ai.studio',
      redirectUri: 'https://anilarp.ai.studio/auth/callback',
      requestHost: 'ais-dev-example.europe-west2.run.app',
    };

    const badValues = [
      '',
      'https://larpanime.xyz',
      'https://www.larpanime.xyz',
      'https://anilarp.ai.studio',
      'https://ais-dev-example.europe-west2.run.app',
      'https://evil.example',
      'http://liteanime-api.sapphiredrake128.chatgpt.site',
      'https://user:pass@liteanime-api.sapphiredrake128.chatgpt.site',
      'https://liteanime-api.sapphiredrake128.chatgpt.site?extra=1',
      'not-a-url',
    ];
    for (const bad of badValues) {
      const check = validateLiteAnimeAuthBaseUrl(bad, ctx);
      assert.equal(check.ok, false, `Expected rejection for LITEANIME_BASE_URL=${JSON.stringify(bad)}`);
    }

    const good = buildLiteAnimeAuthorizationUrl(LITEANIME_EXPECTED_AUTH_ORIGIN, params, ctx);
    assert.equal(good.ok, true);
    if (good.ok) {
      const u = new URL(good.url);
      assert.equal(u.origin, LITEANIME_EXPECTED_AUTH_ORIGIN);
      assert.equal(u.pathname, '/');
      assert.equal(u.searchParams.get('client_id'), 'lac_test');
      assert.equal(u.searchParams.get('scope'), 'watchlist:read');
    }

    // End-to-end HTTP test: /api/auth/url rejects LITEANIME_BASE_URL=https://larpanime.xyz without setting cookie
    const badDomainApp = createApp({
      authBaseUrl: 'https://larpanime.xyz',
      snapshotPath: path.resolve('public/catalogue.lat.gz'),
      clientId: 'lac_4ab1b055c202defcb7318d519c7a5fa84835',
      redirectUri: 'https://anilarp.ai.studio/auth/callback',
      isDevOAuth: false,
    });
    const badSrv = badDomainApp.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => badSrv.once('listening', resolve));
    const badSrvUrl = `http://127.0.0.1:${(badSrv.address() as AddressInfo).port}`;
    try {
      const stRes = await fetch(`${badSrvUrl}/api/liteanime/status`);
      const stJson = (await stRes.json()) as Record<string, unknown>;
      assert.equal(stJson['authBaseUrlValid'], false);
      assert.equal(stJson['oauthConfigured'], false);
      assert.equal(stJson['baseUrl'], null);

      const authRes = await fetch(`${badSrvUrl}/api/auth/url`);
      assert.equal(authRes.status, 500);
      assert.equal(authRes.headers.get('set-cookie'), null);
      const authJson = (await authRes.json()) as Record<string, unknown>;
      assert.equal(authJson['errorKind'], 'INVALID_AUTHORIZATION_DOMAIN');
      assert.equal(authJson['url'], undefined);
    } finally {
      await new Promise<void>((done) => badSrv.close(() => done()));
    }
  });

  it('sets no-store on OAuth endpoints, detects redirectOriginMismatch, emits BroadcastChannel, and keeps error popups open', async () => {
    const start = await fetch(`${baseUrl}/api/auth/url`, {
      headers: {
        'X-Forwarded-Proto': 'https',
        'X-Forwarded-Host': 'ais-dev-preview.europe-west2.run.app',
      },
    });
    assert.equal(start.status, 200);
    assert.equal(start.headers.get('cache-control'), 'no-store');
    const startJson = (await start.json()) as Record<string, unknown>;
    assert.equal(startJson['redirectOriginMismatch'], true);
    assert.equal(startJson['redirectOrigin'], 'https://anilarp.ai.studio');

    const statusRes = await fetch(`${baseUrl}/api/auth/status`);
    assert.equal(statusRes.headers.get('cache-control'), 'no-store');

    const errCb = await fetch(`${baseUrl}/auth/callback?code=c_1&state=missing_state`);
    assert.equal(errCb.status, 400);
    assert.equal(errCb.headers.get('cache-control'), 'no-store');
    const errHtml = await errCb.text();
    assert.ok(errHtml.includes('Missing OAuth state cookie'));
    assert.ok(errHtml.includes("new BroadcastChannel('liteanime_oauth')"));
    assert.ok(errHtml.includes('if (false)'));
  });

  it('proposes credentialRequest (resolve/inference) and polls GET /api/ai/requests?id=...', async () => {
    for (const kind of ['resolve', 'inference'] as const) {
      const r = await fetch(`${baseUrl}/api/liteanime/ai/propose`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credentialRequest: kind }),
      });
      assert.equal(r.status, 200);
      const data = (await r.json()) as { ok: boolean; reviewUrl: string; requestId: string };
      assert.equal(data.ok, true);
      assert.equal(data.reviewUrl, 'https://liteanime-console.pages.dev/review/req_cred_789');
      assert.equal(data.requestId, 'req_cred_789');
    }
    assert.deepEqual(seenProposeBodies, [
      { credentialRequest: 'resolve' },
      { credentialRequest: 'inference' },
    ]);

    const bad = await fetch(`${baseUrl}/api/liteanime/ai/propose`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credentialRequest: 'admin_secret' }),
    });
    assert.equal(bad.status, 400);

    const polled = await fetch(`${baseUrl}/api/liteanime/ai/requests?id=req_cred_789`);
    assert.equal(polled.status, 200);
    const pollBody = (await polled.json()) as { ok: boolean; request: { id: string; status: string } };
    assert.equal(pollBody.ok, true);
    assert.equal(seenPolledId, 'req_cred_789');
    assert.equal(pollBody.request.status, 'approved');
  });

  it('serves CORS-enabled /.well-known/anicry.json discovery manifest without secrets', async () => {
    const r = await fetch(`${baseUrl}/.well-known/anicry.json`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const raw = await r.text();
    assert.equal(raw.includes('temp_ai_mgmt_bearer'), false);
    assert.equal(raw.includes('pkce_server_only_tok'), false);
    const body = JSON.parse(raw) as {
      anicry?: boolean;
      protocol?: string;
      liteAnime?: { scopes?: string; oauthConfigured?: boolean };
    };
    assert.equal(body.anicry, true);
    assert.equal(body.protocol, 'anicry-link/v1');
    assert.equal(body.liteAnime?.scopes, 'watchlist:read');
    assert.equal(body.liteAnime?.oauthConfigured, true);
  });

  it('normalizes LiteAnime blog author usernames cleanly and blocks unsafe custom blog URLs', async () => {
    const parsed = normalizeLiteAnimeBlogsPayload({
      posts: [
        {
          id: 'post_1',
          title: 'Maintenance Notice',
          content: 'Upgrading node cluster shortly.',
          author: { username: 'thereali' },
        },
        {
          id: 'post_2',
          title: 'Weekly Update',
          content: 'Catalog synced cleanly.',
          username: 'LiteAnime Blogs',
        },
      ],
    });
    assert.ok(parsed);
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].username, 'thereali');
    assert.equal(parsed[1].username, 'Unknown User');

    assert.equal(isSafePublicHttpsUrl('http://127.0.0.1:8080').ok, false);
    assert.equal(isSafePublicHttpsUrl('https://169.254.169.254/latest').ok, false);
    assert.equal(isSafePublicHttpsUrl('https://liteanime-api.sapphiredrake128.chatgpt.site').ok, true);

    const badCustom = await fetch(`${baseUrl}/api/liteanime/blogs?baseUrl=${encodeURIComponent('http://127.0.0.1:8080')}`);
    assert.equal(badCustom.status, 400);
  });
});
