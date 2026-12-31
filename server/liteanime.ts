import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

export type LiteAnimeErrorKind =
  | 'NOT_CONFIGURED'
  | 'AUTH_ERROR'
  | 'MISSING_MAPPING'
  | 'SYNTHETIC_SAMPLE'
  | 'MALFORMED_RESPONSE'
  | 'RATE_LIMITED'
  | 'UPSTREAM_OUTAGE'
  | 'LICENSE_DISABLED'
  | 'CONSENT_REQUIRED';

export const LEXIE_PRIVACY_CONSENT_VERSION = '2026-12-27';

export function containsSensitiveData(input: string): boolean {
  const s = String(input || '');
  if (!s) return false;
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(s)) return true;
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(s)) return true;
  if (/(?:la_[a-f0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|Bearer\s+[A-Za-z0-9._~+/=-]{12,})/i.test(s)) return true;
  return false;
}

export class LiteAnimeError extends Error {
  readonly kind: LiteAnimeErrorKind;
  readonly status: number;
  readonly retryAfterMs: number | null;
  readonly uncertainWrite: boolean;

  constructor(
    kind: LiteAnimeErrorKind,
    message: string,
    opts?: { status?: number; retryAfterMs?: number | null; uncertainWrite?: boolean },
  ) {
    super(message);
    this.name = 'LiteAnimeError';
    this.kind = kind;
    this.status = opts?.status ?? 500;
    this.retryAfterMs = opts?.retryAfterMs ?? null;
    this.uncertainWrite = Boolean(opts?.uncertainWrite);
  }
}

export interface TmdbMapping {
  id: number;
  kind: 'tv' | 'movie';
  season: number | null;
  offset: number;
}

export interface LiteAnimeResolvedRecord {
  id: string;
  base: number;
  season: number;
  title: string;
  alias?: string;
  mal: number | null;
  anilist: number | null;
  tmdb: number | null;
  anidb: number | null;
  tmdbMappings: TmdbMapping[];
  sample: boolean;
}

export type ProviderName = 'lite' | 'mal' | 'anilist' | 'tmdb' | 'anidb';
export type TranslateFormat = 'json' | 'id' | 'text';

const ALPHABET = Array.from(
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz£' +
    Array.from({ length: 193 }, (_, i) => String.fromCodePoint(0x4e00 + i)).join(''),
);
const SAMPLE_BASE = 1598; // Encodes to 6£ / 6£2

export function decodeLiteId(id: string): { base: number; season: number } {
  if (typeof id !== 'string') {
    throw new LiteAnimeError('MALFORMED_RESPONSE', 'LiteAnime id must be a string', { status: 502 });
  }
  const chars = Array.from(id);
  if (chars.length < 2 || chars.length > 3) {
    throw new LiteAnimeError('MALFORMED_RESPONSE', 'Invalid LiteAnime id length', { status: 502 });
  }
  const nums = chars.map((c) => ALPHABET.indexOf(c));
  if (nums.some((n) => n < 0) || (chars.length === 3 && nums[2] === 0)) {
    throw new LiteAnimeError('MALFORMED_RESPONSE', 'Invalid LiteAnime id alphabet', { status: 502 });
  }
  return { base: nums[0] * 256 + nums[1], season: nums[2] || 0 };
}

export function isSyntheticSample(record: {
  id?: string;
  base?: number;
  sample?: boolean;
}): boolean {
  if (record.sample === true) return true;
  if (record.base === SAMPLE_BASE) return true;
  if (typeof record.id === 'string') {
    if (record.id === '6£' || record.id.startsWith('6£')) return true;
    try {
      return decodeLiteId(record.id).base === SAMPLE_BASE;
    } catch {
      return false;
    }
  }
  return false;
}

function validateOptionalPositiveId(value: unknown, field: string): number | null {
  if (value === undefined || value === null || value === 0 || value === '') return null;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 4_294_967_295) {
    throw new LiteAnimeError('MALFORMED_RESPONSE', `Invalid ${field} ID in LiteAnime response`, {
      status: 502,
    });
  }
  return value === 0 ? null : value;
}

export function validateResolvedRecord(raw: unknown): LiteAnimeResolvedRecord {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new LiteAnimeError('MALFORMED_RESPONSE', 'Expected object from LiteAnime resolve', {
      status: 502,
    });
  }
  const obj = raw as Record<string, unknown>;
  const id = typeof obj['id'] === 'string' ? obj['id'] : '';
  const decoded = decodeLiteId(id);

  const mappings =
    obj['mappings'] && typeof obj['mappings'] === 'object' && !Array.isArray(obj['mappings'])
      ? (obj['mappings'] as Record<string, unknown>)
      : {};

  if (
    isSyntheticSample({
      id,
      base: typeof obj['base'] === 'number' ? obj['base'] : decoded.base,
      sample: obj['sample'] === true,
    })
  ) {
    throw new LiteAnimeError('SYNTHETIC_SAMPLE', 'Synthetic sample records are excluded', {
      status: 422,
    });
  }

  const title = typeof obj['title'] === 'string' ? obj['title'].trim() : '';
  if (!title) {
    throw new LiteAnimeError('MALFORMED_RESPONSE', 'Missing title in LiteAnime response', {
      status: 502,
    });
  }

  const mal = validateOptionalPositiveId(obj['mal'] ?? mappings['mal'], 'mal');
  const anilist = validateOptionalPositiveId(obj['anilist'] ?? mappings['anilist'], 'anilist');
  const tmdb = validateOptionalPositiveId(obj['tmdb'] ?? mappings['tmdb'], 'tmdb');
  const anidb = validateOptionalPositiveId(obj['anidb'] ?? mappings['anidb'], 'anidb');

  const rawMaps = Array.isArray(obj['tmdbMappings'])
    ? obj['tmdbMappings']
    : Array.isArray(mappings['tmdbMappings'])
      ? mappings['tmdbMappings']
      : [];
  const tmdbMappings: TmdbMapping[] = [];
  for (const m of rawMaps) {
    if (!m || typeof m !== 'object') continue;
    const rec = m as Record<string, unknown>;
    const mapId = validateOptionalPositiveId(rec['id'], 'tmdbMappings.id');
    const kind = rec['kind'] === 'tv' || rec['kind'] === 'movie' ? rec['kind'] : null;
    if (!mapId || !kind) continue;
    const season =
      rec['season'] === null || rec['season'] === undefined
        ? null
        : typeof rec['season'] === 'number' && Number.isInteger(rec['season']) && rec['season'] >= 0
          ? rec['season']
          : null;
    const offset =
      typeof rec['offset'] === 'number' && Number.isInteger(rec['offset']) ? rec['offset'] : 0;
    tmdbMappings.push({ id: mapId, kind, season, offset });
  }

  return {
    id,
    base: decoded.base,
    season: decoded.season,
    title,
    alias: typeof obj['alias'] === 'string' ? obj['alias'] : '',
    mal,
    anilist,
    tmdb,
    anidb,
    tmdbMappings,
    sample: false,
  };
}

export function translateFromResolved(
  row: LiteAnimeResolvedRecord,
  provider: ProviderName,
  format: TranslateFormat = 'json',
): string | number | Record<string, unknown> {
  if (!row || isSyntheticSample(row)) {
    throw new LiteAnimeError('SYNTHETIC_SAMPLE', 'Synthetic sample records are excluded', {
      status: 422,
    });
  }
  decodeLiteId(row.id);
  if (!['lite', 'mal', 'anilist', 'tmdb', 'anidb'].includes(provider)) {
    throw new LiteAnimeError('MALFORMED_RESPONSE', `Unsupported provider: ${provider}`, {
      status: 400,
    });
  }
  if (!['json', 'id', 'text'].includes(format)) {
    throw new LiteAnimeError('MALFORMED_RESPONSE', `Unsupported format: ${format}`, { status: 400 });
  }
  const value = provider === 'lite' ? row.id : row[provider];
  if (value === null || value === undefined || value === 0 || value === '') {
    throw new LiteAnimeError('MISSING_MAPPING', `No ${provider} mapping available for ${row.id}`, {
      status: 404,
    });
  }
  if (format === 'id') return value;
  if (format === 'text') return String(value);
  return {
    id: value,
    provider,
    lite: row.id,
    title: row.title,
    season: row.season,
    ...(provider === 'tmdb' ? { tmdbMappings: row.tmdbMappings } : {}),
  };
}

export function redactSecrets(input: unknown, extraSecrets: string[] = []): string {
  let text = input instanceof Error ? input.message : String(input ?? '');
  for (const s of extraSecrets) {
    if (s && s.length >= 4) {
      text = text.split(s).join('[REDACTED]');
    }
  }
  text = text.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
  text = text.replace(
    /(code_verifier|access_token|refresh_token|client_secret|authorization|cookie|api_key|apiKey)=([^\s&;,"']+)/gi,
    '$1=[REDACTED]',
  );
  return text;
}

export function parseRetryAfterMs(headerValue: string | null, now = Date.now()): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    return Math.max(0, parsedDate - now);
  }
  return null;
}

export interface LiteAnimeClientOptions {
  apiKey?: string;
  aiToken?: string;
  origin?: string;
  baseUrl?: string;
  maxRetries?: number;
  baseBackoffMs?: number;
  maxRetryAfterMs?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

export class LiteAnimeClient {
  private readonly apiKey: string;
  private readonly aiToken: string;
  readonly origin: string;
  readonly baseUrl: string;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly maxRetryAfterMs: number;
  private readonly timeoutMs: number;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly randomFn: () => number;

  private readonly resolveCache = new Map<string, LiteAnimeResolvedRecord>();
  private readonly recordByLiteId = new Map<string, LiteAnimeResolvedRecord>();

  constructor(opts: LiteAnimeClientOptions = {}) {
    this.apiKey = (opts.apiKey ?? process.env['LITEANIME_API_KEY'] ?? '').trim();
    this.aiToken = (opts.aiToken ?? process.env['LITEANIME_AI_TOKEN'] ?? '').trim();
    this.origin = (opts.origin ?? process.env['LITEANIME_ORIGIN'] ?? 'https://anilarp.ai.studio')
      .trim()
      .replace(/\/+$/, '');
    this.baseUrl = (
      opts.baseUrl ??
      process.env['LITEANIME_BASE_URL'] ??
      'https://liteanime-api.sapphiredrake128.chatgpt.site'
    )
      .trim()
      .replace(/\/+$/, '');
    this.maxRetries = Math.max(0, Math.min(5, opts.maxRetries ?? 2));
    this.baseBackoffMs = Math.max(1, opts.baseBackoffMs ?? 250);
    this.maxRetryAfterMs = Math.max(100, opts.maxRetryAfterMs ?? 15_000);
    this.timeoutMs = Math.max(1000, opts.timeoutMs ?? 10_000);
    this.sleepFn = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.randomFn = opts.random ?? Math.random;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  hasAiToken(): boolean {
    return Boolean(this.aiToken);
  }

  private getSecretList(): string[] {
    return [this.apiKey, this.aiToken].filter(Boolean);
  }

  private computeDelayMs(attempt: number, retryAfterMs: number | null): number {
    const exp = this.baseBackoffMs * Math.pow(2, attempt);
    const jitter = Math.floor(this.randomFn() * Math.max(1, Math.min(500, exp)));
    const baseDelay = retryAfterMs !== null ? retryAfterMs + Math.floor(this.randomFn() * 250) : exp + jitter;
    return Math.min(this.maxRetryAfterMs, Math.max(0, baseDelay));
  }

  async requestJson(
    reqPath: string,
    init: { method?: string; body?: string; useAiToken?: boolean; headers?: Record<string, string> } = {},
  ): Promise<unknown> {
    const method = (init.method || 'GET').toUpperCase();
    const isIdempotent = method === 'GET' || method === 'HEAD';
    const token = init.useAiToken ? this.aiToken : this.apiKey;
    if (!token) {
      throw new LiteAnimeError(
        'NOT_CONFIGURED',
        init.useAiToken
          ? 'LITEANIME_AI_TOKEN is not configured in server environment.'
          : 'LITEANIME_API_KEY is not configured in server environment.',
        { status: 501 },
      );
    }

    const url = `${this.baseUrl}${reqPath}`;
    let attempt = 0;

    while (true) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await fetch(url, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            Origin: this.origin,
            Accept: 'application/json',
            ...(init.body ? { 'Content-Type': 'application/json' } : {}),
            ...(init.headers || {}),
          },
          body: init.body,
          signal: controller.signal,
        });

        // Hard stop on 401/403 — never retry unauthorized/forbidden calls
        if (res.status === 401 || res.status === 403) {
          throw new LiteAnimeError(
            'AUTH_ERROR',
            `LiteAnime rejected request with HTTP ${res.status}. Verify key, origin, or delegated scope.`,
            { status: res.status },
          );
        }

        if (res.status === 404) {
          throw new LiteAnimeError('MISSING_MAPPING', 'No mapping found on LiteAnime.', { status: 404 });
        }

        if (res.status === 429) {
          const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'));
          if (!isIdempotent || attempt >= this.maxRetries) {
            throw new LiteAnimeError(
              'RATE_LIMITED',
              'LiteAnime quota or rate limit reached (HTTP 429).',
              { status: 429, retryAfterMs, uncertainWrite: !isIdempotent },
            );
          }
          await this.sleepFn(this.computeDelayMs(attempt, retryAfterMs));
          attempt += 1;
          continue;
        }

        if (res.status >= 500) {
          if (!isIdempotent || attempt >= this.maxRetries) {
            throw new LiteAnimeError(
              'UPSTREAM_OUTAGE',
              `LiteAnime upstream returned HTTP ${res.status}.`,
              { status: res.status, uncertainWrite: !isIdempotent },
            );
          }
          await this.sleepFn(this.computeDelayMs(attempt, null));
          attempt += 1;
          continue;
        }

        if (!res.ok) {
          throw new LiteAnimeError(
            'MALFORMED_RESPONSE',
            `Unexpected LiteAnime HTTP status ${res.status}.`,
            { status: res.status },
          );
        }

        const text = await res.text();
        try {
          return JSON.parse(text);
        } catch {
          throw new LiteAnimeError('MALFORMED_RESPONSE', 'LiteAnime returned invalid JSON.', {
            status: 502,
          });
        }
      } catch (err) {
        if (err instanceof LiteAnimeError) throw err;
        const safeMsg = redactSecrets(err, this.getSecretList());
        if (!isIdempotent || attempt >= this.maxRetries) {
          throw new LiteAnimeError(
            'UPSTREAM_OUTAGE',
            `LiteAnime request failed: ${safeMsg}`,
            { status: 503, uncertainWrite: !isIdempotent },
          );
        }
        await this.sleepFn(this.computeDelayMs(attempt, null));
        attempt += 1;
      } finally {
        clearTimeout(timer);
      }
    }
  }

  async resolveByTitle(title: string, season?: number): Promise<LiteAnimeResolvedRecord> {
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) {
      throw new LiteAnimeError('MALFORMED_RESPONSE', 'Title query parameter is required.', {
        status: 400,
      });
    }
    const cacheKey = `${cleanTitle.toLowerCase()}::${season ?? ''}`;
    const cached = this.resolveCache.get(cacheKey);
    if (cached) return cached;

    let reqPath = `/api/resolve?title=${encodeURIComponent(cleanTitle)}`;
    if (season !== undefined && Number.isInteger(season)) {
      reqPath += `&season=${encodeURIComponent(String(season))}`;
    }

    const raw = await this.requestJson(reqPath);
    const record = validateResolvedRecord(raw);
    this.resolveCache.set(cacheKey, record);
    this.recordByLiteId.set(record.id, record);
    return record;
  }

  translateCached(
    liteId: string,
    provider: ProviderName,
    format: TranslateFormat = 'json',
  ): string | number | Record<string, unknown> | null {
    const cached = this.recordByLiteId.get(liteId);
    if (!cached) return null;
    return translateFromResolved(cached, provider, format);
  }

  getCachedByProvider(provider: ProviderName, id: string): LiteAnimeResolvedRecord | null {
    for (const rec of this.recordByLiteId.values()) {
      if (provider === 'lite' && rec.id === id) return rec;
      if (provider !== 'lite' && rec[provider] !== null && String(rec[provider]) === String(id)) {
        return rec;
      }
    }
    return null;
  }

  async verifyAiScope(): Promise<Record<string, unknown>> {
    const data = await this.requestJson('/api/ai/me', { useAiToken: true });
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new LiteAnimeError('MALFORMED_RESPONSE', 'Invalid /api/ai/me payload.', { status: 502 });
    }
    return data as Record<string, unknown>;
  }

  async proposeDashboard(
    dashboard: {
      widgets: string[];
      columns: number;
      density: 'compact' | 'comfortable';
    } = {
      widgets: ['api', 'activity', 'status', 'versions', 'security'],
      columns: 2,
      density: 'compact',
    },
  ): Promise<{ reviewUrl: string | null; proposal: Record<string, unknown> }> {
    const data = await this.requestJson('/api/ai/propose', {
      method: 'POST',
      useAiToken: true,
      body: JSON.stringify({ dashboard }),
    });
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new LiteAnimeError('MALFORMED_RESPONSE', 'Invalid /api/ai/propose payload.', { status: 502 });
    }
    const rec = data as Record<string, unknown>;
    const reviewUrl = typeof rec['reviewUrl'] === 'string' ? rec['reviewUrl'] : null;
    return { reviewUrl, proposal: rec };
  }

  async proposeCredential(
    credentialRequest: 'resolve' | 'inference',
  ): Promise<{ reviewUrl: string | null; requestId: string | null; proposal: Record<string, unknown> }> {
    if (credentialRequest !== 'resolve' && credentialRequest !== 'inference') {
      throw new LiteAnimeError(
        'MALFORMED_RESPONSE',
        'credentialRequest must be "resolve" or "inference".',
        { status: 400 },
      );
    }
    const data = await this.requestJson('/api/ai/propose', {
      method: 'POST',
      useAiToken: true,
      body: JSON.stringify({ credentialRequest }),
    });
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new LiteAnimeError('MALFORMED_RESPONSE', 'Invalid /api/ai/propose payload.', { status: 502 });
    }
    const rec = data as Record<string, unknown>;
    const reviewUrl = typeof rec['reviewUrl'] === 'string' ? rec['reviewUrl'] : null;
    const requestId =
      typeof rec['requestId'] === 'string'
        ? rec['requestId']
        : typeof rec['id'] === 'string'
          ? rec['id']
          : null;
    return { reviewUrl, requestId, proposal: rec };
  }

  async pollAiRequest(requestId: string): Promise<Record<string, unknown>> {
    const cleanId = String(requestId || '').trim();
    if (!cleanId || cleanId.length > 128) {
      throw new LiteAnimeError('MALFORMED_RESPONSE', 'Valid request id is required.', { status: 400 });
    }
    const data = await this.requestJson(
      `/api/ai/requests?id=${encodeURIComponent(cleanId)}`,
      { useAiToken: true },
    );
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new LiteAnimeError('MALFORMED_RESPONSE', 'Invalid /api/ai/requests payload.', { status: 502 });
    }
    return data as Record<string, unknown>;
  }

  async lexieInference(opts: {
    prompt: string;
    title?: string;
    season?: number;
    privacyConsentAccepted: boolean;
    privacyConsentVersion: string;
  }): Promise<Record<string, unknown>> {
    if (!opts.privacyConsentAccepted || opts.privacyConsentVersion !== LEXIE_PRIVACY_CONSENT_VERSION) {
      throw new LiteAnimeError(
        'CONSENT_REQUIRED',
        `Explicit acceptance of privacy consent version ${LEXIE_PRIVACY_CONSENT_VERSION} is required before using Lexie.`,
        { status: 403 },
      );
    }
    const cleanPrompt = String(opts.prompt || opts.title || '').trim();
    if (!cleanPrompt) {
      throw new LiteAnimeError('MALFORMED_RESPONSE', 'Prompt or title is required for Lexie.', {
        status: 400,
      });
    }
    if (containsSensitiveData(cleanPrompt)) {
      throw new LiteAnimeError(
        'MALFORMED_RESPONSE',
        'Please remove emails, keys, or other sensitive data before sending to Lexie.',
        { status: 400 },
      );
    }

    const payload: Record<string, unknown> = {
      query: cleanPrompt,
      title: opts.title ? String(opts.title).trim() : cleanPrompt,
      privacyConsentVersion: LEXIE_PRIVACY_CONSENT_VERSION,
      mode: 'read_only_mapping',
    };
    if (typeof opts.season === 'number' && Number.isInteger(opts.season) && opts.season >= 0) {
      payload['season'] = opts.season;
    }

    const data = await this.requestJson('/api/inference/lexie', {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: {
        'X-LiteAnime-Privacy-Consent-Version': LEXIE_PRIVACY_CONSENT_VERSION,
      },
    });
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new LiteAnimeError('MALFORMED_RESPONSE', 'Invalid Lexie inference response.', {
        status: 502,
      });
    }
    return data as Record<string, unknown>;
  }

  async fetchBlogs(customBaseUrl?: string): Promise<{
    available: boolean;
    endpoint: string | null;
    blogs: LiteAnimeBlogPost[];
  }> {
    const base = (customBaseUrl || this.baseUrl).trim().replace(/\/+$/, '');
    const endpoints = ['/api/blogs', '/api/posts', '/blogs.json'];
    for (const ep of endpoints) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(this.timeoutMs, 7000));
      try {
        const headers: Record<string, string> = {
          Origin: this.origin,
          Accept: 'application/json',
        };
        if (this.apiKey && !customBaseUrl) {
          headers['Authorization'] = `Bearer ${this.apiKey}`;
        }
        const res = await fetch(`${base}${ep}`, {
          method: 'GET',
          headers,
          redirect: 'error',
          signal: controller.signal,
        });
        if (res.status === 404 || res.status === 405) {
          continue;
        }
        if (!res.ok) {
          continue;
        }
        const raw = await res.json().catch(() => null);
        const blogs = normalizeLiteAnimeBlogsPayload(raw);
        if (blogs !== null) {
          return { available: true, endpoint: ep, blogs };
        }
      } catch {
        // Ignore single endpoint failure and try fallback path
      } finally {
        clearTimeout(timer);
      }
    }
    return { available: false, endpoint: null, blogs: [] };
  }
}

export interface LiteAnimeBlogPost {
  id: string;
  title: string;
  excerpt: string;
  content: string;
  username: string;
  avatar: string | null;
  publishedAt: string | null;
  url: string | null;
}

export function isSafePublicHttpsUrl(rawUrl: string): { ok: true; origin: string } | { ok: false; error: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { ok: false, error: 'Custom blog URL is empty.' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Custom blog URL is malformed.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Custom API URL must use HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Custom API URL must not include credentials.' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    !host.includes('.') ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === '::1' ||
    /^\[?(fc|fd|fe80)/i.test(host)
  ) {
    return { ok: false, error: 'Custom API URL cannot target private or local network hosts.' };
  }
  return { ok: true, origin: parsed.origin };
}

export function normalizeLiteAnimeBlogsPayload(raw: unknown): LiteAnimeBlogPost[] | null {
  if (!raw) return null;
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'object' && !Array.isArray(raw)
      ? ((raw as Record<string, unknown>)['blogs'] ??
          (raw as Record<string, unknown>)['posts'] ??
          (raw as Record<string, unknown>)['items'] ??
          (raw as Record<string, unknown>)['data'])
      : null;
  if (!Array.isArray(list)) return null;
  const out: LiteAnimeBlogPost[] = [];
  for (let i = 0; i < list.length && out.length < 50; i += 1) {
    const item = list[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const authorObj =
      rec['author'] && typeof rec['author'] === 'object' && !Array.isArray(rec['author'])
        ? (rec['author'] as Record<string, unknown>)
        : rec['user'] && typeof rec['user'] === 'object' && !Array.isArray(rec['user'])
          ? (rec['user'] as Record<string, unknown>)
          : null;
    const rawUsername = String(
      rec['username'] ??
        rec['authorUsername'] ??
        rec['handle'] ??
        authorObj?.['username'] ??
        authorObj?.['handle'] ??
        authorObj?.['name'] ??
        (typeof rec['author'] === 'string' ? rec['author'] : '') ??
        '',
    ).trim();
    const title = String(rec['title'] ?? rec['headline'] ?? rec['subject'] ?? '').trim().slice(0, 180);
    const content = String(rec['content'] ?? rec['body'] ?? rec['text'] ?? rec['message'] ?? rec['description'] ?? '').trim().slice(0, 8000);
    const rawExcerpt = String(rec['excerpt'] ?? rec['summary'] ?? '').trim();
    const excerpt = (rawExcerpt || content).replace(/\s+/g, ' ').trim().slice(0, 220);
    if (!title && !content) continue;
    const id = String(rec['id'] ?? rec['slug'] ?? rec['_id'] ?? `${rawUsername || 'post'}_${title}_${rec['publishedAt'] ?? rec['createdAt'] ?? i}`).slice(0, 140);
    const rawUrl = typeof rec['url'] === 'string' ? rec['url'].trim() : '';
    const safePostUrl = rawUrl && /^https:\/\//i.test(rawUrl) ? rawUrl.slice(0, 500) : null;
    const rawAvatar =
      typeof rec['avatar'] === 'string'
        ? rec['avatar'].trim()
        : typeof authorObj?.['avatar'] === 'string'
          ? String(authorObj['avatar']).trim()
          : '';
    const safeAvatar = rawAvatar && /^https:\/\//i.test(rawAvatar) ? rawAvatar.slice(0, 500) : null;
    const publishedRaw = rec['publishedAt'] ?? rec['createdAt'] ?? rec['created_at'] ?? rec['date'] ?? null;
    const publishedAt = publishedRaw ? String(publishedRaw).slice(0, 64) : null;
    out.push({
      id,
      title: title || excerpt.slice(0, 72) || 'Post',
      excerpt,
      content: content || excerpt,
      username: rawUsername && rawUsername.toLowerCase() !== 'liteanime blogs' ? rawUsername.slice(0, 48) : 'Unknown User',
      avatar: safeAvatar,
      publishedAt,
      url: safePostUrl,
    });
  }
  return out;
}

export interface SearchCandidatesResult {
  query: string;
  season: number | null;
  ambiguous: boolean;
  seasonOptions: number[];
  candidates: LiteAnimeResolvedRecord[];
}

export interface OfflineSnapshotAPI {
  rowCount: number;
  isFixture: true;
  translate: (opts: {
    from: ProviderName;
    id: string;
    to: ProviderName;
    format?: TranslateFormat | 'all';
  }) => unknown;
  resolveByTitle: (title: string, season?: number) => LiteAnimeResolvedRecord;
  searchCandidates: (
    query: string,
    opts?: { season?: number; limit?: number },
  ) => SearchCandidatesResult;
  rawApi: (reqPath: string) => unknown;
}

interface LiteAnimeModule {
  unpack: (bytes: Uint8Array) => Array<Record<string, unknown>>;
  localAPI: (rows: Array<Record<string, unknown>>) => (reqPath: string) => unknown;
  normalizeTitle: (t: string) => string;
  reconcileExports: (
    api: (reqPath: string) => unknown,
    aniList: unknown,
    myAnimeList: unknown,
  ) => { items: Array<Record<string, unknown>>; unmatched: Array<Record<string, unknown>> };
}

let cachedModulePromise: Promise<LiteAnimeModule> | null = null;
async function loadLiteAnimeModule(): Promise<LiteAnimeModule> {
  if (!cachedModulePromise) {
    const modPath = path.resolve('public/liteanime.mjs');
    cachedModulePromise = import(pathToFileURL(modPath).href) as Promise<LiteAnimeModule>;
  }
  return cachedModulePromise;
}

export async function loadOfflineSnapshotAPI(
  snapshotPath = path.resolve('public/catalogue.lat.gz'),
): Promise<OfflineSnapshotAPI> {
  const mod = await loadLiteAnimeModule();
  if (!fs.existsSync(snapshotPath)) {
    throw new LiteAnimeError('UPSTREAM_OUTAGE', 'Offline snapshot /catalogue.lat.gz is missing.', {
      status: 503,
    });
  }
  let bytes = new Uint8Array(fs.readFileSync(snapshotPath));
  if (bytes[0] === 31 && bytes[1] === 139) {
    bytes = new Uint8Array(zlib.gunzipSync(bytes));
  }
  const rows = mod.unpack(bytes);
  const rawApi = mod.localAPI(rows);

  const safeRequest = (reqPath: string): unknown => {
    try {
      const res = rawApi(reqPath);
      if (
        res &&
        typeof res === 'object' &&
        (res as Record<string, unknown>)['sample'] === true
      ) {
        throw new LiteAnimeError('SYNTHETIC_SAMPLE', 'Synthetic sample records are excluded.', {
          status: 422,
        });
      }
      return res;
    } catch (err) {
      if (err instanceof LiteAnimeError) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/no match|no mapping/i.test(msg)) {
        throw new LiteAnimeError('MISSING_MAPPING', msg, { status: 404 });
      }
      throw new LiteAnimeError('MALFORMED_RESPONSE', msg, { status: 400 });
    }
  };

  return {
    rowCount: rows.length,
    isFixture: true,
    rawApi,
    translate({ from, id, to, format = 'json' }) {
      if (!['lite', 'mal', 'anilist', 'tmdb', 'anidb'].includes(from)) {
        throw new LiteAnimeError('MALFORMED_RESPONSE', `Unknown source provider: ${from}`, {
          status: 400,
        });
      }
      if (!['lite', 'mal', 'anilist', 'tmdb', 'anidb'].includes(to)) {
        throw new LiteAnimeError('MALFORMED_RESPONSE', `Unknown target provider: ${to}`, {
          status: 400,
        });
      }
      if (from === 'lite' && isSyntheticSample({ id })) {
        throw new LiteAnimeError('SYNTHETIC_SAMPLE', 'Synthetic sample records are excluded.', {
          status: 422,
        });
      }
      // First inspect JSON to catch synthetic samples even when format=id/text
      const checkParams = new URLSearchParams({ from, id: String(id), to: 'lite', format: 'all' });
      const checked = safeRequest(`/v1/translate?${checkParams.toString()}`) as Record<
        string,
        unknown
      >;
      if (isSyntheticSample({ id: String(checked['id'] ?? ''), base: Number(checked['base']), sample: checked['sample'] === true })) {
        throw new LiteAnimeError('SYNTHETIC_SAMPLE', 'Synthetic sample records are excluded.', {
          status: 422,
        });
      }
      const params = new URLSearchParams({ from, id: String(id), to, format });
      return safeRequest(`/v1/translate?${params.toString()}`);
    },
    resolveByTitle(title: string, season?: number): LiteAnimeResolvedRecord {
      const params = new URLSearchParams({ title, format: 'all' });
      if (season !== undefined && Number.isInteger(season)) {
        params.set('season', String(season));
      }
      const raw = safeRequest(`/v1/resolve?${params.toString()}`);
      return validateResolvedRecord(raw);
    },
    searchCandidates(
      query: string,
      opts: { season?: number; limit?: number } = {},
    ): SearchCandidatesResult {
      // Preserve exact string for leading-zero and Unicode LiteAnime ID matching
      const rawQuery = String(query ?? '').trim();
      const normQuery = typeof mod.normalizeTitle === 'function'
        ? mod.normalizeTitle(rawQuery)
        : rawQuery.normalize('NFKC').toLowerCase().replace(/[\s_-]+/g, ' ').trim();
      const maxResults = Math.max(1, Math.min(50, opts.limit ?? 20));
      const filterSeason =
        typeof opts.season === 'number' && Number.isInteger(opts.season) && opts.season >= 0
          ? opts.season
          : null;

      if (!rawQuery) {
        return { query: '', season: filterSeason, ambiguous: false, seasonOptions: [], candidates: [] };
      }

      const exactIdMatches: Array<Record<string, unknown>> = [];
      const exactTitleMatches: Array<Record<string, unknown>> = [];
      const partialMatches: Array<Record<string, unknown>> = [];

      for (const r of rows) {
        const idStr = String(r['id'] ?? '');
        const baseNum = Number(r['base']);
        if (isSyntheticSample({ id: idStr, base: baseNum, sample: r['sample'] === true })) {
          continue;
        }
        const titleStr = String(r['title'] ?? '');
        const aliasStr = String(r['alias'] ?? '');
        const normTitle = typeof mod.normalizeTitle === 'function'
          ? mod.normalizeTitle(titleStr)
          : titleStr.normalize('NFKC').toLowerCase().replace(/[\s_-]+/g, ' ').trim();
        const normAlias = typeof mod.normalizeTitle === 'function'
          ? mod.normalizeTitle(aliasStr)
          : aliasStr.normalize('NFKC').toLowerCase().replace(/[\s_-]+/g, ' ').trim();

        // Exact LiteAnime ID preserves leading zeroes (e.g. "00") and Unicode characters
        if (idStr === rawQuery) {
          exactIdMatches.push(r);
          continue;
        }
        if (normQuery && (normTitle === normQuery || normAlias === normQuery)) {
          exactTitleMatches.push(r);
          continue;
        }
        if (
          normQuery &&
          (normTitle.includes(normQuery) || normAlias.includes(normQuery)) &&
          partialMatches.length < maxResults * 3
        ) {
          partialMatches.push(r);
        }
      }

      let pool =
        exactIdMatches.length > 0
          ? exactIdMatches
          : exactTitleMatches.length > 0
            ? exactTitleMatches
            : partialMatches;

      const seasonSet = new Set<number>();
      for (const r of pool) {
        const sVal = Number(r['season'] ?? 0);
        if (Number.isInteger(sVal) && sVal >= 0) seasonSet.add(sVal);
      }
      const seasonOptions = Array.from(seasonSet).sort((a, b) => a - b);

      if (filterSeason !== null) {
        pool = pool.filter((r) => Number(r['season'] ?? 0) === filterSeason);
      }

      const candidates: LiteAnimeResolvedRecord[] = [];
      for (const r of pool) {
        if (candidates.length >= maxResults) break;
        try {
          candidates.push(validateResolvedRecord(r));
        } catch {
          // Skip malformed or sample rows safely
        }
      }

      return {
        query: rawQuery,
        season: filterSeason,
        ambiguous: candidates.length > 1,
        seasonOptions,
        candidates,
      };
    },
  };
}

export interface LegacyContinueItem {
  id: string | number;
  type?: string;
  title?: string;
  season?: number;
  episode?: number;
  progress?: number;
  duration?: number;
  ts?: number;
  [key: string]: unknown;
}

export interface MigratedProgressItem extends LegacyContinueItem {
  legacy_id: string | number;
  legacy_type: string;
  lite_id: string | null;
  mal_id: number | null;
  anilist_id: number | null;
  tmdb_id: number | null;
  match_status: 'matched' | 'unmatched' | 'excluded_sample';
  match_reason?: string;
}

export interface DryRunMigrationPlan {
  dryRun: true;
  generatedAt: string;
  snapshotFixture: boolean;
  summary: {
    total: number;
    matched: number;
    unmatched: number;
    excludedSamples: number;
  };
  migrated: MigratedProgressItem[];
  unmatched: Array<{ legacy_id: string | number; title?: string; reason: string }>;
  rollbackMap: Record<string, LegacyContinueItem>;
}

export function dryRunMigrateProgress(
  items: LegacyContinueItem[],
  snapshot: OfflineSnapshotAPI,
): DryRunMigrationPlan {
  const migrated: MigratedProgressItem[] = [];
  const unmatched: DryRunMigrationPlan['unmatched'] = [];
  const rollbackMap: Record<string, LegacyContinueItem> = {};
  let matchedCount = 0;
  let excludedSamples = 0;

  for (const item of items) {
    const legacyId = item.id;
    const legacyType = String(item.type || 'tv');
    const rollbackKey = `${legacyType}:${legacyId}`;
    rollbackMap[rollbackKey] = { ...item };

    let resolved: LiteAnimeResolvedRecord | null = null;
    let excluded = false;
    let reason = 'No match in snapshot fixture';

    // Try typed TMDB+season lookup first, then typed TMDB, then raw TMDB ID, then title
    const numericId = /^\d+$/.test(String(legacyId)) ? String(legacyId) : '';
    const kind = legacyType === 'movie' ? 'movie' : 'tv';
    const candidates: Array<{ from: ProviderName; id: string }> = [];
    if (numericId) {
      if (typeof item.season === 'number' && Number.isInteger(item.season) && item.season >= 0) {
        candidates.push({ from: 'tmdb', id: `${kind}:${numericId}:${item.season}` });
      }
      candidates.push({ from: 'tmdb', id: `${kind}:${numericId}` });
      candidates.push({ from: 'tmdb', id: numericId });
    }

    for (const c of candidates) {
      try {
        const raw = snapshot.translate({ from: c.from, id: c.id, to: 'lite', format: 'all' });
        resolved = validateResolvedRecord(raw);
        break;
      } catch (err) {
        if (err instanceof LiteAnimeError && err.kind === 'SYNTHETIC_SAMPLE') {
          excluded = true;
          reason = 'Excluded synthetic sample record';
          break;
        }
        if (err instanceof LiteAnimeError && (err.kind === 'MISSING_MAPPING' || err.kind === 'MALFORMED_RESPONSE')) {
          reason = err.message;
        }
      }
    }

    if (!resolved && !excluded && item.title) {
      const titleAttempts: Array<number | undefined> =
        typeof item.season === 'number' && Number.isInteger(item.season)
          ? [item.season, undefined]
          : [undefined];
      for (const sArg of titleAttempts) {
        try {
          resolved = snapshot.resolveByTitle(item.title, sArg);
          break;
        } catch (err) {
          if (err instanceof LiteAnimeError && err.kind === 'SYNTHETIC_SAMPLE') {
            excluded = true;
            reason = 'Excluded synthetic sample record';
            break;
          } else if (err instanceof LiteAnimeError) {
            reason = err.message;
          }
        }
      }
    }

    if (excluded) {
      excludedSamples += 1;
      migrated.push({
        ...item,
        legacy_id: legacyId,
        legacy_type: legacyType,
        lite_id: null,
        mal_id: null,
        anilist_id: null,
        tmdb_id: null,
        match_status: 'excluded_sample',
        match_reason: reason,
      });
      unmatched.push({ legacy_id: legacyId, title: item.title, reason });
    } else if (resolved) {
      matchedCount += 1;
      migrated.push({
        ...item,
        legacy_id: legacyId,
        legacy_type: legacyType,
        lite_id: resolved.id,
        mal_id: resolved.mal,
        anilist_id: resolved.anilist,
        tmdb_id: resolved.tmdb,
        match_status: 'matched',
      });
    } else {
      unmatched.push({ legacy_id: legacyId, title: item.title, reason });
      migrated.push({
        ...item,
        legacy_id: legacyId,
        legacy_type: legacyType,
        lite_id: null,
        mal_id: null,
        anilist_id: null,
        tmdb_id: numericId ? Number(numericId) : null,
        match_status: 'unmatched',
        match_reason: reason,
      });
    }
  }

  return {
    dryRun: true,
    generatedAt: new Date().toISOString(),
    snapshotFixture: true,
    summary: {
      total: items.length,
      matched: matchedCount,
      unmatched: items.length - matchedCount - excludedSamples,
      excludedSamples,
    },
    migrated,
    unmatched,
    rollbackMap,
  };
}

export function rollbackProgressMigration(
  migrated: MigratedProgressItem[],
  rollbackMap: Record<string, LegacyContinueItem>,
): LegacyContinueItem[] {
  return migrated.map((entry) => {
    const key = `${entry.legacy_type}:${entry.legacy_id}`;
    if (rollbackMap[key]) {
      return { ...rollbackMap[key] };
    }
    const {
      legacy_id,
      legacy_type,
      lite_id: _l,
      mal_id: _m,
      anilist_id: _a,
      tmdb_id: _t,
      match_status: _ms,
      match_reason: _mr,
      ...rest
    } = entry;
    return { ...rest, id: legacy_id, type: legacy_type };
  });
}

export async function reconcileWatchProgress(
  snapshot: OfflineSnapshotAPI,
  aniList: unknown,
  myAnimeList: unknown,
) {
  const mod = await loadLiteAnimeModule();
  const result = mod.reconcileExports(snapshot.rawApi, aniList, myAnimeList);
  // Exclude synthetic sample rows from reconciled items as well
  const items = result.items.filter(
    (r) => !isSyntheticSample({ id: String(r['lite'] ?? '') }),
  );
  return { items, unmatched: result.unmatched, snapshotFixture: true };
}
