import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';

export const ANICRY_BUILD_VERSION = '2.3';
export const TOONUI_VERSION = '4.0';

// Known verified LLM / search bots allowed to crawl pages with a descriptive footer
const VERIFIED_BOT_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: 'OAI-SearchBot', re: /OAI-SearchBot/i },
  { name: 'ClaudeBot', re: /ClaudeBot|Claude-Web|anthropic-ai/i },
  { name: 'Google-Extended', re: /Google-Extended/i },
  { name: 'PerplexityBot', re: /PerplexityBot|Perplexity-User/i },
  { name: 'Googlebot', re: /Googlebot|AdsBot-Google|Google-InspectionTool/i },
  { name: 'Bingbot', re: /Bingbot|BingPreview/i },
  { name: 'GPTBot', re: /GPTBot/i },
  { name: 'Applebot', re: /Applebot/i },
  { name: 'DuckDuckBot', re: /DuckDuckBot/i },
  { name: 'CCBot', re: /CCBot/i },
];

// VPN / proxy / hosting header or test indicators
const VPN_HEADER_NAMES = ['cf-is-tor', 'x-vpn-detected', 'x-proxy-detected', 'x-hosting-ip'];

// In-memory session stores (no secrets written to disk)
const CLEARANCE_COOKIE_NAME = 'anicry_sec_clearance';
const GEMINI_SESSION_COOKIE = 'anicry_gem_sid';
const clearanceTokens = new Map<string, { tier: 'human' | 'vpn_verified'; expiresAt: number }>();
const challengeSessions = new Map<
  string,
  {
    tier: 'vpn' | 'blocked';
    captchasRequired: number;
    captchasPassed: number;
    interactionStartedAt: number | null;
    interactionEvents: number;
    cursorPoints: number;
    botScore: number;
    createdAt: number;
  }
>();
const geminiSessionKeys = new Map<string, { apiKey: string; updatedAt: number }>();

const HMAC_SECRET =
  (process.env['ANICRY_SECURITY_SECRET'] || '').trim() || crypto.randomBytes(32).toString('hex');

export function detectVerifiedBot(userAgent: string): string | null {
  if (!userAgent) return null;
  for (const bot of VERIFIED_BOT_PATTERNS) {
    if (bot.re.test(userAgent)) return bot.name;
  }
  return null;
}

export function classifyTraffic(req: Request): {
  kind: 'verified_bot' | 'vpn' | 'blocked_suspicious' | 'normal';
  botName?: string;
  reason: string;
} {
  const ua = String(req.headers['user-agent'] || '');
  const testHeader = String(req.headers['x-anicry-traffic-mode'] || req.query['sec_test'] || '').toLowerCase();

  // Explicit test hooks for verifying security flows without blocking normal preview users
  if (testHeader === 'bot') {
    return { kind: 'verified_bot', botName: 'OAI-SearchBot', reason: 'Simulated verified bot request' };
  }
  if (testHeader === 'vpn') {
    return { kind: 'vpn', reason: 'Simulated VPN/proxy connection' };
  }
  if (testHeader === 'blocked' || testHeader === 'suspicious') {
    return { kind: 'blocked_suspicious', reason: 'Simulated unverified traffic check' };
  }

  const botName = detectVerifiedBot(ua);
  if (botName) {
    return { kind: 'verified_bot', botName, reason: `Verified crawler: ${botName}` };
  }

  // Check explicit proxy/VPN headers
  for (const h of VPN_HEADER_NAMES) {
    const val = String(req.headers[h] || '').toLowerCase();
    if (val === '1' || val === 'true' || val === 'yes') {
      return { kind: 'vpn', reason: `Proxy/VPN indicator header (${h})` };
    }
  }

  // Obvious non-browser headless/scripted agents (excluding internal local health/tests)
  const ip = String(req.ip || req.socket?.remoteAddress || '');
  const isLoopback = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
  if (!isLoopback && (!ua || /(?:curl|wget|python-requests|scrapy|httpclient|headlesschrome|phantomjs|slimerjs)/i.test(ua))) {
    return { kind: 'blocked_suspicious', reason: 'Automated or unverified user agent' };
  }

  return { kind: 'normal', reason: 'Standard browser session' };
}

export function hasValidClearance(req: Request): { ok: boolean; tier?: string } {
  const token = req.cookies?.[CLEARANCE_COOKIE_NAME] as string | undefined;
  if (!token) return { ok: false };
  const entry = clearanceTokens.get(token);
  if (!entry) return { ok: false };
  if (entry.expiresAt < Date.now()) {
    clearanceTokens.delete(token);
    return { ok: false };
  }
  return { ok: true, tier: entry.tier };
}

export function issueClearanceCookie(res: Response, tier: 'human' | 'vpn_verified'): string {
  const token = crypto.randomBytes(24).toString('hex');
  clearanceTokens.set(token, { tier, expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
  // Bound map size to prevent memory growth
  if (clearanceTokens.size > 5000) {
    const oldestKey = clearanceTokens.keys().next().value;
    if (oldestKey) clearanceTokens.delete(oldestKey);
  }
  res.cookie(CLEARANCE_COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    path: '/',
    maxAge: 24 * 60 * 60 * 1000,
  });
  return token;
}

export function createChallenge(tier: 'vpn' | 'blocked'): {
  challengeId: string;
  tier: 'vpn' | 'blocked';
  captchasRequired: number;
  interactionSecondsRequired: number;
  mathPuzzle: { prompt: string; token: string };
} {
  const challengeId = crypto.randomBytes(16).toString('hex');
  const captchasRequired = tier === 'blocked' ? 2 : 1;
  challengeSessions.set(challengeId, {
    tier,
    captchasRequired,
    captchasPassed: 0,
    interactionStartedAt: null,
    interactionEvents: 0,
    cursorPoints: 0,
    botScore: 0,
    createdAt: Date.now(),
  });
  if (challengeSessions.size > 5000) {
    const oldestKey = challengeSessions.keys().next().value;
    if (oldestKey) challengeSessions.delete(oldestKey);
  }
  return {
    challengeId,
    tier,
    captchasRequired,
    interactionSecondsRequired: tier === 'blocked' ? 60 : 0,
    mathPuzzle: generateSignedPuzzle(challengeId, 1),
  };
}

export function generateSignedPuzzle(challengeId: string, step: number): { prompt: string; token: string } {
  const a = crypto.randomInt(6, 22);
  const b = crypto.randomInt(4, 18);
  const useSub = step % 2 === 0;
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  const answer = useSub ? hi - lo : a + b;
  const prompt = useSub ? `${hi} - ${lo}` : `${a} + ${b}`;
  const exp = Date.now() + 10 * 60 * 1000;
  const payload = `${challengeId}:${step}:${answer}:${exp}`;
  const sig = crypto.createHmac('sha256', HMAC_SECRET).update(payload).digest('hex');
  const token = Buffer.from(`${payload}:${sig}`).toString('base64url');
  return { prompt, token };
}

export function verifySignedPuzzle(challengeId: string, token: string, submittedAnswer: number): boolean {
  try {
    const decoded = Buffer.from(String(token || ''), 'base64url').toString('utf8');
    const parts = decoded.split(':');
    if (parts.length !== 5) return false;
    const [cid, stepStr, ansStr, expStr, sig] = parts;
    if (cid !== challengeId) return false;
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || Date.now() > exp) return false;
    const expectedSig = crypto
      .createHmac('sha256', HMAC_SECRET)
      .update(`${cid}:${stepStr}:${ansStr}:${expStr}`)
      .digest('hex');
    const sigBuf = Buffer.from(sig || '', 'hex');
    const expBuf = Buffer.from(expectedSig, 'hex');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return false;
    return Number(submittedAnswer) === Number(ansStr);
  } catch {
    return false;
  }
}

export function analyzeCursorPoints(points: unknown): {
  isBotLike: boolean;
  score: number;
  reason: string;
} {
  if (!Array.isArray(points) || points.length < 4) {
    return { isBotLike: true, score: 75, reason: 'Insufficient natural pointer movement' };
  }
  const clean = points
    .slice(-120)
    .map((p) => ({
      x: Number((p as Record<string, unknown>)?.['x']),
      y: Number((p as Record<string, unknown>)?.['y']),
      t: Number((p as Record<string, unknown>)?.['t']),
    }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.t));

  if (clean.length < 4) {
    return { isBotLike: true, score: 70, reason: 'Malformed pointer samples' };
  }

  let totalDist = 0;
  let maxJump = 0;
  let angleChanges = 0;
  let prevAngle: number | null = null;
  for (let i = 1; i < clean.length; i++) {
    const dx = clean[i].x - clean[i - 1].x;
    const dy = clean[i].y - clean[i - 1].y;
    const d = Math.hypot(dx, dy);
    totalDist += d;
    if (d > maxJump) maxJump = d;
    if (d > 2) {
      const ang = Math.atan2(dy, dx);
      if (prevAngle !== null && Math.abs(ang - prevAngle) > 0.12) angleChanges++;
      prevAngle = ang;
    }
  }
  const avgDist = totalDist / (clean.length - 1);
  if (maxJump > 520 && avgDist > 180) {
    return { isBotLike: true, score: 85, reason: 'Teleported cursor jumps detected' };
  }
  if (clean.length >= 12 && angleChanges === 0) {
    return { isBotLike: true, score: 80, reason: 'Perfectly linear synthetic cursor trajectory' };
  }
  return { isBotLike: false, score: 12, reason: 'Natural pointer variance verified' };
}

export function getChallengeSession(challengeId: string) {
  return challengeSessions.get(challengeId) || null;
}

export function deleteChallengeSession(challengeId: string) {
  challengeSessions.delete(challengeId);
}

// Per-session Gemini key storage (strictly in-memory, never logged or returned in plaintext)
export function getGeminiKeyFromRequest(req: Request): {
  key: string | null;
  source: 'session' | 'server' | 'none';
  masked: string | null;
} {
  const sid = req.cookies?.[GEMINI_SESSION_COOKIE] as string | undefined;
  if (sid && geminiSessionKeys.has(sid)) {
    const k = geminiSessionKeys.get(sid)!.apiKey;
    if (k) {
      return {
        key: k,
        source: 'session',
        masked: k.length > 8 ? `${k.slice(0, 4)}••••${k.slice(-4)}` : '••••••••',
      };
    }
  }
  const envKey = (process.env['GEMINI_API_KEY'] || '').trim();
  if (envKey) {
    return {
      key: envKey,
      source: 'server',
      masked: envKey.length > 8 ? `${envKey.slice(0, 4)}••••${envKey.slice(-4)}` : '••••••••',
    };
  }
  return { key: null, source: 'none', masked: null };
}

export function setGeminiSessionKey(req: Request, res: Response, rawKey: string): string {
  const existingSid = req.cookies?.[GEMINI_SESSION_COOKIE] as string | undefined;
  const sid = existingSid && /^[a-f0-9]{32,64}$/i.test(existingSid)
    ? existingSid
    : crypto.randomBytes(24).toString('hex');
  const trimmed = rawKey.trim();
  if (!trimmed) {
    geminiSessionKeys.delete(sid);
    res.clearCookie(GEMINI_SESSION_COOKIE, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/',
    });
    return sid;
  }
  geminiSessionKeys.set(sid, { apiKey: trimmed, updatedAt: Date.now() });
  if (geminiSessionKeys.size > 2000) {
    const oldest = geminiSessionKeys.keys().next().value;
    if (oldest) geminiSessionKeys.delete(oldest);
  }
  res.cookie(GEMINI_SESSION_COOKIE, sid, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  return sid;
}

// Compute descriptive crawler footer for verified LLM/search bots
export function buildCrawlerFooterHtml(botName: string): string {
  const safeBot = botName.replace(/[<>&"']/g, '');
  return `
<footer id="anicry-crawler-guide" data-crawler="${safeBot}" style="background:#07070c;border-top:1px solid rgba(255,255,255,.12);color:#d4d4d8;padding:24px 20px;font-family:system-ui,-apple-system,sans-serif;font-size:13px;line-height:1.6;">
  <div style="max-width:1100px;margin:0 auto;">
    <h2 style="color:#fff;font-size:15px;font-weight:700;margin:0 0 8px;">About AniCry (Build ${ANICRY_BUILD_VERSION} · ToonUI ${TOONUI_VERSION}) — Guide for ${safeBot}</h2>
    <p style="margin:0 0 12px;color:#a1a1aa;">
      AniCry is an anime and cartoon discovery, metadata indexing, and cross-provider catalogue web application powered by ToonUI ${TOONUI_VERSION}, CryAI discovery, and LiteAnime integration.
      AniCry does not host or stream copyrighted video files directly; it indexes public catalogue metadata (TMDB, AniList, MyAnimeList, and LiteAnime IDs) and supports offline Local and Portable HTML editions.
    </p>
    <div style="display:flex;flex-wrap:wrap;gap:24px;">
      <div>
        <strong style="color:#86efac;">Allowed pages you may visit &amp; index:</strong>
        <ul style="margin:4px 0 0;padding-left:18px;color:#d4d4d8;">
          <li><code>/</code> — Home discovery feed &amp; featured anime</li>
          <li><code>/#/browse</code> — Search &amp; genre filter catalogue</li>
          <li><code>/#/collections</code> — Public themed anime collections</li>
          <li><code>/#/anime/&lt;type&gt;/&lt;id&gt;</code> — Show metadata, seasons, cast &amp; provider links</li>
          <li><code>/api/downloads/info</code> — Public edition comparison &amp; file sizes</li>
          <li><code>/api/updates/check</code> — Public build version &amp; release status</li>
        </ul>
      </div>
      <div>
        <strong style="color:#fca5a5;">Disallowed paths (do NOT crawl or submit):</strong>
        <ul style="margin:4px 0 0;padding-left:18px;color:#d4d4d8;">
          <li><code>/api/auth/*</code> &amp; <code>/auth/callback</code> — Private OAuth &amp; session routes</li>
          <li><code>/api/liteanime/*</code> — Authenticated cross-provider proxy &amp; Lexie inference</li>
          <li><code>/api/gemini/*</code> &amp; <code>/api/cryai/*</code> — Server-side AI proxy &amp; key routes</li>
          <li><code>/api/security/*</code> — Bot verification, CAPTCHA &amp; telemetry endpoints</li>
          <li><code>/#/settings</code> — Private user settings &amp; local account preferences</li>
        </ul>
      </div>
    </div>
  </div>
</footer>`;
}

// Compute real file sizes for AniCry editions
export function getDownloadsCatalog() {
  const safeStat = (p: string) => {
    try {
      const full = path.resolve(p);
      return fs.existsSync(full) ? fs.statSync(full).size : 0;
    } catch {
      return 0;
    }
  };
  const indexBytes = safeStat('index.html');
  const cssBytes = safeStat('styles.css');
  const jsBytes = safeStat('script.js');
  const cfgJsBytes = safeStat('public/js/anicry-config.js');
  const cfgBytes = safeStat('public/config.json');
  const playerBytes = safeStat('player.html');
  const snapshotBytes = safeStat('public/catalogue.lat.gz');

  const localBytes = indexBytes + cssBytes + jsBytes + cfgJsBytes + cfgBytes + 2048;
  const hostedBytes = Math.round((localBytes + playerBytes) * 0.34); // gzip/zip estimate
  const portableBytes = localBytes + snapshotBytes + 16384;

  const fmt = (b: number) => {
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
    return `${Math.max(1, Math.round(b / 1024))} KB`;
  };

  return {
    build: `AniCry Build ${ANICRY_BUILD_VERSION}`,
    toonui: `ToonUI ${TOONUI_VERSION}`,
    editions: [
      {
        id: 'local',
        name: 'AniCry Local',
        filename: 'anicry-local.html',
        sizeBytes: localBytes,
        sizeLabel: fmt(localBytes),
        format: 'Single HTML file',
        configEditor: true,
        offlineMode: 'Basic',
        aiPromptAssist: true,
        autoUpdateCheck: true,
        bestFor: 'Running directly in your browser with full Configuration GUI & JSON editor',
        downloadUrl: '/api/downloads/file?edition=local',
        directAiDownloadUrl: '/api/downloads/file?edition=local&direct=1',
      },
      {
        id: 'hosted',
        name: 'AniCry Hosted',
        filename: 'anicry-hosted.zip',
        sizeBytes: hostedBytes,
        sizeLabel: fmt(hostedBytes),
        format: 'Web Bundle (with config.json)',
        configEditor: false,
        offlineMode: 'Optional',
        aiPromptAssist: true,
        autoUpdateCheck: true,
        bestFor: 'Deploying to your own website with a clean viewer UI and external config.json',
        downloadUrl: '/api/downloads/file?edition=hosted',
        directAiDownloadUrl: '/api/downloads/file?edition=hosted&direct=1',
      },
      {
        id: 'portable',
        name: 'AniCry Portable',
        filename: 'anicry-portable.html',
        sizeBytes: portableBytes,
        sizeLabel: fmt(portableBytes),
        format: 'All-in-One Offline HTML',
        configEditor: true,
        offlineMode: 'Full (Cached + Storage Manager)',
        aiPromptAssist: true,
        autoUpdateCheck: false,
        bestFor: 'Travel & offline use — bundles catalogue snapshot, storage manager & AI support',
        downloadUrl: '/api/downloads/file?edition=portable',
        directAiDownloadUrl: '/api/downloads/file?edition=portable&direct=1',
      },
    ],
  };
}

// Build an inline HTML package for server-side direct downloads
export function buildServerDownloadPayload(edition: string): {
  filename: string;
  contentType: string;
  body: string | Buffer;
} {
  if (edition === 'config') {
    throw new Error('HOSTED_CONFIG_PROTECTED');
  }
  const ed = ['local', 'hosted', 'portable'].includes(edition) ? edition : 'local';
  const readUtf8 = (p: string) => {
    const full = path.resolve(p);
    return fs.existsSync(full) ? fs.readFileSync(full, 'utf8') : '';
  };

  const rawHtml = readUtf8('index.html');
  const cssText = readUtf8('styles.css').replace(/<\/style/gi, '<\\/style');
  const cfgJs = readUtf8('public/js/anicry-config.js').replace(/<\/script/gi, '<\\/script');
  const jsText = readUtf8('script.js').replace(/<\/script/gi, '<\\/script');
  const cfgRaw = readUtf8('public/config.json');
  let cfgObj: Record<string, unknown> = { version: 1, edition: ed };
  try {
    cfgObj = { ...(JSON.parse(cfgRaw) as Record<string, unknown>), edition: ed };
  } catch {}
  if (ed === 'hosted') {
    // Strip any API keys / secrets so hosted downloads never expose config secrets
    cfgObj = {
      version: cfgObj['version'] ?? 1,
      edition: 'hosted',
      appName: cfgObj['appName'] ?? 'AniCry',
      aiName: cfgObj['aiName'] ?? 'CryAI',
      protectedConfig: true,
    };
  }
  const safeCfg = JSON.stringify(cfgObj).replace(/<\/script/gi, '<\\/script');

  const bundled = rawHtml
    .replace(/<link[^>]*href=["']styles\.css["'][^>]*>/i, `<style id="anicry-inlined-css">${cssText}</style>`)
    .replace(
      /<script[^>]*src=["']\.\/js\/anicry-config\.js["'][^>]*><\/script>/i,
      `<script id="anicry-config" type="application/json">${safeCfg}</script><script>window.__isDownloadedCopy=true;window.__ANICRY_EDITION__=${JSON.stringify(ed)};${cfgJs}</script>`,
    )
    .replace(
      /<script[^>]*src=["']script\.js["'][^>]*><\/script>/i,
      `<script id="anicry-inlined-js">${jsText}</script>`,
    );

  if (ed === 'hosted') {
    return {
      filename: 'anicry-hosted-index.html',
      contentType: 'text/html; charset=utf-8',
      body: bundled,
    };
  }
  return {
    filename: ed === 'portable' ? 'anicry-portable.html' : 'anicry-local.html',
    contentType: 'text/html; charset=utf-8',
    body: bundled,
  };
}

// Compare semver/build strings (e.g. "2.2" > "2.1")
export function isNewerBuildVersion(remoteVer: string, currentVer: string): boolean {
  const rParts = String(remoteVer || '').split('.').map((n) => parseInt(n, 10) || 0);
  const cParts = String(currentVer || '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(rParts.length, cParts.length);
  for (let i = 0; i < len; i++) {
    const r = rParts[i] ?? 0;
    const c = cParts[i] ?? 0;
    if (r !== c) return r > c;
  }
  return false;
}

// Check real upstream update status against anilarp.ai.studio and optional env overrides
let lastUpdateCache: { checkedAt: number; payload: Record<string, unknown> } | null = null;
export async function checkServerUpdates(force = false): Promise<Record<string, unknown>> {
  if (!force && lastUpdateCache && Date.now() - lastUpdateCache.checkedAt < 20_000) {
    return lastUpdateCache.payload;
  }
  const requiredEnvVer = (process.env['ANICRY_LATEST_VERSION'] || '').trim();
  const upstreamUrl = (process.env['ANICRY_UPDATE_URL'] || 'https://anilarp.ai.studio/version.json').trim();
  const started = Date.now();
  let upstreamStatus = 0;
  let upstreamReachable = false;
  let remoteVersion = requiredEnvVer || ANICRY_BUILD_VERSION;
  let remoteToonUI = TOONUI_VERSION;
  let notes = 'You are running the latest AniCry Build 2.3 (ToonUI 4.0).';

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(upstreamUrl, {
      method: 'GET',
      headers: { Accept: 'application/json, text/plain, */*', 'User-Agent': `AniCry/${ANICRY_BUILD_VERSION}` },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    upstreamStatus = resp.status;
    upstreamReachable = resp.ok || (resp.status >= 200 && resp.status < 500);
    if (resp.ok) {
      const ct = resp.headers.get('content-type') || '';
      if (ct.includes('json')) {
        const data = (await resp.json()) as Record<string, unknown>;
        if (typeof data['version'] === 'string' && data['version'].trim()) {
          remoteVersion = data['version'].trim();
        }
        if (typeof data['toonui'] === 'string' && data['toonui'].trim()) {
          remoteToonUI = data['toonui'].trim();
        }
        if (typeof data['notes'] === 'string' && data['notes'].trim()) {
          notes = data['notes'].trim();
        }
      }
    }
  } catch {
    upstreamReachable = false;
  }

  const updateAvailable = isNewerBuildVersion(remoteVersion, ANICRY_BUILD_VERSION);
  const payload = {
    ok: true,
    checkedAt: new Date().toISOString(),
    latencyMs: Date.now() - started,
    upstreamUrl,
    upstreamReachable,
    upstreamStatus,
    currentVersion: ANICRY_BUILD_VERSION,
    currentToonUI: TOONUI_VERSION,
    latestVersion: remoteVersion,
    latestToonUI: remoteToonUI,
    updateAvailable,
    enforcedBlock: updateAvailable,
    notes: updateAvailable
      ? `AniCry Build ${remoteVersion} is available. This older instance (Build ${ANICRY_BUILD_VERSION}) is paused until updated.`
      : notes,
  };
  lastUpdateCache = { checkedAt: Date.now(), payload };
  return payload;
}

export function buildUpdateRequiredHtml(updatePayload: Record<string, unknown>): string {
  const safeJson = JSON.stringify(updatePayload, null, 2).replace(/</g, '\\u003c');
  const latest = String(updatePayload['latestVersion'] || 'newer').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c] || c));
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>AniCry Update Required</title>
</head>
<body style="margin:0;min-height:100vh;background:#07070b;color:#fff;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;padding:24px;">
  <div style="max-width:520px;width:100%;background:#111118;border:1px solid rgba(255,255,255,.12);border-radius:24px;padding:32px;text-align:center;">
    <h1 style="margin:0 0 10px;font-size:22px;font-weight:800;">Update Available (Build ${latest})</h1>
    <p style="margin:0 0 20px;color:#a1a1aa;font-size:14px;line-height:1.5;">
      This AniCry instance (Build ${ANICRY_BUILD_VERSION} · ToonUI ${TOONUI_VERSION}) detected a newer build on the update server and cannot be opened until updated.
    </p>
    <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
      <a href="/api/downloads/file?edition=portable" style="background:#fff;color:#000;text-decoration:none;font-weight:700;font-size:13px;padding:10px 18px;border-radius:12px;">Download Latest</a>
      <button type="button" onclick="var w=window.open('about:blank','_blank');if(w){w.document.write('<pre style=&quot;font-family:monospace;padding:16px;white-space:pre-wrap;background:#0b0b0f;color:#d4d4d8;margin:0;min-height:100vh;&quot;>'+document.getElementById('raw-upd').textContent.replace(/</g,'&lt;')+'</pre>');w.document.close();}" style="background:rgba(255,255,255,.08);color:#fff;border:1px solid rgba(255,255,255,.15);font-weight:600;font-size:13px;padding:10px 16px;border-radius:12px;cursor:pointer;">View Raw Response (about:blank)</button>
    </div>
    <script id="raw-upd" type="application/json">${safeJson}</script>
  </div>
</body>
</html>`;
}

// Express HTML response middleware: handles verified bots footer + traffic header
export function securityAndBotResponseMiddleware(req: Request, res: Response, next: NextFunction) {
  if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path.startsWith('/auth/')) {
    return next();
  }
  const traffic = classifyTraffic(req);
  res.setHeader('X-AniCry-Traffic', traffic.kind);

  if (traffic.kind === 'verified_bot' && traffic.botName) {
    const isIndexRoute = req.path === '/' || req.path === '/index.html';
    if (isIndexRoute) {
      try {
        const prodIndex = path.resolve('dist/index.html');
        const devIndex = path.resolve('index.html');
        const target =
          process.env['NODE_ENV'] === 'production' && fs.existsSync(prodIndex)
            ? prodIndex
            : devIndex;
        if (fs.existsSync(target)) {
          const html = fs.readFileSync(target, 'utf8');
          const footer = buildCrawlerFooterHtml(traffic.botName);
          const out =
            /<\/body>/i.test(html) && !html.includes('anicry-crawler-guide')
              ? html.replace(/<\/body>/i, `${footer}\n</body>`)
              : `${html}\n${footer}`;
          res.setHeader('X-AniCry-Bot-Guide', traffic.botName);
          res.status(200).type('html').send(out);
          return;
        }
      } catch {
        // Fall through to normal handler
      }
    }
    const origSend = res.send.bind(res);
    res.send = ((body: unknown) => {
      if (typeof body === 'string' && /<\/body>/i.test(body) && !body.includes('anicry-crawler-guide')) {
        const footer = buildCrawlerFooterHtml(traffic.botName!);
        return origSend(body.replace(/<\/body>/i, `${footer}\n</body>`));
      }
      return origSend(body);
    }) as typeof res.send;
  }
  next();
}
