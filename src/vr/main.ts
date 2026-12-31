import * as THREE from '@iwsdk/core';
import {
  createSystem,
  Hovered,
  LocomotionEnvironment,
  Pressed,
  RayInteractable,
  SessionMode,
  TurningMethod,
  World,
} from '@iwsdk/core';

import {
  fetchTrailerKey,
  loadInitialCatalog,
  mergeParentHeroShows,
  readParentSettings,
  searchAnimeCatalog,
} from './catalog.ts';
import {
  buildCinemaRoom,
  CONTROLLER_DISPLAY_H,
  CONTROLLER_DISPLAY_W,
  type CinemaRoomRefs,
} from './cinemaRoom.ts';
import { drawControllerCanvas, drawMainScreenCanvas, ImageTextureCache } from './textures.ts';
import type { CatalogCategory, ControllerButtonRect, LightingPreset, VRAnimeItem } from './types.ts';

// ── Reusable module-scope math helpers (zero GC in loop) ──
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _vec3Forward = new THREE.Vector3();
const _vec3Right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _mat4 = new THREE.Matrix4();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _cornerTL = new THREE.Vector3();
const _cornerTR = new THREE.Vector3();
const _cornerBL = new THREE.Vector3();
const _cornerBR = new THREE.Vector3();
const _lookRaycaster = new THREE.Raycaster();
const CTRL_WEB_W = 960;
const CTRL_WEB_H = 600;

const EYE_STANDING = 1.66;
const EYE_SEATED = 1.18;
const SCREEN_POS_NORMAL = new THREE.Vector3(0, 3.85, -9.2);
const SCREEN_POS_ZOOMED = new THREE.Vector3(0, 3.65, -7.85);

const LIGHTING_PRESETS: Record<LightingPreset, { sconce: number; bulb: number; ceiling: number; hemi: number; beam: number; label: string }> = {
  cinema: { sconce: 1.75, bulb: 1.0, ceiling: 0.65, hemi: 0.52, beam: 0.032, label: 'Cinema' },
  dim: { sconce: 0.45, bulb: 0.35, ceiling: 0.22, hemi: 0.26, beam: 0.048, label: 'Dim' },
  house: { sconce: 3.4, bulb: 1.6, ceiling: 1.35, hemi: 0.92, beam: 0.014, label: 'House' },
};

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function exitCinema() {
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'VR_CINEMA_CLOSE' }, window.location.origin);
    return;
  }
  window.location.href = '/';
}

// ── DOM Refs ──
const stageEl = document.getElementById('vr-stage')!;
const loadingEl = document.getElementById('vr-loading')!;
const loadingSubEl = document.querySelector('#vr-loading .vr-loading-sub') as HTMLElement | null;
const statusLabelEl = document.getElementById('vr-status-label')!;
const toastEl = document.getElementById('vr-toast')!;
const dockWrapEl = document.getElementById('vr-dock-wrap')!;
const dockToggleBtn = document.getElementById('vr-dock-toggle')!;
const dockToggleLabel = document.getElementById('vr-dock-toggle-label')!;
const enterXrBtn = document.getElementById('btn-enter-xr') as HTMLButtonElement;
const enterXrLabel = document.getElementById('btn-enter-xr-label')!;
const seatToggleBtn = document.getElementById('btn-seat-toggle') as HTMLButtonElement;
const catalogToggleBtn = document.getElementById('btn-catalog-toggle') as HTMLButtonElement;
const zoomToggleBtn = document.getElementById('btn-zoom-toggle') as HTMLButtonElement;
const trailerBtn = document.getElementById('btn-trailer') as HTMLButtonElement;
const openPlayerBtn = document.getElementById('btn-open-player') as HTMLButtonElement;
const lightsBtn = document.getElementById('btn-lights') as HTMLButtonElement;
const exitBtn = document.getElementById('btn-exit-cinema') as HTMLButtonElement;
const catalogDrawer = document.getElementById('vr-catalog-drawer')!;
const closeCatalogBtn = document.getElementById('btn-close-catalog') as HTMLButtonElement;
const searchInput = document.getElementById('vr-search-input') as HTMLInputElement;
const catalogTabsEl = document.getElementById('vr-catalog-tabs')!;
const catalogGridEl = document.getElementById('vr-catalog-grid')!;
const screenOverlay = document.getElementById('vr-screen-overlay')!;
const screenIframe = document.getElementById('vr-screen-iframe') as HTMLIFrameElement;
const screenTitleEl = document.getElementById('vr-screen-title')!;
const screenOpenPlayerBtn = document.getElementById('btn-screen-open-player') as HTMLButtonElement;
const closeScreenOverlayBtn = document.getElementById('btn-close-screen-overlay') as HTMLButtonElement;
const touchMoveEl = document.getElementById('vr-touch-move')!;
const touchKnobEl = document.getElementById('vr-touch-knob')!;
const fallbackEl = document.getElementById('vr-fallback')!;
const fallbackMsgEl = document.getElementById('vr-fallback-msg') as HTMLElement | null;
const fallbackExitBtn = document.getElementById('btn-fallback-exit') as HTMLButtonElement;
const hintEl = document.getElementById('vr-hint')!;
const ctrlWebWrap = document.getElementById('vr-controller-web-wrap')!;
const ctrlWebIframe = document.getElementById('vr-controller-web') as HTMLIFrameElement;
const ctrlZoomBackdrop = document.getElementById('vr-controller-zoom-backdrop')!;
const ctrlExitZoomBtn = document.getElementById('btn-ctrl-exit-zoom') as HTMLButtonElement;
const ctrlReloadBtn = document.getElementById('btn-ctrl-reload') as HTMLButtonElement;

function setLoadingStep(msg: string) {
  if (loadingSubEl) loadingSubEl.textContent = msg;
}

function showBootError(msg: string) {
  loadingEl.classList.add('hidden');
  if (fallbackMsgEl) fallbackMsgEl.textContent = msg;
  fallbackEl.classList.add('open');
}

function hideLoadingOverlay() {
  loadingEl.classList.add('hidden');
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    promise.then(
      (val) => { window.clearTimeout(timer); resolve(val); },
      (err) => { window.clearTimeout(timer); reject(err); },
    );
  });
}

let toastTimer = 0;
function showToast(msg: string) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 2200);
}

// ── Cinema Runtime State ──
const parentSettings = readParentSettings();
document.documentElement.style.setProperty('--vr-accent', parentSettings.accent);

const state = {
  accent: parentSettings.accent,
  catalog: [] as VRAnimeItem[],
  searchResults: null as VRAnimeItem[] | null,
  activeCategory: 'featured' as CatalogCategory,
  page: 0,
  selectedItem: null as VRAnimeItem | null,
  trailerKey: null as string | null,
  hoveredButtonId: null as string | null,
  hoveredSeatIndex: -1,
  seatedSeatIndex: -1, // -1 means walking
  isZoomed: false,
  zoomTarget: 'none' as 'none' | 'screen' | 'controller',
  lookingAtController: false,
  preZoomSeatIndex: -1,
  preZoomRigPos: new THREE.Vector3(0, 1.04, 8.6),
  preZoomEyeY: EYE_STANDING,
  preZoomYaw: 0,
  preZoomPitch: -0.06,
  lights: 'cinema' as LightingPreset,
  controllerRects: [] as ControllerButtonRect[],
  // Camera/rig target
  targetRigPos: new THREE.Vector3(0, 1.04, 8.6),
  currentRigPos: new THREE.Vector3(0, 1.04, 8.6),
  targetEyeY: EYE_STANDING,
  currentEyeY: EYE_STANDING,
  yaw: 0,
  pitch: -0.06,
  targetYaw: 0,
  targetPitch: -0.06,
  autoLookActive: false,
  // Controller target placement
  targetCtrlPos: new THREE.Vector3(0.85, 0.72, 4.4),
  targetCtrlYaw: 0.2,
  // Screen zoom interpolation
  screenZoomLerp: 0,
  screenDirty: true,
  controllerDirty: true,
  postersDirty: true,
};

const imgCache = new ImageTextureCache();
imgCache.onLoad(() => {
  state.screenDirty = true;
  state.controllerDirty = true;
  state.postersDirty = true;
});

function filteredItems(): VRAnimeItem[] {
  if (state.searchResults) return state.searchResults;
  const byCat = state.catalog.filter((i) => i.category === state.activeCategory);
  if (byCat.length > 0) return byCat;
  if (state.activeCategory === 'continue') return [];
  return state.catalog;
}

function adj3(m: number[]): number[] {
  return [
    m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
    m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
    m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3],
  ];
}

function multmm3(a: number[], b: number[]): number[] {
  const c = new Array<number>(9);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += a[3 * i + k] * b[3 * k + j];
      c[3 * i + j] = s;
    }
  }
  return c;
}

function multmv3(m: number[], v: number[]): number[] {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

function basisToPoints(
  x1: number, y1: number, x2: number, y2: number,
  x3: number, y3: number, x4: number, y4: number,
): number[] {
  const m = [x1, x2, x3, y1, y2, y3, 1, 1, 1];
  const v = multmv3(adj3(m), [x4, y4, 1]);
  return multmm3(m, [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]]);
}

function computeQuadMatrix3d(
  w: number, h: number,
  x1: number, y1: number,
  x2: number, y2: number,
  x3: number, y3: number,
  x4: number, y4: number,
): string | null {
  const s = basisToPoints(0, 0, w, 0, 0, h, w, h);
  const d = basisToPoints(x1, y1, x2, y2, x3, y3, x4, y4);
  const t = multmm3(d, adj3(s));
  const denom = t[8];
  if (!Number.isFinite(denom) || Math.abs(denom) < 1e-6) return null;
  for (let i = 0; i < 9; i++) t[i] /= denom;
  if (t.some((v) => !Number.isFinite(v))) return null;
  return `matrix3d(${t[0]},${t[3]},0,${t[6]},${t[1]},${t[4]},0,${t[7]},0,0,1,0,${t[2]},${t[5]},0,${t[8]})`;
}

let ctrlWebRequested = false;
let ctrlWebLoaded = false;
let lastCtrlTransform = '';
let lastCtrlVisible = false;
let lastCtrlInteractive = false;

ctrlWebIframe.addEventListener('load', () => {
  if (ctrlWebIframe.src && !ctrlWebIframe.src.endsWith('about:blank')) {
    ctrlWebLoaded = true;
  }
});

function ensureControllerWebLoaded() {
  if (ctrlWebRequested) return;
  const target = ctrlWebIframe.dataset['src'] || '/?vr_controller=1';
  ctrlWebRequested = true;
  ctrlWebIframe.src = target;
}

function updateControllerWebOverlay(world: World, room: CinemaRoomRefs) {
  if (world.session || screenOverlay.classList.contains('open') || state.zoomTarget === 'screen') {
    if (lastCtrlVisible || state.zoomTarget === 'screen') {
      ctrlWebWrap.classList.remove('visible', 'zoomed', 'interactive');
      ctrlZoomBackdrop.classList.remove('open');
      lastCtrlVisible = false;
      lastCtrlInteractive = false;
    }
    return;
  }

  if (state.zoomTarget === 'controller') {
    ensureControllerWebLoaded();
    if (!ctrlWebWrap.classList.contains('zoomed')) {
      ctrlWebWrap.classList.add('visible', 'zoomed', 'interactive');
      ctrlZoomBackdrop.classList.add('open');
      lastCtrlVisible = true;
      lastCtrlInteractive = true;
    }
    return;
  }

  if (ctrlWebWrap.classList.contains('zoomed')) {
    ctrlWebWrap.classList.remove('zoomed');
    ctrlZoomBackdrop.classList.remove('open');
    lastCtrlTransform = '';
  }

  // Show the live Larp Anime iframe once it finishes loading so the 3D canvas fallback stays crisp during load
  if (!ctrlWebLoaded) {
    if (lastCtrlVisible) {
      ctrlWebWrap.classList.remove('visible', 'interactive');
      lastCtrlVisible = false;
      lastCtrlInteractive = false;
    }
    return;
  }

  const mesh = room.controllerDisplayMesh;
  mesh.updateWorldMatrix(true, false);
  const cam = world.camera;
  cam.updateMatrixWorld(false);

  // World position & front normal check (hide if camera is behind tablet)
  mesh.getWorldPosition(_vec3A);
  _vec3B.set(0, 0, 1).transformDirection(mesh.matrixWorld).normalize();
  cam.getWorldPosition(_vec3C);
  const toCam = _vec3C.sub(_vec3A);
  const dist = toCam.length();
  if (dist > 10.5 || dist < 0.08 || _vec3B.dot(toCam.normalize()) <= 0.04) {
    if (lastCtrlVisible) {
      ctrlWebWrap.classList.remove('visible', 'interactive');
      lastCtrlVisible = false;
      lastCtrlInteractive = false;
    }
    return;
  }

  const hw = CONTROLLER_DISPLAY_W / 2;
  const hh = CONTROLLER_DISPLAY_H / 2;
  _cornerTL.set(-hw, hh, 0.004).applyMatrix4(mesh.matrixWorld);
  _cornerTR.set(hw, hh, 0.004).applyMatrix4(mesh.matrixWorld);
  _cornerBL.set(-hw, -hh, 0.004).applyMatrix4(mesh.matrixWorld);
  _cornerBR.set(hw, -hh, 0.004).applyMatrix4(mesh.matrixWorld);

  cam.getWorldDirection(_vec3Forward);
  cam.getWorldPosition(_vec3C);
  for (const c of [_cornerTL, _cornerTR, _cornerBL, _cornerBR]) {
    if (_vec3B.subVectors(c, _vec3C).dot(_vec3Forward) <= 0.08) {
      if (lastCtrlVisible) {
        ctrlWebWrap.classList.remove('visible', 'interactive');
        lastCtrlVisible = false;
        lastCtrlInteractive = false;
      }
      return;
    }
  }

  _cornerTL.project(cam);
  _cornerTR.project(cam);
  _cornerBL.project(cam);
  _cornerBR.project(cam);

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const x1 = Math.round((_cornerTL.x * 0.5 + 0.5) * vw * 2) / 2;
  const y1 = Math.round((-_cornerTL.y * 0.5 + 0.5) * vh * 2) / 2;
  const x2 = Math.round((_cornerTR.x * 0.5 + 0.5) * vw * 2) / 2;
  const y2 = Math.round((-_cornerTR.y * 0.5 + 0.5) * vh * 2) / 2;
  const x3 = Math.round((_cornerBL.x * 0.5 + 0.5) * vw * 2) / 2;
  const y3 = Math.round((-_cornerBL.y * 0.5 + 0.5) * vh * 2) / 2;
  const x4 = Math.round((_cornerBR.x * 0.5 + 0.5) * vw * 2) / 2;
  const y4 = Math.round((-_cornerBR.y * 0.5 + 0.5) * vh * 2) / 2;

  const pad = Math.max(vw, vh) * 0.65;
  const xs = [x1, x2, x3, x4];
  const ys = [y1, y2, y3, y4];
  if (
    Math.max(...xs) < -pad || Math.min(...xs) > vw + pad ||
    Math.max(...ys) < -pad || Math.min(...ys) > vh + pad
  ) {
    if (lastCtrlVisible) {
      ctrlWebWrap.classList.remove('visible', 'interactive');
      lastCtrlVisible = false;
      lastCtrlInteractive = false;
    }
    return;
  }

  const m3d = computeQuadMatrix3d(CTRL_WEB_W, CTRL_WEB_H, x1, y1, x2, y2, x3, y3, x4, y4);
  if (!m3d) {
    if (lastCtrlVisible) {
      ctrlWebWrap.classList.remove('visible', 'interactive');
      lastCtrlVisible = false;
      lastCtrlInteractive = false;
    }
    return;
  }

  if (m3d !== lastCtrlTransform) {
    lastCtrlTransform = m3d;
    ctrlWebWrap.style.transform = m3d;
  }
  if (!lastCtrlVisible) {
    ctrlWebWrap.classList.add('visible');
    lastCtrlVisible = true;
  }
  const wantInteractive = state.seatedSeatIndex >= 0;
  if (wantInteractive !== lastCtrlInteractive) {
    ctrlWebWrap.classList.toggle('interactive', wantInteractive);
    lastCtrlInteractive = wantInteractive;
  }
}

function updateHUD() {
  const isSeated = state.seatedSeatIndex >= 0;
  statusLabelEl.textContent = state.zoomTarget === 'controller'
    ? 'Seat Controller'
    : state.zoomTarget === 'screen'
      ? 'Zoomed Screen'
      : isSeated
        ? `Seat ${roomRef?.seatDefs[state.seatedSeatIndex]?.label ?? ''}${state.lookingAtController ? ' · Controller' : ''}`
        : state.lookingAtController
          ? 'Walking · Controller'
          : 'Walking';
  seatToggleBtn.textContent = isSeated ? 'Stand Up' : 'Take Seat';
  zoomToggleBtn.textContent = state.isZoomed ? 'Exit Zoom' : 'Zoom Screen';
  zoomToggleBtn.title = state.isZoomed
    ? 'Exit zoom (F)'
    : state.lookingAtController
      ? 'Zoom into Seat Controller (F)'
      : 'Zoom into cinema screen (F)';
  zoomToggleBtn.classList.toggle('active', state.isZoomed);
  lightsBtn.textContent = `Lights: ${LIGHTING_PRESETS[state.lights].label}`;
  trailerBtn.disabled = !state.trailerKey;
  openPlayerBtn.disabled = !state.selectedItem;
  touchMoveEl.classList.toggle('visible', !isSeated && !state.isZoomed);
  hintEl.classList.toggle('hidden', state.isZoomed);
  if (!state.isZoomed && state.lookingAtController) {
    hintEl.textContent = 'Looking at Seat Controller · Click Zoom Screen (or F) to zoom into Larp Anime';
  } else if (!state.isZoomed) {
    hintEl.textContent = 'WASD move · Drag to look · Click a seat to sit · Look at Seat Controller & Zoom Screen';
  }
}

function renderCatalogDrawer() {
  const list = filteredItems();
  catalogGridEl.innerHTML = '';
  if (list.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'grid-column:1/-1;padding:28px 0;text-align:center;color:#9ca3af;font-size:12px;';
    empty.textContent = state.activeCategory === 'continue'
      ? 'No Continue Watching titles found yet. Switch to Featured or search above.'
      : 'No anime titles matched your search.';
    catalogGridEl.appendChild(empty);
    return;
  }

  for (const item of list.slice(0, 30)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `vr-card${state.selectedItem?.id === item.id ? ' selected' : ''}`;
    const img = document.createElement('img');
    img.className = 'vr-card-img';
    img.referrerPolicy = 'no-referrer';
    img.alt = item.title;
    img.src = item.backdropUrl || item.posterUrl || '';
    img.onerror = () => { img.style.visibility = 'hidden'; };

    const body = document.createElement('div');
    body.className = 'vr-card-body';
    const title = document.createElement('div');
    title.className = 'vr-card-title';
    title.textContent = item.title;
    const meta = document.createElement('div');
    meta.className = 'vr-card-meta';
    meta.textContent = [item.mediaType === 'movie' ? 'Film' : 'Series', item.year, item.rating].filter(Boolean).join(' · ');
    body.appendChild(title);
    body.appendChild(meta);
    btn.appendChild(img);
    btn.appendChild(body);
    btn.onclick = () => {
      void selectAnime(item);
      catalogDrawer.classList.remove('open');
    };
    catalogGridEl.appendChild(btn);
  }
}

let roomRef: CinemaRoomRefs | null = null;
let worldRef: World | null = null;

function positionControllerNextToSeat(seatIdx: number) {
  if (!roomRef) return;
  const seat = roomRef.seatDefs[seatIdx];
  if (!seat) return;
  // Place controller to the right of the seat, angled gently toward the viewer
  const rightX = Math.cos(seat.yaw);
  const rightZ = -Math.sin(seat.yaw);
  const fwdX = -Math.sin(seat.yaw);
  const fwdZ = -Math.cos(seat.yaw);

  state.targetCtrlPos.set(
    seat.x + rightX * 0.86 + fwdX * 0.52,
    seat.floorY,
    seat.z + rightZ * 0.86 + fwdZ * 0.52,
  );
  state.targetCtrlYaw = seat.yaw - 0.34;
}

function sitInSeat(seatIdx: number) {
  if (!roomRef) return;
  const seat = roomRef.seatDefs[seatIdx];
  if (!seat) return;
  state.seatedSeatIndex = seatIdx;
  state.isZoomed = false;
  state.zoomTarget = 'none';
  state.targetRigPos.set(seat.x, seat.floorY, seat.z);
  state.targetEyeY = EYE_SEATED;

  // Aim gently toward the cinema screen ahead
  const dx = SCREEN_POS_NORMAL.x - seat.x;
  const dz = SCREEN_POS_NORMAL.z - seat.z;
  state.targetYaw = Math.atan2(-dx, -dz);
  state.targetPitch = 0.08;
  state.autoLookActive = true;

  positionControllerNextToSeat(seatIdx);
  state.controllerDirty = true;
  updateHUD();
  showToast(`Seated in ${seat.label} — turn right for the Larp Anime seat controller`);
}

function standUp() {
  if (!roomRef) return;
  const prevSeat = state.seatedSeatIndex >= 0 ? roomRef.seatDefs[state.seatedSeatIndex] : null;
  state.seatedSeatIndex = -1;
  state.isZoomed = false;
  state.zoomTarget = 'none';
  if (prevSeat) {
    // Step slightly out into the aisle so you never clip inside the chair
    const aisleX = prevSeat.x > 0 ? 0.95 : -0.95;
    state.targetRigPos.set(aisleX, roomRef.floorHeightAt(aisleX, prevSeat.z), prevSeat.z);
  }
  state.targetEyeY = EYE_STANDING;
  state.autoLookActive = false;
  state.controllerDirty = true;
  updateHUD();
  showToast('Standing — use WASD or walk to pick any seat');
}

function isLookingAtController(): boolean {
  if (!roomRef || !worldRef) return false;
  const mesh = roomRef.controllerDisplayMesh;
  mesh.updateWorldMatrix(true, false);

  // Camera world position and forward direction from current look angles
  _vec3A.set(state.currentRigPos.x, state.currentRigPos.y + state.currentEyeY, state.currentRigPos.z);
  _euler.set(state.pitch, state.yaw, 0, 'YXZ');
  _vec3Forward.set(0, 0, -1).applyEuler(_euler).normalize();

  // Direct center-screen raycast against controller display
  _lookRaycaster.set(_vec3A, _vec3Forward);
  if (_lookRaycaster.intersectObject(mesh, false).length > 0) {
    return true;
  }

  // Cone comparison between seat controller vs giant cinema screen
  mesh.getWorldPosition(_vec3B);
  const toCtrl = _vec3C.subVectors(_vec3B, _vec3A);
  const distCtrl = toCtrl.length();
  toCtrl.normalize();
  const dotCtrl = _vec3Forward.dot(toCtrl);

  const toScreen = _vec3B.subVectors(SCREEN_POS_NORMAL, _vec3A).normalize();
  const dotScreen = _vec3Forward.dot(toScreen);

  if (dotCtrl > 0.86 && dotCtrl > dotScreen) return true;
  if (distCtrl < 4.5 && dotCtrl > 0.72 && dotCtrl > dotScreen + 0.04) return true;
  return false;
}

function zoomOntoController() {
  if (!roomRef) return;
  state.preZoomSeatIndex = state.seatedSeatIndex;
  state.preZoomRigPos.copy(state.targetRigPos);
  state.preZoomEyeY = state.targetEyeY;
  state.preZoomYaw = state.yaw;
  state.preZoomPitch = state.pitch;

  state.zoomTarget = 'controller';
  state.isZoomed = true;
  catalogDrawer.classList.remove('open');

  // Smoothly glide camera in front of the seat controller tablet facing its display normal
  const mesh = roomRef.controllerDisplayMesh;
  mesh.updateWorldMatrix(true, false);
  mesh.getWorldPosition(_vec3A);
  _vec3B.set(0, 0, 1).transformDirection(mesh.matrixWorld).normalize();
  const camTarget = _vec3C.copy(_vec3A).addScaledVector(_vec3B, 0.92);
  state.targetRigPos.set(camTarget.x, state.currentRigPos.y, camTarget.z);
  state.targetEyeY = camTarget.y - state.currentRigPos.y;
  const lookDir = _vec3B.negate();
  state.targetYaw = Math.atan2(-lookDir.x, -lookDir.z);
  state.targetPitch = Math.asin(THREE.MathUtils.clamp(lookDir.y, -0.95, 0.95));
  state.autoLookActive = true;

  if (worldRef) updateControllerWebOverlay(worldRef, roomRef);
  updateHUD();
  showToast('Zoomed on Seat Controller — press Esc or F to step back');
}

function toggleZoom() {
  if (!roomRef) return;

  if (state.isZoomed) {
    state.zoomTarget = 'none';
    state.isZoomed = false;
    if (state.preZoomSeatIndex >= 0 && roomRef.seatDefs[state.preZoomSeatIndex]) {
      const seat = roomRef.seatDefs[state.preZoomSeatIndex];
      state.seatedSeatIndex = seat.index;
      state.targetRigPos.set(seat.x, seat.floorY, seat.z);
      state.targetEyeY = EYE_SEATED;
      state.targetYaw = state.preZoomYaw;
      state.targetPitch = state.preZoomPitch;
      state.autoLookActive = true;
    } else {
      state.targetRigPos.copy(state.preZoomRigPos);
      state.targetEyeY = state.preZoomEyeY;
      state.targetYaw = state.preZoomYaw;
      state.targetPitch = state.preZoomPitch;
      state.autoLookActive = true;
    }
    state.screenDirty = true;
    state.controllerDirty = true;
    if (worldRef) updateControllerWebOverlay(worldRef, roomRef);
    updateHUD();
    return;
  }

  // If the user is looking at the seat controller, zoom straight onto the seat controller!
  if (isLookingAtController()) {
    zoomOntoController();
    return;
  }

  // Save current state before zooming into the big cinema screen
  state.preZoomSeatIndex = state.seatedSeatIndex;
  state.preZoomRigPos.copy(state.targetRigPos);
  state.preZoomEyeY = state.targetEyeY;
  state.preZoomYaw = state.yaw;
  state.preZoomPitch = state.pitch;

  if (state.seatedSeatIndex < 0) {
    const bestSeat = roomRef.seatDefs.find((s) => s.label === 'B2') ?? roomRef.seatDefs[0];
    state.seatedSeatIndex = bestSeat.index;
    state.preZoomSeatIndex = bestSeat.index;
    state.preZoomRigPos.set(bestSeat.x, bestSeat.floorY, bestSeat.z);
    state.preZoomEyeY = EYE_SEATED;
    positionControllerNextToSeat(bestSeat.index);
  }
  state.zoomTarget = 'screen';
  state.isZoomed = true;
  state.targetRigPos.set(0, 0.42, -0.55);
  state.targetEyeY = 2.65;
  state.targetYaw = 0;
  state.targetPitch = 0.09;
  state.autoLookActive = true;
  state.screenDirty = true;
  state.controllerDirty = true;
  if (worldRef) updateControllerWebOverlay(worldRef, roomRef);
  updateHUD();
}

function cycleLights() {
  const order: LightingPreset[] = ['cinema', 'dim', 'house'];
  const idx = (order.indexOf(state.lights) + 1) % order.length;
  state.lights = order[idx];
  state.controllerDirty = true;
  updateHUD();
  showToast(`Theater lights: ${LIGHTING_PRESETS[state.lights].label}`);
}

async function selectAnime(item: VRAnimeItem) {
  state.selectedItem = item;
  state.trailerKey = item.trailerKey ?? null;
  state.screenDirty = true;
  state.controllerDirty = true;
  updateHUD();
  renderCatalogDrawer();
  showToast(`Now showing: ${item.title}`);

  const key = await fetchTrailerKey(item);
  if (state.selectedItem?.id === item.id) {
    state.trailerKey = key;
    state.screenDirty = true;
    state.controllerDirty = true;
    updateHUD();
  }
}

function openTrailerFullscreen() {
  if (!state.selectedItem || !state.trailerKey) {
    showToast('No official trailer available for this title');
    return;
  }
  screenTitleEl.textContent = `${state.selectedItem.title} — Trailer`;
  screenIframe.src = `https://www.youtube.com/embed/${encodeURIComponent(state.trailerKey)}?autoplay=1&rel=0&modestbranding=1`;
  screenOverlay.classList.add('open');
}

function closeTrailerFullscreen() {
  screenOverlay.classList.remove('open');
  screenIframe.src = 'about:blank';
}

function openInMainPlayer() {
  const item = state.selectedItem;
  if (!item) return;
  const payload = {
    type: 'VR_CINEMA_OPEN_PLAYER',
    mediaType: item.mediaType,
    id: item.tmdbId || item.id.split(':')[1] || '',
    season: item.season || 1,
    episode: item.episode || 1,
    title: item.title,
  };
  if (window.parent && window.parent !== window) {
    window.parent.postMessage(payload, window.location.origin);
    return;
  }
  const qs = `?type=${encodeURIComponent(payload.mediaType)}&id=${encodeURIComponent(payload.id)}&tmdb_id=${encodeURIComponent(payload.id)}&s=${payload.season}&e=${payload.episode}`;
  window.location.href = `player.html${qs}`;
}

function handleControllerAction(rect: ControllerButtonRect) {
  switch (rect.action) {
    case 'tab':
      if (rect.value) {
        state.activeCategory = rect.value as CatalogCategory;
        state.searchResults = null;
        state.page = 0;
        state.controllerDirty = true;
        renderCatalogDrawer();
        // Sync active tab pill in DOM drawer
        catalogTabsEl.querySelectorAll('.vr-tab').forEach((el) => {
          el.classList.toggle('active', (el as HTMLElement).dataset['cat'] === state.activeCategory);
        });
      }
      break;
    case 'prev':
      if (state.page > 0) {
        state.page--;
        state.controllerDirty = true;
      }
      break;
    case 'next': {
      const totalPages = Math.max(1, Math.ceil(filteredItems().length / 6));
      if (state.page < totalPages - 1) {
        state.page++;
        state.controllerDirty = true;
      }
      break;
    }
    case 'select': {
      const item = filteredItems().find((x) => x.id === rect.value);
      if (item) void selectAnime(item);
      break;
    }
    case 'zoom':
      toggleZoom();
      break;
    case 'trailer':
      openTrailerFullscreen();
      break;
    case 'player':
      openInMainPlayer();
      break;
    case 'lights':
      cycleLights();
      break;
    case 'stand':
      if (state.seatedSeatIndex >= 0) standUp();
      else {
        const best = roomRef?.seatDefs.find((s) => s.label === 'B3') ?? roomRef?.seatDefs[0];
        if (best) sitInSeat(best.index);
      }
      break;
  }
}

function hitTestControllerUV(uv: THREE.Vector2): ControllerButtonRect | null {
  const px = uv.x * 1024;
  const py = (1 - uv.y) * 680;
  for (const r of state.controllerRects) {
    if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
      return r;
    }
  }
  return null;
}

// ── Wire DOM Events ──
exitBtn.onclick = exitCinema;
fallbackExitBtn.onclick = exitCinema;

dockToggleBtn.onclick = () => {
  const collapsed = dockWrapEl.classList.toggle('collapsed');
  dockToggleBtn.setAttribute('aria-expanded', String(!collapsed));
  dockToggleLabel.textContent = collapsed ? '▴ Show Controls' : '▾ Hide Controls';
};

seatToggleBtn.onclick = () => {
  if (state.seatedSeatIndex >= 0) standUp();
  else {
    const best = roomRef?.seatDefs.find((s) => s.label === 'B3') ?? roomRef?.seatDefs[0];
    if (best) sitInSeat(best.index);
  }
};

catalogToggleBtn.onclick = () => {
  const open = catalogDrawer.classList.toggle('open');
  if (open) renderCatalogDrawer();
};
closeCatalogBtn.onclick = () => catalogDrawer.classList.remove('open');

zoomToggleBtn.onclick = toggleZoom;
ctrlExitZoomBtn.onclick = () => {
  if (state.zoomTarget === 'controller') toggleZoom();
};
ctrlZoomBackdrop.onclick = () => {
  if (state.zoomTarget === 'controller') toggleZoom();
};
ctrlReloadBtn.onclick = () => {
  ctrlWebLoaded = false;
  ctrlWebRequested = true;
  ctrlWebIframe.src = '/?vr_controller=1';
};
trailerBtn.onclick = openTrailerFullscreen;
openPlayerBtn.onclick = openInMainPlayer;
screenOpenPlayerBtn.onclick = openInMainPlayer;
closeScreenOverlayBtn.onclick = closeTrailerFullscreen;
lightsBtn.onclick = cycleLights;

catalogTabsEl.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest('.vr-tab') as HTMLElement | null;
  if (!btn) return;
  const cat = btn.dataset['cat'] as CatalogCategory | undefined;
  if (!cat) return;
  state.activeCategory = cat;
  state.searchResults = null;
  searchInput.value = '';
  state.page = 0;
  catalogTabsEl.querySelectorAll('.vr-tab').forEach((el) => el.classList.toggle('active', el === btn));
  state.controllerDirty = true;
  renderCatalogDrawer();
});

let searchTimer = 0;
searchInput.addEventListener('input', () => {
  const q = searchInput.value.trim();
  window.clearTimeout(searchTimer);
  if (!q) {
    state.searchResults = null;
    state.page = 0;
    state.controllerDirty = true;
    renderCatalogDrawer();
    return;
  }
  searchTimer = window.setTimeout(async () => {
    const res = await searchAnimeCatalog(q);
    state.searchResults = res;
    state.page = 0;
    state.controllerDirty = true;
    renderCatalogDrawer();
  }, 320);
});

// Listen for messages from parent Larp Anime window & Seat Controller iframe
window.addEventListener('message', (e) => {
  if (e.origin !== window.location.origin) return;
  const data = e.data as Record<string, unknown> | null;
  if (!data || typeof data !== 'object') return;
  if (data['type'] === 'VR_CINEMA_INIT_DATA') {
    if (typeof data['accent'] === 'string' && /^#[0-9a-f]{3,8}$/i.test(data['accent'])) {
      state.accent = data['accent'];
      document.documentElement.style.setProperty('--vr-accent', state.accent);
      roomRef?.setAccentColor(state.accent);
      state.screenDirty = true;
      state.controllerDirty = true;
      state.postersDirty = true;
    }
    if (Array.isArray(data['heroShows']) && data['heroShows'].length > 0) {
      state.catalog = mergeParentHeroShows(state.catalog, data['heroShows']);
      state.controllerDirty = true;
      state.postersDirty = true;
      if (!state.selectedItem && state.catalog[0]) {
        void selectAnime(state.catalog[0]);
      }
      renderCatalogDrawer();
    }
  } else if (data['type'] === 'VR_CONTROLLER_SELECT_ANIME' && data['item'] && typeof data['item'] === 'object') {
    const raw = data['item'] as Record<string, unknown>;
    const mediaType: 'tv' | 'movie' = raw['mediaType'] === 'movie' ? 'movie' : 'tv';
    const tmdbId = String(raw['tmdbId'] || raw['id'] || '');
    const title = String(raw['title'] || 'Untitled Anime');
    const mapped: VRAnimeItem = {
      id: `${mediaType}:${tmdbId}`,
      tmdbId,
      mediaType,
      title,
      overview: String(raw['overview'] || ''),
      backdropUrl: String(raw['backdropUrl'] || ''),
      posterUrl: String(raw['posterUrl'] || ''),
      year: String(raw['year'] || ''),
      rating: String(raw['rating'] || ''),
      category: 'featured',
      season: Number(raw['season'] || 1),
      episode: Number(raw['episode'] || 1),
    };
    void selectAnime(mapped);
  } else if (data['type'] === 'VR_CONTROLLER_OPEN_PLAYER') {
    const payload = {
      type: 'VR_CINEMA_OPEN_PLAYER',
      mediaType: data['mediaType'] === 'movie' ? 'movie' : 'tv',
      id: String(data['id'] || ''),
      season: Number(data['season'] || 1),
      episode: Number(data['episode'] || 1),
      title: String(data['title'] || ''),
    };
    if (window.parent && window.parent !== window) {
      window.parent.postMessage(payload, window.location.origin);
    } else {
      const qs = `?type=${encodeURIComponent(payload.mediaType)}&id=${encodeURIComponent(payload.id)}&tmdb_id=${encodeURIComponent(payload.id)}&s=${payload.season}&e=${payload.episode}`;
      window.location.href = `player.html${qs}`;
    }
  }
});

// ── Keyboard Walking & Shortcuts ──
const keys = new Set<string>();
window.addEventListener('keydown', (e) => {
  if (document.activeElement === searchInput) {
    if (e.key === 'Escape') catalogDrawer.classList.remove('open');
    return;
  }
  keys.add(e.code);
  if (e.code === 'KeyF') toggleZoom();
  else if (e.code === 'KeyH') dockToggleBtn.click();
  else if (e.code === 'KeyE') {
    if (state.seatedSeatIndex >= 0) standUp();
  } else if (e.code === 'Escape') {
    if (screenOverlay.classList.contains('open')) closeTrailerFullscreen();
    else if (catalogDrawer.classList.contains('open')) catalogDrawer.classList.remove('open');
    else if (state.isZoomed) toggleZoom();
    else exitCinema();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

// Mobile touch walk joystick
let touchMoveVec = { x: 0, y: 0 };
let touchJoyId: number | null = null;
touchMoveEl.addEventListener('pointerdown', (e) => {
  touchJoyId = e.pointerId;
  touchMoveEl.setPointerCapture(e.pointerId);
});
touchMoveEl.addEventListener('pointermove', (e) => {
  if (touchJoyId !== e.pointerId) return;
  const rect = touchMoveEl.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const dx = THREE.MathUtils.clamp((e.clientX - cx) / 36, -1, 1);
  const dy = THREE.MathUtils.clamp((e.clientY - cy) / 36, -1, 1);
  touchMoveVec = { x: dx, y: dy };
  touchKnobEl.style.transform = `translate(${dx * 22}px, ${dy * 22}px)`;
});
const resetJoy = () => {
  touchJoyId = null;
  touchMoveVec = { x: 0, y: 0 };
  touchKnobEl.style.transform = 'translate(0, 0)';
};
touchMoveEl.addEventListener('pointerup', resetJoy);
touchMoveEl.addEventListener('pointercancel', resetJoy);

// ── Boot Meta Immersive Web SDK World ──
async function bootVRCinema() {
  const isSoftwareGl = detectSoftwareWebGL();

  // Check if WebGL2 is available at all
  try {
    const probe = document.createElement('canvas');
    if (!probe.getContext('webgl2') && !probe.getContext('webgl')) {
      loadingEl.classList.add('hidden');
      fallbackEl.classList.add('open');
      return;
    }
  } catch {
    loadingEl.classList.add('hidden');
    fallbackEl.classList.add('open');
    return;
  }

  setLoadingStep('Starting Meta Immersive Web SDK…');

  let world: World;
  try {
    world = await withTimeout(
      World.create(stageEl, {
        xr: {
          sessionMode: SessionMode.ImmersiveVR,
          offer: 'none',
          features: { handTracking: true },
        },
        features: {
          locomotion: {
            useWorker: false,
            initialPlayerPosition: [0, 1.04, 8.6],
            comfortAssistLevel: 0.4,
            turningMethod: TurningMethod.SnapTurn,
            enableJumping: false,
            browserControls: false,
          },
          spatialUI: false,
        },
        render: {
          fov: 62,
          near: 0.1,
          far: 120,
          camera: {
            position: [0, EYE_STANDING, 0],
          },
        },
      }),
      12000,
      'Meta Immersive Web SDK initialization',
    );
  } catch (err) {
    console.error('IWSDK World.create failed:', err);
    const reason = err instanceof Error ? err.message : String(err);
    showBootError(`Could not start the VR Cinema (${reason}). Try reloading or opening in a WebGL2-enabled browser.`);
    return;
  }

  worldRef = world;

  let room: CinemaRoomRefs;
  const seatEntityMap = new Map<number, ReturnType<World['createTransformEntity']>>();
  let controllerEntity: ReturnType<World['createTransformEntity']>;
  const renderer = world.renderer;

  try {
    setLoadingStep('Building cinema room…');

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Handle WebGL context loss gracefully
    renderer.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      showToast('Graphics context paused — restoring…');
    });
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      state.screenDirty = true;
      state.controllerDirty = true;
      state.postersDirty = true;
      showToast('Graphics context restored');
    });

    // Scene atmosphere (skip synchronous PMREMGenerator so VR Cinema opens instantly)
    world.scene.background = new THREE.Color(0x07070c);
    world.scene.fog = new THREE.FogExp2(0x07070c, 0.022);

    // Build composite 3D cinema room
    room = buildCinemaRoom(renderer, state.accent);
    roomRef = room;

    // Preserve exact parent-child hierarchy when registering IWSDK transform entities
    const roomEntity = world.createTransformEntity(room.root);

    // Mark walkable floors/risers as IWSDK LocomotionEnvironment for VR headsets
    for (const mesh of room.walkableMeshes) {
      const ent = world.createTransformEntity(mesh as THREE.Object3D, { parent: roomEntity });
      ent.addComponent(LocomotionEnvironment);
    }

    // Register interactive seats & controller display with IWSDK RayInteractable
    for (const sg of room.seatGroups) {
      const seatEnt = world.createTransformEntity(sg.group, { parent: roomEntity });
      const hitEnt = world.createTransformEntity(sg.hitMesh, { parent: seatEnt });
      hitEnt.addComponent(RayInteractable);
      seatEntityMap.set(sg.def.index, hitEnt);
    }
    const ctrlEnt = world.createTransformEntity(room.controllerGroup, { parent: roomEntity });
    const deckEnt = world.createTransformEntity(room.controllerDeckGroup, { parent: ctrlEnt });
    controllerEntity = world.createTransformEntity(room.controllerDisplayMesh, { parent: deckEnt });
    controllerEntity.addComponent(RayInteractable);

    // Draw initial screen, controller & poster wall canvases right away
    drawMainScreenCanvas(room.screenCanvas, null, imgCache, state.accent, false, false);
    room.screenTexture.needsUpdate = true;
    state.screenDirty = false;
    state.controllerRects = drawControllerCanvas(
      room.controllerCanvas,
      {
        items: filteredItems(),
        activeCategory: state.activeCategory,
        page: state.page,
        selectedId: null,
        hoveredButtonId: null,
        isSeated: false,
        isZoomed: false,
        hasTrailer: false,
        lights: state.lights,
        accent: state.accent,
      },
      imgCache,
    );
    room.controllerTexture.needsUpdate = true;
    state.controllerDirty = false;
    room.updatePosterWall(state.catalog, imgCache, state.accent);
    state.postersDirty = false;

    // Initial rig placement at back walkway facing the big curved screen
    world.player.position.copy(state.currentRigPos);
    world.camera.position.set(0, state.currentEyeY, 0);
    positionControllerNextToSeat((room.seatDefs.find((s) => s.label === 'B3') ?? room.seatDefs[0]).index);
    room.controllerGroup.position.copy(state.targetCtrlPos);
    room.controllerGroup.rotation.y = state.targetCtrlYaw;
  } catch (err) {
    console.error('VR Cinema scene setup failed:', err);
    const reason = err instanceof Error ? err.message : String(err);
    showBootError(`Failed to build the 3D theater (${reason}).`);
    return;
  }

  // Probe WebXR support asynchronously without blocking the loading screen
  let xrSupported = false;
  enterXrLabel.textContent = 'Enter VR';
  enterXrBtn.onclick = () => {
    if (!xrSupported) {
      showToast('Open in Meta Quest Browser or a WebXR headset to enter immersive VR');
      return;
    }
    try {
      world.launchXR({ sessionMode: SessionMode.ImmersiveVR });
    } catch {
      showToast('Could not start WebXR session');
    }
  };
  if ('xr' in navigator && navigator.xr) {
    withTimeout(navigator.xr.isSessionSupported('immersive-vr'), 2500, 'WebXR check')
      .then((ok) => {
        xrSupported = ok;
        enterXrLabel.textContent = ok ? 'Enter VR' : 'VR Ready';
      })
      .catch(() => {
        xrSupported = false;
        enterXrLabel.textContent = 'VR Ready';
      });
  } else {
    enterXrLabel.textContent = 'VR Ready';
  }

  // Desktop & touch raycasting (for click-to-seat & controller deck interaction)
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  const hitTargets = [room.controllerDisplayMesh, ...room.seatGroups.map((s) => s.hitMesh)];

  let isDragging = false;
  let dragMoved = false;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let lastHoverCheck = 0;

  const updatePointerNdc = (ev: PointerEvent) => {
    const rect = renderer.domElement.getBoundingClientRect();
    pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
  };

  renderer.domElement.addEventListener('pointerdown', (ev) => {
    if (world.session) return;
    isDragging = true;
    dragMoved = false;
    lastPointerX = ev.clientX;
    lastPointerY = ev.clientY;
  });

  renderer.domElement.addEventListener('pointermove', (ev) => {
    if (world.session) return;
    if (isDragging) {
      const dx = ev.clientX - lastPointerX;
      const dy = ev.clientY - lastPointerY;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragMoved = true;
      lastPointerX = ev.clientX;
      lastPointerY = ev.clientY;
      state.autoLookActive = false;
      state.yaw -= dx * 0.0042;
      state.pitch = THREE.MathUtils.clamp(state.pitch - dy * 0.0036, -0.78, 0.78);
      state.targetYaw = state.yaw;
      state.targetPitch = state.pitch;
      return;
    }

    // Throttled hover raycast (~20 Hz)
    const now = performance.now();
    if (now - lastHoverCheck < 50) return;
    lastHoverCheck = now;

    updatePointerNdc(ev);
    raycaster.setFromCamera(pointerNdc, world.camera);
    const hits = raycaster.intersectObjects(hitTargets, false);
    if (hits.length > 0) {
      const hit = hits[0];
      if (hit.object.userData['isControllerScreen'] && hit.uv) {
        const btn = hitTestControllerUV(hit.uv);
        const nextId = btn?.id ?? null;
        if (nextId !== state.hoveredButtonId) {
          state.hoveredButtonId = nextId;
          state.controllerDirty = true;
        }
        state.hoveredSeatIndex = -1;
        renderer.domElement.style.cursor = nextId ? 'pointer' : 'grab';
      } else if (typeof hit.object.userData['seatIndex'] === 'number') {
        state.hoveredSeatIndex = hit.object.userData['seatIndex'] as number;
        if (state.hoveredButtonId !== null) {
          state.hoveredButtonId = null;
          state.controllerDirty = true;
        }
        renderer.domElement.style.cursor = 'pointer';
      }
    } else {
      state.hoveredSeatIndex = -1;
      if (state.hoveredButtonId !== null) {
        state.hoveredButtonId = null;
        state.controllerDirty = true;
      }
      renderer.domElement.style.cursor = 'grab';
    }
  });

  renderer.domElement.addEventListener('pointerup', (ev) => {
    if (world.session) return;
    const wasClick = isDragging && !dragMoved;
    isDragging = false;
    if (!wasClick) return;

    updatePointerNdc(ev);
    raycaster.setFromCamera(pointerNdc, world.camera);
    const hits = raycaster.intersectObjects(hitTargets, false);
    if (hits.length === 0) return;
    const hit = hits[0];
    if (hit.object.userData['isControllerScreen']) {
      if (state.seatedSeatIndex < 0 && roomRef) {
        const best = roomRef.seatDefs.find((s) => s.label === 'B3') ?? roomRef.seatDefs[0];
        if (best) sitInSeat(best.index);
        return;
      }
      if (hit.uv) {
        const btn = hitTestControllerUV(hit.uv);
        if (btn) handleControllerAction(btn);
      }
    } else if (typeof hit.object.userData['seatIndex'] === 'number') {
      sitInSeat(hit.object.userData['seatIndex'] as number);
    }
  });

  let controllerWasPressed = false;
  // WebXR Controller Trigger Raycast (Meta Quest right/left controller select)
  world.onXRFrame((_frame, _delta, _time) => {
    // Sync hovered state from IWSDK RayInteractable pressed tags
    for (const [seatIdx, ent] of seatEntityMap.entries()) {
      if (ent.hasComponent(Pressed) && state.seatedSeatIndex !== seatIdx) {
        sitInSeat(seatIdx);
      }
    }
    const isPressedNow = controllerEntity.hasComponent(Pressed);
    if (isPressedNow && !controllerWasPressed) {
      const rightRay = world.player.raySpaces.right;
      rightRay.updateMatrixWorld(true);
      const rayMatrix = rightRay.matrixWorld as unknown as THREE.Matrix4;
      _vec3A.setFromMatrixPosition(rayMatrix);
      _mat4.extractRotation(rayMatrix);
      _vec3B.set(0, 0, -1).applyMatrix4(_mat4).normalize();
      raycaster.set(_vec3A, _vec3B);
      const hits = raycaster.intersectObject(room.controllerDisplayMesh, false);
      if (hits.length > 0 && hits[0].uv) {
        const btn = hitTestControllerUV(hits[0].uv);
        if (btn) handleControllerAction(btn);
      }
    }
    controllerWasPressed = isPressedNow;
  });

  // Custom IWSDK ECS System driving smooth damping, lighting, textures & dust motes
  let prevSeatHover = -1;
  let elapsed = 0;

  class CinemaSystem extends createSystem({}) {
    update(delta: number) {
      const dt = Math.min(delta, 0.05);
      elapsed += dt;

      // 1. Desktop keyboard/touch walking
      if (!world.session) {
        let moveZ = 0;
        let moveX = 0;
        if (keys.has('KeyW') || keys.has('ArrowUp')) moveZ -= 1;
        if (keys.has('KeyS') || keys.has('ArrowDown')) moveZ += 1;
        if (keys.has('KeyA') || keys.has('ArrowLeft')) moveX -= 1;
        if (keys.has('KeyD') || keys.has('ArrowRight')) moveX += 1;
        moveX += touchMoveVec.x;
        moveZ += touchMoveVec.y;

        if (Math.abs(moveX) > 0.05 || Math.abs(moveZ) > 0.05) {
          if (state.seatedSeatIndex >= 0 || state.isZoomed) {
            state.seatedSeatIndex = -1;
            state.isZoomed = false;
            state.targetEyeY = EYE_STANDING;
            state.autoLookActive = false;
            updateHUD();
          }
          _vec3Forward.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
          _vec3Right.crossVectors(_vec3Forward, _up).normalize();
          const walkSpeed = 3.8 * dt;
          state.targetRigPos.addScaledVector(_vec3Forward, -moveZ * walkSpeed);
          state.targetRigPos.addScaledVector(_vec3Right, moveX * walkSpeed);
          // Clamp inside cinema walls
          state.targetRigPos.x = THREE.MathUtils.clamp(state.targetRigPos.x, -7.8, 7.8);
          state.targetRigPos.z = THREE.MathUtils.clamp(state.targetRigPos.z, -6.2, 9.1);
          state.targetRigPos.y = room.floorHeightAt(state.targetRigPos.x, state.targetRigPos.z);
        }

        // Smooth rig + camera damping
        state.currentRigPos.x = THREE.MathUtils.damp(state.currentRigPos.x, state.targetRigPos.x, 7.5, dt);
        state.currentRigPos.y = THREE.MathUtils.damp(state.currentRigPos.y, state.targetRigPos.y, 7.5, dt);
        state.currentRigPos.z = THREE.MathUtils.damp(state.currentRigPos.z, state.targetRigPos.z, 7.5, dt);
        state.currentEyeY = THREE.MathUtils.damp(state.currentEyeY, state.targetEyeY, 7.0, dt);

        world.player.position.copy(state.currentRigPos);
        world.camera.position.set(0, state.currentEyeY, 0);

        if (state.autoLookActive) {
          state.yaw = THREE.MathUtils.damp(state.yaw, state.targetYaw, 6.5, dt);
          state.pitch = THREE.MathUtils.damp(state.pitch, state.targetPitch, 6.5, dt);
          if (Math.abs(state.yaw - state.targetYaw) < 0.004 && Math.abs(state.pitch - state.targetPitch) < 0.004) {
            state.autoLookActive = false;
          }
        }
        _euler.set(state.pitch, state.yaw, 0, 'YXZ');
        world.camera.quaternion.setFromEuler(_euler);
      }

      // 2. Smooth side controller console glide next to active seat
      room.controllerGroup.position.x = THREE.MathUtils.damp(room.controllerGroup.position.x, state.targetCtrlPos.x, 6.2, dt);
      room.controllerGroup.position.y = THREE.MathUtils.damp(room.controllerGroup.position.y, state.targetCtrlPos.y, 6.2, dt);
      room.controllerGroup.position.z = THREE.MathUtils.damp(room.controllerGroup.position.z, state.targetCtrlPos.z, 6.2, dt);
      room.controllerGroup.rotation.y = THREE.MathUtils.damp(room.controllerGroup.rotation.y, state.targetCtrlYaw, 6.2, dt);

      // 3. Smooth screen zoom / expansion (only when zoomed onto the big screen)
      state.screenZoomLerp = THREE.MathUtils.damp(state.screenZoomLerp, state.zoomTarget === 'screen' ? 1 : 0, 5.5, dt);
      room.screenGroup.position.lerpVectors(SCREEN_POS_NORMAL, SCREEN_POS_ZOOMED, state.screenZoomLerp);
      const sScale = THREE.MathUtils.lerp(1, 1.18, state.screenZoomLerp);
      room.screenGroup.scale.setScalar(sScale);

      // 3b. Throttled check (~10Hz) for whether user is looking at the seat controller
      if (Math.floor(elapsed * 10) !== Math.floor((elapsed - dt) * 10)) {
        const nowLookingAtCtrl = !world.session && !state.isZoomed && isLookingAtController();
        if (nowLookingAtCtrl !== state.lookingAtController) {
          state.lookingAtController = nowLookingAtCtrl;
          updateHUD();
        }
      }
      const targetAccentGlow = state.zoomTarget === 'controller' || state.lookingAtController ? 1.85 : 0.95;
      room.controllerAccentMat.emissiveIntensity = THREE.MathUtils.damp(
        room.controllerAccentMat.emissiveIntensity,
        targetAccentGlow,
        8,
        dt,
      );
      updateControllerWebOverlay(world, room);

      // 4. Theater lighting dimmer preset interpolation
      const targetL = LIGHTING_PRESETS[state.lights];
      const dimFactor = state.zoomTarget === 'screen' ? 0.35 : 1;
      for (const pl of room.sconceLights) {
        pl.intensity = THREE.MathUtils.damp(pl.intensity, targetL.sconce * dimFactor, 4.5, dt);
      }
      for (const bm of room.sconceBulbMats) {
        bm.emissiveIntensity = THREE.MathUtils.damp(bm.emissiveIntensity, targetL.bulb * dimFactor, 4.5, dt);
      }
      room.ceilingLight.intensity = THREE.MathUtils.damp(room.ceilingLight.intensity, targetL.ceiling * dimFactor, 4.5, dt);
      room.hemiLight.intensity = THREE.MathUtils.damp(room.hemiLight.intensity, targetL.hemi * dimFactor, 4.5, dt);
      (room.beamMesh.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.damp(
        (room.beamMesh.material as THREE.MeshBasicMaterial).opacity,
        targetL.beam,
        4.0,
        dt,
      );

      // 5. Seat glow feedback (hover + active seat)
      for (const sg of room.seatGroups) {
        const ent = seatEntityMap.get(sg.def.index);
        const xrHovered = Boolean(ent && ent.hasComponent(Hovered));
        const isHovered = state.hoveredSeatIndex === sg.def.index || xrHovered;
        const isSeatedHere = state.seatedSeatIndex === sg.def.index;
        const targetGlow = isSeatedHere ? 1.4 : isHovered ? 1.15 : 0.14;
        sg.glowMat.emissiveIntensity = THREE.MathUtils.damp(sg.glowMat.emissiveIntensity, targetGlow, 10, dt);
      }
      if (prevSeatHover !== state.hoveredSeatIndex) {
        prevSeatHover = state.hoveredSeatIndex;
      }

      // 6. Gentle floating dust motes drift
      room.dustPoints.position.y = Math.sin(elapsed * 0.25) * 0.12;
      room.dustPoints.rotation.y = elapsed * 0.008;

      // 7. Dirty-canvas redraws
      if (state.screenDirty) {
        state.screenDirty = false;
        drawMainScreenCanvas(
          room.screenCanvas,
          state.selectedItem,
          imgCache,
          state.accent,
          Boolean(state.trailerKey),
          state.isZoomed,
        );
        room.screenTexture.needsUpdate = true;
      }
      if (state.controllerDirty) {
        state.controllerDirty = false;
        state.controllerRects = drawControllerCanvas(
          room.controllerCanvas,
          {
            items: filteredItems(),
            activeCategory: state.activeCategory,
            page: state.page,
            selectedId: state.selectedItem?.id ?? null,
            hoveredButtonId: state.hoveredButtonId,
            isSeated: state.seatedSeatIndex >= 0,
            isZoomed: state.isZoomed,
            hasTrailer: Boolean(state.trailerKey),
            lights: state.lights,
            accent: state.accent,
          },
          imgCache,
        );
        room.controllerTexture.needsUpdate = true;
      }
      if (state.postersDirty) {
        state.postersDirty = false;
        room.updatePosterWall(state.catalog, imgCache, state.accent);
      }
    }
  }

  world.registerSystem(CinemaSystem);

  // Start loading real anime catalog immediately & notify parent Larp Anime window
  updateHUD();
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'VR_CINEMA_READY' }, window.location.origin);
  }

  // Hide loading overlay immediately on next paint and defer controller iframe so startup stays snappy
  requestAnimationFrame(hideLoadingOverlay);
  window.setTimeout(ensureControllerWebLoaded, 250);

  try {
    const loaded = await loadInitialCatalog();
    if (loaded.length > 0) {
      state.catalog = [...loaded, ...state.catalog.filter((x) => !loaded.some((l) => l.id === x.id))];
      state.postersDirty = true;
      state.controllerDirty = true;
      renderCatalogDrawer();
      if (!state.selectedItem) {
        await selectAnime(state.catalog[0]);
      }
    }
  } catch (err) {
    console.warn('VR catalog load issue:', err);
  }
}

bootVRCinema().catch((err) => {
  console.error('VR Cinema fatal boot error:', err);
  const reason = err instanceof Error ? err.message : String(err);
  showBootError(`VR Cinema encountered an error: ${reason}`);
});
