/* ============== REVERSIBLE LITEANIME ADAPTER ==============
 * Preserves existing AniCry public contracts (openPlayer, malIdFor,
 * continue.v3, SOURCES). Controlled by settings.liteAnimeEnabled
 * (defaults to false for safe staged rollout and instant rollback).
 */
(function () {
  'use strict';

  const BACKUP_KEY = 'chl.liteanime_migration_backup.v1';
  const SAMPLE_BASE_PREFIX = '6£';
  let offlineApiPromise = null;
  let activePopup = null;
  let pollTimer = null;

  function esc(val) {
    return String(val ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[c]));
  }

  function safeGetSettings() {
    try {
      return typeof window.getSettings === 'function' ? window.getSettings() : {};
    } catch {
      return {};
    }
  }

  function safeSaveSettings(patch) {
    try {
      if (typeof window.getSettings === 'function' && typeof window.updateSettings === 'function') {
        const cur = window.getSettings();
        window.updateSettings({ ...cur, ...patch });
      }
    } catch {}
  }

  function readLegacyContinue() {
    try {
      if (typeof window.store !== 'undefined' && window.STORE_KEYS?.continue) {
        const items = window.store.get(window.STORE_KEYS.continue, []);
        return Array.isArray(items) ? items : [];
      }
      const prof = window.safeStorage?.getItem('chl.profile.v1') || 'guest';
      const raw = window.safeStorage?.getItem('chl.p_' + prof.replace(/"/g, '') + '.continue.v3');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeLegacyContinue(items) {
    try {
      if (typeof window.store !== 'undefined' && window.STORE_KEYS?.continue) {
        window.store.set(window.STORE_KEYS.continue, items);
        return true;
      }
      const prof = window.safeStorage?.getItem('chl.profile.v1') || 'guest';
      window.safeStorage?.setItem('chl.p_' + prof.replace(/"/g, '') + '.continue.v3', JSON.stringify(items));
      return true;
    } catch {
      return false;
    }
  }

  async function getStatus() {
    const r = await fetch('/api/liteanime/status', { credentials: 'include' });
    if (!r.ok) throw new Error(`Status check failed (HTTP ${r.status})`);
    return r.json();
  }

  async function loadOfflineSnapshot() {
    if (!offlineApiPromise) {
      offlineApiPromise = (async () => {
        const mod = await import('/liteanime.mjs');
        const api = await mod.loadAPI('/catalogue.lat.gz');
        return {
          isFixture: true,
          translate(from, id, to, format = 'json') {
            if (from === 'lite' && String(id).startsWith(SAMPLE_BASE_PREFIX)) {
              throw new Error('Synthetic sample records are excluded');
            }
            const res = api(
              `/v1/translate?from=${encodeURIComponent(from)}&id=${encodeURIComponent(id)}&to=${encodeURIComponent(to)}&format=${encodeURIComponent(format)}`,
            );
            if (res && typeof res === 'object' && res.sample) {
              throw new Error('Synthetic sample records are excluded');
            }
            return res;
          },
          rawApi: api,
        };
      })().catch((err) => {
        offlineApiPromise = null;
        throw err;
      });
    }
    return offlineApiPromise;
  }

  async function resolveByTitle(title, season, mode = 'auto') {
    const qs = new URLSearchParams({ title: String(title || '').trim(), mode });
    if (typeof season === 'number' && Number.isInteger(season)) qs.set('season', String(season));
    const r = await fetch(`/api/liteanime/resolve?${qs.toString()}`, { credentials: 'include' });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(data.error || `Resolve failed (HTTP ${r.status})`);
      err.errorKind = data.errorKind || 'UPSTREAM_OUTAGE';
      err.status = r.status;
      throw err;
    }
    return data;
  }

  async function translate(from, id, to, format = 'id') {
    const qs = new URLSearchParams({
      from: String(from || 'lite'),
      id: String(id || ''),
      to: String(to || 'mal'),
      format: String(format || 'id'),
    });
    try {
      const r = await fetch(`/api/liteanime/translate?${qs.toString()}`, { credentials: 'include' });
      const data = await r.json().catch(() => ({}));
      if (r.ok) return data;
      if (r.status === 404 || r.status === 422 || r.status === 401 || r.status === 403) {
        const err = new Error(data.error || `Translate failed (HTTP ${r.status})`);
        err.errorKind = data.errorKind || 'MISSING_MAPPING';
        err.status = r.status;
        throw err;
      }
    } catch (err) {
      if (err && err.errorKind) throw err;
    }
    // Offline fallback via real /catalogue.lat.gz snapshot fixture
    const offline = await loadOfflineSnapshot();
    const value = offline.translate(from, id, to, format);
    return { source: 'offline_fixture', value };
  }

  async function checkAuthStatus() {
    try {
      const r = await fetch('/api/auth/status', { credentials: 'include', cache: 'no-store' });
      if (!r.ok) {
        const empty = { connected: false, user: null, scope: null };
        window.__liteAnimeAuth = empty;
        return empty;
      }
      const data = await r.json();
      window.__liteAnimeAuth = data;
      return data;
    } catch {
      const empty = { connected: false, user: null, scope: null };
      window.__liteAnimeAuth = empty;
      return empty;
    }
  }

  function stopPolling() {
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function notify(msg, icon = 'circle-info') {
    if (typeof window.toast === 'function') window.toast(msg, icon);
  }

  async function refreshUiAfterAuth() {
    window.__liteAnimeAuthChecked = true;
    await checkAuthStatus();
    if (typeof window.renderProfileBadge === 'function') window.renderProfileBadge();
    if (typeof window.renderSingleSettingsSection === 'function') {
      const cur = window.activeSettingsSection || 'account';
      try { window.renderSingleSettingsSection(cur); } catch {}
      if (cur !== 'account') {
        try { window.renderSingleSettingsSection('account'); } catch {}
      }
    }
    if (document.getElementById('oobe-sign-in-btn') && typeof window.goToOOBEScreen === 'function') {
      try { window.goToOOBEScreen(3); } catch {}
    }
    try { window.AniCryLink?.announceNow?.(); } catch {}
  }

  function openDirectAuthFallbackModal(authUrl) {
    if (typeof window.openModal !== 'function') {
      try { window.location.assign(authUrl); } catch {}
      return;
    }
    window.openModal(`
      <div class="modal-panel w-full max-w-sm glass-strong rounded-3xl p-6 text-white border border-white/15 shadow-2xl space-y-4 text-center">
        <div class="w-12 h-12 rounded-2xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-300 mx-auto">
          <i class="fa-solid fa-arrow-up-right-from-square text-lg"></i>
        </div>
        <div class="space-y-1">
          <h3 class="text-base font-extrabold font-display">Continue to LiteAnime</h3>
          <p class="text-xs text-zinc-400">Your browser blocked the popup window. Tap below to open the LiteAnime authentication screen.</p>
        </div>
        <div class="flex flex-col gap-2 pt-1">
          <a href="${esc(authUrl)}" target="_blank" rel="noopener noreferrer" onclick="setTimeout(() => typeof closeModal === 'function' && closeModal(), 250)" class="w-full py-2.5 rounded-xl bg-white text-black hover:bg-zinc-200 text-xs font-bold transition inline-flex items-center justify-center gap-2">
            <i class="fa-solid fa-right-to-bracket"></i>
            <span>Open LiteAnime Sign In</span>
          </a>
          <button type="button" onclick="window.location.assign(${JSON.stringify(authUrl)});" class="w-full py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-zinc-200 transition cursor-pointer">
            Open in This Tab
          </button>
          <button type="button" onclick="typeof closeModal === 'function' && closeModal()" class="w-full py-1.5 text-[11px] text-zinc-400 hover:text-white transition cursor-pointer">
            Cancel
          </button>
        </div>
      </div>
    `);
  }

  function validateAuthorizationUrl(rawUrl) {
    let parsed;
    try {
      parsed = new URL(String(rawUrl || ''));
    } catch {
      return { ok: false, error: 'Invalid LiteAnime authorization URL received from server.' };
    }
    const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
    const isLoopback = host === 'localhost' || host === '127.0.0.1';
    if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
      return { ok: false, error: 'LiteAnime authorization URL must use HTTPS.' };
    }
    const forbiddenSuffixes = ['larpanime.xyz', 'anilarp.ai.studio', 'run.app'];
    if (forbiddenSuffixes.some((d) => host === d || host.endsWith('.' + d))) {
      return {
        ok: false,
        error: `Rejected invalid LiteAnime authorization domain (${parsed.origin}). Configure LITEANIME_BASE_URL to https://liteanime-api.sapphiredrake128.chatgpt.site.`,
      };
    }
    if (!isLoopback && parsed.origin === window.location.origin.toLowerCase()) {
      return {
        ok: false,
        error: `Rejected authorization redirect to application origin (${parsed.origin}).`,
      };
    }
    if (!isLoopback && parsed.origin !== 'https://liteanime-api.sapphiredrake128.chatgpt.site') {
      return {
        ok: false,
        error: `Rejected unapproved LiteAnime authorization domain (${parsed.origin}).`,
      };
    }
    return { ok: true, url: parsed.toString() };
  }

  async function connectAccount(onChanged, opts = {}) {
    const forceRedirect = Boolean(opts && opts.redirect);
    // Open popup synchronously inside the user gesture so browsers don't block it after await fetch()
    let popup = null;
    if (!forceRedirect) {
      try {
        popup = window.open('about:blank', 'liteanime_oauth_popup', 'width=560,height=700,resizable=yes,scrollbars=yes');
        if (popup && popup.document) {
          popup.document.write('<!DOCTYPE html><html><head><title>Connecting to LiteAnime…</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#09090b;color:#f4f4f5;font-family:system-ui,sans-serif;text-align:center;padding:24px}</style></head><body><div><p style="font-size:15px;font-weight:700;margin:0 0 6px">Opening LiteAnime Sign In…</p><p style="font-size:12px;color:#a1a1aa;margin:0">Please wait a moment.</p></div></body></html>');
          popup.document.close();
        }
      } catch {
        popup = null;
      }
    }

    try {
      const r = await fetch('/api/auth/url', { credentials: 'include', cache: 'no-store' });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.url) {
        if (popup && !popup.closed) {
          try { popup.close(); } catch {}
        }
        const errMsg = data.error || 'LiteAnime OAuth is not configured yet.';
        notify(errMsg, 'triangle-exclamation');
        return { ok: false, error: errMsg };
      }

      if (data.redirectOriginMismatch && data.redirectOrigin) {
        if (popup && !popup.closed) {
          try { popup.close(); } catch {}
        }
        const mismatchMsg = `Open AniCry at ${data.redirectOrigin} to sign in. This preview (${window.location.origin}) does not match the registered callback (${data.redirectUri}).`;
        notify(mismatchMsg, 'triangle-exclamation');
        if (typeof window.openModal === 'function') {
          window.openModal(`
            <div class="modal-panel w-full max-w-md glass-strong rounded-3xl p-6 text-white border border-white/15 shadow-2xl space-y-4">
              <div class="space-y-1">
                <h3 class="text-base font-extrabold font-display">Open Registered Site to Sign In</h3>
                <p class="text-xs text-zinc-300 leading-relaxed">${esc(mismatchMsg)}</p>
              </div>
              <div class="flex flex-col sm:flex-row gap-2 pt-1">
                <a href="${esc(data.redirectOrigin)}" target="_blank" rel="noopener noreferrer" class="flex-1 py-2.5 rounded-xl bg-white text-black hover:bg-zinc-200 text-xs font-bold transition text-center">Open ${esc(data.redirectOrigin)}</a>
                <button type="button" onclick="typeof closeModal === 'function' && closeModal()" class="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-medium text-zinc-200 transition cursor-pointer">Close</button>
              </div>
            </div>
          `);
        }
        return { ok: false, error: mismatchMsg, redirectOriginMismatch: true };
      }

      const checked = validateAuthorizationUrl(data.url);
      if (!checked.ok) {
        if (popup && !popup.closed) {
          try { popup.close(); } catch {}
        }
        notify(checked.error, 'triangle-exclamation');
        return { ok: false, error: checked.error };
      }

      if (forceRedirect) {
        window.location.assign(checked.url);
        return { ok: true, redirected: true, url: checked.url };
      }

      if (!popup || popup.closed) {
        // Fallback: try direct same-tab navigation if not inside a restricted frame; otherwise show explicit link modal
        const inIframe = (() => {
          try { return window.self !== window.top; } catch { return true; }
        })();
        if (!inIframe) {
          window.location.assign(checked.url);
          return { ok: true, redirected: true, url: checked.url };
        }
        openDirectAuthFallbackModal(checked.url);
        return { ok: false, fallbackModal: true, url: checked.url, error: 'Popup blocked' };
      }

      try {
        popup.location.replace(checked.url);
      } catch {
        try { popup.location.href = checked.url; } catch {
          openDirectAuthFallbackModal(checked.url);
          return { ok: false, fallbackModal: true, url: checked.url, error: 'Popup redirect blocked' };
        }
      }

      activePopup = popup;
      stopPolling();

      return await new Promise((resolve) => {
        let settled = false;
        let authChannel = null;
        try {
          if (typeof BroadcastChannel === 'function') {
            authChannel = new BroadcastChannel('liteanime_oauth');
          }
        } catch {}

        const cleanup = () => {
          window.removeEventListener('message', onMsg);
          if (authChannel) {
            try { authChannel.close(); } catch {}
            authChannel = null;
          }
          stopPolling();
          activePopup = null;
        };

        const handleAuthPayload = async (payload) => {
          if (settled || !payload) return;
          if (payload.type === 'OAUTH_AUTH_SUCCESS') {
            settled = true;
            cleanup();
            await refreshUiAfterAuth();
            if (!window.__liteAnimeAuth?.connected) {
              await new Promise((r) => setTimeout(r, 250));
              await refreshUiAfterAuth();
            }
            if (window.__liteAnimeAuth?.connected) {
              notify('Signed in with LiteAnime!', 'circle-check');
              if (typeof onChanged === 'function') onChanged(window.__liteAnimeAuth);
              resolve({ ok: true, auth: window.__liteAnimeAuth });
            } else {
              const cookieMsg = 'Authorization succeeded in popup, but session cookie was blocked. Open AniCry directly in its own tab (not inside an iframe) and try again.';
              notify(cookieMsg, 'triangle-exclamation');
              resolve({ ok: false, error: cookieMsg });
            }
          } else if (payload.type === 'OAUTH_AUTH_ERROR') {
            settled = true;
            cleanup();
            const errMsg = payload.error || 'LiteAnime sign-in failed.';
            notify(errMsg, 'triangle-exclamation');
            resolve({ ok: false, error: errMsg });
          }
        };

        const onMsg = (event) => {
          // Strict same-origin validation
          if (event.origin !== window.location.origin) return;
          if (!activePopup || event.source !== activePopup) return;
          handleAuthPayload(event.data);
        };
        if (authChannel) {
          authChannel.onmessage = (event) => handleAuthPayload(event.data);
        }
        window.addEventListener('message', onMsg);
        pollTimer = window.setInterval(async () => {
          if (!popup.closed || settled) return;
          cleanup();
          // Give callback message / cookie write a brief beat to settle before reporting failure
          await new Promise((r) => setTimeout(r, 300));
          let st = await checkAuthStatus();
          if (!st.connected) {
            await new Promise((r) => setTimeout(r, 400));
            st = await checkAuthStatus();
          }
          if (settled) return;
          settled = true;
          if (st.connected) {
            await refreshUiAfterAuth();
            notify('Signed in with LiteAnime!', 'circle-check');
            if (typeof onChanged === 'function') onChanged(st);
            resolve({ ok: true, auth: st });
          } else {
            notify('Sign-in window closed before authorization completed.', 'triangle-exclamation');
            resolve({ ok: false, error: 'Cancelled' });
          }
        }, 400);
      });
    } catch (err) {
      if (popup && !popup.closed) {
        try { popup.close(); } catch {}
      }
      notify(err?.message || 'Unable to start LiteAnime sign-in.', 'triangle-exclamation');
      return { ok: false, error: err?.message || 'OAuth error' };
    }
  }

  async function disconnectAccount(onChanged) {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
      window.__liteAnimeAuth = { connected: false, user: null, scope: null };
      try { window.AniCryLink?.announceNow?.(); } catch {}
      if (typeof window.renderProfileBadge === 'function') window.renderProfileBadge();
      if (typeof window.renderSingleSettingsSection === 'function') {
        try { window.renderSingleSettingsSection('account'); } catch {}
      }
      notify('Signed out of LiteAnime.', 'info');
      if (typeof onChanged === 'function') onChanged();
    } catch {
      notify('Failed to sign out cleanly.', 'triangle-exclamation');
    }
  }

  async function fetchWatchlist() {
    const r = await fetch('/api/liteanime/watchlist', { credentials: 'include' });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(data.error || `Watchlist sync failed (HTTP ${r.status})`);
      err.errorKind = data.errorKind || 'UPSTREAM_OUTAGE';
      err.status = r.status;
      throw err;
    }
    return data;
  }

  async function syncWatchlist() {
    if (typeof window.showGlobalSyncIndicator === 'function') {
      window.showGlobalSyncIndicator('LiteAnime', 25, 'Reading Watchlist', 'Fetching authorized watchlist:read data...');
    }
    try {
      const data = await fetchWatchlist();
      if (typeof window.showGlobalSyncIndicator === 'function') {
        window.showGlobalSyncIndicator('LiteAnime', 100, 'Watchlist Synced', 'LiteAnime watchlist refreshed cleanly.');
      }
      notify('LiteAnime watchlist synced!', 'circle-check');
      return data;
    } catch (err) {
      if (typeof window.showGlobalSyncIndicator === 'function') {
        window.showGlobalSyncIndicator('LiteAnime', 100, 'Watchlist Notice', err?.message || 'Unable to sync watchlist', true);
      }
      notify(err?.message || 'Unable to sync LiteAnime watchlist.', 'triangle-exclamation');
      throw err;
    }
  }

  async function runDryMigration() {
    const items = readLegacyContinue();
    const r = await fetch('/api/liteanime/migration/dry-run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ items }),
    });
    const plan = await r.json().catch(() => ({}));
    if (!r.ok) {
      throw new Error(plan.error || `Dry-run failed (HTTP ${r.status})`);
    }
    return plan;
  }

  function applyMigrationPlan(plan) {
    if (!plan || !Array.isArray(plan.migrated) || !plan.rollbackMap) {
      throw new Error('Invalid migration plan');
    }
    const existing = readLegacyContinue();
    window.safeStorage?.setItem(
      BACKUP_KEY,
      JSON.stringify({ savedAt: new Date().toISOString(), items: existing, rollbackMap: plan.rollbackMap }),
    );
    writeLegacyContinue(plan.migrated);
    safeSaveSettings({ liteAnimeEnabled: true, idProvider: 'liteanime' });
    return { applied: plan.migrated.length };
  }

  function rollbackMigration() {
    const raw = window.safeStorage?.getItem(BACKUP_KEY);
    if (raw) {
      const backup = JSON.parse(raw);
      if (Array.isArray(backup.items)) {
        writeLegacyContinue(backup.items);
        window.safeStorage?.removeItem(BACKUP_KEY);
      }
    }
    safeSaveSettings({ liteAnimeEnabled: false, idProvider: 'tmdb' });
    notify('Rolled back to legacy IDs and switched back to TMDB.', 'rotate-left');
    return true;
  }

  async function reconcileProgress(aniList, myAnimeList) {
    const r = await fetch('/api/liteanime/progress/reconcile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ aniList, myAnimeList }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || `Reconcile failed (HTTP ${r.status})`);
    return data;
  }

  async function openDryRunModal() {
    try {
      const [status, plan] = await Promise.all([getStatus(), runDryMigration()]);
      const rowsHtml = (plan.migrated || []).slice(0, 12).map((m) => {
        const badge = m.match_status === 'matched'
          ? `<span class="text-emerald-400">Matched → ${esc(m.lite_id)}</span>`
          : m.match_status === 'excluded_sample'
            ? `<span class="text-amber-400">Sample excluded</span>`
            : `<span class="text-zinc-400">Unmatched</span>`;
        return `<div class="flex items-center justify-between gap-2 py-1.5 border-b border-white/5 text-[11px]">
          <span class="truncate text-white">${esc(m.title || m.legacy_id)}</span>
          <span class="font-mono shrink-0">${badge}</span>
        </div>`;
      }).join('');

      const hasBackup = Boolean(window.safeStorage?.getItem(BACKUP_KEY));
      const body = `
        <div class="modal-panel w-full max-w-lg glass-strong rounded-3xl p-6 text-white border border-white/10 shadow-2xl space-y-4">
          <div class="flex items-start justify-between gap-3">
            <div>
              <h3 class="text-base font-extrabold font-display">LiteAnime Dry Migration Preview</h3>
              <p class="text-[11px] text-zinc-400 mt-0.5">Origin: <span class="font-mono text-zinc-200">${esc(status.origin)}</span> · Licenses: <span class="font-mono">${esc((status.enabledLicenses || []).join(', ') || 'none')}</span></p>
            </div>
            <button type="button" onclick="closeModal()" class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-xs cursor-pointer"><i class="fa-solid fa-xmark"></i></button>
          </div>

          <div class="grid grid-cols-3 gap-2 text-center">
            <div class="rounded-xl bg-white/[0.04] border border-white/10 p-2.5">
              <div class="text-lg font-bold tabular-nums text-emerald-400">${esc(plan.summary.matched)}</div>
              <div class="text-[10px] text-zinc-400">Matched</div>
            </div>
            <div class="rounded-xl bg-white/[0.04] border border-white/10 p-2.5">
              <div class="text-lg font-bold tabular-nums text-zinc-200">${esc(plan.summary.unmatched)}</div>
              <div class="text-[10px] text-zinc-400">Unmatched</div>
            </div>
            <div class="rounded-xl bg-white/[0.04] border border-white/10 p-2.5">
              <div class="text-lg font-bold tabular-nums text-amber-400">${esc(plan.summary.excludedSamples)}</div>
              <div class="text-[10px] text-zinc-400">Samples Excluded</div>
            </div>
          </div>

          <div class="rounded-xl bg-black/40 border border-white/10 px-3 py-2 max-h-48 overflow-y-auto">
            ${rowsHtml || '<div class="text-[11px] text-zinc-500 py-3 text-center">No watch-progress entries in continue.v3 yet.</div>'}
          </div>

          <p class="text-[10px] text-zinc-500 leading-relaxed">
            Offline snapshot is a fixture (ODbL-1.0 / DbCL-1.0), not a complete catalogue. Synthetic samples (6£ / 6£2) are excluded. Legacy IDs are preserved for rollback.
          </p>

          <div class="flex items-center gap-2 pt-1">
            ${hasBackup ? `<button type="button" id="la-rollback-btn" class="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-xs font-semibold cursor-pointer">Rollback</button>` : ''}
            <button type="button" onclick="closeModal()" class="flex-1 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold cursor-pointer">Close</button>
            <button type="button" id="la-apply-btn" class="px-4 py-2 rounded-xl bg-white text-black hover:bg-zinc-200 text-xs font-bold cursor-pointer">Apply Reversible Adapter</button>
          </div>
        </div>
      `;
      if (typeof window.openModal === 'function') {
        window.openModal(body);
        const applyBtn = document.getElementById('la-apply-btn');
        if (applyBtn) {
          applyBtn.onclick = () => {
            applyMigrationPlan(plan);
            window.closeModal?.();
            notify('LiteAnime adapter enabled (legacy IDs kept for rollback).', 'circle-check');
            if (typeof window.renderSingleSettingsSection === 'function') {
              window.renderSingleSettingsSection('account');
            }
          };
        }
        const rbBtn = document.getElementById('la-rollback-btn');
        if (rbBtn) {
          rbBtn.onclick = () => {
            rollbackMigration();
            window.closeModal?.();
            if (typeof window.renderSingleSettingsSection === 'function') {
              window.renderSingleSettingsSection('account');
            }
          };
        }
      }
    } catch (err) {
      notify(err?.message || 'Could not preview LiteAnime dry migration.', 'triangle-exclamation');
    }
  }

  const LEXIE_CONSENT_KEY = 'chl.lexie_privacy_consent.v1';
  const LEXIE_CONSENT_VERSION = '2026-12-27';

  function getLexieConsent() {
    try {
      const raw = window.safeStorage?.getItem(LEXIE_CONSENT_KEY);
      if (!raw) return { accepted: false, version: null, acceptedAt: null };
      const parsed = JSON.parse(raw);
      const valid = parsed && parsed.accepted === true && parsed.version === LEXIE_CONSENT_VERSION;
      return {
        accepted: Boolean(valid),
        version: parsed?.version || null,
        acceptedAt: parsed?.acceptedAt || null,
      };
    } catch {
      return { accepted: false, version: null, acceptedAt: null };
    }
  }

  function acceptLexieConsent() {
    const record = {
      accepted: true,
      version: LEXIE_CONSENT_VERSION,
      acceptedAt: new Date().toISOString(),
    };
    window.safeStorage?.setItem(LEXIE_CONSENT_KEY, JSON.stringify(record));
    return record;
  }

  function revokeLexieConsent() {
    window.safeStorage?.removeItem(LEXIE_CONSENT_KEY);
    return { accepted: false, version: null, acceptedAt: null };
  }

  async function searchCandidates(query, season) {
    const qs = new URLSearchParams({ q: String(query ?? '') });
    if (typeof season === 'number' && Number.isInteger(season) && season >= 0) {
      qs.set('season', String(season));
    }
    const r = await fetch(`/api/liteanime/search?${qs.toString()}`, { credentials: 'include' });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(data.error || `Search failed (HTTP ${r.status})`);
      err.errorKind = data.errorKind || 'UPSTREAM_OUTAGE';
      err.status = r.status;
      throw err;
    }
    return data;
  }

  async function lexieInfer({ prompt, title, season }) {
    const consent = getLexieConsent();
    if (!consent.accepted) {
      const err = new Error(`Please accept Lexie privacy consent version ${LEXIE_CONSENT_VERSION} first.`);
      err.errorKind = 'CONSENT_REQUIRED';
      err.status = 403;
      throw err;
    }
    const r = await fetch('/api/liteanime/lexie', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        prompt: String(prompt || title || '').trim(),
        title: title ? String(title).trim() : undefined,
        season: typeof season === 'number' && Number.isInteger(season) ? season : undefined,
        privacyConsentAccepted: true,
        privacyConsentVersion: LEXIE_CONSENT_VERSION,
      }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(data.error || `Lexie request failed (HTTP ${r.status})`);
      err.errorKind = data.errorKind || 'UPSTREAM_OUTAGE';
      err.status = r.status;
      throw err;
    }
    return data;
  }

  async function proposeDashboard(dashboard) {
    const r = await fetch('/api/liteanime/ai/propose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        dashboard: dashboard || {
          widgets: ['api', 'activity', 'status', 'versions', 'security'],
          columns: 2,
          density: 'compact',
        },
      }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(data.error || `Dashboard proposal failed (HTTP ${r.status})`);
      err.errorKind = data.errorKind || 'UPSTREAM_OUTAGE';
      err.status = r.status;
      throw err;
    }
    return data;
  }

  async function proposeCredential(credentialRequest) {
    const r = await fetch('/api/liteanime/ai/propose', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ credentialRequest }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(data.error || `Credential request failed (HTTP ${r.status})`);
      err.errorKind = data.errorKind || 'UPSTREAM_OUTAGE';
      err.status = r.status;
      throw err;
    }
    return data;
  }

  async function pollAiRequest(requestId) {
    const r = await fetch(`/api/liteanime/ai/requests?id=${encodeURIComponent(String(requestId || '').trim())}`, {
      credentials: 'include',
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      const err = new Error(data.error || `Request poll failed (HTTP ${r.status})`);
      err.errorKind = data.errorKind || 'UPSTREAM_OUTAGE';
      err.status = r.status;
      throw err;
    }
    return data;
  }

  function openMatcherModal(initialQuery = '') {
    if (typeof window.openModal !== 'function') return;
    const body = `
      <div class="modal-panel w-full max-w-xl glass-strong rounded-3xl p-6 text-white border border-white/10 shadow-2xl space-y-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h3 class="text-base font-extrabold font-display">Cross-Provider Matcher &amp; ID Converter</h3>
            <p class="text-[11px] text-zinc-400 mt-0.5">Search by title or exact LiteAnime ID (preserves leading zeroes &amp; Unicode). Synthetic samples excluded.</p>
          </div>
          <button type="button" onclick="closeModal()" class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-xs cursor-pointer"><i class="fa-solid fa-xmark"></i></button>
        </div>

        <div class="flex flex-wrap gap-2">
          <input id="la-match-query" type="text" value="${esc(initialQuery)}" placeholder="Title or ID (e.g. Cowboy Bebop or 00)" class="flex-1 min-w-[180px] bg-[#121216] border border-white/15 focus:border-white/35 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none" />
          <select id="la-match-season" class="bg-[#121216] border border-white/15 rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none">
            <option value="">All seasons</option>
          </select>
          <button type="button" id="la-match-btn" class="px-4 py-2 rounded-xl bg-white text-black hover:bg-zinc-200 text-xs font-bold cursor-pointer">Search</button>
        </div>

        <div id="la-match-results" class="rounded-2xl bg-black/40 border border-white/10 p-3 max-h-60 overflow-y-auto space-y-2 text-xs">
          <div class="text-zinc-500 text-center py-4">Enter a title or ID to match across LiteAnime, MAL, AniList, TMDB &amp; AniDB.</div>
        </div>

        <div class="border-t border-white/10 pt-3 space-y-2">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Direct Provider ID Converter</div>
          <div class="flex flex-wrap items-center gap-2">
            <select id="la-conv-from" class="bg-[#121216] border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-white">
              <option value="lite">LiteAnime</option>
              <option value="tmdb">TMDB</option>
              <option value="mal">MAL</option>
              <option value="anilist">AniList</option>
              <option value="anidb">AniDB</option>
            </select>
            <input id="la-conv-id" type="text" value="00" placeholder="ID (e.g. 00)" class="w-28 bg-[#121216] border border-white/15 rounded-xl px-2.5 py-1.5 text-xs font-mono text-white" />
            <span class="text-zinc-500 text-xs">→</span>
            <select id="la-conv-to" class="bg-[#121216] border border-white/15 rounded-xl px-2.5 py-1.5 text-xs text-white">
              <option value="mal">MAL</option>
              <option value="anilist">AniList</option>
              <option value="tmdb">TMDB</option>
              <option value="anidb">AniDB</option>
              <option value="lite">LiteAnime</option>
            </select>
            <button type="button" id="la-conv-btn" class="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold cursor-pointer">Convert</button>
            <span id="la-conv-out" class="text-xs font-mono text-emerald-400"></span>
          </div>
        </div>
      </div>
    `;
    window.openModal(body);

    const runSearch = async (seasonOverride) => {
      const qEl = document.getElementById('la-match-query');
      const sEl = document.getElementById('la-match-season');
      const resEl = document.getElementById('la-match-results');
      if (!qEl || !resEl) return;
      const q = qEl.value.trim();
      if (!q) return;
      const chosenSeason =
        seasonOverride !== undefined
          ? seasonOverride
          : sEl && sEl.value !== ''
            ? Number(sEl.value)
            : undefined;
      resEl.innerHTML = '<div class="text-zinc-400 text-center py-4">Searching catalogue...</div>';
      try {
        const data = await searchCandidates(q, chosenSeason);
        if (sEl && Array.isArray(data.seasonOptions)) {
          const prev = sEl.value;
          sEl.innerHTML = '<option value="">All seasons</option>' +
            data.seasonOptions.map((sn) => `<option value="${sn}" ${String(sn) === prev ? 'selected' : ''}>${sn === 0 ? 'Base / S0' : 'Season ' + sn}</option>`).join('');
        }
        if (!Array.isArray(data.candidates) || !data.candidates.length) {
          resEl.innerHTML = '<div class="text-zinc-500 text-center py-4">No matches found in offline snapshot fixture.</div>';
          return;
        }
        const header = data.ambiguous
          ? `<div class="text-[11px] text-amber-300 pb-1">Multiple matches found (${data.candidates.length}) — select one below or filter by season:</div>`
          : '';
        resEl.innerHTML = header + data.candidates.map((c) => `
          <div class="p-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 flex flex-wrap items-center justify-between gap-2 transition">
            <div class="min-w-0">
              <div class="font-semibold text-white truncate">${esc(c.title)} ${c.season ? `<span class="text-zinc-400 font-normal">· S${esc(c.season)}</span>` : ''}</div>
              <div class="text-[10px] font-mono text-zinc-400 mt-0.5">Lite: <span class="text-white">${esc(c.id)}</span> · MAL: ${esc(c.mal ?? '—')} · AniList: ${esc(c.anilist ?? '—')} · TMDB: ${esc(c.tmdb ?? '—')} · AniDB: ${esc(c.anidb ?? '—')}</div>
            </div>
            <button type="button" data-lite-pick="${esc(c.id)}" data-tmdb-pick="${esc(c.tmdb ?? '')}" class="px-2.5 py-1 rounded-lg bg-white text-black text-[10px] font-bold cursor-pointer shrink-0">Select</button>
          </div>
        `).join('');
        resEl.querySelectorAll('[data-lite-pick]').forEach((btn) => {
          btn.onclick = () => {
            const lid = btn.getAttribute('data-lite-pick');
            const tid = btn.getAttribute('data-tmdb-pick');
            const convId = document.getElementById('la-conv-id');
            if (convId && lid) convId.value = lid;
            notify(`Selected LiteAnime ID ${lid}${tid ? ` (TMDB ${tid})` : ''}`, 'circle-check');
          };
        });
      } catch (err) {
        resEl.innerHTML = `<div class="text-rose-400 text-center py-3">${esc(err?.message || 'Search failed')}</div>`;
      }
    };

    const runConvert = async () => {
      const fromEl = document.getElementById('la-conv-from');
      const idEl = document.getElementById('la-conv-id');
      const toEl = document.getElementById('la-conv-to');
      const outEl = document.getElementById('la-conv-out');
      if (!fromEl || !idEl || !toEl || !outEl) return;
      outEl.className = 'text-xs font-mono text-zinc-400';
      outEl.textContent = '...';
      try {
        const res = await translate(fromEl.value, idEl.value, toEl.value, 'id');
        outEl.className = 'text-xs font-mono text-emerald-400';
        outEl.textContent = String(res.value ?? '—');
      } catch (err) {
        outEl.className = 'text-xs font-mono text-rose-400';
        outEl.textContent = err?.message || 'No match';
      }
    };

    const searchBtn = document.getElementById('la-match-btn');
    const qInput = document.getElementById('la-match-query');
    const sSelect = document.getElementById('la-match-season');
    const convBtn = document.getElementById('la-conv-btn');
    if (searchBtn) searchBtn.onclick = () => runSearch();
    if (qInput) qInput.onkeydown = (e) => { if (e.key === 'Enter') runSearch(); };
    if (sSelect) sSelect.onchange = () => runSearch();
    if (convBtn) convBtn.onclick = () => runConvert();
    if (initialQuery) runSearch();
  }

  window.LiteAnimeAdapter = Object.freeze({
    LEXIE_CONSENT_VERSION,
    isEnabled: () => {
      const s = safeGetSettings();
      return s.idProvider === 'liteanime' || s.liteAnimeEnabled === true;
    },
    setEnabled: (enabled) => {
      const on = Boolean(enabled);
      safeSaveSettings({ liteAnimeEnabled: on, idProvider: on ? 'liteanime' : 'tmdb' });
    },
    getStatus,
    loadOfflineSnapshot,
    resolveByTitle,
    searchCandidates,
    translate,
    checkAuthStatus,
    connectAccount,
    disconnectAccount,
    fetchWatchlist,
    syncWatchlist,
    getLexieConsent,
    acceptLexieConsent,
    revokeLexieConsent,
    lexieInfer,
    proposeDashboard,
    proposeCredential,
    pollAiRequest,
    openMatcherModal,
    runDryMigration,
    applyMigrationPlan,
    rollbackMigration,
    reconcileProgress,
    openDryRunModal,
  });

  // Prime auth state quietly on load so Settings & CryAI reflect live LiteAnime session
  checkAuthStatus().then((st) => {
    if (st && st.connected && typeof window.renderProfileBadge === 'function') {
      try { window.renderProfileBadge(); } catch {}
    }
  }).catch(() => {});
})();
