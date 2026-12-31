/* ============== ANICRY CONFIGURATION & OFFLINE STORAGE ENGINE ==============
 * Supports all 3 AniCry editions:
 *   1. local    — Local HTML files with full Configuration GUI, JSON editor & AI edits
 *   2. hosted   — Hosted website using embedded config or /config.json
 *   3. portable — Single-file offline-first bundle with persistent caching & storage manager
 */
(function () {
  'use strict';

  const CONFIG_OVERRIDE_KEY = 'anicry.config.override.v1';
  const OFFLINE_CACHE_NAME = 'anicry-offline-v1';
  const OFFLINE_META_KEY = 'anicry.offline.metadata.v1';
  const OFFLINE_STATE_KEY = 'anicry.offline.enabled.v1';

  const DEFAULT_CONFIG = Object.freeze({
    version: 1,
    edition: 'hosted',
    branding: {
      nameMode: 'auto',
      brandWord: 'Cry',
      faviconAuto: true,
      appName: 'AniCry',
      aiName: 'CryAI',
      scrollName: 'CryScroll',
      tagline: 'Next-gen anime & cartoon streaming platform with LiteAnime, offline Portable mode, and CryAI.',
      faviconText: 'AC',
      accentColor: '#ff69b4',
      accentColor2: '#ff82cd',
      theme: 'pitch',
    },
    providers: {
      defaultIdProvider: 'tmdb',
      heroSource: 'LiteAnime',
      enableTmdb: true,
      enableLiteAnime: true,
      enableCryAI: true,
      enableOfflineCatalog: true,
      includePlayerInExports: false,
    },
    customApis: {
      enabled: false,
      liteanimeBaseUrl: '',
      liteanimeOrigin: '',
      liteanimeClientId: '',
      liteanimeRedirectUri: '',
      liteanimeApiKeyLocal: '',
      jikanBaseUrl: 'https://api.jikan.moe/v4',
      anilistBaseUrl: 'https://graphql.anilist.co',
      customOpenAiBaseUrl: '',
    },
    liteAnime: {
      origin: 'https://anilarp.ai.studio',
      clientId: 'lac_4ab1b055c202defcb7318d519c7a5fa84835',
      scopes: 'watchlist:read',
      lexieConsentVersion: '2026-12-27',
    },
    features: {
      enableProfiles: false,
      enableVRMode: false,
      enableNotifications: true,
      enableDeviceSync: true,
      enablePromptAssist: true,
      enableOfflineMode: false,
      enableOfflineBasic: false,
      showUpdatesOnBoot: true,
    },
    controls: {
      allowDevTools: true,
      allowVoiceSearch: true,
      allowImageSearch: true,
      allowCrySync: true,
      allowDownloads: true,
      allowPwaInstall: true,
      disabledCategories: [],
    },
    customCss: {
      enabled: false,
      url: '',
      raw: '',
    },
    offline: {
      autoCacheMetadata: true,
      autoCachePosters: true,
      autoCacheProgress: true,
      maxStorageMB: 150,
      hostedBasicMaxStorageMB: 25,
    },
    blogs: {
      autoLoad: true,
      pollIntervalMinutes: 20,
      alertAuthor: 'thereali',
    },
    navbar: {
      buttons: [
        { id: 'home', visible: true },
        { id: 'search', visible: true },
        { id: 'collections', visible: true },
        { id: 'guide', visible: true },
        { id: 'aniscroll', visible: false },
        { id: 'browse', visible: false },
        { id: 'settings', visible: false },
      ],
    },
  });

  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function deepMerge(base, patch) {
    const out = deepClone(base);
    if (!isPlainObject(patch)) return out;
    for (const [k, v] of Object.entries(patch)) {
      if (isPlainObject(v) && isPlainObject(out[k])) {
        out[k] = deepMerge(out[k], v);
      } else if (v !== undefined) {
        out[k] = v;
      }
    }
    return out;
  }

  function safeStorageGet(k) {
    try {
      return window.localStorage ? window.localStorage.getItem(k) : null;
    } catch {
      return null;
    }
  }

  function safeStorageSet(k, v) {
    try {
      if (window.localStorage) window.localStorage.setItem(k, v);
      return true;
    } catch {
      return false;
    }
  }

  function safeStorageRemove(k) {
    try {
      if (window.localStorage) window.localStorage.removeItem(k);
      return true;
    } catch {
      return false;
    }
  }

  function readEmbeddedConfig() {
    try {
      if (isPlainObject(window.__ANICRY_EMBEDDED_CONFIG__)) {
        return window.__ANICRY_EMBEDDED_CONFIG__;
      }
      const el = document.getElementById('anicry-config');
      if (el && el.textContent && el.textContent.trim()) {
        const parsed = JSON.parse(el.textContent);
        if (isPlainObject(parsed)) return parsed;
      }
    } catch {}
    return null;
  }

  function detectInitialEdition() {
    if (window.__ANICRY_EDITION__ === 'portable') return 'portable';
    if (window.__ANICRY_EDITION__ === 'local') return 'local';
    if (window.__ANICRY_EDITION__ === 'hosted') return 'hosted';
    try {
      if (window.location && window.location.protocol === 'file:') return 'local';
      if (window.__isDownloadedCopy) return 'local';
      if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return 'local';
      if (window.navigator && window.navigator.standalone === true) return 'local';
    } catch {}
    return 'hosted';
  }

  function deriveFaviconInitials(appName) {
    const clean = String(appName || 'AniCry').trim();
    if (!clean) return 'AC';
    // Prefer uppercase letters (e.g. AniCry -> AC, AniNova -> AN)
    const caps = clean.match(/[A-Z]/g) || [];
    if (caps.length >= 2) return (caps[0] + caps[1]).toUpperCase();
    // Next prefer first letter of each word (e.g. "my anime" -> MA)
    const words = clean.split(/[\s_-]+/).filter(Boolean);
    if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
    // Fallback: first two alphanumeric characters uppercased
    const alpha = clean.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    return (alpha.slice(0, 2) || 'AC').toUpperCase();
  }

  function deriveBrandNames(rawWord) {
    const word = String(rawWord || 'Cry').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'Cry';
    const capWord = word.charAt(0).toUpperCase() + word.slice(1);
    const appName = `Ani${capWord}`;
    const aiName = `${capWord}AI`;
    const scrollName = `${capWord}Scroll`;
    const faviconText = deriveFaviconInitials(appName);
    return { brandWord: capWord, appName, aiName, scrollName, faviconText };
  }

  function sanitizeConfig(raw) {
    const merged = deepMerge(DEFAULT_CONFIG, isPlainObject(raw) ? raw : {});
    if (!['local', 'hosted', 'portable'].includes(merged.edition)) {
      merged.edition = detectInitialEdition();
    }
    merged.branding.nameMode = merged.branding.nameMode === 'custom' ? 'custom' : 'auto';
    merged.branding.brandWord = String(merged.branding.brandWord || 'Cry').trim().slice(0, 24) || 'Cry';
    merged.branding.faviconAuto = merged.branding.faviconAuto !== false;
    if (merged.branding.nameMode === 'auto') {
      const derived = deriveBrandNames(merged.branding.brandWord);
      merged.branding.brandWord = derived.brandWord;
      merged.branding.appName = derived.appName;
      merged.branding.aiName = derived.aiName;
      merged.branding.scrollName = derived.scrollName;
    } else {
      merged.branding.appName = String(merged.branding.appName || 'AniCry').trim().slice(0, 48) || 'AniCry';
      merged.branding.aiName = String(merged.branding.aiName || 'CryAI').trim().slice(0, 32) || 'CryAI';
      merged.branding.scrollName = String(merged.branding.scrollName || 'CryScroll').trim().slice(0, 32) || 'CryScroll';
    }
    merged.branding.faviconText = merged.branding.faviconAuto
      ? deriveFaviconInitials(merged.branding.appName)
      : (String(merged.branding.faviconText || '').trim().slice(0, 3).toUpperCase() || deriveFaviconInitials(merged.branding.appName));
    merged.branding.tagline = String(merged.branding.tagline || DEFAULT_CONFIG.branding.tagline).trim().slice(0, 180);
    if (!isPlainObject(merged.customApis)) merged.customApis = deepClone(DEFAULT_CONFIG.customApis);
    merged.customApis.enabled = Boolean(merged.customApis.enabled);
    merged.customApis.liteanimeBaseUrl = String(merged.customApis.liteanimeBaseUrl || '').trim().slice(0, 256);
    merged.customApis.liteanimeOrigin = String(merged.customApis.liteanimeOrigin || '').trim().slice(0, 256);
    merged.customApis.liteanimeClientId = String(merged.customApis.liteanimeClientId || '').trim().slice(0, 128);
    merged.customApis.liteanimeRedirectUri = String(merged.customApis.liteanimeRedirectUri || '').trim().slice(0, 256);
    merged.customApis.liteanimeApiKeyLocal = String(merged.customApis.liteanimeApiKeyLocal || '').trim().slice(0, 256);
    merged.customApis.jikanBaseUrl = String(merged.customApis.jikanBaseUrl || 'https://api.jikan.moe/v4').trim().slice(0, 256);
    merged.customApis.anilistBaseUrl = String(merged.customApis.anilistBaseUrl || 'https://graphql.anilist.co').trim().slice(0, 256);
    merged.customApis.customOpenAiBaseUrl = String(merged.customApis.customOpenAiBaseUrl || '').trim().slice(0, 256);
    merged.providers.defaultIdProvider = merged.providers.defaultIdProvider === 'liteanime' ? 'liteanime' : 'tmdb';
    const validHero = ['AniCry', 'TMDB', 'LiteAnime'];
    if (!validHero.includes(merged.providers.heroSource)) {
      if (String(merged.providers.heroSource).toLowerCase() === 'liteanime') merged.providers.heroSource = 'LiteAnime';
      else if (String(merged.providers.heroSource).toLowerCase() === 'tmdb') merged.providers.heroSource = 'TMDB';
      else if (String(merged.providers.heroSource).toLowerCase() === 'anicry') merged.providers.heroSource = 'AniCry';
      else merged.providers.heroSource = 'LiteAnime';
    }
    const maxMB = Number(merged.offline.maxStorageMB);
    merged.offline.maxStorageMB = Number.isFinite(maxMB) && maxMB >= 10 && maxMB <= 4096 ? Math.round(maxMB) : 150;
    const hostedMB = Number(merged.offline.hostedBasicMaxStorageMB);
    merged.offline.hostedBasicMaxStorageMB = Number.isFinite(hostedMB) && hostedMB >= 5 && hostedMB <= 100 ? Math.round(hostedMB) : 25;
    if (!isPlainObject(merged.controls)) merged.controls = deepClone(DEFAULT_CONFIG.controls);
    merged.controls.allowDevTools = merged.controls.allowDevTools !== false;
    merged.controls.allowVoiceSearch = merged.controls.allowVoiceSearch !== false;
    merged.controls.allowImageSearch = merged.controls.allowImageSearch !== false;
    merged.controls.allowCrySync = merged.controls.allowCrySync !== false;
    merged.controls.allowDownloads = merged.controls.allowDownloads !== false;
    merged.controls.allowPwaInstall = merged.controls.allowPwaInstall !== false;
    merged.controls.disabledCategories = Array.isArray(merged.controls.disabledCategories)
      ? merged.controls.disabledCategories.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean)
      : [];
    if (!isPlainObject(merged.customCss)) merged.customCss = deepClone(DEFAULT_CONFIG.customCss);
    merged.customCss.enabled = Boolean(merged.customCss.enabled);
    merged.customCss.url = String(merged.customCss.url || '').trim().slice(0, 512);
    merged.customCss.raw = String(merged.customCss.raw || '').slice(0, 120000);
    if (!isPlainObject(merged.blogs)) merged.blogs = deepClone(DEFAULT_CONFIG.blogs);
    merged.blogs.autoLoad = merged.blogs.autoLoad !== false;
    const pollMin = Number(merged.blogs.pollIntervalMinutes);
    merged.blogs.pollIntervalMinutes = Number.isFinite(pollMin) && pollMin >= 1 && pollMin <= 1440 ? Math.round(pollMin) : 20;
    merged.blogs.alertAuthor = String(merged.blogs.alertAuthor || 'thereali').trim().slice(0, 48) || 'thereali';
    const ALLOWED_NAV_IDS = ['home', 'search', 'collections', 'guide', 'aniscroll', 'browse', 'settings'];
    if (!isPlainObject(merged.navbar)) merged.navbar = deepClone(DEFAULT_CONFIG.navbar);
    const rawBtns = Array.isArray(merged.navbar.buttons) ? merged.navbar.buttons : DEFAULT_CONFIG.navbar.buttons;
    const seenNav = new Set();
    const cleanBtns = [];
    for (const item of rawBtns) {
      const id = isPlainObject(item) ? String(item.id || '').trim().toLowerCase() : String(item || '').trim().toLowerCase();
      if (!ALLOWED_NAV_IDS.includes(id) || seenNav.has(id)) continue;
      seenNav.add(id);
      cleanBtns.push({ id, visible: isPlainObject(item) ? item.visible !== false : true });
    }
    for (const def of DEFAULT_CONFIG.navbar.buttons) {
      if (!seenNav.has(def.id)) cleanBtns.push({ id: def.id, visible: def.visible });
    }
    merged.navbar.buttons = cleanBtns;
    return merged;
  }

  let hostedBaseConfig = null;
  let currentConfig = (() => {
    const embedded = readEmbeddedConfig();
    let override = null;
    try {
      const rawOv = safeStorageGet(CONFIG_OVERRIDE_KEY);
      if (rawOv) override = JSON.parse(rawOv);
    } catch {}
    const merged = deepMerge(DEFAULT_CONFIG, embedded || {});
    if (override) {
      return sanitizeConfig(deepMerge(merged, override));
    }
    merged.edition = embedded?.edition || detectInitialEdition();
    return sanitizeConfig(merged);
  })();

  function updateFavicon(text, accent, accent2) {
    try {
      const link = document.getElementById('site-favicon');
      if (!link) return;
      const safeText = String(text || 'AC').replace(/[<>&"']/g, '').slice(0, 3).toUpperCase() || 'AC';
      const c1 = encodeURIComponent(accent || '#ff69b4');
      const c2 = encodeURIComponent(accent2 || '#ff82cd');
      link.setAttribute(
        'href',
        `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='${c1}'/%3E%3Cstop offset='100%25' stop-color='${c2}'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='64' height='64' rx='16' fill='%2309090d'/%3E%3Crect x='2' y='2' width='60' height='60' rx='14' fill='none' stroke='url(%23g)' stroke-width='3' opacity='0.85'/%3E%3Ctext x='32' y='42' text-anchor='middle' font-family='Arial Black,Impact,sans-serif' font-weight='900' font-size='28' letter-spacing='-1' fill='%23ffffff'%3E${encodeURIComponent(safeText)}%3C/text%3E%3C/svg%3E`,
      );
    } catch {}
  }

  function escapeSvgText(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function buildLogoMaskDataUri(label, isCompact = false) {
    const clean = String(label || (isCompact ? 'AC' : 'AniCry')).trim().toUpperCase().slice(0, isCompact ? 3 : 20);
    const len = Array.from(clean).length;
    if (isCompact) {
      const vw = len >= 3 ? 104 : 84;
      const fs = len >= 3 ? 30 : 34;
      const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${vw} 44' width='${vw}' height='44'><text x='${vw / 2}' y='34' text-anchor='middle' font-family='Arial Black, Helvetica Neue, Impact, sans-serif' font-weight='900' font-size='${fs}' letter-spacing='1' fill='white'>${escapeSvgText(clean)}</text></svg>`;
      return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    }
    const vw = Math.max(160, Math.min(440, Math.round(len * 26 + 32)));
    const fs = len > 12 ? 26 : 31;
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${vw} 44' width='${vw}' height='44'><text x='${vw / 2}' y='33' text-anchor='middle' font-family='Arial Black, Helvetica Neue, Impact, sans-serif' font-weight='900' font-size='${fs}' letter-spacing='1' fill='white'>${escapeSvgText(clean)}</text></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }

  function applyCustomCssToDOM(customCss) {
    try {
      const head = document.head || document.documentElement;
      const existingLink = document.getElementById('anicry-custom-css-link');
      const existingStyle = document.getElementById('anicry-custom-swapped-css');
      const active = customCss && customCss.enabled === true;
      const rawUrl = active ? String(customCss.url || '').trim() : '';
      const safeUrl = rawUrl && (/^https?:\/\//i.test(rawUrl) || /^\.?\//.test(rawUrl)) ? rawUrl : '';
      const rawCss = active ? String(customCss.raw || '').trim() : '';

      if (safeUrl) {
        if (existingLink) {
          if (existingLink.getAttribute('href') !== safeUrl) existingLink.setAttribute('href', safeUrl);
        } else {
          const link = document.createElement('link');
          link.id = 'anicry-custom-css-link';
          link.rel = 'stylesheet';
          link.href = safeUrl;
          head.appendChild(link);
        }
      } else if (existingLink) {
        existingLink.remove();
      }

      if (rawCss) {
        if (existingStyle) {
          if (existingStyle.textContent !== rawCss) existingStyle.textContent = rawCss;
        } else {
          const style = document.createElement('style');
          style.id = 'anicry-custom-swapped-css';
          style.textContent = rawCss;
          head.appendChild(style);
        }
      } else if (existingStyle) {
        existingStyle.remove();
      }
      document.documentElement.dataset.customCssActive = (safeUrl || rawCss) ? 'true' : 'false';
    } catch {}
  }

  function applyToDOM(syncSettings = false) {
    const cfg = currentConfig;
    const appName = cfg.branding.appName || 'AniCry';
    const aiName = cfg.branding.aiName || 'CryAI';
    const scrollName = cfg.branding.scrollName || 'CryScroll';
    const favText = cfg.branding.faviconText || 'AC';

    try {
      document.title = appName;
      const ogTitle = document.querySelector('meta[property="og:title"]');
      if (ogTitle) ogTitle.setAttribute('content', appName);
      const ogDesc = document.querySelector('meta[property="og:description"]');
      if (ogDesc && cfg.branding.tagline) ogDesc.setAttribute('content', cfg.branding.tagline);
      const metaDesc = document.querySelector('meta[name="description"]');
      if (metaDesc && cfg.branding.tagline) metaDesc.setAttribute('content', cfg.branding.tagline);
      updateFavicon(favText, cfg.branding.accentColor, cfg.branding.accentColor2);
      document.documentElement.dataset.anicryEdition = cfg.edition;
      document.documentElement.dataset.offlineMode = (cfg.features.enableOfflineMode || cfg.features.enableOfflineBasic) ? 'true' : 'false';
      // Hot-swap custom CSS from config (URL and/or raw CSS)
      applyCustomCssToDOM(cfg.customCss);
      document.documentElement.style.setProperty('--brand-logo-mask', buildLogoMaskDataUri(appName, false));
      document.documentElement.style.setProperty('--brand-logo-mask-compact', buildLogoMaskDataUri(favText, true));
      document.documentElement.style.setProperty('--brand-logo-width', `${Math.max(118, Math.min(240, Array.from(appName).length * 20 + 20))}px`);
      const navLogo = document.getElementById('nav-video-logo');
      if (navLogo) navLogo.setAttribute('aria-label', `${appName} Home — click to go home, drag to adjust volume`);
      const aboutLogo = document.querySelector('.about-video-logo');
      if (aboutLogo) aboutLogo.setAttribute('aria-label', appName);
      const stageOverlay = document.getElementById('nav-logo-stage-overlay');
      if (stageOverlay) stageOverlay.setAttribute('aria-label', `Expanded ${appName} Logo & Audio Controls`);
      // Inject discovery meta tag so other AniCry instances/extensions can detect this instance
      let instMeta = document.querySelector('meta[name="anicry-instance"]');
      if (!instMeta) {
        instMeta = document.createElement('meta');
        instMeta.setAttribute('name', 'anicry-instance');
        (document.head || document.documentElement).appendChild(instMeta);
      }
      instMeta.setAttribute('content', 'anicry-link/v1');
      document.querySelectorAll('[data-brand="app"]').forEach((el) => { el.textContent = appName; });
      document.querySelectorAll('[data-brand="ai"]').forEach((el) => { el.textContent = aiName; });
      document.querySelectorAll('[data-brand="scroll"]').forEach((el) => { el.textContent = scrollName; });
      // Live update navbar & footer labels when user changes brand word
      const scrollNavBtn = document.querySelector('#navbar-links [data-nav="aniscroll"]');
      if (scrollNavBtn) {
        const span = scrollNavBtn.querySelector('span:last-child') || scrollNavBtn;
        if (span.children.length === 0 && span.textContent.trim().length > 0) span.textContent = scrollName;
      }
      const aiBtn = document.querySelector('#nav-cryai-btn, [data-action="open-cryai"]');
      if (aiBtn && aiBtn.hasAttribute('title')) aiBtn.setAttribute('title', aiName);
      if (typeof window.syncPillDominoLogo === 'function') window.syncPillDominoLogo(appName);
      if (typeof window.applyCustomNavbarButtons === 'function') window.applyCustomNavbarButtons(cfg.navbar?.buttons);
    } catch {}

    if (syncSettings && typeof window.getSettings === 'function' && typeof window.updateSettings === 'function') {
      try {
        const s = window.getSettings();
        s.idProvider = cfg.providers.defaultIdProvider;
        s.liteAnimeEnabled = cfg.providers.defaultIdProvider === 'liteanime';
        s.carouselMode = cfg.providers.heroSource;
        s.downloadIncludePlayer = cfg.providers.includePlayerInExports !== false;
        s.enableProfiles = Boolean(cfg.features.enableProfiles);
        s.offlineMode = Boolean(cfg.features.enableOfflineMode);
        if (cfg.branding.accentColor && /^#[0-9a-f]{3,8}$/i.test(cfg.branding.accentColor)) {
          s.accent = cfg.branding.accentColor;
        }
        if (cfg.branding.theme) s.theme = cfg.branding.theme;
        window.updateSettings(s);
        if (typeof window.applyTheme === 'function') window.applyTheme();
      } catch {}
    }

    try {
      window.dispatchEvent(new CustomEvent('anicry:config-changed', { detail: deepClone(cfg) }));
    } catch {}
  }

  function getConfig() {
    return deepClone(currentConfig);
  }

  function getEdition() {
    return currentConfig.edition || detectInitialEdition();
  }

  function getEditionLabel(edition) {
    const ed = edition || getEdition();
    if (ed === 'local') return 'AniCry Local';
    if (ed === 'portable') return 'AniCry Portable';
    return 'AniCry Hosted';
  }

  function getAppName() {
    return currentConfig.branding.appName || 'AniCry';
  }

  function getAiName() {
    return currentConfig.branding.aiName || 'CryAI';
  }

  function getScrollName() {
    return currentConfig.branding.scrollName || 'CryScroll';
  }

  function saveConfig(patchOrFull, opts = {}) {
    const next = opts.replace
      ? sanitizeConfig(patchOrFull)
      : sanitizeConfig(deepMerge(currentConfig, patchOrFull));
    currentConfig = next;
    safeStorageSet(CONFIG_OVERRIDE_KEY, JSON.stringify(currentConfig));
    safeStorageSet(OFFLINE_STATE_KEY, currentConfig.features.enableOfflineMode ? 'true' : 'false');
    applyToDOM(opts.syncSettings !== false);
    return getConfig();
  }

  function replaceRaw(jsonText) {
    const parsed = JSON.parse(String(jsonText || '{}'));
    if (!isPlainObject(parsed)) {
      throw new Error('Configuration root must be a JSON object.');
    }
    return saveConfig(parsed, { replace: true, syncSettings: true });
  }

  function resetConfig() {
    safeStorageRemove(CONFIG_OVERRIDE_KEY);
    const embedded = readEmbeddedConfig();
    const base = hostedBaseConfig || embedded || DEFAULT_CONFIG;
    currentConfig = sanitizeConfig(deepMerge(DEFAULT_CONFIG, base));
    applyToDOM(true);
    return getConfig();
  }

  function exportJSON() {
    return JSON.stringify(currentConfig, null, 2);
  }

  async function loadHostedConfig() {
    if (window.location.protocol === 'file:' || window.__ANICRY_EDITION__ === 'portable') {
      applyToDOM(false);
      return getConfig();
    }
    try {
      const res = await fetch('./config.json', { cache: 'no-cache' });
      if (res.ok) {
        const data = await res.json();
        if (isPlainObject(data)) {
          hostedBaseConfig = sanitizeConfig(data);
          const hasOverride = Boolean(safeStorageGet(CONFIG_OVERRIDE_KEY));
          if (!hasOverride) {
            currentConfig = deepClone(hostedBaseConfig);
          }
          applyToDOM(false);
        }
      }
    } catch {}
    return getConfig();
  }

  function formatBytes(bytes) {
    const b = Number(bytes || 0);
    if (!Number.isFinite(b) || b <= 0) return '0 B';
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
    return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function measureLocalStorageBytes() {
    let total = 0;
    let configBytes = 0;
    let historyBytes = 0;
    let metadataBytes = 0;
    try {
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i) || '';
        const v = window.localStorage.getItem(k) || '';
        const sz = (k.length + v.length) * 2;
        total += sz;
        if (k.includes('anicry.config') || k.includes('settings')) configBytes += sz;
        else if (k.includes('continue') || k.includes('history') || k.includes('collections') || k.includes('profile')) historyBytes += sz;
        else if (k.includes('cache') || k.includes('offline') || k.includes('feed')) metadataBytes += sz;
      }
    } catch {}
    return { total, configBytes, historyBytes, metadataBytes };
  }

  async function measureCacheStorageBytes() {
    let total = 0;
    let count = 0;
    if (!('caches' in window)) return { total: 0, count: 0 };
    try {
      const names = await window.caches.keys();
      for (const name of names) {
        const cache = await window.caches.open(name);
        const reqs = await cache.keys();
        count += reqs.length;
        for (const req of reqs.slice(0, 120)) {
          try {
            const resp = await cache.match(req);
            if (!resp) continue;
            const cl = Number(resp.headers.get('content-length') || 0);
            if (cl > 0) {
              total += cl;
            } else {
              const blob = await resp.clone().blob();
              total += blob.size;
            }
          } catch {}
        }
      }
    } catch {}
    return { total, count };
  }

  async function getStorageStats() {
    const ls = measureLocalStorageBytes();
    const cs = await measureCacheStorageBytes();
    let quotaBytes = (currentConfig.offline.maxStorageMB || 150) * 1024 * 1024;
    let usageBytes = ls.total + cs.total;
    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      try {
        const est = await navigator.storage.estimate();
        if (typeof est.usage === 'number' && est.usage > 0) usageBytes = Math.max(usageBytes, est.usage);
        if (typeof est.quota === 'number' && est.quota > 0) quotaBytes = est.quota;
      } catch {}
    }
    const effectiveBudgetMB = getEdition() === 'hosted'
      ? Math.min(25, Number(currentConfig.offline.hostedBasicMaxStorageMB || 25))
      : Number(currentConfig.offline.maxStorageMB || 150);
    const maxBudgetBytes = effectiveBudgetMB * 1024 * 1024;
    const pct = Math.min(100, Math.round((usageBytes / Math.max(1, maxBudgetBytes)) * 100));
    const offlineMetaRaw = safeStorageGet(OFFLINE_META_KEY);
    let lastCachedAt = null;
    try {
      if (offlineMetaRaw) lastCachedAt = JSON.parse(offlineMetaRaw).cachedAt || null;
    } catch {}
    return {
      usageBytes,
      quotaBytes,
      maxBudgetBytes,
      maxBudgetMB: effectiveBudgetMB,
      percent: pct,
      localStorage: ls,
      cacheStorage: cs,
      lastCachedAt,
      offlineMode: Boolean(currentConfig.features.enableOfflineMode || currentConfig.features.enableOfflineBasic),
      edition: getEdition(),
    };
  }

  async function cacheOfflineEssentials() {
    const results = { cachedUrls: [], savedKeys: 0, errors: [] };
    // 1. Snapshot essential user data & config
    const snapshot = {
      cachedAt: Date.now(),
      config: currentConfig,
      edition: getEdition(),
      settings: typeof window.getSettings === 'function' ? window.getSettings() : {},
      profiles: typeof window.getProfiles === 'function' ? window.getProfiles() : [],
      collections: typeof window.getCollections === 'function' ? window.getCollections() : [],
      continueWatching: (() => {
        try {
          if (typeof window.store !== 'undefined' && window.STORE_KEYS?.continue) {
            return window.store.get(window.STORE_KEYS.continue, []);
          }
        } catch {}
        return [];
      })(),
    };
    if (safeStorageSet(OFFLINE_META_KEY, JSON.stringify({
      cachedAt: snapshot.cachedAt,
      edition: snapshot.edition,
      collectionsCount: snapshot.collections.length,
      watchCount: snapshot.continueWatching.length,
    }))) {
      results.savedKeys += 1;
    }

    // 2. Cache essential app assets & LiteAnime offline fixture snapshot
    if ('caches' in window && window.location.protocol !== 'file:') {
      try {
        const cache = await window.caches.open(OFFLINE_CACHE_NAME);
        const urls = ['./', './index.html', './styles.css', './config.json', './js/anicry-config.js', './js/liteanime-adapter.js', '/catalogue.lat.gz', '/liteanime.mjs'];
        for (const url of urls) {
          try {
            const resp = await fetch(url, { cache: 'no-cache' });
            if (resp && resp.ok) {
              await cache.put(url, resp.clone());
              results.cachedUrls.push(url);
            }
          } catch (err) {
            results.errors.push(url);
          }
        }
      } catch (err) {
        results.errors.push('cache_storage');
      }
    }
    return results;
  }

  async function clearStorageCategory(category) {
    if (category === 'posters' || category === 'media') {
      try { window.clientImageCache?.clear?.(); } catch {}
      if ('caches' in window) {
        try {
          const names = await window.caches.keys();
          for (const n of names) {
            if (n !== OFFLINE_CACHE_NAME || category === 'media') {
              await window.caches.delete(n);
            }
          }
        } catch {}
      }
      safeStorageRemove('evertoons.about_img');
      safeStorageRemove('chl.cached_toonui_bg');
      return true;
    }
    if (category === 'metadata') {
      safeStorageRemove(OFFLINE_META_KEY);
      if ('caches' in window) {
        try { await window.caches.delete(OFFLINE_CACHE_NAME); } catch {}
      }
      try { sessionStorage.clear(); } catch {}
      return true;
    }
    if (category === 'all') {
      await clearStorageCategory('posters');
      await clearStorageCategory('metadata');
      return true;
    }
    return false;
  }

  function buildPortableDataBundle() {
    const bundle = {
      format: 'anicry-portable-bundle-v1',
      exportedAt: new Date().toISOString(),
      config: currentConfig,
      settings: typeof window.getSettings === 'function' ? window.getSettings() : {},
      profiles: typeof window.getProfiles === 'function' ? window.getProfiles() : [],
      collections: typeof window.getCollections === 'function' ? window.getCollections() : [],
      watch: (() => {
        try {
          if (typeof window.store !== 'undefined' && window.STORE_KEYS?.continue) {
            return window.store.get(window.STORE_KEYS.continue, []);
          }
        } catch {}
        return [];
      })(),
    };
    return bundle;
  }

  function importPortableDataBundle(raw) {
    const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!isPlainObject(data)) throw new Error('Invalid backup bundle');
    if (data.config) saveConfig(data.config, { replace: true, syncSettings: true });
    if (typeof window.store !== 'undefined' && window.STORE_KEYS) {
      if (data.settings) window.store.set(window.STORE_KEYS.settings, data.settings);
      if (Array.isArray(data.collections)) window.store.set(window.STORE_KEYS.collections, data.collections);
      if (Array.isArray(data.watch)) window.store.set(window.STORE_KEYS.continue, data.watch);
    }
    if (Array.isArray(data.profiles) && window.STORE_KEYS?.profiles) {
      safeStorageSet(window.STORE_KEYS.profiles, JSON.stringify(data.profiles));
    }
    applyToDOM(true);
    return data;
  }

  // Apply immediately from embedded/local config, then refresh hosted /config.json quietly
  applyToDOM(false);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      applyToDOM(false);
      loadHostedConfig();
    });
  } else {
    loadHostedConfig();
  }

  window.AniCryConfig = Object.freeze({
    DEFAULT_CONFIG,
    get: getConfig,
    getDefault: () => deepClone(DEFAULT_CONFIG),
    save: saveConfig,
    replaceRaw,
    reset: resetConfig,
    exportJSON,
    applyToDOM,
    loadHostedConfig,
    deriveBrandNames,
    deriveFaviconInitials,
    getEdition,
    getEditionLabel,
    getAppName,
    getAiName,
    getScrollName,
  });

  window.AniCryStorage = Object.freeze({
    formatBytes,
    getStats: getStorageStats,
    cacheOfflineEssentials,
    clearCategory: clearStorageCategory,
    buildPortableDataBundle,
    importPortableDataBundle,
  });

  /* ============== CROSS-INSTANCE ANICRY <-> LITEANIME LINKING ==============
   * Any AniCry website/instance exposes <meta name="anicry-instance"> and
   * /.well-known/anicry.json so peer instances can detect each other and
   * offer one-click LiteAnime linking without ever exposing private tokens.
   */
  const LINK_PEERS_KEY = 'anicry.linked_instances.v1';
  const INSTANCE_ID_KEY = 'anicry.instance_id.v1';
  const getInstanceId = () => {
    let id = safeStorageGet(INSTANCE_ID_KEY);
    if (!id) {
      id = 'ani_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      safeStorageSet(INSTANCE_ID_KEY, id);
    }
    return id;
  };
  const getPeers = () => {
    try {
      const arr = JSON.parse(safeStorageGet(LINK_PEERS_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  };
  const savePeers = (peers) => {
    const clean = (Array.isArray(peers) ? peers : []).slice(0, 20);
    safeStorageSet(LINK_PEERS_KEY, JSON.stringify(clean));
    return clean;
  };
  const buildLocalAnnouncement = () => {
    const la = window.__liteAnimeAuth || {};
    return {
      protocol: 'anicry-link/v1',
      instanceId: getInstanceId(),
      appName: getAppName(),
      origin: window.location.origin,
      liteAnime: {
        connected: Boolean(la.connected),
        userLabel: la.user?.name || la.user?.sub || null,
        scope: la.scope || 'watchlist:read',
      },
      timestamp: Date.now(),
    };
  };

  let linkChannel = null;
  try {
    if (typeof BroadcastChannel === 'function') {
      linkChannel = new BroadcastChannel('anicry_instance_link');
      linkChannel.onmessage = (ev) => {
        const msg = ev && ev.data;
        if (!msg || msg.protocol !== 'anicry-link/v1') return;
        if (msg.type === 'ANICRY_ANNOUNCE' && msg.instanceId !== getInstanceId()) {
          const peers = getPeers();
          const idx = peers.findIndex((p) => p.origin === msg.origin);
          const entry = {
            instanceId: msg.instanceId,
            appName: String(msg.appName || 'AniCry').slice(0, 48),
            origin: msg.origin,
            liteAnimeConnected: Boolean(msg.liteAnime && msg.liteAnime.connected),
            userLabel: msg.liteAnime && msg.liteAnime.userLabel ? String(msg.liteAnime.userLabel).slice(0, 48) : null,
            lastSeen: Date.now(),
          };
          if (idx >= 0) peers[idx] = { ...peers[idx], ...entry };
          else peers.unshift(entry);
          savePeers(peers);
          try {
            window.dispatchEvent(new CustomEvent('anicry:peer-detected', { detail: entry }));
          } catch {}
        } else if (msg.type === 'ANICRY_PING') {
          try { linkChannel.postMessage({ type: 'ANICRY_ANNOUNCE', ...buildLocalAnnouncement() }); } catch {}
        }
      };
      // Announce this instance on load
      setTimeout(() => {
        try {
          linkChannel.postMessage({ type: 'ANICRY_PING', origin: window.location.origin });
          linkChannel.postMessage({ type: 'ANICRY_ANNOUNCE', ...buildLocalAnnouncement() });
        } catch {}
      }, 200);
    }
  } catch {}

  async function probeInstance(rawOrigin) {
    let origin = '';
    try {
      const u = new URL(String(rawOrigin || '').trim());
      if (u.protocol !== 'https:' && !(u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))) {
        throw new Error('Use an HTTPS AniCry website URL.');
      }
      origin = u.origin;
    } catch {
      throw new Error('Enter a valid AniCry website URL (e.g. https://anilarp.ai.studio).');
    }
    const res = await fetch(`${origin}/.well-known/anicry.json`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`No AniCry discovery manifest found at ${origin} (HTTP ${res.status}).`);
    const info = await res.json();
    if (!info || info.anicry !== true || info.protocol !== 'anicry-link/v1') {
      throw new Error(`${origin} did not announce a valid AniCry instance.`);
    }
    const peers = getPeers();
    const entry = {
      origin,
      appName: String(info.appName || 'AniCry').slice(0, 48),
      version: String(info.version || '').slice(0, 24),
      oauthConfigured: Boolean(info.liteAnime && info.liteAnime.oauthConfigured),
      scopes: String((info.liteAnime && info.liteAnime.scopes) || 'watchlist:read'),
      lastSeen: Date.now(),
    };
    const idx = peers.findIndex((p) => p.origin === origin);
    if (idx >= 0) peers[idx] = { ...peers[idx], ...entry };
    else peers.unshift(entry);
    savePeers(peers);
    return entry;
  }

  function removePeer(origin) {
    savePeers(getPeers().filter((p) => p.origin !== origin));
  }

  function buildLinkHandoffUrl(targetOrigin) {
    const u = new URL(targetOrigin);
    const ann = buildLocalAnnouncement();
    u.searchParams.set('anicry_link_from', ann.origin);
    if (ann.liteAnime.connected && ann.liteAnime.userLabel) {
      u.searchParams.set('anicry_la_hint', ann.liteAnime.userLabel);
    }
    return u.toString();
  }

  function checkIncomingLinkHint() {
    try {
      const qs = new URLSearchParams(window.location.search);
      const from = qs.get('anicry_link_from');
      if (!from) return null;
      const u = new URL(from);
      if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') return null;
      const hint = (qs.get('anicry_la_hint') || '').slice(0, 48);
      const peers = getPeers();
      const entry = {
        origin: u.origin,
        appName: 'AniCry Peer',
        liteAnimeConnected: Boolean(hint),
        userLabel: hint || null,
        lastSeen: Date.now(),
      };
      const idx = peers.findIndex((p) => p.origin === u.origin);
      if (idx >= 0) peers[idx] = { ...peers[idx], ...entry };
      else peers.unshift(entry);
      savePeers(peers);
      // Clean URL params quietly
      qs.delete('anicry_link_from');
      qs.delete('anicry_la_hint');
      const cleanUrl = window.location.pathname + (qs.toString() ? `?${qs.toString()}` : '') + window.location.hash;
      window.history.replaceState({}, '', cleanUrl);
      return entry;
    } catch {
      return null;
    }
  }

  window.addEventListener('message', (ev) => {
    const msg = ev && ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ANICRY_DISCOVER_REQUEST' && ev.source && ev.origin && ev.origin !== 'null') {
      try {
        ev.source.postMessage({ type: 'ANICRY_DISCOVER_RESPONSE', ...buildLocalAnnouncement() }, ev.origin);
      } catch {}
    }
  });

  window.AniCryLink = Object.freeze({
    getInstanceId,
    getPeers,
    probeInstance,
    removePeer,
    announceNow: () => {
      try {
        if (linkChannel) linkChannel.postMessage({ type: 'ANICRY_ANNOUNCE', ...buildLocalAnnouncement() });
      } catch {}
    },
    buildLinkHandoffUrl,
    checkIncomingLinkHint,
  });
})();
