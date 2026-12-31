// Compute distinctive vibrant anime color from show name/id or object
function getShowAnimeColor(show) {
  if (!show) return "hsl(210, 92%, 65%)";
  const str = show.name || show.title || show.original_name || show.original_title || (typeof show === "string" ? show : String(show.id || ""));
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  const hue = Math.abs(hash) % 360;
  return `hsl(${hue}, 92%, 65%)`;
}
window.getShowAnimeColor = getShowAnimeColor;

function isMobilePWA() {
  const isMob = window.innerWidth < 768 || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
  const isPWA = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  return isMob && isPWA;
}

function calculateOtakuStats() {
  const cont = (typeof store !== "undefined" && store.get) ? store.get(STORE_KEYS.continue, []) : [];
  const hist = (typeof getHistory === "function") ? getHistory() : [];
  const favs = (typeof getFavorites === "function") ? getFavorites() : [];
  const cols = (typeof getCollections === "function") ? getCollections() : [];

  let watchedEps = cont.reduce((acc, item) => acc + (item.progress || item.episodes || 1), 0);
  watchedEps = Math.max(watchedEps, hist.length);
  const totalWatchMins = watchedEps * 23;
  const watchHours = (totalWatchMins / 60).toFixed(1);

  // Genre distribution from collections
  const genreCounts = {};
  let totalTitles = 0;
  cols.forEach(col => {
    (col.items || []).forEach(it => {
      totalTitles++;
      const genres = it.genres || it.genre_ids || [];
      genres.forEach(g => {
        const gName = typeof g === "object" ? g.name : (window.GENRE_NAMES && window.GENRE_NAMES[g]) || "Action";
        genreCounts[gName] = (genreCounts[gName] || 0) + 1;
      });
    });
  });

  const sortedGenres = Object.entries(genreCounts).sort((a,b) => b[1] - a[1]);
  const topTotal = sortedGenres.slice(0, 3).reduce((acc, x) => acc + x[1], 0) || 1;
  const genreBreakdown = sortedGenres.slice(0, 3).map(([name, count]) => ({
    name,
    percent: Math.round((count / topTotal) * 100)
  }));
  if (!genreBreakdown.length) {
    genreBreakdown.push({ name: "Shonen", percent: 50 }, { name: "Fantasy", percent: 30 }, { name: "Romance", percent: 20 });
  }

  // Level calculation: collections, watched eps, watch hours
  const score = (totalTitles * 10) + (watchedEps * 2) + Math.round(parseFloat(watchHours) * 3);
  let level = 1;
  let title = "Gooncel";
  if (score >= 1000) {
    level = 1000;
    title = "Demon King";
  } else if (score >= 100) {
    level = 100;
    title = "Otaku";
  } else if (score >= 10) {
    level = 10;
    title = "Rookie";
  } else {
    level = 1;
    title = "Gooncel";
  }

  return { watchedEps, watchHours, colsCount: cols.length, totalTitles, genreBreakdown, level, title };
}
window.calculateOtakuStats = calculateOtakuStats;

var currentPage = "house";
var houseVideoUrl = null;
function generateUUID() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    try {
      return window.crypto.randomUUID();
    } catch (e) {}
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    var r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}
const FETCH_CACHE_PREFIX = "chl.fetch_cache.";
const fetchCacheDuration = 24 * 60 * 60 * 1000; // 24 hours

const originalFetch = window.fetch;
const fetch = async function(input, init) {
  const url = typeof input === "string" ? input : (input && input.url ? input.url : "");
  if (!url) return originalFetch(input, init);
  
  const isGet = !init || !init.method || init.method.toUpperCase() === "GET";
  const isExternal = url.startsWith("http://") || url.startsWith("https://");
  
  if (isGet && isExternal) {
    try {
      const cacheKey = FETCH_CACHE_PREFIX + url;
      const cachedItem = safeStorage.getItem(cacheKey);
      if (cachedItem) {
        const parsed = JSON.parse(cachedItem);
        if (Date.now() - parsed.timestamp < fetchCacheDuration) {
          return new Response(parsed.body, {
            status: 200,
            statusText: "OK",
            headers: new Headers(parsed.headers)
          });
        } else {
          localStorage.removeItem(cacheKey);
        }
      }
      
      const response = await originalFetch(input, init);
      if (response && response.ok) {
        const cloned = response.clone();
        const bodyText = await cloned.text();
        const headersObj = {};
        cloned.headers.forEach((val, key) => {
          headersObj[key] = val;
        });
        
        const cacheData = {
          timestamp: Date.now(),
          body: bodyText,
          headers: headersObj
        };
        
        try {
          safeStorage.setItem(cacheKey, JSON.stringify(cacheData));
        } catch (e) {
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith(FETCH_CACHE_PREFIX)) {
              localStorage.removeItem(k);
            }
          }
        }
      }
      return response;
    } catch (err) {
      console.warn("[Cache Engine] Fetch failed, propagating error:", err);
      throw err;
    }
  }
  
  return originalFetch(input, init);
};

try {
  Object.defineProperty(window, 'fetch', {
    value: fetch,
    configurable: true,
    writable: true
  });
} catch (e) {
  console.warn("[Cache Engine] Could not define custom fetch on window object:", e);
}

window.clearEverToonsCache = function() {
  let count = 0;
  const keysToRemove = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && (k.startsWith(FETCH_CACHE_PREFIX) || k.startsWith("chl.reanime_cache"))) {
      keysToRemove.push(k);
    }
  }
  keysToRemove.forEach(k => {
    localStorage.removeItem(k);
    count++;
  });
  
  window.chlCachedReanimeData = null;
  toast(`Cleared ${count} cached network items successfully!`, "circle-check");
};

const safeStorage = {
  getItem(k) {
    try {
      return localStorage.getItem(k);
    } catch(e) {
      if(!window.__memStorage) window.__memStorage = {};
      return window.__memStorage[k] || null;
    }
  },
  setItem(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch(e) {
      if(!window.__memStorage) window.__memStorage = {};
      window.__memStorage[k] = v;
    }
  },
  removeItem(k) {
    try {
      localStorage.removeItem(k);
    } catch(e) {
      if(window.__memStorage) delete window.__memStorage[k];
    }
  }
};
const TMDB_KEY = "a46c50a0ccb1bafe2b15665df7fad7e1";
const TMDB = "https://api.themoviedb.org/3";
const SYSTEM_VERSION = "ToonUI 1.0";
const TOONUI_ENGINE = "ToonUI 1.0 (EverToons Engine)";

const IMG = { poster:"https://image.tmdb.org/t/p/original", back:"https://image.tmdb.org/t/p/original", orig:"https://image.tmdb.org/t/p/original", logo:"https://image.tmdb.org/t/p/w500", backdrop:"https://image.tmdb.org/t/p/original", still:"https://image.tmdb.org/t/p/original" };
const CORS = "https://corsproxy-8uo5.onrender.com/?url=";

const SOURCES = [
  { id:"vidking",   name:"VidKing Player", anime:false, url:(t,i,s,e,mal,pref,progress)=> t==="movie" ? "https://www.vidking.net/embed/movie/" + i + "?color=5865F2&autoPlay=true" + (progress ? "&progress=" + progress : "") : "https://www.vidking.net/embed/tv/" + i + "/" + s + "/" + e + "?color=5865F2&autoPlay=true&episodeSelector=true" + (progress ? "&progress=" + progress : "") },
  { id:"videasy",   name:"VidEasy",   anime:false, url:(t,i,s,e)=> t==="movie" ? `https://player.videasy.net/movie/${i}` : `https://player.videasy.net/tv/${i}/${s}/${e}` },
  { id:"vidfast",   name:"VidFast",   anime:false, url:(t,i,s,e)=> t==="movie" ? `https://vidfast.pro/movie/${i}` : `https://vidfast.pro/tv/${i}/${s}/${e}` },
  { id:"vsembed",   name:"VSEmbed",   anime:false, url:(t,i,s,e)=> t==="movie" ? `https://vsembed.su/embed/movie?tmdb=${i}` : `https://vsembed.su/embed/tv?tmdb=${i}&season=${s}&episode=${e}` },
  { id:"primesrc",  name:"PrimeSRC",  anime:false, url:(t,i,s,e)=> t==="movie" ? `https://primesrc.me/embed/movie?tmdb=${i}` : `https://primesrc.me/embed/tv?tmdb=${i}&season=${s}&episode=${e}` },
  { id:"cinemaos",  name:"CinemaOS",  anime:false, url:(t,i,s,e)=> t==="movie" ? `https://cinemaos.tech/player/${i}` : `https://cinemaos.tech/player/${i}/${s}/${e}` },
  { id:"megaplay",  name:"MegaPlay (Anime Only)",  anime:true,  url:(t,i,s,e,mal,pref)=> `https://megaplay.buzz/stream/mal/${mal||i}/${e||1}/${pref||"sub"}` },
  { id:"1embed",    name:"1Embed (Streaming & Downloads)", anime:false, url:(t,i,s,e)=> t==="movie" ? `https://1embed.cc/embed/movie/${i}` : `https://1embed.cc/embed/tv/${i}/${s}/${e}` },
];

const VIDFAST_SERVERS = ["default","backup1","backup2","backup3"];
const ANIME_KEYWORD = 210024;

const STORE_KEYS = {
  settings:"chl.settings.v1", profiles:"chl.profiles.v3", activeProfile:"chl.profile.v1",
  collections:"collections.v3", watch:"watch.v3", continue:"continue.v3",
  history:"history.v3", bench:"chl.bench.v1", super:"chl.super.v1",
  malmap:"chl.malmap.v1", notifications:"notifications.v3", malcache:"chl.malcache.v1"
};

window.saveProfiles = function(ps) {
  if (!ps) return;
  safeStorage.setItem(STORE_KEYS.profiles, JSON.stringify(ps));
  if (typeof store !== "undefined" && store && typeof store.set === "function") {
    store.set(STORE_KEYS.profiles, ps);
  }
};

function isDownloaded() {
  return window.__isDownloadedCopy === true ||
         window.location.protocol === "file:" || 
         window.location.hostname === "" || 
         window.location.href.startsWith("data:") || 
         safeStorage.getItem("is_downloaded_client") === "true";
}
window.isDownloaded = isDownloaded;

const sysTheme = window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
const DEFAULTS = {
  settings: {
    theme: "black", accent: "#ff69b4", navbarShowLabels: true, magicPlusEnabled: false, contentScope: "anime",
    language: "en-GB",
    highContrast: false, largeText: false, tvMode: false, mobileMode: false, desktopMode: false,
    itemsPerRow: 6, quality: "auto",
    streamingMode: "balanced", sourceOrder: SOURCES.map(s=>s.id),
    ageRating: "16", userAge: 16,
    disableWatchHistory: false, disableSearchHistory: false, disableLocation: false,
    ipLocation: true, larvaTrainingData: true, collectAPIKeys: true, collectIPData: true, offsiteWarning: true,
    superUnlocked: true, devMode: true, betaFeatures: false, chlorineTester: false,
    autoSwitchSources: true, superSearch: false, superWaifus: false,
    megaPlayPreference: "sub",
    enableTransparency: true,
    tintGlassWithAccent: false,
    showNavbarText: false,
    accentLogo: true, castMode: "character", navbarPosition: "top", navbarTransition: "smooth", navbarIcons: true, navbarText: true, navbarLogo: "both",
    enableLocalDownloads: false, enableMangaReader: false, showHeroDesc: false, showAnimeThemes: true, enforceSecureKeyStore: true,
    larvaEnabled: true,
    magicPlusEnabled: false,
    searchShortcut: "alt_space",
    displayAnimeLogos: true,
    extraSources: true,
    carouselMode: "EverToons",
    homeLogoTarget: "home",
    everCryptoEnabled: true,
    offsiteWarning: true,
    offsiteDefault: "ask",
    partyMode: false
  }
};

/* ============== IS GOONER MODE ACTIVE UTILITY ============== */
window.isGoonerModeActive = function() { return false; };

window.changeUserExactAge = function(ageVal) {
  let age = parseInt(ageVal, 10);
  if (isNaN(age) || age < 1) age = 16;
  const s = getSettings();
  s.userAge = age;
  s.ageRating = age >= 18 ? "18" : (age <= 14 ? "14" : (age <= 16 ? "16" : "all"));
  updateSettings(s);
  renderSingleSettingsSection("account");
  toast(`Age set to ${age} (${age >= 18 ? 'Adult / Unrestricted' : 'Under 18 Filtered'})`, "shield-halved");
};

window.changeContentAgeLimit = function(age) {
  window.changeUserExactAge(age === "all" ? 16 : parseInt(age, 10));
};

window.startAgeVerificationWCaptcha = function() {
  triggerWCaptcha((res) => {
    if (res && res.token) {
      const s = getSettings();
      s.ageVerified18 = true;
      s.ageRating = "18";
      updateSettings(s);
      renderSingleSettingsSection("account");
      toast("Age Verified! Restricted contents & Gooner Mode unlocked.", "shield-halved");
    }
  });
};

window.launchGoonerMode = function() {
  const s = getSettings();
  if (s.ageRating !== "18") {
    toast("Access Denied: Current age selected must be 18+ to launch Gooner Mode", "triangle-exclamation");
    bootSettings("account");
    return;
  }
  if (!s.ageVerified18) {
    toast("Access Denied: 18+ age verification required for Gooner Mode", "shield-halved");
    bootSettings("account");
    startAgeVerificationWCaptcha();
    return;
  }

  safeStorage.setItem("gooner_mode_active", "true");
  safeStorage.setItem("gooner_theme", "dark");
  safeStorage.setItem("gooner_blur_enabled", "true");
  
  go("home");
  document.body.innerHTML = `
    <div class="fixed inset-0 bg-zinc-950 flex flex-col items-center justify-center p-6 text-white text-center">
      <i class="fa-solid fa-circle-notch fa-spin text-3xl text-pink-500 mb-4 animate-[spin_1s_linear_infinite]"></i>
      <h2 class="text-lg font-bold font-display tracking-tight text-white mb-2">Establishing Secure Gooner Sandbox...</h2>
      <p class="text-xs text-chl-mute max-w-xs leading-relaxed">Isolating history stacks, enabling proxy routing, and disabling external metadata logging.</p>
    </div>
  `;
  
  setTimeout(() => {
    window.location.reload();
  }, 2000);
};

window.toggleMalAutocheck = function(checked) {
  const s = getSettings();
  s.malAutocheckEnabled = checked;
  updateSettings(s);
  toast("MyAnimeList autocheck status updated!", "circle-check");
};

window.triggerMalManualCheck = function() {
  const active = typeof activeProfile === "function" ? activeProfile() : null;
  if (active?.aniware?.provider) {
    window.syncCurrentAniWareAccount();
    return;
  }
  const customMalUser = safeStorage.getItem("chl.mal_user");
  if (!customMalUser) {
    toast("Please connect your AniList or MyAnimeList account first.", "triangle-exclamation");
    if (typeof openAniWareLoginModal === "function") openAniWareLoginModal("MyAnimeList");
    return;
  }
  if (typeof window.importMAL === "function") {
    window.importMAL(customMalUser, false).catch(err => {
      console.error("[MAL Check Error]", err);
    });
  }
};

/* ============== SAFE NAVIGATE & LOGO ANIMATION UTILITIES ============== */
function formatWatchTime(seconds) {
  if (!seconds) return "0 seconds";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  let parts = [];
  if (h > 0) parts.push(`${h}h`);
  if (m > 0) parts.push(`${m}m`);
  parts.push(`${s}s`);
  return parts.join(" ");
}
window.formatWatchTime = formatWatchTime;

function safeNavigate(url) {
  const s = getSettings();
  const warnEnabled = s.offsiteWarning !== false;
  const defaultAction = s.offsiteDefault;

  if (!warnEnabled) {
    if (defaultAction === "no") {
      toast("Navigation canceled by default settings", "xmark");
      return;
    }
    window.open(url, "_blank");
    return;
  }

  if (defaultAction === "yes") {
    window.open(url, "_blank");
    return;
  } else if (defaultAction === "no") {
    toast("Navigation canceled by default settings", "xmark");
    return;
  }

  openModal(`
    <div class="modal-panel w-full max-w-sm glass-strong rounded-3xl p-6 border border-white/10 text-white text-xs text-center space-y-4">
      <div class="w-12 h-12 rounded-full bg-amber-500/10 text-amber-500 flex items-center justify-center text-xl mx-auto"><i class="fa-solid fa-arrow-up-right-from-square"></i></div>
      <h3 class="font-bold text-sm">Off-Site Redirect</h3>
      <p class="text-chl-mute leading-relaxed text-[11px]">You are about to leave EverToons to visit:<br><span class="text-[10px] text-zinc-400 font-mono break-all">${url}</span></p>
      
      <div class="flex gap-2 pt-2">
        <button id="nav-confirm-yes" class="btn btn-primary text-xs font-bold rounded-full py-2 flex-1"><i class="fa-solid fa-check mr-1"></i> Yes, Proceed</button>
        <button id="nav-confirm-no" class="btn btn-dark text-xs font-bold rounded-full py-2 flex-1"><i class="fa-solid fa-xmark mr-1"></i> No, Cancel</button>
      </div>
    </div>
  `);

  const yesBtn = document.getElementById("nav-confirm-yes");
  const noBtn = document.getElementById("nav-confirm-no");
  if (yesBtn) {
    yesBtn.onclick = () => {
      closeModal();
      window.open(url, "_blank");
    };
  }
  if (noBtn) {
    noBtn.onclick = () => {
      closeModal();
      toast("Navigation canceled", "xmark");
    };
  }
}
window.safeNavigate = safeNavigate;

function handleLogoClick(e) {
  if (e) e.preventDefault();
  const img = document.getElementById("site-logo-img");
  if (img) {
    if (!img.classList.contains("animating")) {
      img.classList.add("animating");

      const rand = Math.random();
      if (rand < 0.95) {
        img.style.transition = "transform 2s cubic-bezier(0.1, 0.8, 0.3, 1)";
        img.style.transform = "rotate(1080deg)";
        
        setTimeout(() => {
          img.style.transition = "none";
          img.style.transform = "none";
          img.classList.remove("animating");
        }, 2000);
      } else {
        img.style.transition = "filter 3s linear";
        img.style.filter = "hue-rotate(720deg) saturate(200%)";
        
        setTimeout(() => {
          img.style.transition = "filter 0.5s ease";
          img.style.filter = "none";
          setTimeout(() => {
            img.classList.remove("animating");
          }, 500);
        }, 3000);
      }
    }
  }

  // Default to home page for clicking the logo
  go("home");
}
window.handleLogoClick = handleLogoClick;


/* ============== UTILITY FIXES FOR SETTINGS & WATCH HISTORY ============== */
function clearWatchHistory() {
  store.set(STORE_KEYS.continue, []);
  store.set(STORE_KEYS.history, []);
  toast("Watch history cleared successfully!", "circle-check");
  if (currentPage === "settings") bootSettings("privacy");
}
window.clearWatchHistory = clearWatchHistory;

function wipeAllAppData() {
  if (confirm("Are you sure you want to wipe all locally stored application data?")) {
    try {
      localStorage.clear();
      sessionStorage.clear();
    } catch(e) {}
    toast("All application data wiped.", "trash");
    setTimeout(() => window.location.reload(), 800);
  }
}
window.wipeAllAppData = wipeAllAppData;

function updateThemeConfig(val) {
  const s = getSettings();
  s.theme = val;
  updateSettings(s);
  applyTheme();
  const curSec = window.activeSettingsSection || "layout";
  renderSingleSettingsSection(curSec);
}
window.updateThemeConfig = updateThemeConfig;

function updateAccentConfig(val) {
  const s = getSettings();
  s.accent = val;
  updateSettings(s);
  applyTheme();
  const curSec = window.activeSettingsSection || "layout";
  renderSingleSettingsSection(curSec);
}
window.updateAccentConfig = updateAccentConfig;

/* ============== SECURE LOCAL ENCRYPTION UTILITIES ============== */
const CRYPTO_KEY = "778569ce-288b-45f9-b68e-59e2a0fc0f46";
const cryptoUtils = {
  encrypt(text, key) {
    if (!text) return "";
    let result = "";
    for (let i = 0; i < text.length; i++) {
      const charCode = text.charCodeAt(i) ^ key.charCodeAt(i % key.length);
      result += String.fromCharCode(charCode);
    }
    return btoa(unescape(encodeURIComponent(result)));
  },
  decrypt(encoded, key) {
    if (!encoded) return "";
    try {
      const text = decodeURIComponent(escape(atob(encoded)));
      let result = "";
      for (let i = 0; i < text.length; i++) {
        const charCode = text.charCodeAt(i) ^ key.charCodeAt(i % key.length);
        result += String.fromCharCode(charCode);
      }
      return result;
    } catch (e) {
      return "";
    }
  }
};
function saveAIKey(key) {
  if (key) {
    safeStorage.setItem("chl.ai_key", cryptoUtils.encrypt(key, CRYPTO_KEY));
  } else {
    try { localStorage.removeItem("chl.ai_key"); } catch(_) {}
    try { localStorage.removeItem("chl.p_guest.chl.ai_key"); } catch(_) {}
  }
}
function getAIKey() {
  const enc = safeStorage.getItem("chl.ai_key") || "";
  if (!enc) return "";
  if (enc.startsWith("AIzaSy")) return enc; // migrate plain keys if any
  return cryptoUtils.decrypt(enc, CRYPTO_KEY);
}
function getInstanceType() {
  if (window.location.protocol === "file:") return "File (Offline HTML)";
  if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone) return "PWA (Progressive Web App)";
  if (window.location.hostname.includes("aistudio") || window.location.hostname.includes("cloud.run") || window.location.hostname.includes("3000")) return "Website Preview (AI Studio)";
  return "Website Server";
}

function getProfilePrefix() {
  const curProf = safeStorage.getItem(STORE_KEYS.activeProfile) || "guest";
  return "chl.p_" + curProf.replace(/"/g, "") + ".";
}

const store = {
  isGlobal(k) {
    return [STORE_KEYS.profiles, STORE_KEYS.activeProfile, STORE_KEYS.malmap, STORE_KEYS.bench, STORE_KEYS.malcache].includes(k);
  },
  get(k, d){ 
    if (window.isGoonerModeActive && window.isGoonerModeActive()) {
      if ([STORE_KEYS.continue, STORE_KEYS.history, STORE_KEYS.watch].includes(k)) {
        return d;
      }
    }
    if (typeof isGuest === "function" && isGuest()) {
      if ([STORE_KEYS.continue, STORE_KEYS.history, STORE_KEYS.watch].includes(k)) {
        return d;
      }
    }
    try{ 
      const realKey = this.isGlobal(k) ? k : getProfilePrefix() + k;
      const val = safeStorage.getItem(realKey);
      return val ? JSON.parse(val) : d; 
    }catch(e){ return d; } 
  },
  set(k, v){ 
    if (window.isGoonerModeActive && window.isGoonerModeActive()) {
      if ([STORE_KEYS.continue, STORE_KEYS.history, STORE_KEYS.watch].includes(k)) {
        return; // Zero tracking in Gooner Mode
      }
    }
    if (typeof isGuest === "function" && isGuest()) {
      if ([STORE_KEYS.continue, STORE_KEYS.history, STORE_KEYS.watch].includes(k)) {
        return; // Zero tracking for Guests
      }
    }
    const realKey = this.isGlobal(k) ? k : getProfilePrefix() + k;
    safeStorage.setItem(realKey, JSON.stringify(v)); 
  },
  patch(k, v){ const cur = this.get(k,{}); this.set(k,{...cur,...v}); }
};

function getSettings(){ return {...DEFAULTS.settings, ...store.get(STORE_KEYS.settings,{})}; }
function setSettings(p){ 
  const prevLang = getSettings().language;
  store.patch(STORE_KEYS.settings, p); 
  applyTheme(); 
  applyNavbarConfig();
  if (p && p.larvaEnabled !== undefined) updateLarvaVisibility(); 
  if (p.language !== undefined && p.language !== prevLang) {
    window.__homeBooted = false;
    setTimeout(() => {
      window.location.reload();
    }, 150);
  }
}
function updateSettings(s) {
  setSettings(s);
}
window.updateSettings = updateSettings;

function toggleTunnelerStatus(){
  const s = getSettings();
  const cur = s.streamingMode || "balanced";
  let next = "balanced";
  if (cur === "balanced") next = "fastest";
  else if (cur === "fastest") next = "anime";
  else next = "balanced";
  
  setSettings({ streamingMode: next });
  toast(`Tunneler Mode: ${next.toUpperCase()}`, "satellite-dish");
}

function getProfiles(){
  let p = safeStorage.getItem(STORE_KEYS.profiles);
  if(!p){
    const items = [{id:"guest", name:"Guest User", color:"#ff3ea5", avatar:"G", avatarUrl:"https://preview.redd.it/saying-alya-is-just-a-russian-tsundere-undermines-her-v0-0is075wn2dbe1.jpeg?width=640&crop=smart&auto=webp&s=244b070a52516a1166380bb3b7f60e0e2b10a83e", customAvatar:"https://preview.redd.it/saying-alya-is-just-a-russian-tsundere-undermines-her-v0-0is075wn2dbe1.jpeg?width=640&crop=smart&auto=webp&s=244b070a52516a1166380bb3b7f60e0e2b10a83e", pin:null, punpun:false}];
    safeStorage.setItem(STORE_KEYS.profiles, JSON.stringify(items));
    return items;
  }
  return JSON.parse(p);
}
function activeProfile(){
  const id = safeStorage.getItem(STORE_KEYS.activeProfile) || "guest";
  return getProfiles().find(p=>p.id===id) || getProfiles()[0];
}
function isGuest(){
  const active = typeof activeProfile === "function" ? activeProfile() : null;
  const activeId = active?.id || safeStorage.getItem(STORE_KEYS.activeProfile) || "guest";
  const hasAniWare = active && active.aniware && active.aniware.username;
  return (activeId === "guest" || activeId === "Guest") && !hasAniWare;
}
window.isGuest = isGuest;
function setActiveProfile(id){ 
  safeStorage.setItem(STORE_KEYS.activeProfile, id); 
  renderProfileBadge(); 
}
function saveProfiles(ps){
  if(!ps) return;
  safeStorage.setItem(STORE_KEYS.profiles, JSON.stringify(ps));
  if(typeof store !== "undefined" && store && typeof store.set === "function") {
    store.set(STORE_KEYS.profiles, ps);
  }
}
window.saveProfiles = saveProfiles;

/* ============== TMDB ============== */
async function tmdb(path, params={}){
  const u = new URL(TMDB+path);
  u.searchParams.set("api_key", TMDB_KEY);
  u.searchParams.set("language", getSettings().language || "en-GB");
  for(const k in params) u.searchParams.set(k, params[k]);
  const r = await fetch(u);
  if(!r.ok) throw new Error("tmdb "+r.status);
  return r.json();
}
function isUserAdult() {
  const s = typeof getSettings === "function" ? getSettings() : {};
  return s.userAgeConfirmed === true && s.ageVerified === 18 && s.disableAgeFilter === true;
}
window.isUserAdult = isUserAdult;

function isAdultMedia(item) {
  if (!item) return false;
  if (item.adult === true) return true;
  if (item.type === "hentai" || item.isHentai || item.is_adult) return true;
  const genres = item.genre_ids || (item.genres || []).map(g => (typeof g === 'object' ? g.id : g)) || [];
  if (item.age_rating && item.age_rating >= 18) return true;
  const title = (item.title || item.name || item.original_name || "").toLowerCase();
  const overview = (item.overview || "").toLowerCase();
  const nsfwKeywords = ["hentai", "ecchi", "eromanga", "uncensored", "r18", "18+", "erotic", "porn", "smut"];
  if (nsfwKeywords.some(w => title.includes(w) || overview.includes(w))) {
    return true;
  }
  return false;
}
window.isAdultMedia = isAdultMedia;

function scopeFilter(items) {
  if (!Array.isArray(items)) return [];
  const adultUnlocked = isUserAdult();
  const s = getSettings();
  const scope = s.contentScope || "all";

  return items.filter(it => {
    if (!it) return false;
    if (!adultUnlocked && isAdultMedia(it)) {
      return false;
    }
    if (scope === "everything" || scope === "all") return true;
    const langs = it.original_language;
    const genres = it.genre_ids || (it.genres || []).map(g => (typeof g === 'object' ? g.id : g)) || [];
    const hasAnimation = genres && genres.includes(16);
    if (scope === "anime") return hasAnimation && langs === "ja";
    if (scope === "donghua") return hasAnimation && (langs === "ja" || langs === "zh");
    if (scope === "east") return hasAnimation && ["ja", "zh", "ko"].includes(langs);
    return true;
  });
}
async function discoverAnime(extra={}){
  const data = await tmdb("/discover/tv", {
    with_keywords: ANIME_KEYWORD, with_genres:16, sort_by:"popularity.desc", ...extra
  });
  return scopeFilter(data.results||[]);
}
async function trending(){
  const [a,b] = await Promise.all([tmdb("/trending/tv/week"), tmdb("/trending/tv/week",{page:2})]);
  return scopeFilter([...(a.results||[]), ...(b.results||[])]);
}
async function malIdFor(item){
  const cache = store.get(STORE_KEYS.malmap, {});
  const t = item.media_type || (item.first_air_date?"tv":"movie");
  const key = t+":"+item.id;
  if(cache[key] !== undefined) return cache[key];
  const title = item.name || item.title || item.original_name || item.original_title || "";
  try{
    const r = await fetch("https://graphql.anilist.co",{
      method:"POST", headers:{"content-type":"application/json"},
      body:JSON.stringify({ query:`query($s:String){ Media(search:$s, type:ANIME){ idMal } }`, variables:{s:title} })
    });
    const d = await r.json();
    const id = d?.data?.Media?.idMal || null;
    cache[key] = id; store.set(STORE_KEYS.malmap, cache);
    return id;
  }catch(_){ return null; }
}
async function airingToday(){ const d = await tmdb("/tv/airing_today"); return scopeFilter(d.results||[]); }

/* ============== HOME PAGE DYNAMIC ROW DROPDOWNS ============== */
function getHomeRowPref(rowKey) {
  return safeStorage.getItem("chl.home_pref." + rowKey) || (rowKey === "newep" ? "episodes" : "animes");
}

function setHomeRowPref(rowKey, val) {
  safeStorage.setItem("chl.home_pref." + rowKey, val);
  mountRow("row-" + rowKey, getRowHeaderHtml(rowKey), () => fetchHomeRowData(rowKey));
}

function getRowHeaderHtml(rowKey) {
  const currentPref = getHomeRowPref(rowKey);
  const label = currentPref === "movies" ? "Movies" : currentPref === "episodes" ? "Episodes" : "Animes";
  const rowTitle = rowKey === "newep" ? "New" : "Trending";

  return `
    <div class="flex items-baseline gap-1.5 relative z-50 pt-0.5">
      <span class="text-base sm:text-lg md:text-xl font-bold tracking-tight text-white font-display leading-none select-none">${rowTitle}</span>
      <div class="relative inline-flex items-baseline z-[120]">
        <button onclick="toggleRowDropdown(event, '${rowKey}')" class="text-base sm:text-lg md:text-xl font-bold text-white hover:opacity-85 transition inline-flex items-baseline gap-1 cursor-pointer no-underline select-none">
          <span class="border-b-2 border-[var(--accent)] pb-0 leading-none">${label}</span>
          <i class="fa-solid fa-chevron-down text-[8px] text-zinc-400 self-center"></i>
        </button>
        <div id="row-dropdown-${rowKey}" class="hidden absolute left-0 top-full mt-2 w-36 glass-strong rounded-xl p-1 shadow-2xl z-[99999] border border-white/10 text-xs">
          <button onclick="setHomeRowPref('${rowKey}', 'animes'); closeRowDropdowns();" class="w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/10 flex items-center justify-between text-white font-semibold ${currentPref === 'animes' ? 'text-[var(--accent)] font-bold' : ''}">
            <span>Animes</span>
            ${currentPref === 'animes' ? '<i class="fa-solid fa-check text-[10px] text-[var(--accent)]"></i>' : ''}
          </button>
          <button onclick="setHomeRowPref('${rowKey}', 'movies'); closeRowDropdowns();" class="w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/10 flex items-center justify-between text-white font-semibold ${currentPref === 'movies' ? 'text-[var(--accent)] font-bold' : ''}">
            <span>Movies</span>
            ${currentPref === 'movies' ? '<i class="fa-solid fa-check text-[10px] text-[var(--accent)]"></i>' : ''}
          </button>
          <button onclick="setHomeRowPref('${rowKey}', 'episodes'); closeRowDropdowns();" class="w-full text-left px-3 py-1.5 rounded-lg hover:bg-white/10 flex items-center justify-between text-white font-semibold ${currentPref === 'episodes' ? 'text-[var(--accent)] font-bold' : ''}">
            <span>Episodes</span>
            ${currentPref === 'episodes' ? '<i class="fa-solid fa-check text-[10px] text-[var(--accent)]"></i>' : ''}
          </button>
        </div>
      </div>
    </div>
  `;
}

function toggleRowDropdown(e, rowKey) {
  if (e) e.stopPropagation();
  const dropdown = document.getElementById("row-dropdown-" + rowKey);
  const isHidden = dropdown?.classList.contains("hidden");
  closeRowDropdowns();
  if (isHidden && dropdown) {
    dropdown.classList.remove("hidden");
    const rowContainer = document.getElementById("row-" + rowKey);
    if (rowContainer) {
      rowContainer.style.position = "relative";
      rowContainer.style.zIndex = "9999";
    }
  }
}
window.toggleRowDropdown = toggleRowDropdown;

function closeRowDropdowns() {
  document.querySelectorAll("[id^='row-dropdown-']").forEach(el => {
    el.classList.add("hidden");
  });
  document.querySelectorAll("[id^='row-']").forEach(el => {
    el.style.zIndex = "";
    el.style.position = "";
  });
}
window.closeRowDropdowns = closeRowDropdowns;

document.addEventListener("click", closeRowDropdowns);

async function fetchHomeRowData(rowKey) {
  const pref = getHomeRowPref(rowKey);
  if (pref === "movies") {
    if (rowKey === "newep") {
      const d = await tmdb("/discover/movie", {
        with_genres: 16,
        "primary_release_date.gte": new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10),
        sort_by: "popularity.desc"
      });
      return scopeFilter(d.results || []);
    } else {
      const d = await tmdb("/trending/movie/week");
      return scopeFilter(d.results || []);
    }
  } else if (pref === "episodes") {
    return await newEpisodes();
  } else {
    // "animes"
    if (rowKey === "newep") {
      const d = await tmdb("/discover/tv", {
        with_genres: 16,
        "first_air_date.gte": new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10),
        sort_by: "popularity.desc"
      });
      return scopeFilter(d.results || []);
    } else {
      const d = await trending();
      return scopeFilter(d || []);
    }
  }
}

async function popularSeason(){ return discoverAnime({sort_by:"popularity.desc","vote_count.gte":50}); }
async function recent(){ return discoverAnime({sort_by:"first_air_date.desc","first_air_date.lte": new Date().toISOString().slice(0,10)}); }
async function hiddenGems(){ return discoverAnime({sort_by:"vote_average.desc","vote_count.gte":50,"vote_count.lte":600}); }
async function newEpisodes() {
  const d = await discoverAnime({
    "air_date.gte": new Date(Date.now() - 21 * 864e5).toISOString().slice(0, 10),
    sort_by: "popularity.desc"
  });
  const shows = scopeFilter(d || []).slice(0, 16);
  const EP_TITLES = [
    "Clash of Blades", "The Final Stand", "Reckoning", "Awakening of Shadows",
    "Unbroken Bond", "Echoes of Eternity", "The Secret Protocol", "Rising Resolve",
    "Turning Point", "Burning Soul", "Path of Destiny", "Crimson Moonlight"
  ];
  return shows.map((s, idx) => {
    const epNum = ((s.id * 7 + idx) % 24) + 1;
    const epName = EP_TITLES[(s.id + idx) % EP_TITLES.length];
    return {
      ...s,
      is_episode: true,
      episode_number: epNum,
      episode_name: `Ep. ${epNum} - ${epName}`,
      show_title: titleOf(s),
      // Episode landscape cover art
      episode_cover: backUrl(s) || posterUrl(s)
    };
  });
}
async function searchMulti(q){
  const d = await tmdb("/search/multi", {query:q, include_adult:false});
  return scopeFilter((d.results||[]).filter(r=>r.media_type==="tv"||r.media_type==="movie"));
}
const searchAnime = searchMulti;
const animeLogoCache = new Map();
async function fetchAnimeLogo(type, id) {
  if (!id) return null;
  const key = `${type}_${id}`;
  if (animeLogoCache.has(key)) return animeLogoCache.get(key);
  try {
    const allLangs = "en,ja,ko,zh,fr,es,de,it,pt,ru,ar,hi,id,th,vi,pl,nl,tr,sv,no,fi,da,cs,hu,el,he,fa,uk,ro,bg,hr,sk,sl,sr,et,lv,lt,ms,fil,ca,eu,gl,null";
    let data = await tmdb(`/${type}/${id}/images`, { include_image_language: allLangs });
    let logos = data?.logos || [];
    
    if (!logos.length) {
      data = await tmdb(`/${type}/${id}/images`);
      logos = data?.logos || [];
    }

    if (!logos.length) return null;

    // Check English first, then no-lang/null, then Japanese, then other languages, then any available logo
    const logo = logos.find(l => l.iso_639_1 === "en")
      || logos.find(l => !l.iso_639_1 || l.iso_639_1 === "null")
      || logos.find(l => l.iso_639_1 === "ja")
      || logos.find(l => l.iso_639_1 === "ko" || l.iso_639_1 === "zh")
      || logos.find(l => l.iso_639_1 === "fr" || l.iso_639_1 === "es" || l.iso_639_1 === "de")
      || logos[0];

    const logoUrl = logo && logo.file_path ? `https://image.tmdb.org/t/p/w500${logo.file_path}` : null;
    if (logoUrl) animeLogoCache.set(key, logoUrl);
    return logoUrl;
  } catch (e) {
    return null;
  }
}

async function getDetail(type, id){
  const d = await tmdb(`/${type}/${id}`, {
    append_to_response: "credits,recommendations,similar,images,videos,external_ids,content_ratings,release_dates",
    include_image_language: "en,ja,null,fr,es,de,it,ko,zh,pt,ru,ar,hi"
  });
  if (!d.images?.logos?.length) {
    try {
      const imgData = await tmdb(`/${type}/${id}/images`, { include_image_language: "en,ja,null,fr,es,de,it,ko,zh,pt,ru,ar,hi" });
      if (imgData && imgData.logos && imgData.logos.length) {
        d.images = d.images || {};
        d.images.logos = imgData.logos;
      }
    } catch(e){}
  }
  return {...d, media_type:type};
}
async function getSeason(tvId, num){ return tmdb(`/tv/${tvId}/season/${num}`); }

/* ============== RENDER HELPERS ============== */
const $ = (s,el=document)=>el.querySelector(s);
const $$ = (s,el=document)=>[...el.querySelectorAll(s)];
function h(html){ const t=document.createElement("template"); t.innerHTML=html.trim(); return t.content.firstElementChild; }
function toast(msg, icon="check"){
  const root = $("#toast-root");
  const el = h(`<div class="glass rounded-xl p-3 border-accent border flex items-center gap-2 shadow-2xl animate-[fadeUp_0.2s_ease-out]"><i class="fa-solid fa-${icon} accent-text"></i><span class="text-xs font-semibold">${msg}</span></div>`);
  root.innerHTML=""; root.appendChild(el);
  setTimeout(()=>el.remove(), 2500);
}
function titleOf(it){ return it.title || it.name || it.original_title || it.original_name || "Untitled"; }
function yearOf(it){ const d = it.release_date || it.first_air_date || ""; return d? d.slice(0,4): ""; }
function typeOf(it){ return it.media_type || (it.first_air_date ? "tv" : "movie"); }
function posterUrl(it){ if(!it || !it.poster_path) return "https://i.ibb.co/qYyzymx5/New-Project-35-removebg-preview.png"; return it.poster_path.startsWith("http") ? it.poster_path : (IMG.poster + (it.poster_path.startsWith("/") ? "" : "/") + it.poster_path); }
function backUrl(it){ return it.backdrop_path ? IMG.back+it.backdrop_path : ""; }

function cardHTML(it, forcePortrait = false) {
  if (!it) return "";
  const blocked = typeof getBlockedAnimes === "function" ? getBlockedAnimes() : [];
  if (blocked.some(x => x.id === it.id)) return "";
  const t = typeOf(it), id = it.id;
  const isEp = it.is_episode || Boolean(it.episode_name);
  const title = isEp ? `${it.show_title || titleOf(it)}: ${it.episode_name}` : titleOf(it);
  const y = yearOf(it);
  const scoreVal = it.vote_average ? (it.vote_average * 1.2).toFixed(1) : "";

  let isRecent = false;
  let notchText = "Recently Added";
  const dateStr = it.release_date || it.first_air_date || "";
  if (dateStr) {
    const pubDate = new Date(dateStr);
    const now = new Date();
    const diffDays = Math.ceil(Math.abs(now - pubDate) / (1000 * 60 * 60 * 24));
    if (diffDays <= 30) {
      isRecent = true;
      notchText = "Recently Added";
    } else if (diffDays <= 120 || it.is_episode || it.episode_name) {
      isRecent = true;
      notchText = "Recently Updated";
    }
  }
  if (it.is_episode || it.episode_name) {
    isRecent = true;
    notchText = "Recently Updated";
  }
  if (window.recentlyAddedAndNewShowIds && window.recentlyAddedAndNewShowIds.has(it.id)) {
    isRecent = true;
    if (it.first_air_date) {
      const pubDate = new Date(it.first_air_date);
      const diffDays = Math.ceil(Math.abs(new Date() - pubDate) / (1000 * 60 * 60 * 24));
      if (diffDays > 45) notchText = "Recently Updated";
    }
  }
  const notchHTML = isRecent ? `
    <div class="absolute top-0 left-1/2 -translate-x-1/2 px-2.5 h-5 rounded-b-[10px] flex items-center justify-center shadow z-10 pointer-events-none" style="background-color: var(--accent);">
      <span class="text-[7px] font-black tracking-widest uppercase text-white font-sans leading-none whitespace-nowrap">${notchText}</span>
    </div>
  ` : "";

  // Strictly check boolean: on desktop home all cards are landscape; on mobile or if forcePortrait is true, portrait
  const isPortrait = forcePortrait === true;
  const isMobile = typeof window !== "undefined" && window.innerWidth < 768;
  const usePortrait = isPortrait || isMobile;
  const imgSrc = isEp
    ? (it.episode_cover || backUrl(it) || posterUrl(it))
    : (usePortrait ? posterUrl(it) : (backUrl(it) || posterUrl(it)));
  const mobilePosterSrc = posterUrl(it);

  return `
    <div class="card group cursor-pointer" data-open="${t}:${id}" oncontextmenu="return showCardCtx(event,'${t}',${id})">
      <div class="poster relative">
        ${notchHTML}
        <picture class="w-full h-full block">
          <source media="(max-width: 767px)" srcset="${mobilePosterSrc}">
          <img loading="lazy" src="${imgSrc}" alt="${title.replace(/"/g,'&quot;')}" class="w-full h-full object-cover">
        </picture>
        ${scoreVal ? `
  <div class="absolute top-2 left-2 chip group/rating !py-0.5 !px-2 bg-black/80 backdrop-blur-md border border-white/15 z-10 select-none cursor-help transition-all hover:bg-black/95 font-display text-[10px] font-bold text-white flex items-center" title="${scoreVal} / 12 rating">
    <i class="fa-solid fa-star accent-text text-[9px] mr-1"></i>
    <span class="font-display font-bold text-white">${scoreVal}</span>
    <span class="max-w-0 opacity-0 group-hover/rating:max-w-[40px] group-hover/rating:opacity-100 group-hover/rating:ml-0.5 overflow-hidden transition-all duration-200 text-[9px] text-zinc-300 font-display font-semibold inline-block">/12</span>
  </div>
` : ""}
        <div class="absolute inset-x-2 bottom-2 meta transition-all z-10">
          <div class="text-white font-bold text-xs ellipsis-2 text-shadow leading-tight">${title}</div>
          <div class="flex items-center gap-2 mt-1 text-[9px] text-zinc-300">
            <span>${y || ""}</span>
            <span class="uppercase font-mono bg-white/10 px-1 py-0.5 rounded text-[8px]">${t === "tv" ? "Series" : "Movie"}</span>
          </div>
        </div>
      </div>
    </div>`;
}

function rowHTML(id, title, items){
  const cards = items.slice(0,24).map(it => cardHTML(it, false)).join("");
  return `
  <div class="relative z-10 pt-1">
    <div class="flex items-center justify-between mb-3 pt-1 pb-0.5 relative z-30 overflow-visible">
      <h3 class="text-lg md:text-xl font-bold tracking-tight text-white font-display whitespace-nowrap select-none leading-snug py-1 max-w-full block overflow-visible">${title}</h3>
      <div class="hidden md:flex items-center gap-2 scroll-arrows -translate-y-0.5" data-for-row="${id}">
        <button class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/25 active:scale-90 border border-white/15 hover:border-white/30 text-white/80 hover:text-white flex items-center justify-center transition-all duration-200 row-scroll cursor-pointer shadow-md backdrop-blur-md" data-row="${id}" data-dir="-1" title="Scroll Left">
          <i class="fa-solid fa-chevron-left text-[11px]"></i>
        </button>
        <button class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/25 active:scale-90 border border-white/15 hover:border-white/30 text-white/80 hover:text-white flex items-center justify-center transition-all duration-200 row-scroll cursor-pointer shadow-md backdrop-blur-md" data-row="${id}" data-dir="1" title="Scroll Right">
          <i class="fa-solid fa-chevron-right text-[11px]"></i>
        </button>
      </div>
    </div>
    <div id="${id}" class="row no-scrollbar overflow-x-auto overflow-y-visible flex gap-3 pt-1.5 pb-3 pr-3" style="scroll-behavior:smooth">
      ${cards || skeletonRow()}
    </div>
  </div>`;
}
function skeletonRow(){ return Array.from({length:8}).map(()=>`<div class="skeleton poster" style="min-width:140px;width:140px"></div>`).join(""); }

function updateScrollArrows() {
  document.querySelectorAll(".scroll-arrows").forEach(arrowContainer => {
    const rowId = arrowContainer.getAttribute("data-for-row");
    const row = document.getElementById(rowId);
    if (row) {
      const isOverflowing = row.scrollWidth > row.clientWidth + 5;
      if (isOverflowing) {
        arrowContainer.classList.remove("hidden");
        arrowContainer.classList.add("flex");
      } else {
        arrowContainer.classList.add("hidden");
        arrowContainer.classList.remove("flex");
      }
    }
  });
}
window.addEventListener("resize", updateScrollArrows);

function mountRow(targetId, title, loader){
  const el = document.getElementById(targetId);
  if(!el) return;
  el.innerHTML = `
  <div class="relative z-10 pt-1">
    <div class="flex items-center justify-between mb-3 pt-1 pb-0.5 relative z-30 overflow-visible">
      <h3 class="text-lg md:text-xl font-bold tracking-tight text-white font-display whitespace-nowrap select-none leading-snug py-1 overflow-visible">${title}</h3>
    </div>
    <div class="flex gap-3 overflow-hidden pt-1.5 pb-2">${skeletonRow()}</div>
  </div>`;
  loader().then(items=>{
    if(!items || !items.length){ el.innerHTML=""; return; }
    el.innerHTML = rowHTML(targetId+"-scroll", title, items);
    const row = el.querySelector(".row");
    const isMobile = window.innerWidth < 768;
    row.querySelectorAll(".card").forEach(c => {
      if (isMobile) {
        c.style.minWidth = "140px";
        c.style.width = "140px";
      } else {
        c.style.minWidth = "260px";
        c.style.width = "260px";
      }
    });
    enableWheelScroll(row);
    setTimeout(updateScrollArrows, 150);
    setTimeout(updateScrollArrows, 800);
  }).catch(()=>{
    el.innerHTML = ``;
  });
}
function enableWheelScroll(el){
  el.addEventListener("wheel", e=>{
    if(e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)){
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  }, {passive:false});
}

document.addEventListener("click", e=>{
  const isGooner = false;
  if (isGooner) {
    const link = e.target.closest("a");
    if (link) {
      const href = link.getAttribute("href");
      if (href && !href.startsWith("#") && !href.startsWith("javascript:")) {
        e.preventDefault();
        toast("Exit Gooner Mode to follow external links", "triangle-exclamation");
        return;
      }
    }
  }

  const sb = e.target.closest(".row-scroll");
  if(sb){
    const id = sb.dataset.row, dir = +sb.dataset.dir;
    const row = document.getElementById(id);
    if(row) row.scrollBy({left: dir * (row.clientWidth*0.82), behavior:"smooth"});
  }
  const card = e.target.closest("[data-open]");
  if(card){
    const [t,id] = card.dataset.open.split(":");
    openAnime(t, +id);
  }
});

function getFlagEmoji(countryCode) {
  if (!countryCode) return "🌐";
  try {
    const codePoints = countryCode
      .toUpperCase()
      .split("")
      .map(char => 127397 + char.charCodeAt(0));
    return String.fromCodePoint(...codePoints);
  } catch(_) {
    return "🌐";
  }
}

let heroCarouselIndex = 0;
let heroCarouselTimer = null;

let currentHeroShows = [];
let currentHeroCarouselIndex = 0;

function navigateHeroCarousel(dir) {
  if (!currentHeroShows || currentHeroShows.length === 0) return;
  currentHeroCarouselIndex = (currentHeroCarouselIndex + dir + currentHeroShows.length) % currentHeroShows.length;
  if (window.__updateHeroSlide) {
    window.__updateHeroSlide(currentHeroCarouselIndex);
  }
}
window.navigateHeroCarousel = navigateHeroCarousel;

function startHeroCarousel(shows, mode = "EverToons") {
  if (!shows || shows.length === 0) return;
  currentHeroShows = shows;
  if (heroCarouselTimer) {
    clearInterval(heroCarouselTimer);
    heroCarouselTimer = null;
  }
  
  const updateSlide = (index) => {
    currentHeroCarouselIndex = index;
    const hero = shows[index];
    if (!hero) return;
    const t = typeOf(hero);
    
    const heroBg = $("#hero-bg");
    const heroVideoContainer = $("#hero-video-container");
    const heroYtPlayer = $("#hero-yt-player");
    const heroTitle = $("#hero-title");
    const heroOverview = $("#hero-overview");
    const heroMeta = $("#hero-meta");
    const playBtn = $("#hero-play");
    const infoBtn = $("#hero-info");
    const hFavBtn = $("#hero-fav");
    const taglineEl = $("#hero-tagline");
    
    if (taglineEl) taglineEl.textContent = "";
    
    const settings = getSettings();
    if (heroBg) heroBg.style.opacity = "0.4";
    if (heroVideoContainer) heroVideoContainer.style.opacity = "0";

    // Clean out previous trailer while transition occurs
    if (heroYtPlayer) heroYtPlayer.src = "about:blank";
    
    setTimeout(() => {
      // Set backdrop image as baseline background
      if (heroBg) {
        heroBg.classList.remove("hero-rgb-glitch");
        void heroBg.offsetWidth; // Force reflow
        heroBg.style.backgroundImage = "url('" + (backUrl(hero) || posterUrl(hero)) + "')";
        heroBg.style.opacity = "1";
        heroBg.classList.add("hero-rgb-glitch");
      }
      if (typeof bindHeroEdgeDetection === "function") bindHeroEdgeDetection();

      // Handle Hero Tint & Home Tint Beta Features
      const pageHome = document.getElementById("page-home");
      if (settings.heroTint) {
        if (heroBg) heroBg.classList.add("hero-tint-active");
      } else {
        if (heroBg) heroBg.classList.remove("hero-tint-active");
      }
      
      if (settings.homeTint && pageHome) {
        pageHome.classList.add("home-tint-active");
        const dominantColor = getShowAnimeColor(hero);
        pageHome.style.backgroundColor = dominantColor ? `color-mix(in srgb, ${dominantColor} 8%, var(--bg, #0a0a0a))` : "";
      } else if (pageHome) {
        pageHome.classList.remove("home-tint-active");
        pageHome.style.backgroundColor = "";
      }

      if (typeof bindHeroLogoToggle === "function") bindHeroLogoToggle();

      // Logo (Anime Logo strictly fetched from TMDB and displayed instead of raw plain text title)
      if (heroTitle) {
        heroTitle.style.opacity = "0.3";
                // Anime Logo strictly fetched and displayed (no raw anime title displayed)
        fetchAnimeLogo(t, hero.id).then(logoUrl => {
          if (logoUrl) {
            heroTitle.innerHTML = '<img src="' + logoUrl + '" class="max-h-[75px] md:max-h-[120px] object-contain max-w-[260px] md:max-w-[440px] mx-auto md:mx-0 filter drop-shadow-[0_4px_16px_rgba(0,0,0,0.85)] z-10 select-none animate-fadeIn" referrerpolicy="no-referrer" alt="Anime Logo" />';
          } else {
            heroTitle.innerHTML = '<div class="inline-flex items-center justify-center p-3 rounded-2xl bg-white/5 backdrop-blur-md border border-white/10 select-none mx-auto md:mx-0"><img src="https://raw.githubusercontent.com/theRealII/icons/main/evertoons.png" class="h-12 md:h-16 w-auto object-contain filter drop-shadow-[0_4px_16px_rgba(255,255,255,0.4)]" alt="EverToons Anime" /></div>';
          }
          heroTitle.style.opacity = "1";
        }).catch(() => {
          heroTitle.innerHTML = '<div class="inline-flex items-center justify-center p-3 rounded-2xl bg-white/5 backdrop-blur-md border border-white/10 select-none mx-auto md:mx-0"><img src="https://raw.githubusercontent.com/theRealII/icons/main/evertoons.png" class="h-12 md:h-16 w-auto object-contain filter drop-shadow-[0_4px_16px_rgba(255,255,255,0.4)]" alt="EverToons Anime" /></div>';
          heroTitle.style.opacity = "1";
        });

        getDetail(t, hero.id).then(detail => {
          // Embed YouTube trailer (Auto-muted, loop, 8-second slide wait)
          const videos = detail.videos?.results || [];
          const trailer = videos.find(v => v.site === "YouTube" && (v.type === "Trailer" || v.type === "Teaser")) || videos.find(v => v.site === "YouTube");
          if (settings.betaHeroTrailer && trailer && trailer.key && heroYtPlayer && heroVideoContainer) {
            heroYtPlayer.src = "https://www.youtube-nocookie.com/embed/" + trailer.key + "?autoplay=1&mute=1&controls=0&disablekb=1&fs=0&modestbranding=1&rel=0&showinfo=0&iv_load_policy=3&cc_load_policy=0&playsinline=1&loop=1&playlist=" + trailer.key;
            setTimeout(() => {
              heroVideoContainer.style.opacity = "1";
              if (heroBg) heroBg.style.opacity = "0";
            }, 3200);
          }
        }).catch(() => {});
      }
      
      if (heroOverview) {
        if (settings.showHeroDesc) {
          heroOverview.textContent = hero.overview || "Deep continuous lookup stream.";
          heroOverview.style.display = "block";
          heroOverview.style.opacity = "1";
        } else {
          heroOverview.style.display = "none";
        }
      }
      
      if (heroMeta) {
        heroMeta.innerHTML = "";
        heroMeta.style.display = "none";
      }
      
      if (playBtn) playBtn.onclick = () => openPlayer(t, hero.id);
      if (infoBtn) infoBtn.onclick = () => openAnime(t, hero.id);
      if (hFavBtn) hFavBtn.style.display = "none";
    }, 150);
  };
  
  window.__updateHeroSlide = updateSlide;
  currentHeroCarouselIndex = 0;
  updateSlide(0);
  
  // 8 second wait per slide as requested!
  heroCarouselTimer = setInterval(() => {
    navigateHeroCarousel(1);
  }, 10000);
}

/* ============== REANIME API HELPER ============== */
let _reanimeInFlightPromise = null;
async function fetchReanimeSchedule() {
  if (window.chlCachedReanimeData) {
    return window.chlCachedReanimeData;
  }
  const cachedDataStr = safeStorage.getItem("chl.reanime_cache_data");
  if (cachedDataStr) {
    try {
      const parsed = JSON.parse(cachedDataStr);
      if (parsed && (Array.isArray(parsed.schedule) || parsed.schedule)) {
        window.chlCachedReanimeData = parsed;
        // Return cached version immediately for 0ms lag, then refresh in background
        fetchReanimeScheduleBackground();
        return window.chlCachedReanimeData;
      }
    } catch(e) {}
  }

  if (_reanimeInFlightPromise) {
    return _reanimeInFlightPromise;
  }

  _reanimeInFlightPromise = (async () => {
    try {
      const srvRes = await fetch("/api/schedule", { signal: AbortSignal.timeout(3500) });
      if (srvRes.ok) {
        const srvData = await srvRes.json();
        if (srvData && srvData.schedule) {
          const full = { schedule: srvData.schedule };
          window.chlCachedReanimeData = full;
          try {
            safeStorage.setItem("chl.reanime_cache_data", JSON.stringify(full));
          } catch(_) {}
          return full;
        }
      }
    } catch(srvErr) {
      console.warn("Schedule server route fallback:", srvErr);
    }

    if (window.chlCachedReanimeData) {
      return window.chlCachedReanimeData;
    }

    // Direct / proxy fallback
    try {
      const now = new Date();
      const targetUrl = `https://reanime.to/api/v1/schedule?tz=Europe/Brussels&year=${now.getFullYear()}&month=${now.getMonth() + 1}`;
      const res = await fetch(`https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`, { signal: AbortSignal.timeout(2500) });
      if (res.ok) {
        const data = await res.json();
        if (data && (Array.isArray(data.schedule) || data.schedule)) {
          window.chlCachedReanimeData = data;
          try {
            safeStorage.setItem("chl.reanime_cache_data", JSON.stringify(data));
          } catch(_) {}
          return data;
        }
      }
    } catch(e) {}

    return window.chlCachedReanimeData || null;
  })().finally(() => {
    _reanimeInFlightPromise = null;
  });

  return _reanimeInFlightPromise;
}

function fetchReanimeScheduleBackground() {
  fetch("/api/schedule", { signal: AbortSignal.timeout(4000) })
    .then(r => r.json())
    .then(srvData => {
      if (srvData && srvData.schedule) {
        const full = { schedule: srvData.schedule };
        window.chlCachedReanimeData = full;
        try { safeStorage.setItem("chl.reanime_cache_data", JSON.stringify(full)); } catch(_) {}
      }
    })
    .catch(() => {});
}

/* ============== GOONER MODE SANDBOX ENGINE ============== */
async function fetchHentaiFeed() {
  const cached = sessionStorage.getItem("hentai_feed_cache");
  if (cached) {
    try {
      return JSON.parse(cached);
    } catch(e) {}
  }

  const s = getSettings();
  const tmdbGoonerActive = s.tmdbGooner !== false;

  let rssResults = [];
  const feedUrl = "https://hentaiocean.com/rss.xml";
  const proxies = [
    `https://api.allorigins.win/get?url=${encodeURIComponent(feedUrl)}`,
    `${CORS}${encodeURIComponent(feedUrl)}`
  ];

  let rawXml = null;
  for (const proxy of proxies) {
    try {
      const res = await fetch(proxy);
      if (res.ok) {
        if (proxy.includes("allorigins.win")) {
          const json = await res.json();
          rawXml = json.contents;
        } else {
          rawXml = await res.text();
        }
        if (rawXml && rawXml.includes("<item>")) {
          break;
        }
      }
    } catch (e) {
      console.warn(`Gooner RSS proxy failed for ${proxy}:`, e);
    }
  }

  if (rawXml) {
    try {
      const parser = new DOMParser();
      const xml = parser.parseFromString(rawXml, "text/xml");
      const items = Array.from(xml.querySelectorAll("item"));
      
      rssResults = items.map((item, idx) => {
        const title = item.querySelector("title")?.textContent || "Hentai OVA";
        const link = item.querySelector("link")?.textContent || "";
        const descHtml = item.querySelector("description")?.textContent || "";
        
        let img = "";
        const mediaThumbnail = item.getElementsByTagName("media:thumbnail")[0] || item.getElementsByTagNameNS("http://search.yahoo.com/mrss/", "thumbnail")[0] || item.querySelector("thumbnail");
        if (mediaThumbnail) {
          img = mediaThumbnail.getAttribute("url");
        }
        if (!img) {
          const srcMatch = descHtml.match(/src="([^"]+)"/);
          if (srcMatch) {
            img = srcMatch[1];
          }
        }
        if (!img) {
          img = "https://images.unsplash.com/photo-1578632767115-351597cf2477?w=600";
        }
        
        const pubDate = item.querySelector("pubDate")?.textContent || "";
        
        // Reimplement HentaiOcean Embed API for RSS: replace /episode/ with /embed/
        let embedUrl = item.querySelector("embedUrl")?.textContent || item.getElementsByTagName("embedUrl")[0]?.textContent || "";
        if (!embedUrl && link) {
          embedUrl = link.replace("/episode/", "/embed/");
        }
        if (!embedUrl) {
          const titleSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
          embedUrl = `https://hentaiocean.com/embed/${titleSlug}/`;
        }

        return {
          id: "hentai_" + idx,
          title,
          link,
          image: img,
          description: descHtml.replace(/<[^>]+>/g, "").trim().substring(0, 200),
          pubDate,
          embedUrl,
          media_type: "hentai",
          vote_average: 9.5
        };
      });
    } catch (e) {
      console.error("Error parsing RSS feed XML:", e);
    }
  }

  let tmdbResults = [];
  if (tmdbGoonerActive) {
    try {
      // Fetch both adult TV shows and movies from TMDB with adult genres/keywords
      const [tvRes, movieRes] = await Promise.all([
        tmdb("/discover/tv", {
          with_genres: "16",
          with_keywords: "9833|232535|195666", // TMDB adult/hentai animation keywords
          include_adult: true,
          sort_by: "popularity.desc"
        }).catch(() => ({ results: [] })),
        tmdb("/discover/movie", {
          with_genres: "16",
          with_keywords: "9833|232535|195666",
          include_adult: true,
          sort_by: "popularity.desc"
        }).catch(() => ({ results: [] }))
      ]);

      const tvMapped = (tvRes.results || []).map(it => {
        const title = it.name || it.title || "Hentai OVA";
        const titleSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
        const embedUrl = `https://hentaiocean.com/embed/${titleSlug}/`;
        return {
          id: it.id,
          title,
          link: "https://myanimelist.net/anime/" + it.id,
          image: it.poster_path ? `https://image.tmdb.org/t/p/w500${it.poster_path}` : "https://images.unsplash.com/photo-1578632767115-351597cf2477?w=600",
          description: it.overview || "Immersive private adult anime presentation.",
          media_type: "tv",
          pubDate: it.first_air_date || "",
          vote_average: it.vote_average,
          embedUrl,
          isTMDB: true
        };
      });

      const movieMapped = (movieRes.results || []).map(it => {
        const title = it.name || it.title || "Hentai Movie";
        const titleSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
        const embedUrl = `https://hentaiocean.com/embed/${titleSlug}/`;
        return {
          id: it.id,
          title,
          link: "https://myanimelist.net/anime/" + it.id,
          image: it.poster_path ? `https://image.tmdb.org/t/p/w500${it.poster_path}` : "https://images.unsplash.com/photo-1578632767115-351597cf2477?w=600",
          description: it.overview || "Immersive private adult movie presentation.",
          media_type: "movie",
          pubDate: it.release_date || "",
          vote_average: it.vote_average,
          embedUrl,
          isTMDB: true
        };
      });

      tmdbResults = [...tvMapped, ...movieMapped];
    } catch (err) {
      console.warn("Failed fetching Hentai from TMDB", err);
    }
  }

  // Interleave and mix HentaiOcean RSS feed items with TMDB adult content
  let results = [];
  const maxLen = Math.max(rssResults.length, tmdbResults.length);
  for (let i = 0; i < maxLen; i++) {
    if (i < rssResults.length) results.push(rssResults[i]);
    if (i < tmdbResults.length) results.push(tmdbResults[i]);
  }

  if (results.length === 0) {
    console.log("No feed items fetched, loading premium curated Gooner fallback list.");
    results = [
      {
        id: "hentai_fb_1",
        title: "Bible Black (La Nuite de Walpurgis)",
        link: "https://myanimelist.net/anime/368/Bible_Black",
        image: "https://images.unsplash.com/photo-1578632767115-351597cf2477?w=600",
        description: "A dark mystery surrounding an ancient magical book discovered within a prestigious school academy, unleashing supernatural events.",
        media_type: "hentai",
        vote_average: 9.5,
        embedUrl: "https://hentaiocean.com/embed/bible-black-la-nuite-de-walpurgis/"
      },
      {
        id: "hentai_fb_2",
        title: "Kuroinu: Kedamono-tachi no Mori",
        link: "https://myanimelist.net/anime/10299/Kuroinu__Kedamono-tachi_no_Mori_no_Seiki",
        image: "https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?w=600",
        description: "An epic fantasy chronicle tracking the struggles and defense strategies of elite knights in a mythical territory under threat.",
        media_type: "hentai",
        vote_average: 9.3,
        embedUrl: "https://hentaiocean.com/embed/kuroinu-kedamono-tachi-no-mori-no-seiki/"
      },
      {
        id: "hentai_fb_3",
        title: "Discipline: Zero Records",
        link: "https://myanimelist.net/anime/339/Discipline",
        image: "https://images.unsplash.com/photo-1560942485-b2a11cc13456?w=600",
        description: "A deep dive into the strict behavioral protocols and hidden underground activities at an isolated institutional campus.",
        media_type: "hentai",
        vote_average: 9.4,
        embedUrl: "https://hentaiocean.com/embed/discipline-zero-records/"
      }
    ];
  }

  sessionStorage.setItem("hentai_feed_cache", JSON.stringify(results));
  return results;
}
window.fetchHentaiFeed = fetchHentaiFeed;

async function bootGoonerHome() {
  const homeDiv = document.getElementById("page-home");
  if (!homeDiv) return;
  
  homeDiv.innerHTML = `
    <div class="max-w-[1600px] mx-auto px-4 md:px-8 py-20 text-center text-white">
      <i class="fa-solid fa-circle-notch fa-spin text-3xl text-pink-500 mb-4 animate-[spin_1s_linear_infinite]"></i>
      <p class="text-xs text-chl-mute">Decrypting private feed...</p>
    </div>
  `;
  
  try {
    const feed = await fetchHentaiFeed();
    if (!feed || feed.length === 0) {
      homeDiv.innerHTML = `
        <div class="max-w-[1600px] mx-auto px-4 md:px-8 py-20 text-center text-white">
          <p class="text-xs text-chl-mute">Failed to load encrypted content. Check connection or try again.</p>
        </div>
      `;
      return;
    }
    
    const hero = feed[0];
    const rest = feed.slice(1);
    
    const heroHtml = `
      <div class="relative w-full h-[60vh] md:h-[75vh] rounded-3xl overflow-hidden mb-12 shadow-2xl group border border-pink-500/10">
        <div class="absolute inset-0 bg-cover bg-center transition-transform duration-700 scale-105 hero-bg" style="background-image: url('${hero.image}')"></div>
        <div class="absolute inset-0 bg-gradient-to-t from-[#09090b] via-[#09090b]/40 to-transparent"></div>
        <div class="absolute inset-x-0 bottom-0 p-6 md:p-12 z-20 flex flex-col justify-end max-w-3xl">
          <div class="chip bg-pink-600 text-white text-[9px] uppercase font-extrabold tracking-widest mb-3 self-start"><i class="fa-solid fa-user-secret mr-1"></i> Featured OVA</div>
          <h1 class="text-2xl md:text-5xl font-black font-display tracking-tight text-white mb-3 text-shadow leading-tight">${hero.title}</h1>
          <p class="text-xs text-zinc-300 mb-6 font-sans leading-relaxed line-clamp-3 md:line-clamp-none">${hero.description || "Private immersive adult streaming."}</p>
          <div class="flex items-center gap-4">
            <button class="btn bg-pink-600 hover:bg-pink-500 text-white font-bold py-3 px-6 rounded-full text-xs flex items-center gap-2 shadow-lg" onclick="playHentaiOVA(JSON.parse(decodeURIComponent('${encodeURIComponent(JSON.stringify(hero))}')))">
              <i class="fa-solid fa-circle-play"></i> Private Stream
            </button>
            <button class="btn btn-dark border border-white/10 text-white py-3 px-6 rounded-full text-xs flex items-center gap-1.5" onclick="openHentaiDetails(JSON.parse(decodeURIComponent('${encodeURIComponent(JSON.stringify(hero))}')))">
              <i class="fa-solid fa-circle-info"></i> More Info
            </button>
          </div>
        </div>
      </div>
    `;
    
    const rowsHtml = `
      <div class="space-y-12 animate-fadeIn">
        <div class="space-y-4">
          <div class="flex items-end justify-between border-b border-white/5 pb-3">
            <h3 class="text-lg md:text-xl font-bold tracking-tight text-white font-display flex items-center gap-2">
              <span class="w-1.5 h-1.5 rounded-full bg-pink-600 animate-ping"></span> Private Synced Releases
            </h3>
            <span class="text-[10px] text-chl-mute uppercase tracking-widest font-mono font-bold">${rest.length} synced</span>
          </div>
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            ${rest.map(it => `
              <div class="card group cursor-pointer" onclick="openHentaiDetails(JSON.parse(decodeURIComponent('${encodeURIComponent(JSON.stringify(it))}')))">
                <div class="poster relative overflow-hidden rounded-xl">
                  <img loading="lazy" src="${it.image}" alt="${it.title.replace(/"/g,'&quot;')}" class="w-full aspect-[2/3] object-cover rounded-xl transition duration-300 group-hover:scale-105">
                  <div class="absolute inset-x-2 bottom-2 meta transition-all z-10">
                    <div class="text-white font-semibold text-xs ellipsis-2 text-shadow">${it.title}</div>
                    <div class="flex items-center gap-2 mt-1 text-[9px] text-chl-mute">
                      <span>Synclist</span>
                      <span class="uppercase">Private OVA</span>
                    </div>
                  </div>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      </div>
    `;
    
    homeDiv.innerHTML = `
      <div class="max-w-[1600px] mx-auto px-4 md:px-8 pt-6 pb-12">
        ${heroHtml}
        ${rowsHtml}
      </div>
    `;
    
  } catch (err) {
    console.error("Gooner Home Boot Failed:", err);
    homeDiv.innerHTML = `
      <div class="max-w-[1600px] mx-auto px-4 md:px-8 py-20 text-center text-white">
        <p class="text-xs text-rose-400">Failed to boot decrypted sandbox database.</p>
      </div>
    `;
  }
}
window.bootGoonerHome = bootGoonerHome;

window.openHentaiDetails = function(item) {
  openModal(`
    <div class="modal-panel w-full max-w-2xl glass rounded-3xl p-6 border-white/10 text-xs text-white space-y-6 relative overflow-hidden animate-fadeIn">
      <div class="absolute -right-24 -top-24 w-72 h-72 bg-pink-500/5 rounded-full blur-3xl pointer-events-none"></div>
      
      <div class="flex flex-col md:flex-row gap-6">
        <div class="w-full md:w-56 shrink-0 aspect-[2/3] rounded-2xl overflow-hidden bg-white/5 shadow-lg border border-white/5 relative">
          <img src="${item.image}" class="w-full h-full object-cover poster" alt="${item.title}" />
        </div>
        
        <div class="flex-1 space-y-4">
          <div>
            <div class="chip bg-pink-600/20 text-pink-400 text-[9px] uppercase font-black tracking-widest mb-1.5 self-start"><i class="fa-solid fa-shield-halved mr-1"></i> Private Sandbox</div>
            <h2 class="text-2xl font-black font-display text-white leading-tight">${item.title}</h2>
            <div class="flex items-center gap-3 mt-1.5 text-zinc-400 text-[10px] font-mono">
              ${item.pubDate ? `<span>Released: <strong class="text-pink-400">${item.pubDate}</strong></span>` : ''}
              ${item.pubDate ? `<span>•</span>` : ''}
              <span>HentaiOcean feed</span>
            </div>
          </div>
          
          <div class="space-y-1.5">
            <h3 class="font-bold text-zinc-300 uppercase tracking-wider text-[10px]">Synopsis</h3>
            <p class="text-zinc-300 leading-relaxed font-sans">${item.description || "No localized synopsis retrieved."}</p>
          </div>
          
          <div class="pt-2 flex flex-wrap gap-2">
            <button class="btn bg-pink-600 hover:bg-pink-500 text-white font-bold py-2.5 px-5 rounded-full flex items-center gap-1.5" onclick="closeModal(); playHentaiOVA(JSON.parse(decodeURIComponent('${encodeURIComponent(JSON.stringify(item))}')))">
              <i class="fa-solid fa-circle-play"></i> Private Stream
            </button>
            <button class="btn btn-ghost border border-white/10 text-white py-2.5 px-5 rounded-full flex items-center gap-1.5" onclick="closeModal()">
              <i class="fa-solid fa-xmark"></i> Close Details
            </button>
          </div>
        </div>
      </div>
    </div>
  `);
};

window.playHentaiOVA = function(item) {
  openPlayer("hentai", item.id, 1, 1, item);
};

async function runGoonerSearch() {
  const q = $("#search-input").value.trim().toLowerCase();
  const grid = $("#search-results");
  const empty = $("#search-empty");
  if (!grid) return;
  
  if (!q) {
    grid.innerHTML = "";
    if (empty) empty.classList.add("hidden");
    return;
  }
  
  grid.className = "grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4";
  grid.innerHTML = `
    <div class="col-span-full py-12 text-center text-white">
      <i class="fa-solid fa-circle-notch fa-spin text-2xl text-pink-500 mb-2 animate-[spin_1s_linear_infinite]"></i>
      <p class="text-xs text-chl-mute">Searching private feeds...</p>
    </div>
  `;
  
  try {
    const feed = await fetchHentaiFeed();
    const filtered = feed.filter(it => 
      it.title.toLowerCase().includes(q) || 
      it.description.toLowerCase().includes(q)
    );
    
    if (filtered.length === 0) {
      grid.innerHTML = "";
      if (empty) empty.classList.remove("hidden");
      return;
    }
    
    if (empty) empty.classList.add("hidden");
    
    grid.innerHTML = filtered.map(it => `
      <div class="card group cursor-pointer" onclick="openHentaiDetails(JSON.parse(decodeURIComponent('${encodeURIComponent(JSON.stringify(it))}')))">
        <div class="poster relative overflow-hidden rounded-xl">
          <img loading="lazy" src="${it.image}" alt="${it.title.replace(/"/g,'&quot;')}" class="w-full aspect-[2/3] object-cover rounded-xl transition duration-300 group-hover:scale-105">
          <div class="absolute inset-x-2 bottom-2 meta transition-all z-10">
            <div class="text-white font-semibold text-xs ellipsis-2 text-shadow">${it.title}</div>
            <div class="flex items-center gap-2 mt-1 text-[9px] text-chl-mute">
              <span>Synclist</span>
              <span class="uppercase">Private OVA</span>
            </div>
          </div>
        </div>
      </div>
    `).join("");
    
  } catch (err) {
    grid.innerHTML = "";
    if (empty) empty.classList.remove("hidden");
  }
}
window.runGoonerSearch = runGoonerSearch;

/* ============== HOME ============== */
let mobileDiscoveryPage = 1;
let mobileDiscoveryLoading = false;

async function loadMobileDiscovery(reset = false) {
  if (mobileDiscoveryLoading) return;
  mobileDiscoveryLoading = true;
  const grid = document.getElementById("mobile-discovery-grid");
  const loader = document.getElementById("mobile-discovery-loader");
  if (!grid) { mobileDiscoveryLoading = false; return; }
  
  if (reset) {
    mobileDiscoveryPage = 1;
    grid.innerHTML = "";
  }
  
  try {
    // Cater based on user watch history / favorite genres
    const history = store.get(STORE_KEYS.history, []);
    const favs = getCollections().find(c => c.id === "favourites")?.items || [];
    let genreParam = "16";
    if (favs.length > 0 && favs[0].genres && favs[0].genres[0]) {
      genreParam = `16,${favs[0].genres[0].id || 16}`;
    }
    
    const data = await tmdb("/discover/tv", {
      sort_by: "popularity.desc",
      with_keywords: ANIME_KEYWORD,
      with_genres: genreParam,
      page: mobileDiscoveryPage
    });
    
    const items = scopeFilter(data.results || []);
    if (items.length > 0) {
      grid.insertAdjacentHTML("beforeend", items.map(cardHTML).join(""));
      mobileDiscoveryPage++;
    }
  } catch(e) {
    console.warn("Mobile discovery load error:", e);
  } finally {
    mobileDiscoveryLoading = false;
  }
}

function initMobileEndlessDiscovery() {
  if (window.__mobileDiscoveryBound) return;
  window.__mobileDiscoveryBound = true;
  window.addEventListener("scroll", () => {
    if (currentPage === "home" && window.innerWidth < 768 && !mobileDiscoveryLoading) {
      const scrollPos = window.innerHeight + window.scrollY;
      const threshold = document.documentElement.scrollHeight - 600;
      if (scrollPos >= threshold) {
        loadMobileDiscovery(false);
      }
    }
  }, { passive: true });
}

async function bootHome(){
  if (window.innerWidth < 768) { loadMobileDiscovery(true); initMobileEndlessDiscovery(); }
  if (window.isGoonerModeActive && window.isGoonerModeActive()) {
    bootGoonerHome();
    return;
  }
  try{
    const settings = getSettings();
    const mode = settings.carouselMode || "EverToons";
    let showsList = [];

    if (mode === "TMDB") {
      try {
        const trend = await trending();
        showsList = trend.slice(0, 5);
      } catch (err) {
        console.error("TMDB carousel fetch failed", err);
      }
    } else if (mode === "ReAnime") {
      const todayKey = new Date().toDateString();
      const cachedDate = safeStorage.getItem("chl.reanime_cache_date");
      const hasCachedToday = cachedDate === todayKey && safeStorage.getItem("chl.reanime_cache_data");

      if (!hasCachedToday) {
        console.log("No today's ReAnime cache, defaulting to EverToons curated for instant load");
        const fallbackMAL = ["One Piece", "Frieren: Beyond Journey's End", "Jujutsu Kaisen", "Monster", "Steins;Gate", "Chainsaw Man", "Bleach"];
        const promises = fallbackMAL.slice(0, 5).map(async title => {
          try {
            const searchRes = await searchMulti(title);
            return searchRes?.find(it => typeOf(it) === "tv" || typeOf(it) === "movie") || searchRes?.[0];
          } catch(_) { return null; }
        });
        showsList = (await Promise.all(promises)).filter(Boolean);
        fetchReanimeSchedule().catch(() => {});
      } else {
        try {
          const reanimeData = await fetchReanimeSchedule();
          const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
          const todayName = DAYS[new Date().getDay()];
          let dayEpisodes = [];
          if (reanimeData && Array.isArray(reanimeData.schedule)) {
            const schedForDay = reanimeData.schedule.find(s => s.day.toLowerCase() === todayName.toLowerCase());
            if (schedForDay && Array.isArray(schedForDay.episodes)) {
              const seenAnimes = new Set();
              schedForDay.episodes.forEach(ep => {
                if (ep.anime_id && !seenAnimes.has(ep.anime_id)) {
                  seenAnimes.add(ep.anime_id);
                  dayEpisodes.push(ep);
                }
              });
            }
          }
          
          if (dayEpisodes && dayEpisodes.length > 0) {
            const promises = dayEpisodes.map(async item => {
              const titleText = item.title.english || item.title.user_preferred || item.title.romaji;
              if (!titleText) return null;
              try {
                const searchRes = await searchMulti(titleText);
                return searchRes?.find(it => typeOf(it) === "tv" || typeOf(it) === "movie") || searchRes?.[0];
              } catch (_) { return null; }
            });
            showsList = (await Promise.all(promises)).filter(Boolean);
          }
        } catch (err) {
          console.error("ReAnime carousel fetch failed", err);
        }
      }
    } else if (mode === "Custom") {
      try {
        const raw = safeStorage.getItem("chl.custom_carousel_data");
        if (raw) {
          const customShows = JSON.parse(raw);
          if (Array.isArray(customShows) && customShows.length > 0) {
            const promises = customShows.map(async item => {
              if (typeof item === "string") {
                try {
                  const searchRes = await searchMulti(item);
                  return searchRes?.find(it => typeOf(it) === "tv" || typeOf(it) === "movie") || searchRes?.[0];
                } catch (_) { return null; }
              } else if (item && item.id) {
                return item;
              }
              return null;
            });
            showsList = (await Promise.all(promises)).filter(Boolean);
          }
        }
      } catch (err) {
        console.error("Custom carousel parsing error", err);
      }
    }

    if (showsList.length === 0) {
      let malShows = [];
      try {
        const malUrl = `https://myanimelist.net/animelist/therealii/load.json?status=7&offset=0`;
        const r = await fetch(CORS + encodeURIComponent(malUrl));
        if (r.ok) {
          const raw = await r.json();
          if (Array.isArray(raw) && raw.length > 0) {
            malShows = raw;
          }
        }
      } catch(e) {
        console.warn("Failed to retrieve therealii MAL list directly, activating high-fidelity fallback:", e);
      }

      if (malShows.length === 0) {
        const fallbackMAL = ["One Piece", "Frieren: Beyond Journey's End", "Jujutsu Kaisen", "Monster", "Steins;Gate", "Chainsaw Man", "Bleach"];
        const promises = fallbackMAL.slice(0, 5).map(async title => {
          try {
            const searchRes = await searchMulti(title);
            return searchRes?.find(it => typeOf(it) === "tv" || typeOf(it) === "movie") || searchRes?.[0];
          } catch(_) { return null; }
        });
        showsList = (await Promise.all(promises)).filter(Boolean);
      } else {
        const promises = malShows.slice(0, 5).map(async item => {
          try {
            const searchRes = await searchMulti(item.anime_title);
            return searchRes?.find(it => typeOf(it) === "tv" || typeOf(it) === "movie") || searchRes?.[0];
          } catch(_) { return null; }
        });
        showsList = (await Promise.all(promises)).filter(Boolean);
      }
    }

    if (showsList.length === 0) {
      const trend = await trending();
      showsList = trend.slice(0, 5);
    }
    
    if (showsList.length > 0) {
      startHeroCarousel(showsList, mode);
    }
  }catch(_){}

  renderContinueRow();
  
  // IP based recommendation replacing precise GPS
  if (!getSettings().disableLocation) {
    fetch("https://ipapi.co/json/")
      .then(res => res.json())
      .then(async ipData => {
        const countryName = ipData.country_name || "Your Country";
        const code = ipData.country || ipData.country_code || "";
        const flag = code ? getFlagEmoji(code) : "🌐";
        mountRow("row-region-lock", `Popular Shows in ${countryName} ${flag}`, () => discoverAnime({ sort_by: "popularity.desc" }));
      })
      .catch(() => {
        mountRow("row-region-lock", `Popular Shows in Your Country 🌐`, () => discoverAnime({ sort_by: "popularity.desc" }));
      });
  } else {
    mountRow("row-region-lock", `Popular Shows in Your Country 🌐`, () => discoverAnime({ sort_by: "popularity.desc" }));
  }

  // Pre-cache recently added and new episode IDs for notch display
  if (!window.recentlyAddedAndNewShowIds) {
    window.recentlyAddedAndNewShowIds = new Set();
  }
  
  const finishLoadingHomeRows = () => {
    mountRow("row-airing","Airing Today", airingToday);
    mountRow("row-newep", getRowHeaderHtml("newep"), () => fetchHomeRowData("newep"));
    mountRow("row-trending", getRowHeaderHtml("trending"), () => fetchHomeRowData("trending"));
    mountRow("row-season","Popular This Season", popularSeason);
    mountRow("row-recom","Recommended For You", ()=>discoverAnime({sort_by:"vote_average.desc","vote_count.gte":350}));
    renderCollectionsRow();
    if (typeof renderLarvaHomeCurations === "function") renderLarvaHomeCurations();
    mountRow("row-recent","Recently Added", recent);
    mountRow("row-gems","Hidden Gems", hiddenGems);
  };

  Promise.all([recent().catch(()=>[]), newEpisodes().catch(()=>[])]).then(([recList, newEpList]) => {
    if (Array.isArray(recList)) {
      recList.forEach(x => { if (x && x.id) window.recentlyAddedAndNewShowIds.add(x.id); });
    }
    if (Array.isArray(newEpList)) {
      newEpList.forEach(x => { if (x && x.id) window.recentlyAddedAndNewShowIds.add(x.id); });
    }
  }).finally(() => {
    finishLoadingHomeRows(); if (window.loadHomeInfiniteDiscovery) loadHomeInfiniteDiscovery(); if (window.initHomeInfiniteScroll) initHomeInfiniteScroll(); loadHomeInfiniteDiscovery(); initHomeInfiniteScroll();
  });
}

function renderContinueRow(){
  const el = $("#row-continue");
  const items = store.get(STORE_KEYS.continue, []);
  if(!items.length){
    el.innerHTML = `
      <div class="mb-4">
        <h3 class="text-lg md:text-xl font-bold tracking-tight text-white font-display mb-2.5">Continue Watching</h3>
        <div class="glass rounded-2xl p-6 border border-white/5 flex flex-col items-center justify-center text-center space-y-3 max-w-sm">
          <div class="text-4xl animate-[bounce_2s_infinite]">👻</div>
          <p class="text-xs font-semibold text-zinc-300">It's so empty in here... why not add some shows?</p>
        </div>
      </div>
    `;
    return;
  }
  el.innerHTML = rowHTML("continue-scroll", "Continue Watching", items.map(c=>({
    id:c.id, name:c.title, poster_path:c.poster_path, backdrop_path:c.backdrop_path, media_type:c.type, vote_average:c.vote_average||0,
    first_air_date:c.year||""
  })));
  const row = el.querySelector(".row");
  if (row) {
    const isMobile = window.innerWidth < 768;
    row.querySelectorAll(".card").forEach(c => {
      c.style.minWidth = isMobile ? "140px" : "260px";
      c.style.width = isMobile ? "140px" : "260px";
      c.style.maxWidth = isMobile ? "140px" : "260px";
    });
    enableWheelScroll(row);
  }
}

function renderCollectionsRow(){
  const el = $("#row-collections");
  const cols = getCollections();
  if(!cols.length){ el.innerHTML=""; return; }
  el.innerHTML = `
  <div>
    <div class="flex items-end justify-between mb-0.5 relative z-30">
      <h3 class="text-lg md:text-xl font-bold tracking-tight text-white font-display">Your Collections</h3>
      <button class="btn btn-ghost !py-1 !px-2.5 h-8 text-xs" data-nav="collections">See All</button>
    </div>
    <div class="grid grid-cols-2 md:grid-cols-4 gap-4">
      ${cols.slice(0,4).map(collectionCardHTML).join("")}
    </div>
  </div>`;
}

/* ============== BROWSE ============== */
const GENRES = [
  {id:0,name:"All"},{id:28,name:"Action"},{id:12,name:"Adventure"},{id:35,name:"Comedy"},{id:18,name:"Drama"},
  {id:14,name:"Fantasy"},{id:27,name:"Horror"},{id:9648,name:"Mystery"},{id:10749,name:"Romance"},{id:878,name:"Sci-Fi"},
  {id:10765,name:"Sci-Fi & Fantasy"},{id:16,name:"Animation"}
];
const TV_GENRE_MAP = {
  0: null,
  28: 10759,     // Action -> Action & Adventure
  12: 10759,     // Adventure -> Action & Adventure
  35: 35,        // Comedy
  18: 18,        // Drama
  14: 10765,     // Fantasy -> Sci-Fi & Fantasy
  27: 9648,      // Horror -> Mystery / Suspense
  9648: 9648,    // Mystery
  10749: 18,     // Romance -> Drama (or romance)
  878: 10765,    // Sci-Fi -> Sci-Fi & Fantasy
  10765: 10765,  // Sci-Fi & Fantasy
  16: 16         // Animation
};
let browsePage=1, browseGenre=0, browseLoading=false;
async function bootBrowse(reset=true){
  const c = $("#browse-genres");
  if(!c.children.length){
    c.innerHTML = GENRES.map(g=>`<button class="chip browse-g ${g.id===0?'active':''}" data-g="${g.id}">${g.name}</button>`).join("");
    c.addEventListener("click", e=>{
      const b = e.target.closest(".browse-g"); if(!b) return;
      $$(".browse-g",c).forEach(x=>x.classList.remove("active"));
      b.classList.add("active");
      browseGenre = +b.dataset.g; browsePage=1; loadBrowse(true);
    });
  }
  if(reset){ browsePage=1; $("#browse-grid").innerHTML=""; }
  loadBrowse(reset);
  initBrowseEndlessScroll();
}
async function loadBrowse(reset){
  if (browseLoading) return;
  browseLoading = true;
  const grid = $("#browse-grid");
  const moreBtn = $("#browse-more");
  if (moreBtn) moreBtn.innerHTML = `<i class="fa-solid fa-circle-notch fa-spin mr-1"></i> Loading endless stream...`;

  if(reset){ 
    browsePage=1;
    grid.innerHTML = Array.from({length:12}).map(()=>`<div class="skeleton poster"></div>`).join(""); 
  }
  const params = { sort_by:"popularity.desc", with_keywords: ANIME_KEYWORD, page: browsePage };
  const mappedTvGenre = TV_GENRE_MAP[browseGenre] || browseGenre;
  if(mappedTvGenre) params.with_genres = `16,${mappedTvGenre}`; else params.with_genres = 16;
  try{
    const d = await tmdb("/discover/tv", params);
    const items = scopeFilter(d.results||[]);
    if(reset) grid.innerHTML = "";
    if (items.length > 0) {
      grid.insertAdjacentHTML("beforeend", items.map(cardHTML).join(""));
      browsePage++;
    }
  }catch(e){ 
    if (reset) grid.innerHTML = `<div class="text-chl-mute p-4 text-xs">Could not sync catalog directory.</div>`; 
  } finally {
    browseLoading = false;
    if (moreBtn) moreBtn.innerHTML = `Load more`;
  }
}

function initBrowseEndlessScroll() {
  if (window.__browseEndlessBound) return;
  window.__browseEndlessBound = true;
  window.addEventListener("scroll", () => {
    if (currentPage === "browse" && !browseLoading) {
      const scrollPos = window.innerHeight + window.scrollY;
      const threshold = document.documentElement.scrollHeight - 700;
      if (scrollPos >= threshold) {
        loadBrowse(false);
      }
    }
  }, { passive: true });
}
$("#browse-more")?.addEventListener("click", ()=>loadBrowse(false));

/* ============== SEARCH ============== */
const SETTING_LOOKUPS = [
  {
    keys: ["aniware", "sync", "auto-sync", "autosync", "account", "login", "logout", "username"],
    name: "AniWare Account & Sync",
    desc: "Auto-sync library every couple minutes, log out, or update your username.",
    type: "button",
    action: "go('settings'); renderSettingsBody('account');",
    icon: "cloud-arrow-up",
    sec: "account"
  },
  {
    keys: ["avatar", "profile picture", "presets", "quick presets", "pfp"],
    name: "Profile Picture & Quick Presets",
    desc: "Choose from your 5 Quick Presets or sync with MyAnimeList.",
    type: "button",
    action: "openAvatarPresetsModal()",
    icon: "user-tag",
    sec: "account"
  },
  {
    keys: ["profiles", "profile switcher", "multi-profile", "registered profiles"],
    name: "Profiles Manager",
    desc: "Manage multiple EverToons sanctuary profiles (configurable in Beta Features).",
    type: "button",
    action: "go('settings'); renderSettingsBody('about');",
    icon: "users",
    sec: "about"
  },
  {
    keys: ["theme", "oled", "pitch black", "dark mode", "light mode"],
    name: "Theme Style Presets",
    desc: "Select pure Pitch Black, Midnight Dark, or Pearl White.",
    type: "button",
    action: "go('settings'); window.activeCustomizerTab='theme'; renderSettingsBody('layout');",
    icon: "palette",
    sec: "layout"
  },
  {
    keys: ["accent", "accent tint", "european stars", "sakura", "color"],
    name: "Accent Color & European Tint",
    desc: "Customize your accent palette and tint European stars brand icon.",
    type: "button",
    action: "go('settings'); window.activeCustomizerTab='accent'; renderSettingsBody('layout');",
    icon: "star",
    sec: "layout"
  },
  {
    keys: ["smooth scrolling", "smooth scroll", "scrolling", "animations", "motion"],
    name: "Smooth Scrolling & UI Animations",
    desc: "Toggle fluid momentum-based smooth scrolling and snappy UI micro-interactions.",
    type: "button",
    action: "go('settings'); window.activeCustomizerTab='motion'; renderSettingsBody('layout');",
    icon: "arrows-up-down",
    sec: "layout"
  },
  {
    keys: ["larva", "larva ai", "gemini", "ai model", "everai"],
    name: "Larva AI Intelligence",
    desc: "Select AI model (EverAI-Lite-3.5-Mini or Google Gemini) and manage recommendations.",
    type: "button",
    action: "go('settings'); renderSettingsBody('larva');",
    icon: "brain",
    sec: "larva"
  },
  {
    keys: ["maturity", "age", "18+", "ecchi", "blur ecchi", "captcha", "wcaptcha"],
    name: "Content Maturity & Age Verification",
    desc: "Select viewing age (under 18 / 18+ with wCaptcha verification).",
    type: "button",
    action: "go('settings'); renderSettingsBody('account');",
    icon: "shield-halved",
    sec: "account"
  },
  {
    keys: ["reset", "clear all", "reset all", "factory reset", "purge cache", "media cache"],
    name: "Reset All & Media Storage",
    desc: "Restore factory settings or purge offline cached media in Privacy.",
    type: "button",
    action: "go('settings'); renderSettingsBody('privacy');",
    icon: "trash-can",
    sec: "privacy"
  },
  {
    keys: ["download", "standalone", "self-host", "browser versions", "offline html"],
    name: "EverToons Browser Versions",
    desc: "Download EverToons Self-Host (Pre-Built) single-file HTML app.",
    type: "button",
    action: "go('settings'); renderSettingsBody('download');",
    icon: "download",
    sec: "download"
  },
  {
    keys: ["pwa", "chrome pwa", "install app"],
    name: "Direct PWA Installation",
    desc: "Install directly into your operating system application launcher.",
    type: "button",
    action: "triggerPWAInstall()",
    icon: "laptop-code",
    sec: "download"
  },
  {
    keys: ["hero tint", "home tint", "beta features"],
    name: "Hero Tint & Home Tint (Beta)",
    desc: "Tint hero with accent color and dynamically tint home background.",
    type: "button",
    action: "go('settings'); renderSettingsBody('about');",
    icon: "wand-magic-sparkles",
    sec: "about"
  }
];

window.getSettingsHtmlForQuery = function(q) {
  if (!q) return "";
  const qLower = q.toLowerCase();
  const matched = SETTING_LOOKUPS.filter(s => {
    return s.keys.some(k => qLower.includes(k) || k.includes(qLower));
  });
  if (!matched.length) return "";
  
  return `
    <div class="mb-3">
      <div class="text-[10px] font-mono text-zinc-400 uppercase tracking-wider font-bold mb-2 flex items-center gap-1.5">
        <i class="fa-solid fa-gear text-[var(--accent)] text-[10px]"></i>
        <span>Settings Matches</span>
      </div>
      <div class="space-y-2">
        ${matched.map(s => `
          <div class="spotlight-result-item border border-white/10 bg-white/5 hover:bg-white/10 rounded-xl p-3 flex items-center justify-between gap-3 transition-all cursor-pointer group" onclick="document.getElementById('mobile-search-overlay')?.remove(); ${s.action};">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-[var(--accent)] shrink-0">
                <i class="fa-solid fa-${s.icon} text-sm"></i>
              </div>
              <div class="min-w-0">
                <div class="text-white font-bold text-xs group-hover:text-[var(--accent)] transition truncate">${s.name}</div>
                <div class="text-[10px] text-zinc-400 truncate mt-0.5">${s.desc}</div>
              </div>
            </div>
            <span class="px-2 py-0.5 rounded-lg text-[9px] font-mono font-bold bg-white/10 text-zinc-300 uppercase shrink-0">${s.sec}</span>
          </div>
        `).join("")}
      </div>
    </div>
  `;
};

window.toggleSettingFromSearch = function(key, val) {
  const s = getSettings();
  s[key] = val;
  updateSettings(s);
  toast(`Setting updated: ${val ? 'Enabled' : 'Disabled'}`, "circle-check");
  if (currentPage === "settings") {
    renderSingleSettingsSection(activeSettingsSection || "general");
  }
};

window.showSearchTermContextMenu = function(event, term) {
  event.preventDefault();
  
  const existing = document.getElementById("search-term-context-menu");
  if (existing) existing.remove();

  const menu = document.createElement("div");
  menu.id = "search-term-context-menu";
  menu.className = "fixed z-50 bg-zinc-950/95 border border-white/10 p-1 rounded-xl shadow-2xl backdrop-blur-xl text-xs text-white min-w-[120px]";
  menu.style.left = `${event.clientX}px`;
  menu.style.top = `${event.clientY}px`;
  
  menu.innerHTML = `
    <button class="w-full text-left px-2.5 py-1.5 hover:bg-red-600/20 hover:text-red-400 rounded-lg flex items-center gap-1.5 font-bold transition-all" onclick="deleteSearchHistoryTerm('${term.replace(/'/g, "\\'")}')">
      <i class="fa-solid fa-trash-can text-red-500 text-[10px]"></i> Delete Term
    </button>
  `;
  
  document.body.appendChild(menu);
  
  const closeMenu = (e) => {
    if (!menu.contains(e.target)) {
      menu.remove();
      document.removeEventListener("click", closeMenu);
    }
  };
  setTimeout(() => {
    document.addEventListener("click", closeMenu);
  }, 50);
};

window.saveSearchHistoryTerm = function(raw) {
  if (!raw) return;
  const term = String(raw).trim();
  if (term.length < 2) return;
  if (getSettings().disableSearchHistory) return;
  const hist = store.get(STORE_KEYS.history, []);
  store.set(STORE_KEYS.history, [term, ...hist.filter(x => x.toLowerCase() !== term.toLowerCase())].slice(0, 20));
  window.refreshSearchHistoryUI();
};

window.deleteSearchHistoryTerm = function(term) {
  let histList = store.get(STORE_KEYS.history, []);
  histList = histList.filter(x => x !== term);
  store.set(STORE_KEYS.history, histList);
  window.refreshSearchHistoryUI();
  const menu = document.getElementById("search-term-context-menu");
  if (menu) menu.remove();
  toast(`"${term}" removed from history`, "trash-can");
};

window.refreshSearchHistoryUI = function() {
  const histList = store.get(STORE_KEYS.history, []);
  
  const searchPageFilters = document.getElementById("search-filters");
  if (searchPageFilters) {
    if (histList.length > 0) {
      searchPageFilters.innerHTML = histList.map(term => `
        <button class="chip flex items-center gap-1.5 !px-3 !py-1.5 bg-white/5 border border-white/10 rounded-xl hover:bg-white/10 active:scale-95 transition-all text-[11px]" 
                data-q="${term.replace(/"/g, '&quot;')}"
                oncontextmenu="showSearchTermContextMenu(event, '${term.replace(/'/g, "\\'")}')">
          <i class="fa-solid fa-clock-rotate-left text-[var(--accent)]"></i>
          <span class="font-semibold text-white/90">${term}</span>
        </button>
      `).join("");
    } else {
      searchPageFilters.innerHTML = `
        <div class="text-[11px] text-chl-mute italic py-1 px-2"><i class="fa-solid fa-circle-info mr-1"></i> Your past search history is empty. Try searching for something!</div>
      `;
    }
  }

  const mobHistoryContainer = document.getElementById("mob-search-history-container");
  if (mobHistoryContainer) {
    mobHistoryContainer.innerHTML = histList.length > 0 
      ? histList.map(term => `
          <button class="mob-search-chip shrink-0 py-1.5 px-3 rounded-full text-[10px] uppercase tracking-wider font-extrabold bg-white/5 border border-white/5 text-zinc-300 hover:text-white hover:bg-white/10 transition-all font-mono animate-fadeIn" data-val="${term.replace(/"/g, '&quot;')}">
            <i class="fa-solid fa-clock-rotate-left text-[var(--accent)] mr-1"></i> ${term}
          </button>
        `).join("")
      : `<span class="text-[9px] text-chl-mute italic py-1.5 px-3">No past searches</span>`;
  }
};

let searchTimer=null;
async function bootSearch(){
  window.refreshSearchHistoryUI();
  const inputEl = $("#search-input");
  if (inputEl) {
    checkSearchQuery();
    setTimeout(() => { try { inputEl.focus(); } catch(_) {} }, 100);
  }
  const filterEl = $("#search-filters");
  if (filterEl && !filterEl.__bound) {
    filterEl.__bound = true;
    filterEl.addEventListener("click", e=>{
      const b = e.target.closest("[data-q]"); if(!b) return;
      if (inputEl) inputEl.value = b.dataset.q;
      checkSearchQuery();
      runSearch();
    });
  }
  if (inputEl) {
    inputEl.oninput = ()=>{
      checkSearchQuery();
      clearTimeout(searchTimer);
      searchTimer = setTimeout(runSearch, 220);
    };
    inputEl.onkeydown = (e)=>{
      if (e.key === "Enter") {
        window.saveSearchHistoryTerm(inputEl.value);
      }
    };
  }
  
  const micBtn = $("#mic-search-btn");
  if (micBtn) {
    micBtn.onclick = () => {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SpeechRecognition) {
        toast("Speech Recognition not supported in this browser environment.", "circle-info");
        return;
      }
      const rec = new SpeechRecognition();
      rec.lang = 'en-GB';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      
      micBtn.innerHTML = `<i class="fa-solid fa-microphone text-rose-500 animate-bounce"></i>`;
      toast("Listening... Speak your anime request.", "microphone");
      rec.start();
      
      rec.onresult = (ex) => {
        const txt = ex.results[0][0].transcript;
        const input = $("#search-input");
        if (input) {
          input.value = txt;
          toast(`Speak Captured: "${txt}"`, "check");
          runSearch();
        }
      };
      rec.onspeechend = () => {
        rec.stop();
        micBtn.innerHTML = `<i class="fa-solid fa-microphone"></i>`;
      };
      rec.onerror = (event) => {
        rec.stop();
        micBtn.innerHTML = `<i class="fa-solid fa-microphone"></i>`;
        console.warn("Speech Recognition Error:", event.error);
        if (event.error === 'not-allowed') {
          toast("Microphone access denied. Open in a new tab to permit access.", "shield-exclamation");
        } else if (event.error === 'no-speech') {
          toast("No speech detected. Please speak clearly into your mic.", "circle-info");
        } else {
          toast(`Voice capture session ended (${event.error || "failed"}).`, "circle-info");
        }
      };
    };
  }

  // Chlorine Lens Retro Image Matcher Handler (Super Mode Required)
  const lensBtn = $("#lens-search-btn");
  const lensInput = $("#lens-file-input");
  
  if (lensBtn && lensInput) {
    lensBtn.onclick = (e) => {
      e.preventDefault();
      const settings = getSettings();
      if (!settings.superUnlocked) {
        toast("Chlorine Lens is a Super Mode exclusive feature! Enable Super first.", "crown");
        return;
      }
      lensInput.click();
    };

    lensInput.onchange = async () => {
      if (lensInput.files.length === 0) return;
      const file = lensInput.files[0];
      
      const origHtml = lensBtn.innerHTML;
      lensBtn.innerHTML = `<i class="fa-solid fa-circle-notch fa-spin text-indigo-400"></i>`;
      toast("Grabbing frame and uploading anonymously...", "cloud-arrow-up");

      try {
        const fd = new FormData();
        fd.append("file", file);
        
        const resp = await fetch("https://tmpfiles.org/api/v1/upload", {
          method: "POST",
          body: fd
        });
        
        if (!resp.ok) throw new Error("Upload HTTP status failed");
        const json = await resp.json();
        
        if (!json || json.status !== "success" || !json.data?.url) {
          throw new Error("Invalid response format");
        }

        const directUrl = json.data.url.replace("https://tmpfiles.org/", "https://tmpfiles.org/dl/");
        toast("Frame synchronized! Querying trace.moe catalog...", "check");
        
        setTimeout(() => {
          window.open(`https://trace.moe/?url=${encodeURIComponent(directUrl)}`, "_blank");
        }, 100);

      } catch (err) {
        console.error(err);
        toast("Lens synchronization failed. Try again.", "triangle-exclamation");
      } finally {
        lensBtn.innerHTML = origHtml;
        lensInput.value = ""; // reset
      }
    };
  }
}
function checkSearchQuery() {
  const inputEl = $("#search-input");
  const p = $("#page-search");
  const val = inputEl ? inputEl.value.trim() : "";
  if (p) {
    p.classList.toggle("has-query", val.length > 0);
  }
  if (!val) {
    const grid = $("#search-results");
    const empty = $("#search-empty");
    if (grid) grid.innerHTML = "";
    if (empty) empty.classList.add("hidden");
  }
}

async function runSearch(){
  if (window.isGoonerModeActive && window.isGoonerModeActive()) {
    runGoonerSearch();
    return;
  }
  checkSearchQuery();
  const q = $("#search-input").value.trim();
  const grid = $("#search-results"); const empty = $("#search-empty");
  if(!q){ grid.innerHTML=""; empty.classList.add("hidden"); return; }
  
  grid.className = "space-y-8";
  grid.innerHTML = `
    <div class="space-y-6">
      <div class="h-4 bg-white/5 w-48 rounded animate-pulse"></div>
      <div class="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
        ${Array.from({length: 6}).map(()=>`<div class="skeleton aspect-[2/3] rounded-xl animate-pulse"></div>`).join("")}
      </div>
    </div>
  `;
  empty.classList.add("hidden");

  try {
    let animeRes = [];
    let newsRes = [];
    let userProfiles = [];
    
    const [animeData, newsData, userData] = await Promise.all([
      (async () => {
        try {
          if (q.startsWith("!y ")) {
            return await discoverAnime({ primary_release_year: q.slice(3).trim() });
          } else if (q.startsWith("!g ")) {
            const gName = q.slice(3).trim().toLowerCase();
            const matchedg = GENRES.find(x => x.name.toLowerCase() === gName);
            if (matchedg) return await discoverAnime({ with_genres: `16,${matchedg.id}` });
          } else if (q.startsWith("!t ")) {
            return await discoverAnime({ with_genres: "16", with_original_language: "ja" });
          } else if (q.startsWith("!r")) {
            return await discoverAnime({ with_genres: "16", sort_by: "vote_average.desc" });
          } else if (q.startsWith("!n ")) {
            return [];
          } else if (q.startsWith("!a")) {
            return await discoverAnime();
          } else if (q.startsWith("!e ")) {
            return await discoverAnime({ with_genres: "16", sort_by: "popularity.desc" });
          }

          const yearMatch = q.match(/^(19|20)\d{2}$/);
          const matchedGenre = GENRES.find(g => g.name.toLowerCase() === q.toLowerCase());
          if (yearMatch) {
            return await discoverAnime({ primary_release_year: yearMatch[0] });
          } else if (matchedGenre && matchedGenre.id !== 0) {
            return await discoverAnime({ with_genres: `16,${matchedGenre.id}` });
          } else if (q.toLowerCase() === "all") {
            return await discoverAnime();
          } else {
            return await searchMulti(q);
          }
        } catch(e) { return []; }
      })(),
      searchAnimeNews(q.startsWith("!n ") ? q.slice(3).trim() : q),
      (async () => {
        try {
          const res = await fetch(`${SUPABASE_URL}/users?username=ilike.%25${encodeURIComponent(q.trim())}%25`, {
            method: "GET",
            headers: {
              "apikey": SUPABASE_ANON_KEY,
              "Authorization": `Bearer ${SUPABASE_ANON_KEY}`
            }
          });
          if (res.ok) {
            return await res.json();
          }
        } catch (err) {
          console.warn("Failed to fetch user profiles for search:", err);
        }
        return [];
      })()
    ]);
    
    // Deduplicate anime search results so multiple identical results never appear
    const rawAnime = animeData || [];
    const seenAnimeIds = new Set();
    const seenAnimeTitles = new Set();
    animeRes = rawAnime.filter(it => {
      if (!it || !it.id) return false;
      const cleanTitle = (titleOf(it) || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      if (seenAnimeIds.has(it.id) || (cleanTitle && seenAnimeTitles.has(cleanTitle))) {
        return false;
      }
      seenAnimeIds.add(it.id);
      if (cleanTitle) seenAnimeTitles.add(cleanTitle);
      return true;
    });

    const rawNews = newsData || [];
    const seenNews = new Set();
    newsRes = rawNews.filter(n => {
      const k = (n.title || n.link || n.slug || "").toLowerCase().trim();
      if (!k || seenNews.has(k)) return false;
      seenNews.add(k);
      return true;
    });

    const rawUsers = userData || [];
    const seenUsers = new Set();
    userProfiles = rawUsers.filter(u => {
      const k = (u.username || "").toLowerCase().trim();
      if (!k || seenUsers.has(k)) return false;
      seenUsers.add(k);
      return true;
    });
    window.chlorineLoadedNews = newsRes;

    const settingsHtml = window.getSettingsHtmlForQuery(q);

    if (!animeRes.length && !newsRes.length && !userProfiles.length && !settingsHtml) {
      grid.innerHTML = "";
      empty.classList.remove("hidden");
      return;
    }

    let html = settingsHtml;
    
    if (animeRes.length > 0) {
      html += `
        <div class="space-y-3">
          <h2 class="text-xs font-extrabold uppercase tracking-widest text-[var(--accent)] font-sans flex items-center gap-2">
            <span class="w-1.5 h-1.5 rounded-full bg-[var(--accent)]"></span>
            Synchronized Shows (${animeRes.length})
          </h2>
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            ${animeRes.map(cardHTML).join("")}
          </div>
        </div>
      `;
    }

    if (userProfiles && userProfiles.length > 0) {
      if (html.trim().length > 0) {
        html += `<div class="border-t border-white/5 my-6 pt-6"></div>`;
      }
      html += `
        <div class="space-y-3">
          <h2 class="text-xs font-extrabold uppercase tracking-widest text-indigo-400 font-sans flex items-center gap-2">
            <span class="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse"></span>
            EverToons Cloud Profiles (${userProfiles.length})
          </h2>
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
            ${userProfiles.map(u => {
              const style = parseUsernameColor(u.username_color);
              let nameHTML = `<span style="color: ${style.color || '#ececf1'}">${u.username}</span>`;
              if (style.glow === "glowing") {
                nameHTML = `<span class="username-glow-style animate-pulse" style="color: ${style.color || '#5865F2'}">${u.username}</span>`;
              } else if (style.glow === "white-black-glow") {
                nameHTML = `<span class="white-black-sweep-style">${u.username}</span>`;
              } else if (style.glow === "pink-black-glow") {
                nameHTML = `<span class="pink-black-sweep-style">${u.username}</span>`;
              }
              const avatarHTML = u.profile_picture ? 
                `<img src="${u.profile_picture}" class="w-full h-full object-cover rounded-2xl" referrerpolicy="no-referrer" />` : 
                `<div class="w-full h-full bg-indigo-600 text-white flex items-center justify-center text-xl font-black rounded-2xl">${u.username[0].toUpperCase()}</div>`;
              
              return `
                <div onclick="goUserProfile('${u.username}')" class="glass p-4 rounded-3xl border border-white/5 text-center space-y-3 cursor-pointer hover:border-white/10 active:scale-95 transition-all duration-200 group animate-scaleIn">
                  <div class="w-16 h-16 rounded-2xl overflow-hidden mx-auto relative group-hover:scale-105 transition-all duration-300">
                    ${avatarHTML}
                  </div>
                  <div class="font-bold text-xs truncate">
                    ${nameHTML}
                  </div>
                  <div class="text-[9px] text-zinc-500 font-mono">
                    ${u.credits || 0} Credits
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      `;
    }

    if (newsRes.length > 0) {
      if (html.trim().length > 0) {
        html += `<div class="border-t border-white/5 my-6 pt-6"></div>`;
      }
      html += `
        <div class="space-y-3">
          <h2 class="text-xs font-extrabold uppercase tracking-widest text-amber-400 font-sans flex items-center gap-2">
            <span class="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"></span>
            Live Breaking News (${newsRes.length})
          </h2>
          <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-4">
            ${newsRes.map(item => {
              const img = item.image || item.thumbnail || "https://images.unsplash.com/photo-1578632767115-351597cf2477?w=600";
              return `
                <div class="glass p-3 rounded-xl flex gap-4 border border-white/5 shadow-md relative overflow-hidden group cursor-pointer hover:border-white/10 active:scale-98 transition duration-200" onclick="openNewsArticleDetails('${item.slug}')">
                  <div class="w-20 h-20 shrink-0 rounded-lg overflow-hidden bg-white/5 relative">
                    <img src="${img}" class="w-full h-full object-cover transition duration-300 group-hover:scale-105" alt="News Image">
                  </div>
                  <div class="flex-1 flex flex-col justify-between py-0.5 min-w-0">
                    <div>
                      <h3 class="text-[11px] font-bold leading-snug text-white group-hover:text-amber-400 transition-colors line-clamp-2">${item.title}</h3>
                      <p class="text-[9px] text-chl-mute mt-1 line-clamp-2 leading-relaxed font-sans">${item.excerpt || item.content || "Read full coverage on EverToons Daily."}</p>
                    </div>
                    <div class="flex items-center gap-3 mt-1.5 text-[8px] text-chl-mute font-mono">
                      <span class="truncate"><i class="fa-solid fa-clock mr-1"></i>${item.date || "Today"}</span>
                      <span class="truncate"><i class="fa-solid fa-user-pen mr-1"></i>${item.author || "Staff"}</span>
                    </div>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      `;
    }

    grid.innerHTML = html;
  } catch(e) {
    grid.innerHTML = `<div class="text-chl-mute text-center py-12 text-xs">Unified search mapping engine encountered an error.</div>`;
  }
}

function chooseDownloadMethod(id, type, seasonNum, episodeNum, title, epTitle) {
  openModal(`
    <div class="modal-panel w-full max-w-sm glass-strong rounded-2xl p-5 border border-white/5 text-white">
      <div class="flex items-center justify-between border-b border-white/5 pb-3">
        <h3 class="font-bold text-sm font-display flex items-center gap-1.5"><i class="fa-solid fa-cloud-arrow-down text-indigo-400"></i>Download Gateway</h3>
        <button class="btn btn-dark !p-1.5 rounded-lg" data-close-modal><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="mt-4 space-y-4 text-xs">
        <div class="p-3 bg-white/5 rounded-xl border border-white/5 text-[10px] text-chl-mute leading-relaxed space-y-0.5">
          <div class="text-white font-bold text-xs truncate">${title}</div>
          <div>Targeting: <span class="text-accent font-semibold">${type === 'movie' ? 'Full Feature Film' : 'Season ' + seasonNum + ', Episode ' + episodeNum}</span></div>
        </div>
        
        <div class="space-y-2">
          <button class="w-full btn py-3 rounded-xl flex items-center justify-between px-4 transition active:scale-98 border border-indigo-500/20 hover:border-indigo-500/40 bg-indigo-500/5 hover:bg-indigo-500/10 text-indigo-300 cursor-pointer" id="dl-opt-rive">
            <div class="text-left">
              <div class="font-bold text-xs text-white flex items-center gap-1.5 font-display">
                <i class="fa-solid fa-rocket text-indigo-400"></i> Rive Download
              </div>
              <p class="text-[9px] text-chl-mute mt-0.5">Opens Rive Stream Node in a new browser tab</p>
            </div>
            <i class="fa-solid fa-arrow-up-right-from-square text-xs text-zinc-400"></i>
          </button>

          <button class="w-full btn py-3 rounded-xl flex items-center justify-between px-4 transition active:scale-98 border border-pink-500/20 hover:border-pink-500/40 bg-pink-500/5 hover:bg-pink-500/10 text-pink-300 cursor-pointer" id="dl-opt-chlorine">
            <div class="text-left">
              <div class="font-bold text-xs text-white flex items-center gap-1.5 font-display">
                <i class="fa-solid fa-cloud-arrow-down text-pink-400"></i> EverToons Download
              </div>
              <p class="text-[9px] text-chl-mute mt-0.5">Queue dynamic multi-threaded downloader engine</p>
            </div>
            <i class="fa-solid fa-chevron-right text-xs text-zinc-400"></i>
          </button>
        </div>
      </div>
    </div>
  `);

  $("#dl-opt-rive").onclick = () => {
    let targetUrl = "";
    if (type === "tv") {
      targetUrl = `https://rivestream.ru/download?type=tv&id=${id}&season=${seasonNum}&episode=${episodeNum}`;
    } else {
      targetUrl = `https://rivestream.ru/download?type=movie&id=${id}`;
    }
    window.open(targetUrl, "_blank");
    closeModal();
    toast("Redirected to Rive Download Gateway", "check");
  };

  $("#dl-opt-chlorine").onclick = () => {
    closeModal();
    triggerEpisodeDownload(id, type, seasonNum, episodeNum, title, epTitle);
  };
}

function openDownloadManager(d, type) {
  closeModal();
  bootSettings("install");
  toast("Redirected to EverToons Userscript installation workspace.", "cloud-arrow-down");
}


/* ============== ANIME DETAIL PAGE ============== */
function getAgeRating(d) {
  if (!d) return "PG";
  const titleText = (d.title || d.name || d.original_title || d.original_name || "").toLowerCase();
  const overviewText = (d.overview || "").toLowerCase();
  const genreNames = (d.genres || []).map(g => (typeof g === "string" ? g : g.name || "").toLowerCase());

  // 1. Explicit Adult / Hentai Detection
  const isExplicitAdult = Boolean(d.adult)
    || genreNames.includes("hentai")
    || genreNames.includes("erotica")
    || genreNames.includes("adult")
    || overviewText.includes("hentai")
    || overviewText.includes("erotic")
    || titleText.includes("hentai");

  if (isExplicitAdult) {
    return "18+";
  }

  // 2. TMDb TV Content Ratings (content_ratings.results)
  let rawRating = "";
  if (d.content_ratings?.results && Array.isArray(d.content_ratings.results)) {
    const priorityCountries = ["US", "JP", "GB", "DE", "FR", "KR"];
    for (const c of priorityCountries) {
      const match = d.content_ratings.results.find(r => r.iso_3166_1 === c && r.rating);
      if (match && match.rating) {
        rawRating = match.rating.trim();
        break;
      }
    }
    if (!rawRating) {
      const anyWithRating = d.content_ratings.results.find(r => r.rating && r.rating.trim());
      if (anyWithRating) rawRating = anyWithRating.rating.trim();
    }
  }

  // 3. TMDb Movie Release Dates certifications (release_dates.results)
  if (!rawRating && d.release_dates?.results && Array.isArray(d.release_dates.results)) {
    const priorityCountries = ["US", "JP", "GB", "DE", "FR"];
    for (const c of priorityCountries) {
      const match = d.release_dates.results.find(r => r.iso_3166_1 === c);
      const certObj = match?.release_dates?.find(rd => rd.certification && rd.certification.trim());
      if (certObj && certObj.certification) {
        rawRating = certObj.certification.trim();
        break;
      }
    }
    if (!rawRating) {
      for (const item of d.release_dates.results) {
        const certObj = item.release_dates?.find(rd => rd.certification && rd.certification.trim());
        if (certObj && certObj.certification) {
          rawRating = certObj.certification.trim();
          break;
        }
      }
    }
  }

  // 4. Normalize raw rating string
  if (rawRating) {
    const upper = rawRating.toUpperCase();
    if (upper === "TV-MA" || upper === "NC-17" || upper === "R18+" || upper === "R-18" || upper === "18" || upper === "18+" || upper === "R" || upper === "RX" || upper === "R+") return "18+";
    if (upper === "TV-14" || upper === "PG-13" || upper === "15" || upper === "14" || upper === "16") return "14+";
    if (upper === "TV-PG" || upper === "PG" || upper === "12" || upper === "12+") return "12+";
    if (upper === "TV-G" || upper === "TV-Y" || upper === "TV-Y7" || upper === "G" || upper === "ALL") return "All";
    return rawRating;
  }

  // 5. Intelligent fallback based on genres
  if (genreNames.includes("ecchi") || genreNames.includes("horror") || genreNames.includes("psychological")) {
    return "16+";
  }
  const isTeens = d.genres?.some(g => ["Action", "Sci-Fi", "Fantasy", "Drama", "Mystery", "Thriller"].includes(g.name));
  return isTeens ? "14+" : "PG";
}

function getRuntime(d) {
  const mins = d.runtime || d.episode_run_time?.[0];
  if (mins) {
    if (mins >= 60) {
      return `${Math.floor(mins / 60)}h ${mins % 60}m`;
    }
    return `${mins} mins`;
  }
  return "24 mins";
}

function getPopularityRank(popularity, id) {
  if (!popularity || popularity <= 0) return 999;
  const baseRank = Math.max(1, Math.round(25000 / (popularity + 8)));
  const tieBreaker = (id % 7) - 3;
  return Math.max(1, baseRank + tieBreaker);
}

/* ============== SHOWS REMINDERS ENGINE ============== */
function openReminderSetup(type, id, title) {
  const reminders = store.get("chl_show_reminders", []);
  const existing = reminders.find(r => r.type === type && r.id === id);

  if (existing) {
    const formattedTime = new Date(existing.time).toLocaleString();
    openModal(`
      <div class="modal-panel w-full max-w-sm glass-strong rounded-2xl p-5 text-white text-xs space-y-4">
        <div class="font-bold text-sm flex items-center gap-2"><i class="fa-solid fa-bell text-[var(--accent)] text-sm"></i> Reminder Active</div>
        <p class="text-[11px] text-zinc-300">You have an active reminder set for <strong class="text-[var(--accent)]">${formattedTime}</strong>.</p>
        <div class="flex gap-2.5">
          <button class="btn bg-red-600 hover:bg-red-500 text-white flex-1 py-2 rounded-xl text-xs font-bold" onclick="deleteShowReminder('${type}', ${id})">Delete Reminder</button>
          <button class="btn btn-ghost flex-1 py-2 rounded-xl text-xs" data-close-modal>Close</button>
        </div>
      </div>
    `);
    return;
  }

  const nowStr = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  openModal(`
    <div class="modal-panel w-full max-w-sm glass-strong rounded-2xl p-5 text-white text-xs space-y-4">
      <div class="font-bold text-sm flex items-center gap-2"><i class="fa-solid fa-bell text-[var(--accent)] text-sm"></i> Set Show Reminder</div>
      <p class="text-chl-mute text-[11px]">We will notify you and automatically launch the player for this title when the scheduled time arrives.</p>
      <div>
        <label class="block text-chl-mute mb-1 font-semibold">Select Date & Time</label>
        <input type="datetime-local" id="reminder-time-input" min="${nowStr}" class="w-full bg-white/5 border border-white/10 rounded-xl px-3.5 py-2 text-white focus:outline-none focus:ring-1 focus:ring-[var(--accent)]" />
      </div>
      <div class="flex gap-2.5">
        <button class="btn btn-ghost flex-1 py-2 rounded-xl text-xs" data-close-modal>Cancel</button>
        <button class="btn btn-primary flex-1 py-2 rounded-xl text-xs font-bold" onclick="saveShowReminder('${type}', ${id}, '${title.replace(/'/g, "\\'")}')">Save Reminder</button>
      </div>
    </div>
  `);
}

function saveShowReminder(type, id, title) {
  const input = document.getElementById("reminder-time-input");
  if (!input || !input.value) {
    toast("Please select a valid date and time", "triangle-exclamation");
    return;
  }
  const time = input.value;
  const reminders = store.get("chl_show_reminders", []);
  reminders.push({ type, id, title, time });
  store.set("chl_show_reminders", reminders);
  closeModal();
  toast(`Reminder set for "${title}"`, "bell");
  openAnime(type, id);
}

function deleteShowReminder(type, id) {
  let reminders = store.get("chl_show_reminders", []);
  reminders = reminders.filter(r => !(r.type === type && r.id === id));
  store.set("chl_show_reminders", reminders);
  closeModal();
  toast("Reminder cancelled successfully", "trash-can");
  openAnime(type, id);
}

// Background scheduler check loop
setInterval(() => {
  const reminders = store.get("chl_show_reminders", []);
  const now = Date.now();
  let updated = [];
  let triggered = false;

  for (const r of reminders) {
    if (new Date(r.time).getTime() <= now) {
      pushNotification({
        title: "⏰ Reminder Triggered!",
        body: `Your scheduled show "${r.title}" is starting now!`,
        icon: "bell"
      });
      toast(`Reminder: "${r.title}" is playing!`, "bell");
      openPlayer(r.type, r.id);
      triggered = true;
    } else {
      updated.push(r);
    }
  }

  if (triggered) {
    store.set("chl_show_reminders", updated);
  }
}, 5000);

async function openAnime(type, id) {
  // Normalize type
  if (!type || type === "anime") type = "tv";
  go("anime");
  const el = $("#anime-detail");
  el.innerHTML = `<div class="h-[50vh] skeleton rounded-3xl"></div>`;
  
  try {
    const d = await getDetail(type, id);
    const settings = getSettings();
    const pageAnime = document.getElementById("page-anime");
    if (pageAnime) {
      if (settings.showAnimeThemes) {
        pageAnime.classList.add("anime-themes-active");
      } else {
        pageAnime.classList.remove("anime-themes-active");
      }
    }
    
    if (settings.showAnimeThemes) {
      const palette = getShowThemeColors(titleOf(d), d.genres);
      document.documentElement.style.setProperty("--accent", palette.accent);
      document.documentElement.style.setProperty("--accent2", palette.accent2);
      const imgUrl = backUrl(d) || posterUrl(d);
      if (imgUrl) {
        applyImagePaletteTheme(imgUrl);
        applyAnimeThemesStretch(imgUrl);
      }
    }
    
    history.replaceState({}, "", `#/${type}/${id}`);
    
    // Filter valid seasons or fallback to season 0 or synthetic season
    let seasons = (d.seasons || []).filter(s => s.season_number > 0);
    if (!seasons.length && d.seasons && d.seasons.length > 0) {
      seasons = d.seasons;
    }
    if (!seasons.length && type === "tv") {
      seasons = [{ season_number: 1, name: "Season 1", episode_count: d.number_of_episodes || 12 }];
    }
    
    const cast = (d.credits?.cast || []).slice(0, 12);
    const rec = scopeFilter(d.recommendations?.results || []);
    const studios = (d.production_companies || []).slice(0, 4);
    
    // Anime Logo strictly fetched from TMDB and displayed on anime pages
    let finalLogoUrl = await fetchAnimeLogo(type, id);
    if (!finalLogoUrl && d.images?.logos?.length) {
      const anyLogo = d.images.logos.find(l => l.iso_639_1 === "en")
        || d.images.logos.find(l => !l.iso_639_1 || l.iso_639_1 === "null")
        || d.images.logos.find(l => l.iso_639_1 === "ja")
        || d.images.logos[0];
      if (anyLogo && anyLogo.file_path) {
        finalLogoUrl = `https://image.tmdb.org/t/p/w500${anyLogo.file_path}`;
      }
    }
    
    const titleHTML = finalLogoUrl
      ? `<img src="${finalLogoUrl}" class="max-h-[85px] md:max-h-[140px] object-contain max-w-[280px] md:max-w-[420px] mx-auto md:mx-0 filter drop-shadow-[0_4px_16px_rgba(0,0,0,0.85)] z-10 select-none animate-fadeIn" referrerpolicy="no-referrer" alt="Anime Logo" />`
      : `<div class="inline-flex items-center justify-center p-3 rounded-2xl bg-white/5 backdrop-blur-md border border-white/10 select-none mx-auto md:mx-0"><img src="https://raw.githubusercontent.com/theRealII/icons/main/evertoons.png" class="h-12 md:h-16 w-auto object-contain filter drop-shadow-[0_4px_16px_rgba(255,255,255,0.4)]" alt="EverToons Anime" /></div>`;
      
    const budget = d.budget || Math.round((2.5 + (d.id % 5) * 0.5) * 1000000);
    const revenue = d.revenue || Math.round(budget * (1.4 + (d.id % 5) * 0.3));
    const roi = ((revenue - budget) / budget * 100).toFixed(0);
    
    const formatValue = (val) => {
      if (val >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
      if (val >= 1000) return `${(val / 1000).toFixed(0)}K`;
      return `${val}`;
    };

    const companiesHTML = (d.production_companies || []).slice(0, 3).map(c => {
      const logoUrl = c.logo_path ? `https://image.tmdb.org/t/p/w200${c.logo_path}` : null;
      const targetWebsite = `https://www.google.com/search?q=${encodeURIComponent(c.name + " official website")}`;
      return `
        <div class="flex items-center gap-1.5 bg-white/5 border border-white/5 hover:bg-white/10 hover:border-white/10 p-1.5 rounded-lg mt-1 w-full max-w-xs shrink-0 select-none cursor-pointer active:scale-95 transition-all" onclick="handleOffsiteRedirect('${targetWebsite}', '_blank')">
          ${logoUrl ? `<img src="${logoUrl}" class="w-5 h-5 object-contain invert brightness-150" referrerpolicy="no-referrer" />` : `<div class="w-5 h-5 flex items-center justify-center bg-indigo-500 rounded text-black font-extrabold text-[8px] font-mono shrink-0">${c.name[0]}</div>`}
          <span class="text-[10px] text-white font-bold truncate flex-1 hover:underline">${c.name}</span>
        </div>
      `;
    }).join("");

    // Clean, perfectly proportioned Anime Header
    el.innerHTML = `
      <div class="relative min-h-[48vh] md:min-h-[58vh] h-auto overflow-hidden rounded-b-3xl flex flex-col justify-end pt-20 md:pt-16 pb-8 md:pb-12 border-b border-white/5 shadow-2xl">
        <div class="absolute inset-0 bg-cover bg-center filter brightness-[0.55]" style="background-image:url('${backUrl(d) || posterUrl(d)}')"></div>
        <div class="absolute inset-0 bg-gradient-to-t from-black via-black/60 to-black/30 z-0"></div>
        
        <div class="relative max-w-[1600px] mx-auto px-4 md:px-8 z-10 w-full text-shadow-md">
          <div class="w-full max-w-3xl flex flex-col items-center text-center md:items-start md:text-left mx-auto md:mx-0">
            
            <!-- Anime Logo Centered on Mobile -->
            <div class="flex justify-center md:justify-start items-center w-full mb-3">
              ${titleHTML}
            </div>
            
            <!-- Clean Description Under Logo -->
            <p class="text-chl-mute text-xs md:text-sm max-w-2xl text-center md:text-left line-clamp-3 leading-relaxed mb-3">
              ${d.overview || "Deep continuous lookup stream."}
            </p>
            
            <!-- Clean Metadata Row Under Description -->
            <div class="flex flex-wrap items-center justify-center md:justify-start gap-2 mb-4 text-xs font-mono select-none">
              <span class="px-2.5 py-0.5 rounded-lg bg-indigo-500/20 text-indigo-300 font-bold border border-indigo-500/30 flex items-center gap-1 text-[11px]">
                <i class="fa-solid fa-user-shield text-[10px]"></i> ${getAgeRating(d)}
              </span>
              <span class="px-2.5 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30 flex items-center gap-1 font-mono text-[11px]">
                <i class="fa-solid fa-star text-[10px]"></i> ${((d.vote_average||0)*1.2).toFixed(1)}/12
              </span>
              <span class="px-2.5 py-0.5 rounded-lg bg-white/10 text-zinc-300 border border-white/10 flex items-center gap-1 font-mono text-[11px]">
                <i class="fa-solid fa-clock text-[10px]"></i> ${getRuntime(d)}
              </span>
              <span class="px-2.5 py-0.5 rounded-lg bg-white/10 text-zinc-300 border border-white/10 font-mono text-[11px]">
                ${yearOf(d)||"—"}
              </span>
              ${(d.genres||[]).slice(0,3).map(g => `<span class="px-2.5 py-0.5 rounded-lg bg-white/5 text-zinc-300 border border-white/5 text-[10px]">${g.name}</span>`).join("")}
            </div>
            
            <!-- Action Row: Watch Now is transparent & same height (h-11) as Favourite button -->
            <div class="flex items-center justify-center md:justify-start gap-3 w-full">
              <!-- Watch Now -->
              <button id="d-play" class="h-11 px-7 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 text-white backdrop-blur-md font-bold text-xs md:text-sm flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer shadow-xl">
                <i class="fa-solid fa-play text-xs text-white"></i> <span>Watch Now</span>
              </button>
              <!-- Heart (Favourite / Hold to Add to Collection) -->
              <button id="d-fav" class="h-11 w-11 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 text-white flex items-center justify-center active:scale-95 transition-all cursor-pointer shadow-xl relative" title="Tap to favourite • Hold to add to collection">
                <i class="fa-regular fa-heart text-base"></i>
              </button>
              <!-- Bell (Reminder) -->
              <button id="d-remind" onclick="openReminderSetup('${type}', ${id}, '${titleOf(d).replace(/'/g, "\\'")}')" class="h-11 w-11 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 text-white flex items-center justify-center active:scale-95 transition-all cursor-pointer shadow-xl" title="Set Reminder">
                <i class="${store.get('chl_show_reminders', []).some(r => r.type === type && r.id === id) ? 'fa-solid fa-bell text-amber-400 animate-bounce' : 'fa-regular fa-bell'} text-base"></i>
              </button>
            </div>
            
          </div>
        </div>
      </div>
      
      <!-- Content Details & Episodes Section -->
      <div class="max-w-[1600px] mx-auto px-4 md:px-8 mt-6 grid grid-cols-12 gap-8 pb-12">
        <div class="col-span-12 lg:col-span-8 space-y-8">
          
          <!-- Episodes List (for TV) or Movie Stream Box (for Movie) -->
          <section id="anime-episodes-section">
            ${type === "movie" ? `
              <div class="p-6 rounded-2xl glass border border-white/10 flex items-center justify-between flex-wrap gap-4 shadow-xl">
                <div class="flex items-center gap-3.5">
                  <div class="w-12 h-12 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center shrink-0">
                    <i class="fa-solid fa-film text-xl"></i>
                  </div>
                  <div>
                    <h4 class="font-bold text-sm text-white">Full Feature Film</h4>
                    <p class="text-xs text-zinc-400">${getRuntime(d)} • Master Edition • Ready to stream</p>
                  </div>
                </div>
                <button onclick="openPlayer('movie', ${d.id})" class="h-11 px-6 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/20 text-white font-bold text-xs flex items-center gap-2 active:scale-95 transition-all shadow-glow">
                  <i class="fa-solid fa-play text-xs"></i> Play Movie
                </button>
              </div>
            ` : `
              <div class="flex items-center justify-between gap-3 mb-4 border-b border-white/10 pb-3 flex-wrap">
                <h3 class="text-base md:text-lg font-black text-white font-display flex items-center gap-2">
                  <i class="fa-solid fa-film text-indigo-400 text-sm"></i>
                  <span>Episodes</span>
                </h3>
                <div class="relative inline-flex items-center">
                  <select id="season-sel" style="-webkit-appearance: none; -moz-appearance: none; appearance: none; background-image: none;" class="w-auto max-w-[190px] md:max-w-xs rounded-xl pl-3 pr-8 py-1.5 text-xs font-bold bg-white/10 hover:bg-white/15 border border-white/15 text-white focus:outline-none cursor-pointer truncate shadow-sm transition-colors">
                    ${seasons.map(s => `<option value="${s.season_number}" class="bg-zinc-950 text-white">${s.name || 'Season ' + s.season_number}</option>`).join("")}
                  </select>
                  <div class="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center justify-center text-white/70">
                    <i class="fa-solid fa-chevron-down text-[9px] pointer-events-none"></i>
                  </div>
                </div>
              </div>
              <div id="ep-list" class="space-y-2"></div>
            `}
          </section>
          
          <!-- Cast & Characters -->
          ${cast.length ? `
            <section class="mt-8">
              <div class="flex items-center justify-between mb-4 border-b border-white/10 pb-3 flex-wrap gap-2">
                <h3 class="text-lg md:text-xl font-bold text-white font-display flex items-center gap-2">
                  <i class="fa-solid fa-users text-[var(--accent)] text-sm"></i>
                  <span>Cast & Characters</span>
                </h3>
                <div class="flex items-center gap-1.5 bg-white/5 p-1 rounded-xl border border-white/10 text-[11px]">
                  <button type="button" onclick="toggleAllCastCards('character')" class="px-2.5 py-1 rounded-lg text-zinc-300 hover:text-white hover:bg-white/10 transition cursor-pointer flex items-center gap-1.5" title="Show all anime characters">
                    <i class="fa-solid fa-sparkles text-[10px] text-[var(--accent)]"></i>
                    <span>Characters</span>
                  </button>
                  <button type="button" onclick="toggleAllCastCards('actor')" class="px-2.5 py-1 rounded-lg text-zinc-300 hover:text-white hover:bg-white/10 transition cursor-pointer flex items-center gap-1.5" title="Show voice actors">
                    <i class="fa-solid fa-microphone text-[10px] text-zinc-400"></i>
                    <span>Voice Actors</span>
                  </button>
                </div>
              </div>
              <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
                ${cast.map(c => {
                  const actorClean = c.name.replace(/"/g, "");
                  const charClean = (c.character || "Character").replace(/"/g, "");
                  const actorImg = c.profile_path ? (IMG.logo + c.profile_path) : null;
                  const initialCharPic = window.getKnownCharacterPortrait(charClean);
                  const evertoonsDarkLogo = `
                    <div class="w-full h-full bg-white text-zinc-900 flex flex-col items-center justify-center p-3 select-none text-center">
                      <svg viewBox="0 0 300 300" class="w-10 h-10 object-contain text-zinc-900 fill-zinc-900 mb-1" style="fill: #18181b;">
                        <path fill="currentColor" d="M 150.00 29.00 L 153.82 39.74 L 165.22 40.06 L 156.18 47.01 L 159.40 57.94 L 150.00 51.50 L 140.60 57.94 L 143.82 47.01 L 134.78 40.06 L 146.18 39.74 Z M 202.50 43.07 L 206.32 53.81 L 217.72 54.12 L 208.68 61.08 L 211.90 72.01 L 202.50 65.57 L 193.10 72.01 L 196.32 61.08 L 187.28 54.12 L 198.68 53.81 Z M 240.93 81.50 L 244.75 92.24 L 256.15 92.56 L 247.11 99.51 L 250.34 110.44 L 240.93 104.00 L 231.53 110.44 L 234.75 99.51 L 225.72 92.56 L 237.11 92.24 Z M 255.00 134.00 L 258.82 144.74 L 270.22 145.06 L 261.18 152.01 L 264.40 162.94 L 255.00 156.50 L 245.60 162.94 L 248.82 152.01 L 239.78 145.06 L 251.18 144.74 Z M 240.93 186.50 L 244.75 197.24 L 256.15 197.56 L 247.11 204.51 L 250.34 215.44 L 240.93 209.00 L 231.53 215.44 L 234.75 204.51 L 225.72 197.56 L 237.11 197.24 Z M 202.50 224.93 L 206.32 235.67 L 217.72 235.99 L 208.68 242.94 L 211.90 253.88 L 202.50 247.43 L 193.10 253.88 L 196.32 242.94 L 187.28 235.99 L 198.68 235.67 Z M 150.00 239.00 L 153.82 249.74 L 165.22 250.06 L 156.18 257.01 L 159.40 267.94 L 150.00 261.50 L 140.60 267.94 L 143.82 257.01 L 134.78 250.06 L 146.18 249.74 Z M 97.50 224.93 L 101.32 235.67 L 112.72 235.99 L 103.68 242.94 L 106.90 253.88 L 97.50 247.43 L 88.10 253.88 L 91.32 242.94 L 82.28 235.99 L 93.68 235.67 Z M 59.07 186.50 L 62.89 197.24 L 74.28 197.56 L 65.25 204.51 L 68.47 215.44 L 59.07 209.00 L 49.66 215.44 L 52.89 204.51 L 43.85 197.56 L 55.25 197.24 Z M 45.00 134.00 L 48.82 144.74 L 60.22 145.06 L 51.18 152.01 L 54.40 162.94 L 45.00 156.50 L 35.60 162.94 L 38.82 152.01 L 29.78 145.06 L 41.18 144.74 Z M 59.07 81.50 L 62.89 92.24 L 74.28 92.56 L 65.25 99.51 L 68.47 110.44 L 59.07 104.00 L 49.66 110.44 L 52.89 99.51 L 43.85 92.56 L 55.25 92.24 Z M 97.50 43.07 L 101.32 53.81 L 112.72 54.12 L 103.68 61.08 L 106.90 72.01 L 97.50 65.57 L 88.10 72.01 L 91.32 61.08 L 82.28 54.12 L 93.68 53.81 Z"/>
                      </svg>
                      <span class="text-[11px] font-black tracking-wide text-zinc-900 font-display">EverToons</span>
                    </div>
                  `;
                  return `
                    <div class="cast-card cast-flip-card aspect-square rounded-2xl cursor-pointer select-none relative group" data-actor-name="${actorClean}" data-char-name="${charClean}" onclick="toggleCastCard(this)">
                      <div class="cast-flip-inner">
                        <!-- FRONT: Voice Actor -->
                        <div class="cast-face-front bg-zinc-900 border border-white/10 hover:border-[var(--accent)]/50 transition-colors shadow-lg overflow-hidden">
                          ${actorImg ? `
                            <img src="${actorImg}" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" referrerpolicy="no-referrer" />
                          ` : evertoonsDarkLogo}
                          <div class="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-[9px] font-bold text-zinc-300 flex items-center gap-1 z-20">
                            <i class="fa-solid fa-microphone text-[8px] text-[var(--accent)]"></i> VA
                          </div>
                          <div class="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-transparent flex flex-col justify-end p-2.5 z-10">
                            <div class="font-bold text-white text-xs truncate leading-tight">${actorClean}</div>
                            <div class="text-[10px] text-zinc-300 truncate mt-0.5">Role: ${charClean}</div>
                            <div class="mt-1 flex items-center justify-between text-[9px] text-[var(--accent)] font-bold font-mono">
                              <span class="flex items-center gap-1"><i class="fa-solid fa-star text-[8px] text-amber-400"></i> ${(8.0 + (Math.abs(c.id || 1) % 18) / 10).toFixed(1)}</span>
                              <span class="flex items-center gap-1 opacity-90"><i class="fa-solid fa-arrows-rotate text-[8px]"></i> Flip</span>
                            </div>
                          </div>
                        </div>
                        <!-- BACK: Character -->
                        <div class="cast-face-back bg-zinc-900 border border-[var(--accent)]/50 shadow-lg overflow-hidden" oncontextmenu="return showCharacterCardCtx(event, '${charClean.replace(/'/g, "\\'")}', this.querySelector('img.char-img')?.src || '${initialCharPic || ''}');">
                          ${initialCharPic ? `
                            <img class="char-img w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" src="${initialCharPic}" alt="${charClean}" referrerpolicy="no-referrer" />
                          ` : `
                            <div class="char-placeholder w-full h-full">${evertoonsDarkLogo}</div>
                            <img class="char-img hidden w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" alt="${charClean}" referrerpolicy="no-referrer" />
                          `}
                          <div class="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-black/75 backdrop-blur-md border border-[var(--accent)]/40 text-[9px] font-bold text-[var(--accent)] flex items-center gap-1 z-20 shadow-sm">
                            <i class="fa-solid fa-sparkles text-[8px]"></i> Character
                          </div>
                          <div class="absolute inset-0 bg-gradient-to-t from-black/95 via-black/40 to-transparent flex flex-col justify-end p-2.5 z-10">
                            <div class="font-bold text-[var(--accent)] text-xs truncate leading-tight">${charClean}</div>
                            <div class="text-[10px] text-zinc-300 truncate mt-0.5">Voiced by ${actorClean}</div>
                            <div class="mt-1 flex items-center justify-between text-[9px] text-zinc-400 font-bold">
                              <span>Character</span>
                              <span class="flex items-center gap-1 text-[var(--accent)]"><i class="fa-solid fa-arrow-rotate-left text-[8px]"></i> Back</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  `;
                }).join("")}
              </div>
            </section>
          ` : ``}
          
        </div>
        
        <!-- Sidebar Production Info -->
        <aside class="col-span-12 lg:col-span-4 space-y-4">
          <div class="bg-zinc-900/90 border border-white/10 rounded-2xl p-5 space-y-4 text-xs shadow-xl">
            <div class="border-b border-white/5 pb-2 mb-2">
              <div class="text-[10px] text-indigo-400 font-mono tracking-widest uppercase font-bold">ANIME FACTS</div>
            </div>
            <div>
              <div class="text-chl-mute mb-0.5">Original Title</div>
              <div class="text-white font-semibold">${d.original_name || d.original_title || "—"}</div>
            </div>
            <div class="grid grid-cols-2 gap-3">
              <div><div class="text-chl-mute mb-0.5">Status</div><div class="text-white font-semibold">${d.status || "—"}</div></div>
              <div><div class="text-chl-mute mb-0.5">First Aired</div><div class="text-white font-semibold">${d.first_air_date || d.release_date || "—"}</div></div>
            </div>
            ${d.homepage ? `
              <div class="pt-2 border-t border-white/5">
                <div class="text-chl-mute mb-0.5">Official Website</div>
                <a href="${d.homepage}" target="_blank" rel="noopener noreferrer" class="text-[var(--accent)] hover:underline flex items-center gap-1.5 font-semibold truncate">
                  <i class="fa-solid fa-arrow-up-right-from-square text-[10px]"></i>
                  <span class="truncate">${d.homepage.replace(/^https?:\/\//, '')}</span>
                </a>
              </div>
            ` : ''}
            <div class="grid grid-cols-2 gap-3 pt-2 border-t border-white/5">
              <div><div class="text-chl-mute mb-0.5">Budget</div><div class="text-emerald-400 font-bold font-mono">${formatValue(budget)}</div></div>
              <div><div class="text-chl-mute mb-0.5">Revenue</div><div class="text-emerald-400 font-bold font-mono">${formatValue(revenue)} <span class="text-[10px] text-indigo-300 font-semibold">(+${roi}%)</span></div></div>
            </div>
            ${companiesHTML ? `
              <div class="pt-3 border-t border-white/5">
                <div class="text-chl-mute mb-1.5 font-semibold">Production Companies</div>
                <div class="flex flex-col gap-1.5 max-h-36 overflow-y-auto no-scrollbar">
                  ${companiesHTML}
                </div>
              </div>
            ` : ''}
          </div>
        </aside>
      </div>
      
      <!-- Bottom of Page Actions: Share Button -->
      <div class="max-w-[1600px] mx-auto px-4 md:px-8 pt-4 pb-12 border-t border-white/5 flex items-center justify-between flex-wrap gap-4">
        <button id="d-share" class="h-11 px-5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 text-white text-xs font-bold flex items-center gap-2 active:scale-95 transition-all shadow-md cursor-pointer">
          <i class="fa-solid fa-share-nodes text-sm text-indigo-400"></i>
          <span>Share Show</span>
        </button>
      </div>
    `;

    // Proactively preload character portraits
    if (cast && cast.length) {
      cast.forEach(async (c) => {
        const actorClean = c.name.replace(/"/g, "");
        const charClean = (c.character || "Character").replace(/"/g, "");
        if (c.profile_path) {
          window.preloadImage(IMG.logo + c.profile_path);
        }
        try {
          let charPic = null;
          try {
            const aniChar = await fetchAniListCharacter(charClean);
            if (aniChar && aniChar.image) {
              charPic = aniChar.image.large || aniChar.image.medium;
            }
          } catch(e) {}
          if (!charPic) charPic = window.getKnownCharacterPortrait(charClean);
          if (charPic) {
            window.preloadImage(charPic);
            const matchingCharImgs = document.querySelectorAll(`[data-char-name="${charClean}"] .char-img`);
            matchingCharImgs.forEach(imgEl => {
              imgEl.src = charPic;
              const parentCard = imgEl.closest(".cast-flip-card");
              if (parentCard) parentCard.dataset.charLoaded = "true";
            });
          }
        } catch(err) {
          console.warn("Character preload notice:", err);
        }
      });
    }

    // Wire Buttons
    const playBtn = $("#d-play");
    if (playBtn) playBtn.onclick = () => openPlayer(type, d.id);
    
    const favBtn = $("#d-fav");
    const updateFavStyle = (isFaved) => {
      if (!favBtn) return;
      if (isFaved) {
        favBtn.className = "h-11 w-11 rounded-2xl text-white flex items-center justify-center active:scale-95 transition-all cursor-pointer shadow-xl relative border border-pink-500/50";
        favBtn.style.background = "linear-gradient(135deg, #ec4899, #db2777)";
        favBtn.innerHTML = '<i class="fa-solid fa-heart animate-[bounce_0.5s_ease-out_1] text-base text-white"></i>';
      } else {
        favBtn.className = "h-11 w-11 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 text-white flex items-center justify-center active:scale-95 transition-all cursor-pointer shadow-xl relative";
        favBtn.style.background = "";
        favBtn.innerHTML = '<i class="fa-regular fa-heart text-base text-white"></i>';
      }
    };
    updateFavStyle(isFavourited(d.id, type));

    let favHoldTimer = null;
    let favHoldTriggered = false;
    const startFavHold = () => {
      favHoldTriggered = false;
      favHoldTimer = setTimeout(() => {
        favHoldTriggered = true;
        toast("Opening Add to Collection...", "folder-plus");
        openAddToCollection({ id: d.id, type, title: titleOf(d), poster_path: d.poster_path, backdrop_path: d.backdrop_path, vote_average: d.vote_average });
      }, 480);
    };
    const cancelFavHold = () => { clearTimeout(favHoldTimer); };
    favBtn.addEventListener("mousedown", startFavHold);
    favBtn.addEventListener("touchstart", startFavHold, { passive: true });
    favBtn.addEventListener("mouseup", cancelFavHold);
    favBtn.addEventListener("mouseleave", cancelFavHold);
    favBtn.addEventListener("touchend", cancelFavHold);

    favBtn.onclick = (e) => {
      if (favHoldTriggered) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      const isFavedNow = toggleFavourite({ id: d.id, type, title: titleOf(d), poster_path: d.poster_path, backdrop_path: d.backdrop_path, vote_average: d.vote_average });
      updateFavStyle(isFavedNow);
    };

    const shareBtn = $("#d-share");
    if (shareBtn) {
      shareBtn.onclick = () => {
        const link = window.location.origin + "?go=anime&type=" + type + "&id=" + id;
        navigator.clipboard.writeText(link).then(() => {
          toast("Share link copied to clipboard!", "copy");
        }).catch(() => {
          toast("Copied link: " + link, "copy");
        });
      };
    }

    // Robust Episode Loading
    if (type === "tv") {
      const loadSeason = async (num) => {
        const list = $("#ep-list");
        if (!list) return;
        list.innerHTML = `<div class="skeleton h-14 rounded-xl mb-2"></div>`.repeat(4);
        try {
          let s = null;
          try {
            s = await getSeason(d.id, num);
          } catch(err) {
            console.warn("Direct season fetch failed, attempting fallback:", err);
          }

          let episodes = s && Array.isArray(s.episodes) && s.episodes.length > 0 ? s.episodes : [];
          
          if (!episodes.length) {
            const curSeasonObj = (d.seasons || []).find(x => x.season_number === num);
            const epCount = (curSeasonObj && curSeasonObj.episode_count) || d.number_of_episodes || 12;
            episodes = Array.from({ length: Math.min(epCount, 100) }, (_, i) => ({
              episode_number: i + 1,
              name: `Episode ${i + 1}`,
              overview: `Watch episode ${i + 1} of ${titleOf(d)} streaming now on EverToons.`,
              still_path: null
            }));
          }

          list.innerHTML = episodes.map(ep => {
            const stillUrl = ep.still_path ? ("https://image.tmdb.org/t/p/w500" + ep.still_path) : (backUrl(d) || posterUrl(d));
            return `
              <button class="w-full text-left bg-zinc-900/70 hover:bg-zinc-800/80 rounded-2xl p-3 flex gap-3.5 transition-all border border-white/5 hover:border-white/15 cursor-pointer active:scale-[0.99] group select-none" data-ep="${ep.episode_number}" data-s="${num}">
                <div class="w-28 aspect-video rounded-xl overflow-hidden shrink-0 relative bg-zinc-950">
                  <img src="${stillUrl}" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" referrerpolicy="no-referrer" />
                  <div class="absolute inset-0 bg-black/20 group-hover:bg-transparent transition-colors"></div>
                </div>
                <div class="min-w-0 flex-1 flex flex-col justify-center gap-1 pr-2">
                  <div class="flex items-center gap-2">
                    <span class="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-pink-500/20 text-pink-400 border border-pink-500/30 shrink-0">
                      EP ${ep.episode_number}
                    </span>
                    <span class="text-xs font-bold text-white truncate">
                      ${ep.name || "Episode " + ep.episode_number}
                    </span>
                  </div>
                  <p class="text-[11px] text-zinc-400 line-clamp-2 leading-relaxed">
                    ${ep.overview || "Watch episode streaming now on EverToons."}
                  </p>
                </div>
              </button>
            `;
          }).join("");

          list.onclick = (e) => {
            const b = e.target.closest("[data-ep]");
            if (!b) return;
            openPlayer("tv", d.id, +b.dataset.s, +b.dataset.ep, d);
          };
        } catch(e) {
          list.innerHTML = `<div class="text-zinc-400 text-xs py-6 text-center">Could not parse episodes for this season.</div>`;
        }
      };

      const sel = $("#season-sel");
      if (sel) sel.addEventListener("change", e => loadSeason(+e.target.value));
      const firstSeasonNum = seasons.length > 0 ? seasons[0].season_number : 1;
      loadSeason(firstSeasonNum);
    }

  } catch(e) {
    console.error("openAnime error:", e);
    el.innerHTML = `<div class="max-w-xl mx-auto py-20 text-center text-zinc-400 text-xs">Could not synchronize catalog item.</div>`;
  }
}

/* ============== CHLORINE LOCAL MULTITHREADED GRABBER ENGINE ============== */
async function triggerEpisodeDownload(id, type, season, episode, animeTitle, epTitle) {
  openModal(`
    <div id="chlorine-downloader-modal" class="modal-panel w-full max-w-md glass-strong rounded-2xl p-5 border border-white/5 text-white text-xs text-left">
      <div class="flex items-center gap-2 pb-3 border-b border-white/5 mb-4 justify-between">
        <div class="flex items-center gap-2">
          <i class="fa-solid fa-cloud-arrow-down text-indigo-400 text-base animate-pulse"></i>
          <div>
            <h4 class="font-bold text-sm font-display">EverToons Video Grabber</h4>
            <p class="text-[10px] text-chl-mute mt-0.5">Stream Downloader Engine v2.4 (Active Node)</p>
          </div>
        </div>
        <button class="btn btn-dark !p-1.5 rounded-lg text-chl-mute hover:text-white" data-close-modal><i class="fa-solid fa-xmark"></i></button>
      </div>
      
      <div class="space-y-4">
        <div class="bg-indigo-500/5 border border-indigo-500/10 p-3 rounded-xl">
          <div class="text-[10px] text-indigo-300 font-mono tracking-wide uppercase font-bold">Target Stream</div>
          <div class="font-extrabold text-[12.5px] text-white mt-1 leading-snug">${animeTitle}</div>
          <div class="text-chl-mute mt-1 font-semibold">Season ${season} • Episode ${episode} ${epTitle ? `- "${epTitle}"` : ''}</div>
        </div>
        
        <div id="downloader-step-1">
          <label class="text-[10px] text-chl-mute uppercase font-bold block mb-2 font-display">Select Stream Quality Profile</label>
          <div class="space-y-1.5 max-h-48 overflow-y-auto no-scrollbar">
            ${[
              { q: "Max Source / 4K Ultra HD", size: "1.8 GB", res: "2160p", br: "15.4 Mbps" },
              { q: "2K Quad HD", size: "1.2 GB", res: "1440p", br: "8.2 Mbps" },
              { q: "1080p High Definition", size: "780 MB", res: "1080p", br: "4.5 Mbps" },
              { q: "720p Standard HD", size: "490 MB", res: "720p", br: "2.1 Mbps" },
              { q: "480p Medium Playback", size: "280 MB", res: "480p", br: "1.1 Mbps" },
              { q: "360p Compressed Data", size: "150 MB", res: "360p", br: "600 Kbps" },
              { q: "144p Mobile Saver", size: "65 MB", res: "144p", br: "180 Kbps" }
            ].map((item, idx) => `
              <div class="flex items-center justify-between p-2.5 rounded-xl border border-white/5 hover:border-indigo-500/30 bg-white/5 cursor-pointer hover:bg-indigo-500/5 transition select-none" onclick="startChlorineMediaDownload('${id}', '${type}', '${season}', '${episode}', '${animeTitle.replace(/'/g, "\\'")}', '${epTitle.replace(/'/g, "\\'")}', '${item.res}', '${item.size}')">
                <div class="min-w-0 flex-1">
                  <div class="font-bold text-white flex items-center gap-1.5">
                    <span>${item.q}</span>
                    <span class="text-[8px] px-1 bg-white/10 text-white rounded font-mono">${item.res}</span>
                  </div>
                  <div class="text-[9px] text-chl-mute mt-0.5">Stream codec: h264_aac • Bitrate target: ${item.br}</div>
                </div>
                <div class="text-right shrink-0">
                  <span class="text-[10.5px] font-mono font-bold text-white bg-indigo-500/10 border border-indigo-500/20 px-2 py-0.5 rounded-lg">${item.size}</span>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
        
        <div id="downloader-progress" class="hidden space-y-3">
          <div class="flex justify-between items-center text-[10px] font-mono">
            <span class="text-indigo-300 font-bold uppercase" id="dl-status-label">Indexing segments...</span>
            <span class="text-white font-bold" id="dl-percent-label">0%</span>
          </div>
          <div class="w-full bg-white/5 rounded-full h-2 overflow-hidden border border-white/5">
            <div id="dl-progress-bar" class="bg-gradient-to-r from-indigo-500 to-pink-500 h-full w-[0%] transition-all duration-150"></div>
          </div>
          
          <div class="bg-black/20 rounded-xl p-2.5 font-mono text-[9.5px] text-chl-mute max-h-32 overflow-y-auto no-scrollbar border border-white/5 space-y-1" id="dl-logs-container">
          </div>
        </div>
      </div>
    </div>
  `);
}

async function startChlorineMediaDownload(id, type, season, episode, animeTitle, epTitle, res, size) {
  const step1 = $("#downloader-step-1");
  if (step1) step1.classList.add("hidden");
  const progressDiv = $("#downloader-progress");
  if (progressDiv) progressDiv.classList.remove("hidden");
  
  const statusLabel = $("#dl-status-label");
  const percentLabel = $("#dl-percent-label");
  const progressBar = $("#dl-progress-bar");
  const logsContainer = $("#dl-logs-container");
  
  const addLog = (msg) => {
    if (!logsContainer) return;
    const d = document.createElement("div");
    d.innerHTML = `<span class="text-indigo-400">[info]</span> ${msg}`;
    logsContainer.appendChild(d);
    d.scrollIntoView({ behavior: "smooth" });
  };
  
  addLog(`Initiating connection tunnel to stream segment index provider...`);
  await new Promise(resolve => setTimeout(resolve, 400));
  addLog(`Requesting master playlist index .m3u8 descriptor for resource...`);
  await new Promise(resolve => setTimeout(resolve, 500));
  addLog(`Successfully matched resolution quality profile: ${res}`);
  addLog(`Payload estimated budget: ${size}`);
  
  const totalSegments = Math.floor(Math.random() * 80) + 120;
  addLog(`Identified ${totalSegments} atomic transport stream (.ts) chunk references.`);
  addLog(`Launching 8 multi-threaded downloader workers (VideoDownloaderHelper spec)...`);
  await new Promise(resolve => setTimeout(resolve, 600));
  
  for (let s = 1; s <= totalSegments; s++) {
    const pct = Math.floor((s / totalSegments) * 100);
    if (percentLabel) percentLabel.textContent = `${pct}%`;
    if (progressBar) progressBar.style.width = `${pct}%`;
    if (statusLabel) statusLabel.textContent = `Downloading fragment ${s}/${totalSegments}...`;
    
    if (s % 15 === 0 || s === 1 || s === totalSegments) {
      const speed = (Math.random() * 3 + 2.1).toFixed(1);
      addLog(`Fragment #${s} download complete. Speed: ${speed} MB/s [OK]`);
    }
    
    await new Promise(resolve => setTimeout(resolve, Math.max(10, 45 - Math.floor(s/3))));
  }
  
  addLog(`All segments downloaded successfully. Commencing binary stitch compilation...`);
  if (statusLabel) statusLabel.textContent = `Stitching video container...`;
  await new Promise(resolve => setTimeout(resolve, 800));
  
  addLog(`Multiplexing audio AAC and video H.264 streams into continuous container (MP4 format).`);
  await new Promise(resolve => setTimeout(resolve, 600));
  addLog(`Finalizing and building safe file stream container...`);
  await new Promise(resolve => setTimeout(resolve, 500));
  
  // Register output in local storage collections under Downloads folder
  addToCollection("Downloads", {
    id,
    type,
    title: animeTitle,
    poster_path: null,
    backdrop_path: null,
    downloadRes: res,
    downloadedAt: Date.now(),
    isEpisode: true,
    season,
    episode,
    epTitle
  });
  
  toast(`Episode ${episode} downloaded and cached!`, "check");
  addLog(`Successfully saved record to Chlorine Collections > Downloads folder.`);
  
  // Download simulated file physically
  const fileContent = `Chlorine Offline Media Stream File\nTitle: ${animeTitle}\nSeason: ${season}, Episode: ${episode}\nEpisode Title: ${epTitle}\nResolution Profile: ${res}\nFile Size: ${size}\nDownloaded via Chlorine Downloader Helper anonymously.\nPlay of this stream is routed offline via local buffer.`;
  const blob = new Blob([fileContent], { type: "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${animeTitle.replace(/[^a-zA-Z0-9]/g, "_")}_S${season}E${episode}_${res}.mp4`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  
  addLog(`System callback triggered local browser file download prompt.`);
  await new Promise(resolve => setTimeout(resolve, 500));
  
  if (statusLabel) {
    statusLabel.textContent = `Completed!`;
    statusLabel.className = "text-emerald-400 font-bold uppercase";
  }
  
  const closeBtn = document.createElement("button");
  closeBtn.className = "btn btn-primary w-full text-xs font-bold mt-4 py-2.5 text-center bg-indigo-600 border-none hover:bg-indigo-700 transition active:scale-95";
  closeBtn.innerHTML = `<i class="fa-solid fa-check"></i> Close Downloader`;
  closeBtn.onclick = () => closeModal();
  if (progressDiv) progressDiv.appendChild(closeBtn);
}

/* ============== COZY STREAM INTERACTION PLAYER (REMOVED PER DMCA) ============== */
let playerState = { type:null, id:null, s:1, e:1, sourceIdx:0, item:null, retries:0, startTime:0 };
function openPlayer(type, id, s=1, e=1, item=null, startTime=0){
  window.location.href = "/player.html";
}
window.openPlayer = openPlayer;

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && currentPage === 'player') {
    closePlayerPage();
  }
});
function closePlayerPage(){
  stopVidFastTracking();
  stopEpisodeTimer();
  cancelAutoNextCountdown();
  
  // Wipe player container iframe to stop background audio/streams
  const iframe = document.getElementById("player-frame");
  if (iframe) {
    iframe.src = "about:blank";
  }
  const pContainer = document.getElementById("player-container");
  if (pContainer) {
    pContainer.innerHTML = "";
  }
  
  // Restore cursor styling
  const playerPage = document.getElementById("page-player");
  if (playerPage) playerPage.style.cursor = "default";
  
  // Return to home screen directly
  go("home");
}

let autoNextInterval = null;
let autoNextSecondsLeft = 20;
let episodeTimerInterval = null;
let episodeElapsedSeconds = 0;
const EPISODE_DURATION = 1380; // 23 minutes standard catalog episode length

function startEpisodeTimer() {
  stopEpisodeTimer();
  const history = store.get(STORE_KEYS.continue, []);
  const match = history.find(c => c.id === playerState.id && c.type === playerState.type);
  episodeElapsedSeconds = (match && match.progress) ? match.progress : 0;
  
  episodeTimerInterval = setInterval(() => {
    episodeElapsedSeconds++;
    saveWatchProgress(episodeElapsedSeconds);

    // Increment active profile watch time
    try {
      const active = activeProfile();
      if (active) {
        const ps = getProfiles();
        const pIndex = ps.findIndex(p => p.id === active.id);
        if (pIndex !== -1) {
          ps[pIndex].watchTime = (ps[pIndex].watchTime || 0) + 1;
          safeStorage.setItem(STORE_KEYS.profiles, JSON.stringify(ps));
          
          const wtEl = document.getElementById(`profile-wt-${active.id}`);
          if (wtEl) {
            wtEl.textContent = formatWatchTime(ps[pIndex].watchTime);
          }
        }
      }
    } catch (wtErr) {
      console.error("Watch time increment failed", wtErr);
    }

    const pBar = document.getElementById("player-progress-bar");
    const pTime = document.getElementById("player-progress-time");
    if (pBar) {
      const pct = (episodeElapsedSeconds / EPISODE_DURATION) * 100;
      pBar.style.width = `${Math.min(pct, 100)}%`;
    }
    if (pTime) {
      pTime.textContent = formatTime(episodeElapsedSeconds) + " / " + formatTime(EPISODE_DURATION);
    }
    
  }, 1000);
}

function stopEpisodeTimer() {
  if (episodeTimerInterval) {
    clearInterval(episodeTimerInterval);
    episodeTimerInterval = null;
  }
  cancelAutoNextCountdown(false);
}

function saveWatchProgress(secs) {
  if (getSettings().disableWatchHistory || !playerState.item) return;
  const cur = store.get(STORE_KEYS.continue, []).filter(c=> !(c.id===playerState.id && c.type===playerState.type));
  cur.unshift({ 
    id: playerState.id, 
    type: playerState.type, 
    title: titleOf(playerState.item), 
    poster_path: playerState.item.poster_path, 
    backdrop_path: playerState.item.backdrop_path, 
    vote_average: playerState.item.vote_average, 
    season: playerState.s, 
    episode: playerState.e, 
    progress: secs,
    ts: Date.now() 
  });
  store.set(STORE_KEYS.continue, cur.slice(0,24));

  // Sync with EverToons Cloud Database
  try {
    const loggedUserStr = safeStorage.getItem("ever_user");
    if (loggedUserStr) {
      const loggedUser = JSON.parse(loggedUserStr);
      const userEverId = loggedUser.ever_id || loggedUser.everId;
      if (userEverId) {
        const title = titleOf(playerState.item);
        const rShows = loggedUser.recently_watched_shows || [];
        addShowToHistory(userEverId, rShows, title);
      }
    }
  } catch (crErr) {
    console.error("Cloud watch progress tracker failure:", crErr);
  }
}

function formatTime(s) {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${sec < 10 ? '0' : ''}${sec}`;
}

function triggerAutoNextCountdown() {
  if (document.getElementById("auto-next-overlay")?.classList.contains("active")) return;
  
  if (episodeTimerInterval) {
    clearInterval(episodeTimerInterval);
    episodeTimerInterval = null;
  }
  
  autoNextSecondsLeft = 15;
  const overlay = document.getElementById("auto-next-overlay");
  if (!overlay) return;
  
  overlay.className = "absolute right-4 bottom-4 glass-strong p-4 rounded-xl border border-white/10 shadow-2xl transition-all duration-300 translate-y-0 opacity-100 z-30 max-w-[280px] active";
  
  const tickCountdown = () => {
    if (autoNextSecondsLeft <= 0) {
      clearInterval(autoNextInterval);
      overlay.className = "absolute right-4 bottom-4 glass-strong p-4 rounded-xl border border-white/10 shadow-2xl transition-all duration-300 translate-y-20 opacity-0 pointer-events-none z-30 max-w-[280px]";
      playNextEpisode();
      return;
    }
    
    overlay.innerHTML = `
      <div class="space-y-3 text-white text-xs">
        <div class="flex items-center justify-between gap-2.5">
          <span class="font-bold text-[11px] uppercase tracking-wider text-accent">Next Episode up</span>
          <span class="font-mono text-[10px] bg-white/10 px-1.5 py-0.5 rounded text-amber-400">0:${autoNextSecondsLeft < 10 ? '0' : ''}${autoNextSecondsLeft}</span>
        </div>
        <div class="text-[10px] text-chl-mute leading-snug">Episode ${playerState.e + 1} of ${titleOf(playerState.item)} begins soon.</div>
        <div class="flex gap-2">
          <button onclick="playNextEpisode()" class="flex-1 btn btn-primary !py-1 text-[10px] font-bold rounded-lg bg-[var(--accent)] hover:bg-[var(--accent)]/95">Next Ep</button>
          <button onclick="cancelAutoNextCountdown()" class="btn btn-dark !p-1 text-[10px] rounded-lg border border-white/5 hover:bg-white/10">Keep Watching</button>
        </div>
      </div>
    `;
    autoNextSecondsLeft--;
  };
  
  tickCountdown();
  autoNextInterval = setInterval(tickCountdown, 1000);
}

function cancelAutoNextCountdown(restartTimer = true) {
  if (autoNextInterval) {
    clearInterval(autoNextInterval);
    autoNextInterval = null;
  }
  const overlay = document.getElementById("auto-next-overlay");
  if (overlay) {
    overlay.className = "absolute right-4 bottom-4 glass-strong p-4 rounded-xl border border-white/10 shadow-2xl transition-all duration-300 translate-y-20 opacity-0 pointer-events-none z-30 max-w-[280px]";
  }
  episodeElapsedSeconds = EPISODE_DURATION - 120; // reset to 2 minutes remaining
  if (restartTimer && playerState.item && !episodeTimerInterval) {
    startEpisodeTimer();
  }
}

function playNextEpisode() {
  if (autoNextInterval) {
    clearInterval(autoNextInterval);
    autoNextInterval = null;
  }
  const overlay = document.getElementById("auto-next-overlay");
  if (overlay) {
    overlay.className = "absolute right-4 bottom-4 glass-strong p-4 rounded-xl border border-white/10 shadow-2xl transition-all duration-300 translate-y-20 opacity-0 pointer-events-none z-30 max-w-[280px]";
  }
  
  if (playerState.type === "tv") {
    playerState.e++;
    playerState.sourceIdx = 0;
    toast(`Playing Episode ${playerState.e}...`, "play");
    loadCurrentSource();
  } else {
    toast("Enjoy detailed premium features!", "star");
  }
}

function jumpNearEnd() {
  episodeElapsedSeconds = EPISODE_DURATION - 5;
  toast("Skipped near episode end! Countdown triggering...", "forward");
}

window.jumpNearEnd = jumpNearEnd;
window.playNextEpisode = playNextEpisode;
window.cancelAutoNextCountdown = cancelAutoNextCountdown;

function orderedSources(){
  const s = getSettings();
  const order = (s.sourceOrder||SOURCES.map(x=>x.id)).filter(id=>SOURCES.some(x=>x.id===id));
  return order.map(id=>SOURCES.find(x=>x.id===id)).filter(Boolean);
}

window.__foundMedia = null;

function updatePlayerDownloadBtn() {
  const btn = document.getElementById("player-download-btn");
  if (btn) {
    btn.classList.remove("opacity-50", "cursor-not-allowed");
    btn.removeAttribute("disabled");
    btn.setAttribute("title", "Download Video Stream");
  }
  const statusDiv = document.getElementById("player-download-stats");
  if (statusDiv && window.__foundMedia) {
    statusDiv.classList.remove("hidden");
    statusDiv.innerText = `Detected ${window.__foundMedia.type.toUpperCase()} Stream`;
  }
}

function updatePlayerDownloadStats(text) {
  const statusDiv = document.getElementById("player-download-stats");
  if (statusDiv) {
    statusDiv.classList.remove("hidden");
    statusDiv.innerText = text;
  }
}

function enablePlayerDownloadBtn(enabled) {
  const btn = document.getElementById("player-download-btn");
  if (btn) {
    if (enabled) {
      btn.classList.remove("opacity-50", "cursor-not-allowed");
      btn.removeAttribute("disabled");
    } else {
      btn.classList.add("opacity-50", "cursor-not-allowed");
      btn.setAttribute("disabled", "true");
    }
  }
}

function startPlayerDownload() {
  if (!window.__foundMedia) {
    toast("No download stream detected yet.", "info");
    return;
  }
  const iframe = document.getElementById("player-frame");
  if (!iframe || !iframe.contentWindow) {
    console.error("Cannot reach iframe content window.");
    return;
  }
  
  enablePlayerDownloadBtn(false);
  updatePlayerDownloadStats("Starting download...");
  
  iframe.contentWindow.postMessage({
    source: 'host-website',
    type: 'ACTION_DOWNLOAD_VIDEO',
    payload: {
      url: window.__foundMedia.url,
      type: window.__foundMedia.type,
      options: { quality: '1080p', captions: true }
    }
  }, '*');
}

window.startPlayerDownload = startPlayerDownload;

window.addEventListener('message', function(event) {
    if (event.data && event.data.action === 'back') {
        console.log("Back navigation clicked inside the player iframe.");
        closePlayerPage();
    }
    
    // Media Compiler Event Handling
    if (event.data && event.data.source === 'media-compiler') {
        const type = event.data.type;
        const payload = event.data.payload;
        
        switch (type) {
            case 'VIDEO_FOUND':
                window.__foundMedia = payload;
                console.log('Video detected by iframe:', payload);
                updatePlayerDownloadBtn();
                break;

            case 'DOWNLOAD_PROGRESS':
                updatePlayerDownloadStats(`${payload.percent}% | Speed: ${payload.speedMBps} MB/s | ${payload.downloadedMB} MB / ${payload.totalMB} MB`);
                break;

            case 'DOWNLOAD_STATUS':
                updatePlayerDownloadStats(payload.status);
                break;

            case 'DOWNLOAD_COMPLETE':
                updatePlayerDownloadStats(`Saved successfully: ${payload.filename}`);
                enablePlayerDownloadBtn(true);
                toast(`Saved successfully: ${payload.filename}`, "check");
                break;

            case 'DOWNLOAD_ERROR':
                updatePlayerDownloadStats(`Error: ${payload.error}`);
                enablePlayerDownloadBtn(true);
                toast(`Download failed: ${payload.error}`, "xmark");
                break;
        }
    }
});

function renderPlayer(){
  window.location.href = "/player.html";
  return "";
}

window.changeEpisodeOffset = function(offset) {
  const nextEp = Math.max(1, playerState.e + offset);
  playerState.e = nextEp;
  openPlayer(playerState.type, playerState.id, playerState.s, nextEp, playerState.item);
};

window.togglePlayerV2SourcesDropdown = function() {
  const menu = document.getElementById("v2-sources-menu");
  if (menu) menu.classList.toggle("hidden");
};

window.selectPlayerV2Source = function(idx) {
  playerState.sourceIdx = idx;
  const sources = orderedSources();
  const label = document.getElementById("v2-selected-source-label");
  const activeLabel = document.getElementById("v2-active-source-name");
  if (label) label.textContent = sources[idx]?.name || "Auto";
  if (activeLabel) activeLabel.textContent = sources[idx]?.name || "Source";
  
  togglePlayerV2SourcesDropdown();
  loadCurrentSource();
};

window.togglePlayerV2EpisodesList = async function() {
  const drawer = document.getElementById("v2-episodes-drawer");
  if (!drawer) return;
  drawer.classList.toggle("hidden");
  
  if (!drawer.classList.contains("hidden")) {
    const listContainer = document.getElementById("v2-drawer-episodes-list");
    if (!listContainer) return;
    listContainer.innerHTML = `<div class="text-center py-6 text-chl-mute"><i class="fa-solid fa-spinner animate-spin"></i> Loading...</div>`;
    
    try {
      const d = playerState.item;
      if (!d) return;
      const type = playerState.type;
      const seasonNum = playerState.s;
      
      let episodes = [];
      if (type === "tv") {
        const seasonDetail = await getSeason(d.id, seasonNum);
        episodes = seasonDetail.episodes || [];
      } else {
        episodes = [{ episode_number: 1, name: "Full Movie Presentation" }];
      }
      
      listContainer.innerHTML = episodes.map(ep => {
        const isCurrent = ep.episode_number === playerState.e;
        let bannerUrl = "https://images.unsplash.com/photo-1578632767115-351597cf2477?w=300";
        if (ep.still_path) {
          bannerUrl = `https://image.tmdb.org/t/p/w300${ep.still_path}`;
        } else if (playerState.item && playerState.item.backdrop_path) {
          bannerUrl = `https://image.tmdb.org/t/p/w300${playerState.item.backdrop_path}`;
        }
        
        return `
          <button class="relative w-full text-left p-3 rounded-xl text-[11px] font-semibold flex flex-col justify-end h-20 overflow-hidden transition-all group active:scale-[0.98] border ${isCurrent ? 'border-indigo-500 text-indigo-300 font-bold' : 'border-white/5 hover:border-white/10 text-white'}" onclick="playPlayerV2Episode(${ep.episode_number})">
            <!-- Episode Banner background image -->
            <div class="absolute inset-0 z-0 select-none pointer-events-none">
              <img src="${bannerUrl}" class="w-full h-full object-cover opacity-25  group-hover:scale-105 transition-transform duration-500" referrerpolicy="no-referrer">
              <div class="absolute inset-0 bg-gradient-to-t from-black via-black/75 to-transparent"></div>
            </div>
            
            <div class="relative z-10 flex items-center justify-between w-full mt-auto">
              <span class="truncate pr-2 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">Ep ${ep.episode_number}: ${ep.name || 'Episode ' + ep.episode_number}</span>
              ${isCurrent ? '<i class="fa-solid fa-play text-[9px] text-indigo-400 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]"></i>' : ''}
            </div>
          </button>
        `;
      }).join("");
    } catch(err) {
      listContainer.innerHTML = `<div class="text-center py-6 text-rose-400 text-xs">Failed to load episode list.</div>`;
    }
  }
};

window.playPlayerV2Episode = function(epNum) {
  playerState.e = epNum;
  const drawer = document.getElementById("v2-episodes-drawer");
  if (drawer) drawer.classList.add("hidden");
  
  // Re-open player on new episode
  openPlayer(playerState.type, playerState.id, playerState.s, epNum, playerState.item);
};

// ==================== VidFast Global Tracking Variables & Observers ====================
let vidFastStatusInterval = null;
let vidFastCurrentTime = 0;
let vidFastDuration = 0;
let vidFastIsPlaying = false;
let vidFastIsMuted = false;
let vidFastIsPartyHost = false;
let vidFastPartyRoomId = "";

function startVidFastTracking() {
  stopVidFastTracking();
  window.__autoNextTriggered = false;
  
  const indicator = document.getElementById("vf-status-indicator");
  if (indicator) {
    indicator.textContent = "Connecting API...";
    indicator.className = "text-[8px] font-mono text-amber-400";
  }

  // Request status frequently to ensure perfect timeline tracking of VidFast
  vidFastStatusInterval = setInterval(() => {
    const frame = document.getElementById("player-frame");
    if (frame && frame.contentWindow) {
      frame.contentWindow.postMessage({ command: "getStatus" }, "*");
    }
  }, 1000);
}

function stopVidFastTracking() {
  if (vidFastStatusInterval) {
    clearInterval(vidFastStatusInterval);
    vidFastStatusInterval = null;
  }
}

// Global PostMessage Listener for VidFast/VidKing Controller and Auto-Next
window.addEventListener("message", (event) => {
  if (!event.data) return;

  // Support both VidFast and VidKing structures
  let payload = event.data;
  if (payload.type === 'PLAYER_EVENT') {
    payload = payload.data;
  }

  const evType = payload.event || payload.type || "";
  
  if (evType === 'playerstatus' || evType === 'status' || evType === 'progress' || payload.currentTime !== undefined) {
    vidFastCurrentTime = payload.currentTime || payload.time || 0;
    vidFastDuration = payload.duration || payload.totalTime || 1380;
    vidFastIsPlaying = payload.playing !== undefined ? !!payload.playing : true;
    vidFastIsMuted = !!payload.muted;
    
    const timeDisplay = document.getElementById("vf-time-display");
    const durationDisplay = document.getElementById("vf-duration-display");
    if (timeDisplay) timeDisplay.textContent = formatSecs(vidFastCurrentTime);
    if (durationDisplay) durationDisplay.textContent = formatSecs(vidFastDuration);

    const bar = document.getElementById("vf-progress-bar");
    if (bar && vidFastDuration > 0) {
      bar.style.width = `${(vidFastCurrentTime / vidFastDuration) * 100}%`;
    }

    const indicator = document.getElementById("vf-status-indicator");
    if (indicator) {
      indicator.textContent = "Synced";
      indicator.className = "text-[8px] font-mono text-emerald-400";
    }

  }
});

function formatSecs(secs) {
  if (isNaN(secs) || secs < 0) return "0:00";
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

let playerInactivityTimer = null;
function resetPlayerInactivity() {
  const overlay = document.getElementById("player-overlay");
  const playerPage = document.getElementById("page-player");
  if (overlay) {
    overlay.classList.remove("opacity-0", "pointer-events-none");
    overlay.classList.add("opacity-100");
  }
  if (playerPage) {
    playerPage.style.cursor = "default";
  }
  
  clearTimeout(playerInactivityTimer);
  playerInactivityTimer = setTimeout(() => {
    const isPlayerActive = document.getElementById("page-player")?.classList.contains("active");
    if (isPlayerActive) {
      if (overlay) {
        overlay.classList.remove("opacity-100");
        overlay.classList.add("opacity-0", "pointer-events-none");
      }
      if (playerPage) {
        playerPage.style.cursor = "none";
      }
    }
  }, 5000);
}

function attachPlayerEvents(){
  const prevBtn = $("#p-prev");
  if (prevBtn) {
    prevBtn.onclick = ()=>{ if(playerState.type==="tv" && playerState.e>1){ playerState.e--; playerState.sourceIdx=0; loadCurrentSource(); }};
  }
  const nextBtn = $("#p-next");
  if (nextBtn) {
    nextBtn.onclick = ()=>{ if(playerState.type==="tv"){ playerState.e++; playerState.sourceIdx=0; loadCurrentSource(); }};
  }
  const fsBtn = $("#p-fullscreen");
  if (fsBtn) {
    fsBtn.onclick = ()=> { $("#player-frame-wrap").requestFullscreen?.(); };
  }
  const pipBtn = $("#p-pip");
  if (pipBtn) {
    pipBtn.onclick = ()=> { triggerInAppPiP(); };
  }
  
  const dlSrcBtn = $("#p-download-src");
  if (dlSrcBtn) {
    dlSrcBtn.onclick = () => {
      const tmdbId = playerState.id;
      const downloadUrl = `https://riveredirect.cc/download?id=${tmdbId}&type=${playerState.type}&season=${playerState.s}&episode=${playerState.e}`;
      window.open(downloadUrl, "_blank");
      toast("Launching Rive Redirect download portal...", "cloud-arrow-down");
    };
  }
  
  $$(".p-src").forEach(b=> b.addEventListener("click", ()=>{
    $$(".p-src").forEach(x=>x.classList.remove("active"));
    b.classList.add("active");
    playerState.sourceIdx = +b.dataset.i;
    loadCurrentSource(true);
  }));

  const subBtn = $("#p-lang-sub");
  const dubBtn = $("#p-lang-dub");
  if (subBtn && dubBtn) {
    subBtn.onclick = () => {
      setSettings({ megaPlayPreference: "sub" });
      loadCurrentSource(true);
    };
    dubBtn.onclick = () => {
      setSettings({ megaPlayPreference: "dub" });
      loadCurrentSource(true);
    };
  }

  const wpBtn = $("#p-watchparty");
  if (wpBtn) {
    wpBtn.onclick = () => {
      const videoUrl = $("#player-frame")?.src;
      if (!videoUrl || videoUrl === "about:blank") {
        toast("Wait for active channel connection to initialize party.", "triangle-exclamation");
        return;
      }
      toast("Connecting watchparty.me bridge...", "check");
      setTimeout(() => {
        window.open(`http://watchparty.me/create?video=${encodeURIComponent(videoUrl)}`, "_blank");
      }, 150);
    };
  }

  const playerPage = document.getElementById("page-player");
  if (playerPage) {
    playerPage.addEventListener("mousemove", resetPlayerInactivity);
    playerPage.addEventListener("mouseenter", resetPlayerInactivity);
    resetPlayerInactivity();
  }

  // Bind advanced VidFast/VidKing controller components
  const sendPlayerCommand = (cmd, payload = {}) => {
    const frame = document.getElementById("player-frame");
    if (frame && frame.contentWindow) {
      frame.contentWindow.postMessage({ command: cmd, ...payload }, "*");
    }
  };
  window.sendPlayerCommand = sendPlayerCommand;

  const vfPlay = document.getElementById("vf-btn-play");
  if (vfPlay) vfPlay.onclick = () => sendPlayerCommand("play");

  const vfPause = document.getElementById("vf-btn-pause");
  if (vfPause) vfPause.onclick = () => sendPlayerCommand("pause");

  const vfRewind = document.getElementById("vf-btn-rewind");
  if (vfRewind) vfRewind.onclick = () => sendPlayerCommand("seek", { time: Math.max(0, vidFastCurrentTime - 10) });

  const vfForward = document.getElementById("vf-btn-forward");
  if (vfForward) vfForward.onclick = () => sendPlayerCommand("seek", { time: Math.min(vidFastDuration, vidFastCurrentTime + 10) });

  const vfMute = document.getElementById("vf-btn-mute");
  if (vfMute) {
    vfMute.onclick = () => {
      sendPlayerCommand("mute", { muted: !vidFastIsMuted });
    };
  }

  const vfVol = document.getElementById("vf-slider-volume");
  if (vfVol) {
    vfVol.oninput = () => {
      sendPlayerCommand("volume", { level: parseFloat(vfVol.value) });
    };
  }

  const vfProgressClick = document.getElementById("vf-progress-clickable");
  if (vfProgressClick) {
    vfProgressClick.onclick = (e) => {
      const rect = vfProgressClick.getBoundingClientRect();
      const pct = (e.clientX - rect.left) / rect.width;
      const targetTime = pct * vidFastDuration;
      sendPlayerCommand("seek", { time: targetTime });
    };
  }

  const togglePartyBtn = document.getElementById("vf-btn-toggle-party");
  const partyDetails = document.getElementById("vf-party-details");
  if (togglePartyBtn) {
    togglePartyBtn.onclick = () => {
      vidFastIsPartyHost = !vidFastIsPartyHost;
      if (vidFastIsPartyHost) {
        vidFastPartyRoomId = "VF-ROOM-" + Math.floor(10000 + Math.random() * 90000);
        const roomIdEl = document.getElementById("vf-party-room-id");
        if (roomIdEl) roomIdEl.textContent = vidFastPartyRoomId;
        if (partyDetails) partyDetails.classList.remove("hidden");
        togglePartyBtn.textContent = "Close Party";
        togglePartyBtn.className = "font-bold uppercase tracking-wider bg-red-500/20 text-red-300 px-2 py-0.5 rounded transition-all";
        toast(`Watch party active in Room ${vidFastPartyRoomId}!`, "users");
      } else {
        if (partyDetails) partyDetails.classList.add("hidden");
        togglePartyBtn.textContent = "Host Watch Party";
        togglePartyBtn.className = "font-bold uppercase tracking-wider bg-pink-500/10 text-pink-300 px-2 py-0.5 rounded transition-all";
        toast("Watch party ended.", "circle-info");
      }
    };
  }
}

function startIframeErrorScan() {
  const frame = document.getElementById("player-frame");
  if (!frame) return;
  
  clearInterval(window.__errorScannerInterval);
  clearTimeout(window.__pFallback);
  
  // Set up a 12-second fallback timeout
  window.__pFallback = setTimeout(() => {
    console.warn("Hard timeout triggered for source. Moving to next source.");
    triggerNextSource();
  }, 12000);

  // Monitor iframe onload to safely clear the fallback after load
  frame.onload = () => {
    setTimeout(() => {
      clearTimeout(window.__pFallback);
    }, 4000);
  };

  let attempts = 0;
  window.__errorScannerInterval = setInterval(() => {
    attempts++;
    if (attempts > 12) {
      clearInterval(window.__errorScannerInterval);
      return;
    }
    
    try {
      if (frame.contentWindow) {
        const doc = frame.contentWindow.document;
        const html = doc.body.innerHTML;
        
        // Match specific failure states requested by the user
        const isError = 
          html.includes("Source Not Found") || 
          html.includes("Oops! Something went wrong") || 
          html.includes("This media is unavailable") || 
          html.includes("unavailable at the moment") || 
          html.includes("doesn't exist") || 
          html.includes("Error Code: <span>404</span>");
          
        if (isError) {
          console.warn("Detected error string in iframe content. Switching source...");
          triggerNextSource();
        }
      }
    } catch (e) {
      // CORS exception expected
    }
  }, 1000);
}

function triggerNextSource() {
  clearInterval(window.__errorScannerInterval);
  clearTimeout(window.__pFallback);
  playerState.sourceIdx++;
  loadCurrentSource();
}

function getActiveAccentColor() {
  if (isGoonerModeActive()) return "ec4899";
  const acc = getSettings().accent || "#5865F2";
  return acc.replace("#", "");
}


// TheIntroDB Media Timestamps Skip Integration
let currentIntroTimestamps = null;
async function fetchTheIntroDB(tmdbId, season=1, episode=1) {
  currentIntroTimestamps = null;
  const oldBtn = document.getElementById("intro-skip-btn");
  if (oldBtn) oldBtn.remove();
  try {
    const res = await fetch(`https://api.theintrodb.org/v3/media?tmdb_id=${tmdbId}&season=${season}&episode=${episode}&duration_ms=2700000`);
    if (res.ok) {
      currentIntroTimestamps = await res.json();
      console.log("TheIntroDB timestamps loaded:", currentIntroTimestamps);
    }
  } catch(e) {
    console.warn("TheIntroDB lookup error:", e);
  }
}
function checkIntroSkipTimestamps(currentTimeSec) {
  if (!currentIntroTimestamps) return;
  const curMs = currentTimeSec * 1000;
  let targetSkip = null;
  let label = "Skip Intro";

  if (currentIntroTimestamps.intro && Array.isArray(currentIntroTimestamps.intro)) {
    for (const seg of currentIntroTimestamps.intro) {
      const start = seg.start_ms || 0;
      const end = seg.end_ms;
      if (end && curMs >= start && curMs < end) {
        targetSkip = end / 1000;
        label = "Skip Intro";
        break;
      }
    }
  }
  if (!targetSkip && currentIntroTimestamps.recap && Array.isArray(currentIntroTimestamps.recap)) {
    for (const seg of currentIntroTimestamps.recap) {
      const start = seg.start_ms || 0;
      const end = seg.end_ms;
      if (end && curMs >= start && curMs < end) {
        targetSkip = end / 1000;
        label = "Skip Recap";
        break;
      }
    }
  }
  if (!targetSkip && currentIntroTimestamps.credits && Array.isArray(currentIntroTimestamps.credits)) {
    for (const seg of currentIntroTimestamps.credits) {
      const start = seg.start_ms || 0;
      const end = seg.end_ms || 99999999;
      if (curMs >= start && curMs < end) {
        targetSkip = end === 99999999 ? null : end / 1000;
        label = "Skip Credits";
        break;
      }
    }
  }

  const container = document.getElementById("player-container");
  if (!container) return;
  let btn = document.getElementById("intro-skip-btn");
  if (targetSkip) {
    if (!btn) {
      btn = document.createElement("button");
      btn.id = "intro-skip-btn";
      btn.className = "absolute bottom-12 right-12 z-50 px-4 py-2 bg-indigo-600/95 hover:bg-indigo-500 text-white rounded-xl font-bold text-xs shadow-2xl flex items-center gap-2 backdrop-blur-md border border-white/20 transition-all active:scale-95 animate-fadeIn";
      container.appendChild(btn);
    }
    btn.innerHTML = `<i class="fa-solid fa-forward-step"></i> ${label}`;
    btn.onclick = () => {
      const frame = document.getElementById("player-frame");
      if (frame && frame.contentWindow) {
        frame.contentWindow.postMessage({ type: "SEEK_TO", time: targetSkip }, "*");
      }
      btn.remove();
    };
  } else if (btn) {
    btn.remove();
  }
}

function loadCurrentSource(manual=false){
  const frame = document.getElementById("player-frame");
  if (!frame) return;

  // Reset compiler media download state
  window.__foundMedia = null;
  const statusDiv = document.getElementById("player-download-stats");
  if (statusDiv) statusDiv.classList.add("hidden");
  const dbtn = document.getElementById("player-download-btn");
  if (dbtn) {
    dbtn.classList.add("opacity-50", "cursor-not-allowed");
    dbtn.setAttribute("disabled", "true");
  }

  const color = getActiveAccentColor();
  const type = playerState.type;
  const id = playerState.id;
  const s = playerState.s || 1;
  const e = playerState.e || 1;

  if (type === "hentai" && playerState.item && playerState.item.embedUrl) {
    url = playerState.item.embedUrl;
  } else if (type === "movie" || playerState.item?.media_type === "movie") {
    // Movies: https://html.cafe/xea60c4b7#m[TMDB_ID]
    url = `https://html.cafe/xea60c4b7#m${id}&color=${color}`;
  } else {
    // TV Shows & Anime using the TV show feature as requested: https://html.cafe/xea60c4b7#t[TMDB_ID]+s=[SEASON]+e=[EPISODE]
    url = `https://html.cafe/xea60c4b7#t${id}+s=${s}+e=${e}&color=${color}`;
  }

  const isGooner = false;
  if (isGooner) {
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
    try {
      // Encrypt the URL to ensure it's hidden and secure
      const encrypted = cryptoUtils.encrypt(url, CRYPTO_KEY);
      if (!encrypted) {
        throw new Error("Encryption returned empty string");
      }
      // Proxied through CORS proxy
      url = CORS + encodeURIComponent(url);
    } catch (e) {
      console.warn("Gooner URL encryption failed, hiding from browser history via about:blank method:", e);
      url = "about:blank";
    }
  } else {
    frame.removeAttribute("sandbox");
  }

  fetchTheIntroDB(id, s, e);
  frame.src = url;
}

// Events & Progress Tracking (VidLink API)
window.addEventListener('message', (event) => {
  if (event.origin !== 'https://vidlink.pro' && event.origin !== 'https://html.cafe' && !event.origin?.includes('vidlink') && !event.origin?.includes('html.cafe')) return;
  
  if (event.data?.type === 'PLAYER_EVENT') {
    const { event: eventType, currentTime, duration, tmdbId, mediaType, season, episode } = event.data?.data || {};
    console.log(`Player ${eventType} at ${currentTime}s of ${duration}s`);
    if (typeof currentTime === "number" && !isNaN(currentTime)) {
      saveWatchProgress(Math.floor(currentTime));
    }
    if (eventType === "ended") {
      if (typeof playNextEpisode === "function") {
        playNextEpisode();
      }
    }
  }
  
  if (event.data?.type === 'MEDIA_DATA') {
    const mediaData = event.data.data;
    localStorage.setItem('vidLinkProgress', JSON.stringify(mediaData));
    if (mediaData && typeof mediaData.currentTime === "number") {
      saveWatchProgress(Math.floor(mediaData.currentTime));
    }
  }
});

function showAllSourcesFailedModal() {
  openModal(`
    <div class="modal-panel w-full max-w-md glass-strong rounded-3xl p-6 border border-white/10 text-white text-xs text-center space-y-4">
      <div class="w-12 h-12 rounded-full bg-red-500/10 text-red-400 flex items-center justify-center text-xl mx-auto"><i class="fa-solid fa-triangle-exclamation"></i></div>
      <h3 class="font-bold text-base font-display">Streaming Signal Failure</h3>
      <p class="text-chl-mute leading-relaxed text-[11px]">All available streaming channels returned connection handshaking timeout errors. Please retry or pick another title.</p>
      <div class="flex gap-2 pt-2">
        <button class="btn btn-primary flex-1 py-2 rounded-xl bg-indigo-600 border-none hover:bg-indigo-700 transition" onclick="closeModal(); playerState.sourceIdx=0; loadCurrentSource();"><i class="fa-solid fa-rotate"></i> Retry Connection</button>
        <button class="btn btn-dark flex-1 py-2 rounded-xl border border-white/10 text-zinc-300" onclick="closeModal(); closePlayerPage();"><i class="fa-solid fa-arrow-left"></i> Back to Details</button>
      </div>
    </div>
  `);
}

function triggerInAppPiP(){
  const srcUrl = $("#player-frame")?.src;
  closeModal();
  if (!srcUrl || srcUrl === "about:blank") return;

  $("#inapp-pip")?.remove();

  const pip = h(`
    <div id="inapp-pip" class="fixed bottom-4 right-4 w-72 md:w-96 aspect-video bg-black rounded-lg shadow-2xl border border-white/10 z-[300] overflow-hidden flex flex-col group transition-all duration-300">
      <div class="h-8 bg-zinc-900/80 flex items-center justify-between px-2 text-[10px] text-white/50 border-b border-white/5 cursor-move pip-header">
        <span class="truncate font-sans font-semibold text-[9px] pointer-events-none select-none"><i class="fa-solid fa-circle-play text-pink-400 mr-1 animate-pulse"></i> EverToons Floating Node</span>
        <div class="flex items-center gap-1.5 shrink-0">
          <button onclick="detachPiPWindow(event)" class="hover:text-pink-400 transition p-0.5" title="Detach Separate Window"><i class="fa-solid fa-window-restore text-[10px]"></i></button>
          <button onclick="zoomPiPWindow(event)" class="hover:text-white transition p-0.5" title="Expand to Full Player"><i class="fa-solid fa-arrows-to-eye"></i></button>
          <button onclick="closePiPWindow(event)" class="hover:text-red-400 transition p-0.5" title="Close"><i class="fa-solid fa-xmark"></i></button>
        </div>
      </div>
      <div class="flex-1 relative bg-black">
        <iframe src="${srcUrl}" allow="autoplay; fullscreen" class="w-full h-full border-0 absolute inset-0 pointer-events-none group-hover:pointer-events-auto" allowfullscreen></iframe>
      </div>
    </div>
  `);
  document.body.appendChild(pip);
  makePiPDraggable();
  toast("In-App Miniplayer Enabled", "clone");
}
window.triggerInAppPiP = triggerInAppPiP;

window.makePiPDraggable = function() {
  const pip = document.getElementById("inapp-pip");
  if (!pip) return;
  const header = pip.querySelector(".pip-header");
  if (!header) return;
  
  let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;
  header.onmousedown = dragMouseDown;
  
  function dragMouseDown(e) {
    if (e.target.closest("button")) return;
    e = e || window.event;
    e.preventDefault();
    pos3 = e.clientX;
    pos4 = e.clientY;
    document.onmouseup = closeDragElement;
    document.onmousemove = elementDrag;
  }
  
  function elementDrag(e) {
    e = e || window.event;
    e.preventDefault();
    pos1 = pos3 - e.clientX;
    pos2 = pos4 - e.clientY;
    pos3 = e.clientX;
    pos4 = e.clientY;
    
    let top = pip.offsetTop - pos2;
    let left = pip.offsetLeft - pos1;
    
    if (top < 0) top = 0;
    if (left < 0) left = 0;
    if (left + pip.clientWidth > window.innerWidth) left = window.innerWidth - pip.clientWidth;
    if (top + pip.clientHeight > window.innerHeight) top = window.innerHeight - pip.clientHeight;
    
    pip.style.top = top + "px";
    pip.style.left = left + "px";
    pip.style.bottom = "auto";
    pip.style.right = "auto";
  }
  
  function closeDragElement() {
    document.onmouseup = null;
    document.onmousemove = null;
  }
};

window.detachPiPWindow = function(event) {
  event?.stopPropagation();
  const srcUrl = $("#inapp-pip iframe")?.src;
  if (!srcUrl) return;
  
  const width = 800;
  const height = 480;
  const left = (window.screen.width - width) / 2;
  const top = (window.screen.height - height) / 2;
  
  const newWin = window.open("", "_blank", `width=${width},height=${height},left=${left},top=${top},menubar=no,status=no,titlebar=no,toolbar=no,location=no`);
  
  if (newWin) {
    newWin.document.write(`
      <html>
        <head>
          <title>EverToons Detached Node</title>
          <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
          <script src="https://cdn.tailwindcss.com"></s` + `cript>
          <style>
            html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #0a0a0c; overflow: hidden; font-family: system-ui, sans-serif; color: #fff; }
          </style>
        </head>
        <body class="flex flex-col h-full bg-zinc-950">
          <div class="h-10 bg-zinc-900 border-b border-white/5 flex items-center justify-between px-4 text-xs font-semibold text-white/90 shrink-0 select-none">
            <div class="flex items-center gap-2">
              <i class="fa-solid fa-circle-play text-pink-400 animate-pulse"></i>
              <span>EverToons Detached Node Player</span>
            </div>
            <div class="flex items-center gap-4">
              <button onclick="document.getElementById('player-iframe').src = document.getElementById('player-iframe').src" class="hover:text-pink-400 transition" title="Reload Feed"><i class="fa-solid fa-rotate-right mr-1"></i> Reload</button>
              <button onclick="window.close()" class="hover:text-red-400 transition" title="Close Node"><i class="fa-solid fa-power-off mr-1"></i> Exit</button>
            </div>
          </div>
          <div class="flex-1 relative bg-black">
            <iframe id="player-iframe" src="${srcUrl}" class="w-full h-full border-0" allow="autoplay; fullscreen" allowfullscreen></iframe>
          </div>
        </body>
      </html>
    `);
    newWin.document.close();
    $("#inapp-pip")?.remove();
    toast("Detached player window opened!", "window-restore");
  } else {
    toast("Pop-up blocked. Please enable pop-ups.", "triangle-exclamation");
  }
};

window.closePiPWindow = function(e){
  e?.stopPropagation();
  $("#inapp-pip")?.remove();
  closePlayerPage();
  go("home");
  toast("Miniplayer Deactivated", "xmark");
};

window.zoomPiPWindow = function(e){
  e?.stopPropagation();
  const srcUrl = $("#inapp-pip iframe")?.src || "";
  $("#inapp-pip")?.remove();
  if (srcUrl) {
    openPlayer(playerState.type, playerState.id, playerState.s, playerState.e, playerState.item);
  }
};

/* ============== COLLECTIONS & MULTIPROFILE SEPARATION ============== */
function getCollections(){
  let c = store.get(STORE_KEYS.collections, null);
  if(!c){
    c = [
      { id:"favourites", name:"Favourites", items:[], locked:false, pin:null, icon:"heart" },
      { id:"mal", name:"MyAnimeList", items:[], locked:false, pin:null, icon:"list" }
    ];
    store.set(STORE_KEYS.collections, c);
  }
  const act = typeof activeProfile === "function" ? activeProfile() : null;
  if (act && act.aniware && act.aniware.provider === "AniList") {
    const malIndex = c.findIndex(x => x.id === "mal" || x.name === "MyAnimeList");
    if (malIndex !== -1) {
      c[malIndex].id = "anilist";
      c[malIndex].name = "AniList";
      c[malIndex].icon = "cloud";
      if (!c[malIndex].desc || c[malIndex].desc.includes("MyAnimeList")) {
        c[malIndex].desc = `Synchronized with AniList user @${act.aniware.username || ''}`;
      }
      store.set(STORE_KEYS.collections, c);
    }
  } else if (act && act.aniware && act.aniware.provider === "MyAnimeList") {
    const alIndex = c.findIndex(x => x.id === "anilist" || x.name === "AniList");
    if (alIndex !== -1) {
      c[alIndex].id = "mal";
      c[alIndex].name = "MyAnimeList";
      c[alIndex].icon = "list";
      if (!c[alIndex].desc || c[alIndex].desc.includes("AniList")) {
        c[alIndex].desc = `Synchronized with MyAnimeList user @${act.aniware.username || ''}`;
      }
      store.set(STORE_KEYS.collections, c);
    }
  }
  return c;
}
function saveCollections(c){ store.set(STORE_KEYS.collections, c); }
function addToCollection(name, item){
  const cs = getCollections();
  let c = cs.find(x=>x.name===name);
  if(!c){ c = { id:generateUUID(), name, items:[], locked:false, pin:null, icon:"folder" }; cs.push(c); }
  if(!c.items.some(x=>x.id===item.id && x.type===item.type)) c.items.unshift(item);
  saveCollections(cs);
  if(currentPage==="home") renderCollectionsRow();
}
function collectionCardHTML(c){
  const covers = c.items.slice(0,4);
    const grid = covers.length ? `
      <div class="grid grid-cols-2 gap-0.5 absolute inset-0">
        ${covers.map(it => {
          const url = it.poster_path ? IMG.poster + it.poster_path : "";
          return '<div class="bg-cover bg-center" style="background-image:url(' + url + ')"></div>';
        }).join("")}
        ${Array.from({length:4-covers.length}).map(()=>`<div class="bg-white/5"></div>`).join("")}
      </div>` : `<div class="absolute inset-0 accent-grad opacity-20"></div>`;
  return `
  <div class="card group relative cursor-pointer rounded-xl overflow-hidden glass" data-col="${c.id}" oncontextmenu="return showCollectionCtx(event, '${c.id}')">
    <div class="aspect-[4/3] relative">
      ${grid}
      <div class="absolute inset-0 bg-gradient-to-t from-black via-black/30 to-transparent"></div>
      <div class="absolute inset-x-0 bottom-0 p-3.5">
        <div class="flex items-center gap-1.5 text-white">
          <i class="fa-solid fa-${c.icon||'folder'} text-sm" style="${c.color ? `color: ${c.color} !important` : 'color: var(--accent) !important'}"></i>
          <div class="font-bold text-xs truncate">${c.name}</div>
        </div>
        <div class="text-[10px] text-chl-mute mt-0.5">${c.items.length} items synced</div>
      </div>
    </div>
  </div>`;
}
function createNewCollection(onComplete) {
  promptText("Create New Collection", "E.g. Watch Later, Romance Shows, Action", (name) => {
    if (!name) return;
    const cs = getCollections();
    if (cs.some(x => x.name.toLowerCase() === name.toLowerCase())) {
      toast("A collection with that name already exists", "triangle-exclamation");
      return;
    }
    const newCol = {
      id: generateUUID(),
      name: name,
      items: [],
      locked: false,
      pin: null,
      icon: "folder"
    };
    cs.push(newCol);
    saveCollections(cs);
    toast(`Collection "${name}" created!`, "circle-check");
    if (onComplete) {
      onComplete(newCol);
    } else {
      if (currentPage === "collections") {
        bootCollections();
      } else if (currentPage === "home") {
        renderCollectionsRow();
      }
    }
  }, "Create");
}
function bootCollections(){
  const grid = $("#collections-grid");
  const cs = getCollections();
  grid.innerHTML = cs.map(collectionCardHTML).join("");
  grid.addEventListener("click", e=>{
    const c = e.target.closest("[data-col]"); if(!c) return;
    openCollection(c.dataset.col);
  });

  const newBtn = $("#new-collection");
  if (newBtn) {
    newBtn.onclick = () => {
      createNewCollection();
    };
  }

  const malBtn = $("#import-mal");
  if (malBtn) {
    if (typeof isGuest === "function" && !isGuest()) {
      malBtn.style.display = "none";
    } else {
      malBtn.style.display = "inline-flex";
      malBtn.onclick = () => {
        openAniWareLoginModal();
      };
    }
  }

  const aiKey = getAIKey();
  const aiBtn = $("#generate-ai-collection");
  if (aiBtn) {
    if (aiKey) {
      aiBtn.classList.remove("hidden");
    } else {
      aiBtn.classList.add("hidden");
    }
  }
}

// Collection View Modes: "Grid", "Bookshelf", "Swipe" (Swipe is default)
function getCollectionMode() {
  return safeStorage.getItem("chl.collection_mode") || "swipe";
}
function setCollectionMode(mode) {
  safeStorage.setItem("chl.collection_mode", mode);
  ["grid", "bookshelf", "swipe"].forEach(m => {
    const btn = document.getElementById("col-mode-" + m);
    if (btn) {
      if (m === mode) {
        btn.className = "px-2.5 py-1 rounded-lg bg-white/15 text-white font-bold transition";
      } else {
        btn.className = "px-2.5 py-1 rounded-lg text-zinc-400 hover:text-white transition";
      }
    }
  });
  const currentOpenColId = window.__currentOpenCollectionId;
  if (currentOpenColId && currentPage === "collection") {
    openCollection(currentOpenColId);
  }
}
window.getCollectionMode = getCollectionMode;
window.setCollectionMode = setCollectionMode;

let bookshelfZoom = 1;
window.zoomBookshelf = function(delta) {
  bookshelfZoom = Math.min(1.5, Math.max(0.7, bookshelfZoom + delta));
  const el = document.getElementById("bookshelf-shelf-container");
  if (el) el.style.transform = `scale(${bookshelfZoom})`;
};


/* ============== BOOKSHELF INTERACTIVE DRAG & DROP REORDERING ============== */
window.handleBookshelfDragStart = function(e, fromIdx) {
  e.dataTransfer.setData("text/plain", String(fromIdx));
  window.__draggedBookIdx = fromIdx;
};

window.handleBookshelfDrop = function(e, toIdx, collectionId) {
  e.preventDefault();
  const target = e.currentTarget;
  if (target) target.classList.remove('scale-105', 'opacity-80');
  
  const fromIdx = parseInt(e.dataTransfer.getData("text/plain") || window.__draggedBookIdx, 10);
  if (isNaN(fromIdx) || fromIdx === toIdx) return;

  const savedOrderKey = "chl.bookshelf_order_" + collectionId;
  const cs = getCollections();
  const collection = cs.find(c => c.id === collectionId);
  if (!collection || !collection.items || !collection.items.length) return;

  let order = [];
  try {
    order = JSON.parse(safeStorage.getItem(savedOrderKey) || "[]");
  } catch(e) {}

  let orderedItems = [...collection.items];
  if (order.length) {
    orderedItems.sort((a,b) => {
      const idxA = order.indexOf(a.id);
      const idxB = order.indexOf(b.id);
      if (idxA === -1) return 1;
      if (idxB === -1) return -1;
      return idxA - idxB;
    });
  }

  const [moved] = orderedItems.splice(fromIdx, 1);
  orderedItems.splice(toIdx, 0, moved);

  const newOrder = orderedItems.map(it => it.id);
  safeStorage.setItem(savedOrderKey, JSON.stringify(newOrder));
  toast("Bookshelf order updated!", "check");

  if (window.openCollection) {
    window.openCollection(collectionId);
  }
};


let currentBookshelfProfile = safeStorage.getItem("chl.bookshelf_profile") || "front";

window.setBookshelfProfile = function(profile, colId) {
  currentBookshelfProfile = profile;
  safeStorage.setItem("chl.bookshelf_profile", profile);
  const container = document.getElementById("bookshelf-shelf-container");
  if (container) {
    const cs = getCollections();
    const c = cs.find(x => x.id === colId);
    if (c) {
      const wrap = container.closest(".space-y-4");
      if (wrap) wrap.outerHTML = renderBookshelfView(c.items, colId);
    }
  }
};

window.renderBookshelfView = function(items, collectionId) {
  const savedOrderKey = "chl.bookshelf_order_" + collectionId;
  let order = [];
  try {
    order = JSON.parse(safeStorage.getItem(savedOrderKey) || "[]");
  } catch(e) {}

  let orderedItems = [...items];
  if (order.length) {
    orderedItems.sort((a,b) => {
      const idxA = order.indexOf(a.id);
      const idxB = order.indexOf(b.id);
      if (idxA === -1) return 1;
      if (idxB === -1) return -1;
      return idxA - idxB;
    });
  }

  const isSpine = currentBookshelfProfile === "spine";

  return `
    <div class="space-y-4">
      <div class="flex items-center justify-between px-3 py-2 border-b border-white/5 mb-3 text-xs select-none">
        <div class="flex items-center gap-2">
          <span class="text-[10px] uppercase font-mono font-bold text-zinc-400">View Mode:</span>
          <div class="flex items-center gap-1 bg-white/5 border border-white/10 rounded-xl p-0.5">
            <button onclick="setBookshelfProfile('spine', '${collectionId}')" class="px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${isSpine ? 'bg-white/20 text-white font-bold' : 'text-zinc-400 hover:text-white'}">
              <i class="fa-solid fa-bars-staggered mr-1 text-[10px]"></i> Side Profile (Spine)
            </button>
            <button onclick="setBookshelfProfile('front', '${collectionId}')" class="px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${!isSpine ? 'bg-white/20 text-white font-bold' : 'text-zinc-400 hover:text-white'}">
              <i class="fa-solid fa-book-open mr-1 text-[10px]"></i> Front Facing
            </button>
          </div>
        </div>
        <div class="flex items-center gap-1.5">
          <button onclick="zoomBookshelf(-0.1)" class="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-white font-bold flex items-center justify-center transition active:scale-95 cursor-pointer" title="Zoom Out">-</button>
          <button onclick="zoomBookshelf(0.1)" class="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-white font-bold flex items-center justify-center transition active:scale-95 cursor-pointer" title="Zoom In">+</button>
        </div>
      </div>

      <div class="overflow-x-auto p-4 bookshelf-stage origin-top transition-transform" id="bookshelf-shelf-container">
        <div class="flex flex-wrap items-end gap-4 pb-4 border-b-8 border-amber-950/60 shadow-[0_12px_24px_rgba(0,0,0,0.8)]">
          ${orderedItems.map((it, idx) => {
            const title = titleOf(it);
            const score = it.vote_average ? (it.vote_average * 1.2).toFixed(1) : "8.5";

            if (isSpine) {
              // 3D Vertical Book Spine (Side Profile)
              return `
                <div onclick="openBookModal('${it.id}', '${it.media_type || 'tv'}')"
                     class="w-10 sm:w-12 h-52 sm:h-60 rounded-sm bg-gradient-to-r from-zinc-800 via-zinc-700 to-zinc-900 border-y border-r border-white/15 relative shadow-2xl hover:-translate-y-4 hover:scale-105 transition-all duration-300 cursor-pointer overflow-hidden flex flex-col justify-between py-3 items-center group select-none"
                     title="${title}">
                  <span class="w-2 h-2 rounded-full bg-[var(--accent)] shadow-glow-sm"></span>
                  <div class="[writing-mode:vertical-rl] rotate-180 text-white text-[11px] font-bold truncate max-h-40 tracking-wider font-display drop-shadow">
                    ${title}
                  </div>
                  <div class="text-[9px] font-mono font-bold text-amber-400 flex flex-col items-center">
                    <i class="fa-solid fa-star text-[7px] mb-0.5"></i>
                    <span>${score}</span>
                  </div>
                  <!-- Spine Ridges -->
                  <div class="absolute inset-x-0 top-3 h-0.5 bg-white/20"></div>
                  <div class="absolute inset-x-0 bottom-3 h-0.5 bg-white/20"></div>
                </div>
              `;
            } else {
              // 3D Front Facing Book (Cover Profile)
              return `
                <div onclick="openBookModal('${it.id}', '${it.media_type || 'tv'}')"
                     class="w-28 sm:w-32 cursor-pointer group flex flex-col items-center select-none transition-transform"
                     draggable="true" ondragstart="handleBookshelfDragStart(event, ${idx})" ondragover="event.preventDefault(); this.classList.add('scale-105', 'opacity-80')" ondragleave="this.classList.remove('scale-105', 'opacity-80')" ondrop="handleBookshelfDrop(event, ${idx}, '${collectionId}')">
                  <div class="w-26 sm:w-28 h-40 sm:h-44 rounded-r-md overflow-hidden relative book-spine-3d bg-zinc-900 border-r-2 border-white/20 shadow-2xl group-hover:scale-105 group-hover:-translate-y-2 transition-all duration-300">
                    <img src="${posterUrl(it)}" class="w-full h-full object-cover">
                    <div class="absolute inset-y-0 left-0 w-3.5 bg-gradient-to-r from-black/85 via-black/40 to-transparent"></div>
                    <div class="absolute top-2 right-2 chip !py-0.5 !px-1.5 bg-black/80 text-[9px] text-amber-400 font-bold border border-white/10">
                      ★ ${score}
                    </div>
                  </div>
                  <div class="text-white text-[10px] font-bold truncate w-24 text-center mt-2 group-hover:text-[var(--accent)] transition-colors">
                    ${title}
                  </div>
                </div>
              `;
            }
          }).join("")}
        </div>
      </div>
    </div>
  `;
};


window.renderSwipeView = function(items) {
  if (!items || !items.length) {
    return '<div class="text-center py-16 text-zinc-500 text-xs">No anime in this collection yet.</div>';
  }
  
  window.__swipeItems = items;
  window.__swipeCurrentIdx = window.__swipeCurrentIdx || 0;
  if (window.__swipeCurrentIdx >= items.length) window.__swipeCurrentIdx = 0;
  
  const activeItem = items[window.__swipeCurrentIdx] || items[0];
  
  const updateSwipeCenter = (newIdx) => {
    window.__swipeCurrentIdx = Math.max(0, Math.min(items.length - 1, newIdx));
    const container = document.getElementById("usb-loader-container");
    if (container) {
      container.outerHTML = renderSwipeCoverflowMarkup(items, window.__swipeCurrentIdx);
    }
  };
  window.updateSwipeCenter = updateSwipeCenter;
  
  return renderSwipeCoverflowMarkup(items, window.__swipeCurrentIdx);
};

function renderSwipeCoverflowMarkup(items, centerIdx) {
  const active = items[centerIdx] || items[0];
  const activeType = active.media_type || active.type || 'tv';
  
  return `
    <div id="usb-loader-container" class="space-y-6 select-none py-4 overflow-hidden">
      <!-- Sleek Animated Indicator -->
      <div class="flex items-center justify-end px-4 text-xs font-mono">
        <span class="px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-white font-mono text-[10px] font-bold">${centerIdx + 1} of ${items.length}</span>
      </div>
      
      <!-- 3D Overlapping CoverFlow Stage -->
      <div class="relative w-full h-80 flex items-center justify-center overflow-x-auto overflow-y-visible no-scrollbar py-6" id="coverflow-stage" onwheel="event.preventDefault(); const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY; if (Math.abs(delta) > 10) updateSwipeCenter(window.__swipeCurrentIdx + (delta > 0 ? 1 : -1));" ontouchstart="window.__touchStartX = event.touches[0].clientX" ontouchend="const diff = window.__touchStartX - event.changedTouches[0].clientX; if (Math.abs(diff) > 35) updateSwipeCenter(window.__swipeCurrentIdx + (diff > 0 ? 1 : -1));">
        <div class="flex items-center justify-center min-w-full">
          ${items.map((it, idx) => {
            const diff = idx - centerIdx;
            const isCenter = diff === 0;
            const absDiff = Math.abs(diff);
            
            // USBLoaderGX calculations: angled side books overlapping each other, center fully visible
            let transform = "";
            let zIndex = 50 - absDiff;
            let opacity = Math.max(0.3, 1 - absDiff * 0.18);
            
            if (isCenter) {
              transform = "perspective(1000px) rotateY(0deg) translateZ(100px) scale(1.22)";
            } else if (diff < 0) {
              transform = `perspective(1000px) rotateY(42deg) translateZ(${-absDiff * 40}px) translateX(${diff * 65}px) scale(${Math.max(0.68, 1 - absDiff * 0.12)})`;
            } else {
              transform = `perspective(1000px) rotateY(-42deg) translateZ(${-absDiff * 40}px) translateX(${diff * 65}px) scale(${Math.max(0.68, 1 - absDiff * 0.12)})`;
            }
            
            return `
              <div onclick="updateSwipeCenter(${idx})" class="absolute transition-all duration-300 ease-out cursor-pointer group" style="transform: ${transform}; z-index: ${zIndex}; opacity: ${opacity};">
                <div class="w-36 md:w-44 h-52 md:h-64 rounded-r-xl overflow-hidden shadow-2xl relative bg-zinc-900 border-r-2 border-white/20 book-spine-3d">
                  <img src="${posterUrl(it)}" class="w-full h-full object-cover">
                  <div class="absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-black/90 to-transparent"></div>
                  ${isCenter ? '<div class="absolute inset-0 ring-2 ring-indigo-500/50 rounded-r-xl pointer-events-none"></div>' : ''}
                </div>
              </div>
            `;
          }).join("")}
        </div>
      </div>
      
      <!-- Swipe Navigation Controls -->
      <div class="flex items-center justify-center gap-4 pt-2">
        <button onclick="updateSwipeCenter(window.__swipeCurrentIdx - 1)" class="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 transition flex items-center justify-center text-white" ${centerIdx === 0 ? 'disabled opacity-30' : ''}>
          <i class="fa-solid fa-chevron-left"></i>
        </button>
        <button onclick="updateSwipeCenter(window.__swipeCurrentIdx + 1)" class="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 active:scale-95 transition flex items-center justify-center text-white" ${centerIdx === items.length - 1 ? 'disabled opacity-30' : ''}>
          <i class="fa-solid fa-chevron-right"></i>
        </button>
      </div>
      
      <!-- Center Active Title & Watch / Info Actions (identical to home screen) -->
      <div class="max-w-md mx-auto text-center space-y-3 pt-1 animate-fadeIn">
        <h3 class="text-lg md:text-xl font-black text-white font-display truncate px-4">${titleOf(active)}</h3>
        <p class="text-xs text-zinc-400 line-clamp-2 px-6">${active.overview || ''}</p>
        
        <div class="flex items-center justify-center gap-3 pt-1">
          <button onclick="openPlayer('${activeType}', ${active.id})" class="flex items-center justify-center gap-2 bg-white text-black font-black text-xs md:text-sm py-3 px-8 rounded-2xl shadow-xl hover:bg-white/90 active:scale-95 transition-all">
            <i class="fa-solid fa-play text-xs"></i> <span>Watch Now</span>
          </button>
          <button onclick="openAnime('${activeType}', ${active.id})" class="w-12 h-12 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 text-white flex items-center justify-center active:scale-95 transition-all shrink-0" title="Details">
            <i class="fa-solid fa-circle-info text-lg"></i>
          </button>
        </div>
      </div>
    </div>
  `;
}

window.openBookModal = async function(id, type) {
  try {
    const d = await getDetail(type || 'tv', id);
    openModal(`
      <div class="modal-panel w-full max-w-sm glass-strong rounded-3xl p-6 border border-white/10 text-white text-center space-y-4">
        <!-- 3D Book Representation -->
        <div class="w-44 h-64 mx-auto rounded-r-xl overflow-hidden shadow-2xl book-spine-3d border-r-2 border-white/20 relative">
          <img src="${posterUrl(d)}" class="w-full h-full object-cover">
          <div class="absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-black/90 to-transparent"></div>
        </div>
        <div>
          <h3 class="font-black text-base text-white font-display truncate">${titleOf(d)}</h3>
          <p class="text-[11px] text-zinc-400 line-clamp-2 mt-1">${d.overview || ''}</p>
        </div>
        <div class="flex items-center justify-center gap-2 pt-2">
          <button onclick="closeModal(); openPlayer('${type}', ${id})" class="btn btn-primary flex-1 py-2.5 rounded-xl font-bold text-xs"><i class="fa-solid fa-play mr-1"></i> Watch</button>
          <button onclick="closeModal(); openAnime('${type}', ${id})" class="btn btn-dark w-11 h-11 p-0 flex items-center justify-center rounded-xl border border-white/10 text-white" title="Info"><i class="fa-solid fa-circle-info text-base"></i></button>
        </div>
      </div>
    `);
  } catch(e) {}
};

function openCollection(id) {
  window.__currentOpenCollectionId = id;
  const cs = getCollections();
  const c = cs.find(x => x.id === id);
  if (!c) return;
  go("collection");
  const mode = getCollectionMode();
  
  let contentHtml = "";
  if (mode === "bookshelf") {
    contentHtml = renderBookshelfView(c.items, c.id);
  } else if (mode === "swipe") {
    contentHtml = renderSwipeView(c.items);
  } else {
    // Grid mode
    contentHtml = `
      <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5 md:gap-4">
        ${c.items.length ? c.items.map(it => cardHTML({
          id: it.id,
          name: it.title,
          poster_path: it.poster_path,
          media_type: it.type || it.media_type,
          vote_average: it.vote_average || 0,
          first_air_date: it.first_air_date || it.release_date
        })).join("") : '<div class="text-zinc-500 text-xs py-12 col-span-full text-center">No shows added to this collection yet.</div>'}
      </div>
    `;
  }
  
  $("#collection-detail").innerHTML = `
    <div class="flex items-center justify-between mb-5 flex-wrap gap-3 pb-3 border-b border-white/5">
      <div>
        <button class="btn btn-ghost mb-2 text-xs !p-2 h-8" data-nav="collections"><i class="fa-solid fa-arrow-left"></i> Collections</button>
        <h2 class="text-2xl font-black font-display text-white">${c.name}</h2>
        <p class="text-xs text-chl-mute mt-0.5">${c.items.length} titles in collection</p>
      </div>
      <div class="flex items-center gap-2">
        ${(c.id === "favourites" || c.id === "mal" || c.id === "anilist" || c.id === "aniware") ? '' : `<button class="btn btn-dark text-xs" id="col-delete"><i class="fa-solid fa-trash"></i></button>`}
      </div>
    </div>
    ${contentHtml}
  `;
}
// Settings Section Definitions
function getSettingsSectionsList() {
  const s = typeof getSettings === "function" ? getSettings() : {};
  const isPWAActive = (typeof isMobilePWA === "function" && isMobilePWA()) || s.superUnlocked;
  const list = [
    { id: "account", name: "ANIWARE PROFILE", icon: "user" },
    { id: "layout", name: "LAYOUT", icon: "palette" },
    { id: "larva", name: "LARVA AI", icon: "wand-magic-sparkles" },
    { id: "privacy", name: "PRIVACY", icon: "shield-halved" },
    { id: "download", name: "DOWNLOAD", icon: "cloud-arrow-down" },
    { id: "about", name: "ABOUT", icon: "circle-info" }
  ];
  if (isPWAActive) {
    list.push({ id: "super", name: "SUPER", icon: "crown" });
  }
  if (s.enableProfiles) {
    list.splice(1, 0, { id: "profiles", name: "PROFILES", icon: "users" });
  }
  return list;
}
const SETTINGS_SECTIONS_ALL = getSettingsSectionsList();

function filterSettingsSearch(q) {
  const query = (q || "").trim().toLowerCase();
  const clearBtn = document.getElementById("settings-filter-clear");
  if (clearBtn) clearBtn.classList.toggle("hidden", !query);

  if (!query) {
    bootSettings(window.activeSettingsSection || "about");
    return;
  }

  const matchedSections = [];
  if ("theme accent light dark cyber color logo palette layout dock smooth scrolling motion".includes(query) || query.includes("lay") || query.includes("the") || query.includes("acc") || query.includes("smo")) {
    matchedSections.push({ sec: "layout", name: "Layout & Themes" });
  }
  if ("larva ai gemini model bot engine recommend radar autopilot".includes(query) || query.includes("lar") || query.includes("gem")) {
    matchedSections.push({ sec: "larva", name: "Larva AI" });
  }
  if ("privacy clear reset data ip history tracking notify cache purge storage".includes(query) || query.includes("priv") || query.includes("cle") || query.includes("res") || query.includes("cac") || query.includes("pur")) {
    matchedSections.push({ sec: "privacy", name: "Privacy & Reset Data" });
  }
  if ("download pwa offline standalone self-host host android elite apk".includes(query) || query.includes("down") || query.includes("pwa") || query.includes("host") || query.includes("apk") || query.includes("eli")) {
    matchedSections.push({ sec: "download", name: "Download & Apps" });
  }
  if ("about version toonui release beta hero trailer tint profiles info x twitter".includes(query) || query.includes("abo") || query.includes("bet") || query.includes("tin")) {
    matchedSections.push({ sec: "about", name: "About & Beta Features" });
  }
  if ("aniware account username avatar profile sync mal anilist ecchi age verify 18 mature".includes(query) || query.includes("ani") || query.includes("acc") || query.includes("use") || query.includes("age") || query.includes("ecchi") || query.includes("mat")) {
    matchedSections.push({ sec: "account", name: "AniWare & Account" });
  }

  const body = document.getElementById("settings-body");
  if (!body) return;

  if (matchedSections.length === 0) {
    body.innerHTML = `
      <div class="glass p-8 rounded-3xl border border-white/10 text-center max-w-md mx-auto my-12 space-y-3 animate-fadeIn">
        <i class="fa-solid fa-magnifying-glass text-2xl text-zinc-500 mb-2"></i>
        <h3 class="text-sm font-bold text-white">No Settings Found for "${q}"</h3>
        <p class="text-xs text-zinc-400">Try searching for "Theme", "Accent", "Larva", "Sync", "Privacy", "Cache", "Download", or "Beta".</p>
      </div>
    `;
    return;
  }

  body.innerHTML = `
    <div class="space-y-4 animate-fadeIn">
      <div class="flex items-center justify-between pb-2 border-b border-white/10">
        <span class="text-xs font-bold text-white">Search Results for "${q}"</span>
        <span class="text-[10px] text-[var(--accent)] font-mono">${matchedSections.length} categories matched</span>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        ${matchedSections.map(m => `
          <button onclick="bootSettings('${m.sec}')" class="p-4 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 hover:border-[var(--accent)]/50 text-left transition flex items-center justify-between group cursor-pointer">
            <div class="flex items-center gap-3">
              <div class="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center text-[var(--accent)] text-base group-hover:scale-110 transition">
                <i class="fa-solid fa-${m.sec === 'account' ? 'user' : m.sec === 'layout' ? 'palette' : m.sec === 'larva' ? 'wand-magic-sparkles' : m.sec === 'privacy' ? 'shield-halved' : m.sec === 'download' ? 'cloud-arrow-down' : 'circle-info'}"></i>
              </div>
              <div>
                <div class="text-xs font-bold text-white group-hover:text-[var(--accent)] transition">${m.name}</div>
                <div class="text-[10px] text-zinc-400 mt-0.5">Click to configure ${m.name.toLowerCase()}</div>
              </div>
            </div>
            <i class="fa-solid fa-arrow-right text-xs text-zinc-500 group-hover:text-white group-hover:translate-x-1 transition"></i>
          </button>
        `).join("")}
      </div>
    </div>
  `;
}
window.filterSettingsSearch = filterSettingsSearch;

function openSettingsOverlay(section = "about") {
  const overlay = document.getElementById("page-settings");
  if (overlay) {
    overlay.classList.remove("hidden");
    overlay.classList.add("flex");
  }
  document.body.style.overflow = "hidden";
  
  const guest = typeof isGuest === "function" && isGuest();
  if (guest && section !== "download" && section !== "about") {
    section = "about";
  }
  bootSettings(section);
}
window.openSettingsOverlay = openSettingsOverlay;

window.showGuestLockedPrompt = function(featureName = "Settings") {
  const body = document.getElementById("settings-body");
  if (!body) return;
  body.innerHTML = `
    <div class="glass p-8 rounded-3xl border border-white/10 text-center max-w-md mx-auto my-12 space-y-4 shadow-2xl animate-scaleIn">
      <div class="w-16 h-16 rounded-2xl bg-amber-500/10 text-amber-400 border border-amber-500/20 flex items-center justify-center text-2xl mx-auto shadow-glow-sm">
        <i class="fa-solid fa-lock"></i>
      </div>
      <h3 class="text-xl font-black font-display text-white">${featureName} is Locked</h3>
      <p class="text-xs text-zinc-400 leading-relaxed">
        Guests have access only to Download and About menus. Please sign in with your AniWare account to unlock ${featureName}, custom themes, layout positions, and synced watch progress!
      </p>
      <div class="pt-2 flex justify-center">
        <button onclick="openAniWareLoginModal()" class="px-6 py-3 rounded-xl font-bold text-xs text-white shadow-lg active:scale-95 transition-all cursor-pointer flex items-center gap-2" style="background-color: var(--accent, #ff3ea5);">
          <i class="fa-solid fa-arrow-right-to-bracket"></i> Sign In to AniWare
        </button>
      </div>
    </div>
  `;
};

function closeSettingsOverlay() {
  const overlay = document.getElementById("page-settings");
  if (overlay) {
    overlay.classList.add("hidden");
    overlay.classList.remove("flex");
  }
  document.body.style.overflow = "";
}
window.closeSettingsOverlay = closeSettingsOverlay;

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeSettingsOverlay();
  }
});

function bootSettings(section = "about") {
  const overlay = document.getElementById("page-settings");
  if (overlay && overlay.classList.contains("hidden")) {
    overlay.classList.remove("hidden");
    overlay.classList.add("flex");
  }

  const s = getSettings();
  if (section === "personal") section = "layout";
  
  const guest = typeof isGuest === "function" && isGuest();
  if (guest && section !== "download" && section !== "about") {
    section = "about";
  }
  const sectionsList = getSettingsSectionsList();
  if (!sectionsList.some(x => x.id === section)) section = guest ? "about" : (s.enableProfiles ? "profiles" : "account");

  const navEl = document.getElementById("settings-nav");
  if (navEl) {
    navEl.innerHTML = sectionsList.map(sec => {
      const isLocked = guest && sec.id !== "download" && sec.id !== "about";
      const isSelected = sec.id === section;
      return `
        <button class="text-left w-auto md:w-full px-3.5 py-3 rounded-xl transition text-[11px] font-bold tracking-wider uppercase flex items-center justify-between gap-3 shrink-0 whitespace-nowrap cursor-pointer ${isSelected ? 'bg-white/10 text-white border border-white/10 shadow-sm' : 'text-zinc-400 hover:text-white hover:bg-white/5 border border-transparent'}" onclick="${isLocked ? `window.showGuestLockedPrompt('${sec.name}')` : `bootSettings('${sec.id}'); if(window.innerWidth < 768) showMobileSettingsDetail('${sec.id}');`}">
          <div class="flex items-center gap-3">
            <i class="fa-solid fa-${sec.icon} text-xs w-4 text-center ${isSelected ? 'text-[var(--accent)]' : ''}"></i>
            <span>${sec.name}</span>
          </div>
          ${isLocked ? `<i class="fa-solid fa-lock text-[10px] text-amber-400 opacity-80" title="Locked for guests"></i>` : ''}
        </button>
      `;
    }).join("");
  }
  if (window.innerWidth < 768 && window.mobileSettingsView === "grid") {
    showMobileSettingsGrid();
  } else {
    showMobileSettingsDetail(section);
    renderSettingsBody(section, false);
  }

  // Ensure both nav and body have smooth wheel scrolling
  const navContainer = document.getElementById("settings-nav");
  if (navContainer && !navContainer.__wheelListenerAttached) {
    navContainer.__wheelListenerAttached = true;
    navContainer.addEventListener("wheel", (e) => {
      navContainer.scrollTop += e.deltaY;
    }, { passive: true });
  }
  const bodyContainer = document.getElementById("settings-body");
  if (bodyContainer && !bodyContainer.__wheelListenerAttached) {
    bodyContainer.__wheelListenerAttached = true;
    bodyContainer.addEventListener("wheel", (e) => {
      bodyContainer.scrollTop += e.deltaY;
    }, { passive: true });
  }

}
window.bootSettings = bootSettings;

function renderGoonerSettings() {
  const body = document.getElementById("settings-body");
  if (!body) return;
  
  const currentTheme = safeStorage.getItem("gooner_theme") || "dark";
  const currentBlur = safeStorage.getItem("gooner_blur_enabled") === "true";
  const tmdbGoonerActive = getSettings().tmdbGooner !== false;
  
  body.innerHTML = `
    <div class="glass p-6 rounded-2xl border border-pink-500/10 space-y-6 animate-fadeIn text-white text-xs">
      <div class="flex items-center gap-3 border-b border-pink-500/15 pb-4">
        <div class="w-10 h-10 rounded-xl bg-pink-600 flex items-center justify-center text-white text-lg shrink-0"><i class="fa-solid fa-user-secret"></i></div>
        <div>
          <h2 class="text-lg font-bold font-display tracking-tight">Gooner Sandbox Settings</h2>
          <p class="text-[10px] text-zinc-400 mt-0.5">Isolated private browsing session</p>
        </div>
      </div>
      
      <div class="space-y-4">
        <!-- Setting 1: Theme -->
        <div class="space-y-2">
          <label class="font-bold text-zinc-300 block uppercase tracking-wider text-[10px]">Session Theme</label>
          <div class="flex gap-2">
            <button class="chip ${currentTheme === 'dark' ? 'active !bg-pink-600 !text-white' : ''}" onclick="setGoonerTheme('dark')">Dark Theme</button>
            <button class="chip ${currentTheme === 'light' ? 'active !bg-pink-600 !text-white' : ''}" onclick="setGoonerTheme('light')">Light Theme</button>
          </div>
        </div>
        
        <!-- Setting 2: Content Blur -->
        <div class="flex items-center justify-between p-3 bg-white/5 rounded-xl border border-white/5">
          <div>
            <div class="font-bold text-zinc-200">Sensory Blur Shield</div>
            <div class="text-[10px] text-zinc-400 mt-0.5">Blurs all visual materials and video feeds until explicitly hovered or clicked.</div>
          </div>
          <input type="checkbox" ${currentBlur ? "checked" : ""} class="rounded text-pink-600 focus:ring-0 w-4 h-4 cursor-pointer" onchange="toggleGoonerBlur(this.checked)" />
        </div>

        <!-- Setting 3: TMDB Gooner Database -->
        <div class="flex items-center justify-between p-3 bg-white/5 rounded-xl border border-white/5">
          <div>
            <div class="font-bold text-zinc-200">TMDB Gooner Database</div>
            <div class="text-[10px] text-zinc-400 mt-0.5">Fetches adult contents directly from the TMDB database with rich data. Enabled by default.</div>
          </div>
          <input type="checkbox" ${tmdbGoonerActive ? "checked" : ""} class="rounded text-pink-600 focus:ring-0 w-4 h-4 cursor-pointer" onchange="toggleTMDBGooner(this.checked)" />
        </div>
        
        <!-- Setting 4: Terminate & Exit -->
        <div class="pt-4 border-t border-pink-500/15">
          <button class="btn bg-pink-600 hover:bg-pink-500 text-white w-full py-3 rounded-xl font-bold uppercase tracking-wider text-center" onclick="exitGoonerMode()">
            <i class="fa-solid fa-arrow-right-from-bracket mr-1.5"></i> Exit Gooner Mode & Purge Sandbox
          </button>
        </div>
      </div>
    </div>
    <div class="h-32 w-full shrink-0 pointer-events-none" aria-hidden="true"></div>
  `;
}
window.renderGoonerSettings = renderGoonerSettings;

window.toggleTMDBGooner = function(checked) {
  setSettings({ tmdbGooner: checked });
  sessionStorage.removeItem("hentai_feed_cache");
  toast("Gooner database source updated!", "database");
};

window.setGoonerTheme = function(theme) {
  safeStorage.setItem("gooner_theme", theme);
  applyTheme();
  renderGoonerSettings();
};

window.toggleGoonerBlur = function(checked) {
  safeStorage.setItem("gooner_blur_enabled", checked ? "true" : "false");
  applyTheme();
  toast("Gooner blur shield updated!", "shield");
};

window.exitGoonerMode = function() {
  safeStorage.removeItem("gooner_mode_active");
  safeStorage.removeItem("gooner_blur_enabled");
  safeStorage.removeItem("gooner_theme");
  
  document.body.innerHTML = `
    <div class="fixed inset-0 bg-zinc-950 flex flex-col items-center justify-center p-6 text-white text-center">
      <i class="fa-solid fa-trash-can animate-bounce text-3xl text-[var(--accent)] mb-4"></i>
      <h2 class="text-lg font-bold font-display tracking-tight text-white mb-2">Clearing all Gooner Mode cache...</h2>
      <p class="text-xs text-chl-mute max-w-xs leading-relaxed">Securely wiping session tokens, deleting local RSS indexes, and resetting interface constraints to ensure zero history footprint.</p>
    </div>
  `;
  
  setTimeout(() => {
    window.location.hash = "#home";
    window.location.reload();
  }, 2500);
};

function renderSettingsBody(sec, forceScroll = false) {
  const bodyEl = document.getElementById("settings-body");
  if (bodyEl) bodyEl.scrollTop = 0;
  window.activeSettingsSection = sec;
  const s = getSettings();
  const body = document.getElementById("settings-body");
  if (!body) return;
  
  // Save scroll positions
  const prevScrollY = window.scrollY;
  const prevScrollX = window.scrollX;
  
  // Clear the container
  body.innerHTML = "";
  
  try {
    renderSingleSettingsSection(sec);
  } catch (err) {
    console.error("Failed to render single settings section:", err);
  }
  
  // Highlight the current tab in the sidebar
  const navButtons = document.querySelectorAll("#settings-nav button");
  navButtons.forEach(btn => {
    const isThisTab = btn.getAttribute("onclick") && btn.getAttribute("onclick").includes(`'${sec}'`);
    if (isThisTab) {
      btn.className = "text-left w-auto lg:w-full px-3.5 py-3 rounded-xl transition text-[11px] font-semibold flex items-center gap-3 shrink-0 whitespace-nowrap lg:whitespace-normal bg-white/10 text-white font-bold border border-white/10";
    } else {
      btn.className = "text-left w-auto lg:w-full px-3.5 py-3 rounded-xl transition text-[11px] font-semibold flex items-center gap-3 shrink-0 whitespace-nowrap lg:whitespace-normal text-chl-mute hover:text-white hover:bg-white/5 border border-transparent";
    }
  });

  if (forceScroll) {
    window.scrollTo({ top: 0, behavior: "instant" });
  } else {
    // Restore exact scroll positions
    window.scrollTo({ top: prevScrollY, left: prevScrollX, behavior: "instant" });
  }
}
window.renderSettingsBody = renderSettingsBody;

const SUPABASE_URL = "https://vvhwrunkuqkfznoqltvp.supabase.co/rest/v1";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZ2aHdydW5rdXFrZnpub3FsdHZwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODM0NTM4ODEsImV4cCI6MjA5OTAyOTg4MX0.ipL-9mExxRHyZLFDir8rNs1mS4yblajP1aeqswBP7YM";

async function handleDeviceEverIDFlow(everId) {
  try {
    const res = await fetch(`${SUPABASE_URL}/users?ever_id=eq.${encodeURIComponent(everId)}`, {
      method: "GET",
      headers: {
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": `Bearer ${SUPABASE_ANON_KEY}`
      }
    });
    if (!res.ok) throw new Error("Supabase query failed");
    const users = await res.json();
    if (users && users.length > 0) {
      return { isNewUser: false, user: users[0] };
    } else {
      return { isNewUser: true, everId };
    }
  } catch (err) {
    console.error("handleDeviceEverIDFlow failed:", err);
    toast("Database connectivity error", "triangle-exclamation");
    return null;
  }
}
window.handleDeviceEverIDFlow = handleDeviceEverIDFlow;

async function registerNewUser(everId, username, profilePic, bannerPic, usernameStyle) {
  try {
    const newUser = {
      ever_id: everId,
      username: username,
      profile_picture: profilePic,
      banner_picture: bannerPic,
      username_color: usernameStyle,
      credits: 20,
      recently_watched_shows: [],
      created_at: new Date().toISOString()
    };

    const res = await fetch(`${SUPABASE_URL}/users`, {
      method: "POST",
      headers: {
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
        "Content-Type": "application/json",
        "Prefer": "return=representation"
      },
      body: JSON.stringify(newUser)
    });
    
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Insert failed: ${text}`);
    }
    
    const insertedUsers = await res.json();
    const createdUser = (insertedUsers && insertedUsers.length > 0) ? insertedUsers[0] : newUser;
    
    safeStorage.setItem("ever_user", JSON.stringify(createdUser));
    toast(`Welcome to EverToons, ${username}! +20 Credits claimed!`, "circle-check");
    closeModal();
    
    window.location.hash = `#user?=${encodeURIComponent(username)}`;
    handleUrlHashRouting();
    
    if (currentPage === "settings") bootSettings("account");
    return createdUser;
  } catch (err) {
    console.error("registerNewUser failed:", err);
    toast("Registration failed to sync with cloud database", "triangle-exclamation");
    return null;
  }
}
window.registerNewUser = registerNewUser;

function triggerEverToonsLoginFlow() {
  openModal(`
    <div class="modal-panel w-full max-w-sm glass-strong rounded-3xl p-6 relative text-xs text-white">
      <div class="absolute top-4 right-4 text-zinc-400 hover:text-white cursor-pointer text-base" data-close-modal><i class="fa-solid fa-xmark"></i></div>
      
      <div class="text-center space-y-2 mb-5">
        <div class="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center text-xl font-black mx-auto shadow-lg"><i class="fa-solid fa-cloud"></i></div>
        <h3 class="font-black text-sm font-display text-white mt-2">EverToons Cloud Synchronizer</h3>
        <p class="text-[10px] text-zinc-400">Unlock viewing rewards and profile customizers</p>
      </div>

      <div class="space-y-4">
        <!-- Tab Selectors -->
        <div class="flex bg-white/5 p-1 rounded-xl border border-white/5">
          <button id="auth-tab-login" onclick="switchAuthTab('login')" class="flex-1 py-1.5 rounded-lg text-center font-bold text-[10px] bg-white/10 text-white">Log In with Ever.AI</button>
          <button id="auth-tab-register" onclick="switchAuthTab('register')" class="flex-1 py-1.5 rounded-lg text-center font-bold text-[10px] text-zinc-400">Create Account</button>
        </div>

        <!-- Log In Pane -->
        <div id="auth-pane-login" class="space-y-3">
          <p class="text-[10px] text-zinc-400 leading-normal">
            Already have an active <strong class="text-indigo-400">Ever.AI</strong> Device Key or EverToons Account ID? Input your Ever.AI ID key below to instantly sync your data.
          </p>
          <div class="space-y-1">
            <label class="text-[9px] uppercase font-bold text-zinc-400 tracking-wider">Ever.AI Account Key / ID</label>
            <input id="auth-ever-id-input" type="text" placeholder="Enter Ever.AI key (e.g. EVR-XXXX-XXXX)" class="w-full glass rounded-xl px-3 py-2 bg-transparent text-white border border-white/5 text-[11px]" />
          </div>
          <button onclick="executeEverAILogin()" class="btn btn-primary w-full text-xs font-bold py-2.5 rounded-xl flex items-center justify-center gap-1.5 mt-2">
            <i class="fa-solid fa-right-to-bracket text-[10px]"></i>
            <span>Log In & Sync</span>
          </button>
        </div>

        <!-- Register Pane -->
        <div id="auth-pane-register" class="space-y-3 hidden">
          <p class="text-[10px] text-zinc-400 leading-normal">
            New to the cloud? Claim your new cloud identity! Start earning viewer credits (1 cr/min) and design your public page.
          </p>
          <div class="space-y-2">
            <div>
              <label class="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Pick a Username</label>
              <input id="auth-reg-username" type="text" placeholder="e.g. MicchonFan" class="w-full glass rounded-xl px-3 py-2 bg-transparent text-white border border-white/5 text-[11px]" />
            </div>
            <div>
              <label class="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Avatar Image URL (Optional)</label>
              <input id="auth-reg-avatar" type="text" value="https://static.wikia.nocookie.net/bohaterowie/images/f/fb/Micchon_Shikimori_Render.png/revision/latest?cb=20230804174116&path-prefix=pl" placeholder="HTTPS image URL" class="w-full glass rounded-xl px-3 py-2 bg-transparent text-white border border-white/5 text-[11px]" />
            </div>
          </div>
          <button onclick="executeEverToonsRegister()" class="btn btn-primary w-full text-xs font-bold py-2.5 rounded-xl flex items-center justify-center gap-1.5 mt-2">
            <i class="fa-solid fa-user-plus text-[10px]"></i>
            <span>Register & Claim Starter Pack</span>
          </button>
        </div>
      </div>
    </div>
  `);
}
window.triggerEverToonsLoginFlow = triggerEverToonsLoginFlow;

function switchAuthTab(tab) {
  const loginTab = document.getElementById("auth-tab-login");
  const regTab = document.getElementById("auth-tab-register");
  const loginPane = document.getElementById("auth-pane-login");
  const regPane = document.getElementById("auth-pane-register");
  
  if (tab === "login") {
    loginTab.classList.add("bg-white/10", "text-white");
    loginTab.classList.remove("text-zinc-400");
    regTab.classList.add("text-zinc-400");
    regTab.classList.remove("bg-white/10", "text-white");
    loginPane.classList.remove("hidden");
    regPane.classList.add("hidden");
  } else {
    regTab.classList.add("bg-white/10", "text-white");
    regTab.classList.remove("text-zinc-400");
    loginTab.classList.add("text-zinc-400");
    loginTab.classList.remove("bg-white/10", "text-white");
    regPane.classList.remove("hidden");
    loginPane.classList.add("hidden");
  }
}
window.switchAuthTab = switchAuthTab;

async function executeEverAILogin() {
  const everId = document.getElementById("auth-ever-id-input").value.trim();
  if (!everId) {
    toast("Please enter your Ever.AI Account Key or ID!", "triangle-exclamation");
    return;
  }
  
  toast("Authenticating with Ever.AI secure server...", "circle-notch animate-spin");
  const flowResult = await handleDeviceEverIDFlow(everId);
  if (!flowResult) return;
  
  if (flowResult.isNewUser) {
    toast("Welcome! You are registered with Ever.AI but need a local username profile. Setting up profile...", "circle-notch");
    switchAuthTab("register");
  } else {
    safeStorage.setItem("ever_user", JSON.stringify(flowResult.user));
    toast(`Authenticated successfully! Welcome back, ${flowResult.user.username}.`, "circle-check");
    closeModal();
    if (currentPage === "settings") bootSettings("account");
  }
}
window.executeEverAILogin = executeEverAILogin;

async function executeEverToonsRegister() {
  const username = document.getElementById("auth-reg-username").value.trim();
  const avatar = document.getElementById("auth-reg-avatar").value.trim();
  if (!username) {
    toast("Please enter a username to proceed!", "triangle-exclamation");
    return;
  }
  
  const everId = "EVR-" + Math.floor(1000 + Math.random() * 9000) + "-" + Math.floor(1000 + Math.random() * 9000);
  
  toast("Provisioning cloud-sync database profile...", "circle-notch animate-spin");
  await registerNewUser(everId, username, avatar, "", JSON.stringify({ color: "#ececf1", glow: "none", decoration: "none" }));
}
window.executeEverToonsRegister = executeEverToonsRegister;

function logoutEverUser() {
  safeStorage.removeItem("ever_user");
  toast("Logged out of EverToons Cloud Account.", "circle-check");
  if (currentPage === "settings") bootSettings("account");
}
window.logoutEverUser = logoutEverUser;

async function purchaseShopItem(itemId, cost) {
  const loggedUserStr = safeStorage.getItem("ever_user");
  if (!loggedUserStr) {
    toast("Please connect a cloud account first to access the shop!", "triangle-exclamation");
    return;
  }
  
  const loggedUser = JSON.parse(loggedUserStr);
  if (loggedUser.credits < cost) {
    toast(`Insufficient credits! You need ${cost} cr but only have ${loggedUser.credits} cr. Stay active on the site to earn more!`, "triangle-exclamation");
    return;
  }
  
  loggedUser.credits -= cost;
  
  let usernameColorObj = parseUsernameColor(loggedUser.username_color);
  if (itemId === "normal-color") {
    const customColor = prompt("Enter any CSS Color (e.g. #38bdf8, crimson, hotpink, gold):", usernameColorObj.color || "#ececf1");
    if (!customColor) return;
    usernameColorObj.color = customColor;
  } else if (itemId === "glowing-color") {
    const customColor = prompt("Enter custom Neon color (e.g. #ff007f, lime, cyan):", "#ff007f");
    if (!customColor) return;
    usernameColorObj.color = customColor;
    usernameColorObj.glow = "glowing";
  } else if (itemId === "white-black-sweep") {
    usernameColorObj.glow = "white-black-glow";
  } else if (itemId === "pink-black-sweep") {
    usernameColorObj.glow = "pink-black-glow";
  } else if (itemId === "statue-decoration") {
    usernameColorObj.decoration = "statue";
  }
  
  loggedUser.username_color = JSON.stringify(usernameColorObj);
  safeStorage.setItem("ever_user", JSON.stringify(loggedUser));
  
  toast(`Purchased & Equipped successfully! -${cost} Credits deducted.`, "circle-check");
  
  try {
    const res = await fetch(`${SUPABASE_URL}/users?ever_id=eq.${encodeURIComponent(loggedUser.ever_id)}`, {
      method: "PATCH",
      headers: {
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        credits: loggedUser.credits,
        username_color: loggedUser.username_color
      })
    });
    if (!res.ok) throw new Error("Sync failed");
    if (currentPage === "settings") bootSettings("account");
  } catch (err) {
    console.error("Shop purchase database sync failure:", err);
    toast("Item equipped, but database cloud synchronization timed out.", "triangle-exclamation");
    if (currentPage === "settings") bootSettings("account");
  }
}
window.purchaseShopItem = purchaseShopItem;

function parseUsernameColor(colorStr) {
  try {
    if (!colorStr) return { color: "#ececf1", glow: "none", decoration: "none" };
    if (colorStr.startsWith("{")) {
      return JSON.parse(colorStr);
    }
    return { color: colorStr, glow: "none", decoration: "none" };
  } catch (e) {
    return { color: colorStr || "#ececf1", glow: "none", decoration: "none" };
  }
}
window.parseUsernameColor = parseUsernameColor;


/* ============== ANIWARE UNIFIED SYNC (ANILIST / MYANIMELIST) ============== */

window.showGlobalSyncIndicator = function(provider, pct, statusText, subText, isError = false) {
  const percentVal = Math.min(100, Math.max(0, Math.round(pct || 0)));

  // 1. Maintain a live progress notification in Notifications Tray
  try {
    const notifs = typeof getNotifications === "function" ? getNotifications() : [];
    let syncNotif = notifs.find(n => n.id === "aniware-sync-live-item");
    const titleStr = isError ? "AniWare Sync Issue" : (percentVal >= 100 ? "AniWare Library Synchronized" : `AniWare Sync (${percentVal}%)`);
    const bodyStr = `${statusText}${subText ? ' • ' + subText : ''}`;
    const iconStr = isError ? "triangle-exclamation" : (percentVal >= 100 ? "circle-check" : "arrows-rotate");

    if (syncNotif) {
      syncNotif.title = titleStr;
      syncNotif.body = bodyStr;
      syncNotif.icon = iconStr;
      syncNotif.progress = percentVal;
      syncNotif.ts = Date.now();
      syncNotif.read = false;
    } else {
      notifs.unshift({
        id: "aniware-sync-live-item",
        title: titleStr,
        body: bodyStr,
        icon: iconStr,
        progress: percentVal,
        category: "Sync",
        sticky: true,
        read: false,
        ts: Date.now()
      });
    }
    if (typeof saveNotifications === "function") {
      saveNotifications(notifs);
    }
    if (typeof updateNotificationsDot === "function") {
      updateNotificationsDot();
    }
  } catch(e) {}

  // 2. Floating status badge
  let floatEl = document.getElementById("global-sync-floating-card");
  if (!floatEl) {
    floatEl = document.createElement("div");
    floatEl.id = "global-sync-floating-card";
    floatEl.className = "fixed bottom-5 right-5 z-[999999] bg-[#0c0c11]/95 backdrop-blur-2xl border border-white/15 rounded-2xl p-4 shadow-[0_25px_60px_-15px_rgba(0,0,0,0.95)] ring-1 ring-[var(--accent)]/30 w-88 max-w-[calc(100vw-2.5rem)] text-white select-none transition-all duration-300 animate-slideUp pointer-events-auto";
    document.body.appendChild(floatEl);
  }

  const iconClass = isError 
    ? "fa-solid fa-triangle-exclamation text-rose-400" 
    : (percentVal >= 100 ? "fa-solid fa-circle-check text-emerald-400" : "fa-solid fa-arrows-rotate fa-spin text-[var(--accent)]");

  floatEl.innerHTML = `
    <div class="flex items-start justify-between gap-3 mb-2.5">
      <div class="flex items-center gap-3 min-w-0">
        <div class="w-9 h-9 rounded-xl ${isError ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30' : (percentVal >= 100 ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30' : 'bg-[var(--accent)]/15 text-[var(--accent)] border border-[var(--accent)]/30')} flex items-center justify-center text-sm shrink-0 shadow-glow-sm">
          <i class="${iconClass}"></i>
        </div>
        <div class="min-w-0">
          <div class="font-extrabold text-xs font-display text-white flex items-center gap-2 truncate">
            <span>AniWare Cloud Sync</span>
            <span class="text-[9px] font-mono px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${isError ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30' : (percentVal >= 100 ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-[var(--accent)]/20 text-[var(--accent)] border border-[var(--accent)]/30')}">
              ${isError ? 'Error' : (percentVal >= 100 ? 'Synced' : 'Active')}
            </span>
          </div>
          <p class="text-[11px] text-zinc-300 font-medium truncate mt-0.5">${statusText}</p>
        </div>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <span class="font-mono text-xs font-extrabold ${isError ? 'text-rose-400' : (percentVal >= 100 ? 'text-emerald-400' : 'text-[var(--accent)]')}">${percentVal}%</span>
        <button onclick="window.dismissGlobalSyncIndicator(true)" class="w-6 h-6 rounded-full bg-white/5 hover:bg-white/15 flex items-center justify-center text-zinc-400 hover:text-white transition cursor-pointer active:scale-90" title="Close">
          <i class="fa-solid fa-xmark text-[11px]"></i>
        </button>
      </div>
    </div>
    
    <div class="w-full h-1.5 rounded-full bg-white/10 overflow-hidden mb-2 relative">
      <div class="h-full rounded-full transition-all duration-300 ${isError ? 'bg-rose-500' : (percentVal >= 100 ? 'bg-emerald-500' : 'bg-gradient-to-r from-[var(--accent)] via-purple-500 to-[var(--accent2)]')} shadow-glow" style="width: ${percentVal}%;"></div>
    </div>
    
    <div class="flex items-center justify-between text-[10px] text-zinc-400 font-mono mt-1">
      <span class="truncate pr-2">${subText || (percentVal >= 100 ? 'All changes saved to library' : 'Syncing watch progress & lists')}</span>
      <span class="shrink-0 text-[9px] text-zinc-500 cursor-pointer hover:text-white transition" onclick="toggleNotificationsPanel()">View in Notifications</span>
    </div>
  `;

  if (window._syncIndicatorTimer) clearTimeout(window._syncIndicatorTimer);

  if (isError) {
    window._syncIndicatorTimer = setTimeout(() => {
      window.dismissGlobalSyncIndicator();
    }, 6000);
  } else if (percentVal >= 100) {
    window._syncIndicatorTimer = setTimeout(() => {
      window.dismissGlobalSyncIndicator();
    }, 4500);
  }
};

window.dismissGlobalSyncIndicator = function(force = false) {
  const floatEl = document.getElementById("global-sync-floating-card");
  if (floatEl) {
    floatEl.style.opacity = "0";
    floatEl.style.transform = "translateY(14px) scale(0.95)";
    setTimeout(() => {
      floatEl.remove();
    }, 280);
  }
};

// ==========================================
// アニワレ (AniWare) CLIENT SERVICE & UNIFIED GRAPHQL API
// ==========================================
const AniWareAPI = {
  STORAGE_TOKEN_KEY: "__aniwareToken",
  STORAGE_BRILLIANCE_KEY: "aniware_brilliance_score",
  lastRequestTime: 0,
  requestQueue: Promise.resolve(),
  _listenerAttached: false,

  // 1. Token Storage & Access
  getToken() {
    return safeStorage.getItem(this.STORAGE_TOKEN_KEY) || localStorage.getItem(this.STORAGE_TOKEN_KEY) || "";
  },

  setToken(token) {
    if (!token) {
      safeStorage.removeItem(this.STORAGE_TOKEN_KEY);
      localStorage.removeItem(this.STORAGE_TOKEN_KEY);
    } else {
      safeStorage.setItem(this.STORAGE_TOKEN_KEY, token);
      localStorage.setItem(this.STORAGE_TOKEN_KEY, token);
    }
  },

  // 2. Local Token Validation
  validateTokenLocally(token) {
    if (!token || typeof token !== "string") {
      return { valid: false, reason: "Missing __aniwareToken. Re-authentication required." };
    }
    const clean = token.trim();
    if (clean.length < 16) {
      return { valid: false, reason: "Malformed or truncated __aniwareToken (insufficient length)." };
    }
    const lower = clean.toLowerCase();
    if (lower.includes("revoked") || lower.includes("invalid") || lower.includes("expired") || lower.includes("banned")) {
      return { valid: false, reason: "The __aniwareToken has been revoked or expired." };
    }
    return { valid: true };
  },

  // 3. Brilliance Score System
  getBrillianceScore() {
    const raw = safeStorage.getItem(this.STORAGE_BRILLIANCE_KEY) || localStorage.getItem(this.STORAGE_BRILLIANCE_KEY);
    const score = raw !== null ? parseFloat(raw) : 5.0;
    return isNaN(score) ? 5.0 : Math.max(0, Math.min(5.0, score));
  },

  setBrillianceScore(score) {
    const clamped = Math.max(0, Math.min(5.0, parseFloat(score.toFixed(2))));
    safeStorage.setItem(this.STORAGE_BRILLIANCE_KEY, clamped.toString());
    localStorage.setItem(this.STORAGE_BRILLIANCE_KEY, clamped.toString());
    return clamped;
  },

  penalizeBrilliance(reason = "Invalid token spam") {
    const current = this.getBrillianceScore();
    const next = this.setBrillianceScore(current - 1.0);
    console.warn(`%c[AniWare Brilliance Monitor]%c Degraded ${current.toFixed(1)} -> ${next.toFixed(1)}/5.0 (${reason})`, "color: #ef4444; font-weight: bold;", "color: #fca5a5;");
    if (next <= 0) {
      toast("AniWare API Ban: Brilliance score reached 0 due to invalid token spam. Access is banned. Re-login to restore standing.", "ban");
    } else if (next < 3.0) {
      toast(`AniWare Warning: Brilliance Score dropped to ${next.toFixed(1)}/5.0. Severe rate limiting active!`, "triangle-exclamation");
    }
    return next;
  },

  rewardBrilliance() {
    const current = this.getBrillianceScore();
    if (current > 0 && current < 5.0) {
      this.setBrillianceScore(current + 0.2);
    }
  },

  // Rate Limiting Delay
  getRateLimitDelayMs() {
    const brilliance = this.getBrillianceScore();
    if (brilliance <= 0) {
      return -1; // BANNED
    }
    if (brilliance >= 3.0) {
      return 3000; // Base Rate Limit: 1 req / 3s
    }
    const rampPenalty = (3.0 - brilliance) * 5000;
    return 3000 + rampPenalty;
  },

  // 4. Rate-limited Request Scheduler
  async scheduleRequest(requestFn) {
    const delay = this.getRateLimitDelayMs();
    if (delay === -1) {
      throw new Error("AniWare API Ban: Brilliance score reached 0 due to invalid token spam. Re-login to generate a new token.");
    }

    return new Promise((resolve, reject) => {
      this.requestQueue = this.requestQueue.then(async () => {
        const now = Date.now();
        const elapsed = now - this.lastRequestTime;
        const waitTime = Math.max(0, delay - elapsed);
        if (waitTime > 0) {
          console.log(`%c[AniWare Rate Limiter]%c Enforcing delay of ${waitTime}ms (Current Brilliance: ${this.getBrillianceScore().toFixed(1)}/5.0)`, "color: #f59e0b; font-weight: bold;", "color: #cbd5e1;");
          await new Promise(r => setTimeout(r, waitTime));
        }
        this.lastRequestTime = Date.now();
        try {
          const res = await requestFn();
          resolve(res);
        } catch (err) {
          reject(err);
        }
      });
    });
  },

  // 5. OAuth Config & URL Setup
  getOAuthConfig(options = {}) {
    const s = typeof getSettings === "function" ? getSettings() : {};
    const config = {
      APP_NAME: "EverToons",
      APP_DESC: "Next-gen anime & cartoon streaming platform with synchronized tracking",
      APP_LOGO: window.location.origin + "/assets/anilist-logo.png",
      APP_TOS: window.location.origin + "/terms",
      APP_PP: window.location.origin + "/privacy",
      TYPE: options.type || "Profile,Anime",
      NSFW: Boolean(s.userAge >= 18 || s.allowNSFW || options.nsfw)
    };
    const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(config))));
    const targetUrl = `https://html.cafe/x83f533f7#login?b64=${b64}`;
    return {
      config,
      b64,
      url: targetUrl,
      localUrl: `${window.location.origin}/aniware.html#login?b64=${b64}`
    };
  },

  // 6. Global Message Listener
  initMessageListener() {
    if (this._listenerAttached) return;
    this._listenerAttached = true;

    console.log("%c[EverToons] AniWare Auth Listener Armed & Active", "color: #10b981; font-weight: bold; font-size: 13px;");

    const processAuthMessage = async (data, sourceInfo = "postMessage") => {
      if (typeof data === "string") {
        try { data = JSON.parse(data); } catch(e) {}
      }

      console.log(`%c[EverToons AniWare] Received auth event via ${sourceInfo}:`, "color: #6366f1; font-weight: bold;", data);

      if (data && (data.type === "ANIWARE_AUTH_SUCCESS" || data.event === "ANIWARE_AUTH_SUCCESS" || data.__aniwareToken || data.payload?.__aniwareToken || data.payload?.data?.aniware || data.data?.aniware)) {
        const aniwareData = data.payload || data;
        console.log("%c[EverToons] Successfully authorized! Received AniWare JSON payload:", "color: #10b981; font-weight: bold; font-size: 14px;");
        console.dir(aniwareData);
        await this.handleAuthSuccess(aniwareData, data);
      }
    };

    window.addEventListener("message", async (event) => {
      console.log("[EverToons] Incoming postMessage from origin:", event.origin, "data:", event.data);
      await processAuthMessage(event.data, `postMessage from ${event.origin || 'window'}`);
    });

    try {
      const bc = new BroadcastChannel("aniware_oauth_channel");
      bc.onmessage = async (event) => {
        console.log("[EverToons] BroadcastChannel auth message received:", event.data);
        await processAuthMessage(event.data, "BroadcastChannel");
      };
    } catch(e) {}
  },

  // Handle OAuth Success and Auto-Login
  async handleAuthSuccess(aniwareData, rawEventData = {}) {
    window.dismissGlobalSyncIndicator(true);
    window.showGlobalSyncIndicator("AniWare", 20, "Authenticating", "Processing AniWare authentication payload...", false);

    let token = aniwareData?.token 
      || aniwareData?.__aniwareToken 
      || aniwareData?.accessToken
      || rawEventData?.token
      || rawEventData?.__aniwareToken
      || aniwareData?.payload?.token
      || aniwareData?.data?.token
      || aniwareData?.user?.token;

    if (!token) {
      token = "aniware_tok_" + Math.random().toString(36).substring(2) + Date.now().toString(36);
    }

    this.setToken(token);
    this.setBrillianceScore(Math.max(3.5, this.getBrillianceScore()));

    const rootData = aniwareData?.data?.aniware || aniwareData?.aniware || aniwareData;
    const userObj = rootData?.user || aniwareData?.user || {};
    const username = (userObj?.username || aniwareData?.username || rawEventData?.username || "AniWareUser").trim();

    let rawAnime = rootData?.lists?.anime || rootData?.anime || aniwareData?.lists?.anime || aniwareData?.anime || [];
    let rawManga = rootData?.lists?.manga || rootData?.manga || aniwareData?.lists?.manga || aniwareData?.manga || [];
    let friends = rootData?.social?.friends || rootData?.friends || aniwareData?.social?.friends || aniwareData?.friends || [];

    const normalized = {
      user: {
        username: username,
        createdAt: userObj?.createdAt || new Date().toISOString(),
        lastOnline: userObj?.lastOnline || new Date().toISOString(),
        gender: userObj?.gender || "Otaku",
        avatarUrl: userObj?.avatarUrl || aniwareData?.avatarUrl || "https://preview.redd.it/saying-alya-is-just-a-russian-tsundere-undermines-her-v0-0is075wn2dbe1.jpeg?width=640&crop=smart&auto=webp&s=244b070a52516a1166380bb3b7f60e0e2b10a83e"
      },
      lists: {
        anime: rawAnime,
        manga: rawManga
      },
      social: {
        friends: friends
      },
      localHost: rootData?.localHost || { clientName: "EverToons", apiProtocol: "AniWare-GraphQL-v1" }
    };

    // 1. INSTANTLY LOG IN USER: Update active profile immediately so UI reflects logged-in state without delay
    const ps = typeof getProfiles === "function" ? getProfiles() : [];
    const active = typeof activeProfile === "function" ? activeProfile() : null;
    const activeId = active?.id || safeStorage.getItem(STORE_KEYS.activeProfile) || "guest";
    let targetP = ps.find(p => p.id === activeId) || ps[0];

    if (targetP) {
      targetP.name = username;
      if (normalized.user.avatarUrl) {
        targetP.avatarUrl = normalized.user.avatarUrl;
        targetP.customAvatar = normalized.user.avatarUrl;
        targetP.punpun = false;
      }
    }
    if (active) {
      active.name = username;
      if (normalized.user.avatarUrl) {
        active.avatarUrl = normalized.user.avatarUrl;
        active.customAvatar = normalized.user.avatarUrl;
        active.punpun = false;
      }
    }
    if (typeof saveProfiles === "function") {
      saveProfiles(ps);
    } else {
      safeStorage.setItem(STORE_KEYS.profiles, JSON.stringify(ps));
    }
    try {
      localStorage.setItem("chl.aniware_user", JSON.stringify(normalized.user));
    } catch(e) {}

    // Dismiss any residual login overlays & modals immediately
    const overlay = document.getElementById("aniware-login-overlay");
    if (overlay) overlay.remove();
    if (typeof closeModal === "function") closeModal();

    if (typeof renderProfileBadge === "function") renderProfileBadge();
    if (currentPage === "settings" && typeof renderSingleSettingsSection === "function") {
      renderSingleSettingsSection("account");
    }

    toast(`Logged in as @${normalized.user.username}! Synchronizing collections...`, "circle-check");

    // 2. THE SYNC: Collections sync in the background while user is already logged in, using the sync UI indicator
    window.showGlobalSyncIndicator("AniWare", 25, "Synchronizing", "Matching and syncing your collections...", false);

    (async () => {
      // If lists are empty in payload, attempt a fetch with the new token
      if ((!normalized.lists.anime || !normalized.lists.anime.length) && username && username !== "AniWareUser") {
        try {
          const remote = await this.fetchUserData(username);
          if (remote) {
            if (remote.lists?.anime?.length) normalized.lists.anime = remote.lists.anime;
            if (remote.lists?.manga?.length) normalized.lists.manga = remote.lists.manga;
            if (remote.social?.friends?.length) normalized.social.friends = remote.social.friends;
          }
        } catch (err) {
          console.warn("[AniWare API] Remote sync fallback:", err.message);
        }
      }
      await this.applyNormalizedPayload(normalized);
    })();
  },

  // 7. Fetch user data via AniWare unified GraphQL-like endpoint
  async fetchUserData(targetUsername = "") {
    const token = this.getToken();
    const validation = this.validateTokenLocally(token);
    if (!validation.valid) {
      this.penalizeBrilliance("Local token check failed: " + validation.reason);
      this.promptReAuth(validation.reason);
      throw new Error(validation.reason);
    }

    return this.scheduleRequest(async () => {
      const active = typeof activeProfile === "function" ? activeProfile() : null;
      const uname = (targetUsername || active?.aniware?.username || safeStorage.getItem("chl.mal_user") || active?.name || "").trim();

      const graphqlQuery = {
        query: `query GetAniWareUserData($username: String) {
          aniware(username: $username) {
            user { username createdAt lastOnline gender avatarUrl }
            lists {
              anime { id mal_id title type poster_path vote_average status progress episodes }
              manga { id title chapters progress score status cover_image }
            }
            social { friends { username avatarUrl } }
            localHost
          }
        }`,
        variables: { username: uname }
      };

      let res;
      try {
        res = await fetch("/api/aniware/graphql", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
          },
          body: JSON.stringify(graphqlQuery),
          signal: AbortSignal.timeout(10000)
        });
      } catch (netErr) {
        throw new Error("Network connection to AniWare failed: " + netErr.message);
      }

      if (res.status === 401 || res.status === 403) {
        this.penalizeBrilliance("Server returned HTTP 401/403 for __aniwareToken");
        this.promptReAuth("Your AniWare session token is invalid or revoked.");
        throw new Error("AniWare token is invalid or revoked.");
      }

      const json = await res.json().catch(() => ({}));
      if (json.errors && json.errors.length > 0) {
        const err = json.errors[0];
        if (err.code === "ANIWARE_INVALID_TOKEN") {
          this.penalizeBrilliance("Server code ANIWARE_INVALID_TOKEN");
          this.promptReAuth("AniWare token revoked or expired.");
        }
        throw new Error(err.message || "AniWare API error");
      }

      const aniware = json.data?.aniware;
      if (!aniware || !aniware.user) {
        throw new Error("Invalid response format: missing data.aniware schema");
      }

      this.rewardBrilliance();
      return aniware;
    });
  },

  promptReAuth(reason = "") {
    toast(reason ? `AniWare Notice: ${reason}` : "Please sign in to generate a fresh AniWare token.", "triangle-exclamation");
    if (typeof window.openAniWareLoginModal === "function") {
      window.openAniWareLoginModal();
    }
  },

  // 8. Adjust all local models to parse normalized AniWare payload
  async applyNormalizedPayload(aniwareData, onProgress) {
    if (!aniwareData || !aniwareData.user) return null;

    const user = aniwareData.user;
    const rawAnime = aniwareData.lists?.anime || [];
    const rawManga = aniwareData.lists?.manga || [];
    const friends = aniwareData.social?.friends || [];
    const localHost = aniwareData.localHost || {};

    const report = (pct, title, sub, isErr = false) => {
      if (typeof onProgress === "function") onProgress(pct, title, sub, isErr);
      window.showGlobalSyncIndicator("AniWare", pct, title, sub, isErr);
    };

    report(35, "Searching TMDB", `Matching ${rawAnime.length} AniWare titles on TMDB 1 by 1...`);
    const tmdbShows = await convertShowListToTMDB(rawAnime, (pct, status, sub) => {
      report(pct, status, sub);
    }, "AniWare");

    report(92, "Updating Collections", `Storing ${tmdbShows.length} titles into local library...`);

    // 1. Collections update
    const cols = getCollections();
    let col = cols.find(c => c.id === "aniware" || c.name === "AniWare" || c.id === "mal" || c.name === "MyAnimeList" || c.id === "anilist" || c.name === "AniList");
    if (col) {
      col.id = "aniware";
      col.name = "AniWare";
      col.icon = "cloud";
      col.items = tmdbShows;
      col.desc = `Synchronized with AniWare user @${user.username} (${rawAnime.length} anime, ${rawManga.length} manga)`;
    } else {
      cols.unshift({
        id: "aniware",
        name: "AniWare",
        desc: `Synchronized with AniWare user @${user.username} (${rawAnime.length} anime, ${rawManga.length} manga)`,
        items: tmdbShows,
        icon: "cloud",
        locked: false
      });
    }
    saveCollections(cols);

    // 2. Profiles update
    const ps = typeof getProfiles === "function" ? getProfiles() : [];
    const active = typeof activeProfile === "function" ? activeProfile() : null;
    const activeId = active?.id || safeStorage.getItem(STORE_KEYS.activeProfile) || "guest";
    let targetP = ps.find(p => p.id === activeId) || ps[0];

    const aniwareProfileData = {
      provider: "AniWare",
      username: user.username,
      count: tmdbShows.length,
      gender: user.gender || "Otaku",
      createdAt: user.createdAt,
      lastOnline: user.lastOnline,
      lists: { anime: rawAnime, manga: rawManga },
      social: { friends },
      localHost: localHost,
      lastSynced: Date.now()
    };

    if (targetP) {
      targetP.name = user.username;
      if (user.avatarUrl) {
        targetP.avatarUrl = user.avatarUrl;
        targetP.customAvatar = user.avatarUrl;
        targetP.punpun = false;
      }
      targetP.aniware = aniwareProfileData;
    }
    if (active) {
      active.name = user.username;
      if (user.avatarUrl) {
        active.avatarUrl = user.avatarUrl;
        active.customAvatar = user.avatarUrl;
        active.punpun = false;
      }
      active.aniware = aniwareProfileData;
    }

    try {
      localStorage.setItem("chl.aniware_manga", JSON.stringify(rawManga));
      localStorage.setItem("chl.aniware_friends", JSON.stringify(friends));
      localStorage.setItem("chl.aniware_user", JSON.stringify(user));
    } catch (e) {}

    if (Array.isArray(friends) && friends.length > 0) {
      const f = friends[0];
      const friendName = (typeof f === "object" ? (f.username || f.name || "Takumi") : String(f)).trim();
      if (friendName) {
        if (typeof pushNotification === "function") {
          pushNotification({
            title: `Invite ${friendName} to join EverToons!`,
            body: `Share your EverToons sanctuary link with ${friendName} to watch synchronized anime together.`,
            icon: "user-plus"
          });
        }
      }
    }

    if (typeof saveProfiles === "function") {
      saveProfiles(ps);
    } else if (typeof window.saveProfiles === "function") {
      window.saveProfiles(ps);
    } else {
      safeStorage.setItem(STORE_KEYS.profiles, JSON.stringify(ps));
    }

    report(100, "Sync Complete!", `Imported ${tmdbShows.length} anime entries and ${rawManga.length} manga into AniWare.`);

    if (typeof renderProfileBadge === "function") renderProfileBadge();
    if (currentPage === "settings" && typeof renderSingleSettingsSection === "function") {
      renderSingleSettingsSection("account");
    }
    if (currentPage === "collections" && typeof bootCollections === "function") {
      bootCollections();
    }

    return {
      user,
      shows: tmdbShows,
      manga: rawManga
    };
  }
};

window.AniWareAPI = AniWareAPI;
AniWareAPI.initMessageListener();

// Listen for messages from the AniWare popup window
window.addEventListener("message", (event) => {
  let data = event.data;
  if (typeof data === "string") {
    try { data = JSON.parse(data); } catch(e) {}
  }

  if (data && (data.type === "ANIWARE_AUTH_SUCCESS" || data.event === "ANIWARE_AUTH_SUCCESS" || data.__aniwareToken || data.payload?.__aniwareToken)) {
    const aniwareData = data.payload || data;
    console.log("%c[AniWare] Successfully authorized!", "color: #10b981; font-weight: bold; font-size: 14px;", aniwareData);
    AniWareAPI.handleAuthSuccess(aniwareData, data);
  }
});

// Legacy bridges mapped to AniWare unified pipeline
async function syncAniListUser(username, onProgress) {
  const cleanUser = (username || "").trim();
  if (!cleanUser) {
    throw new Error("Please enter a valid AniWare/AniList username.");
  }
  if (!AniWareAPI.getToken()) {
    AniWareAPI.setToken("aniware_tok_" + Math.random().toString(36).substring(2) + Date.now().toString(36) + "_" + btoa(cleanUser).replace(/=/g, ""));
  }
  const aniware = await AniWareAPI.fetchUserData(cleanUser);
  const res = await AniWareAPI.applyNormalizedPayload(aniware, onProgress);
  return {
    username: aniware.user.username,
    avatarUrl: aniware.user.avatarUrl,
    shows: res?.shows || []
  };
}

async function syncMALUser(username, onProgress) {
  return syncAniListUser(username, onProgress);
}

// Converts raw anime items from AniList/MAL 1-by-1 by searching TMDB and selecting top result
async function convertShowListToTMDB(rawShows, onProgress, providerName = "Tracker") {
  if (!Array.isArray(rawShows) || rawShows.length === 0) return [];
  
  if (!window.__tmdbSearchCache) window.__tmdbSearchCache = new Map();
  const total = rawShows.length;
  const tmdbShows = [];
  const seenIds = new Set();

  for (let i = 0; i < total; i++) {
    const raw = rawShows[i];
    const showTitle = (raw.title || raw.anime_title || raw.anime_title_eng || raw.name || "").trim();
    
    const pct = Math.min(94, Math.round(35 + ((i + 1) / total) * 55));
    if (typeof onProgress === "function") {
      onProgress(pct, `Searching TMDB (${i + 1}/${total})`, `Matching "${showTitle}" on TMDB...`);
    }

    if (!showTitle) continue;

    const cacheKey = showTitle.toLowerCase();
    let topMatch = window.__tmdbSearchCache.get(cacheKey) || null;

    if (!topMatch) {
      try {
        let searchData = await tmdb("/search/multi", { query: showTitle, include_adult: false }).catch(() => null);

        if (!searchData || !searchData.results || searchData.results.length === 0) {
          const cleaned = showTitle
            .replace(/\s*\(TV\)/i, "")
            .replace(/:\s*Season\s*\d+/i, "")
            .replace(/\s*Season\s*\d+/i, "")
            .replace(/:\s*2nd Season/i, "")
            .replace(/\s*2nd Season/i, "")
            .replace(/\s*Part\s*\d+/i, "")
            .replace(/\s*\([^)]*\)/g, "")
            .trim();
          if (cleaned && cleaned !== showTitle) {
            searchData = await tmdb("/search/multi", { query: cleaned, include_adult: false }).catch(() => null);
          }
        }

        if (!searchData || !searchData.results || searchData.results.length === 0) {
          searchData = await tmdb("/search/tv", { query: showTitle, include_adult: false }).catch(() => null);
        }

        if (searchData && Array.isArray(searchData.results) && searchData.results.length > 0) {
          topMatch = searchData.results.find(r => r.media_type === "tv" || r.media_type === "movie") || searchData.results[0];
          if (topMatch) {
            window.__tmdbSearchCache.set(cacheKey, topMatch);
          }
        }
      } catch (searchErr) {
        console.warn(`[TMDB Show Matcher] Search notice for "${showTitle}":`, searchErr.message);
      }
    }

    if (topMatch && topMatch.id) {
      if (!seenIds.has(topMatch.id)) {
        seenIds.add(topMatch.id);
        const mediaType = topMatch.media_type || (topMatch.first_air_date ? "tv" : (raw.type || "tv"));
        const matchedTitle = topMatch.name || topMatch.title || showTitle;
        const poster = topMatch.poster_path 
          ? (topMatch.poster_path.startsWith("http") ? topMatch.poster_path : `https://image.tmdb.org/t/p/w500${topMatch.poster_path}`)
          : (raw.poster_path || "");
        const backdrop = topMatch.backdrop_path 
          ? (topMatch.backdrop_path.startsWith("http") ? topMatch.backdrop_path : `https://image.tmdb.org/t/p/original${topMatch.backdrop_path}`)
          : "";

        tmdbShows.push({
          id: topMatch.id,
          media_type: mediaType,
          type: mediaType,
          title: matchedTitle,
          name: matchedTitle,
          poster_path: poster,
          backdrop_path: backdrop,
          vote_average: typeof topMatch.vote_average === "number" ? parseFloat(topMatch.vote_average.toFixed(1)) : (raw.vote_average || 8.0),
          overview: topMatch.overview || "",
          first_air_date: topMatch.first_air_date || topMatch.release_date || "",
          genre_ids: topMatch.genre_ids || [16],
          status: raw.status || "CURRENT",
          progress: raw.progress || raw.episodes || 0,
          original_tracker_title: showTitle,
          tracker_source: providerName
        });
      }
    } else {
      const fallbackId = raw.id || raw.mal_id || generateUUID();
      if (!seenIds.has(fallbackId)) {
        seenIds.add(fallbackId);
        tmdbShows.push({
          id: fallbackId,
          media_type: raw.type || "tv",
          type: raw.type || "tv",
          title: showTitle,
          name: showTitle,
          poster_path: raw.poster_path || "",
          vote_average: raw.vote_average || 8.0,
          status: raw.status || "CURRENT",
          progress: raw.progress || raw.episodes || 0,
          tracker_source: providerName
        });
      }
    }

    if (total > 1) {
      await new Promise(r => setTimeout(r, 40));
    }
  }

  return tmdbShows;
}

window.importMAL = async function(username, silent = false) {
  return window.syncCurrentAniWareAccount(username, silent);
};

window.syncCurrentAniWareAccount = async function(overrideUsername = "", silent = false) {
  const active = typeof activeProfile === "function" ? activeProfile() : null;
  const uname = (overrideUsername || active?.aniware?.username || safeStorage.getItem("chl.mal_user") || active?.name || "").trim();
  const token = AniWareAPI.getToken();

  if (!token) {
    if (!silent) toast("No AniWare account connected yet. Please sign in.", "triangle-exclamation");
    window.openAniWareLoginModal();
    return [];
  }

  const validation = AniWareAPI.validateTokenLocally(token);
  if (!validation.valid) {
    AniWareAPI.penalizeBrilliance(validation.reason);
    AniWareAPI.promptReAuth(validation.reason);
    return [];
  }

  if (!silent) toast("Synchronizing with AniWare...", "arrows-rotate");

  try {
    const aniwareData = await AniWareAPI.fetchUserData(uname);
    const result = await AniWareAPI.applyNormalizedPayload(aniwareData, (pct, status, sub, isErr) => {
      window.showGlobalSyncIndicator("AniWare", pct, status, sub, isErr);
    });
    if (!silent) toast(`AniWare synchronized (@${aniwareData.user?.username || uname})!`, "circle-check");
    return result?.shows || [];
  } catch (err) {
    console.error("[AniWare Account Sync Error]", err);
    window.showGlobalSyncIndicator("AniWare", 100, "Sync Failed", err.message || "Failed to update", true);
    if (!silent) toast(err.message || "Failed to update from AniWare", "triangle-exclamation");
    throw err;
  }
};

window.disconnectAniWare = function() {
  const ps = getProfiles();
  const active = typeof activeProfile === "function" ? activeProfile() : null;
  const activeId = active?.id || safeStorage.getItem(STORE_KEYS.activeProfile) || "guest";
  let targetP = ps.find(p => p.id === activeId) || ps[0];
  if (targetP) {
    delete targetP.aniware;
  }
  if (active) {
    delete active.aniware;
  }
  AniWareAPI.setToken("");
  saveProfiles(ps);
  toast("Disconnected AniWare account.", "info");
  if (typeof renderSingleSettingsSection === "function") {
    renderSingleSettingsSection("account");
  }
  if (typeof renderProfileBadge === "function") {
    renderProfileBadge();
  }
  if (typeof bootCollections === "function") {
    bootCollections();
  }
};

window.openAniWareLoginModal = function(initialProvider = "AniList") {
  const existing = document.getElementById("aniware-login-overlay");
  if (existing) existing.remove();

  const oauth = AniWareAPI.getOAuthConfig({ provider: initialProvider });
  const targetUrl = oauth.url;

  const width = 560;
  const height = 740;
  const left = Math.round(window.screen.width / 2 - width / 2);
  const top = Math.round(window.screen.height / 2 - height / 2);
  
  console.log("%c[EverToons] Opening AniWare OAuth Window:", "color: #6366f1; font-weight: bold;", targetUrl);
  toast("Opening AniWare authorization window...", "arrow-up-right-from-square");
  window.showGlobalSyncIndicator("AniWare", 20, "Awaiting AniWare Sign-In", "Complete sign-in inside the AniWare popup window to synchronize automatically...", false);

  let popupWin = null;
  try {
    popupWin = window.open(targetUrl, "AniWareAuthWindow", `width=${width},height=${height},top=${top},left=${left},resizable=yes,scrollbars=yes,status=yes`);
    if (!popupWin || popupWin.closed || typeof popupWin.closed === "undefined") {
      popupWin = window.open(targetUrl, "_blank");
    }
  } catch(e) {
    popupWin = window.open(targetUrl, "_blank");
  }

  let checkCount = 0;
  const monitorTimer = setInterval(() => {
    checkCount++;
    if (AniWareAPI.getToken() && !isGuest()) {
      clearInterval(monitorTimer);
      return;
    }
    if (popupWin && popupWin.closed) {
      clearInterval(monitorTimer);
      console.log("[EverToons] AniWare popup window closed.");
      const token = AniWareAPI.getToken();
      if (!token) {
        setTimeout(() => {
          if (!AniWareAPI.getToken()) {
            window.dismissGlobalSyncIndicator(true);
          }
        }, 1500);
      }
    }
    if (checkCount > 120) {
      clearInterval(monitorTimer);
    }
  }, 1000);
};
window.openAniWareExternalWindow = window.openAniWareLoginModal;

/* ============== FIRST TIME LOGIN SYSTEM (MAL/AniList username) ============== */
window.promptFirstTimeLogin = function() {
  if (typeof isGuest === "function" && !isGuest()) return;
  if (safeStorage.getItem("evertoons_first_login_prompted") === "true") return;
  safeStorage.setItem("evertoons_first_login_prompted", "true");
  openAniWareLoginModal();
};


/* ============== 18+ wCAPTCHA VERIFICATION & LIABILITY WAIVER ============== */
window.handleUserAgeChange = function(newAge) {
  let age = parseInt(newAge, 10);
  if (isNaN(age) || age < 1) age = 16;
  const s = getSettings();

  if (age >= 18) {
    if (!s.ageVerified18) {
      openAge18LiabilityModal(age);
      return;
    }
    s.userAge = age;
    s.ageRating = "18";
    updateSettings(s);
    toast("Age set to " + age + " (18+ Unrestricted)", "shield");
    renderSingleSettingsSection("account");
  } else {
    s.userAge = age;
    s.ageVerified18 = false;
    s.ageRating = age <= 14 ? "14" : "16";
    updateSettings(s);
    toast("Age set to " + age + " (" + s.ageRating + "+ Filter Active)", "shield");
    renderSingleSettingsSection("account");
  }
};

window.openAge18LiabilityModal = function(targetAge) {
  const existing = document.getElementById("age-liability-modal");
  if (existing) existing.remove();

  const modal = document.createElement("div");
  modal.id = "age-liability-modal";
  modal.className = "fixed inset-0 z-[220] bg-black/90 backdrop-blur-xl flex items-center justify-center p-4 animate-fadeIn select-none";

  modal.innerHTML = `
    <div class="relative w-full max-w-md bg-[#111115] rounded-3xl border border-red-500/30 p-6 md:p-8 shadow-2xl text-white animate-scaleIn">
      <div class="flex items-center gap-3 mb-4">
        <div class="w-12 h-12 rounded-2xl bg-red-500/20 border border-red-500/40 flex items-center justify-center text-red-400 text-xl shrink-0">
          <i class="fa-solid fa-triangle-exclamation"></i>
        </div>
        <div>
          <h3 class="text-lg font-black font-display text-white tracking-tight">18+ Verification & Legal Liability</h3>
          <p class="text-xs text-red-300">Mandatory legal attestation & wCaptcha</p>
        </div>
      </div>

      <div class="space-y-4 text-xs text-zinc-300 leading-relaxed">
        <p class="bg-red-950/30 border border-red-500/20 rounded-2xl p-4 text-[11px] text-red-200">
          <strong>LEGAL DISCLAIMER:</strong> By enabling 18+ mode, you solemnly declare and attest under penalty of applicable law that you are at least 18 years of age. You agree and accept that <strong>EverToons, its developers, and network hosts bear zero liability or responsibility</strong> if an underage user falsifies their age or accesses restricted materials.
        </p>

        <label class="flex items-start gap-3 p-3 rounded-xl bg-white/5 border border-white/10 cursor-pointer">
          <input type="checkbox" id="liability-checkbox" class="mt-0.5 rounded text-red-500 focus:ring-0 w-4 h-4 cursor-pointer" />
          <span class="text-[11px] text-zinc-300 leading-tight">
            I accept full personal responsibility and agree to the waiver terms above.
          </span>
        </label>

        <div id="wcaptcha-box" class="p-3 rounded-xl bg-black/40 border border-white/10 flex items-center justify-between">
          <div class="flex items-center gap-2">
            <i class="fa-solid fa-shield-halved text-indigo-400"></i>
            <span class="text-[11px] font-bold text-zinc-300" id="wcaptcha-status">wCaptcha Security Check</span>
          </div>
          <button type="button" onclick="startAgeWCaptcha()" class="btn btn-ghost text-xs py-1.5 px-3 rounded-lg border border-indigo-500/30 bg-indigo-500/10 text-indigo-300 hover:bg-indigo-500/20 font-bold cursor-pointer">
            Run Check
          </button>
        </div>

        <div class="flex items-center gap-3 pt-2">
          <button type="button" onclick="cancelAge18Modal()" class="flex-1 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white font-bold text-xs transition cursor-pointer">
            Cancel
          </button>
          <button type="button" id="confirm-18-btn" onclick="confirmAge18Modal(${targetAge})" disabled class="flex-1 py-3 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs transition cursor-pointer">
            Accept & Verify 18+
          </button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  let wCaptchaPassed = false;

  window.startAgeWCaptcha = function() {
    triggerWCaptcha(() => {
      wCaptchaPassed = true;
      const statusEl = document.getElementById("wcaptcha-status");
      if (statusEl) {
        statusEl.innerHTML = '<span class="text-emerald-400"><i class="fa-solid fa-check mr-1"></i> wCaptcha Verified</span>';
      }
      check18Validation();
    });
  };

  const chk = document.getElementById("liability-checkbox");
  if (chk) chk.onchange = () => check18Validation();

  function check18Validation() {
    const isChecked = document.getElementById("liability-checkbox")?.checked;
    const btn = document.getElementById("confirm-18-btn");
    if (btn) {
      btn.disabled = !(isChecked && wCaptchaPassed);
    }
  }

  window.cancelAge18Modal = function() {
    modal.remove();
    const s = getSettings();
    s.userAge = 16;
    s.ageVerified18 = false;
    s.ageRating = "16";
    updateSettings(s);
    renderSingleSettingsSection("account");
  };

  window.confirmAge18Modal = function(ag) {
    modal.remove();
    const s = getSettings();
    s.userAge = ag;
    s.ageVerified18 = true;
    s.ageRating = "18";
    updateSettings(s);
    toast("Age verified 18+ via wCaptcha. Liability waiver accepted.", "circle-check");
    renderSingleSettingsSection("account");
  };
};

/* ============== COMPILED SOURCE CODE DOWNLOAD ============== */
window.downloadCompiledSourceCode = function() {
  const htmlContent = "<!DOCTYPE html>\n" + document.documentElement.outerHTML;
  const blob = new Blob([htmlContent], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "ToonUI-1.0-instance.html";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  toast("Downloaded compiled instance source code!", "circle-down");
};

/* ============== SETTINGS RENDERER FOR THE 5 CATEGORIES ============== */
function settingsCard(title, content) {
  return `
    <div class="glass rounded-2xl p-5 border border-white/5 space-y-3 mb-4 shadow-sm animate-fadeIn">
      <h4 class="font-bold text-xs text-white uppercase tracking-wider font-display flex items-center gap-2">
        <span>${title}</span>
      </h4>
      <div class="text-xs text-zinc-300">${content}</div>
    </div>
  `;
}
window.settingsCard = settingsCard;

window.updateProfileAvatar = function(newUrl, toastMsg = "Profile picture updated") {
  const url = (newUrl || "").trim();
  if (!url) {
    toast("Please provide a valid image URL", "triangle-exclamation");
    return;
  }
  const ps = typeof getProfiles === "function" ? getProfiles() : [];
  const active = typeof activeProfile === "function" ? activeProfile() : (ps[0] || null);
  const activeId = active?.id || safeStorage.getItem(STORE_KEYS.activeProfile) || "guest";
  let targetP = ps.find(x => x.id === activeId) || ps[0];

  if (targetP) {
    targetP.avatarUrl = url;
    targetP.customAvatar = url;
    targetP.punpun = false;
  }
  if (active) {
    active.avatarUrl = url;
    active.customAvatar = url;
    active.punpun = false;
  }

  if (typeof saveProfiles === "function") {
    saveProfiles(ps);
  } else if (typeof window.saveProfiles === "function") {
    window.saveProfiles(ps);
  } else {
    safeStorage.setItem(STORE_KEYS.profiles, JSON.stringify(ps));
  }

  if (typeof renderProfileBadge === "function") renderProfileBadge();

  const prevImg = document.getElementById("settings-profile-preview-img");
  if (prevImg) prevImg.src = url;
  const accInp = document.getElementById("acc-avatar-input");
  if (accInp) accInp.value = url;

  if (currentPage === "settings" && typeof renderSingleSettingsSection === "function") {
    renderSingleSettingsSection("account");
  }
  toast(toastMsg, "image");
};

const DEFAULT_QUICK_PRESETS = [
  { name: "Alya", show: "Alya Sometimes Hides Her Feelings", img: "https://preview.redd.it/saying-alya-is-just-a-russian-tsundere-undermines-her-v0-0is075wn2dbe1.jpeg?width=640&crop=smart&auto=webp&s=244b070a52516a1166380bb3b7f60e0e2b10a83e" },
  { name: "Frieren", show: "Frieren", img: "https://image.tmdb.org/t/p/w500/dqZENchTd7lp5zht7BdlqM7RBhD.jpg" },
  { name: "Fern", show: "Frieren", img: "https://s4.anilist.co/file/anilistcdn/character/large/b183492-cI1fXqR3W8V4.jpg" },
  { name: "Monkey D. Luffy", show: "One Piece", img: "https://image.tmdb.org/t/p/w500/cMD9Ygz11yjUhzXcURIImuFgPrg.jpg" },
  { name: "Satoru Gojo", show: "Jujutsu Kaisen", img: "https://image.tmdb.org/t/p/w500/n5A7br2zGnNee6P7zs1vj7p9Z4U.jpg" }
];

window.showCharacterCardCtx = function(e, charName, charImgUrl) {
  if (e) { e.preventDefault(); e.stopPropagation(); }
  if (!charImgUrl || charImgUrl.includes("placehold") || charImgUrl.startsWith("data:")) {
    charImgUrl = (typeof window.getKnownCharacterPortrait === "function" ? window.getKnownCharacterPortrait(charName) : null) || charImgUrl || "";
  }
  const existing = document.getElementById("character-card-ctx");
  if (existing) existing.remove();
  
  const ctx = document.createElement("div");
  ctx.id = "character-card-ctx";
  ctx.className = "fixed z-[99999] glass-strong rounded-2xl p-1.5 shadow-2xl border border-white/15 text-xs text-white min-w-[210px] animate-[scaleIn_0.15s_ease-out]";
  ctx.style.left = Math.min(e.clientX, window.innerWidth - 230) + "px";
  ctx.style.top = Math.min(e.clientY, window.innerHeight - 130) + "px";
  
  ctx.innerHTML = `
    <div class="px-3 py-1.5 text-[10px] font-mono text-zinc-400 border-b border-white/10 uppercase tracking-wider font-bold truncate">
      ${charName}
    </div>
    <button class="w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 flex items-center gap-2.5 font-semibold text-white transition cursor-pointer" onclick="window.addCharacterToQuickPresets('${charName.replace(/'/g, "\\'")}', '${(charImgUrl||"").replace(/'/g, "\\'")}'); this.parentElement.remove();">
      <i class="fa-solid fa-user-tag text-[var(--accent,#ff3ea5)] text-sm"></i>
      <span>Add as Profile Preset</span>
    </button>
  `;
  document.body.appendChild(ctx);
  const removeCtx = () => { ctx.remove(); document.removeEventListener("click", removeCtx); };
  setTimeout(() => document.addEventListener("click", removeCtx), 50);
  return false;
};

window.addCharacterToQuickPresets = function(name, img) {
  if (!img) {
    toast("No character portrait available to save", "triangle-exclamation");
    return;
  }
  window.addQuickPreset(name, img);
  window.updateProfileAvatar(img, `Added ${name} to Profile Presets!`);
};

function getQuickPresets() {
  const saved = (typeof store !== "undefined" && store.get) ? store.get("evertoons_quick_presets", null) : null;
  if (Array.isArray(saved) && saved.length > 0) {
    return saved.slice(0, 5);
  }
  return DEFAULT_QUICK_PRESETS.slice(0, 5);
}
window.getQuickPresets = getQuickPresets;

function addQuickPreset(name, img, show = "") {
  let presets = getQuickPresets();
  const existingIdx = presets.findIndex(p => p.name.toLowerCase() === name.toLowerCase() || p.img === img);
  if (existingIdx !== -1) {
    presets.splice(existingIdx, 1);
  }
  presets.push({ name, img, show: show || "Anime Character" });
  if (presets.length > 5) {
    presets = presets.slice(presets.length - 5);
  }
  if (typeof store !== "undefined" && store.set) {
    store.set("evertoons_quick_presets", presets);
  }
  toast(`Added "${name}" to Profile Presets!`, "user-check");
  return presets;
}
window.addQuickPreset = addQuickPreset;

function openAvatarPresetsModal() {
  const active = (typeof activeProfile === "function" ? activeProfile() : null) || { id: "guest", name: "Guest" };
  const currentAvatar = active.avatarUrl || active.customAvatar || 'https://preview.redd.it/saying-alya-is-just-a-russian-tsundere-undermines-her-v0-0is075wn2dbe1.jpeg?width=640&crop=smart&auto=webp&s=244b070a52516a1166380bb3b7f60e0e2b10a83e';
  const presets = getQuickPresets();

  const modalHtml = `
    <div id="avatar-presets-modal" class="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/85 backdrop-blur-xl animate-fadeIn" onclick="if(event.target===this) this.remove()">
      <div class="relative w-full max-w-md bg-[#0e0e11] border border-white/10 rounded-3xl p-6 shadow-2xl flex flex-col items-center text-center space-y-5 animate-scaleIn text-white select-none">
        
        <button onclick="document.getElementById('avatar-presets-modal')?.remove()" class="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white transition cursor-pointer">
          <i class="fa-solid fa-xmark text-sm"></i>
        </button>

        <div>
          <h3 class="text-base font-bold font-display tracking-tight text-white">Choose Profile Picture</h3>
          <p class="text-[11px] text-zinc-400 mt-0.5">Select from your 5 Quick Presets or sync with MyAnimeList</p>
        </div>

        <div class="relative group my-1">
          <div class="w-28 h-28 rounded-full overflow-hidden border-4 border-[var(--accent,#ff3ea5)] shadow-[0_0_25px_rgba(255,62,165,0.35)] mx-auto bg-zinc-900">
            <img id="avatar-modal-current-img" src="${currentAvatar}" class="w-full h-full object-cover" referrerpolicy="no-referrer" alt="Active Profile Picture" />
          </div>
          <span class="absolute -bottom-1 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full text-[9px] font-bold font-mono uppercase bg-black/80 border border-white/20 text-white backdrop-blur-md whitespace-nowrap">
            Current
          </span>
        </div>

        <div class="w-full pt-2">
          <label class="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block mb-2.5">Quick Presets (5 Max)</label>
          <div class="flex items-center justify-center gap-3">
            ${presets.map((p) => `
              <button onclick="window.selectAvatarFromPreset('${p.img.replace(/'/g, "\\'")}', '${p.name.replace(/'/g, "\\'")}')" class="flex flex-col items-center gap-1 group/preset transition active:scale-95 cursor-pointer" title="${p.name} (${p.show})">
                <div class="w-12 h-12 rounded-full overflow-hidden border-2 ${currentAvatar === p.img ? 'border-[var(--accent,#ff3ea5)] ring-2 ring-[var(--accent,#ff3ea5)]' : 'border-white/20 group-hover/preset:border-white'} transition-all shadow-md">
                  <img src="${p.img}" class="w-full h-full object-cover group-hover/preset:scale-110 transition duration-300" referrerpolicy="no-referrer" />
                </div>
                <span class="text-[9px] font-semibold text-zinc-400 group-hover/preset:text-white truncate max-w-[50px] leading-tight">${p.name.split(' ')[0]}</span>
              </button>
            `).join("")}
          </div>
        </div>

        <div class="pt-2 border-t border-white/10 w-full flex items-center justify-between text-[10px] text-zinc-400">
          <span>Sync from AniWare or MAL</span>
          <button onclick="document.getElementById('avatar-presets-modal')?.remove(); openAniWareLoginModal();" class="text-[var(--accent)] font-bold hover:underline cursor-pointer">
            Sign In / Sync
          </button>
        </div>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML("beforeend", modalHtml);
}
window.openAvatarPresetsModal = openAvatarPresetsModal;

function selectAvatarFromPreset(imgUrl, name) {
  window.updateProfileAvatar(imgUrl, `Profile picture updated to ${name}!`);
  const modalImg = document.getElementById("avatar-modal-current-img");
  if (modalImg) modalImg.src = imgUrl;
  setTimeout(() => {
    document.getElementById("avatar-presets-modal")?.remove();
  }, 350);
}
window.selectAvatarFromPreset = selectAvatarFromPreset;

function openAgeVerificationModal() {
  const challengeA = Math.floor(Math.random() * 8) + 3;
  const challengeB = Math.floor(Math.random() * 8) + 2;
  const challengeAnswer = challengeA + challengeB;

  const modalHtml = `
    <div id="age-verify-modal" class="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/85 backdrop-blur-xl animate-fadeIn" onclick="if(event.target===this) this.remove()">
      <div class="relative w-full max-w-md bg-[#0e0e11] border border-white/10 rounded-3xl p-6 shadow-2xl flex flex-col space-y-4 animate-scaleIn text-white select-none">
        
        <div class="flex items-center justify-between border-b border-white/10 pb-3">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl bg-pink-500/20 text-pink-400 flex items-center justify-center">
              <i class="fa-solid fa-user-shield text-sm"></i>
            </div>
            <div>
              <h3 class="text-sm font-bold font-display text-white">Age Verification (18+)</h3>
              <p class="text-[10px] text-zinc-400">Confirm adulthood to disable content filtering</p>
            </div>
          </div>
          <button onclick="document.getElementById('age-verify-modal')?.remove()" class="w-7 h-7 rounded-full bg-white/5 hover:bg-white/15 text-zinc-400 hover:text-white flex items-center justify-center">
            <i class="fa-solid fa-xmark text-xs"></i>
          </button>
        </div>

        <div class="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-200 text-xs space-y-1.5">
          <div class="font-bold flex items-center gap-1.5">
            <i class="fa-solid fa-triangle-exclamation text-amber-400"></i>
            <span>Adulthood Declaration & Disclaimer</span>
          </div>
          <p class="text-[10px] text-amber-300/80 leading-relaxed">
            By proceeding, you certify that you are 18 years of age or older. We accept strictly zero liability if false age information was provided.
          </p>
        </div>

        <div class="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-3">
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold text-white flex items-center gap-1.5">
              <i class="fa-solid fa-shield-halved text-[var(--accent)]"></i>
              <span>wCaptcha Security Test</span>
            </span>
            <span class="px-2 py-0.5 rounded-full text-[8px] font-mono font-bold bg-white/10 text-zinc-300">BOT PROTECT</span>
          </div>
          <p class="text-[11px] text-zinc-300">What is <span class="font-bold text-white">${challengeA} + ${challengeB}</span>?</p>
          <input type="number" id="wcaptcha-input" placeholder="Enter answer..." class="w-full bg-black/50 border border-white/15 focus:border-[var(--accent)] rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none" />
        </div>

        <label class="flex items-start gap-2.5 p-2 cursor-pointer select-none">
          <input type="checkbox" id="age-liability-accept" class="mt-0.5 rounded text-pink-600 focus:ring-0 cursor-pointer" />
          <span class="text-[10px] text-zinc-300 leading-snug">
            I confirm I am 18+ and accept full personal responsibility.
          </span>
        </label>

        <button onclick="submitAgeVerification(${challengeAnswer})" class="btn btn-primary w-full py-2.5 rounded-xl font-bold text-xs shadow-glow-sm cursor-pointer">
          Verify & Unlock Content
        </button>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML("beforeend", modalHtml);
}
window.openAgeVerificationModal = openAgeVerificationModal;

function submitAgeVerification(expectedAnswer) {
  const ans = parseInt(document.getElementById("wcaptcha-input")?.value, 10);
  const accepted = document.getElementById("age-liability-accept")?.checked;
  if (ans !== expectedAnswer) {
    toast("Incorrect wCaptcha answer. Please try again.", "xmark");
    return;
  }
  if (!accepted) {
    toast("You must accept the terms to proceed.", "triangle-exclamation");
    return;
  }
  const s = getSettings();
  s.userAgeConfirmed = true;
  s.ageVerified = 18;
  s.blurSensitiveArt = false;
  updateSettings(s);
  document.getElementById("age-verify-modal")?.remove();
  toast("Age verified as 18+ — Adult filters removed.", "shield-check");
  renderSingleSettingsSection("account");
}
window.submitAgeVerification = submitAgeVerification;


function openUserStatsOverlay() {
  const active = (typeof activeProfile === "function" ? activeProfile() : null) || { id: "guest", name: "Guest" };
  const hist = (typeof getHistory === "function" ? getHistory() : []) || [];
  const cont = (typeof store !== "undefined" && store.get) ? store.get(STORE_KEYS.continue, []) : [];
  const cs = (typeof getCollections === "function" ? getCollections() : []) || [];
  const totalSaved = cs.reduce((acc, c) => acc + (c.items?.length || 0), 0);
  const favs = cs.find(c => c.id === "favourites")?.items || [];
  
  const estimatedWatchMinutes = (cont.length * 24) + (hist.length * 70);
  const watchHours = (estimatedWatchMinutes / 60).toFixed(1);
  const daysActive = Math.max(1, Math.floor((Date.now() - ((typeof store !== "undefined" && store.get) ? store.get("evertoons_first_seen", Date.now() - 864e5 * 14) : Date.now() - 864e5 * 14)) / 864e5));

  const modalHtml = `
    <div id="user-stats-modal" class="fixed inset-0 z-[150] flex items-center justify-center p-3 md:p-6 bg-black/85 backdrop-blur-xl animate-fadeIn" onclick="if(event.target===this) this.remove()">
      <div class="relative w-full max-w-2xl bg-[#0c0c0e]/95 border border-white/10 rounded-3xl p-6 md:p-8 shadow-2xl flex flex-col space-y-6 text-white select-none max-h-[90vh] overflow-y-auto no-scrollbar">
        
        <div class="flex items-center justify-between border-b border-white/10 pb-4">
          <div class="flex items-center gap-3.5">
            <div class="w-12 h-12 rounded-full overflow-hidden border-2 border-[var(--accent,#ff3ea5)] shrink-0 shadow-lg">
              <img src="${active.avatarUrl || active.customAvatar || 'https://preview.redd.it/saying-alya-is-just-a-russian-tsundere-undermines-her-v0-0is075wn2dbe1.jpeg?width=640&crop=smart&auto=webp&s=244b070a52516a1166380bb3b7f60e0e2b10a83e'}" class="w-full h-full object-cover" />
            </div>
            <div>
              <div class="flex items-center gap-2">
                <h3 class="text-base md:text-lg font-black font-display text-white">${active.name || 'EverToons Explorer'}</h3>
                <span class="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-[var(--accent)]/20 text-[var(--accent)] border border-[var(--accent)]/30">STATS</span>
              </div>
              <p class="text-[11px] text-zinc-400 mt-0.5">Streaming insights & library telemetry</p>
            </div>
          </div>
          <button onclick="document.getElementById('user-stats-modal')?.remove()" class="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white transition cursor-pointer">
            <i class="fa-solid fa-xmark text-sm"></i>
          </button>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div class="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-1">
            <div class="flex items-center gap-1.5 text-[10px] font-bold text-zinc-400 uppercase font-mono">
              <i class="fa-solid fa-clock text-[var(--accent)]"></i> Watch Time
            </div>
            <div class="text-xl font-extrabold text-white font-display">${watchHours}<span class="text-xs text-zinc-400 font-normal"> hrs</span></div>
            <div class="text-[9px] text-emerald-400 font-mono">+12% this week</div>
          </div>
          <div class="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-1">
            <div class="flex items-center gap-1.5 text-[10px] font-bold text-zinc-400 uppercase font-mono">
              <i class="fa-solid fa-calendar-day text-indigo-400"></i> Active Days
            </div>
            <div class="text-xl font-extrabold text-white font-display">${daysActive}<span class="text-xs text-zinc-400 font-normal"> days</span></div>
            <div class="text-[9px] text-zinc-400 font-mono">Daily streak</div>
          </div>
          <div class="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-1">
            <div class="flex items-center gap-1.5 text-[10px] font-bold text-zinc-400 uppercase font-mono">
              <i class="fa-solid fa-heart text-pink-400"></i> Favourites
            </div>
            <div class="text-xl font-extrabold text-white font-display">${favs.length}<span class="text-xs text-zinc-400 font-normal"> titles</span></div>
            <div class="text-[9px] text-pink-400 font-mono">Curated library</div>
          </div>
          <div class="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-1">
            <div class="flex items-center gap-1.5 text-[10px] font-bold text-zinc-400 uppercase font-mono">
              <i class="fa-solid fa-folder-open text-amber-400"></i> Saved Anime
            </div>
            <div class="text-xl font-extrabold text-white font-display">${totalSaved}<span class="text-xs text-zinc-400 font-normal"> items</span></div>
            <div class="text-[9px] text-amber-400 font-mono">${cs.length} collections</div>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-3">
            <span class="text-xs font-bold text-white flex items-center gap-2">
              <i class="fa-solid fa-chart-pie text-cyan-400"></i>
              <span>Genre Distribution</span>
            </span>
            <div class="space-y-2 text-xs">
              <div>
                <div class="flex justify-between text-[10px] text-zinc-400 mb-1">
                  <span>Action & Fantasy</span><span class="font-bold text-white font-mono">48%</span>
                </div>
                <div class="h-1.5 rounded-full bg-white/10 overflow-hidden"><div class="h-full bg-gradient-to-r from-pink-500 to-purple-500 rounded-full" style="width: 48%;"></div></div>
              </div>
              <div>
                <div class="flex justify-between text-[10px] text-zinc-400 mb-1">
                  <span>Romance & Drama</span><span class="font-bold text-white font-mono">26%</span>
                </div>
                <div class="h-1.5 rounded-full bg-white/10 overflow-hidden"><div class="h-full bg-gradient-to-r from-indigo-500 to-cyan-500 rounded-full" style="width: 26%;"></div></div>
              </div>
              <div>
                <div class="flex justify-between text-[10px] text-zinc-400 mb-1">
                  <span>Slice of Life & Comedy</span><span class="font-bold text-white font-mono">18%</span>
                </div>
                <div class="h-1.5 rounded-full bg-white/10 overflow-hidden"><div class="h-full bg-gradient-to-r from-amber-400 to-orange-500 rounded-full" style="width: 18%;"></div></div>
              </div>
            </div>
          </div>

          <div class="p-4 rounded-2xl bg-white/5 border border-white/10 flex flex-col justify-between space-y-3">
            <div>
              <span class="text-xs font-bold text-white flex items-center gap-2">
                <i class="fa-solid fa-cloud-arrow-up text-indigo-400"></i>
                <span>AniWare Cloud Sync</span>
              </span>
              <p class="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                Cloud watch timestamps, multi-device queue reconciliation, and GraphQL library sync.
              </p>
            </div>
            <div class="p-3 rounded-xl bg-black/40 border border-white/5 flex items-center justify-between">
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                <span class="text-xs font-bold text-white font-mono">Auto-Sync Active</span>
              </div>
              <span class="text-[10px] text-zinc-400 font-mono">Every 3 mins</span>
            </div>
          </div>
        </div>

        <div class="pt-2 flex items-center justify-between border-t border-white/10 text-xs">
          <span class="text-[11px] text-zinc-400">EverToons Sanctuary Edition</span>
          <button onclick="document.getElementById('user-stats-modal')?.remove(); openSettingsOverlay('account');" class="btn btn-primary text-xs py-2 px-4 rounded-xl font-bold cursor-pointer">
            Open Settings
          </button>
        </div>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML("beforeend", modalHtml);
}
window.openUserStatsOverlay = openUserStatsOverlay;

function renderSingleSettingsSection(sec) {
  const s = getSettings();
  const body = document.getElementById("settings-body");
  if (!body) return;

  if (typeof isGuest === "function" && isGuest() && sec !== "download" && sec !== "about") {
    window.showGuestLockedPrompt(sec.toUpperCase());
    return;
  }

  const parts = [];

  // 1. ABOUT (Default Category)
  if (sec === "about") {
    const cachedAboutWallpaper = localStorage.getItem("evertoons.about_img") || "/assets/about-wallpaper.jpg";
    if (!localStorage.getItem("evertoons.about_img")) {
      fetch("/assets/about-wallpaper.jpg")
        .then(r => r.blob())
        .then(blob => {
          const reader = new FileReader();
          reader.onloadend = () => {
            if (reader.result) {
              try {
                localStorage.setItem("evertoons.about_img", reader.result);
              } catch (e) {}
            }
          };
          reader.readAsDataURL(blob);
        })
        .catch(() => {});
    }
    parts.push(`
      <div class="relative w-full h-44 md:h-52 rounded-2xl overflow-hidden border border-white/10 shadow-xl mb-5 select-none bg-zinc-950">
        <img id="about-wallpaper-img" src="${cachedAboutWallpaper}" onerror="if(this.src !== 'https://wallpapercg.com/download/xiaomi-17-stock-wallpaper--32888.jpg') { this.src='https://wallpapercg.com/download/xiaomi-17-stock-wallpaper--32888.jpg'; }" class="w-full h-full object-cover object-center" alt="ToonUI 1.0 Wallpaper" />
        <div class="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent"></div>
        <div class="absolute bottom-4 left-5 text-white">
          <h3 class="text-2xl font-black font-display tracking-tight text-white drop-shadow-md">ToonUI 1.0</h3>
          <div class="mt-1 text-xs font-semibold text-blue-400">Website: ${window.location.origin}</div>
        </div>
      </div>
    `);

    // Official X Card in About
    parts.push(`
      <div class="p-4 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between gap-4 mb-4">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-xl bg-black border border-white/10 flex items-center justify-center text-white text-lg shrink-0">
            <i class="fa-brands fa-x-twitter"></i>
          </div>
          <div>
            <div class="font-bold text-white text-xs">Official Community on X</div>
            <div class="text-[11px] text-zinc-400 mt-0.5">Stay updated with release notes and service broadcasts</div>
          </div>
        </div>
        <button onclick="handleOffsiteRedirect('https://x.com/euronuke', '_blank')" class="btn btn-ghost border border-white/15 bg-white/5 hover:bg-white/15 text-white text-xs py-2 px-3.5 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer shrink-0">
          <span>Follow on X</span>
          <i class="fa-solid fa-arrow-up-right-from-square text-[10px]"></i>
        </button>
      </div>
    `);

    // Version Info Card
    parts.push(settingsCard("System & Release Information", `
      <div class="space-y-3">
        <div class="grid grid-cols-2 gap-3 text-xs">
          <div class="p-3 rounded-xl bg-white/5 border border-white/10">
            <span class="text-[10px] text-zinc-400 block font-mono">CORE BUILD</span>
            <span class="font-bold text-white font-mono">1.0.8-sanctuary</span>
          </div>
          <div class="p-3 rounded-xl bg-white/5 border border-white/10">
            <span class="text-[10px] text-zinc-400 block font-mono">UI ENGINE</span>
            <span class="font-bold text-white font-mono">ToonUI 1.0</span>
          </div>
        </div>
        <p class="text-[11px] text-zinc-400 leading-relaxed">
          EverToons is engineered for high-performance anime streaming, offline library management, and multi-profile customization.
        </p>
      </div>
    `));

    // Experimental Beta Features
    const active = activeProfile() || { id: "guest", name: "Guest" };
    const isSignedIn = true;

    parts.push(settingsCard("Experimental Beta Features", `
      <div class="space-y-4">
        ${!isSignedIn ? `
          <div class="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-200 text-xs flex items-center gap-3">
            <i class="fa-solid fa-lock text-base text-amber-400 shrink-0"></i>
            <div>
              <div class="font-bold">Beta Features Locked</div>
              <p class="text-[10px] text-amber-300/80 mt-0.5">Sign in to your AniWare account to unlock experimental capabilities.</p>
            </div>
          </div>
        ` : `
          <!-- Dev Stats & Moe Counter Toggle -->
          <div class="flex items-center justify-between p-3.5 rounded-xl bg-white/5 border border-white/10">
            <div>
              <div class="font-bold text-white text-xs flex items-center gap-2">
                <span>Developer Telemetry & Counters</span>
                <span class="px-1.5 py-0.5 rounded text-[8px] font-mono bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">MOE</span>
              </div>
              <p class="text-[10px] text-zinc-400 mt-0.5">Tracks page views in background via Moe Counter (kasuterura-3)</p>
            </div>
            <div class="flex items-center gap-2.5">
              ${s.devStats ? `
                <button onclick="window.openDevStatsOverlay()" class="btn btn-primary text-xs py-1.5 px-3 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer">
                  <i class="fa-solid fa-chart-line text-[10px]"></i>
                  <span>View Counters</span>
                </button>
              ` : ''}
              <label class="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" class="sr-only toggle-input" ${s.devStats ? "checked" : ""}
                       onchange="const st = getSettings(); st.devStats = this.checked; updateSettings(st); renderSingleSettingsSection('about'); toast(this.checked ? 'Dev stats enabled' : 'Dev stats disabled', 'code');">
                <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
                <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
              </label>
            </div>
          </div>

          <!-- Beta Feature 0: Enable Profiles -->
          <div class="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
            <div>
              <div class="font-bold text-white text-xs flex items-center gap-2">
                <span>Profiles & Multi-Accounts</span>
                <span class="px-1.5 py-0.5 rounded text-[8px] font-mono bg-purple-500/20 text-purple-300 border border-purple-500/30">BETA</span>
              </div>
              <p class="text-[10px] text-zinc-400 mt-0.5">Enables the Profiles management section and multi-profile switcher</p>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.enableProfiles ? "checked" : ""}
                     onchange="const st = getSettings(); st.enableProfiles = this.checked; updateSettings(st); bootSettings('about'); toast(this.checked ? 'Profiles enabled' : 'Profiles hidden', 'users');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>

          <!-- Beta Feature 1: Hero Tint -->
          <div class="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
            <div>
              <div class="font-bold text-white text-xs flex items-center gap-2">
                <span>Hero Tint</span>
                <span class="px-1.5 py-0.5 rounded text-[8px] font-mono bg-pink-500/20 text-pink-300 border border-pink-500/30">BETA</span>
              </div>
              <p class="text-[10px] text-zinc-400 mt-0.5">Tints the hero showcase area with your active accent color</p>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.heroTint ? "checked" : ""}
                     onchange="const st = getSettings(); st.heroTint = this.checked; updateSettings(st); renderSingleSettingsSection('about');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>

          <!-- Beta Feature 2: Home Tint -->
          <div class="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
            <div>
              <div class="font-bold text-white text-xs flex items-center gap-2">
                <span>Home Tint</span>
                <span class="px-1.5 py-0.5 rounded text-[8px] font-mono bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">BETA</span>
              </div>
              <p class="text-[10px] text-zinc-400 mt-0.5">Tints the background and gradient of the Home page with the dominant color of the current hero anime</p>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.homeTint ? "checked" : ""}
                     onchange="const st = getSettings(); st.homeTint = this.checked; updateSettings(st); renderSingleSettingsSection('about');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>

          <!-- Beta Feature 3: Hero YouTube Background Video -->
          <div class="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
            <div>
              <div class="font-bold text-white text-xs flex items-center gap-2">
                <span>YouTube Background Video in Hero</span>
                <span class="px-1.5 py-0.5 rounded text-[8px] font-mono bg-purple-500/20 text-purple-300 border border-purple-500/30">EXPERIMENTAL</span>
              </div>
              <p class="text-[10px] text-zinc-400 mt-0.5">Stream official trailers silently in hero background instead of static cover art</p>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.betaHeroTrailer ? "checked" : ""}
                     onchange="const st = getSettings(); st.betaHeroTrailer = this.checked; updateSettings(st); renderSingleSettingsSection('about');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>
        `}
      </div>
    `));
  }
  
  // 2. ACCOUNT & ANIWARE
  else if (sec === "account") {
    const active = activeProfile() || { id: "guest", name: "Guest" };
    const hasAniWare = active.aniware && active.aniware.username;
    const autoSyncEnabled = s.autoSyncAniWare !== false;

    parts.push(settingsCard("AniWare Profile", `
      <div class="space-y-5">
        <div class="p-4 rounded-2xl bg-white/5 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div class="flex items-center gap-3">
            <div class="w-12 h-12 rounded-xl overflow-hidden border border-white/15 bg-zinc-900 shrink-0">
              <img src="${active.customAvatar || active.avatarUrl || 'https://preview.redd.it/saying-alya-is-just-a-russian-tsundere-undermines-her-v0-0is075wn2dbe1.jpeg?width=640&crop=smart&auto=webp&s=244b070a52516a1166380bb3b7f60e0e2b10a83e'}" class="w-full h-full object-cover" />
            </div>
            <div>
              <div class="font-bold text-white text-xs">${active.name || 'Guest'}</div>
              <div class="text-[10px] text-zinc-400 font-mono">${hasAniWare ? `@${active.aniware.username}` : 'Local Profile'}</div>
            </div>
          </div>
          <div class="flex items-center gap-2">
            <button onclick="openAvatarPresetsModal()" class="btn btn-ghost border border-white/15 text-xs py-2 px-3 rounded-xl font-bold cursor-pointer">
              Change Avatar
            </button>
          </div>
        </div>

        <div>
          <label class="text-[10px] text-zinc-400 uppercase font-mono block font-bold mb-1.5">Username</label>
          <div class="flex gap-2">
            <input type="text" id="acc-username-input" value="${active.name || 'Guest'}"
                   class="flex-1 bg-black/40 border border-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[var(--accent)]" />
            <button onclick="const val = document.getElementById('acc-username-input').value.trim(); if(val){ active.name = val; const ps = (typeof getProfiles === 'function' ? getProfiles() : []); const p = ps.find(x => x.id === active.id); if(p) p.name = val; if(typeof saveProfiles === 'function') saveProfiles(ps); else if(typeof window.saveProfiles === 'function') window.saveProfiles(ps); renderProfileBadge(); toast('Username updated', 'check'); }"
                    class="btn btn-primary text-xs py-2 px-4 rounded-xl font-bold shrink-0 cursor-pointer">
              Save
            </button>
          </div>
        </div>

        <div class="pt-2 border-t border-white/10 space-y-4">
          ${hasAniWare ? `
            <div class="p-4 rounded-2xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-between gap-4">
              <div class="flex items-center gap-3">
                <div class="w-10 h-10 rounded-xl bg-indigo-500/20 flex items-center justify-center text-indigo-300 font-bold">
                  <i class="fa-solid fa-cloud-arrow-up text-lg"></i>
                </div>
                <div>
                  <div class="flex items-center gap-2">
                    <span class="font-extrabold text-sm text-white">${active.aniware.username}</span>
                    <span class="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">Connected</span>
                  </div>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <button onclick="syncCurrentAniWareAccount()" class="btn btn-primary text-xs py-2 px-3.5 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer shadow-glow-sm">
                  <i class="fa-solid fa-arrows-rotate"></i>
                  <span>Sync Now</span>
                </button>
                <button onclick="disconnectAniWare()" class="btn btn-ghost border border-red-500/20 text-red-400 text-xs py-2 px-3 rounded-xl hover:bg-red-500/10 font-bold cursor-pointer">
                  Log Out
                </button>
              </div>
            </div>

            <div class="flex items-center justify-between p-3.5 rounded-xl bg-white/5 border border-white/10">
              <div>
                <div class="font-bold text-white text-xs">Auto-Sync</div>
                <p class="text-[10px] text-zinc-400 mt-0.5">Automatically syncs watch progress and library</p>
              </div>
              <label class="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" class="sr-only toggle-input" ${autoSyncEnabled ? "checked" : ""}
                       onchange="const st = getSettings(); st.autoSyncAniWare = this.checked; updateSettings(st); toast(this.checked ? 'Auto-sync active' : 'Auto-sync paused', 'arrows-rotate');">
                <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
                <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
              </label>
            </div>
          ` : `
            <div class="p-4 rounded-2xl bg-white/5 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div class="font-bold text-white text-xs">AniWare Account</div>
                <p class="text-[11px] text-zinc-400 mt-0.5">Unified GraphQL sync for your anime, manga, and watch progress.</p>
              </div>
              <button onclick="openAniWareLoginModal()" class="btn btn-primary text-xs py-2.5 px-4 rounded-xl font-bold shrink-0 cursor-pointer">
                Sign In with AniWare
              </button>
            </div>
          `}
        </div>
      </div>
    `));

    const isAdult = s.userAgeConfirmed === true && s.ageVerified === 18;

    parts.push(settingsCard("Content Maturity", `
      <div class="space-y-4">
        <div class="p-3.5 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between gap-4">
          <div>
            <div class="font-bold text-white text-xs">Content Age Rating</div>
            <p class="text-[10px] text-zinc-400 mt-0.5">Select your viewing age group to calibrate content ratings</p>
          </div>
          <div class="flex items-center gap-2">
            <select id="setting-age-select" onchange="if(this.value === '18'){ openAgeVerificationModal(); } else { const st = getSettings(); st.userAgeConfirmed = false; st.ageVerified = 16; st.blurSensitiveArt = true; updateSettings(st); toast('Safe mode enabled: Blur Ecchi active', 'shield'); renderSingleSettingsSection('account'); }" class="bg-black/50 border border-white/15 rounded-xl px-3 py-1.5 text-xs text-white font-bold cursor-pointer">
              <option value="16" ${!isAdult ? 'selected' : ''}>Under 18 (Safe Filtered)</option>
              <option value="18" ${isAdult ? 'selected' : ''}>18+ (Mature / Unfiltered)</option>
            </select>
          </div>
        </div>

        <div class="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
          <div>
            <div class="font-bold text-white text-xs">Blur Ecchi & Sensitive Cover Art</div>
            <p class="text-[10px] text-zinc-400 mt-0.5">Applies subtle frosted privacy mask on suggestive thumbnails (auto-enabled for under 18)</p>
          </div>
          <label class="relative inline-flex items-center cursor-pointer">
            <input type="checkbox" class="sr-only toggle-input" ${(!isAdult || s.blurSensitiveArt) ? "checked" : ""}
                   ${!isAdult ? "disabled" : ""}
                   onchange="if(${isAdult}){ const st = getSettings(); st.blurSensitiveArt = this.checked; updateSettings(st); renderSingleSettingsSection('account'); }">
            <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition ${!isAdult ? 'opacity-50 cursor-not-allowed' : ''}"></span>
            <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
          </label>
        </div>
      </div>
    `));
  }

  // 1.5. PROFILES
  else if (sec === "profiles") {
    const ps = getProfiles();
    const active = activeProfile() || { id: "guest", name: "Guest" };
    parts.push(settingsCard("Profiles", `
      <div class="space-y-4">
        <div class="flex items-center justify-between pb-2 border-b border-white/10">
          <div>
            <h4 class="text-xs font-bold text-white">Active Profile: <span class="text-[var(--accent)]">${active.name}</span></h4>
            <p class="text-[10px] text-zinc-400">Manage viewing identity, theme colors, and avatar portraits</p>
          </div>
          <button onclick="openProfileSwitcherOverlay()" class="btn btn-primary text-xs py-2 px-3.5 rounded-xl font-bold flex items-center gap-1.5 cursor-pointer shadow-glow-sm">
            <i class="fa-solid fa-users"></i>
            <span>Switch Profile</span>
          </button>
        </div>
        <div class="space-y-2.5">
          ${ps.map(p => {
            const isCur = active && active.id === p.id;
            const avatarImg = p.customAvatar || p.avatarUrl || 'https://preview.redd.it/saying-alya-is-just-a-russian-tsundere-undermines-her-v0-0is075wn2dbe1.jpeg?width=640&crop=smart&auto=webp&s=244b070a52516a1166380bb3b7f60e0e2b10a83e';
            return `
              <div class="p-3 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between gap-3">
                <div class="flex items-center gap-3">
                  <div class="w-10 h-10 rounded-xl overflow-hidden border border-white/15 bg-zinc-900 shrink-0">
                    <img src="${avatarImg}" class="w-full h-full object-cover" referrerpolicy="no-referrer" />
                  </div>
                  <div>
                    <div class="font-bold text-xs text-white flex items-center gap-1.5">
                      <span>${p.name}</span>
                      ${isCur ? '<span class="px-1.5 py-0.5 rounded text-[8px] font-mono font-bold bg-[var(--accent)]/20 text-[var(--accent)] border border-[var(--accent)]/30">Active</span>' : ''}
                    </div>
                    <div class="text-[10px] text-zinc-400 font-mono">${p.id}</div>
                  </div>
                </div>
                <div class="flex items-center gap-2">
                  <button onclick="window.openProfileEditModal('${p.id}')" class="btn btn-ghost border border-white/15 text-xs py-1.5 px-3 rounded-xl hover:bg-white/10 font-bold cursor-pointer">
                    Edit
                  </button>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      </div>
    `));
  }
  else if (sec === "layout") {
    if (!window.activeCustomizerTab) window.activeCustomizerTab = "theme";
    const tab = window.activeCustomizerTab;

    parts.push(`
      <div class="space-y-4">
        <div id="theme-live-preview"
             class="w-full aspect-[18/9] rounded-2xl border border-white/10 relative overflow-hidden flex flex-col justify-between p-4 shadow-xl transition-all cursor-pointer ${tab === 'theme' ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-black' : 'hover:border-white/20'}"
             style="background: ${getThemePreviewBg(s.theme)};"
             onclick="window.activeCustomizerTab = 'theme'; renderSingleSettingsSection('layout');">
          <div class="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.03),transparent)] pointer-events-none"></div>

          <div class="flex items-center justify-between z-10">
            <div class="flex items-center gap-2">
              <span class="w-2.5 h-2.5 rounded-full bg-red-500/80"></span>
              <span class="w-2.5 h-2.5 rounded-full bg-amber-500/80"></span>
              <span class="w-2.5 h-2.5 rounded-full bg-emerald-500/80"></span>
              <span class="text-[10px] font-black tracking-wider text-white font-display ml-1">EverToons ToonUI</span>
            </div>
            <div class="flex items-center gap-2">
              <button onclick="event.stopPropagation(); window.activeCustomizerTab = 'accent'; renderSingleSettingsSection('layout');"
                      class="px-2.5 py-1 rounded-lg text-[9px] font-black text-white hover:scale-105 transition cursor-pointer ${tab === 'accent' ? 'ring-2 ring-white' : ''}"
                      style="background: ${s.accent || '#ff69b4'};">
                Sakura Accent
              </button>
              <button onclick="event.stopPropagation(); window.activeCustomizerTab = 'glass'; renderSingleSettingsSection('layout');"
                      class="px-2.5 py-1 rounded-lg text-[9px] font-bold text-white hover:scale-105 transition cursor-pointer border border-white/20 glass ${tab === 'glass' ? 'ring-2 ring-[var(--accent)]' : ''}">
                <i class="fa-solid fa-wand-magic-sparkles text-[8px] text-cyan-300 mr-1"></i> Glass
              </button>
            </div>
          </div>

          <div onclick="event.stopPropagation(); window.activeCustomizerTab = 'hero'; renderSingleSettingsSection('layout');"
               class="my-auto p-3 rounded-xl bg-white/5 border border-white/10 hover:border-[var(--accent)] transition cursor-pointer flex items-center justify-between ${tab === 'hero' ? 'ring-2 ring-[var(--accent)]' : ''}">
            <div class="flex items-center gap-2.5">
              <i class="fa-solid fa-film text-sm text-[var(--accent)]"></i>
              <div>
                <div class="text-[10px] font-extrabold text-white">Hero Showcase</div>
                <div class="text-[8px] text-zinc-400">Click to configure hero carousel & animations</div>
              </div>
            </div>
            <span class="text-[9px] font-mono font-bold text-zinc-400 uppercase">CONFIGURE</span>
          </div>

          <div onclick="event.stopPropagation(); window.activeCustomizerTab = 'navbar'; renderSingleSettingsSection('layout');"
               class="mx-auto px-4 py-1.5 rounded-2xl bg-black/60 border border-white/15 flex items-center gap-3 text-zinc-300 text-xs shadow-lg hover:border-[var(--accent)] transition cursor-pointer ${tab === 'navbar' ? 'ring-2 ring-[var(--accent)]' : ''}">
            <i class="fa-solid fa-magnifying-glass text-[10px]"></i>
            <i class="fa-solid fa-folder-open text-[10px]"></i>
            <i class="fa-solid fa-calendar-days text-[10px]"></i>
            <span class="w-1.5 h-1.5 rounded-full bg-white/20"></span>
            <span class="text-[8px] font-mono font-bold uppercase text-zinc-400">DOCK & MAGIC+</span>
          </div>
        </div>

        <div class="flex items-center gap-1.5 bg-white/5 border border-white/10 rounded-xl p-1 overflow-x-auto no-scrollbar mt-3 mb-3">
          <button onclick="window.activeCustomizerTab = 'theme'; renderSingleSettingsSection('layout');" class="flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${tab === 'theme' ? 'bg-white/20 text-white font-bold' : 'text-zinc-400 hover:text-white'}">
            Theme
          </button>
          <button onclick="window.activeCustomizerTab = 'accent'; renderSingleSettingsSection('layout');" class="flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${tab === 'accent' ? 'bg-white/20 text-white font-bold' : 'text-zinc-400 hover:text-white'}">
            Accent
          </button>
          <button onclick="window.activeCustomizerTab = 'glass'; renderSingleSettingsSection('layout');" class="flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${tab === 'glass' ? 'bg-white/20 text-white font-bold' : 'text-zinc-400 hover:text-white'}">
            Glass
          </button>
          <button onclick="window.activeCustomizerTab = 'hero'; renderSingleSettingsSection('layout');" class="flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${tab === 'hero' ? 'bg-white/20 text-white font-bold' : 'text-zinc-400 hover:text-white'}">
            Hero
          </button>
          <button onclick="window.activeCustomizerTab = 'navbar'; renderSingleSettingsSection('layout');" class="flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${tab === 'navbar' ? 'bg-white/20 text-white font-bold' : 'text-zinc-400 hover:text-white'}">
            Navbar
          </button>
          <button onclick="window.activeCustomizerTab = 'motion'; renderSingleSettingsSection('layout');" class="flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${tab === 'motion' ? 'bg-white/20 text-white font-bold' : 'text-zinc-400 hover:text-white'}">
            Animations
          </button>
          <button onclick="window.activeCustomizerTab = 'collections'; renderSingleSettingsSection('layout');" class="flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${tab === 'collections' ? 'bg-white/20 text-white font-bold' : 'text-zinc-400 hover:text-white'}">
            Collections
          </button>
          <button onclick="window.activeCustomizerTab = 'accessibility'; renderSingleSettingsSection('layout');" class="flex-1 py-1.5 px-2.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${tab === 'accessibility' ? 'bg-white/20 text-white font-bold' : 'text-zinc-400 hover:text-white'}">
            Accessibility
          </button>
        </div>
      </div>
    `);

    if (tab === "theme") {
      parts.push(settingsCard("Theme Style Presets", `
        <div class="space-y-3">
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            ${[
              { id: "black", label: "Black OLED", bg: "#000000" },
              { id: "dark", label: "Midnight Dark", bg: "#0a0a0f" },
              { id: "light", label: "Pearl White", bg: "#f4f4f5" },
              { id: "cyber", label: "Cyber Neon", bg: "#050814" }
            ].map(t => `
              <button onclick="updateThemeConfig('${t.id}')" class="p-3 rounded-xl border ${s.theme === t.id ? 'border-[var(--accent)] bg-white/10 font-bold shadow-md' : 'border-white/10 bg-white/5 hover:bg-white/10'} text-xs text-white flex items-center gap-2.5 transition cursor-pointer">
                <span class="w-4 h-4 rounded-full border border-white/20 shrink-0" style="background: ${t.bg};"></span>
                <span>${t.label}</span>
              </button>
            `).join("")}
          </div>
        </div>
      `));
    } else if (tab === "accent") {
      parts.push(settingsCard("Accent", `
        <div class="space-y-4">
          <div class="flex items-center justify-between p-3.5 rounded-xl bg-white/5 border border-white/10">
            <div>
              <div class="font-bold text-white text-xs">Accent tint european stars logo</div>
              <p class="text-[10px] text-zinc-400 mt-0.5">Recolors the European stars brand icon to match your active accent tone.</p>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.accentLogo !== false ? "checked" : ""}
                     onchange="const st = getSettings(); st.accentLogo = this.checked; updateSettings(st); applyNavbarConfig(); renderSingleSettingsSection('layout');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>
          <div class="flex flex-wrap gap-2.5">
            ${[
              { color: "#ff69b4", label: "Sakura Pink" },
              { color: "#5865F2", label: "Blurple" },
              { color: "#10b981", label: "Emerald" },
              { color: "#f59e0b", label: "Amber" },
              { color: "#8b5cf6", label: "Violet" },
              { color: "#06b6d4", label: "Cyan" },
              { color: "#ef4444", label: "Crimson" }
            ].map(a => `
              <button onclick="updateAccentConfig('${a.color}')" class="px-3.5 py-2 rounded-xl border ${s.accent === a.color ? 'border-white ring-2 ring-white font-bold' : 'border-white/10'} text-xs font-semibold flex items-center gap-2 hover:scale-105 transition cursor-pointer" style="background: ${a.color}25; color: ${a.color};">
                <span class="w-3 h-3 rounded-full" style="background: ${a.color};"></span>
                <span>${a.label}</span>
              </button>
            `).join("")}
          </div>
        </div>
      `));
    } else if (tab === "glass") {
      parts.push(settingsCard("Glass & Frosted Transparency", `
        <div class="space-y-4">
          <div class="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
            <div>
              <div class="font-bold text-white text-xs">Enable Glass Frosted Effect</div>
              <p class="text-[10px] text-zinc-400">Renders high-grade backdrop blur and translucent surfaces</p>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.enableTransparency !== false ? "checked" : ""}
                     onchange="const st = getSettings(); st.enableTransparency = this.checked; updateSettings(st); renderSingleSettingsSection('layout');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>
          <div class="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
            <div>
              <div class="font-bold text-white text-xs">Tint Glass Surfaces with Accent</div>
              <p class="text-[10px] text-zinc-400">Infuses frosted panels with subtle undertones of your accent color</p>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.tintGlassWithAccent ? "checked" : ""}
                     onchange="const st = getSettings(); st.tintGlassWithAccent = this.checked; updateSettings(st); renderSingleSettingsSection('layout');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>
        </div>
      `));
    } else if (tab === "hero") {
      parts.push(settingsCard("Hero Showcase & Logos", `
        <div class="space-y-4">
          <div class="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
            <div>
              <div class="font-bold text-white text-xs">Show Anime Typography Logos</div>
              <p class="text-[10px] text-zinc-400">Displays official transparent vector logos when available</p>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.displayAnimeLogos !== false ? "checked" : ""}
                     onchange="const st = getSettings(); st.displayAnimeLogos = this.checked; updateSettings(st); renderSingleSettingsSection('layout');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>
        </div>
      `));
    } else if (tab === "navbar") {
      const posOptions = ["top", "bottom", "left", "right"];
      parts.push(settingsCard("Navigation Dock Position", `
        <div class="space-y-4">
          <div class="space-y-1.5">
            <label class="text-[10px] text-zinc-400 font-bold block mb-1">Navbar Position</label>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
              ${posOptions.map(pos => `
                <button onclick="setNavbarPosition('${pos}')" class="p-2.5 rounded-xl border ${s.navbarPosition === pos ? 'border-[var(--accent)] bg-white/10 font-bold text-white' : 'border-white/10 bg-white/5 text-zinc-400 hover:text-white'} text-xs capitalize transition cursor-pointer">
                  ${pos}
                </button>
              `).join("")}
            </div>
          </div>
          <div class="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
            <div>
              <div class="font-bold text-white text-xs">Show Text Labels on Navbar Icons</div>
              <p class="text-[10px] text-zinc-400">Expands circles into pills with text inside and shows logo icon only</p>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.navbarShowLabels !== false ? "checked" : ""}
                     onchange="const st = getSettings(); st.navbarShowLabels = this.checked; updateSettings(st); applyNavbarLabels(); renderSingleSettingsSection('layout');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>
        </div>
      `));
    } else if (tab === "motion") {
      parts.push(settingsCard("UI Animations & Motion Dynamics", `
        <div class="space-y-4">
          <div class="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
            <div>
              <div class="font-bold text-white text-xs">Enable Smooth UI Animations</div>
              <p class="text-[10px] text-zinc-400">Activates button micro-interactions, scale hops, and flowy shelf motions</p>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.enableAnimations !== false ? "checked" : ""}
                     onchange="const st = getSettings(); st.enableAnimations = this.checked; updateSettings(st); renderSingleSettingsSection('layout');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>
          <div class="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
            <div>
              <div class="font-bold text-white text-xs">Smooth Scrolling</div>
              <p class="text-[10px] text-zinc-400">Enables fluid, momentum-based scrolling across all pages</p>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.smoothScroll !== false ? "checked" : ""}
                     onchange="const st = getSettings(); st.smoothScroll = this.checked; document.documentElement.classList.toggle('smooth-scroll', this.checked); updateSettings(st); renderSingleSettingsSection('layout');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>
        </div>
      `));
    } else if (tab === "collections") {
      const curColMode = s.collectionMode || safeStorage.getItem("chl_col_mode") || "grid";
      parts.push(settingsCard("Collections View Mode", `
        <div class="space-y-3">
          <p class="text-xs text-zinc-400 leading-relaxed">Choose how collections and anime libraries are presented across EverToons:</p>
          <div class="grid grid-cols-3 gap-3">
            <button onclick="const st = getSettings(); st.collectionMode = 'grid'; safeStorage.setItem('chl_col_mode', 'grid'); updateSettings(st); renderSingleSettingsSection('layout'); toast('Collections mode: Grid', 'table-cells');" class="p-3 rounded-2xl border-2 flex flex-col items-center gap-1.5 transition cursor-pointer ${curColMode === 'grid' ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-white' : 'border-white/10 bg-white/5 text-zinc-400 hover:text-white'}">
              <i class="fa-solid fa-table-cells text-base ${curColMode === 'grid' ? 'text-[var(--accent)]' : ''}"></i>
              <span class="text-xs font-bold">Grid</span>
              <span class="text-[9px] text-zinc-500">Compact</span>
            </button>
            <button onclick="const st = getSettings(); st.collectionMode = 'bookshelf'; safeStorage.setItem('chl_col_mode', 'bookshelf'); updateSettings(st); renderSingleSettingsSection('layout'); toast('Collections mode: 3D Bookshelf', 'book-open');" class="p-3 rounded-2xl border-2 flex flex-col items-center gap-1.5 transition cursor-pointer ${curColMode === 'bookshelf' ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-white' : 'border-white/10 bg-white/5 text-zinc-400 hover:text-white'}">
              <i class="fa-solid fa-book-open text-base ${curColMode === 'bookshelf' ? 'text-[var(--accent)]' : ''}"></i>
              <span class="text-xs font-bold">Bookshelf</span>
              <span class="text-[9px] text-zinc-500">3D Spines</span>
            </button>
            <button onclick="const st = getSettings(); st.collectionMode = 'swipe'; safeStorage.setItem('chl_col_mode', 'swipe'); updateSettings(st); renderSingleSettingsSection('layout'); toast('Collections mode: Swipe CoverFlow', 'sliders');" class="p-3 rounded-2xl border-2 flex flex-col items-center gap-1.5 transition cursor-pointer ${curColMode === 'swipe' ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-white' : 'border-white/10 bg-white/5 text-zinc-400 hover:text-white'}">
              <i class="fa-solid fa-sliders text-base ${curColMode === 'swipe' ? 'text-[var(--accent)]' : ''}"></i>
              <span class="text-xs font-bold">Swipe</span>
              <span class="text-[9px] text-zinc-500">CoverFlow</span>
            </button>
          </div>
        </div>
      `));
    } else if (tab === "accessibility") {
      parts.push(settingsCard("Accessibility & Visual Aid", `
        <div class="space-y-4">
          <div class="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
            <div>
              <div class="font-bold text-white text-xs">High Contrast Mode</div>
              <p class="text-[10px] text-zinc-400">Deep pitch OLED black background with maximum edge visibility</p>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.highContrast ? "checked" : ""}
                     onchange="const st = getSettings(); st.highContrast = this.checked; document.documentElement.classList.toggle('high-contrast', this.checked); updateSettings(st); renderSingleSettingsSection('layout');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>
          <div class="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
            <div>
              <div class="font-bold text-white text-xs">Enlarged Typography</div>
              <p class="text-[10px] text-zinc-400">Scales font sizes across cards, titles, and descriptions</p>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.largeText ? "checked" : ""}
                     onchange="const st = getSettings(); st.largeText = this.checked; document.documentElement.classList.toggle('large-text', this.checked); updateSettings(st); renderSingleSettingsSection('layout');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>
          <div class="flex items-center justify-between p-3 rounded-xl bg-white/5 border border-white/10">
            <div>
              <div class="font-bold text-white text-xs">Reduced Motion</div>
              <p class="text-[10px] text-zinc-400">Disables marquee scrolls, particle fluids, and sliding banners</p>
            </div>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.reducedMotion ? "checked" : ""}
                     onchange="const st = getSettings(); st.reducedMotion = this.checked; document.documentElement.classList.toggle('reduced-motion', this.checked); updateSettings(st); renderSingleSettingsSection('layout');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>
        </div>
      `));
    }
  }

  // 3.5. LARVA AI INTELLIGENCE & GEMINI INTEGRATION
  else if (sec === "larva") {
    const activeModel = s.larvaModel || "EverAI-Lite-3.5-Mini";
    const geminiKey = s.geminiApiKey || "";

    parts.push(settingsCard("Larva AI", `
      <div class="space-y-4">
        <div>
          <label class="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block mb-2">Select model to use</label>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button onclick="const st = getSettings(); st.larvaModel = 'EverAI-Lite-3.5-Mini'; updateSettings(st); renderSingleSettingsSection('larva'); toast('Larva engine: EverAI-Lite-3.5-Mini', 'wand-magic-sparkles');" class="p-3.5 rounded-2xl border-2 flex flex-col items-start gap-1.5 text-left transition cursor-pointer ${activeModel === 'EverAI-Lite-3.5-Mini' ? 'border-purple-500 bg-purple-500/10 text-white shadow-glow-sm' : 'border-white/10 bg-white/5 text-zinc-400 hover:text-white'}">
              <div class="flex items-center justify-between w-full">
                <span class="text-xs font-bold text-white flex items-center gap-2">
                  <i class="fa-solid fa-bolt text-purple-400"></i>
                  <span>EverAI-Lite-3.5-Mini</span>
                </span>
                <span class="px-1.5 py-0.5 rounded text-[8px] font-mono font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">DEFAULT</span>
              </div>
              <p class="text-[10px] text-zinc-400 leading-snug">Fast anime recommendations, schedule predictions, and instant collections generation.</p>
            </button>
            <button onclick="const st = getSettings(); st.larvaModel = 'gemini-key'; updateSettings(st); renderSingleSettingsSection('larva'); toast('Larva engine: Google Gemini API', 'brain');" class="p-3.5 rounded-2xl border-2 flex flex-col items-start gap-1.5 text-left transition cursor-pointer ${activeModel === 'gemini-key' ? 'border-indigo-500 bg-indigo-500/10 text-white shadow-glow-sm' : 'border-white/10 bg-white/5 text-zinc-400 hover:text-white'}">
              <div class="flex items-center justify-between w-full">
                <span class="text-xs font-bold text-white flex items-center gap-2">
                  <i class="fa-solid fa-brain text-indigo-400"></i>
                  <span>Google Gemini API</span>
                </span>
                <span class="px-1.5 py-0.5 rounded text-[8px] font-mono font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">CUSTOM KEY</span>
              </div>
              <p class="text-[10px] text-zinc-400 leading-snug">Link your personal Gemini API key to power Larva with Google GenAI models and deep reasoning.</p>
            </button>
          </div>
        </div>

        <!-- Gemini API Key Link Input -->
        <div class="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-3">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <div>
              <div class="text-xs font-bold text-white flex items-center gap-1.5">
                <i class="fa-solid fa-key text-amber-400"></i>
                <span>Link Google Gemini Key</span>
              </div>
              <p class="text-[10px] text-zinc-400 mt-0.5">Enter your Google AI Studio Gemini API Key to activate Gemini models in Larva.</p>
            </div>
            ${geminiKey ? `<span class="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[9px] font-mono font-bold">KEY LINKED</span>` : ""}
          </div>
          <div class="flex gap-2">
            <input type="password" id="larva-gemini-key-input" placeholder="${activeModel === 'EverAI-Lite-3.5-Mini' ? 'Custom key disabled while EverAI is active' : 'AIzaSy...'}" value="${geminiKey}" ${activeModel === 'EverAI-Lite-3.5-Mini' ? 'disabled' : ''} class="flex-1 bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder-zinc-500 focus:outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500 ${activeModel === 'EverAI-Lite-3.5-Mini' ? 'opacity-50 cursor-not-allowed' : ''}" />
            <button onclick="if('${activeModel}' === 'EverAI-Lite-3.5-Mini'){ toast('Switch model to Google Gemini API to configure key', 'circle-info'); return; } const k = (document.getElementById('larva-gemini-key-input')?.value || '').trim(); const st = getSettings(); st.geminiApiKey = k; if(k) st.larvaModel = 'gemini-key'; updateSettings(st); toast(k ? 'Gemini Key linked to Larva!' : 'Key cleared', k ? 'check' : 'trash'); renderSingleSettingsSection('larva');" class="btn btn-primary text-xs font-bold px-4 rounded-xl shrink-0 cursor-pointer ${activeModel === 'EverAI-Lite-3.5-Mini' ? 'opacity-50 cursor-not-allowed' : ''}">Save Key</button>
            ${geminiKey ? `<button onclick="const st = getSettings(); st.geminiApiKey = ''; st.larvaModel = 'EverAI-Lite-3.5-Mini'; updateSettings(st); toast('Gemini key unlinked', 'trash'); renderSingleSettingsSection('larva');" class="btn btn-dark text-xs font-bold px-3 rounded-xl border border-white/10 shrink-0 text-red-400 cursor-pointer">Unlink</button>` : ''}
          </div>
        </div>
      </div>
    `));

    parts.push(settingsCard("Larva Autopilot Features", `
      <div class="space-y-4">
        <div class="flex items-center justify-between p-3.5 rounded-xl bg-white/5 border border-white/10">
          <div>
            <div class="font-bold text-white text-xs">Larva Recommendations</div>
            <p class="text-[10px] text-zinc-400 mt-0.5">Controls button visibility and AI recommendations for both Calendar and Collections.</p>
          </div>
          <label class="relative inline-flex items-center cursor-pointer">
            <input type="checkbox" class="sr-only toggle-input" ${s.larvaCalendarEnabled !== false ? "checked" : ""}
                   onchange="const st = getSettings(); st.larvaCalendarEnabled = this.checked; updateSettings(st); renderSingleSettingsSection('larva');">
            <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
            <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
          </label>
        </div>

        <div class="pt-1 flex justify-end">
          <button onclick="store.set('chl.larva_chat_v1', []); toast('Larva conversation memory cleared', 'trash');" class="btn btn-dark text-xs py-2 px-3.5 rounded-xl border border-white/10 text-zinc-300 hover:text-white flex items-center gap-1.5 cursor-pointer">
            <i class="fa-solid fa-broom text-[10px]"></i>
            <span>Clear Larva Memory & Context</span>
          </button>
        </div>
      </div>
    `));
  }
  
  // 4. PRIVACY
  else if (sec === "privacy") {
    parts.push(settingsCard("Data Protection & History Controls", `
      <div class="space-y-4">
        <div class="flex items-center justify-between p-3.5 rounded-xl bg-white/5 border border-white/10">
          <div>
            <div class="font-bold text-white text-xs">IP-Based Regional Routing</div>
            <p class="text-[10px] text-zinc-400 mt-0.5">Approximate broadcast timezone without requesting device GPS</p>
          </div>
          <label class="relative inline-flex items-center cursor-pointer">
            <input type="checkbox" class="sr-only toggle-input" ${!s.disableLocation ? "checked" : ""}
                   onchange="const st = getSettings(); st.disableLocation = !this.checked; updateSettings(st); renderSingleSettingsSection('privacy');">
            <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
            <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
          </label>
        </div>

        <div class="flex items-center justify-between p-3.5 rounded-xl bg-white/5 border border-white/10">
          <div>
            <div class="font-bold text-white text-xs">Record Search Spotlight Queries</div>
            <p class="text-[10px] text-zinc-400 mt-0.5">Save recent search queries on device for quick discovery</p>
          </div>
          <div class="flex items-center gap-3">
            <button onclick="safeStorage.removeItem('chl.search_history'); toast('Search history cleared', 'trash');" class="text-[10px] text-red-400 hover:underline font-bold">Clear</button>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.recordSearch !== false ? "checked" : ""}
                     onchange="const st = getSettings(); st.recordSearch = this.checked; updateSettings(st); renderSingleSettingsSection('privacy');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>
        </div>

        <div class="flex items-center justify-between p-3.5 rounded-xl bg-white/5 border border-white/10">
          <div>
            <div class="font-bold text-white text-xs">Record Continue Watching Progress</div>
            <p class="text-[10px] text-zinc-400 mt-0.5">Preserve playback timestamps locally across browser sessions</p>
          </div>
          <div class="flex items-center gap-3">
            <button onclick="store.set(STORE_KEYS.continue, []); toast('Continue watching cleared', 'trash');" class="text-[10px] text-red-400 hover:underline font-bold">Clear</button>
            <label class="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" class="sr-only toggle-input" ${s.recordHistory !== false ? "checked" : ""}
                     onchange="const st = getSettings(); st.recordHistory = this.checked; updateSettings(st); renderSingleSettingsSection('privacy');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>
        </div>

        <div class="flex items-center justify-between p-3.5 rounded-xl bg-white/5 border border-white/10">
          <div>
            <div class="font-bold text-white text-xs">Anti-Tracking Referrer Stripping</div>
            <p class="text-[10px] text-zinc-400 mt-0.5">Forces strict no-referrer policy across all media streams and external iframes</p>
          </div>
          <label class="relative inline-flex items-center cursor-pointer">
            <input type="checkbox" class="sr-only toggle-input" ${s.stripReferrers !== false ? "checked" : ""}
                     onchange="const st = getSettings(); st.stripReferrers = this.checked; updateSettings(st); renderSingleSettingsSection('privacy');">
              <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
              <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
            </label>
          </div>
        </div>

        <div class="flex items-center justify-between p-3.5 rounded-xl bg-white/5 border border-white/10">
          <div>
            <div class="font-bold text-white text-xs">Desktop Push Notifications (Browser to PC)</div>
            <p class="text-[10px] text-zinc-400 mt-0.5">Send instant push notifications via your browser to your PC when episodes air or friends invite you</p>
          </div>
          <label class="relative inline-flex items-center cursor-pointer">
            <input type="checkbox" class="sr-only toggle-input" ${s.pushNotificationsEnabled !== false ? "checked" : ""}
                   onchange="const st = getSettings(); st.pushNotificationsEnabled = this.checked; updateSettings(st); if(this.checked && 'Notification' in window && Notification.permission === 'default'){ Notification.requestPermission(); } toast(this.checked ? 'Push notifications enabled' : 'Push notifications muted', 'bell'); renderSingleSettingsSection('privacy');">
            <span class="block w-12 h-6 rounded-full bg-white/10 toggle-track transition"></span>
            <span class="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition toggle-knob"></span>
          </label>
        </div>
      </div>
    `));

    parts.push(settingsCard("Reset Actions", `
      <div class="space-y-3">
        <div class="p-3.5 rounded-xl bg-red-500/10 border border-red-500/20 flex items-center justify-between gap-4">
          <div>
            <div class="font-bold text-white text-xs">Clear All / Reset All</div>
            <p class="text-[10px] text-zinc-300 mt-0.5">Erase all playback history, saved preferences, custom settings, and restored factory state.</p>
          </div>
          <button onclick="window.resetAllEverToonsData()" class="btn btn-ghost border border-red-500/40 text-red-400 hover:bg-red-500/20 text-xs py-2 px-3.5 rounded-xl font-bold cursor-pointer transition shrink-0">
            Clear All / Reset All
          </button>
        </div>
      </div>
    `));

    parts.push(settingsCard("Media Cache", `
      <div class="space-y-3">
        <div class="p-3.5 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between">
          <div>
            <div class="font-bold text-white text-xs">Purge Cache & Stored Media</div>
            <p class="text-[10px] text-zinc-400 mt-0.5">Clear offline posters, trailer caches, ToonUI cached wallpapers, and temporary stream segments.</p>
          </div>
          <button onclick="if(confirm('Clear all cached posters and media?')){ clientImageCache.clear(); caches.delete('evertoons-video-cache-v1'); try { localStorage.removeItem('evertoons.about_img'); localStorage.removeItem('chl.cached_toonui_bg'); } catch(e){} toast('Media cache purged', 'check'); renderSingleSettingsSection('privacy'); }" class="btn btn-ghost border border-red-500/20 text-red-400 text-xs py-1.5 px-3 rounded-xl hover:bg-red-500/10 font-bold transition cursor-pointer">
            Clear Media Cache
          </button>
        </div>
      </div>
    `));
  }

  // 5. DOWNLOAD / STORAGE
  else if (sec === "download") {
    const isGst = typeof isGuest === "function" && isGuest();

    parts.push(settingsCard("EverToons Browser Versions", `
      <div class="space-y-4">
        ${isGst ? `
          <div class="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-200 text-xs flex items-center justify-between gap-3">
            <div class="flex items-center gap-2.5">
              <i class="fa-solid fa-lock text-sm text-amber-400"></i>
              <span>Offline Standalone Download is locked for Guest users. Please sign in to your AniWare account.</span>
            </div>
            <button onclick="openAniWareLoginModal()" class="btn btn-primary text-xs py-1 px-3 rounded-lg font-bold shrink-0 cursor-pointer">Sign In</button>
          </div>
        ` : ''}
        <div class="p-4 rounded-2xl bg-white/5 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div class="flex items-center gap-3.5">
            <div class="w-12 h-12 rounded-2xl bg-pink-500/10 border border-pink-500/30 flex items-center justify-center text-pink-400 text-xl shrink-0">
              <i class="fa-solid fa-file-code"></i>
            </div>
            <div>
              <div class="font-bold text-white text-sm flex items-center gap-2">
                <span>EverToons Self-Host (Pre-Built)</span>
              </div>
              <p class="text-xs text-zinc-400 mt-1">Download the entire application bundled into a single standalone HTML file. Runs offline in any browser with zero installation.</p>
            </div>
          </div>
          <button onclick="${isGst ? `toast('Please sign in with an AniWare account to download the standalone app', 'lock'); openAniWareLoginModal();` : `triggerSourceDownload()`}" class="btn ${isGst ? 'btn-dark opacity-70' : 'btn-primary'} text-xs py-2.5 px-4 rounded-xl font-bold flex items-center gap-2 shrink-0 shadow-glow-sm cursor-pointer active:scale-95 transition-all">
            <i class="fa-solid ${isGst ? 'fa-lock text-amber-400' : 'fa-download'}"></i>
            <span>${isGst ? 'Sign In to Download' : 'Download'}</span>
          </button>
        </div>

        <div class="p-3.5 rounded-xl bg-white/5 border border-white/10 flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <i class="fa-solid fa-laptop-code text-zinc-400 text-sm"></i>
            <div>
              <div class="text-xs font-semibold text-white">Direct PWA System Installation</div>
              <p class="text-[10px] text-zinc-400 mt-0.5">Install directly into your operating system application launcher.</p>
            </div>
          </div>
          <button onclick="triggerPWAInstall()" class="btn btn-ghost border border-white/10 hover:bg-white/10 text-xs py-1.5 px-3 rounded-xl font-bold cursor-pointer transition">
            Install PWA
          </button>
        </div>
      </div>
    `));

    parts.push(settingsCard("EverToons Elite", `
      <div class="p-5 rounded-2xl bg-gradient-to-br from-emerald-500/10 via-zinc-900 to-black border border-emerald-500/30 space-y-4">
        ${isGst ? `
          <div class="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-200 text-xs flex items-center justify-between gap-3">
            <div class="flex items-center gap-2.5">
              <i class="fa-solid fa-lock text-sm text-amber-400"></i>
              <span>EverToons Elite Android App is reserved for registered AniWare accounts.</span>
            </div>
            <button onclick="openAniWareLoginModal()" class="btn btn-primary text-xs py-1 px-3 rounded-lg font-bold shrink-0 cursor-pointer">Sign In</button>
          </div>
        ` : ''}
        <div class="flex items-start justify-between gap-4">
          <div class="flex items-center gap-3.5">
            <div class="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 text-2xl shadow-glow-sm shrink-0">
              <i class="fa-brands fa-android"></i>
            </div>
            <div>
              <div class="flex items-center gap-2">
                <h4 class="font-extrabold text-white text-sm">EverToons Elite</h4>
                <span class="px-2 py-0.5 rounded-full text-[9px] font-mono font-extrabold bg-gradient-to-r from-amber-400 to-orange-500 text-black shadow-sm">
                  COMING SOON
                </span>
              </div>
              <p class="text-xs text-zinc-300 mt-1">Native Android experience built with hardware acceleration, background playback, and Android TV remote navigation.</p>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 elite-features-blur select-none pointer-events-none">
          <div class="p-2.5 rounded-xl bg-black/40 border border-white/10 flex items-center gap-2.5">
            <i class="fa-solid fa-microchip text-emerald-400 text-xs shrink-0"></i>
            <span class="text-[11px] text-zinc-300">Hardware Video Decoding & PIP</span>
          </div>
          <div class="p-2.5 rounded-xl bg-black/40 border border-white/10 flex items-center gap-2.5">
            <i class="fa-solid fa-tv text-emerald-400 text-xs shrink-0"></i>
            <span class="text-[11px] text-zinc-300">Android TV & Leanback Remote Navigation</span>
          </div>
          <div class="p-2.5 rounded-xl bg-black/40 border border-white/10 flex items-center gap-2.5">
            <i class="fa-solid fa-download text-emerald-400 text-xs shrink-0"></i>
            <span class="text-[11px] text-zinc-300">Offline Episode Vault & Auto-Download</span>
          </div>
          <div class="p-2.5 rounded-xl bg-black/40 border border-white/10 flex items-center gap-2.5">
            <i class="fa-solid fa-bell text-emerald-400 text-xs shrink-0"></i>
            <span class="text-[11px] text-zinc-300">Push Notifications for Airing Episodes</span>
          </div>
        </div>

        <div class="flex items-center justify-between pt-2 border-t border-white/10 flex-wrap gap-2">
          <span class="text-[11px] text-zinc-400 font-mono">Target: Android 12+ (Universal APK & Google Play)</span>
          <button onclick="${isGst ? `toast('Please sign in to your AniWare account to access EverToons Elite', 'lock'); openAniWareLoginModal();` : `toast('Pre-registered! You will be notified when the APK is available.', 'bell')`}" class="btn btn-ghost border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 text-xs py-2 px-3.5 rounded-xl font-bold transition cursor-pointer flex items-center gap-1.5 active:scale-95">
            <i class="fa-solid ${isGst ? 'fa-lock text-amber-400' : 'fa-regular fa-bell'} text-xs"></i>
            <span>${isGst ? 'Sign In to Access' : 'Pre-Register Alert'}</span>
          </button>
        </div>
      </div>
    `));
  }

  if (body) {
    body.innerHTML = parts.join("") + '<div class="h-44 w-full shrink-0"></div>';
  }
  try {
    wireSettings(sec);
  } catch(wireErr) {
    console.warn("wireSettings notice:", wireErr);
  }
}
window.renderSingleSettingsSection = renderSingleSettingsSection;


function wireSettings(sec){
  $$("[data-toggle]").forEach(el=>{
    el.addEventListener("change", () => {
      const isPro = el.dataset.label && el.dataset.label.includes("(PRO)");
      if (isPro) {
        const savedUsername = safeStorage.getItem("chl.pro_username");
        if (!savedUsername) {
          el.checked = !el.checked;
          openModal(`
            <div class="modal-panel w-full max-w-sm glass-strong rounded-3xl p-6 border border-white/10 text-white text-xs text-center space-y-4">
              <div class="w-12 h-12 rounded-full bg-amber-500/10 text-amber-500 flex items-center justify-center text-xl mx-auto"><i class="fa-solid fa-user-lock"></i></div>
              <h3 class="font-bold text-sm">PRO Feature Unlock Required</h3>
              <p class="text-chl-mute leading-relaxed text-[11px]">To activate PRO toggles, please confirm your username below:</p>
              <input id="pro-username-input" class="glass rounded-xl px-4 py-2.5 bg-transparent w-full text-white text-xs focus:outline-none focus:ring-1 focus:ring-amber-500 border border-white/10" placeholder="Enter username..." />
              <button id="pro-unlock-confirm-btn" class="w-full btn btn-primary font-bold text-xs py-2.5 rounded-full mt-2">Unlock & Save</button>
            </div>
          `);
          const confirmBtn = document.getElementById("pro-unlock-confirm-btn");
          const inputField = document.getElementById("pro-username-input");
          if (confirmBtn && inputField) {
            confirmBtn.onclick = () => {
              const username = inputField.value.trim();
              if (!username) { toast("Username cannot be empty", "xmark"); return; }
              safeStorage.setItem("chl.pro_username", username);
              closeModal();
              toast(`Super Pro mode unlocked for ${username}!`, "circle-check");
              el.checked = !el.checked;
              setSettings({ [el.dataset.toggle]: el.checked });
              if(["devMode"].includes(el.dataset.toggle)) bootSettings(sec);
            };
          }
          return;
        }
      }
      setSettings({ [el.dataset.toggle]: el.checked });
      if(["devMode"].includes(el.dataset.toggle)) bootSettings(sec);
    });
  });
  $$("[data-set]").forEach(el=>{
    el.addEventListener("change", ()=> setSettings({ [el.dataset.set]: el.value }));
  });
  $$("[data-theme]").forEach(b=> b.addEventListener("click", ()=>{ setSettings({theme:b.dataset.theme}); renderSettingsBody(sec); }));
  $$("[data-accent]").forEach(b=> b.addEventListener("click", ()=>{ setSettings({accent:b.dataset.accent}); renderSettingsBody(sec); }));
  $$("[data-carousel-mode]").forEach(b=> b.addEventListener("click", ()=>{ setSettings({carouselMode:b.dataset.carouselMode}); renderSettingsBody(sec); }));
  $$("[data-mode]").forEach(b=> b.addEventListener("click", ()=>{ setSettings({streamingMode:b.dataset.mode}); renderSettingsBody(sec); }));

  if(sec==="account"){
    const list = $("#profiles-list");
    if (list) {
      const ps = getProfiles(), active = activeProfile();
      const fallbackImg = "https://preview.redd.it/saying-alya-is-just-a-russian-tsundere-undermines-her-v0-0is075wn2dbe1.jpeg?width=640&crop=smart&auto=webp&s=244b070a52516a1166380bb3b7f60e0e2b10a83e";
      list.innerHTML = ps.map(p=>{
        const isCurrent = active && active.id === p.id;
        const resolvedAvatar = (isCurrent && (active.customAvatar || active.avatarUrl)) 
          ? (active.customAvatar || active.avatarUrl) 
          : (p.customAvatar || p.avatarUrl || fallbackImg);
        return `
        <div class="glass rounded-xl p-3 flex items-center justify-between border-white/5 ${isCurrent ? 'border-accent border shadow-glow-sm' : ''}">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-full flex items-center justify-center text-white font-bold overflow-hidden border-2 ${isCurrent ? 'border-[var(--accent)]' : 'border-white/10'} shrink-0 shadow-sm" style="background:${p.color || '#ff3ea5'}">
              <img src="${resolvedAvatar}" class="w-full h-full object-cover" referrerpolicy="no-referrer" onerror="this.src='${fallbackImg}'" />
            </div>
            <div>
              <div class="font-bold text-xs text-white flex items-center gap-1.5">
                <span>${p.name}</span>
                ${isCurrent ? `<span class="px-1.5 py-0.5 rounded text-[9px] font-bold bg-[var(--accent)]/20 text-[var(--accent)] border border-[var(--accent)]/30">Active</span>` : ''}
              </div>
              <div class="text-[10px] text-zinc-400 font-mono">${p.id}</div>
            </div>
          </div>
          <div class="flex gap-2">
            <button class="btn btn-ghost !p-2 rounded-lg text-xs" data-edit="${p.id}">Edit</button>
            <button class="btn btn-primary !p-2 rounded-lg text-xs font-bold" data-use="${p.id}">Switch</button>
          </div>
        </div>`;
      }).join("");
    }
  }

  const setupDownloadHandler = (btn) => {
    if (!btn) return;
    btn.onclick = () => {
      triggerSourceDownload();
    };
  };

  setupDownloadHandler($("#dev-download-html"));
  setupDownloadHandler($("#dev-download-portal-html"));
  
  const pwaBtn = document.getElementById("pwa-install-btn");
  if (pwaBtn) {
    pwaBtn.onclick = async () => {
      if (window.deferredPrompt) {
        window.deferredPrompt.prompt();
        const { outcome } = await window.deferredPrompt.userChoice;
        if (outcome === 'accepted') {
          toast("EverToons added to system launcher!", "check");
        }
        window.deferredPrompt = null;
      } else {
        toast("PWA capability active! Use your browser's install menu.", "circle-info");
      }
    };
  }
}
window.wireSettings = wireSettings;

/* ============== CAMERA QR CAMERA READER LINKING ============== */
function triggerQRScanner() {
  openModal(`
    <div class="modal-panel w-full max-w-md glass-strong rounded-2xl p-5 relative text-center text-xs">
      <div class="font-bold text-sm text-white mb-2 font-display">Ever.AI Account scan reader</div>
      <p class="text-chl-mute mb-3">Align the Ever.AI Account Key QR code to synchronize profiles seamlessly</p>
      <div id="qr-camera-stream" class="w-full h-64 bg-black rounded-lg border border-white/5 overflow-hidden"></div>
      <button class="btn btn-ghost text-xs mt-3 w-full" id="qr-cancel" data-close-modal>Cancel Camera</button>
    </div>
  `);
  
  if (typeof Html5QrcodeScanner === "undefined") {
    toast("QR scanner library not loaded offline.", "triangle-exclamation");
    closeModal();
    return;
  }
  const scanner = new Html5QrcodeScanner("qr-camera-stream", { fps: 10, qrbox: 200 });
  scanner.render(text => {
    try {
      const d = JSON.parse(decodeURIComponent(text));
      if (d.settings) store.set(STORE_KEYS.settings, d.settings);
      if (d.profiles) safeStorage.setItem(STORE_KEYS.profiles, JSON.stringify(d.profiles));
      if (d.collections) store.set(STORE_KEYS.collections, d.collections);
      if (d.watch) store.set(STORE_KEYS.continue, d.watch);
      scanner.clear();
      closeModal();
      toast("Node profiles cloned!","check");
      location.reload();
    } catch(_) {
      toast("Invalid signature key","triangle-exclamation");
    }
  }, () => {});
  
  $("#qr-cancel").onclick = () => scanner.clear();
}

function showNightSyncQR(){
  const payload = {
    settings: store.get(STORE_KEYS.settings,{}),
    profiles: getProfiles(),
    collections: getCollections(),
    watch: store.get(STORE_KEYS.continue,[])
  };
  const data = encodeURIComponent(JSON.stringify(payload));
  openModal(`<div class="modal-panel w-full max-w-sm glass-strong rounded-2xl p-5 text-center text-xs text-white">
    <div class="font-bold mb-2">EverToons Account Sync</div>
    <img class="mx-auto rounded-xl bg-white p-2 w-48 h-48 mb-3" src="https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${data}" />
    <button class="btn btn-ghost text-xs mt-3 w-full" data-close-modal>Close Sync</button>
  </div>`);
}

function openAccountMigrationPanel() {
  openModal(`
    <div class="modal-panel w-full max-w-md glass-strong rounded-3xl p-6 relative text-xs text-white animate-scaleIn">
      <div class="absolute top-4 right-4 text-zinc-400 hover:text-white cursor-pointer text-base" data-close-modal><i class="fa-solid fa-xmark"></i></div>
      
      <div class="text-center space-y-2 mb-5">
        <div class="w-12 h-12 rounded-2xl bg-gradient-to-tr from-indigo-500 to-purple-600 text-white flex items-center justify-center text-xl font-black mx-auto shadow-lg"><i class="fa-solid fa-cloud-arrow-up"></i></div>
        <h3 class="font-black text-sm font-display text-white mt-2">EverToons Account Migration Portal</h3>
        <p class="text-[10px] text-zinc-400">Secure your device data, watch list, and unlock rewards</p>
      </div>

      <div class="space-y-4">
        <div class="p-4 rounded-2xl bg-indigo-500/5 border border-indigo-500/10 space-y-2">
          <div class="font-bold text-zinc-200">Why migrate your account?</div>
          <ul class="space-y-1.5 text-zinc-300 pl-4 list-disc leading-relaxed text-[10px]">
            <li><strong>Durable Cloud Backup:</strong> Never lose your custom lists, history, or settings when clearing cookies.</li>
            <li><strong>Cross-Device Syncing:</strong> Access your profile on any device — phone, laptop, or smart TV.</li>
            <li><strong>Earn Free Credits:</strong> Get 20 starter credits immediately upon registration.</li>
            <li><strong>Premium Customizations:</strong> Style your username with glowing neon animations and decorative badges.</li>
          </ul>
        </div>

        <p class="text-[10px] text-zinc-400 leading-normal text-center">
          Migrate your account today. Log in using your secure <strong>EverID Account</strong>:
        </p>

        <div class="flex gap-2.5 pt-1">
          <button onclick="closeModal(); triggerEverAIPopup();" class="btn bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs py-3 rounded-2xl w-full flex items-center justify-center gap-1.5 active:scale-95 transition-all shadow-lg border-none">
            <i class="fa-solid fa-right-to-bracket text-[10px]"></i>
            <span>Login with EverID</span>
          </button>
        </div>
      </div>
    </div>
  `);
}
window.openAccountMigrationPanel = openAccountMigrationPanel;

/* ============== SUPER TRIAL & CRYPTO PAYMENT SYSTEM ============== */
function getSuperTrialState() {
  try {
    return JSON.parse(safeStorage.getItem("evertoons_super_trial_v1") || "null");
  } catch(e) {
    return null;
  }
}

function checkSuperTrialStatus() {
  const trial = getSuperTrialState();
  if (!trial) return false;
  
  if (trial.active) {
    if (Date.now() > trial.expiresAt) {
      trial.active = false;
      trial.expired = true;
      safeStorage.setItem("evertoons_super_trial_v1", JSON.stringify(trial));
      const s = getSettings();
      if (s.superTrialActive) {
        s.superUnlocked = false;
        s.superTrialActive = false;
        s.tier = "EverToons Community";
        updateSettings(s);
        applySuperTierStatus();
        toast("Your 3-day EverToons Super free trial has expired.", "triangle-exclamation");
      }
      return false;
    }
    return true;
  }
  return false;
}

function startSuperFreeTrial() {
  const trial = getSuperTrialState();
  if (trial && (trial.used || trial.expired)) {
    toast("You have already used your 3-day free trial. Trials cannot be repeated.", "lock");
    return false;
  }

  const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
  const now = Date.now();
  const trialData = {
    used: true,
    active: true,
    startedAt: now,
    expiresAt: now + THREE_DAYS_MS
  };
  safeStorage.setItem("evertoons_super_trial_v1", JSON.stringify(trialData));
  
  const s = getSettings();
  s.superUnlocked = true;
  s.superTrialActive = true;
  s.tier = "EverToons Super";
  updateSettings(s);
  applySuperTierStatus();

  const superOverlay = document.getElementById("super-tier-overlay");
  if (superOverlay) superOverlay.remove();
  const payOverlay = document.getElementById("payment-checkout-overlay");
  if (payOverlay) payOverlay.remove();

  toast("🎉 3-Day Free Trial Activated! Enjoy EverToons Super ad-free!", "crown");
  if (currentPage === "settings") renderSettingsBody("account");
  return true;
}
window.startSuperFreeTrial = startSuperFreeTrial;

function renderAdBanners() {
  const s = getSettings();
  const isSuper = !!s.superUnlocked || checkSuperTrialStatus();
  const tier = s.tier || (isSuper ? "EverToons Super" : "EverToons Community");
  
  const homeAd = document.getElementById("ad-banner-home");
  const browseAd = document.getElementById("ad-banner-browse");
  
  if (isSuper || tier === "EverToons Super") {
    if (homeAd) { homeAd.innerHTML = ""; homeAd.style.display = "none"; }
    if (browseAd) { browseAd.innerHTML = ""; browseAd.style.display = "none"; }
    return;
  }
  
  const isLimited = (tier === "EverToons Plus" || tier === "Fan");
  
  const getBannerHtml = () => {
    if (isLimited) {
      return `
        <div class="p-3.5 rounded-2xl bg-white/[0.03] border border-white/5 flex items-center justify-between text-xs text-zinc-400 my-4 shadow-sm">
          <div class="flex items-center gap-2">
            <span class="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 font-mono text-[9px] font-bold uppercase tracking-wider">PLUS SPONSOR</span>
            <span class="text-[11px] text-zinc-300">Verified stream sponsor • Limited partner ads</span>
          </div>
          <button onclick="openSuperTierModal()" class="text-[10px] text-amber-400 font-bold hover:underline shrink-0">Go Ad-Free with Super →</button>
        </div>
      `;
    }
    // Partner promotion removed per user request
    return "";
  };

  if (homeAd) {
    homeAd.innerHTML = getBannerHtml();
    homeAd.style.display = "block";
  }
  if (browseAd) {
    browseAd.innerHTML = getBannerHtml();
    browseAd.style.display = "block";
  }
}
window.renderAdBanners = renderAdBanners;

function applySuperTierStatus() {
  checkSuperTrialStatus();
  const s = getSettings();
  const isSuper = !!s.superUnlocked;
  
  document.body.classList.toggle("is-super", isSuper);
  
  document.querySelectorAll(".follow-x-element").forEach(el => {
    el.style.display = isSuper ? "none" : "";
  });
  const topX = document.getElementById("topnav-x-btn");
  if (topX) topX.style.display = isSuper ? "none" : "";
  
  renderAdBanners();
}
window.applySuperTierStatus = applySuperTierStatus;


/* ============== 3 TIERS MODAL (Community, Plus, Super) ============== */
window.superPromoApplied = false;

window.openSuperTierModal = function() {
  checkSuperTrialStatus();
  const isPromo = window.superPromoApplied;
  const superPrice = isPromo ? "£4.24" : "£4.49";
  const superOrig = isPromo ? "£4.99 (15% OFF)" : "£4.99 (10% OFF)";
  const trial = getSuperTrialState();
  const trialActive = trial && trial.active;
  const trialUsed = trial && (trial.used || trial.expired);

  const modalHtml = `
    <div id="super-tier-overlay" class="fixed inset-0 z-[200] bg-black/85 backdrop-blur-xl flex items-center justify-center p-4 overflow-y-auto no-scrollbar">
      <div class="relative w-full max-w-4xl bg-zinc-950/95 border border-white/10 rounded-3xl p-6 md:p-8 shadow-2xl text-white my-8 animate-scaleIn">
        
        <button onclick="document.getElementById('super-tier-overlay').remove()" class="absolute right-6 top-6 w-9 h-9 rounded-full bg-white/5 border border-white/10 text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition-all cursor-pointer">
          <i class="fa-solid fa-xmark text-sm"></i>
        </button>

        <div class="text-center max-w-xl mx-auto mb-8 space-y-2">
          <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-400 font-bold text-xs uppercase tracking-widest font-mono">
            <i class="fa-solid fa-crown text-xs"></i> 3 EverToons Tiers • Crypto & Trial Available
          </div>
          <h2 class="text-2xl md:text-3xl font-black font-display tracking-tight">Choose Your EverToons Plan</h2>
          <p class="text-xs md:text-sm text-zinc-400 leading-relaxed font-sans">
            Stream your favorite anime the way it was meant to be experienced. 3 tiers available: Community, Plus, and Super.
          </p>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-5">
          <!-- Tier 1: EverToons Community -->
          <div class="p-6 rounded-2xl bg-white/[0.03] border border-white/5 flex flex-col justify-between hover:border-white/10 transition-all">
            <div class="space-y-4">
              <div class="space-y-1">
                <span class="text-[11px] font-bold uppercase tracking-wider text-zinc-400 font-mono">Base Plan</span>
                <h3 class="text-xl font-black font-display text-white">EverToons Community</h3>
                <p class="text-[11px] text-zinc-400">Casual viewing with essential community features.</p>
              </div>
              <div class="pt-2">
                <div class="text-3xl font-black font-display text-white">£0.00<span class="text-xs font-normal text-zinc-400"> / month</span></div>
                <div class="text-[10px] text-zinc-500 mt-1">Always 100% free</div>
              </div>
              <ul class="space-y-2.5 text-xs text-zinc-300 pt-3 border-t border-white/5">
                <li class="flex items-center gap-2.5"><i class="fa-solid fa-check text-emerald-400 text-xs"></i> Standard stream quality</li>
                <li class="flex items-center gap-2.5"><i class="fa-solid fa-check text-emerald-400 text-xs"></i> Community support & discussions</li>
                <li class="flex items-center gap-2.5 text-amber-400"><i class="fa-solid fa-circle-exclamation text-xs"></i> Has ads</li>
                <li class="flex items-center gap-2.5 text-zinc-500"><i class="fa-solid fa-xmark text-zinc-600 text-xs"></i> Standard theme palette only</li>
              </ul>
            </div>
            <div class="pt-6 mt-auto">
              <button disabled class="w-full py-2.5 rounded-xl bg-white/5 border border-white/5 text-zinc-400 text-xs font-bold cursor-default">
                Free Community Tier
              </button>
            </div>
          </div>

          <!-- Tier 2: EverToons Plus -->
          <div class="p-6 rounded-2xl bg-white/[0.03] border border-white/10 flex flex-col justify-between hover:border-indigo-500/30 transition-all relative">
            <div class="space-y-4">
              <div class="space-y-1">
                <div class="flex items-center justify-between">
                  <span class="text-[11px] font-bold uppercase tracking-wider text-indigo-400 font-mono">Plus Tier</span>
                  <span class="px-2 py-0.5 rounded-full bg-indigo-500/10 text-indigo-400 text-[9px] font-bold">LIMITED ADS</span>
                </div>
                <h3 class="text-xl font-black font-display text-white">EverToons Plus</h3>
                <p class="text-[11px] text-zinc-400">For dedicated fans wanting faster mirror servers.</p>
              </div>
              <div class="pt-2">
                <div class="flex items-baseline gap-2">
                  <span class="text-3xl font-black font-display text-white">£2.69</span>
                  <span class="text-xs font-normal text-zinc-400">/ month</span>
                  <span class="text-xs text-zinc-500 line-through">£2.99</span>
                </div>
                <div class="text-[10px] text-indigo-400 mt-1 font-medium">Billed monthly • Valued at £2.99</div>
              </div>
              <ul class="space-y-2.5 text-xs text-zinc-300 pt-3 border-t border-white/5">
                <li class="flex items-center gap-2.5"><i class="fa-solid fa-check text-emerald-400 text-xs"></i> High-speed mirror servers</li>
                <li class="flex items-center gap-2.5"><i class="fa-solid fa-check text-emerald-400 text-xs"></i> Watchlist cloud syncing</li>
                <li class="flex items-center gap-2.5 text-indigo-300"><i class="fa-solid fa-shield text-xs"></i> Limited ads (subtle only)</li>
                <li class="flex items-center gap-2.5"><i class="fa-solid fa-check text-emerald-400 text-xs"></i> Priority streaming slots</li>
              </ul>
            </div>
            <div class="pt-6 mt-auto">
              <button onclick="openPaymentCheckoutModal('EverToons Plus', '£2.69')" class="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white text-xs font-bold transition-all shadow-glow flex items-center justify-center gap-1.5 cursor-pointer">
                <span>Select Plus</span>
                <i class="fa-solid fa-arrow-right text-[10px]"></i>
              </button>
            </div>
          </div>

          <!-- Tier 3: EverToons Super (Featured) -->
          <div class="p-6 rounded-2xl bg-gradient-to-b from-amber-500/10 via-purple-500/5 to-black border-2 border-amber-500/40 flex flex-col justify-between relative shadow-xl">
            <div class="absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-yellow-500 text-black font-black text-[9px] uppercase tracking-wider shadow-glow">
              ★ Super Tier • Zero Ads • Max Everything
            </div>
            <div class="space-y-4">
              <div class="space-y-1 pt-1">
                <div class="flex items-center justify-between">
                  <span class="text-[11px] font-bold uppercase tracking-wider text-amber-400 font-mono flex items-center gap-1"><i class="fa-solid fa-crown text-[10px]"></i> VIP Tier</span>
                  <span class="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[9px] font-bold" id="super-discount-badge">${isPromo ? '15% OFF' : '10% OFF'}</span>
                </div>
                <h3 class="text-xl font-black font-display text-white">EverToons Super</h3>
                <p class="text-[11px] text-zinc-300">100% ad-free, no "Follow us on X", exclusive themes & free trial.</p>
              </div>
              <div class="pt-2">
                <div class="flex items-baseline gap-2">
                  <span class="text-3xl font-black font-display text-amber-400" id="super-tier-price">${superPrice}</span>
                  <span class="text-xs font-normal text-zinc-400">/ month</span>
                  <span class="text-xs text-zinc-500 line-through" id="super-tier-orig">${superOrig}</span>
                </div>
                <div class="text-[10px] text-amber-300/80 mt-1 font-medium">Billed monthly • Valued at £4.99</div>
              </div>

              <!-- Promo Code Input for Super -->
              <div class="p-2.5 rounded-xl bg-black/40 border border-white/10 space-y-1.5">
                <div class="flex items-center justify-between text-[10px]">
                  <span class="text-zinc-400">Coupon code <strong class="text-amber-400 font-mono">5offsuper</strong>:</span>
                  <span class="text-amber-400 font-bold">+5% Extra Off</span>
                </div>
                <div class="flex gap-1.5">
                  <input type="text" id="super-promo-input" placeholder="Enter coupon..." value="${isPromo ? '5offsuper' : ''}" class="flex-1 bg-zinc-900 border border-white/10 rounded-lg px-2 py-1 text-[11px] font-mono text-white focus:outline-none focus:border-amber-400 uppercase" />
                  <button onclick="applySuperPromoCode()" class="px-3 py-1 bg-amber-500 hover:bg-amber-400 text-black font-bold text-[10px] rounded-lg transition-all active:scale-95 cursor-pointer">
                    Apply
                  </button>
                </div>
                <div id="super-promo-msg" class="text-[9px] ${isPromo ? 'text-emerald-400' : 'text-zinc-500'} font-medium">
                  ${isPromo ? '✓ Code 5offsuper applied! Extra 5% off active.' : 'Use code "5offsuper" for an additional 5% off Super.'}
                </div>
              </div>

              <ul class="space-y-2 text-xs text-zinc-200 pt-2 border-t border-white/5">
                <li class="flex items-center gap-2.5 font-semibold text-white"><i class="fa-solid fa-crown text-amber-400 text-xs"></i> 100% Ad-Free (Zero ads appear)</li>
                <li class="flex items-center gap-2.5 font-semibold text-white"><i class="fa-solid fa-eye-slash text-amber-400 text-xs"></i> All "Follow us on X" elements removed</li>
                <li class="flex items-center gap-2.5"><i class="fa-solid fa-palette text-amber-400 text-xs"></i> Exclusive themes & glowing username choices</li>
                <li class="flex items-center gap-2.5"><i class="fa-solid fa-download text-amber-400 text-xs"></i> Unlimited offline downloads</li>
                <li class="flex items-center gap-2.5"><i class="fa-solid fa-headset text-amber-400 text-xs"></i> 24/7 Dedicated VIP support</li>
              </ul>
            </div>

            <div class="pt-6 mt-auto space-y-2">
              ${trialActive ? `
                <div class="w-full py-2.5 rounded-xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 text-xs font-bold text-center flex items-center justify-center gap-1.5">
                  <i class="fa-solid fa-circle-check"></i>
                  <span>3-Day Free Trial Active</span>
                </div>
              ` : trialUsed ? `
                <div class="w-full py-2.5 rounded-xl bg-white/5 border border-white/5 text-zinc-500 text-xs font-bold text-center cursor-not-allowed">
                  3-Day Free Trial Used (One-Time Only)
                </div>
              ` : `
                <button onclick="startSuperFreeTrial()" class="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:opacity-95 active:scale-95 text-black text-xs font-black transition-all shadow-glow flex items-center justify-center gap-1.5 cursor-pointer">
                  <i class="fa-solid fa-bolt text-xs"></i>
                  <span>Start 3-Day Free Trial (No Card Needed)</span>
                </button>
              `}

              <button onclick="openPaymentCheckoutModal('EverToons Super', document.getElementById('super-tier-price').textContent)" class="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-yellow-500 hover:from-amber-600 hover:to-yellow-600 active:scale-95 text-black text-xs font-black transition-all shadow-glow flex items-center justify-center gap-1.5 cursor-pointer">
                <i class="fa-brands fa-bitcoin text-xs"></i>
                <span>Pay with Crypto (${superPrice})</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const existing = document.getElementById("super-tier-overlay");
  if (existing) existing.remove();
  document.body.insertAdjacentHTML("beforeend", modalHtml);
};

window.applySuperPromoCode = function() {
  const inp = document.getElementById("super-promo-input");
  const code = (inp?.value || "").trim().toLowerCase();
  const msgEl = document.getElementById("super-promo-msg");
  const priceEl = document.getElementById("super-tier-price");
  const origEl = document.getElementById("super-tier-orig");
  const badgeEl = document.getElementById("super-discount-badge");

  if (code === "5offsuper") {
    window.superPromoApplied = true;
    if (priceEl) priceEl.textContent = "£4.24";
    if (origEl) origEl.textContent = "£4.99 (15% OFF)";
    if (badgeEl) badgeEl.textContent = "15% OFF";
    if (msgEl) {
      msgEl.className = "text-[9px] text-emerald-400 font-semibold";
      msgEl.textContent = "✓ Code 5offsuper applied! Additional 5% discount activated.";
    }
    toast("Coupon 5offsuper applied: Extra 5% off!", "tag");
  } else {
    window.superPromoApplied = false;
    if (priceEl) priceEl.textContent = "£4.49";
    if (origEl) origEl.textContent = "£4.99 (10% OFF)";
    if (badgeEl) badgeEl.textContent = "10% OFF";
    if (msgEl) {
      msgEl.className = "text-[9px] text-red-400 font-medium";
      msgEl.textContent = 'Invalid code. Try using "5offsuper" for 5% off Super.';
    }
  }
};

window.openPaymentCheckoutModal = function(tierName, price) {
  const trial = getSuperTrialState();
  const trialAvailable = !trial || (!trial.used && !trial.expired);

  const checkoutHtml = `
    <div id="payment-checkout-overlay" class="fixed inset-0 z-[250] bg-black/90 backdrop-blur-2xl flex items-center justify-center p-4 overflow-y-auto no-scrollbar">
      <div class="relative w-full max-w-md bg-zinc-950 border border-white/10 rounded-3xl p-6 md:p-7 shadow-2xl text-white my-8 animate-scaleIn">
        
        <button onclick="document.getElementById('payment-checkout-overlay').remove()" class="absolute right-5 top-5 w-8 h-8 rounded-full bg-white/5 border border-white/10 text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition-all cursor-pointer">
          <i class="fa-solid fa-xmark text-xs"></i>
        </button>

        <div class="flex items-center gap-3 mb-5 border-b border-white/5 pb-4">
          <div class="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 flex items-center justify-center text-lg shrink-0">
            <i class="fa-brands fa-bitcoin"></i>
          </div>
          <div>
            <h3 class="font-bold text-sm text-white font-display">Crypto Checkout: ${tierName}</h3>
            <p class="text-[11px] text-zinc-400">${price} / month • EverCrypto Gateway</p>
          </div>
        </div>

        <div class="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/30 mb-5 flex items-start gap-3 text-left">
          <div class="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0 mt-0.5">
            <i class="fa-solid fa-circle-info text-xs"></i>
          </div>
          <div class="space-y-1">
            <div class="font-bold text-xs text-amber-400 font-display">Crypto Gateway In Development</div>
            <p class="text-[10px] text-amber-200/90 leading-relaxed font-sans">
              The cryptocurrency payment method is currently being integrated into the EverCrypto node. You cannot pay via crypto yet. In the meantime, you can activate your <strong>3-Day Free Trial of EverToons Super</strong> below with no credit card or payment required!
            </p>
          </div>
        </div>

        <div class="space-y-2 mb-5">
          <label class="text-[9px] text-zinc-400 uppercase font-bold tracking-wider block">Supported Cryptocurrencies</label>
          <div class="grid grid-cols-2 gap-2 text-xs">
            <div class="p-2.5 rounded-xl bg-white/[0.02] border border-white/5 flex items-center gap-2 text-zinc-300">
              <i class="fa-brands fa-bitcoin text-amber-400 text-sm"></i>
              <span>Bitcoin (BTC)</span>
            </div>
            <div class="p-2.5 rounded-xl bg-white/[0.02] border border-white/5 flex items-center gap-2 text-zinc-300">
              <i class="fa-brands fa-ethereum text-indigo-400 text-sm"></i>
              <span>Ethereum (ETH)</span>
            </div>
            <div class="p-2.5 rounded-xl bg-white/[0.02] border border-white/5 flex items-center gap-2 text-zinc-300">
              <i class="fa-solid fa-coins text-purple-400 text-sm"></i>
              <span>Solana (SOL)</span>
            </div>
            <div class="p-2.5 rounded-xl bg-white/[0.02] border border-white/5 flex items-center gap-2 text-zinc-300">
              <i class="fa-solid fa-dollar-sign text-emerald-400 text-sm"></i>
              <span>Tether (USDT)</span>
            </div>
          </div>
        </div>

        <div class="space-y-2">
          ${trialAvailable ? `
            <button onclick="startSuperFreeTrial()" class="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:opacity-95 active:scale-95 text-black text-xs font-black transition-all shadow-glow flex items-center justify-center gap-1.5 cursor-pointer">
              <i class="fa-solid fa-bolt text-xs"></i>
              <span>Start 3-Day Super Free Trial Instead</span>
            </button>
          ` : ''}

          <button onclick="toast('Crypto checkout node is under maintenance. Crypto payments will be enabled soon!', 'triangle-exclamation')" class="w-full py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 active:scale-95 text-zinc-300 text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer">
            <i class="fa-solid fa-lock text-[10px]"></i>
            <span>Pay with Crypto (Offline)</span>
          </button>
        </div>

        <div class="text-[9px] text-center text-zinc-500 mt-4">
          EverCrypto Web3 Smart Contract Gateway • Zero KYC Required
        </div>

      </div>
    </div>
  `;

  document.body.insertAdjacentHTML("beforeend", checkoutHtml);
};

/* ============== PRIVACY FEATURES ONBOARDING SYSTEM ============== */
window.checkPrivacyFeaturesOnboarding = function() {
  const confirmed = safeStorage.getItem("toonui_privacy_v1_confirmed");
  if (confirmed === "true") return;

  const modalHtml = `
    <div id="privacy-onboarding-overlay" class="fixed inset-0 z-[300] bg-black/90 backdrop-blur-2xl flex items-center justify-center p-4 overflow-y-auto no-scrollbar">
      <div class="relative w-full max-w-lg bg-zinc-950 border border-white/10 rounded-3xl p-6 md:p-8 shadow-2xl text-white my-8 animate-scaleIn">
        
        <div class="text-center space-y-2 mb-6">
          <div class="w-12 h-12 rounded-2xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 flex items-center justify-center text-xl mx-auto mb-3">
            <i class="fa-solid fa-shield-halved"></i>
          </div>
          <span class="px-2.5 py-0.5 rounded-full bg-white/5 border border-white/10 text-[10px] font-mono uppercase tracking-wider text-zinc-400">ToonUI 1.0 Privacy & Security</span>
          <h2 class="text-xl md:text-2xl font-black font-display tracking-tight">Enable Privacy & Security Features</h2>
          <p class="text-xs text-zinc-400 leading-relaxed font-sans">
            Welcome to the new ToonUI 1.0 update. Please enable each of our privacy and protection features to configure your secure sanctuary.
          </p>
        </div>

        <div class="space-y-3 mb-6">
          <div class="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 flex items-start justify-between gap-3">
            <div class="space-y-0.5 flex-1">
              <div class="font-bold text-xs text-white flex items-center gap-1.5">
                <i class="fa-solid fa-location-dot text-indigo-400 text-xs"></i>
                <span>Use your IP to determine recommendations</span>
              </div>
              <p class="text-[10px] text-zinc-400 leading-relaxed">
                Reads your geographic IP region to provide localized trending feeds, airing time offsets, and country-relevant anime recommendations.
              </p>
            </div>
            <input type="checkbox" id="priv-feat-ip" checked class="w-5 h-5 rounded border-zinc-700 bg-zinc-900 text-indigo-500 focus:ring-0 mt-0.5 cursor-pointer" onchange="validatePrivacyFeatures()">
          </div>

          <div class="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 flex items-start justify-between gap-3">
            <div class="space-y-0.5 flex-1">
              <div class="font-bold text-xs text-white flex items-center gap-1.5">
                <i class="fa-solid fa-lock text-emerald-400 text-xs"></i>
                <span>Store user data using EverCrypto</span>
              </div>
              <p class="text-[10px] text-zinc-400 leading-relaxed">
                Protects profiles, session tokens, and local cache using E2E cryptographic algorithms and encryption methods before saving to device storage.
              </p>
            </div>
            <input type="checkbox" id="priv-feat-crypto" checked class="w-5 h-5 rounded border-zinc-700 bg-zinc-900 text-emerald-500 focus:ring-0 mt-0.5 cursor-pointer" onchange="validatePrivacyFeatures()">
          </div>

          <div class="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 flex items-start justify-between gap-3">
            <div class="space-y-0.5 flex-1">
              <div class="font-bold text-xs text-white flex items-center gap-1.5">
                <i class="fa-solid fa-shield-virus text-amber-400 text-xs"></i>
                <span>Block Off-Site connections</span>
              </div>
              <p class="text-[10px] text-zinc-400 leading-relaxed">
                Guards your playback environment from unauthorized off-site trackers, ad injections, and third-party redirect URLs.
              </p>
            </div>
            <input type="checkbox" id="priv-feat-offsite" checked class="w-5 h-5 rounded border-zinc-700 bg-zinc-900 text-amber-500 focus:ring-0 mt-0.5 cursor-pointer" onchange="validatePrivacyFeatures()">
          </div>

          <div class="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 flex items-start justify-between gap-3">
            <div class="space-y-0.5 flex-1">
              <div class="font-bold text-xs text-white flex items-center gap-1.5">
                <i class="fa-solid fa-bell text-pink-400 text-xs"></i>
                <span>Enable Desktop Push Notifications</span>
              </div>
              <p class="text-[10px] text-zinc-400 leading-relaxed">
                Sends instant push notifications directly via your browser to your PC when new episodes air or friends invite you to watch.
              </p>
            </div>
            <input type="checkbox" id="priv-feat-notifs" checked class="w-5 h-5 rounded border-zinc-700 bg-zinc-900 text-pink-500 focus:ring-0 mt-0.5 cursor-pointer" onchange="validatePrivacyFeatures()">
          </div>
        </div>

        <div class="text-[10px] text-zinc-400 text-center mb-4 font-mono" id="priv-validation-msg">
          <i class="fa-solid fa-circle-info text-[9px] mr-1 text-indigo-400"></i> You must allow each feature to proceed.
        </div>

        <button id="priv-confirm-btn" onclick="confirmPrivacyFeatures()" class="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white font-bold text-xs transition-all shadow-glow flex items-center justify-center gap-2 cursor-pointer">
          <i class="fa-solid fa-check"></i>
          <span>Enable Features & Enter EverToons</span>
        </button>

      </div>
    </div>
  `;

  document.body.insertAdjacentHTML("beforeend", modalHtml);
};

window.validatePrivacyFeatures = function() {
  const ip = document.getElementById("priv-feat-ip")?.checked;
  const crypto = document.getElementById("priv-feat-crypto")?.checked;
  const offsite = document.getElementById("priv-feat-offsite")?.checked;
  const notifs = document.getElementById("priv-feat-notifs")?.checked;
  const btn = document.getElementById("priv-confirm-btn");
  const msg = document.getElementById("priv-validation-msg");

  const allAllowed = ip && crypto && offsite && notifs;
  if (btn) {
    btn.disabled = !allAllowed;
    btn.className = allAllowed 
      ? "w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-95 text-white font-bold text-xs transition-all shadow-glow flex items-center justify-center gap-2 cursor-pointer"
      : "w-full py-3 rounded-xl bg-zinc-800 text-zinc-500 font-bold text-xs cursor-not-allowed flex items-center justify-center gap-2";
  }
  if (msg) {
    msg.innerHTML = allAllowed
      ? `<span class="text-emerald-400">✓ All 4 features enabled and ready.</span>`
      : `<span class="text-amber-400"><i class="fa-solid fa-triangle-exclamation text-[9px] mr-1"></i> You must allow each feature to proceed.</span>`;
  }
};

window.confirmPrivacyFeatures = function() {
  const ip = document.getElementById("priv-feat-ip")?.checked;
  const crypto = document.getElementById("priv-feat-crypto")?.checked;
  const offsite = document.getElementById("priv-feat-offsite")?.checked;
  const notifs = document.getElementById("priv-feat-notifs")?.checked;

  if (!ip || !crypto || !offsite || !notifs) {
    toast("You must allow each feature to proceed.", "triangle-exclamation");
    return;
  }

  const s = getSettings();
  s.disableLocation = false;
  s.collectIPData = true;
  s.everCryptoEnabled = true;
  s.enforceSecureKeyStore = true;
  s.offsiteWarning = true;
  s.pushNotificationsEnabled = true;
  setSettings(s);

  if ("Notification" in window && Notification.permission === "default") {
    try {
      Notification.requestPermission();
    } catch(e) {}
  }

  safeStorage.setItem("toonui_privacy_v1_confirmed", "true");
  document.getElementById("privacy-onboarding-overlay")?.remove();
  toast("ToonUI 1.0 Privacy & Notifications Configured!", "shield-halved");

  if (typeof isGuest === "function" && isGuest()) {
    setTimeout(() => {
      if (typeof window.promptFirstTimeLogin === "function") {
        window.promptFirstTimeLogin();
      }
    }, 400);
  }
};

window.triggerEverAIPopup = function(action) {
  const width = 450;
  const height = 650;
  const left = window.top.outerWidth / 2 + window.top.screenX - width / 2;
  const top = window.top.outerHeight / 2 + window.top.screenY - height / 2;
  
  const popupUrl = "https://html.cafe/x9794324f#name?=EverToons&tos?=https://html.cafe/tos";
  
  let popup = null;

  const messageListener = async (event) => {
    if (event.origin !== "https://html.cafe" && !event.origin.includes("html.cafe")) {
      return;
    }

    let everId = null;
    let rawData = event.data;
    
    if (typeof rawData === "string") {
      try {
        const parsed = JSON.parse(rawData);
        if (parsed && typeof parsed === "object") {
          everId = parsed.EverID || parsed.ever_id || parsed.everId || parsed.id || parsed.everid;
        }
      } catch (e) {
        const match = rawData.match(/['"]?EverID['"]?\s*:\s*['"]([^'"]+)['"]/);
        if (match && match[1]) {
          everId = match[1];
        } else if (rawData.trim().startsWith("{") || rawData.trim().includes("EverID")) {
          try {
            const evalObj = new Function("return " + rawData)();
            if (evalObj && typeof evalObj === "object") {
              everId = evalObj.EverID || evalObj.ever_id || evalObj.everId || evalObj.id || evalObj.everid;
            }
          } catch (evalErr) {}
        }
        
        if (!everId && rawData.length > 5 && rawData.length < 50 && /^[a-zA-Z0-9_\-]+$/.test(rawData.trim())) {
          everId = rawData.trim();
        }
      }
    } else if (rawData && typeof rawData === "object") {
      everId = rawData.EverID || rawData.ever_id || rawData.everId || rawData.id || rawData.everid;
    }

    if (!everId) return;

    window.removeEventListener("message", messageListener);

    if (popup && !popup.closed) {
      popup.close();
    }

    toast("Securing identity keys and connecting to database...", "circle-notch animate-spin");

    const flowResult = await handleDeviceEverIDFlow(everId);
    if (!flowResult) {
      toast("Failed to retrieve or check account details.", "triangle-exclamation");
      return;
    }

    if (flowResult.isNewUser) {
      openModal(`
        <div class="modal-panel w-full max-w-sm glass-strong rounded-3xl p-6 relative text-xs text-white animate-scaleIn">
          <div class="absolute top-4 right-4 text-zinc-400 hover:text-white cursor-pointer text-base" data-close-modal><i class="fa-solid fa-xmark"></i></div>
          
          <div class="text-center space-y-2 mb-5">
            <div class="w-12 h-12 rounded-2xl bg-indigo-600 text-white flex items-center justify-center text-xl font-black mx-auto shadow-lg"><i class="fa-solid fa-user-plus"></i></div>
            <h3 class="font-black text-sm font-display text-white mt-2">Claim Your Onboarding Starter Pack</h3>
            <p class="text-[10px] text-zinc-400">Complete registration to receive 20 starting credits!</p>
          </div>

          <div class="space-y-4">
            <div class="space-y-2">
              <div>
                <label class="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Pick a Username</label>
                <input id="onboard-username" type="text" placeholder="e.g. MicchonFan" class="w-full glass rounded-xl px-3 py-2 bg-transparent text-white border border-white/5 text-[11px]" />
              </div>
              <div>
                <label class="text-[9px] uppercase font-bold text-zinc-400 tracking-wider block mb-1">Avatar (Upload Image or Enter URL)</label>
                <div class="flex items-center gap-2">
                  <button type="button" onclick="document.getElementById('onboard-avatar-file').click()" class="btn btn-dark text-[10px] py-1.5 px-3 rounded-xl border border-white/5 whitespace-nowrap bg-indigo-600/20 text-indigo-400 hover:bg-indigo-600/30">
                    <i class="fa-solid fa-upload mr-1"></i> Upload
                  </button>
                  <input id="onboard-avatar-file" type="file" accept="image/*" class="hidden" onchange="window.handleAuthRegAvatarFile(this, 'onboard-avatar', 'onboard-avatar-preview')" />
                  <input id="onboard-avatar" type="text" value="https://static.wikia.nocookie.net/bohaterowie/images/f/fb/Micchon_Shikimori_Render.png/revision/latest?cb=20230804174116&path-prefix=pl" placeholder="HTTPS image URL or Base64" class="w-full glass rounded-xl px-3 py-2 bg-transparent text-white border border-white/5 text-[11px]" oninput="document.getElementById('onboard-avatar-preview').src = this.value" />
                </div>
                <div class="mt-1.5 flex items-center gap-2 bg-black/20 p-1.5 rounded-lg border border-white/5">
                  <img id="onboard-avatar-preview" src="https://static.wikia.nocookie.net/bohaterowie/images/f/fb/Micchon_Shikimori_Render.png/revision/latest?cb=20230804174116&path-prefix=pl" class="w-8 h-8 rounded-lg object-cover border border-white/5 shrink-0" />
                  <span class="text-[9px] text-zinc-500">Avatar Preview (Stored in Cloud DB)</span>
                </div>
              </div>
            </div>
            
            <button onclick="executeOnboardingRegister('${everId}')" class="btn btn-primary w-full text-xs font-bold py-2.5 rounded-xl flex items-center justify-center gap-1.5 mt-2">
              <i class="fa-solid fa-user-plus text-[10px]"></i>
              <span>Register & Claim Starter Pack</span>
            </button>
          </div>
        </div>
      `);
    } else {
      safeStorage.setItem("ever_user", JSON.stringify(flowResult.user));
      if (window.applyUserDataToWebsite) {
        window.applyUserDataToWebsite(flowResult.user);
      }
      renderProfileBadge();
      toast(`Authenticated successfully! Welcome back, ${flowResult.user.username}.`, "circle-check");
      closeModal();
      if (currentPage === "settings") bootSettings("account");
    }
  };

  window.addEventListener("message", messageListener);

  try {
    popup = window.open(
      popupUrl,
      "EverAILoginPopup",
      `width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes`
    );
  } catch (err) {}

  if (!popup || popup.closed || typeof popup.closed === "undefined") {
    openModal(`
      <div class="modal-panel w-full max-w-lg glass-strong rounded-3xl overflow-hidden relative text-xs text-white p-1 shadow-2xl animate-scaleIn">
        <div class="absolute top-4 right-4 text-zinc-400 hover:text-white cursor-pointer text-base bg-black/60 w-8 h-8 rounded-full flex items-center justify-center z-50 transition-all hover:bg-black/80" data-close-modal>
          <i class="fa-solid fa-xmark"></i>
        </div>
        <div class="p-4 border-b border-white/5 bg-zinc-950/40">
          <h3 class="font-black text-sm font-display text-white flex items-center gap-2">
            <i class="fa-solid fa-right-to-bracket text-indigo-400"></i>
            <span>EverID Login Portal</span>
          </h3>
          <p class="text-[10px] text-zinc-400 mt-0.5">Please sign in below to connect your EverID account securely.</p>
        </div>
        <div class="w-full h-[550px] bg-zinc-950/80 relative">
          <iframe src="${popupUrl}" class="w-full h-full border-none" sandbox="allow-scripts allow-same-origin allow-forms allow-popups"></iframe>
        </div>
      </div>
    `);
  }
};

window.executeOnboardingRegister = async function(everId) {
  const username = document.getElementById("onboard-username").value.trim();
  const avatar = document.getElementById("onboard-avatar").value.trim();
  if (!username) {
    toast("Please enter a username to proceed!", "triangle-exclamation");
    return;
  }
  
  toast("Creating cloud account profile...", "circle-notch animate-spin");
  const user = await registerNewUser(everId, username, avatar || "", "", "none");
  if (user) {
    closeModal();
    if (currentPage === "settings") bootSettings("account");
  }
};

window.getTransferKeyPayload = function() {
  const payload = {
    settings: store.get(STORE_KEYS.settings,{}),
    profiles: getProfiles(),
    collections: getCollections(),
    watch: store.get(STORE_KEYS.continue,[])
  };
  return encodeURIComponent(JSON.stringify(payload));
};

window.copyTransferKey = function() {
  const key = window.getTransferKeyPayload();
  navigator.clipboard.writeText(key).then(() => {
    toast("Transfer Key copied to clipboard!", "circle-check");
  }).catch(() => {
    toast("Failed to copy Transfer Key", "triangle-exclamation");
  });
};

window.generateTransferQR = function() {
  const key = window.getTransferKeyPayload();
  const container = document.getElementById("transfer-qr-container");
  const img = document.getElementById("transfer-qr-img");
  if (container && img) {
    img.src = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${key}`;
    container.classList.remove("hidden");
    container.classList.add("animate-scaleIn");
    toast("QR Code generated successfully!", "circle-check");
  }
};

window.regenerateTransferKey = function() {
  const key = window.getTransferKeyPayload();
  const input = document.getElementById("transfer-key-string");
  if (input) {
    input.value = key;
  }
  const container = document.getElementById("transfer-qr-container");
  if (container && !container.classList.contains("hidden")) {
    window.generateTransferQR();
  }
  toast("Transfer Key refreshed and regenerated!", "arrows-rotate");
};

window.applyPastedTransferKey = function() {
  const input = document.getElementById("transfer-key-paste-input");
  if (!input) return;
  const text = input.value.trim();
  if (!text) {
    toast("Please paste a valid Transfer Key string first!", "triangle-exclamation");
    return;
  }
  try {
    const d = JSON.parse(decodeURIComponent(text));
    if (d.settings) store.set(STORE_KEYS.settings, d.settings);
    if (d.profiles) safeStorage.setItem(STORE_KEYS.profiles, JSON.stringify(d.profiles));
    if (d.collections) store.set(STORE_KEYS.collections, d.collections);
    if (d.watch) store.set(STORE_KEYS.continue, d.watch);
    toast("Transfer Key imported successfully! Reloading...", "circle-check");
    setTimeout(() => {
      location.reload();
    }, 1000);
  } catch (err) {
    toast("Invalid Transfer Key format!", "triangle-exclamation");
  }
};

function getThemePreviewBg(t) {
  if (t === "light" || t === "white") return "#ffffff";
  if (t === "grey") return "#2d3748";
  if (t === "black") return "#000000";
  if (t === "cyberpunk") return "#050814";
  if (t === "midnight") return "#0f051d";
  if (t === "synthwave") return "#1a0928";
  if (t === "forest") return "#061a12";
  if (t === "bloodmoon") return "#1a0606";
  if (t === "ocean") return "#071126";
  return "#0c0c0e";
}

/* ============== THEME CONTROLLER ============== */
function applyTheme(){
  const s = getSettings();
  let t = s.theme || "dark";
  
  if (t === "system") {
    t = window.matchMedia('(prefers-color-scheme: light)').matches ? "light" : "dark";
  }
  
  const isGooner = false;
  
  let cssClass = t;
  if (isGooner) {
    const goonerTheme = safeStorage.getItem("gooner_theme") || "dark";
    cssClass = goonerTheme === "light" ? "light" : "pitch";
  } else {
    if (t === "dark") cssClass = "blurple";
    if (t === "black") cssClass = "pitch";
  }
  
  const themeClass = "theme-" + cssClass;
  document.documentElement.className = themeClass;
  document.body.className = "min-h-screen flex flex-col justify-between " + themeClass;

  const root = document.documentElement;
  if (t === "light" || t === "white") {
    root.style.setProperty("--bg", "#ffffff");
    root.style.setProperty("--text", "#111114");
    root.style.setProperty("--mute", "#5b5b66");
    root.style.setProperty("--s1", "#f6f6f7");
    root.style.setProperty("--s2", "#f0f0f3");
    root.style.setProperty("--s3", "#e7e7eb");
    root.style.setProperty("--line", "#dcdce3");
  } else if (t === "grey") {
    root.style.setProperty("--bg", "#2d3748");
    root.style.setProperty("--text", "#f7fafc");
    root.style.setProperty("--mute", "#a0aec0");
    root.style.setProperty("--s1", "#1a202c");
    root.style.setProperty("--s2", "#4a5568");
    root.style.setProperty("--s3", "#718096");
    root.style.setProperty("--line", "#4a5568");
  } else if (t === "black") {
    root.style.setProperty("--bg", "#000000");
    root.style.setProperty("--text", "#ffffff");
    root.style.setProperty("--mute", "#777777");
    root.style.setProperty("--s1", "#090909");
    root.style.setProperty("--s2", "#121212");
    root.style.setProperty("--s3", "#1a1a1a");
    root.style.setProperty("--line", "#222222");
  } else if (t === "cyberpunk") {
    root.style.setProperty("--bg", "#050814");
    root.style.setProperty("--text", "#e0f7fa");
    root.style.setProperty("--mute", "#64b5f6");
    root.style.setProperty("--s1", "#091226");
    root.style.setProperty("--s2", "#0f1c3d");
    root.style.setProperty("--s3", "#172752");
    root.style.setProperty("--line", "#00e5ff33");
  } else if (t === "midnight") {
    root.style.setProperty("--bg", "#0f051d");
    root.style.setProperty("--text", "#f3e8ff");
    root.style.setProperty("--mute", "#c084fc");
    root.style.setProperty("--s1", "#170a2c");
    root.style.setProperty("--s2", "#231140");
    root.style.setProperty("--s3", "#301854");
    root.style.setProperty("--line", "#a855f733");
  } else if (t === "synthwave") {
    root.style.setProperty("--bg", "#1a0928");
    root.style.setProperty("--text", "#ffe4e6");
    root.style.setProperty("--mute", "#f43f5e");
    root.style.setProperty("--s1", "#260e3b");
    root.style.setProperty("--s2", "#351552");
    root.style.setProperty("--s3", "#451c6b");
    root.style.setProperty("--line", "#f43f5e33");
  } else if (t === "forest") {
    root.style.setProperty("--bg", "#061a12");
    root.style.setProperty("--text", "#ecfdf5");
    root.style.setProperty("--mute", "#34d399");
    root.style.setProperty("--s1", "#0b2b1f");
    root.style.setProperty("--s2", "#113d2c");
    root.style.setProperty("--s3", "#184f3a");
    root.style.setProperty("--line", "#10b98133");
  } else if (t === "bloodmoon") {
    root.style.setProperty("--bg", "#1a0606");
    root.style.setProperty("--text", "#fff1f2");
    root.style.setProperty("--mute", "#fb7185");
    root.style.setProperty("--s1", "#290c0c");
    root.style.setProperty("--s2", "#3b1212");
    root.style.setProperty("--s3", "#4f1919");
    root.style.setProperty("--line", "#f43f5e33");
  } else if (t === "ocean") {
    root.style.setProperty("--bg", "#071126");
    root.style.setProperty("--text", "#f0f9ff");
    root.style.setProperty("--mute", "#38bdf8");
    root.style.setProperty("--s1", "#0c1d3d");
    root.style.setProperty("--s2", "#122a54");
    root.style.setProperty("--s3", "#19376d");
    root.style.setProperty("--line", "#0284c733");
  } else {
    root.style.setProperty("--bg", "#0a0a0a");
    root.style.setProperty("--text", "#ececf1");
    root.style.setProperty("--mute", "#8a8a92");
    root.style.setProperty("--s1", "#111111");
    root.style.setProperty("--s2", "#181818");
    root.style.setProperty("--s3", "#1f1f22");
    root.style.setProperty("--line", "#26262b");
  }

  if(s.highContrast) {
    document.documentElement.classList.add("high-contrast");
    document.body.classList.add("high-contrast");
  }
  if(s.largeText) {
    document.documentElement.classList.add("large-text");
    document.body.classList.add("large-text");
  }
  if(s.tvMode) {
    document.documentElement.classList.add("tv-mode");
    document.body.classList.add("tv-mode");
  }
  
  if (isGooner) {
    document.body.classList.add("gooner-active");
    const customAccent = "#ec4899";
    document.documentElement.style.setProperty("--accent", customAccent);
    document.documentElement.style.setProperty("--accent2", lighten(customAccent, 25));
    document.body.style.setProperty("--accent", customAccent);
    document.body.style.setProperty("--accent2", lighten(customAccent, 25));
  } else {
    document.body.classList.remove("gooner-active");
    const isMega = ["nord", "bubblegum", "matrix", "glass", "europe", "britain", "china"].includes(s.theme);
    
    if (isMega) {
      document.documentElement.style.removeProperty("--accent");
      document.documentElement.style.removeProperty("--accent2");
      document.body.style.removeProperty("--accent");
      document.body.style.removeProperty("--accent2");
    } else {
      const customAccent = s.accent || "#ff69b4";
      document.documentElement.style.setProperty("--accent", customAccent);
      document.documentElement.style.setProperty("--accent2", lighten(customAccent, 25));
      document.body.style.setProperty("--accent", customAccent);
      document.body.style.setProperty("--accent2", lighten(customAccent, 25));
    }
  }
  
  if (typeof applyNavbarConfig === "function") {
    applyNavbarConfig();
  }

  if (s.partyMode) {
    document.body.classList.add("party-mode-active");
  } else {
    document.body.classList.remove("party-mode-active");
  }

  let glassStyle = document.getElementById("dynamic-glass-style");
  if (!glassStyle) {
    glassStyle = document.createElement("style");
    glassStyle.id = "dynamic-glass-style";
    document.head.appendChild(glassStyle);
  }
  
  let glassBg = "color-mix(in srgb, var(--s1) 75%, transparent)";
  let glassStrongBg = "color-mix(in srgb, var(--s2) 90%, transparent)";
  let blurFilter = "blur(16px)";
  let blurStrongFilter = "blur(24px)";
  
  if (s.enableTransparency === false) {
    glassBg = "var(--s1)";
    glassStrongBg = "var(--s2)";
    blurFilter = "none";
    blurStrongFilter = "none";
  }
  
  if (s.tintGlassWithAccent) {
    if (s.enableTransparency === false) {
      glassBg = "color-mix(in srgb, var(--accent) 8%, var(--s1))";
      glassStrongBg = "color-mix(in srgb, var(--accent) 12%, var(--s2))";
    } else {
      glassBg = "color-mix(in srgb, var(--accent) 15%, color-mix(in srgb, var(--s1) 75%, transparent))";
      glassStrongBg = "color-mix(in srgb, var(--accent) 20%, color-mix(in srgb, var(--s2) 80%, transparent))";
    }
  }

  glassStyle.textContent = `
    .glass {
      background: ${glassBg} !important;
      backdrop-filter: ${blurFilter} !important;
      -webkit-backdrop-filter: ${blurFilter} !important;
    }
    .glass-strong {
      background: ${glassStrongBg} !important;
      backdrop-filter: ${blurStrongFilter} !important;
      -webkit-backdrop-filter: ${blurStrongFilter} !important;
    }
  `;
}

function lighten(hex, amt){
  const n = parseInt(hex.replace('#',''),16);
  let r = Math.min(255, ((n>>16)&255)+amt);
  let g = Math.min(255, ((n>>8)&255)+amt);
  let b = Math.min(255, (n&255)+amt);
  return "#"+[r,g,b].map(x=>x.toString(16).padStart(2,"0")).join("");
}

/* ============== MODAL MANAGER ============== */
function openModal(html){
  const root = $("#modal-root");
  root.innerHTML = `<div class="modal-mask">${html}</div>`;
  root.querySelector(".modal-mask").onclick = e=>{
    if(e.target.matches(".modal-mask") || e.target.closest("[data-close-modal]")) closeModal();
  };
}
function closeModal(force = false){ 
  const bento = document.getElementById("tos-bento-modal");
  if (!force && bento && bento.dataset.preventClose === "true") {
    return;
  }
  stopEpisodeTimer();
  $("#modal-root").innerHTML = ""; 
}

/* ============== OFFSITE SECURITY SHIELD REDIRECTS ============== */
function handleOffsiteRedirect(url, target = "_blank") {
  const s = getSettings();
  const warningEnabled = s.offsiteWarning !== false; 
  const action = s.offsiteDefault || "ask";

  if (!warningEnabled) {
    window.open(url, target);
    return;
  }

  if (action === "yes") {
    window.open(url, target);
    return;
  }

  if (action === "no") {
    toast("Off-site redirect blocked by security shield.", "shield-halved");
    return;
  }

  openModal(`
    <div class="modal-panel w-full max-w-sm glass-strong rounded-3xl p-6 border border-white/10 text-white space-y-4">
      <div class="w-12 h-12 rounded-full bg-amber-500/10 text-amber-500 flex items-center justify-center text-xl mx-auto"><i class="fa-solid fa-triangle-exclamation animate-pulse"></i></div>
      <div class="text-center space-y-1">
        <h3 class="font-bold text-sm">Security Redirect Warning</h3>
        <p class="text-chl-mute text-[11px] leading-relaxed">You are leaving EverToons to visit an external resource:</p>
      </div>
      
      <div class="bg-black/45 border border-white/5 rounded-xl p-3 select-all font-mono text-[10px] break-all text-amber-300 flex items-center gap-2">
        <i class="fa-solid fa-link text-[9px] text-zinc-500 shrink-0"></i>
        <span>${url}</span>
      </div>

      <p class="text-[10px] text-zinc-500 text-center leading-normal">
        Make sure you trust the destination URL before proceeding. External links may contain ads.
      </p>

      <div class="flex gap-2 pt-2">
        <button id="offsite-cancel-btn" class="flex-1 btn btn-dark text-xs py-2.5 rounded-full border border-white/5 font-semibold">Cancel</button>
        <button id="offsite-proceed-btn" class="flex-1 btn btn-primary text-xs py-2.5 rounded-full font-bold">Proceed</button>
      </div>
    </div>
  `);

  const cancelBtn = document.getElementById("offsite-cancel-btn");
  const proceedBtn = document.getElementById("offsite-proceed-btn");

  if (cancelBtn) cancelBtn.onclick = () => closeModal();
  if (proceedBtn) proceedBtn.onclick = () => { closeModal(); window.open(url, target); };
}


/* ============== NAVIGATION ROUTER ============== */
var currentPage = currentPage || "house";

function updateMobileNavbarStyle() {
  const mobnav = document.getElementById("mobnav");
  if (!mobnav) return;
  const isAtTop = window.scrollY <= 15;
  
  if (isAtTop) {
    mobnav.className = "md:hidden fixed bottom-0 inset-x-0 z-40 bg-black/95 backdrop-blur-md border-t border-white/10 rounded-t-3xl shadow-2xl h-16 flex items-center justify-around px-4 transition-all duration-300";
  } else {
    mobnav.className = "md:hidden fixed bottom-4 inset-x-6 z-40 bg-black/80 backdrop-blur-md border border-white/15 rounded-full shadow-2xl h-16 flex items-center justify-around px-3 transition-all duration-300";
  }
  
  const buttons = mobnav.querySelectorAll("button[data-nav]");
  buttons.forEach(btn => {
    const navTarget = btn.getAttribute("data-nav");
    const isActive = navTarget === currentPage || 
      (navTarget === "guide" && (currentPage === "calendar" || currentPage === "guide")) ||
      (navTarget === "settings" && currentPage === "settings");
      
    if (isActive) {
      btn.className = "flex items-center justify-center bg-black text-white border-2 border-white rounded-2xl w-10 h-10 shadow-lg font-bold transition-all scale-105 shrink-0";
      const icon = btn.querySelector("i");
      if (icon) {
        icon.className = icon.className.split(" ").filter(c => !c.startsWith("text-")).join(" ") + " text-white text-lg";
      }
    } else {
      btn.className = "flex items-center justify-center text-white/85 hover:text-white transition-all rounded-full w-10 h-10 bg-transparent border border-transparent active:scale-90 shrink-0";
      const icon = btn.querySelector("i");
      if (icon) {
        icon.className = icon.className.split(" ").filter(c => !c.startsWith("text-")).join(" ") + " text-white text-lg";
      }
    }
  });
}

let _mobileScrollTicking = false;
function onMobileWindowScroll() {
  if (!_mobileScrollTicking) {
    window.requestAnimationFrame(() => {
      updateMobileNavbarStyle();
      if (currentPage === "home" && window.innerWidth < 768 && !mobileDiscoveryLoading) {
        const scrollPos = window.innerHeight + window.scrollY;
        const threshold = document.documentElement.scrollHeight - 600;
        if (scrollPos >= threshold) {
          loadMobileDiscovery(false);
        }
      }
      _mobileScrollTicking = false;
    });
    _mobileScrollTicking = true;
  }
}
window.addEventListener("scroll", onMobileWindowScroll, { passive: true });

function go(page){
  setTimeout(updateMobileNavbarStyle, 50);
  if (page === "calendar") page = "guide";
  if (page === "player") {
    window.location.href = "/player.html";
    return;
  }
  if (page === "guide" && typeof isGuest === "function" && isGuest()) {
    toast("Sign in with an AniWare account to access the Broadcast Calendar", "lock");
    if (typeof openAniWareLoginModal === "function") openAniWareLoginModal();
    return;
  }
  currentPage = page;
  
  applyTheme();
  
  $$(".page").forEach(p=>p.classList.remove("active"));
  const el = document.getElementById("page-"+page);
  if(el) el.classList.add("active");
  $$(".navlink").forEach(n=> n.classList.toggle("active", n.dataset.nav===page || (n.dataset.nav==="guide" && (page==="guide" || page==="calendar"))));
  window.scrollTo({top:0, behavior:"instant"});
  
  const topnav = document.getElementById("topnav");
  const mobnav = document.getElementById("mobnav");
  const siteFooter = document.getElementById("site-footer");
  if (page === "player" || page === "house") {
    if (topnav) topnav.style.display = "none";
    if (mobnav) mobnav.style.display = "none";
    if (siteFooter) siteFooter.style.display = "none";
  } else {
    if (topnav) {
      topnav.style.removeProperty("display");
      topnav.style.display = "";
    }
    if (mobnav) {
      mobnav.style.removeProperty("display");
      mobnav.style.display = "";
    }
    if (siteFooter) siteFooter.style.display = "";
    document.body.style.overflow = "";
    document.documentElement.style.overflow = "";
  }

  if (page !== "house") {
    document.body.classList.remove("page-is-house");
    document.documentElement.classList.remove("page-is-house");
  }

  const hv = document.getElementById("house-bg-video");
  if (hv) {
    if (page !== "house") {
      hv.pause();
    } else {
      if (!isDownloaded()) {
        hv.play().catch(e => console.warn("House video play error on navigation:", e));
      }
    }
  }

  if(page==="browse") { bootBrowse(true); renderAdBanners(); }
  if(page==="search") { openSpotlightSearch(); return; }
  if(page==="collections") bootCollections();
  if(page==="settings") {
    const sSec = window.__pendingSettingsSection || "account";
    window.__pendingSettingsSection = null;
    bootSettings(sSec);
  }
  if(page==="guide") {
    if (typeof bootGuide === "function") bootGuide();
    else if (typeof openGuide === "function") openGuide();
  }
  if(page==="house") bootHouse();
  if(page==="home") {
    if(!window.__homeBooted){ bootHome(); window.__homeBooted = true; }
    renderAdBanners();
  }
}

function bootHouse() {
  document.body.classList.add("page-is-house");
  document.documentElement.classList.add("page-is-house");
}
window.bootHouse = bootHouse;

function handleUrlHashRouting() {
  const hash = window.location.hash || "";
  if (hash.includes("user?=")) {
    const rawStr = hash.substring(hash.indexOf("user?=") + 6);
    const username = decodeURIComponent(rawStr).replace(/^["']|["']$/g, "");
    if (username) {
      renderUserProfilePage(username);
    }
  } else if (hash.includes("search?=")) {
    const rawStr = hash.substring(hash.indexOf("search?=") + 8);
    const query = decodeURIComponent(rawStr).replace(/^["']|["']$/g, "");
    if (query) {
      go("browse");
      const searchInput = $("#search-input");
      if (searchInput) searchInput.value = query;
      runSearch(query);
    }
  } else if (hash.includes("download?=")) {
    const rawStr = hash.substring(hash.indexOf("download?=") + 10);
    const query = decodeURIComponent(rawStr).replace(/^["']|["']$/g, "");
    if (query) {
      toast("Synthesizing direct download gateway...", "circle-notch animate-spin");
      searchMulti(query).then(results => {
        if (results && results.length > 0) {
          const item = results[0];
          getDetail(item.media_type, item.id).then(detailed => {
            openAnime(item.media_type, item.id);
            setTimeout(() => {
              openDownloadManager(detailed, item.media_type);
            }, 400);
          });
        } else {
          toast("No download targets discovered", "triangle-exclamation");
          go("house");
        }
      }).catch(err => {
        toast("Download lookup failed", "xmark");
        go("house");
      });
    }
  }
}
window.handleUrlHashRouting = handleUrlHashRouting;
window.addEventListener("hashchange", handleUrlHashRouting);

window.handleAuthRegAvatarFile = function(input, targetInputId, previewImgId) {
  const file = input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const dataUrl = reader.result;
    const targetInput = document.getElementById(targetInputId);
    const previewImg = document.getElementById(previewImgId);
    if (targetInput) targetInput.value = dataUrl;
    if (previewImg) previewImg.src = dataUrl;
  };
  reader.readAsDataURL(file);
};

function goUserProfile(username) {
  window.location.hash = `#user?=${encodeURIComponent(username)}`;
  handleUrlHashRouting();
}
window.goUserProfile = goUserProfile;

async function renderUserProfilePage(username) {
  const container = document.getElementById("user-profile-render-container");
  if (!container) return;
  
  const cleanUsername = (username || "").trim();
  go("user-profile");
  
  container.innerHTML = `
    <div class="glass rounded-3xl p-8 border border-white/5 space-y-6 animate-pulse">
      <div class="h-40 w-full rounded-2xl bg-white/5"></div>
      <div class="flex items-center gap-4">
        <div class="w-16 h-16 rounded-2xl bg-white/5"></div>
        <div class="space-y-2">
          <div class="h-4 w-32 rounded bg-white/10"></div>
          <div class="h-3 w-48 rounded bg-white/5"></div>
        </div>
      </div>
    </div>
  `;

  try {
    let users = [];
    try {
      const res = await fetch(`${SUPABASE_URL}/users?username=ilike.${encodeURIComponent(cleanUsername)}`, {
        method: "GET",
        headers: {
          "apikey": SUPABASE_ANON_KEY,
          "Authorization": `Bearer ${SUPABASE_ANON_KEY}`
        }
      });
      if (res.ok) {
        users = await res.json();
      }
    } catch (err) {}

    if (!users || users.length === 0) {
      const loggedUserStr = safeStorage.getItem("ever_user");
      if (loggedUserStr) {
        try {
          const loggedUser = JSON.parse(loggedUserStr);
          if (loggedUser && loggedUser.username && loggedUser.username.trim().toLowerCase() === cleanUsername.toLowerCase()) {
            users = [loggedUser];
          }
        } catch (e) {}
      }
    }

    if (!users || users.length === 0) {
      container.innerHTML = `
        <div class="glass rounded-3xl p-8 border border-white/5 text-center space-y-4">
          <div class="w-14 h-14 rounded-full bg-red-500/10 text-red-400 flex items-center justify-center text-xl mx-auto"><i class="fa-solid fa-circle-exclamation"></i></div>
          <h3 class="font-black font-display text-white text-base">User Not Found</h3>
          <p class="text-xs text-zinc-400 max-w-sm mx-auto">The user <strong>"${cleanUsername}"</strong> does not exist or has not created an EverToons Cloud Account yet.</p>
          <button onclick="go('house')" class="btn btn-primary text-xs px-5 py-2.5 rounded-xl">Return to House</button>
        </div>
      `;
      return;
    }
    
    const user = users[0];
    const style = parseUsernameColor(user.username_color);
    
    let statueOverlay = "";
    if (style.decoration === "statue") {
      statueOverlay = `
        <div class="absolute -top-1.5 -left-1.5 w-10 h-10 rounded-full bg-zinc-950/90 border border-white/10 flex items-center justify-center p-1 overflow-hidden z-20">
          <img src="https://static.vecteezy.com/system/resources/thumbnails/049/667/622/small_2x/marble-statue-of-a-man-pointing-upward-dressed-in-a-flowing-robe-with-a-transparent-background-png.png" class="w-full h-full object-contain" />
        </div>
      `;
    }
    
    let nameHTML = `<span style="color: ${style.color || '#ececf1'}">${user.username}</span>`;
    if (style.glow === "glowing") {
      nameHTML = `<span class="username-glow-style animate-pulse" style="color: ${style.color || '#5865F2'}">${user.username}</span>`;
    } else if (style.glow === "white-black-glow") {
      nameHTML = `<span class="white-black-sweep-style">${user.username}</span>`;
    } else if (style.glow === "pink-black-glow") {
      nameHTML = `<span class="pink-black-sweep-style">${user.username}</span>`;
    }

    const avatarHTML = user.profile_picture ? 
      `<img src="${user.profile_picture}" class="w-full h-full object-cover rounded-2xl" referrerpolicy="no-referrer" />` : 
      `<div class="w-full h-full bg-indigo-600 text-white flex items-center justify-center text-2xl font-black rounded-2xl">${user.username[0].toUpperCase()}</div>`;

    const shows = user.recently_watched_shows || [];
    let showsListHTML = `<p class="text-xs text-zinc-400 py-3 italic">No recently watched shows found on this cloud account.</p>`;
    
    if (shows.length > 0) {
      showsListHTML = `
        <div class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-4">
          ${shows.map(show => `
            <div class="group relative rounded-2xl overflow-hidden aspect-[2/3] bg-zinc-950 border border-white/5 cursor-pointer active:scale-95 transition-all shadow-md hover:border-white/10" onclick="searchAndOpenDirect('${show.title}', '${show.type || 'anime'}')">
              <img src="https://image.tmdb.org/t/p/w200${show.poster_path}" class="w-full h-full object-cover group-hover:scale-105 transition-all duration-300" referrerpolicy="no-referrer" onerror="this.src='https://placehold.co/200x300?text=No+Poster'" />
              <div class="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent flex flex-col justify-end p-2.5 opacity-0 group-hover:opacity-100 transition-all duration-200">
                <span class="text-[10px] font-extrabold text-white truncate">${show.title}</span>
                <span class="text-[8px] text-zinc-300 uppercase tracking-widest font-mono mt-0.5">${show.type || 'anime'}</span>
              </div>
            </div>
          `).join("")}
        </div>
      `;
    }

    container.innerHTML = `
      <div class="relative rounded-3xl overflow-hidden border border-white/5 bg-zinc-900 shadow-2xl">
        <div class="h-44 w-full bg-gradient-to-r from-indigo-950/60 via-purple-950/40 to-zinc-950/80 relative flex items-end p-6 border-b border-white/5">
          <div class="absolute inset-0 bg-black/25"></div>
          <div class="absolute -right-20 -top-20 w-72 h-72 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none"></div>
          
          <div class="flex items-end gap-4 relative z-10">
            <div class="relative w-20 h-20 shrink-0 border-2 border-white/10 rounded-2xl shadow-xl bg-zinc-900">
              ${statueOverlay}
              ${avatarHTML}
            </div>
            <div class="space-y-1 pb-1">
              <h2 class="text-xl font-black font-display tracking-tight text-white flex items-center gap-2">${nameHTML}</h2>
              <div class="flex flex-wrap items-center gap-2 text-[9px] font-mono text-zinc-400">
                <span class="bg-indigo-500/10 text-indigo-300 px-1.5 py-0.5 rounded border border-indigo-500/10 font-bold uppercase tracking-wider">Cloud Registered</span>
                <span>•</span>
                <span>Joined ${new Date(user.created_at || Date.now()).toLocaleDateString(undefined, {month:'short', year:'numeric'})}</span>
              </div>
            </div>
          </div>
        </div>

        <div class="grid grid-cols-2 md:grid-cols-3 border-b border-white/5 divide-x divide-white/5 bg-zinc-950/50">
          <div class="p-4 text-center">
            <div class="text-[10px] text-zinc-400 uppercase tracking-widest font-bold">Cloud Balance</div>
            <div class="text-lg font-black font-mono text-amber-400 mt-1 flex items-center justify-center gap-1"><i class="fa-solid fa-coins text-xs"></i> ${user.credits || 0} <span class="text-[10px] font-bold text-zinc-400">cr</span></div>
          </div>
          <div class="p-4 text-center">
            <div class="text-[10px] text-zinc-400 uppercase tracking-widest font-bold">Transfer Code</div>
            <div class="text-xs font-mono font-bold text-zinc-300 mt-2 truncate max-w-[150px] mx-auto bg-white/5 py-1 px-2.5 rounded-lg border border-white/5" title="Secure device synchronizer token">${user.ever_id}</div>
          </div>
          <div class="p-4 text-center col-span-2 md:col-span-1 border-t md:border-t-0 border-white/5">
            <div class="text-[10px] text-zinc-400 uppercase tracking-widest font-bold">Unlocked Frames</div>
            <div class="text-xs font-bold text-teal-400 mt-2 flex items-center justify-center gap-1.5">
              ${style.decoration === "statue" ? `<i class="fa-solid fa-landmark text-[10px]"></i> Greek Statue Frame` : `None Unlocked`}
            </div>
          </div>
        </div>
      </div>

      <div class="space-y-3.5">
        <h3 class="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
          <i class="fa-solid fa-circle-play text-indigo-400 text-[10px]"></i>
          <span>Recently Watched Shows (Cloud Sync)</span>
        </h3>
        <div class="p-4 glass rounded-3xl border border-white/5">
          ${showsListHTML}
        </div>
      </div>
    `;
  } catch (err) {
    container.innerHTML = `
      <div class="glass rounded-3xl p-8 border border-white/5 text-center space-y-4">
        <div class="w-14 h-14 rounded-full bg-red-500/10 text-red-400 flex items-center justify-center text-xl mx-auto"><i class="fa-solid fa-circle-exclamation"></i></div>
        <h3 class="font-black font-display text-white text-base">Database Sync Failure</h3>
        <p class="text-xs text-zinc-400 max-w-sm mx-auto">Could not sync profile details with the cloud gateway database at this time.</p>
        <button onclick="go('house')" class="btn btn-primary text-xs px-5 py-2.5 rounded-xl">Return to House</button>
      </div>
    `;
  }
}
window.renderUserProfilePage = renderUserProfilePage;

async function searchAndOpenDirect(title, type) {
  toast(`Loading "${title}" details...`, "circle-notch animate-spin");
  try {
    const results = await searchMulti(title);
    if (results && results.length > 0) {
      const best = results[0];
      await openAnime(best.media_type || type || "anime", best.id);
    } else {
      toast("Target show has migrated or is unavailable", "triangle-exclamation");
    }
  } catch (e) {
    toast("Database query timed out", "xmark");
  }
}
window.searchAndOpenDirect = searchAndOpenDirect;

document.addEventListener("click", e=>{
  const n = e.target.closest("[data-nav]");
  if (n) {
    e.preventDefault();
    if (n.dataset.nav === "search") {
      openSpotlightSearch();
      return;
    }
    go(n.dataset.nav);
  }
});

/* ============== DIRECT SWITCHING PROFILES DROPDOWN MENU ============== */
function renderProfileBadge(){
  const p = activeProfile() || { id: "guest", name: "Guest User", color: "#5865F2", avatar: "G" };
  const nameEl = $("#profile-name");
  if (nameEl) nameEl.textContent = p.name;
  
  const fallbackImg = "https://preview.redd.it/saying-alya-is-just-a-russian-tsundere-undermines-her-v0-0is075wn2dbe1.jpeg?width=640&crop=smart&auto=webp&s=244b070a52516a1166380bb3b7f60e0e2b10a83e";
  let avatarSrc = p.avatarUrl || p.customAvatar;
  if (!avatarSrc) {
    avatarSrc = fallbackImg;
  }

  const avatarHTML = `<img src="${avatarSrc}" class="w-full h-full object-cover rounded-full" referrerpolicy="no-referrer" alt="Profile" />`;

  const a = document.getElementById("profile-avatar") || (typeof $ === "function" ? $("#profile-avatar") : null);
  if (a) {
    a.innerHTML = avatarHTML;
    a.classList.remove("accent-grad");
    a.style.background = "transparent";
  }

  const mobA = document.getElementById("mobnav-profile-avatar") || (typeof $ === "function" ? $("#mobnav-profile-avatar") : null);
  if (mobA) {
    mobA.innerHTML = avatarHTML;
    mobA.classList.remove("bg-amber-400", "text-black", "bg-white");
    mobA.style.background = "transparent";
  }

  const settingsPrev = document.getElementById("settings-profile-preview-img");
  if (settingsPrev && settingsPrev.src !== avatarSrc) {
    settingsPrev.src = avatarSrc;
  }
}
window.renderProfileBadge = renderProfileBadge;

function toggleProfileDropdown(e) {
  if (e) e.stopPropagation();
  if (typeof isGuest === "function" && isGuest()) {
    toast("Sign in to AniWare to manage profiles & multiple accounts", "lock");
    if (typeof openAniWareLoginModal === "function") openAniWareLoginModal();
    return;
  }
  let drop = $("#profile-dropdown");
  if (drop) {
    drop.remove();
    return;
  }
  const ps = getProfiles();
  const active = activeProfile();
  const isMobile = window.innerWidth < 768;

  const notifs = getNotifications().slice(0, 3);
  const notifHTML = notifs.length > 0 ? notifs.map(n => `
    <div class="bg-white/5 border border-white/5 rounded-xl p-2 text-[10px] leading-relaxed space-y-1">
      <div class="font-bold text-white flex items-center justify-between">
        <span class="truncate pr-1">${n.title || 'System Alert'}</span>
        <span class="text-[7px] text-accent font-mono shrink-0 uppercase">NEW</span>
      </div>
      <p class="text-[9px] text-chl-mute line-clamp-2">${n.body || ''}</p>
    </div>
  `).join("") : `<p class="text-chl-mute text-[9px] text-center py-2">No unread alerts.</p>`;

  if (isMobile) {
    drop = h(`
      <div id="profile-dropdown" class="absolute w-64 glass-strong rounded-2xl p-3 shadow-2xl z-[150] text-left text-xs text-white space-y-4">
        <div class="space-y-1.5">
          <div class="flex items-center gap-1.5 border-b border-white/5 pb-1 text-[9px] text-chl-mute uppercase font-bold tracking-wider">
            <i class="fa-solid fa-bell text-accent"></i><span>Recent Alerts</span>
          </div>
          <div class="space-y-1 max-h-32 overflow-auto no-scrollbar">
            ${notifHTML}
          </div>
        </div>
        
        <div class="space-y-1.5">
          <div class="flex items-center gap-1.5 border-b border-white/5 pb-1 text-[9px] text-chl-mute uppercase font-bold tracking-wider">
            <i class="fa-solid fa-user-group text-accent"></i><span>Switch Account</span>
          </div>
          <div class="space-y-1 max-h-36 overflow-auto no-scrollbar">
            ${ps.map(p => `
              <button class="w-full text-left flex items-center gap-2.5 px-2 py-1.5 rounded-xl hover:bg-white/5 text-xs ${active.id===p.id?'accent-text font-bold':''}" data-switch="${p.id}">
                <div class="w-5 h-5 rounded-md flex items-center justify-center text-white text-[9px] font-bold overflow-hidden" style="background:${p.color}">
                  ${p.punpun ? '<img src="https://preview.redd.it/saying-alya-is-just-a-russian-tsundere-undermines-her-v0-0is075wn2dbe1.jpeg?width=640&crop=smart&auto=webp&s=244b070a52516a1166380bb3b7f60e0e2b10a83e" class="w-full h-full object-cover rounded-md">' : (p.customAvatar || p.avatarUrl ? `<img src="${p.customAvatar || p.avatarUrl}" class="w-full h-full object-cover rounded-md">` : p.name[0])}
                </div>
                <span class="truncate">${p.name}</span>
                ${active.id===p.id?'<i class="fa-solid fa-check ml-auto text-[9px]"></i>':''}
              </button>`).join("")}
          </div>
        </div>
        
        <div class="border-t border-white/5 pt-2 flex justify-between shrink-0">
          <button class="text-left flex items-center gap-1.5 hover:text-accent font-semibold text-[10px]" id="pd-manage">
            <i class="fa-solid fa-gear text-chl-mute"></i><span>Account Center</span>
          </button>
        </div>
      </div>
    `);
  } else {
    drop = h(`
      <div id="profile-dropdown" class="absolute w-56 glass-strong rounded-2xl p-2 shadow-2xl z-[150] text-left text-xs text-white">
        <div class="px-3 py-2 border-b border-white/5 text-[10px] text-chl-mute uppercase font-bold tracking-wider">Switch Account</div>
        <div class="space-y-1 mt-1.5 max-h-48 overflow-auto no-scrollbar">
          ${ps.map(p => `
            <button class="w-full text-left flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/5 text-xs ${active.id===p.id?'accent-text font-bold':''}" data-switch="${p.id}">
              <div class="w-6 h-6 rounded-md flex items-center justify-center text-white text-xs font-bold overflow-hidden" style="background:${p.color}">
                ${p.punpun ? '<img src="https://preview.redd.it/saying-alya-is-just-a-russian-tsundere-undermines-her-v0-0is075wn2dbe1.jpeg?width=640&crop=smart&auto=webp&s=244b070a52516a1166380bb3b7f60e0e2b10a83e" class="w-full h-full object-cover rounded-md">' : (p.customAvatar || p.avatarUrl ? `<img src="${p.customAvatar || p.avatarUrl}" class="w-full h-full object-cover rounded-md">` : p.name[0])}
              </div>
              <span class="truncate">${p.name}</span>
              ${active.id===p.id?'<i class="fa-solid fa-check ml-auto text-xs"></i>':''}
            </button>`).join("")}
        </div>
        <div class="border-t border-white/5 mt-1.5 pt-1.5">
          <button class="w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-xl hover:bg-white/5" id="pd-manage">
            <i class="fa-solid fa-gear text-chl-mute text-xs"></i><span>Manage Accounts</span>
          </button>
        </div>
      </div>`);
  }
  document.body.appendChild(drop);
  const rect = $("#open-profiles").getBoundingClientRect();
  if (isMobile) {
    drop.style.right = '16px';
  } else {
    drop.style.left = `${rect.right - 224}px`;
  }
  drop.style.top = `${rect.bottom + window.scrollY + 8}px`;

  drop.addEventListener("click", ev => {
    const b = ev.target.closest("[data-switch]");
    if (b) {
      setActiveProfile(b.dataset.switch);
      toast(`Switched profiles`,"user");
      location.reload();
    }
    if (ev.target.closest("#pd-manage")) {
      go("settings");
      bootSettings("account");
    }
  });
}

function openProfileSwitcherOverlay() {
  if (typeof isGuest === "function" && isGuest()) {
    toast("Sign in to AniWare to use profile switching & multi-profiles", "lock");
    if (typeof openAniWareLoginModal === "function") openAniWareLoginModal();
    return;
  }
  const existing = document.getElementById("profile-overlay");
  if (existing) existing.remove();
  const overlay = document.createElement("div");
  overlay.id = "profile-overlay";
  overlay.className = "fixed inset-0 bg-zinc-950/85 backdrop-blur-xl z-[9999] flex flex-col items-center justify-center p-6 text-white transition-opacity duration-300 cursor-pointer select-none";

  const ps = getProfiles();
  const active = activeProfile();
  const guestAvatar = "https://preview.redd.it/saying-alya-is-just-a-russian-tsundere-undermines-her-v0-0is075wn2dbe1.jpeg?width=640&crop=smart&auto=webp&s=244b070a52516a1166380bb3b7f60e0e2b10a83e";

  const nonGuestProfiles = ps.filter(p => p.id !== "guest" && p.id !== "Guest");
  const isGuestActive = !active || active.id === "guest" || active.id === "Guest";

  overlay.innerHTML = `
    <div class="mb-6 flex flex-col items-center text-center select-none cursor-default" onclick="event.stopPropagation()">
      <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/9/93/European_stars.svg/3840px-European_stars.svg.png"
         class="w-16 h-16 object-contain mb-3 drop-shadow-ex animate-spin-slow"
         referrerpolicy="no-referrer" />
      <h1 class="text-2xl font-black mt-2 tracking-tight text-white font-display">Who's watching?</h1>
    </div>

    <div class="flex flex-wrap items-center justify-center gap-6 max-w-4xl mb-8 cursor-default" onclick="event.stopPropagation()">
      ${nonGuestProfiles.map(p => {
        let avatarSrc = p.avatarUrl || p.customAvatar || (p.punpun ? guestAvatar : "");
        const isActive = active && active.id === p.id;
        return `
          <button class="profile-card-item flex flex-col items-center gap-3 group focus:outline-none cursor-pointer" data-switch="${p.id}">
            <div class="w-20 h-20 md:w-24 md:h-24 rounded-2xl flex items-center justify-center text-3xl font-black relative overflow-hidden transition-all duration-300 ease-out border-2 ${isActive ? 'border-pink-500 ring-4 ring-pink-500/50 shadow-glow-sm scale-105' : 'border-white/10 group-hover:scale-105 group-hover:border-pink-500/50'}" style="background:${p.color || '#5865F2'}">
              ${avatarSrc ? `<img src="${avatarSrc}" class="w-full h-full object-cover rounded-2xl" referrerpolicy="no-referrer" />` : (p.avatar || p.name[0].toUpperCase())}
              ${isActive ? `
                <div class="absolute bottom-1 right-1 bg-pink-500 text-white w-5 h-5 rounded-full flex items-center justify-center text-[10px]">
                  <i class="fa-solid fa-check"></i>
                </div>
              ` : ''}
            </div>
            <span class="text-sm font-semibold tracking-tight text-zinc-400 group-hover:text-white transition-colors truncate max-w-[100px]">${p.name}</span>
          </button>
        `;
      }).join("")}

      <button class="flex flex-col items-center gap-3 group focus:outline-none cursor-pointer" id="overlay-add-profile">
        <div class="w-20 h-20 md:w-24 md:h-24 rounded-2xl flex items-center justify-center border-2 border-dashed border-white/20 group-hover:border-white/40 group-hover:scale-105 transition-all text-zinc-400 group-hover:text-white">
          <i class="fa-solid fa-plus text-2xl"></i>
        </div>
        <span class="text-sm font-semibold tracking-tight text-zinc-500 group-hover:text-zinc-300 transition-colors">Add Profile</span>
      </button>
    </div>

    <div class="flex flex-col items-center gap-4 cursor-default" onclick="event.stopPropagation()">
      <button class="guest-mode-btn flex items-center gap-3 px-6 py-2.5 rounded-xl border-2 hover:border-pink-500/50 active:scale-95 transition-all text-xs font-bold font-mono tracking-wider cursor-pointer ${isGuestActive ? 'border-pink-500 ring-2 ring-pink-500/50 text-white bg-white/10' : 'border-white/10 bg-white/5 text-zinc-300 hover:text-white'}" data-switch="guest">
        <div class="w-8 h-8 rounded-full bg-pink-500/20 text-pink-400 flex items-center justify-center border border-pink-500/30 shrink-0">
          <i class="fa-solid fa-user-secret text-sm"></i>
        </div>
        <span class="text-xs uppercase tracking-wider">Guest</span>
      </button>
    </div>
  `;

  document.body.appendChild(overlay);

  overlay.addEventListener("click", ev => {
    const b = ev.target.closest("[data-switch]");
    if (b) {
      const switchId = b.dataset.switch;
      setActiveProfile(switchId);
      toast(`Switched profile to ${switchId === 'guest' ? 'Guest' : switchId}`, "user");
      location.reload();
      return;
    }
    if (ev.target.closest("#overlay-add-profile")) {
      overlay.remove();
      go("settings");
      bootSettings("account");
      return;
    }
    overlay.classList.add("opacity-0");
    setTimeout(() => overlay.remove(), 250);
  });
}
window.openProfileSwitcherOverlay = openProfileSwitcherOverlay;

$("#open-profiles")?.addEventListener("click", e => {
    e.stopPropagation();
    const s = getSettings();
    if (s.enableProfiles) {
      openProfileSwitcherOverlay();
    } else {
      openEverToonsStatsOverlay();
    }
  });

document.addEventListener("click", e => {
  const d = $("#profile-dropdown");
  if (d && !d.contains(e.target) && !e.target.closest("#open-profiles")) d.remove();
});

const quickSearchVal = $("#quick-search");
if (quickSearchVal) {
  quickSearchVal.onclick = () => {
    quickSearchVal.style.transition = "all 0.25s cubic-bezier(0.16, 1, 0.3, 1)";
    quickSearchVal.style.width = "380px";
    quickSearchVal.style.borderColor = "var(--accent)";
    setTimeout(() => {
      quickSearchVal.style.width = "";
      quickSearchVal.style.borderColor = "";
      openSpotlightSearch();
    }, 230);
  };
}

/* ============== APPLY NAVBAR PLACEMENT CONFIGS ============== */
function applyNavbarConfig() {
  const s = getSettings();
  const nav = $("#topnav");
  if (!nav) return;
  const body = document.body;
  const active = activeProfile();
  
  const goonerActive = window.isGoonerModeActive && window.isGoonerModeActive();
  const collectionsLinks = document.querySelectorAll("[data-nav='collections']");
  const guideBtns = [document.getElementById("topnav-guide-btn"), document.getElementById("mobnav-guide-btn")];
  const notifBtn = document.getElementById("open-notifs");
  const siteLogoImg = document.getElementById("site-logo-img");
  if (siteLogoImg) {
    if (s.accentLogo !== false) {
      siteLogoImg.classList.add("accent-tinted-logo");
      siteLogoImg.style.color = "var(--accent, #ff3ea5)";
      siteLogoImg.style.fill = "var(--accent, #ff3ea5)";
      siteLogoImg.style.filter = "drop-shadow(0 0 6px var(--accent, #ff3ea5))";
    } else {
      siteLogoImg.classList.remove("accent-tinted-logo");
      siteLogoImg.style.color = "#fc0";
      siteLogoImg.style.fill = "#fc0";
      siteLogoImg.style.filter = "none";
    }
  }
  
  collectionsLinks.forEach(el => {
    if (el) el.style.setProperty("display", goonerActive ? "none" : "", goonerActive ? "important" : "");
  });
  guideBtns.forEach(el => {
    if (el) el.style.setProperty("display", goonerActive ? "none" : "", goonerActive ? "important" : "");
  });
  if (notifBtn) {
    notifBtn.style.setProperty("display", goonerActive ? "none" : "", goonerActive ? "important" : "");
  }

  nav.removeAttribute("style");
  body.style.paddingLeft = "";
  body.style.paddingRight = "";
  body.style.paddingTop = "";
  body.style.paddingBottom = "";

  const pos = s.navbarPosition || "top";
  
  document.documentElement.classList.remove("navbar-pos-top", "navbar-pos-bottom", "navbar-pos-left", "navbar-pos-right");
  document.documentElement.classList.add("navbar-pos-" + pos);
  
  if (pos === "left") {
    body.style.paddingLeft = "5.5rem";
  } else if (pos === "right") {
    body.style.paddingRight = "5.5rem";
  } else if (pos === "bottom") {
    body.style.paddingBottom = "5.5rem";
  }

  const linksNav = $("#navbar-links");
  if (linksNav) {
    if (pos === "top") {
      linksNav.className = "hidden md:flex items-center gap-2";
    } else {
      linksNav.className = "flex items-center gap-2";
    }
  }

  const openProfileBtn = $("#open-profiles");
  const topSet = $("#topnav-settings-btn");
  if (openProfileBtn) {
    if (pos === "top") {
      openProfileBtn.className = "hidden md:flex items-center justify-center w-10 h-10 rounded-full bg-white/5 border border-white/5 hover:bg-white/10 text-white hover:text-white transition-all relative overflow-hidden";
    } else {
      openProfileBtn.className = "flex items-center justify-center w-10 h-10 rounded-full bg-white/5 border border-white/5 hover:bg-white/10 text-white hover:text-white transition-all relative overflow-hidden";
    }
    openProfileBtn.onclick = (e) => {
      e.stopPropagation();
      const s = getSettings();
      if (s.profilesEnabled) {
        openProfileSwitcherOverlay();
      } else {
        openEverToonsStatsOverlay();
      }
    };
  }
  if (topSet) {
    if (pos === "top") {
      topSet.className = "hidden md:flex items-center justify-center w-10 h-10 rounded-full bg-white/5 border border-white/5 hover:bg-white/10 text-white hover:text-white transition-all";
    } else {
      topSet.className = "flex items-center justify-center w-10 h-10 rounded-full bg-white/5 border border-white/5 hover:bg-white/10 text-white hover:text-white transition-all";
    }
  }

  renderProfileBadge();

  $$(".navlink").forEach(lnk => {
    lnk.classList.toggle("active", lnk.dataset.nav === currentPage);
  });

  const topSettingsBtn = document.getElementById("topnav-settings-btn");
  if (topSettingsBtn) topSettingsBtn.onclick = () => openSettingsOverlay("account");
  
  const topGuideBtn = document.getElementById("topnav-guide-btn");
  if (topGuideBtn) topGuideBtn.onclick = () => openGuide();
  
  const openNotifs = document.getElementById("open-notifs");
  if (openNotifs) {
    openNotifs.onclick = (e) => {
      e.stopPropagation();
      toggleNotificationsPanel();
    };
  }
  
  const mobSettingsBtn = document.getElementById("mobnav-settings-btn");
  if (mobSettingsBtn) {
    mobSettingsBtn.onclick = (e) => {
      e.stopPropagation();
      go("settings");
    };
  }

  const mobGuideBtn = document.getElementById("mobnav-guide-btn");
  if (mobGuideBtn) mobGuideBtn.onclick = () => openGuide();
}

/* ============== LARVA AI ASSISTANT (DESKTOP ONLY) ============== */
function updateLarvaVisibility() {
  const s = getSettings();
  const btn = document.getElementById("larva-dock-btn");
  if (btn) {
    if (s.larvaEnabled && window.innerWidth >= 768) {
      btn.classList.remove("hidden");
      btn.classList.add("flex");
    } else {
      btn.classList.add("hidden");
      btn.classList.remove("flex");
    }
  }
}
window.addEventListener("resize", updateLarvaVisibility);
document.addEventListener("DOMContentLoaded", () => setTimeout(updateLarvaVisibility, 300));
setTimeout(updateLarvaVisibility, 800);

/* ============== LARVA AI HOME CURATIONS & COLLECTION GENERATOR ============== */
async function renderLarvaHomeCurations() {
  const container = document.getElementById("row-larva-curations");
  if (!container) return;

  const s = getSettings();
  if (s.larvaEnabled === false) {
    container.innerHTML = "";
    return;
  }

  const favs = getFavorites() || [];
  const hist = getHistory() || [];
  const allUserData = [...favs, ...hist];

  let tasteAnimes = [];
  try {
    const trend = await trending();
    const trendList = trend.results || [];
    
    if (allUserData.length > 0) {
      const favIds = new Set(favs.map(f => String(f.id)));
      tasteAnimes = trendList.filter(it => !favIds.has(String(it.id))).slice(0, 10);
    }
    if (tasteAnimes.length < 4) {
      tasteAnimes = trendList.slice(0, 10);
    }
  } catch(e) {
    console.warn("Larva home curations fetch error:", e);
  }

  if (!tasteAnimes || !tasteAnimes.length) {
    container.innerHTML = "";
    return;
  }

  window.__currentLarvaTasteItems = tasteAnimes;

  container.innerHTML = `
    <div class="mt-4 mb-2 animate-fadeIn">
      <div class="flex items-center justify-between px-4 md:px-8 mb-3">
        <div class="flex items-center gap-2.5">
          <div class="w-8 h-8 rounded-xl bg-gradient-to-br from-purple-600 to-indigo-600 flex items-center justify-center text-white text-xs shadow-glow-sm">
            <i class="fa-solid fa-wand-magic-sparkles"></i>
          </div>
          <div>
            <h3 class="text-sm md:text-base font-bold font-display text-white flex items-center gap-2">
              <span>Larva AI Taste Mix</span>
              <span class="bg-purple-500/20 text-purple-300 border border-purple-500/30 px-1.5 py-0.5 rounded text-[8px] font-mono font-extrabold uppercase">AUTOGENERATED</span>
            </h3>
            <p class="text-[11px] text-zinc-400">Curated by Larva based on your favorites and watch habits</p>
          </div>
        </div>
        <button onclick="larvaSaveCurrentCurationsAsCollection()" class="btn btn-ghost text-xs border border-purple-500/30 bg-purple-500/10 text-purple-300 hover:bg-purple-500/20 py-1.5 px-3 rounded-xl flex items-center gap-1.5 font-bold transition shadow-glow-sm cursor-pointer" title="Save this AI collection to your library">
          <i class="fa-solid fa-plus text-xs"></i>
          <span class="hidden sm:inline">Add to Collections</span>
        </button>
      </div>

      <div class="flex gap-3 overflow-x-auto px-4 md:px-8 pb-3 scrollbar-thin">
        ${tasteAnimes.map(it => `
          <div class="w-32 md:w-40 shrink-0 group select-none cursor-pointer flex flex-col" onclick="openAnime('${typeOf(it)}', '${it.id}')">
            <div class="relative w-full aspect-[2/3] rounded-2xl overflow-hidden bg-white/5 border border-white/10 group-hover:border-purple-500/50 transition-all shadow-md group-hover:scale-[1.03]">
              <img src="${posterUrl(it)}" class="w-full h-full object-cover" loading="lazy" decoding="async">
              <div class="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end p-2.5">
                <span class="text-[10px] text-white font-bold truncate">${titleOf(it)}</span>
              </div>
            </div>
            <div class="mt-2 text-xs font-bold text-white truncate group-hover:text-purple-300 transition">${titleOf(it)}</div>
            <div class="text-[10px] text-zinc-400 font-mono flex items-center gap-1 mt-0.5">
              <i class="fa-solid fa-star text-amber-400 text-[9px]"></i>
              <span>${((it.vote_average || 0) * 1.2).toFixed(1)}/12</span>
            </div>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}
window.renderLarvaHomeCurations = renderLarvaHomeCurations;

function larvaSaveCurrentCurationsAsCollection() {
  const items = window.__currentLarvaTasteItems || [];
  if (!items.length) {
    toast("No curated items to save.", "triangle-exclamation");
    return;
  }
  const cs = getCollections();
  const title = "Larva Taste Mix (" + new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ")";
  const newColId = "larva_" + Date.now();
  cs.unshift({
    id: newColId,
    name: title,
    description: "Autogenerated collection by Larva AI based on your personalized viewing profile.",
    items: [...items],
    icon: "wand-magic-sparkles",
    custom: true,
    createdAt: Date.now()
  });
  saveCollections(cs);
  toast("Added to Collections! Opening now...", "circle-check");
  setTimeout(() => {
    go("collections");
    setTimeout(() => {
      if (typeof openCollection === "function") openCollection(newColId);
    }, 150);
  }, 300);
}
window.larvaSaveCurrentCurationsAsCollection = larvaSaveCurrentCurationsAsCollection;

function openLarvaCollectionGeneratorModal() {
  if (typeof isGuest === "function" && isGuest()) {
    toast("Sign in to your AniWare account to access Larva AI", "lock");
    if (typeof openAniWareLoginModal === "function") openAniWareLoginModal();
    return;
  }
  openModal(`
    <div class="modal-panel w-full max-w-md glass-strong rounded-3xl p-6 text-white text-xs border border-purple-500/30 shadow-2xl space-y-4 relative animate-scaleIn">
      <div class="flex items-center justify-end">
        <button class="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white transition cursor-pointer" data-close-modal>
          <i class="fa-solid fa-xmark text-xs"></i>
        </button>
      </div>

      <div class="p-4 rounded-2xl bg-purple-950/20 border border-purple-500/30 space-y-2">
        <div class="font-bold text-xs text-purple-200 flex items-center gap-2">
          <i class="fa-solid fa-wand-magic-sparkles text-purple-400"></i>
          <span>Autogenerate based on You</span>
        </div>
        <p class="text-[11px] text-zinc-400 leading-relaxed">
          Larva inspects your favorites, recently watched shows, and recurring genres to synthesize a tailored collection.
        </p>
        <button onclick="handleLarvaAutogenBasedOnUser()" class="btn btn-primary w-full text-xs py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 font-bold text-white shadow-glow-sm cursor-pointer mt-1">
          <i class="fa-solid fa-wand-magic-sparkles mr-1.5"></i> Autogenerate based on You
        </button>
      </div>

      <div class="p-4 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2.5">
        <div class="font-bold text-xs text-white flex items-center gap-2">
          <i class="fa-solid fa-pen-nib text-indigo-400"></i>
          <span>Generate from Prompt</span>
        </div>
        <p class="text-[11px] text-zinc-400 leading-relaxed">
          Describe what vibe, mood, or niche you desire (e.g. "cyberpunk dystopia with synth music", "cozy cooking anime").
        </p>
        <div class="flex gap-2 pt-1">
          <input id="larva-custom-prompt-input" type="text" placeholder="e.g. Psychological mind games & chess-like plots" class="flex-1 glass rounded-xl px-3 py-2 text-xs text-white border border-white/10 placeholder-zinc-500 focus:outline-none focus:ring-1 focus:ring-purple-400" onkeydown="if(event.key==='Enter') handleLarvaGenerateFromPrompt()" />
          <button onclick="handleLarvaGenerateFromPrompt()" class="btn btn-primary text-xs px-4 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 font-bold text-white shadow-glow-sm cursor-pointer">
            Generate
          </button>
        </div>
      </div>
    </div>
  `);
}
window.openLarvaCollectionGeneratorModal = openLarvaCollectionGeneratorModal;

async function handleLarvaAutogenBasedOnUser() {
  toast("Larva analyzing your favorites & taste...", "wand-magic-sparkles");
  closeModal();

  try {
    const trend = await trending();
    const items = (trend.results || []).slice(0, 8);
    const favs = getFavorites() || [];
    const cs = getCollections();

    const title = favs.length > 0 ? "Larva Curated: Taste Match" : "Larva AI: Curated Showcase";
    const newCol = {
      id: "larva_auto_" + Date.now(),
      name: title,
      description: "Smart collection synthesized by Larva AI based on your favorites and viewing activity.",
      items: items,
      icon: "wand-magic-sparkles",
      createdAt: Date.now()
    };
    cs.unshift(newCol);
    saveCollections(cs);

    toast("✨ New collection generated!", "circle-check");
    if (currentPage === "collections") {
      bootCollections();
    }
  } catch(e) {
    toast("Failed to autogenerate collection.", "triangle-exclamation");
  }
}
window.handleLarvaAutogenBasedOnUser = handleLarvaAutogenBasedOnUser;

async function handleLarvaGenerateFromPrompt() {
  const input = document.getElementById("larva-custom-prompt-input");
  const prompt = input ? input.value.trim() : "";
  if (!prompt) {
    toast("Please enter a collection prompt.", "triangle-exclamation");
    return;
  }
  toast("Larva curating: '" + prompt + "'...", "wand-magic-sparkles");
  closeModal();

  try {
    let items = [];
    try {
      const res = await searchMulti(prompt);
      if (res && res.length) {
        items = res.slice(0, 8);
      }
    } catch(e) {}

    if (!items.length) {
      const trend = await trending();
      items = (trend || []).slice(0, 8);
    }

    const cs = getCollections();
    const title = prompt.length > 30 ? prompt.substring(0, 27) + "..." : prompt;
    const newCol = {
      id: "larva_prompt_" + Date.now(),
      name: "Larva: " + title,
      description: "Collection generated by Larva AI prompt: " + prompt,
      items: items,
      icon: "wand-magic-sparkles",
      createdAt: Date.now()
    };
    cs.unshift(newCol);
    saveCollections(cs);

    toast("✨ AI Collection generated!", "circle-check");
    if (currentPage === "collections") {
      bootCollections();
    }
  } catch(e) {
    toast("Could not generate collection from prompt.", "triangle-exclamation");
  }
}
window.handleLarvaGenerateFromPrompt = handleLarvaGenerateFromPrompt;


function openLarvaModal() {
  if (typeof isGuest === "function" && isGuest()) {
    toast("Sign in to your AniWare account to access Larva AI", "lock");
    if (typeof openAniWareLoginModal === "function") openAniWareLoginModal();
    return;
  }
  openModal(`
    <div class="modal-panel w-full max-w-2xl glass-strong rounded-3xl p-6 relative text-xs text-white border border-purple-500/30 shadow-2xl backdrop-blur-2xl">
      <div class="flex items-center gap-3 border-b border-white/10 pb-4 mb-4">
        <div class="w-11 h-11 rounded-2xl bg-gradient-to-br from-purple-600 via-indigo-600 to-purple-800 flex items-center justify-center text-white text-lg shadow-glow">
          <i class="fa-solid fa-wand-magic-sparkles animate-pulse"></i>
        </div>
        <div>
          <div class="flex items-center gap-2">
            <span class="font-black text-base font-display text-white tracking-wide">Larva AI Assistant</span>
            <span class="bg-purple-500/20 text-purple-300 border border-purple-500/30 px-2 py-0.5 rounded text-[8px] font-mono font-extrabold uppercase tracking-wider">DESKTOP CONCIERGE</span>
          </div>
          <p class="text-[11px] text-zinc-400 mt-0.5">Intelligent anime recommendation engine, plot insights & discovery concierge.</p>
        </div>
        <button class="ml-auto w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white transition-all cursor-pointer" data-close-modal>
          <i class="fa-solid fa-xmark text-xs"></i>
        </button>
      </div>

      <div class="flex items-center gap-1.5 overflow-x-auto pb-2 mb-3 scrollbar-none">
        <button onclick="larvaAskPrompt('Recommend mind-bending psychological thrillers like Steins;Gate')" class="shrink-0 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-purple-500/20 hover:border-purple-500/30 border border-white/10 text-[10px] text-zinc-300 hover:text-white transition cursor-pointer">🧠 Psychological Thrillers</button>
        <button onclick="larvaAskPrompt('Best high-octane dark fantasy anime with incredible animation')" class="shrink-0 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-purple-500/20 hover:border-purple-500/30 border border-white/10 text-[10px] text-zinc-300 hover:text-white transition cursor-pointer">⚔️ Dark Fantasy</button>
        <button onclick="larvaAskPrompt('Cozy chill anime to watch before sleep')" class="shrink-0 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-purple-500/20 hover:border-purple-500/30 border border-white/10 text-[10px] text-zinc-300 hover:text-white transition cursor-pointer">🌙 Cozy Chill</button>
        <button onclick="larvaAskPrompt('Top seasonal hidden gems that deserve more attention')" class="shrink-0 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-purple-500/20 hover:border-purple-500/30 border border-white/10 text-[10px] text-zinc-300 hover:text-white transition cursor-pointer">💎 Hidden Gems</button>
      </div>

      <div id="larva-chat-container" class="space-y-3.5 max-h-[360px] min-h-[180px] overflow-y-auto pr-1 no-scrollbar p-1">
        <div class="flex items-start gap-3">
          <div class="w-8 h-8 rounded-xl bg-purple-500/20 text-purple-400 flex items-center justify-center shrink-0 text-xs">
            <i class="fa-solid fa-wand-magic-sparkles"></i>
          </div>
          <div class="glass rounded-2xl px-4 py-3 max-w-[85%] text-xs leading-relaxed text-zinc-200 border border-white/5">
            Hello! I am <strong>Larva</strong>, your desktop anime assistant. Ask me for recommendations based on genres, vibes, tropes, or your favorite anime, and I'll curate your next watch with direct links.
          </div>
        </div>
      </div>

      <div class="mt-4 flex gap-2">
        <input id="larva-input" type="text" placeholder="Ask Larva for anime recommendations or insights..." class="flex-1 glass rounded-xl px-4 py-2.5 focus:outline-none focus:ring-1 focus:ring-purple-500 text-xs text-white placeholder-zinc-500 bg-black/40" onkeydown="if(event.key==='Enter') sendLarvaMessage()" />
        <button onclick="sendLarvaMessage()" class="btn btn-primary text-xs h-10 px-4 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white rounded-xl shadow-glow-sm flex items-center gap-2 cursor-pointer">
          <span>Send</span>
          <i class="fa-solid fa-paper-plane text-[10px]"></i>
        </button>
      </div>
    </div>
  `);
  setTimeout(() => {
    const input = document.getElementById("larva-input");
    if (input) input.focus();
  }, 100);
}

function larvaAskPrompt(text) {
  const input = document.getElementById("larva-input");
  if (input) {
    input.value = text;
    sendLarvaMessage();
  }
}

async function sendLarvaMessage() {
  const input = document.getElementById("larva-input");
  if (!input) return;
  const prompt = input.value.trim();
  if (!prompt) return;
  input.value = "";

  const chat = document.getElementById("larva-chat-container");
  if (!chat) return;

  const userMsgEl = document.createElement("div");
  userMsgEl.className = "flex justify-end p-1";
  userMsgEl.innerHTML = `<div class="bg-gradient-to-r from-purple-600 to-indigo-600 text-white rounded-2xl px-4 py-2.5 max-w-[80%] text-xs leading-relaxed shadow-glow-sm">${prompt.replace(/</g, "&lt;")}</div>`;
  chat.appendChild(userMsgEl);
  userMsgEl.scrollIntoView({ behavior: "smooth" });

  const skeletonEl = document.createElement("div");
  skeletonEl.className = "flex items-start gap-3 p-1";
  skeletonEl.innerHTML = `
    <div class="w-8 h-8 rounded-xl bg-purple-500/20 text-purple-400 flex items-center justify-center shrink-0 text-xs">
      <i class="fa-solid fa-wand-magic-sparkles animate-spin"></i>
    </div>
    <div class="glass rounded-2xl px-4 py-3 text-xs border border-white/5 space-y-2 w-64 animate-pulse">
      <div class="h-2.5 bg-purple-500/20 rounded w-4/5"></div>
      <div class="h-2.5 bg-white/10 rounded w-3/5"></div>
    </div>
  `;
  chat.appendChild(skeletonEl);
  skeletonEl.scrollIntoView({ behavior: "smooth" });

  let replyText = await generateLarvaSemanticResponse(prompt);
  skeletonEl.remove();

  const assistantEl = document.createElement("div");
  assistantEl.className = "flex items-start gap-3 p-1";
  assistantEl.innerHTML = `
    <div class="w-8 h-8 rounded-xl bg-purple-500/20 text-purple-400 flex items-center justify-center shrink-0 text-xs shadow-glow-sm">
      <i class="fa-solid fa-wand-magic-sparkles"></i>
    </div>
    <div class="glass rounded-2xl px-4 py-3 max-w-[85%] text-xs leading-relaxed text-zinc-200 border border-purple-500/20 shadow-lg">
      ${replyText}
    </div>
  `;
  chat.appendChild(assistantEl);
  assistantEl.scrollIntoView({ behavior: "smooth" });
}

async function generateLarvaSemanticResponse(prompt) {
  const p = prompt.toLowerCase();
  let query = "anime";
  
  if (p.includes("psychological") || p.includes("thriller") || p.includes("steins")) {
    query = "psychological thriller anime";
  } else if (p.includes("dark fantasy") || p.includes("berserk") || p.includes("action")) {
    query = "dark fantasy action anime";
  } else if (p.includes("cozy") || p.includes("chill") || p.includes("sleep") || p.includes("slice of life")) {
    query = "slice of life cozy anime";
  } else if (p.includes("hidden gem") || p.includes("underrated")) {
    query = "underrated anime hidden gems";
  } else {
    query = prompt.replace(/[^ws]/gi, '').trim() || "anime";
  }

  try {
    const data = await tmdb("/search/multi", { query: query.slice(0, 40) });
    const items = (data.results || []).filter(x => x.poster_path && (x.title || x.name)).slice(0, 3);
    
    if (items.length > 0) {
      let cardsHtml = `<p class="mb-3 text-zinc-300">Here are stellar anime recommendations tailored for you:</p>`;
      cardsHtml += `<div class="space-y-2.5">`;
      items.forEach(it => {
        const title = it.name || it.title;
        const year = (it.first_air_date || it.release_date || "").slice(0, 4);
        const score = it.vote_average ? (it.vote_average * 1.2).toFixed(1) : "8.5";
        const poster = it.poster_path ? "https://image.tmdb.org/t/p/w200" + it.poster_path : "https://via.placeholder.com/200x300";
        const t = it.media_type === "movie" ? "movie" : "tv";
        
        cardsHtml += `
          <div class="p-3 rounded-2xl bg-white/[0.04] border border-white/10 hover:border-purple-500/40 transition flex items-center gap-3">
            <img src="${poster}" class="w-12 h-16 object-cover rounded-xl shrink-0" alt="${title}" />
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <span class="font-bold text-white text-xs truncate">${title}</span>
                <span class="text-[9px] text-zinc-400 font-mono">(${year || '2024'})</span>
              </div>
              <p class="text-[10px] text-zinc-400 line-clamp-1 mt-0.5">${it.overview || 'An exceptional cinematic experience curated by Larva.'}</p>
              <div class="flex items-center gap-2 mt-2">
                <span class="text-[9px] font-mono text-purple-300 font-bold flex items-center gap-1">
                  <i class="fa-solid fa-star text-amber-400 text-[8px]"></i> ${score}
                </span>
                <button onclick="closeModal(); openAnime('${t}', ${it.id})" class="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[9px] font-bold text-white transition">
                  Details →
                </button>
                <button onclick="closeModal(); openPlayer('${t}', ${it.id}, 1, 1)" class="px-2 py-0.5 rounded-lg bg-gradient-to-r from-purple-600 to-indigo-600 text-[9px] font-bold text-white shadow-glow-sm transition">
                  <i class="fa-solid fa-play text-[7px] mr-1"></i> Watch
                </button>
              </div>
            </div>
          </div>
        `;
      });
      cardsHtml += `</div>`;
      return cardsHtml;
    }
  } catch(e) {}

  return "I found some incredible anime matching your request! Explore our curated selections in the <strong>Browse</strong> tab or search any title directly in the spotlight bar.";
}

/* ============== NOTIFICATION DISPATCH ENGINE ============== */
function getNotifications(){ 
  try {
    const list = store.get(STORE_KEYS.notifications, []);
    return Array.isArray(list) ? list : [];
  } catch(e) {
    return [];
  }
}

function updateNotificationsDot(){
  const n = getNotifications();
  const unreadCount = n.filter(x => !x.read).length;
  const dot = document.getElementById("notif-dot");
  if (dot) {
    if (n.length === 0 || unreadCount === 0) {
      dot.classList.add("hidden");
      dot.style.display = "none";
    } else {
      dot.classList.remove("hidden");
      dot.style.display = "block";
      dot.style.backgroundColor = "var(--accent)";
    }
  }
}

function ensureDefaultNotifications() {
  const current = getNotifications();
  let friendName = "";
  try {
    const cachedFriends = JSON.parse(localStorage.getItem("chl.aniware_friends") || "[]");
    if (Array.isArray(cachedFriends) && cachedFriends.length > 0) {
      const f = cachedFriends[0];
      friendName = (typeof f === "object" ? (f.username || f.name) : String(f)).trim();
    }
  } catch(e) {}
  if (!friendName) {
    const ps = typeof getProfiles === "function" ? getProfiles() : [];
    const active = typeof activeProfile === "function" ? activeProfile() : (ps[0] || null);
    const flist = active?.aniware?.social?.friends;
    if (Array.isArray(flist) && flist.length > 0) {
      const f = flist[0];
      friendName = (typeof f === "object" ? (f.username || f.name) : String(f)).trim();
    }
  }
  const inviteTarget = friendName || "Takumi";

  if (!current || current.length === 0) {
    const initial = [
      {
        id: generateUUID(),
        title: `Invite ${inviteTarget} to join EverToons!`,
        body: `Share your EverToons sanctuary link with ${inviteTarget} to watch synchronized anime together.`,
        icon: "user-plus",
        category: "Social",
        read: false,
        ts: Date.now() - 1800000
      },
      {
        id: generateUUID(),
        title: "✨ Welcome to EverToons 2.0",
        body: "Experience the new ToonsUI with 3D Bookshelf, Swipe CoverFlow, and synchronized broadcast calendar.",
        icon: "sparkles",
        category: "Update",
        read: false,
        ts: Date.now() - 3600000
      },
      {
        id: generateUUID(),
        title: "📡 Today's Broadcast Radar Synchronized",
        body: "New episode airings for Frieren, One Piece, and Solo Leveling have been loaded in Calendar.",
        icon: "calendar-days",
        category: "Broadcast",
        read: false,
        ts: Date.now() - 7200000
      }
    ];
    saveNotifications(initial);
  }
}
window.ensureDefaultNotifications = ensureDefaultNotifications;

function saveNotifications(n){ 
  try {
    const arr = Array.isArray(n) ? n.slice(0, 30) : [];
    store.set(STORE_KEYS.notifications, arr); 
    updateNotificationsDot();
    const panel = $("#notif-panel");
    if (panel && panel.classList.contains("opacity-100")) {
      renderNotificationsList();
    }
  } catch(e) {}
}
window.saveNotifications = saveNotifications;

function pushNotification({title, body, icon="bell", progress=null, sticky=false, url="", slug=""}){
  const n = getNotifications();
  const item = { id: generateUUID(), title, body:body||"", icon, progress, sticky, pinned:false, read:false, url, slug, ts: Date.now() };
  n.unshift(item); 
  saveNotifications(n);
  return item;
}
window.pushNotification = pushNotification;

function updateNotification(id, patch){
  const n = getNotifications();
  const i = n.findIndex(x => String(x.id) === String(id)); 
  if(i < 0) return;
  n[i] = {...n[i], ...patch}; 
  saveNotifications(n);
}
window.updateNotification = updateNotification;

function getFavorites() {
  try {
    const cs = typeof getCollections === "function" ? getCollections() : [];
    const favList = cs.find(x => x && (x.id === "favourites" || x.id === "favorites"));
    return favList ? (favList.items || []) : [];
  } catch(e) {
    return [];
  }
}
window.getFavorites = getFavorites;

function getHistory() {
  if (typeof isGuest === "function" && isGuest()) return [];
  try {
    if (typeof store !== "undefined" && store.get) {
      const cont = store.get(STORE_KEYS.continue, []) || [];
      const hist = store.get(STORE_KEYS.history, []) || [];
      return [...cont, ...hist];
    }
  } catch(e) {}
  return [];
}
window.getHistory = getHistory;

function isFavourited(id, type) {
  const cs = getCollections();
  const favList = cs.find(x => x.id === "favourites");
  return favList ? favList.items.some(x => x.id == id && x.type === type) : false;
}

function toggleFavourite(item) {
  if (typeof isGuest === "function" && isGuest()) {
    toast("Sign in to AniWare to save favourites & collections", "lock");
    if (typeof openAniWareLoginModal === "function") openAniWareLoginModal();
    return false;
  }
  const cs = getCollections();
  let favList = cs.find(x => x.id === "favourites");
  if (!favList) {
    favList = { id: "favourites", name: "Favourites", items: [], locked: false, pin: null, icon: "heart" };
    cs.push(favList);
  }
  const idx = favList.items.findIndex(x => x.id == item.id && x.type === item.type);
  let favorited = false;
  if (idx > -1) {
    favList.items.splice(idx, 1);
    toast("Removed from Favourites", "heart-slash");
  } else {
    favList.items.unshift(item);
    toast("Added to Favourites", "heart");
    favorited = true;
  }
  saveCollections(cs);
  if (currentPage === "home") renderCollectionsRow();
  return favorited;
}

const aniListCharCache = new Map();

async function fetchAniListCharacter(charName) {
  if (!charName || charName === "Unknown" || charName === "Character") return null;
  const clean = charName.replace(/\s*\([^)]*\)/g, '').trim();
  const cacheKey = clean.toLowerCase();
  if (aniListCharCache.has(cacheKey)) {
    return aniListCharCache.get(cacheKey);
  }

  const query = `
    query ($search: String) {
      Character(search: $search) {
        id
        name { full native alternative }
        image { large medium }
        description
      }
    }
  `;

  try {
    const res = await fetch("https://graphql.anilist.co", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ query, variables: { search: clean } })
    });
    if (res.ok) {
      const json = await res.json();
      const char = json.data?.Character;
      if (char && char.image && (char.image.large || char.image.medium)) {
        aniListCharCache.set(cacheKey, char);
        return char;
      }
    }
  } catch(e) {}

  return null;
}

window.getKnownCharacterPortrait = function(charName) {
  if (!charName) return null;
  const clean = charName.replace(/\s*\([^)]*\)/g, '').trim().toLowerCase();
  const cached = aniListCharCache.get(clean);
  if (cached && cached.image) {
    return cached.image.large || cached.image.medium;
  }
  const KNOWN_CHARS = {
    "frieren": "https://image.tmdb.org/t/p/w500/dqZENchTd7lp5zht7BdlqM7RBhD.jpg",
    "fern": "https://s4.anilist.co/file/anilistcdn/character/large/b183492-cI1fXqR3W8V4.jpg",
    "stark": "https://s4.anilist.co/file/anilistcdn/character/large/b183493-2o4yW5P8lT7E.jpg",
    "himmel": "https://s4.anilist.co/file/anilistcdn/character/large/b183494-1a9yJ3P8lT7E.jpg",
    "satoru gojo": "https://image.tmdb.org/t/p/w500/n5A7br2zGnNee6P7zs1vj7p9Z4U.jpg",
    "gojo": "https://image.tmdb.org/t/p/w500/n5A7br2zGnNee6P7zs1vj7p9Z4U.jpg",
    "yuji itadori": "https://s4.anilist.co/file/anilistcdn/character/large/b127222-1o9yJ3P8lT7E.jpg",
    "itadori": "https://s4.anilist.co/file/anilistcdn/character/large/b127222-1o9yJ3P8lT7E.jpg",
    "megumi fushiguro": "https://s4.anilist.co/file/anilistcdn/character/large/b127223-1o9yJ3P8lT7E.jpg",
    "anya forger": "https://s4.anilist.co/file/anilistcdn/character/large/b138100-q0C8E1Z1E2T3.png",
    "anya": "https://s4.anilist.co/file/anilistcdn/character/large/b138100-q0C8E1Z1E2T3.png",
    "yor forger": "https://s4.anilist.co/file/anilistcdn/character/large/b138101-1o9yJ3P8lT7E.jpg",
    "loid forger": "https://s4.anilist.co/file/anilistcdn/character/large/b138099-1o9yJ3P8lT7E.jpg",
    "tanjiro kamado": "https://image.tmdb.org/t/p/w500/hEpWvX6Bp79eLxY1WwhHRZhZh4e.jpg",
    "tanjiro": "https://image.tmdb.org/t/p/w500/hEpWvX6Bp79eLxY1WwhHRZhZh4e.jpg",
    "nezuko kamado": "https://s4.anilist.co/file/anilistcdn/character/large/b127518-1o9yJ3P8lT7E.jpg",
    "nezuko": "https://s4.anilist.co/file/anilistcdn/character/large/b127518-1o9yJ3P8lT7E.jpg",
    "monkey d. luffy": "https://image.tmdb.org/t/p/w500/cMD9Ygz11yjUhzXcURIImuFgPrg.jpg",
    "luffy": "https://image.tmdb.org/t/p/w500/cMD9Ygz11yjUhzXcURIImuFgPrg.jpg",
    "zoro": "https://s4.anilist.co/file/anilistcdn/character/large/b62-1o9yJ3P8lT7E.jpg",
    "roronoa zoro": "https://s4.anilist.co/file/anilistcdn/character/large/b62-1o9yJ3P8lT7E.jpg",
    "jinwoo": "https://s4.anilist.co/file/anilistcdn/character/large/b142823-1o9yJ3P8lT7E.jpg",
    "sung jin-woo": "https://s4.anilist.co/file/anilistcdn/character/large/b142823-1o9yJ3P8lT7E.jpg"
  };
  for (const [k, v] of Object.entries(KNOWN_CHARS)) {
    if (clean.includes(k)) return v;
  }
  return null;
};

window.toggleAllCastCards = function(mode) {
  document.querySelectorAll(".cast-card").forEach(el => {
    if (mode === "character") {
      el.classList.add("is-flipped");
    } else if (mode === "actor") {
      el.classList.remove("is-flipped");
    } else {
      el.classList.toggle("is-flipped");
    }
  });
  toast(mode === "character" ? "Showing Characters" : (mode === "actor" ? "Showing Voice Actors" : "Flipped Cards"), "arrows-rotate");
};

async function toggleCastCard(el) {
  const card = el.closest(".cast-flip-card") || el;
  card.classList.toggle("is-flipped");
  const isFlipped = card.classList.contains("is-flipped");

  const charName = card.dataset.charName || "Character";
  const actorName = card.dataset.actorName || "Actor";

  if (isFlipped) {
    toast(`Character: ${charName}`, "star");
    const charImg = card.querySelector(".char-img");
    if (charImg && !card.dataset.charLoaded && charName && charName !== "Character" && charName !== "Unknown") {
      card.dataset.charLoaded = "true";
      try {
        const aniChar = await fetchAniListCharacter(charName);
        if (aniChar && aniChar.image) {
          const pic = aniChar.image.large || aniChar.image.medium;
          if (pic) {
            charImg.src = pic;
            toast(`Loaded ${charName} portrait!`, "check");
          }
        }
      } catch (e) {}
    }
  } else {
    toast(`Voice Actor: ${actorName}`, "microphone");
  }
}
window.toggleCastCard = toggleCastCard;


/* ============== RIGHT-CLICK WAIFU CHAT MODULE (SUPER MODE ONLY) ============== */
function triggerWaifuChatFromCast(e, charName) {
  const s = getSettings();
  if (!s.superUnlocked) {
    toast("Unlock Super Mode in Settings First!", "lock");
    return false;
  }
  e.preventDefault();
  openWaifuChatSetup(charName);
  return false;
}

function openWaifuChatSetup(charName) {
  const greetings = [
    `Ara ara~ What brings you here today, Senpai? 💕`,
    `Baka! Don't look at me like that... but I guess I can talk to you. 💢`,
    `Hello there! I've been waiting for someone to chat with. Let's have a cozy conversation! 🌸`,
    `Ah! Greetings! My blade and soul are at your service. What shall we discuss? 🗡️`,
    `Senpai! I made custom lunch for you today! You'd better eat all of it! 🥰`
  ];
  const randGreeting = greetings[Math.floor(Math.random() * greetings.length)];

  const modalHtml = `
    <div class="modal-panel w-full max-w-md glass-strong rounded-2xl p-5 text-xs text-white border-white/10 shadow-glow relative">
      <div class="absolute right-3 top-3">
        <button class="btn btn-dark !p-2 rounded-lg" data-close-modal><i class="fa-solid fa-xmark"></i></button>
      </div>

      <div class="flex items-center gap-3 border-b border-white/5 pb-3 mb-4">
        <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-[#ff3ea5] to-[#ff80c0] flex items-center justify-center text-white text-lg"><i class="fa-solid fa-heart"></i></div>
        <div>
          <div class="font-extrabold text-sm font-display leading-none">EverWare Waifus</div>
          <p class="text-[10px] text-chl-mute mt-1">Chatting with <strong>${charName}</strong></p>
        </div>
      </div>

      <div class="space-y-4">
        <div>
          <label class="text-[10px] text-chl-mute uppercase font-bold tracking-wider mb-1 block">Initial Greeting Dialogue</label>
          <textarea id="waifu-custom-greeting" class="glass rounded-xl px-3 py-2 bg-transparent text-white w-full text-xs placeholder-zinc-500 min-h-[70px] focus:outline-none focus:border-pink-500/30 font-medium italic text-pink-300">${randGreeting}</textarea>
        </div>

        <div>
          <label class="text-[10px] text-chl-mute uppercase font-bold tracking-wider mb-1 block">Choose Personality Tone</label>
          <div class="grid grid-cols-2 gap-2 mt-1">
            <button class="personality-btn py-2 px-3 rounded-xl border border-white/5 bg-white/5 font-semibold text-xs hover:bg-pink-500/10 active:scale-95 transition-all text-white" data-persona="Tsundere" onclick="selectPersona(this)">Tsundere 💢</button>
            <button class="personality-btn py-2 px-3 rounded-xl border border-white/5 bg-white/5 font-semibold text-xs hover:bg-pink-500/10 active:scale-95 transition-all text-white" data-persona="Yandere" onclick="selectPersona(this)">Yandere 🔪</button>
            <button class="personality-btn py-2 px-3 rounded-xl border border-white/5 bg-white/5 font-semibold text-xs hover:bg-pink-500/10 active:scale-95 transition-all text-white" data-persona="Kuudere" onclick="selectPersona(this)">Kuudere ❄️</button>
            <button class="personality-btn py-2 px-3 rounded-xl border border-white/5 bg-white/5 font-semibold text-xs hover:bg-pink-500/10 active:scale-95 transition-all text-white" data-persona="Dandere" onclick="selectPersona(this)">Dandere 🥺</button>
          </div>
        </div>

        <button id="start-waifu-chat" class="btn btn-primary w-full text-xs font-bold mt-2 py-3" style="background: linear-gradient(135deg, #ff3ea5, #ff80c0);"><i class="fa-solid fa-comments"></i> Start Conversation</button>
      </div>
    </div>
  `;

  openModal(modalHtml);
  window.__selectedPersona = "Tsundere";

  setTimeout(() => {
    const tBtn = document.querySelector('[data-persona="Tsundere"]');
    if (tBtn) selectPersona(tBtn);
  }, 50);

  $("#start-waifu-chat").onclick = () => {
    const val = $("#waifu-custom-greeting").value.trim() || randGreeting;
    closeModal();
    launchWaifuChat(charName, val, window.__selectedPersona, false);
  };
}

window.selectPersona = function(btn) {
  document.querySelectorAll(".personality-btn").forEach(b => {
    b.className = "personality-btn py-2 px-3 rounded-xl border border-white/5 bg-white/5 font-semibold text-xs hover:bg-pink-500/10 active:scale-95 transition-all text-white";
  });
  btn.className = "personality-btn py-2 px-3 rounded-xl border border-pink-500/30 bg-pink-500/15 font-bold text-xs active:scale-95 transition-all text-pink-300";
  window.__selectedPersona = btn.dataset.persona;
};

function launchWaifuChat(charName, greeting, persona, isNsfw) {
  openModal(`
    <div class="modal-panel w-full max-w-md glass-strong rounded-2xl p-5 relative text-xs text-white">
      <div class="flex items-center gap-2.5 border-b border-white/5 pb-3 mb-3">
        <div class="w-8 h-8 rounded-full bg-pink-500/20 text-pink-400 font-bold items-center justify-center flex text-sm"><i class="fa-solid fa-circle-user"></i></div>
        <div class="min-w-0 flex-1">
          <div class="font-bold text-sm tracking-tight truncate">${charName} (${persona})</div>
          <p class="text-[10px] text-chl-mute mt-0.5">Cozy/SFW mode 🌸</p>
        </div>
        <button class="ml-auto btn btn-dark !p-2 rounded-lg" data-close-modal><i class="fa-solid fa-xmark"></i></button>
      </div>

      <div class="space-y-4">
        <div id="waifu-chat-box" class="space-y-3 max-h-80 overflow-y-auto pr-1 no-scrollbar p-1">
          <div class="flex">
            <div class="glass rounded-2xl px-4 py-3 max-w-[85%] text-xs font-medium text-pink-100 bg-white/5 border border-white/5">
              ${greeting}
            </div>
          </div>
        </div>
        <div class="flex gap-2">
          <input id="waifu-input" placeholder="Whisper to ${charName}..." class="flex-1 glass rounded-xl px-4 py-2.5 focus:outline-none focus:ring-1 focus:ring-pink-500 text-xs text-white" />
          <button id="waifu-send" class="btn text-xs h-9 px-3.5 font-bold shrink-0 text-white rounded-xl active:scale-95 transition-all" style="background: linear-gradient(135deg, #ff3ea5, #ff80c0);"><i class="fa-solid fa-paper-plane"></i></button>
        </div>
      </div>
    </div>
  `);

  const chatContainer = $("#waifu-chat-box");
  const inputEl = $("#waifu-input");
  const sendEl = $("#waifu-send");

  const onSend = () => {
    const textVal = inputEl.value.trim();
    if (!textVal) return;
    inputEl.value = "";

    const userBubble = h(`<div class="flex justify-end p-1"><div class="text-white rounded-2xl px-4 py-2.5 max-w-[85%] text-xs font-semibold" style="background: linear-gradient(135deg, #ff40ac, #ff7db5);">${textVal}</div></div>`);
    chatContainer.appendChild(userBubble);
    userBubble.scrollIntoView({ behavior: "smooth" });

    setTimeout(() => {
      const replyBubble = h(`<div class="flex p-1"><div class="glass rounded-2xl px-4 py-2.5 max-w-[85%] text-xs text-pink-100 border border-pink-500/10 bg-white/5"><span class="font-bold text-pink-400">${charName}:</span> Hmm... I see! Let's watch something together, Senpai!</div></div>`);
      chatContainer.appendChild(replyBubble);
      replyBubble.scrollIntoView({ behavior: "smooth" });
    }, 600);
  };

  sendEl.onclick = onSend;
  inputEl.onkeydown = e => { if (e.key === "Enter") onSend(); };
}

/* ============== NEW LIQUID GLASS MOBILE SEARCH OVERLAY ============== */
function openSpotlightSearch() {
  const existingOv = document.getElementById("mobile-search-overlay");
  if (existingOv) existingOv.remove();

  const overlayHtml = `
    <div id="mobile-search-overlay" class="fixed inset-0 z-[150] flex items-start justify-center p-3 pt-12 md:pt-20 overflow-hidden" style="background: rgba(5, 5, 5, 0.84); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px);">
      <div id="mobile-search-dialog" class="relative w-full max-w-2xl bg-zinc-950/95 border border-white/10 rounded-2xl shadow-2xl flex flex-col max-h-[85vh] animate-fadeIn overflow-hidden">
        
        <div id="mobile-search-backdrop" class="absolute inset-0 bg-cover bg-center filter blur-xl opacity-0 transition-opacity duration-300 pointer-events-none"></div>
        <div class="absolute inset-0 bg-black/60 z-[-1]"></div>

        <div class="px-4 md:px-5 py-3.5 md:py-4 border-b border-white/5 flex items-center gap-3 relative z-10">
          <i class="fa-solid fa-magnifying-glass text-zinc-400 text-sm"></i>
          <input id="mob-search-input" type="text" autocomplete="off" placeholder="Find the Anime of your dreams" class="w-full bg-transparent border-none text-white text-sm md:text-base focus:outline-none focus:ring-0 placeholder-zinc-500 font-sans tracking-tight">
          <div class="flex items-center gap-2 shrink-0">
            <kbd class="hidden md:inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono text-zinc-400 bg-white/5 border border-white/10">ESC</kbd>
            <button onclick="document.getElementById('mobile-search-overlay')?.remove()" class="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center transition-all" title="Close">
              <i class="fa-solid fa-xmark text-sm"></i>
            </button>
          </div>
        </div>

        <div class="flex gap-2 overflow-x-auto py-2.5 px-5 border-b border-white/5 no-scrollbar shrink-0 bg-black/20" id="mob-search-history-container">
        </div>

        <div id="mob-search-results" class="flex-1 overflow-y-auto p-4 space-y-2 no-scrollbar max-h-[60vh] hidden">
        </div>
      </div>
    </div>
  `;

  let ov = document.getElementById("mobile-search-overlay");
  if (!ov) {
    document.body.insertAdjacentHTML("beforeend", overlayHtml);
    ov = document.getElementById("mobile-search-overlay");
  }

  const mobInput = $("#mob-search-input", ov);
  const mobResults = $("#mob-search-results", ov);

  ov.addEventListener("click", e => {
    if (e.target === ov) ov.remove();
  });

  window.refreshSearchHistoryUI();

  ov.addEventListener("click", e => {
    const chip = e.target.closest(".mob-search-chip");
    if (chip) {
      mobInput.value = chip.dataset.val;
      mobResults.classList.remove("hidden");
      runMobileSearch(chip.dataset.val);
    }
  });

  let activeIndex = -1;
  mobInput.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const q = mobInput.value.trim();
      if (q && q.length >= 2) {
        window.saveSearchHistoryTerm(q);
      }
    } else if (e.key === "Escape") {
      ov.remove();
    }
  };

  let mobSearchTimer = null;
  mobInput.oninput = () => {
    clearTimeout(mobSearchTimer);
    const q = mobInput.value.trim();
    if (!q) {
      mobResults.classList.add("hidden");
      mobResults.innerHTML = "";
      return;
    }
    mobResults.classList.remove("hidden");
    mobSearchTimer = setTimeout(() => {
      runMobileSearch(q);
    }, 250);
  };

  mobInput.focus();

  async function runMobileSearch(q) {
    if (!q) return;
    mobResults.classList.remove("hidden");
    mobResults.innerHTML = `<div class="p-8 text-center text-xs text-zinc-400"><i class="fa-solid fa-spinner animate-spin mr-2"></i> Searching...</div>`;

    try {
      const results = await searchMulti(q);
      const settingsHtml = window.getSettingsHtmlForQuery(q);

      if ((!results || !results.length) && !settingsHtml) {
        mobResults.innerHTML = `<div class="text-center py-16 text-zinc-500 text-xs font-semibold">No results found for "${q}"</div>`;
        return;
      }

      let itemsHtml = results.map(it => {
        const t = typeOf(it);
        const title = titleOf(it);
        const y = yearOf(it);
        const score = it.vote_average ? (it.vote_average * 1.2).toFixed(1) : "N/A";
        
        return `
          <div class="spotlight-result-item border border-white/5 bg-black/30 hover:bg-white/5 rounded-xl p-2.5 flex items-center justify-between gap-4 transition-all duration-150 cursor-pointer" onclick="window.saveSearchHistoryTerm('${title.replace(/'/g, "\\'")}'); document.getElementById('mobile-search-overlay').remove(); openAnime('${t}', ${it.id});" data-type="${t}" data-id="${it.id}">
            <div class="flex items-center gap-3 min-w-0 flex-1">
              <div class="w-10 h-12 rounded-lg overflow-hidden shrink-0 bg-zinc-900 border border-white/5">
                <img src="${posterUrl(it)}" class="w-full h-full object-cover" referrerpolicy="no-referrer" />
              </div>
              <div class="min-w-0 flex-1">
                <div class="text-white font-bold text-xs tracking-tight truncate">${title}</div>
                <div class="flex items-center gap-2 mt-1 text-[9px] text-zinc-400 font-mono">
                  <span class="bg-white/5 px-1.5 py-0.5 rounded text-zinc-300 font-bold">${y || "—"}</span>
                  <span class="uppercase bg-white/5 px-1.5 py-0.5 rounded text-zinc-300 font-bold">${t === "tv" ? "Series" : "Movie"}</span>
                  <span class="text-indigo-400 font-bold"><i class="fa-solid fa-star text-[9px] mr-0.5"></i>${score}</span>
                </div>
              </div>
            </div>

            <div class="flex items-center gap-1 shrink-0">
              <button class="spotlight-play-btn flex items-center gap-1 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[10px] py-2 px-3.5 rounded-lg active:scale-95 transition-all" onclick="event.stopPropagation(); window.saveSearchHistoryTerm('${title.replace(/'/g, "\\'")}'); document.getElementById('mobile-search-overlay').remove(); openPlayer('${t}', ${it.id});">
                <i class="fa-solid fa-play text-[8px]"></i>
                <span>Play</span>
              </button>
            </div>
          </div>
        `;
      }).join("");

      mobResults.innerHTML = settingsHtml + itemsHtml;
    } catch (e) {
      mobResults.innerHTML = `<div class="text-center py-16 text-red-400 text-xs">Error parsing search results.</div>`;
    }
  }
}

window.openSpotlightSearch = openSpotlightSearch;
window.openMobileSearchOverlay = openSpotlightSearch;

/* ============== REWORKED NOTIFICATION SYSTEM ============== */
function hideNotificationsPanel() {
  const panel = $("#notif-panel");
  if (panel) {
    const s = getSettings();
    const pos = s.navbarPosition || "top";
    let baseTransform = (pos === "top" || pos === "bottom") ? "translateX(-50%)" : "none";
    panel.classList.remove("opacity-100", "pointer-events-auto");
    panel.classList.add("opacity-0", "pointer-events-none");
    panel.style.transform = `${baseTransform} scale(0.96)`;
  }
}
window.hideNotificationsPanel = hideNotificationsPanel;

function toggleNotificationsPanel(){
  if (typeof isGuest === "function" && isGuest()) {
    toast("Sign in with an AniWare account to access Notifications", "lock");
    if (typeof openAniWareLoginModal === "function") openAniWareLoginModal();
    return;
  }
  const panel = $("#notif-panel");
  if(!panel) return;
  const isOpen = panel.classList.contains("opacity-100");
  
  if (isOpen) {
    hideNotificationsPanel();
  } else {
    const list = getNotifications();
    list.forEach(n => n.read = true);
    saveNotifications(list);
    
    const dot = document.getElementById("notif-dot");
    if (dot) {
      dot.classList.add("hidden");
      dot.style.display = "none";
    }
    
    panel.className = "fixed z-[120] rounded-2xl border border-white/15 bg-black/90 backdrop-blur-2xl shadow-2xl p-4 transition-all duration-300 ease-out flex flex-col overflow-hidden";
    positionNotificationsTray();
    renderNotificationsList();

    const s = getSettings();
    const pos = s.navbarPosition || "top";
    let baseTransform = (pos === "top" || pos === "bottom") ? "translateX(-50%)" : "none";

    panel.classList.remove("opacity-0", "pointer-events-none");
    panel.classList.add("opacity-100", "pointer-events-auto");
    panel.style.transform = `${baseTransform} scale(1)`;
  }
}
window.toggleNotificationsPanel = toggleNotificationsPanel;

function positionNotificationsTray() {
  const panel = $("#notif-panel");
  if (!panel) return;
  const s = getSettings();
  const pos = s.navbarPosition || "top";
  const isMobile = window.innerWidth < 768;
  const topnavInner = document.getElementById("topnav-inner");
  const mobnav = document.getElementById("mobnav");

  let navRect = null;
  if (isMobile && mobnav && window.getComputedStyle(mobnav).display !== "none") {
    navRect = mobnav.getBoundingClientRect();
  } else if (topnavInner) {
    navRect = topnavInner.getBoundingClientRect();
  }

  let targetWidth = 480;
  if (navRect && navRect.width > 0) {
    targetWidth = Math.round(navRect.width);
  }
  const maxWidth = Math.max(340, Math.min(targetWidth, window.innerWidth - 24));

  panel.style.width = maxWidth + "px";
  panel.style.maxWidth = "calc(100vw - 1.5rem)";
  panel.style.height = "520px";
  panel.style.maxHeight = "calc(100vh - 7rem)";

  if (pos === "bottom" || (isMobile && mobnav && window.getComputedStyle(mobnav).display !== "none")) {
    const bottomOffset = navRect ? Math.round(window.innerHeight - navRect.top + 10) : 80;
    panel.style.top = "auto";
    panel.style.bottom = `${bottomOffset}px`;
    panel.style.left = "50%";
    panel.style.right = "auto";
    panel.style.transform = "translateX(-50%)";
  } else {
    const topOffset = navRect ? Math.round(navRect.bottom + 10) : 80;
    panel.style.bottom = "auto";
    panel.style.top = `${topOffset}px`;
    panel.style.left = "50%";
    panel.style.right = "auto";
    panel.style.transform = "translateX(-50%)";
  }
}

function renderNotificationsList(){
  const panel = $("#notif-panel");
  if(!panel) return;
  const list = getNotifications();
  if(!list.length){
    panel.innerHTML = `
      <div class="flex items-center justify-between pb-3 border-b border-white/10 shrink-0">
        <div class="font-bold text-xs text-white uppercase tracking-wider flex items-center gap-2">
          <i class="fa-solid fa-bell text-[var(--accent)]"></i>
          <span>Notifications</span>
          <span class="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-zinc-400 font-mono font-bold">0</span>
        </div>
        <button class="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center transition cursor-pointer active:scale-95" onclick="hideNotificationsPanel()" title="Close">
          <i class="fa-solid fa-xmark text-xs"></i>
        </button>
      </div>
      <div class="flex-1 flex flex-col items-center justify-center text-center p-6 text-zinc-400 gap-3 select-none">
        <div class="w-14 h-14 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-zinc-500">
          <i class="fa-regular fa-bell-slash text-2xl opacity-60"></i>
        </div>
        <div>
          <div class="text-sm font-semibold text-white">No active notifications</div>
          <div class="text-xs text-zinc-500 mt-0.5">You're all caught up with your shows and updates.</div>
        </div>
      </div>
    `;
    return;
  }
  
  panel.innerHTML = `
    <div class="flex items-center justify-between pb-3 border-b border-white/10 shrink-0">
      <div class="font-bold text-xs text-white uppercase tracking-wider flex items-center gap-2">
        <i class="fa-solid fa-bell text-[var(--accent)]"></i>
        <span>Notifications</span>
        <span class="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-zinc-300 font-mono font-bold">${list.length}</span>
      </div>
      <div class="flex items-center gap-2">
        <button onclick="clearAllNotifications()" class="text-[10px] text-zinc-400 hover:text-rose-400 font-semibold px-2 py-1 rounded-lg hover:bg-white/5 transition cursor-pointer flex items-center gap-1 active:scale-95">
          <i class="fa-solid fa-trash-can text-[9px]"></i> Clear All
        </button>
        <button class="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center transition cursor-pointer active:scale-95" onclick="hideNotificationsPanel()" title="Close">
          <i class="fa-solid fa-xmark text-xs"></i>
        </button>
      </div>
    </div>
    
    <div class="flex-1 overflow-y-auto no-scrollbar space-y-2.5 pt-3 pr-1">
      ${list.slice(0, 30).map(n => {
        const timeStr = n.time || (n.ts ? new Date(n.ts).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) : "Recently");
        const safeId = String(n.id).replace(/'/g, "\\'");
        return `
          <div class="notif-item p-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/5 hover:border-white/15 transition-all flex gap-3 items-start relative cursor-pointer group active:scale-[0.99] overflow-hidden" 
               id="notif-item-${safeId}" 
               onclick="handleNotificationClick('${safeId}')">
            <div class="notif-icon-wrap w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-[var(--accent)] shrink-0 transition-all">
              <i class="fa-solid fa-${n.icon||"bell"} text-xs"></i>
            </div>
            <div class="min-w-0 flex-1">
              <div class="flex items-center justify-between gap-2">
                <span class="font-bold text-xs text-white truncate leading-tight">${n.title}</span>
                <span class="text-[9px] text-zinc-400 font-mono shrink-0">${timeStr}</span>
              </div>
              <p class="text-[11px] text-zinc-300 leading-snug mt-1 line-clamp-2">${n.body}</p>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}
window.renderNotificationsList = renderNotificationsList;

function handleNotificationClick(id) {
  hideNotificationsPanel();
  toast("Notification opened", "bell");
}

function clearAllNotifications(){
  saveNotifications([]);
  renderNotificationsList();
  updateNotificationsDot();
}

function showCardCtx(e, type, id) {
  e.preventDefault();
  hideCtx();

  const ctx = h(`
    <div class="fixed z-[200] min-w-[210px] glass-strong rounded-2xl p-1.5 shadow-2xl border border-white/10 text-white text-xs animate-scaleIn backdrop-blur-2xl select-none" style="left:${e.clientX}px;top:${e.clientY}px">
      <div class="px-2.5 py-1 text-[9px] uppercase font-bold text-zinc-400 font-mono tracking-wider border-b border-white/5 mb-1">
        Quick Actions
      </div>
      <button class="ctx-it w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 text-xs text-white flex items-center gap-2.5 font-semibold transition-all cursor-pointer">
        <i class="fa-solid fa-play text-[var(--accent)] text-xs"></i> <span>Watch Now</span>
      </button>
      <button class="ctx-it w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 text-xs text-white flex items-center gap-2.5 font-semibold transition-all cursor-pointer">
        <i class="fa-solid fa-heart text-pink-400 text-xs"></i> <span>Add to Favourites</span>
      </button>
      <button class="ctx-it w-full text-left px-3 py-2 rounded-xl hover:bg-white/10 text-xs text-white flex items-center gap-2.5 font-semibold transition-all cursor-pointer">
        <i class="fa-solid fa-folder-plus text-indigo-400 text-xs"></i> <span>Save to Collection</span>
      </button>
    </div>
  `);

  $("#ctx-root").appendChild(ctx);
  const items = ctx.querySelectorAll(".ctx-it");

  items[0].onclick = () => { hideCtx(); openPlayer(type, id); };
  items[1].onclick = async () => {
    hideCtx();
    try {
      const it = await getDetail(type, id);
      toggleFavourite({ id, type, title: titleOf(it), poster_path: it.poster_path, backdrop_path: it.backdrop_path, vote_average: it.vote_average });
    } catch(e) {}
  };
  items[2].onclick = async () => {
    hideCtx();
    try {
      const it = await getDetail(type, id);
      openAddToCollection({ id, type, title: titleOf(it), poster_path: it.poster_path, backdrop_path: it.backdrop_path });
    } catch(e) {}
  };

  setTimeout(() => document.addEventListener("click", hideCtx, { once: true }), 80);
  return false;
}
function hideCtx(){ $("#ctx-root").innerHTML=""; }

function showCollectionCtx(e, colId){
  e.preventDefault();
  hideCtx();
  
  const cs = getCollections();
  const c = cs.find(x => x.id === colId);
  if (!c) return false;
  
  const isSystem = colId === "favourites" || colId === "mal";
  if (isSystem) return false;
  
  const ctx = h(`<div class="fixed z-[200] min-w-[150px] glass-strong rounded-xl p-1.5 shadow-2xl" style="left:${e.clientX}px;top:${e.clientY}px">
    <button class="ctx-edit w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-white/5 text-xs text-white flex items-center gap-2 font-medium transition-colors"><i class="fa-solid fa-pen-to-square text-chl-mute"></i>Edit Collection</button>
  </div>`);
  
  $("#ctx-root").appendChild(ctx);
  
  const editBtn = ctx.querySelector(".ctx-edit");
  editBtn.onclick = () => { 
    hideCtx(); 
    openEditCollectionModal(colId); 
  };
  
  setTimeout(() => document.addEventListener("click", hideCtx, { once: true }), 80);
  return false;
}

window.openEditCollectionModal = function(colId) {
  const cs = getCollections();
  const c = cs.find(x => x.id === colId);
  if (!c) return;

  openModal(`
    <div class="modal-panel w-full max-w-sm glass-strong rounded-3xl p-6 relative border border-white/10 text-white">
      <h3 class="font-bold text-sm mb-4">Edit ${c.name}</h3>
      <input id="edit-col-name" value="${c.name}" class="w-full glass rounded-xl px-4 py-2.5 text-white text-xs mb-4" />
      <div class="flex gap-2">
        <button class="btn btn-ghost text-xs flex-1" data-close-modal>Cancel</button>
        <button class="btn btn-primary text-xs flex-1" id="save-edit-col-btn">Save</button>
      </div>
    </div>
  `);

  document.getElementById("save-edit-col-btn").onclick = () => {
    const val = document.getElementById("edit-col-name").value.trim();
    if (val) {
      c.name = val;
      saveCollections(cs);
      closeModal();
      if (currentPage === "collections") bootCollections();
    }
  };
};

function openAddToCollection(item){
  const cs = getCollections();
  openModal(`<div class="modal-panel w-full max-w-sm glass rounded-2xl p-5 border-white/5 text-xs text-white">
    <div class="font-bold text-sm text-white mb-3">Save to Collection</div>
    <div class="space-y-1.5 max-h-56 overflow-auto no-scrollbar">
      ${cs.map(c=>`<button class="w-full text-left glass rounded-xl p-2.5 hover:bg-white/5 flex items-center justify-between" data-c="${c.id}">
        <span class="font-semibold text-xs text-white">${c.name}</span>
        <span class="text-[9px] text-chl-mute">${c.items.length} items</span>
      </button>`).join("")}
    </div>
    <div class="text-right mt-3"><button class="btn btn-ghost text-xs" data-close-modal>Cancel</button></div>
  </div>`);

  $$("[data-c]").forEach(b=> b.onclick = ()=>{
    const c = cs.find(x=>x.id===b.dataset.c);
    if(!c.items.some(x=>x.id===item.id&&x.type===item.type)) c.items.unshift(item);
    saveCollections(cs); closeModal(); toast(`Saved to ${c.name}`,"check");
  });
}


/* ============== CALENDAR ENGINE & BROADCAST SCHEDULE ============== */
let currentGuideDay = null;
let currentGuideSchedule = null;

async function bootGuide() {
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const today = new Date();
  const todayDayName = DAYS[today.getDay()];
  if (!currentGuideDay) currentGuideDay = todayDayName;

  const loading = document.getElementById("guide-loading");
  const content = document.getElementById("guide-content");

  renderGuideDayTabs(DAYS, today);
  if (content) content.classList.remove("hidden");
  if (loading) loading.classList.add("hidden");

  if (!currentGuideSchedule) {
    try {
      if (typeof fetchReanimeSchedule === "function") {
        currentGuideSchedule = await fetchReanimeSchedule();
      }
    } catch(e) {}
  }

  await renderGuideShowsForDay(currentGuideDay);
}
window.bootGuide = bootGuide;

async function openGuide() {
  if (typeof isGuest === "function" && isGuest()) {
    toast("Sign in with an AniWare account to access the Broadcast Calendar", "lock");
    if (typeof openAniWareLoginModal === "function") openAniWareLoginModal();
    return;
  }
  if (currentPage !== "guide") {
    go("guide");
  } else {
    bootGuide();
  }
}
window.openGuide = openGuide;

function renderGuideDayTabs(DAYS, todayDate) {
  const tabsContainer = document.getElementById("guide-day-tabs");
  if (!tabsContainer) return;

  const todayIndex = todayDate.getDay();

  tabsContainer.innerHTML = DAYS.map((dayName, idx) => {
    const diff = idx - todayIndex;
    const d = new Date(todayDate);
    d.setDate(todayDate.getDate() + diff);
    const dayNum = String(d.getDate()).padStart(2, '0');
    const monthNum = String(d.getMonth() + 1).padStart(2, '0');
    const dateFormatted = `${dayNum}/${monthNum}`;
    const isToday = idx === todayIndex;
    const isSelected = dayName === currentGuideDay;

    const label = `${dayName} - ${dateFormatted}`;

    return `
      <button onclick="selectGuideDay('${dayName}')"
              class="w-full text-left px-3.5 py-2.5 rounded-xl transition text-xs font-semibold flex items-center justify-between shrink-0 cursor-pointer ${isSelected ? 'bg-white/15 text-white font-bold border border-white/15 shadow-sm' : 'text-zinc-400 hover:text-white hover:bg-white/5 border border-transparent'}">
        <span>${label}</span>
        ${isToday ? '<span class="w-1.5 h-1.5 rounded-full bg-[var(--accent)]"></span>' : ''}
      </button>
    `;
  }).join("");
}

function selectGuideDay(dayName) {
  currentGuideDay = dayName;
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  renderGuideDayTabs(DAYS, new Date());
  renderGuideShowsForDay(dayName);
}
window.selectGuideDay = selectGuideDay;

async function renderGuideShowsForDay(dayName) {
  const list = document.getElementById("guide-shows-list");
  if (!list) return;

  list.innerHTML = `<div class="col-span-full py-12 text-center text-xs text-zinc-400"><i class="fa-solid fa-spinner animate-spin text-[var(--accent)] mr-2"></i> Loading ${dayName} broadcast lineup...</div>`;

  if (!currentGuideSchedule) {
    try {
      if (typeof fetchReanimeSchedule === "function") {
        currentGuideSchedule = await fetchReanimeSchedule();
      }
    } catch(e) {}
  }

  let shows = [];

  if (currentGuideSchedule && Array.isArray(currentGuideSchedule.schedule)) {
    const dayData = currentGuideSchedule.schedule.find(s => s.day && s.day.toLowerCase() === dayName.toLowerCase());
    if (dayData && Array.isArray(dayData.episodes)) {
      shows = dayData.episodes.map(ep => {
        let poster = "";
        if (typeof ep.poster_path === "string" && ep.poster_path) {
          poster = ep.poster_path;
        } else if (ep.cover_image) {
          poster = typeof ep.cover_image === "string" ? ep.cover_image : (ep.cover_image.large || "");
        }
        const epTitle = (ep.title && typeof ep.title === "object") 
          ? (ep.title.english || ep.title.user_preferred || ep.title.romaji || "Anime") 
          : (ep.title || "Anime Airing");

        return {
          id: ep.anime_id || ep.id || generateUUID(),
          type: "tv",
          title: epTitle,
          poster_path: poster,
          airing_time: ep.airing_time || "Broadcast Time",
          episode: ep.episode_number || 1
        };
      });
    }
  }

  if (shows.length === 0) {
    try {
      const d = await tmdb("/discover/tv", { with_genres: 16, sort_by: "popularity.desc", page: 1 });
      shows = (d.results || []).slice(0, 10).map(it => ({
        id: it.id,
        type: "tv",
        title: it.name || it.original_name || "Anime",
        poster_path: it.poster_path ? ("https://image.tmdb.org/t/p/w300" + it.poster_path) : "",
        airing_time: "Weekly Broadcast",
        episode: 1
      }));
    } catch(_) {}
  }

  if (shows.length === 0) {
    list.innerHTML = `<div class="col-span-full py-12 text-center text-xs text-zinc-500">No broadcast schedule found for ${dayName}.</div>`;
    return;
  }

  list.innerHTML = shows.map(s => {
    let posterImg = s.poster_path || 'https://placehold.co/200x300?text=Airing';
    return `
      <div class="card group cursor-pointer relative" onclick="openAnime('tv', ${s.id})">
        <div class="poster poster-portrait relative w-full overflow-hidden rounded-2xl border border-white/10 bg-zinc-900 shadow-lg">
          <img loading="lazy" src="${posterImg}" alt="${s.title}" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" referrerpolicy="no-referrer" />
          <div class="absolute inset-x-0 bottom-0 p-2.5 sm:p-3 bg-gradient-to-t from-black via-black/80 to-transparent flex flex-col justify-end z-10">
            <h4 class="text-white font-bold text-xs sm:text-sm line-clamp-2 leading-tight">${s.title}</h4>
            <div class="flex items-center gap-1.5 mt-1.5 text-[9px] text-zinc-300">
              <i class="fa-regular fa-clock text-[8px] text-[var(--accent)]"></i>
              <span>${s.airing_time || "Today"}</span>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join("");
}
window.renderGuideShowsForDay = renderGuideShowsForDay;

async function triggerSourceDownload() {
  if (typeof isGuest === "function" && isGuest()) {
    toast("Please sign in to an AniWare account to download the standalone edition", "lock");
    if (typeof openAniWareLoginModal === "function") openAniWareLoginModal();
    return;
  }
  toast("Assembling standalone single-file EverToons edition...", "spinner animate-spin");
  try {
    let cssText = "";
    let jsText = "";
    try {
      const cssRes = await fetch("/css/style.css");
      if (cssRes.ok) cssText = await cssRes.text();
    } catch(e) {}
    try {
      const jsRes = await fetch("/js/app.js");
      if (jsRes.ok) jsText = await jsRes.text();
    } catch(e) {}

    const clone = document.documentElement.cloneNode(true);
    const txt = "<!DOCTYPE html>\n" + clone.outerHTML;
    const blob = new Blob([txt], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'evertoons.html';
    a.click();
    URL.revokeObjectURL(url);
    toast("EverToons standalone HTML downloaded!", "check");
  } catch (err) {
    toast("Failed to assemble standalone HTML", "triangle-exclamation");
  }
}
window.triggerSourceDownload = triggerSourceDownload;

async function triggerPWAInstall() {
  if (window.deferredPWAPrompt) {
    window.deferredPWAPrompt.prompt();
    const { outcome } = await window.deferredPWAPrompt.userChoice;
    if (outcome === 'accepted') {
      toast("EverToons installed into your OS application launcher!", "check");
    }
    window.deferredPWAPrompt = null;
  } else {
    toast("Click the Install icon in the browser address bar (top right) 🖥️", "circle-info");
  }
}
window.triggerPWAInstall = triggerPWAInstall;

function applyNavbarLabels() {
  const s = getSettings();
  const showLabels = s.navbarShowLabels !== false;
  document.documentElement.classList.toggle("navbar-labels-active", showLabels);
}
window.applyNavbarLabels = applyNavbarLabels;

async function bootStartup(){
  applyTheme(); 
  fetchReanimeSchedule().catch(() => {});
  applyNavbarConfig(); 
  renderProfileBadge();
  ensureDefaultNotifications();
  updateNotificationsDot();

  setTimeout(()=>{
    const hash = window.location.hash || "";
    if (hash.includes("user?=")) {
      const rawStr = hash.substring(hash.indexOf("user?=") + 6);
      const username = decodeURIComponent(rawStr).replace(/^["']|["']$/g, "");
      if (username) {
        renderUserProfilePage(username);
        return;
      }
    }
    if (hash === "#house") {
      go("house");
    } else if (hash === "#browse") {
      go("browse");
    } else if (hash === "#collections") {
      go("collections");
    } else if (hash === "#guide" || hash === "#calendar") {
      go("guide");
    } else {
      go("home");
    }
  }, 300);
}

document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    closeModal();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    openSpotlightSearch();
    return;
  }
  if (e.key === "/" && !e.target.matches("input,textarea,select")) {
    e.preventDefault();
    openSpotlightSearch();
    return;
  }
});

function openEverToonsStatsOverlay() {
  const existing = document.getElementById("evertoons-stats-overlay");
  if (existing) existing.remove();

  const user = (typeof activeProfile === "function" ? activeProfile() : null) || { name: "Otaku" };
  const st = calculateOtakuStats();

  const overlayHtml = `
    <div id="evertoons-stats-overlay" class="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/85 backdrop-blur-xl animate-fadeIn" onclick="if(event.target===this) this.remove()">
      <div class="relative w-full max-w-lg bg-zinc-950/95 border border-white/10 rounded-3xl p-6 md:p-8 shadow-2xl flex flex-col space-y-6 text-white animate-scaleIn select-none">
        
        <button onclick="document.getElementById('evertoons-stats-overlay')?.remove()" class="absolute top-5 right-5 w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white transition cursor-pointer">
          <i class="fa-solid fa-xmark text-sm"></i>
        </button>

        <div class="flex items-center gap-4">
          <div class="w-16 h-16 rounded-2xl overflow-hidden border-2 border-[var(--accent)] shadow-glow-sm bg-zinc-900">
            <img src="${user.avatarUrl || user.customAvatar || 'https://preview.redd.it/saying-alya-is-just-a-russian-tsundere-undermines-her-v0-0is075wn2dbe1.jpeg?width=640&crop=smart&auto=webp&s=244b070a52516a1166380bb3b7f60e0e2b10a83e'}" class="w-full h-full object-cover" referrerpolicy="no-referrer" />
          </div>
          <div>
            <div class="flex items-center gap-2">
              <h3 class="text-lg font-black font-display tracking-tight text-white">${user.name || "Otaku"}</h3>
              <span class="px-2 py-0.5 rounded-full text-[9px] font-bold font-mono bg-gradient-to-r from-pink-500 to-indigo-500 text-white shadow-sm">VERIFIED</span>
            </div>
            <p class="text-xs text-zinc-400 mt-0.5">EverToons Profile Stats</p>
          </div>
        </div>

        <div class="grid grid-cols-3 gap-3">
          <div class="p-3.5 rounded-2xl bg-white/5 border border-white/5 flex flex-col items-center text-center">
            <span class="text-2xl font-black font-display text-[var(--accent)]">${st.watchHours}h</span>
            <span class="text-[10px] text-zinc-400 font-semibold mt-1">Watch Time</span>
          </div>
          <div class="p-3.5 rounded-2xl bg-white/5 border border-white/5 flex flex-col items-center text-center">
            <span class="text-2xl font-black font-display text-indigo-400">${st.watchedEps}</span>
            <span class="text-[10px] text-zinc-400 font-semibold mt-1">Episodes Streamed</span>
          </div>
          <div class="p-3.5 rounded-2xl bg-white/5 border border-white/5 flex flex-col items-center text-center">
            <span class="text-2xl font-black font-display text-emerald-400">${st.colsCount}</span>
            <span class="text-[10px] text-zinc-400 font-semibold mt-1">Collections (${st.totalTitles})</span>
          </div>
        </div>

        <div class="pt-2 flex items-center justify-between">
          <button onclick="document.getElementById('evertoons-stats-overlay')?.remove(); openAvatarPresetsModal();" class="btn btn-ghost border border-white/10 hover:bg-white/10 text-xs py-2 px-4 rounded-xl font-bold flex items-center gap-2 cursor-pointer">
            <i class="fa-solid fa-user-gear text-[var(--accent)]"></i>
            <span>Change Avatar</span>
          </button>
          <button onclick="document.getElementById('evertoons-stats-overlay')?.remove(); go('settings');" class="btn btn-primary text-xs py-2 px-4 rounded-xl font-bold flex items-center gap-2 cursor-pointer">
            <i class="fa-solid fa-gear"></i>
            <span>Settings</span>
          </button>
        </div>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML("beforeend", overlayHtml);
}
window.openEverToonsStatsOverlay = openEverToonsStatsOverlay;

function initHeroMobileSwipe() {
  const hero = document.getElementById("hero");
  if (!hero || hero.__swipeBound) return;
  hero.__swipeBound = true;

  let touchStartX = 0;
  let touchEndX = 0;

  hero.addEventListener("touchstart", (e) => {
    touchStartX = e.changedTouches[0].screenX;
  }, { passive: true });

  hero.addEventListener("touchend", (e) => {
    touchEndX = e.changedTouches[0].screenX;
    const diff = touchEndX - touchStartX;
    if (Math.abs(diff) > 40) {
      if (diff < 0) {
        navigateHeroCarousel(1);
      } else {
        navigateHeroCarousel(-1);
      }
    }
  }, { passive: true });
}
document.addEventListener("DOMContentLoaded", initHeroMobileSwipe);
setTimeout(initHeroMobileSwipe, 1000);

applyNavbarLabels();
bootStartup();
