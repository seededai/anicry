import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const USED_CODE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_USED_CODES = 5000;
export const SESSION_TTL_MS = 60 * 60 * 1000; // 1 hour (matches LiteAnime access token lifetime)
const MAX_SESSIONS = 5000;

export interface PendingStateEntry {
  nonceHash: string;
  codeVerifier: string;
  redirectUri: string;
  clientId?: string;
  scope?: string;
  expiresAt: number;
}

export interface SessionEntry {
  accessToken: string;
  clientId?: string;
  scope?: string;
  watchlist?: unknown[];
  user?: {
    id?: string;
    sub?: string;
    name?: string;
  };
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __liteanimePendingStates?: Map<string, PendingStateEntry>;
  __liteanimeUsedCodes?: Map<string, number>;
  __liteanimeSessions?: Map<string, SessionEntry>;
};

const pendingStates = (globalStore.__liteanimePendingStates ??= new Map());
const usedCodes = (globalStore.__liteanimeUsedCodes ??= new Map());
const sessions = (globalStore.__liteanimeSessions ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  try {
    return new URL(originHeader).origin === getExpectedOrigin();
  } catch {
    return false;
  }
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

/**
 * Returns the exact configured LITEANIME_REDIRECT_URI if valid,
 * otherwise falls back to `${APP_URL}/auth/callback`.
 */
export function getConfiguredRedirectUri(callbackPath = '/auth/callback'): string {
  const explicit = (process.env['LITEANIME_REDIRECT_URI'] || '').trim();
  if (explicit) {
    try {
      const parsed = new URL(explicit);
      const isHttps = parsed.protocol === 'https:';
      const isLocalHttp =
        parsed.protocol === 'http:' &&
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
      if (isHttps || isLocalHttp) {
        return explicit;
      }
    } catch {
      // Ignore invalid explicit redirect URI and fall back below
    }
  }
  return getRedirectUri(callbackPath);
}

/**
 * Validates that an incoming redirect_uri matches the expected registered URI exactly.
 * If incoming is omitted (standard OAuth callback), returns true.
 */
export function isExactRedirectUriMatch(
  expectedUri: string,
  incomingUri: string | undefined,
): boolean {
  if (incomingUri === undefined || incomingUri === '') return true;
  return incomingUri === expectedUri;
}

export const LITEANIME_EXPECTED_AUTH_ORIGIN = 'https://liteanime-api.sapphiredrake128.chatgpt.site';

export interface AuthBaseUrlContext {
  appUrl?: string;
  liteAnimeOrigin?: string;
  redirectUri?: string;
  requestHost?: string;
}

export type AuthBaseUrlValidationResult =
  | { ok: true; baseUrl: string; origin: string; isLoopback: boolean }
  | { ok: false; error: string; reason: string };

const FORBIDDEN_AUTH_HOST_SUFFIXES = ['larpanime.xyz', 'anilarp.ai.studio', 'run.app'];

function tryParseOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    return new URL(raw.trim()).origin.toLowerCase();
  } catch {
    return null;
  }
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function matchesForbiddenHost(hostname: string): boolean {
  const clean = hostname.toLowerCase().replace(/\.+$/, '');
  return FORBIDDEN_AUTH_HOST_SUFFIXES.some((domain) => clean === domain || clean.endsWith(`.${domain}`));
}

/**
 * Strictly validates LITEANIME_BASE_URL for OAuth authorization, token exchange,
 * and userinfo requests. Never falls back to APP_URL, LITEANIME_ORIGIN, redirectUri,
 * or the incoming request host.
 */
export function validateLiteAnimeAuthBaseUrl(
  rawBaseUrl: string | undefined,
  ctx: AuthBaseUrlContext = {},
): AuthBaseUrlValidationResult {
  const trimmed = (rawBaseUrl ?? '').trim();
  if (!trimmed) {
    return {
      ok: false,
      reason: 'MISSING_LITEANIME_BASE_URL',
      error: `LITEANIME_BASE_URL is not configured. Set it to ${LITEANIME_EXPECTED_AUTH_ORIGIN}.`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      reason: 'INVALID_URL',
      error: `LITEANIME_BASE_URL is not a valid URL. Set it to ${LITEANIME_EXPECTED_AUTH_ORIGIN}.`,
    };
  }

  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return {
      ok: false,
      reason: 'UNEXPECTED_URL_PARTS',
      error: `LITEANIME_BASE_URL must be a bare origin without credentials, query parameters, or hash.`,
    };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  const loopback = isLoopbackHost(hostname);
  const isHttps = parsed.protocol === 'https:';
  const isAllowedHttp = parsed.protocol === 'http:' && loopback;
  if (!isHttps && !isAllowedHttp) {
    return {
      ok: false,
      reason: 'INSECURE_PROTOCOL',
      error: `LITEANIME_BASE_URL must use HTTPS (got ${parsed.protocol}).`,
    };
  }

  const origin = parsed.origin.toLowerCase();

  // Reject any domain matching the app's own website, redirect URI, or runtime host
  const appOrigin = tryParseOrigin(ctx.appUrl ?? process.env['APP_URL']);
  const configuredSiteOrigin = tryParseOrigin(ctx.liteAnimeOrigin ?? process.env['LITEANIME_ORIGIN']);
  const redirectOrigin = tryParseOrigin(ctx.redirectUri);
  const reqHostClean = (ctx.requestHost || '').split(',')[0].trim().toLowerCase().split(':')[0];

  if (matchesForbiddenHost(hostname)) {
    return {
      ok: false,
      reason: 'FORBIDDEN_APP_DOMAIN',
      error: `Invalid LiteAnime authorization domain (${origin}): application and production website domains cannot be used as LITEANIME_BASE_URL. Set LITEANIME_BASE_URL to ${LITEANIME_EXPECTED_AUTH_ORIGIN}.`,
    };
  }

  if (!loopback) {
    if (appOrigin && origin === appOrigin) {
      return {
        ok: false,
        reason: 'MATCHES_APP_URL',
        error: `Invalid LiteAnime authorization domain (${origin}): matches APP_URL. Set LITEANIME_BASE_URL to ${LITEANIME_EXPECTED_AUTH_ORIGIN}.`,
      };
    }
    if (configuredSiteOrigin && origin === configuredSiteOrigin) {
      return {
        ok: false,
        reason: 'MATCHES_SITE_ORIGIN',
        error: `Invalid LiteAnime authorization domain (${origin}): matches LITEANIME_ORIGIN. Set LITEANIME_BASE_URL to ${LITEANIME_EXPECTED_AUTH_ORIGIN}.`,
      };
    }
    if (redirectOrigin && origin === redirectOrigin) {
      return {
        ok: false,
        reason: 'MATCHES_REDIRECT_ORIGIN',
        error: `Invalid LiteAnime authorization domain (${origin}): matches redirect_uri origin. Set LITEANIME_BASE_URL to ${LITEANIME_EXPECTED_AUTH_ORIGIN}.`,
      };
    }
    if (reqHostClean && hostname === reqHostClean) {
      return {
        ok: false,
        reason: 'MATCHES_REQUEST_HOST',
        error: `Invalid LiteAnime authorization domain (${origin}): matches current request host. Set LITEANIME_BASE_URL to ${LITEANIME_EXPECTED_AUTH_ORIGIN}.`,
      };
    }
    if (origin !== LITEANIME_EXPECTED_AUTH_ORIGIN) {
      return {
        ok: false,
        reason: 'UNAPPROVED_AUTH_DOMAIN',
        error: `Invalid LiteAnime authorization domain (${origin}). Set LITEANIME_BASE_URL to ${LITEANIME_EXPECTED_AUTH_ORIGIN}.`,
      };
    }
  }

  return {
    ok: true,
    baseUrl: parsed.origin,
    origin: parsed.origin,
    isLoopback: loopback,
  };
}

/**
 * Constructs the LiteAnime OAuth authorization URL exclusively from a validated LITEANIME_BASE_URL.
 */
export function buildLiteAnimeAuthorizationUrl(
  rawBaseUrl: string | undefined,
  params: URLSearchParams,
  ctx: AuthBaseUrlContext = {},
): { ok: true; url: string; baseUrl: string; origin: string } | { ok: false; error: string; reason: string } {
  const validated = validateLiteAnimeAuthBaseUrl(rawBaseUrl, ctx);
  if (!validated.ok) return validated;
  const authUrl = new URL('/', validated.baseUrl);
  params.forEach((value, key) => {
    authUrl.searchParams.set(key, value);
  });
  return {
    ok: true,
    url: authUrl.toString(),
    baseUrl: validated.baseUrl,
    origin: validated.origin,
  };
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function generatePkcePair(): {
  verifier: string;
  challenge: string;
  method: 'S256';
} {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier, 'ascii').digest('base64url');
  return { verifier, challenge, method: 'S256' };
}

export function createOAuthState(opts: {
  codeVerifier: string;
  redirectUri?: string;
  clientId?: string;
  scope?: string;
}): {
  state: string;
  nonce: string;
} {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    codeVerifier: opts.codeVerifier,
    redirectUri: opts.redirectUri ?? getConfiguredRedirectUri('/auth/callback'),
    clientId: opts.clientId,
    scope: opts.scope,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): PendingStateEntry | null {
  if (!incomingState || !cookieNonce) return null;
  const entry = pendingStates.get(incomingState);
  if (!entry) return null;
  pendingStates.delete(incomingState); // Single-use regardless of nonce match
  if (entry.expiresAt <= Date.now()) return null;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const matches =
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf);
  return matches ? entry : null;
}

/**
 * Records a SHA-256 hash of an authorization code so reused codes are rejected
 * immediately without storing raw authorization codes in memory.
 */
export function consumeAuthorizationCode(code: string | undefined): boolean {
  if (!code || typeof code !== 'string') return false;
  const now = Date.now();
  for (const [k, exp] of usedCodes.entries()) {
    if (exp <= now) usedCodes.delete(k);
  }
  while (usedCodes.size >= MAX_USED_CODES) {
    const oldestKey = usedCodes.keys().next().value;
    if (!oldestKey) break;
    usedCodes.delete(oldestKey);
  }
  const hash = sha256Hex(code);
  if (usedCodes.has(hash)) return false;
  usedCodes.set(hash, now + USED_CODE_TTL_MS);
  return true;
}

export function clearUsedAuthorizationCodesForTest(): void {
  usedCodes.clear();
}

export function saveSessionToken(
  sessionId: string,
  accessToken: string,
  extra?: {
    clientId?: string;
    scope?: string;
    watchlist?: unknown[];
    user?: SessionEntry['user'];
    ttlMs?: number;
  },
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  const requestedTtl =
    typeof extra?.ttlMs === 'number' && Number.isFinite(extra.ttlMs) && extra.ttlMs > 0
      ? extra.ttlMs
      : SESSION_TTL_MS;
  const boundedTtl = Math.min(requestedTtl, SESSION_TTL_MS);
  sessions.set(sessionId, {
    accessToken,
    clientId: extra?.clientId,
    scope: extra?.scope,
    watchlist: extra?.watchlist,
    user: extra?.user,
    expiresAt: now + boundedTtl,
  });
}

export function getSessionEntry(sessionId: string | undefined): SessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function getSessionToken(sessionId: string | undefined): string | null {
  return getSessionEntry(sessionId)?.accessToken ?? null;
}

export function deleteSessionToken(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

/**
 * Sliding-window rate limiter (e.g. 10 req/s prod, 1 req/s & 10 req/min dev).
 */
export function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, number[]>();
  return function allow(key: string, now = Date.now()): boolean {
    const cutoff = now - windowMs;
    const prev = buckets.get(key) || [];
    const active = prev.filter((ts) => ts > cutoff);
    if (active.length >= maxRequests) {
      buckets.set(key, active);
      return false;
    }
    active.push(now);
    buckets.set(key, active);
    if (buckets.size > 5000) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey) buckets.delete(oldestKey);
    }
    return true;
  };
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const safeErrorText = (errorMessage || 'Authentication failed')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const heading = success ? 'Authorization complete' : 'Sign-in could not finish';
  const statusText = success
    ? 'Signed in with LiteAnime. This window will close automatically.'
    : safeErrorText;

  return `<!doctype html>
<html>
  <head><meta charset="utf-8" /><title>LiteAnime OAuth Callback</title></head>
  <body style="background:#09090d;color:#fff;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;">
    <div style="max-width:420px;width:100%;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);border-radius:18px;padding:24px;">
      <h1 style="font-size:18px;margin:0 0 8px;font-weight:800;">${heading}</h1>
      <p style="font-size:13px;line-height:1.5;color:${success ? '#a7f3d0' : '#fca5a5'};margin:0 0 18px;">${statusText}</p>
      <button type="button" onclick="window.close()" style="background:${success ? '#fff' : 'rgba(255,255,255,0.12)'};color:${success ? '#09090d' : '#fff'};border:0;border-radius:10px;padding:9px 18px;font-size:12px;font-weight:700;cursor:pointer;">Close Window</button>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        try {
          if (typeof BroadcastChannel === 'function') {
            var ch = new BroadcastChannel('liteanime_oauth');
            ch.postMessage(msg);
            setTimeout(function () { try { ch.close(); } catch (e) {} }, 300);
          }
        } catch (e) {}
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(msg, window.location.origin);
          }
        } catch (e) {}
        if (${success ? 'true' : 'false'}) {
          if (window.opener && !window.opener.closed) {
            setTimeout(function () { try { window.close(); } catch (e) {} }, 150);
          } else {
            setTimeout(function () { window.location.href = '/'; }, 300);
          }
        }
      })();
    </script>
  </body>
</html>`;
}
