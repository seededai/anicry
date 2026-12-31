import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';
import cookieParser from 'cookie-parser';

import { GoogleGenAI } from '@google/genai';

import {
  LiteAnimeClient,
  LiteAnimeError,
  LEXIE_PRIVACY_CONSENT_VERSION,
  containsSensitiveData,
  loadOfflineSnapshotAPI,
  dryRunMigrateProgress,
  reconcileWatchProgress,
  redactSecrets,
  isSafePublicHttpsUrl,
  type OfflineSnapshotAPI,
  type ProviderName,
  type TranslateFormat,
  type LegacyContinueItem,
} from './liteanime.ts';
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  STATE_COOKIE_NAME,
  buildLiteAnimeAuthorizationUrl,
  consumeAuthorizationCode,
  consumeOAuthState,
  createOAuthState,
  createRateLimiter,
  deleteSessionToken,
  generatePkcePair,
  getConfiguredRedirectUri,
  getSessionEntry,
  isAllowedRequestOrigin,
  isExactRedirectUriMatch,
  renderOAuthCallbackHtml,
  saveSessionToken,
  validateLiteAnimeAuthBaseUrl,
} from './oauthHelpers.ts';
import {
  ANICRY_BUILD_VERSION,
  TOONUI_VERSION,
  analyzeCursorPoints,
  buildServerDownloadPayload,
  checkServerUpdates,
  classifyTraffic,
  createChallenge,
  deleteChallengeSession,
  generateSignedPuzzle,
  getChallengeSession,
  getDownloadsCatalog,
  getGeminiKeyFromRequest,
  hasValidClearance,
  issueClearanceCookie,
  setGeminiSessionKey,
  verifySignedPuzzle,
} from './securityAndOps.ts';

export interface CreateAppOptions {
  client?: LiteAnimeClient;
  authBaseUrl?: string;
  snapshotPath?: string;
  enabledLicenses?: string[];
  clientId?: string;
  oauthScopes?: string;
  redirectUri?: string;
  isDevOAuth?: boolean;
}

const DEFAULT_PUBLIC_DEV_CLIENT_ID = 'lac_4ab1b055c202defcb7318d519c7a5fa84835';
const APPROVED_DEFAULT_LICENSES = ['ai_management', 'inference', 'login'];

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

function parseEnabledLicenses(override?: string[]): string[] {
  if (override) return override;
  const envRaw = process.env['LITEANIME_ENABLED_LICENSES'];
  if (envRaw === undefined || envRaw.trim() === '') {
    // Do not require a LITEANIME_ENABLED_LICENSES secret; default to the approved licenses.
    return [...APPROVED_DEFAULT_LICENSES];
  }
  const raw = envRaw.trim().toLowerCase();
  if (raw === 'none') return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s && s !== 'none');
}

export function createApp(opts: CreateAppOptions = {}): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));
  app.use(cookieParser());

  const client = opts.client ?? new LiteAnimeClient();
  const snapshotPath = opts.snapshotPath ?? path.resolve('public/catalogue.lat.gz');
  const enabledLicenses = parseEnabledLicenses(opts.enabledLicenses);
  const inferenceEnabled = enabledLicenses.some((l) => l === 'inference' || l === 'lexie');
  const loginEnabled = enabledLicenses.some((l) => l === 'login' || l === 'oauth' || l === 'login_account');
  const aiManagementEnabled = enabledLicenses.some((l) => l === 'ai_management' || l === 'ai');

  const resolveClientId = () =>
    (opts.clientId !== undefined
      ? opts.clientId
      : process.env['LITEANIME_CLIENT_ID'] || DEFAULT_PUBLIC_DEV_CLIENT_ID
    ).trim();
  const resolveScopes = () =>
    (opts.oauthScopes !== undefined
      ? opts.oauthScopes
      : process.env['LITEANIME_OAUTH_SCOPES'] || 'watchlist:read'
    ).trim();
  const resolveRedirectUri = () =>
    (opts.redirectUri !== undefined
      ? opts.redirectUri
      : getConfiguredRedirectUri('/auth/callback')
    ).trim();
  const resolveRawAuthBaseUrl = () =>
    (opts.authBaseUrl !== undefined
      ? opts.authBaseUrl
      : opts.client
        ? opts.client.baseUrl
        : process.env['LITEANIME_BASE_URL'] ?? ''
    ).trim();

  // Rulebook: prod max 10 req/s; dev max 1 req/s and 10 req/min per client ID
  const prodAuthRateLimit = createRateLimiter(10, 1000);
  const devAuthSecLimit = createRateLimiter(1, 1000);
  const devAuthMinLimit = createRateLimiter(10, 60_000);
  const checkAuthRateLimit = (clientId: string): { ok: boolean; retryAfter: string; msg: string } => {
    const isDev =
      opts.isDevOAuth === true ||
      (opts.isDevOAuth !== false &&
        (clientId === DEFAULT_PUBLIC_DEV_CLIENT_ID || clientId.startsWith('lac_')));
    if (isDev) {
      if (!devAuthSecLimit(clientId)) {
        return { ok: false, retryAfter: '1', msg: 'Development OAuth limit exceeded (max 1 req/s).' };
      }
      if (!devAuthMinLimit(clientId)) {
        return { ok: false, retryAfter: '60', msg: 'Development OAuth limit exceeded (max 10 req/min).' };
      }
      return { ok: true, retryAfter: '0', msg: '' };
    }
    if (!prodAuthRateLimit(clientId || 'liteanime-auth')) {
      return { ok: false, retryAfter: '1', msg: 'Too many authentication requests (max 10 req/s).' };
    }
    return { ok: true, retryAfter: '0', msg: '' };
  };

  const lexieMinLimit = createRateLimiter(3, 60_000); // Rulebook: 3/min per app
  const lexieDayLimit = createRateLimiter(30, 24 * 60 * 60_000); // Rulebook: 30/day per app

  let geminiClient: GoogleGenAI | null = null;
  let lastEnvGeminiKey = '';
  const getGeminiClientForKey = (explicitKey?: string | null) => {
    const k = (explicitKey || process.env['GEMINI_API_KEY'] || '').trim();
    if (!k) return null;
    if (explicitKey) {
      return new GoogleGenAI({
        apiKey: k,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
    }
    if (!geminiClient || lastEnvGeminiKey !== k) {
      lastEnvGeminiKey = k;
      geminiClient = new GoogleGenAI({
        apiKey: k,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
    }
    return geminiClient;
  };

  let snapshotPromise: Promise<OfflineSnapshotAPI> | null = null;
  const getSnapshot = () => {
    if (!snapshotPromise) {
      snapshotPromise = loadOfflineSnapshotAPI(snapshotPath);
    }
    return snapshotPromise;
  };

  // Helper to return structured LiteAnime errors without leaking credentials
  const sendError = (res: express.Response, err: unknown) => {
    if (err instanceof LiteAnimeError) {
      if (err.retryAfterMs !== null && err.status === 429) {
        res.setHeader('Retry-After', String(Math.ceil(err.retryAfterMs / 1000)));
      }
      res.status(err.status).json({
        error: redactSecrets(err.message),
        errorKind: err.kind,
        uncertainWrite: err.uncertainWrite,
      });
      return;
    }
    res.status(500).json({
      error: redactSecrets(err instanceof Error ? err.message : 'Internal server error'),
      errorKind: 'UPSTREAM_OUTAGE',
    });
  };

  // Non-secret integration readiness endpoint
  app.get('/api/liteanime/status', (req, res) => {
    const clientId = resolveClientId();
    const redirectUri = resolveRedirectUri();
    const oauthScopes = resolveScopes();
    const authCheck = validateLiteAnimeAuthBaseUrl(resolveRawAuthBaseUrl(), {
      liteAnimeOrigin: client.origin,
      redirectUri,
      requestHost: req.get('x-forwarded-host') || req.get('host') || undefined,
    });
    res.json({
      configured: client.isConfigured(),
      aiTokenConfigured: client.hasAiToken(),
      origin: client.origin,
      baseUrl: authCheck.ok ? authCheck.baseUrl : null,
      authBaseUrlValid: authCheck.ok,
      authBaseUrlError: authCheck.ok ? null : authCheck.error,
      enabledLicenses,
      loginEnabled,
      aiManagementEnabled,
      inferenceEnabled,
      lexieConsentVersion: LEXIE_PRIVACY_CONSENT_VERSION,
      geminiConfigured: Boolean((process.env['GEMINI_API_KEY'] || '').trim()),
      offlineSnapshotReady: fs.existsSync(snapshotPath),
      oauthConfigured: Boolean(clientId && loginEnabled && authCheck.ok),
      oauthMode: 'pkce_public_client',
      clientId: clientId || null,
      oauthScopes,
      redirectUri,
      note: 'Secret-free PKCE public client OAuth enabled. Offline snapshot (/catalogue.lat.gz) is a fixture, not a complete catalogue. Synthetic samples are excluded.',
    });
  });

  // Public non-secret AniCry instance discovery manifest (cross-instance LiteAnime linking)
  app.get('/.well-known/anicry.json', (req, res) => {
    const clientId = resolveClientId();
    const redirectUri = resolveRedirectUri();
    const oauthScopes = resolveScopes();
    const authCheck = validateLiteAnimeAuthBaseUrl(resolveRawAuthBaseUrl(), {
      liteAnimeOrigin: client.origin,
      redirectUri,
      requestHost: req.get('x-forwarded-host') || req.get('host') || undefined,
    });
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      anicry: true,
      protocol: 'anicry-link/v1',
      appName: 'AniCry',
      version: ANICRY_BUILD_VERSION,
      liteAnime: {
        supported: true,
        oauthConfigured: Boolean(clientId && loginEnabled && authCheck.ok),
        clientId: clientId || null,
        scopes: oauthScopes,
        baseUrl: authCheck.ok ? authCheck.baseUrl : null,
      },
    });
  });

  app.get('/api/liteanime/catalogue-meta', (_req, res) => {
    const metaPath = path.resolve('public/catalogue-meta.json');
    if (!fs.existsSync(metaPath)) {
      res.status(404).json({ error: 'Catalogue metadata unavailable' });
      return;
    }
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      res.json(meta);
    } catch {
      res.status(500).json({ error: 'Invalid catalogue metadata JSON' });
    }
  });

  // Server-side authenticated resolution proxy (never leaks LITEANIME_API_KEY)
  app.get('/api/liteanime/resolve', async (req, res) => {
    const title = typeof req.query['title'] === 'string' ? req.query['title'].trim() : '';
    const seasonRaw = typeof req.query['season'] === 'string' ? req.query['season'].trim() : '';
    const mode = typeof req.query['mode'] === 'string' ? req.query['mode'].trim() : 'auto';
    const season = seasonRaw && /^\d+$/.test(seasonRaw) ? Number(seasonRaw) : undefined;

    if (!title) {
      res.status(400).json({ error: 'Query parameter "title" is required.', errorKind: 'MALFORMED_RESPONSE' });
      return;
    }

    if (mode !== 'offline' && client.isConfigured()) {
      try {
        const record = await client.resolveByTitle(title, season);
        res.json({ source: 'live', record });
        return;
      } catch (err) {
        // Stop immediately on auth errors, missing mappings, synthetic samples, malformed data, or rate limits
        if (
          err instanceof LiteAnimeError &&
          ['AUTH_ERROR', 'MISSING_MAPPING', 'SYNTHETIC_SAMPLE', 'MALFORMED_RESPONSE', 'RATE_LIMITED'].includes(err.kind)
        ) {
          sendError(res, err);
          return;
        }
        // Only fall back to offline snapshot explicitly on upstream outage when caller requested auto
        if (mode !== 'auto') {
          sendError(res, err);
          return;
        }
      }
    }

    if (mode === 'live') {
      sendError(
        res,
        new LiteAnimeError('NOT_CONFIGURED', 'LITEANIME_API_KEY is not configured in server environment.', {
          status: 501,
        }),
      );
      return;
    }

    try {
      const snapshot = await getSnapshot();
      const record = snapshot.resolveByTitle(title, season);
      res.json({
        source: 'offline_fixture',
        warning: 'Resolved from offline /catalogue.lat.gz fixture (not a complete catalogue).',
        record,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // Translate across providers (reuses cached live resolution first, then offline snapshot)
  app.get('/api/liteanime/translate', async (req, res) => {
    const from = (typeof req.query['from'] === 'string' ? req.query['from'] : 'lite') as ProviderName;
    const id = typeof req.query['id'] === 'string' ? req.query['id'] : '';
    const to = (typeof req.query['to'] === 'string' ? req.query['to'] : 'mal') as ProviderName;
    const format = (typeof req.query['format'] === 'string' ? req.query['format'] : 'json') as TranslateFormat;

    if (!id) {
      res.status(400).json({ error: 'Query parameter "id" is required.', errorKind: 'MALFORMED_RESPONSE' });
      return;
    }

    try {
      const cachedRow = client.getCachedByProvider(from, id);
      if (cachedRow) {
        const value = client.translateCached(cachedRow.id, to, format);
        if (value !== null) {
          res.json({ source: 'live_cache', value });
          return;
        }
      }
      const snapshot = await getSnapshot();
      const value = snapshot.translate({ from, id, to, format });
      res.json({ source: 'offline_fixture', value });
    } catch (err) {
      sendError(res, err);
    }
  });

  // Title & ID search returning ambiguous matches + season options (preserves leading zeroes & Unicode)
  app.get('/api/liteanime/search', async (req, res) => {
    const q = typeof req.query['q'] === 'string' ? req.query['q'] : '';
    const seasonRaw = typeof req.query['season'] === 'string' ? req.query['season'].trim() : '';
    const limitRaw = typeof req.query['limit'] === 'string' ? req.query['limit'].trim() : '';
    const season = seasonRaw && /^\d+$/.test(seasonRaw) ? Number(seasonRaw) : undefined;
    const limit = limitRaw && /^\d+$/.test(limitRaw) ? Number(limitRaw) : 20;

    if (!q.trim()) {
      res.json({ query: '', season: season ?? null, ambiguous: false, seasonOptions: [], candidates: [] });
      return;
    }

    try {
      const snapshot = await getSnapshot();
      const result = snapshot.searchCandidates(q, { season, limit });
      res.json({ source: 'offline_fixture', ...result });
    } catch (err) {
      sendError(res, err);
    }
  });

  // Delegated AI scope verification (GET /api/ai/me)
  app.get('/api/liteanime/ai/me', async (_req, res) => {
    try {
      const info = await client.verifyAiScope();
      res.json({ ok: true, scope: info });
    } catch (err) {
      sendError(res, err);
    }
  });

  // Dashboard personalization or credential request proposal (POST /api/ai/propose with temporary AI bearer token)
  app.post('/api/liteanime/ai/propose', async (req, res) => {
    const credReq = req.body?.credentialRequest;
    if (credReq !== undefined) {
      if (credReq !== 'resolve' && credReq !== 'inference') {
        res.status(400).json({
          error: 'credentialRequest must be "resolve" or "inference".',
          errorKind: 'MALFORMED_RESPONSE',
        });
        return;
      }
      try {
        const result = await client.proposeCredential(credReq);
        res.json({ ok: true, credentialRequest: credReq, ...result });
      } catch (err) {
        sendError(res, err);
      }
      return;
    }

    const rawDash = req.body?.dashboard;
    const dashboard =
      rawDash && typeof rawDash === 'object' && !Array.isArray(rawDash)
        ? {
            widgets: Array.isArray(rawDash.widgets)
              ? rawDash.widgets.filter((w: unknown): w is string => typeof w === 'string').slice(0, 12)
              : ['api', 'activity', 'status', 'versions', 'security'],
            columns:
              typeof rawDash.columns === 'number' && Number.isInteger(rawDash.columns) && rawDash.columns >= 1 && rawDash.columns <= 4
                ? rawDash.columns
                : 2,
            density: rawDash.density === 'comfortable' ? ('comfortable' as const) : ('compact' as const),
          }
        : {
            widgets: ['api', 'activity', 'status', 'versions', 'security'],
            columns: 2,
            density: 'compact' as const,
          };

    try {
      const result = await client.proposeDashboard(dashboard);
      res.json({ ok: true, ...result });
    } catch (err) {
      sendError(res, err);
    }
  });

  // Poll pending AI management request (GET /api/ai/requests?id=<requestId>) using temporary AI bearer token
  app.get('/api/liteanime/ai/requests', async (req, res) => {
    const id = typeof req.query['id'] === 'string' ? req.query['id'].trim() : '';
    if (!id) {
      res.status(400).json({ error: 'Query parameter "id" is required.', errorKind: 'MALFORMED_RESPONSE' });
      return;
    }
    try {
      const result = await client.pollAiRequest(id);
      res.json({ ok: true, request: result });
    } catch (err) {
      sendError(res, err);
    }
  });

  // Authenticated watchlist proxy (watchlist:read scope; reads { sub, watchlist } from /api/oauth/userinfo?client_id=...)
  app.get('/api/liteanime/watchlist', async (req, res) => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const entry = getSessionEntry(sid);
    if (!entry) {
      res.status(401).json({ error: 'Not signed in with LiteAnime.', errorKind: 'AUTH_ERROR' });
      return;
    }
    try {
      const authCheck = validateLiteAnimeAuthBaseUrl(resolveRawAuthBaseUrl(), {
        liteAnimeOrigin: client.origin,
        redirectUri: resolveRedirectUri(),
        requestHost: req.get('x-forwarded-host') || req.get('host') || undefined,
      });
      if (!authCheck.ok) {
        res.status(500).json({
          error: authCheck.error,
          errorKind: 'INVALID_AUTHORIZATION_DOMAIN',
        });
        return;
      }
      const cid = entry.clientId || resolveClientId();
      const userinfoUrl = `${authCheck.baseUrl}/api/oauth/userinfo?client_id=${encodeURIComponent(cid)}`;
      const upstreamRes = await fetch(userinfoUrl, {
        headers: {
          Authorization: `Bearer ${entry.accessToken}`,
          Origin: client.origin,
          Accept: 'application/json',
        },
      });
      if (upstreamRes.status === 401 || upstreamRes.status === 403) {
        res.status(upstreamRes.status).json({
          error: 'LiteAnime rejected watchlist access. Please sign in again.',
          errorKind: 'AUTH_ERROR',
        });
        return;
      }
      if (upstreamRes.status === 404) {
        res.status(404).json({
          error: 'No watchlist found for this LiteAnime account.',
          errorKind: 'MISSING_MAPPING',
        });
        return;
      }
      if (upstreamRes.status === 429) {
        const ra = upstreamRes.headers.get('retry-after');
        if (ra) res.setHeader('Retry-After', ra);
        res.status(429).json({
          error: 'LiteAnime rate limit reached.',
          errorKind: 'RATE_LIMITED',
        });
        return;
      }
      if (!upstreamRes.ok) {
        res.status(502).json({
          error: `LiteAnime userinfo endpoint returned HTTP ${upstreamRes.status}.`,
          errorKind: 'UPSTREAM_OUTAGE',
        });
        return;
      }
      const data = (await upstreamRes.json().catch(() => null)) as Record<string, unknown> | null;
      if (!data || typeof data !== 'object') {
        res.status(502).json({
          error: 'Invalid JSON returned from LiteAnime userinfo endpoint.',
          errorKind: 'MALFORMED_RESPONSE',
        });
        return;
      }
      const watchlist = Array.isArray(data['watchlist']) ? data['watchlist'] : entry.watchlist ?? [];
      res.json({
        ok: true,
        scope: entry.scope || resolveScopes(),
        sub: typeof data['sub'] === 'string' ? data['sub'] : entry.user?.sub,
        watchlist,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // LiteAnime community/creator blogs feed (never fabricates posts; validates optional custom baseUrl)
  app.get('/api/liteanime/blogs', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const customBaseRaw = typeof req.query['baseUrl'] === 'string' ? req.query['baseUrl'].trim() : '';
    let resolvedCustomBase: string | undefined;
    if (customBaseRaw) {
      const check = isSafePublicHttpsUrl(customBaseRaw);
      if (!check.ok) {
        res.status(400).json({ ok: false, error: check.error, blogs: [] });
        return;
      }
      resolvedCustomBase = check.origin;
    }
    try {
      const result = await client.fetchBlogs(resolvedCustomBase);
      res.json({
        ok: true,
        available: result.available,
        endpoint: result.endpoint,
        polledAt: Date.now(),
        blogs: result.blogs,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // Read-only Lexie inference endpoint (NVIDIA Nemotron via LiteAnime, consent v2026-12-27 required)
  app.post('/api/liteanime/lexie', async (req, res) => {
    if (!inferenceEnabled) {
      sendError(
        res,
        new LiteAnimeError(
          'LICENSE_DISABLED',
          'Inference / Lexie license is not enabled for this application.',
          { status: 403 },
        ),
      );
      return;
    }

    const privacyConsentAccepted = req.body?.privacyConsentAccepted === true;
    const privacyConsentVersion =
      typeof req.body?.privacyConsentVersion === 'string'
        ? req.body.privacyConsentVersion.trim()
        : '';

    if (!privacyConsentAccepted || privacyConsentVersion !== LEXIE_PRIVACY_CONSENT_VERSION) {
      sendError(
        res,
        new LiteAnimeError(
          'CONSENT_REQUIRED',
          `Explicit acceptance of privacy consent version ${LEXIE_PRIVACY_CONSENT_VERSION} is required before using Lexie.`,
          { status: 403 },
        ),
      );
      return;
    }

    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const query = title || prompt;
    if (!query) {
      res.status(400).json({ error: 'Query or title is required.', errorKind: 'MALFORMED_RESPONSE' });
      return;
    }
    if (query.length > 500) {
      res.status(400).json({ error: 'Query exceeds maximum length (500 characters).', errorKind: 'MALFORMED_RESPONSE' });
      return;
    }
    if (containsSensitiveData(query)) {
      res.status(400).json({
        error: 'Do not send emails, API keys, or sensitive personal data to Lexie.',
        errorKind: 'MALFORMED_RESPONSE',
      });
      return;
    }

    if (!lexieMinLimit('lexie-app') || !lexieDayLimit('lexie-app')) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({
        error: 'Lexie rate limit reached (3/min, 30/day per app). Please wait before retrying.',
        errorKind: 'RATE_LIMITED',
      });
      return;
    }

    const seasonRaw = req.body?.season;
    const season =
      typeof seasonRaw === 'number' && Number.isInteger(seasonRaw) && seasonRaw >= 0
        ? seasonRaw
        : undefined;

    let candidates: Array<Record<string, unknown>> = [];
    let ambiguous = false;
    let seasonOptions: number[] = [];
    try {
      const snapshot = await getSnapshot();
      const matched = snapshot.searchCandidates(query, { season, limit: 8 });
      candidates = matched.candidates as unknown as Array<Record<string, unknown>>;
      ambiguous = matched.ambiguous;
      seasonOptions = matched.seasonOptions;
    } catch {
      // Non-fatal if fixture lookup fails while upstream runs
    }

    if (client.isConfigured()) {
      try {
        const upstream = await client.lexieInference({
          prompt: query,
          title: title || undefined,
          season,
          privacyConsentAccepted: true,
          privacyConsentVersion: LEXIE_PRIVACY_CONSENT_VERSION,
        });
        res.json({
          source: 'lexie_live',
          privacyConsentVersion: LEXIE_PRIVACY_CONSENT_VERSION,
          ambiguous,
          seasonOptions,
          candidates,
          result: upstream,
        });
        return;
      } catch (err) {
        if (
          err instanceof LiteAnimeError &&
          ['AUTH_ERROR', 'CONSENT_REQUIRED', 'RATE_LIMITED', 'MALFORMED_RESPONSE', 'SYNTHETIC_SAMPLE'].includes(err.kind)
        ) {
          sendError(res, err);
          return;
        }
        // On upstream 404/outage return offline catalogue candidates transparently
      }
    }

    res.json({
      source: 'offline_fixture',
      privacyConsentVersion: LEXIE_PRIVACY_CONSENT_VERSION,
      ambiguous,
      seasonOptions,
      candidates,
      warning: client.isConfigured()
        ? 'Lexie upstream was unavailable; showing cross-provider matches from offline snapshot fixture.'
        : 'LITEANIME_API_KEY not configured on server; showing cross-provider matches from offline snapshot fixture.',
    });
  });

  // Server-side Gemini Interactions API route (keeps GEMINI_API_KEY on server)
  app.post('/api/gemini/generate', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    const systemInstruction =
      typeof req.body?.systemInstruction === 'string' ? req.body.systemInstruction.trim() : undefined;
    if (!prompt) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }
    if (prompt.length > 4000) {
      res.status(400).json({ error: 'Prompt exceeds maximum length (4000 characters).' });
      return;
    }
    const keyInfo = getGeminiKeyFromRequest(req);
    const ai = getGeminiClientForKey(keyInfo.source === 'session' ? keyInfo.key : null);
    if (!ai) {
      res.status(501).json({ error: 'Gemini is not configured. Add your Gemini API key in CryAI Settings or set GEMINI_API_KEY in Settings > Secrets.' });
      return;
    }
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: prompt,
        ...(systemInstruction ? { system_instruction: systemInstruction } : {}),
        store: false,
      });
      res.json({ text: interaction.output_text || '' });
    } catch (err) {
      console.error('Gemini server request error:', redactSecrets(err));
      const msg = err instanceof Error ? redactSecrets(err.message) : 'Gemini request failed.';
      res.status(502).json({ error: msg });
    }
  });

  // Dry-run watch progress migration preserving old IDs for rollback
  app.post('/api/liteanime/migration/dry-run', async (req, res) => {
    const rawItems = req.body?.items;
    if (!Array.isArray(rawItems)) {
      res.status(400).json({ error: 'Expected { items: [] } array.', errorKind: 'MALFORMED_RESPONSE' });
      return;
    }
    if (rawItems.length > 500) {
      res.status(400).json({ error: 'Maximum 500 items per dry-run batch.', errorKind: 'MALFORMED_RESPONSE' });
      return;
    }
    try {
      const snapshot = await getSnapshot();
      const plan = dryRunMigrateProgress(rawItems as LegacyContinueItem[], snapshot);
      res.json(plan);
    } catch (err) {
      sendError(res, err);
    }
  });

  // Conflict-aware AniList & MyAnimeList reconciliation (never writes upstream automatically)
  app.post('/api/liteanime/progress/reconcile', async (req, res) => {
    try {
      const snapshot = await getSnapshot();
      const aniList = req.body?.aniList ?? [];
      const myAnimeList = req.body?.myAnimeList ?? [];
      const result = await reconcileWatchProgress(snapshot, aniList, myAnimeList);
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  // Secret-free OAuth 2.0 Authorization Code + S256 PKCE + browser-bound state
  app.get('/api/auth/url', (_req, res) => {
    if (!loginEnabled) {
      res.status(403).json({
        configured: false,
        errorKind: 'LICENSE_DISABLED',
        error: 'Login & Account license is not enabled for this application.',
      });
      return;
    }

    const clientId = resolveClientId();
    if (!clientId) {
      res.status(501).json({
        configured: false,
        error:
          'LiteAnime OAuth is not configured yet. Set public LITEANIME_CLIENT_ID and LITEANIME_REDIRECT_URI (no client secret needed).',
      });
      return;
    }

    const limit = checkAuthRateLimit(clientId);
    if (!limit.ok) {
      res.setHeader('Retry-After', limit.retryAfter);
      res.status(429).json({ error: limit.msg, errorKind: 'RATE_LIMITED' });
      return;
    }

    const scope = resolveScopes();
    const redirectUri = resolveRedirectUri();
    const pkce = generatePkcePair();
    const state = crypto.randomBytes(32).toString('hex'); // placeholder replaced below

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope,
      state,
      code_challenge: pkce.challenge,
      code_challenge_method: pkce.method,
    });

    const authCheck = buildLiteAnimeAuthorizationUrl(resolveRawAuthBaseUrl(), params, {
      liteAnimeOrigin: client.origin,
      redirectUri,
      requestHost: _req.get('x-forwarded-host') || _req.get('host') || undefined,
    });
    if (!authCheck.ok) {
      res.status(500).json({
        configured: false,
        error: authCheck.error,
        errorKind: 'INVALID_AUTHORIZATION_DOMAIN',
        reason: authCheck.reason,
      });
      return;
    }

    const created = createOAuthState({
      codeVerifier: pkce.verifier,
      redirectUri,
      clientId,
      scope,
    });
    const finalAuthUrl = new URL(authCheck.url);
    finalAuthUrl.searchParams.set('state', created.state);

    const reqProto = (_req.get('x-forwarded-proto') || _req.protocol || 'https').split(',')[0].trim();
    const reqHost = (_req.get('x-forwarded-host') || _req.get('host') || '').split(',')[0].trim();
    let redirectOrigin = '';
    try {
      redirectOrigin = new URL(redirectUri).origin.toLowerCase();
    } catch {
      redirectOrigin = '';
    }
    const requestOrigin = reqHost ? `${reqProto}://${reqHost}`.toLowerCase() : '';
    const isLocalReq = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(requestOrigin);
    const redirectOriginMismatch = Boolean(
      requestOrigin && redirectOrigin && !isLocalReq && requestOrigin !== redirectOrigin,
    );

    res.setHeader('Cache-Control', 'no-store');
    res.cookie(STATE_COOKIE_NAME, created.nonce, {
      ...STATE_COOKIE_BASE,
      maxAge: 10 * 60 * 1000,
    });

    res.json({
      url: finalAuthUrl.toString(),
      redirectUri,
      scope,
      mode: 'pkce_public_client',
      redirectOrigin: redirectOrigin || undefined,
      requestOrigin: requestOrigin || undefined,
      redirectOriginMismatch,
    });
  });

  // Register BOTH /auth/callback and /auth/callback/ per OAuth guidelines
  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientId = resolveClientId();
    const limit = checkAuthRateLimit(clientId || 'liteanime-auth');
    if (!limit.ok) {
      res.setHeader('Retry-After', limit.retryAfter);
      res.status(429).type('html').send(renderOAuthCallbackHtml(false, limit.msg));
      return;
    }
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const incomingRedirectUri =
      typeof req.query['redirect_uri'] === 'string' ? req.query['redirect_uri'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_BASE);

    const stateEntry = !error && code ? consumeOAuthState(state, stateNonce) : null;
    if (!stateEntry || !code) {
      const reason = error
        ? `LiteAnime returned error: ${redactSecrets(error)}`
        : !code
          ? 'Missing authorization code from LiteAnime callback.'
          : !stateNonce
            ? 'Missing OAuth state cookie. Open AniCry directly on the registered callback domain and try again.'
            : 'Invalid or expired OAuth state. Please start Sign In again.';
      console.warn('LiteAnime OAuth callback rejected:', redactSecrets(reason));
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, reason));
      return;
    }

    // Reject wrong/mismatched redirect_uri
    if (!isExactRedirectUriMatch(stateEntry.redirectUri, incomingRedirectUri)) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Redirect URI mismatch'));
      return;
    }

    // Reject reused single-use authorization codes
    if (!consumeAuthorizationCode(code)) {
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Authorization code has already been used'));
      return;
    }

    try {
      const authCheck = validateLiteAnimeAuthBaseUrl(resolveRawAuthBaseUrl(), {
        liteAnimeOrigin: client.origin,
        redirectUri: stateEntry.redirectUri,
        requestHost: req.get('x-forwarded-host') || req.get('host') || undefined,
      });
      if (!authCheck.ok) {
        res
          .status(500)
          .type('html')
          .send(renderOAuthCallbackHtml(false, authCheck.error));
        return;
      }

      // Secret-free PKCE token exchange (NO client_secret sent)
      const tokenResp = await fetch(`${authCheck.baseUrl}/api/oauth/token`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: client.origin,
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: stateEntry.clientId || clientId,
          code,
          code_verifier: stateEntry.codeVerifier,
          redirect_uri: stateEntry.redirectUri,
        }),
      });

      const tokenData = (await tokenResp.json().catch(() => ({}))) as {
        access_token?: string;
        expires_in?: number;
        scope?: string;
        error?: string;
      };

      if (!tokenResp.ok || !tokenData.access_token) {
        const msg = redactSecrets(tokenData.error || 'Token exchange failed');
        res.status(tokenResp.status === 401 || tokenResp.status === 403 ? tokenResp.status : 400)
          .type('html')
          .send(renderOAuthCallbackHtml(false, msg));
        return;
      }

      // Fetch userinfo ({ sub, watchlist }) with required client_id query param and registered Origin
      const userinfoClientId = stateEntry.clientId || clientId;
      let user: { id?: string; sub?: string; name?: string } | undefined;
      let watchlist: unknown[] | undefined;
      try {
        const uRes = await fetch(
          `${authCheck.baseUrl}/api/oauth/userinfo?client_id=${encodeURIComponent(userinfoClientId)}`,
          {
            headers: {
              Authorization: `Bearer ${tokenData.access_token}`,
              Origin: client.origin,
            },
          },
        );
        if (uRes.ok) {
          const uJson = (await uRes.json()) as Record<string, unknown>;
          const sub =
            typeof uJson['sub'] === 'string'
              ? uJson['sub']
              : typeof uJson['id'] === 'string'
                ? uJson['id']
                : undefined;
          if (Array.isArray(uJson['watchlist'])) {
            watchlist = uJson['watchlist'];
          }
          user = {
            id: sub,
            sub,
            name: sub ? `LiteAnime (${sub.slice(0, 8)})` : 'LiteAnime User',
          };
        }
      } catch {
        // Non-fatal userinfo fetch
      }

      // Match LiteAnime's 1-hour access token lifetime strictly (no 7-day extension, no refresh token)
      const expiresInMs =
        typeof tokenData.expires_in === 'number' &&
        Number.isFinite(tokenData.expires_in) &&
        tokenData.expires_in > 0
          ? Math.min(Math.floor(tokenData.expires_in * 1000), SESSION_TTL_MS)
          : SESSION_TTL_MS;

      const sessionId = crypto.randomBytes(32).toString('hex');
      saveSessionToken(sessionId, tokenData.access_token, {
        clientId: userinfoClientId,
        scope: tokenData.scope || stateEntry.scope || resolveScopes(),
        watchlist,
        user,
        ttlMs: expiresInMs,
      });

      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...BASE_COOKIE_OPTIONS,
        maxAge: expiresInMs,
      });
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error('LiteAnime OAuth callback error:', redactSecrets(err));
      // Never return 502/503/504 from callback
      res.status(500).type('html').send(renderOAuthCallbackHtml(false, 'Token exchange failed'));
    }
  });

  app.get('/api/auth/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const entry = getSessionEntry(sid);
    const redirectUri = resolveRedirectUri();
    const authCheck = validateLiteAnimeAuthBaseUrl(resolveRawAuthBaseUrl(), {
      liteAnimeOrigin: client.origin,
      redirectUri,
      requestHost: req.get('x-forwarded-host') || req.get('host') || undefined,
    });
    res.json({
      connected: Boolean(entry),
      user: entry?.user ?? null,
      scope: entry?.scope ?? null,
      oauthConfigured: Boolean(resolveClientId() && loginEnabled && authCheck.ok),
      authBaseUrlValid: authCheck.ok,
      authBaseUrlError: authCheck.ok ? null : authCheck.error,
      oauthScopes: resolveScopes(),
      redirectUri,
      loginEnabled,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    deleteSessionToken(sid);
    res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
    res.json({ ok: true });
  });

  // Per-session Gemini API key management (kept in server memory, never returned in plaintext)
  app.get('/api/cryai/gemini-key/status', (req, res) => {
    const info = getGeminiKeyFromRequest(req);
    res.json({
      configured: Boolean(info.key),
      source: info.source,
      masked: info.masked,
    });
  });

  app.post('/api/cryai/gemini-key', (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    const rawKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    if (rawKey.length > 256) {
      res.status(400).json({ error: 'API key exceeds maximum length.' });
      return;
    }
    if (rawKey && !/^[A-Za-z0-9._\-]{12,256}$/.test(rawKey)) {
      res.status(400).json({ error: 'API key format looks invalid.' });
      return;
    }
    setGeminiSessionKey(req, res, rawKey);
    const info = getGeminiKeyFromRequest(req);
    res.json({
      ok: true,
      configured: Boolean(info.key),
      source: info.source,
      masked: info.masked,
    });
  });

  // Real server-side update check (AniCry Build 2.3 · ToonUI 4.0)
  app.get('/api/updates/check', async (req, res) => {
    const force = req.query['force'] === '1' || req.query['force'] === 'true';
    const result = await checkServerUpdates(force);
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  });

  // Real downloads info, file sizes & edition comparison matrix
  app.get('/api/downloads/info', (_req, res) => {
    res.json(getDownloadsCatalog());
  });

  // Direct file download (for browser & Cry.md AI links that auto-close tab)
  app.get(['/api/downloads/file', '/download/:edition'], (req, res) => {
    const rawEd = String(req.params['edition'] || req.query['edition'] || 'local').toLowerCase();
    if (rawEd === 'config' || rawEd === 'config.json') {
      res.setHeader('Cache-Control', 'no-store');
      res.status(403).json({
        error: 'Hosted configuration is encrypted and protected to prevent API key exposure.',
        protected: true,
      });
      return;
    }
    const edition = ['local', 'hosted', 'portable'].includes(rawEd) ? rawEd : 'local';
    const isDirectPage = req.query['direct'] === '1' || req.query['autoClose'] === '1';

    if (isDirectPage) {
      const attachUrl = `/api/downloads/file?edition=${encodeURIComponent(edition)}`;
      const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Downloading AniCry ${edition}...</title></head><body style="margin:0;min-height:100vh;background:#07070c;color:#fff;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;"><div style="max-width:420px;background:#111118;border:1px solid rgba(255,255,255,.12);border-radius:20px;padding:28px;"><h1 style="margin:0 0 8px;font-size:18px;">Starting download…</h1><p style="margin:0 0 18px;color:#a1a1aa;font-size:13px;">Your file manager should open automatically. This tab will close so you can return right to your AI.</p><a id="dl-link" href="${attachUrl}" download style="display:inline-block;background:#fff;color:#000;text-decoration:none;font-weight:700;font-size:12px;padding:10px 18px;border-radius:10px;">Tap here if download didn't start</a></div><script>setTimeout(function(){var a=document.getElementById('dl-link');if(a)a.click();},120);setTimeout(function(){try{window.close();}catch(_){}},1800);</script></body></html>`;
      res.setHeader('Cache-Control', 'no-store');
      res.type('html').send(html);
      return;
    }

    const pkg = buildServerDownloadPayload(edition);
    res.setHeader('Content-Disposition', `attachment; filename="${pkg.filename}"`);
    res.setHeader('Content-Type', pkg.contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.send(pkg.body);
  });

  // Strictly allowlisted proxy for navbar logo video (no SSRF risk)
  app.get('/api/media/logo-video', async (_req, res) => {
    const LOGO_VIDEO_URL = 'https://larpanime.xyz/larpy.mp4';
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const upstream = await fetch(LOGO_VIDEO_URL, {
        headers: { 'User-Agent': `AniCry/${ANICRY_BUILD_VERSION} ToonUI/${TOONUI_VERSION}` },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (!upstream.ok) {
        res.status(502).json({ error: 'Logo video upstream unavailable' });
        return;
      }
      const ct = upstream.headers.get('content-type') || 'video/mp4';
      res.setHeader('Content-Type', ct.startsWith('video/') ? ct : 'video/mp4');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch {
      res.status(504).json({ error: 'Logo video fetch timed out' });
    }
  });

  // Security, VPN & Anti-Bot verification endpoints
  app.get('/api/security/status', (req, res) => {
    const traffic = classifyTraffic(req);
    const clearance = hasValidClearance(req);
    res.json({
      trafficKind: traffic.kind,
      botName: traffic.botName || null,
      reason: traffic.reason,
      cleared: clearance.ok,
      clearanceTier: clearance.tier || null,
      policy: {
        verifiedBots: 'Serve page with descriptive crawler guide footer',
        vpn: 'Allowed after 1 CAPTCHA + cursor movement bot-behavior check',
        otherUnverified: 'Blocked until 2 CAPTCHAs + 60s active UI interaction verification',
      },
    });
  });

  app.post('/api/security/challenge', (req, res) => {
    const requested = String(req.body?.tier || '').toLowerCase();
    const traffic = classifyTraffic(req);
    const tier: 'vpn' | 'blocked' =
      requested === 'vpn' || requested === 'blocked'
        ? requested
        : traffic.kind === 'vpn'
          ? 'vpn'
          : 'blocked';
    const ch = createChallenge(tier);
    res.json(ch);
  });

  app.post('/api/security/verify-captcha', (req, res) => {
    const challengeId = String(req.body?.challengeId || '');
    const token = String(req.body?.token || '');
    const answer = Number(req.body?.answer);
    const cursorPoints = req.body?.cursorPoints;

    const session = getChallengeSession(challengeId);
    if (!session) {
      res.status(404).json({ error: 'Challenge expired or not found.' });
      return;
    }

    if (session.tier === 'vpn') {
      const analysis = analyzeCursorPoints(cursorPoints);
      session.botScore = analysis.score;
      session.cursorPoints = Array.isArray(cursorPoints) ? cursorPoints.length : 0;
      if (!verifySignedPuzzle(challengeId, token, answer)) {
        res.status(400).json({
          ok: false,
          error: 'Incorrect CAPTCHA answer.',
          botScore: analysis.score,
          mathPuzzle: generateSignedPuzzle(challengeId, session.captchasPassed + 1),
        });
        return;
      }
      session.captchasPassed += 1;
      if (analysis.isBotLike) {
        // Still allow VPN user to retry with natural movement + second puzzle
        res.json({
          ok: true,
          needsRetry: true,
          reason: analysis.reason,
          botScore: analysis.score,
          captchasPassed: session.captchasPassed,
          captchasRequired: session.captchasRequired,
          mathPuzzle: generateSignedPuzzle(challengeId, session.captchasPassed + 1),
        });
        return;
      }
      issueClearanceCookie(res, 'vpn_verified');
      deleteChallengeSession(challengeId);
      res.json({
        ok: true,
        cleared: true,
        tier: 'vpn_verified',
        botScore: analysis.score,
        reason: analysis.reason,
      });
      return;
    }

    // Blocked / suspicious tier: require 2 CAPTCHAs + 60s interaction verification
    if (!verifySignedPuzzle(challengeId, token, answer)) {
      res.status(400).json({
        ok: false,
        error: 'Incorrect CAPTCHA answer.',
        captchasPassed: session.captchasPassed,
        captchasRequired: session.captchasRequired,
        mathPuzzle: generateSignedPuzzle(challengeId, session.captchasPassed + 1),
      });
      return;
    }
    session.captchasPassed += 1;
    if (session.captchasPassed < session.captchasRequired) {
      res.json({
        ok: true,
        cleared: false,
        captchasPassed: session.captchasPassed,
        captchasRequired: session.captchasRequired,
        nextStage: 'captcha_2',
        mathPuzzle: generateSignedPuzzle(challengeId, session.captchasPassed + 1),
      });
      return;
    }
    if (!session.interactionStartedAt) {
      session.interactionStartedAt = Date.now();
    }
    res.json({
      ok: true,
      cleared: false,
      captchasPassed: session.captchasPassed,
      captchasRequired: session.captchasRequired,
      nextStage: 'interaction_60s',
      interactionSecondsRequired: 60,
    });
  });

  app.post('/api/security/telemetry', (req, res) => {
    const challengeId = String(req.body?.challengeId || '');
    const eventsDelta = Math.max(0, Math.min(500, Number(req.body?.eventsDelta || 0)));
    const cursorPoints = req.body?.cursorPoints;
    const session = getChallengeSession(challengeId);
    if (!session) {
      res.status(404).json({ error: 'Challenge expired or not found.' });
      return;
    }
    if (!session.interactionStartedAt) session.interactionStartedAt = Date.now();
    session.interactionEvents += eventsDelta;
    if (Array.isArray(cursorPoints)) {
      const analysis = analyzeCursorPoints(cursorPoints);
      session.cursorPoints = Math.max(session.cursorPoints, cursorPoints.length);
      session.botScore = analysis.score;
    }
    const elapsedSec = Math.floor((Date.now() - session.interactionStartedAt) / 1000);
    res.json({
      ok: true,
      elapsedSec,
      remainingSec: Math.max(0, 60 - elapsedSec),
      interactionEvents: session.interactionEvents,
      botScore: session.botScore,
    });
  });

  app.post('/api/security/decision', (req, res) => {
    const challengeId = String(req.body?.challengeId || '');
    const session = getChallengeSession(challengeId);
    if (!session) {
      res.status(404).json({ error: 'Challenge expired or not found.' });
      return;
    }
    const elapsedSec = session.interactionStartedAt
      ? Math.floor((Date.now() - session.interactionStartedAt) / 1000)
      : 0;
    const sufficientCaptchas = session.captchasPassed >= session.captchasRequired;
    const sufficientTime = session.tier === 'vpn' || elapsedSec >= 60;
    const sufficientInteraction = session.tier === 'vpn' || session.interactionEvents >= 12;
    const acceptableBotScore = session.botScore < 70;

    if (sufficientCaptchas && sufficientTime && sufficientInteraction && acceptableBotScore) {
      issueClearanceCookie(res, session.tier === 'vpn' ? 'vpn_verified' : 'human');
      deleteChallengeSession(challengeId);
      res.json({
        allowed: true,
        decision: 'approved',
        elapsedSec,
        interactionEvents: session.interactionEvents,
        botScore: session.botScore,
      });
      return;
    }

    res.status(403).json({
      allowed: false,
      decision: 'denied',
      reason: !sufficientCaptchas
        ? `Complete ${session.captchasRequired} CAPTCHA checks first.`
        : !sufficientTime
          ? `Continue interacting for ${Math.max(0, 60 - elapsedSec)} more second(s).`
          : !sufficientInteraction
            ? 'Not enough natural UI interactions recorded yet.'
            : 'Automated pointer pattern detected. Try again with natural movement.',
      elapsedSec,
      interactionEvents: session.interactionEvents,
      botScore: session.botScore,
    });
  });

  app.all(/^\/api\/.*/, (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  return app;
}
