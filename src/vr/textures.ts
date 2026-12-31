import * as THREE from '@iwsdk/core';
import type { CatalogCategory, ControllerButtonRect, LightingPreset, VRAnimeItem } from './types.ts';

function configureColorTexture(tex: THREE.CanvasTexture, anisotropy: number, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function configureDataTexture(tex: THREE.CanvasTexture, anisotropy: number, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number, maxLines: number): void {
  const words = text.split(/\s+/).filter(Boolean);
  let line = '';
  let lineIndex = 0;
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y + lineIndex * lineHeight);
      line = words[i];
      lineIndex++;
      if (lineIndex >= maxLines - 1) {
        const rest = [line, ...words.slice(i + 1)].join(' ');
        let clipped = rest;
        while (clipped.length > 3 && ctx.measureText(`${clipped}…`).width > maxWidth) {
          clipped = clipped.slice(0, -1);
        }
        ctx.fillText(clipped === rest ? clipped : `${clipped}…`, x, y + lineIndex * lineHeight);
        return;
      }
    } else {
      line = test;
    }
  }
  if (line && lineIndex < maxLines) {
    ctx.fillText(line, x, y + lineIndex * lineHeight);
  }
}

export function createCinemaMaterialMaps(maxAnisotropy: number) {
  // 1. Woven deep cinema carpet (albedo + bump)
  const carpetCanvas = document.createElement('canvas');
  carpetCanvas.width = 256;
  carpetCanvas.height = 256;
  const cCtx = carpetCanvas.getContext('2d')!;
  cCtx.fillStyle = '#18141b';
  cCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 8) {
    for (let x = 0; x < 256; x += 8) {
      const n = Math.sin(x * 0.21 + y * 0.17) * 0.5 + 0.5;
      const shade = Math.round(18 + n * 14);
      cCtx.fillStyle = `rgb(${shade + 5}, ${shade}, ${shade + 6})`;
      cCtx.fillRect(x, y, 7, 7);
    }
  }
  cCtx.strokeStyle = 'rgba(130, 88, 98, 0.22)';
  cCtx.lineWidth = 2;
  for (let i = -256; i < 512; i += 64) {
    cCtx.beginPath();
    cCtx.moveTo(i, 0);
    cCtx.lineTo(i + 256, 256);
    cCtx.stroke();
  }
  const carpetMap = configureColorTexture(new THREE.CanvasTexture(carpetCanvas), maxAnisotropy, 6, 8);

  const carpetBumpCanvas = document.createElement('canvas');
  carpetBumpCanvas.width = 128;
  carpetBumpCanvas.height = 128;
  const cbCtx = carpetBumpCanvas.getContext('2d')!;
  cbCtx.fillStyle = '#808080';
  cbCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) {
    for (let x = 0; x < 128; x += 4) {
      const v = 96 + Math.floor(((Math.sin(x * 1.7 + y * 2.3) + 1) * 0.5) * 64);
      cbCtx.fillStyle = `rgb(${v},${v},${v})`;
      cbCtx.fillRect(x, y, 3, 3);
    }
  }
  const carpetBump = configureDataTexture(new THREE.CanvasTexture(carpetBumpCanvas), maxAnisotropy, 8, 10);

  // 2. Acoustic slatted dark walnut / charcoal wall paneling
  const wallCanvas = document.createElement('canvas');
  wallCanvas.width = 256;
  wallCanvas.height = 256;
  const wCtx = wallCanvas.getContext('2d')!;
  wCtx.fillStyle = '#121015';
  wCtx.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 32) {
    wCtx.fillStyle = '#0d0c10';
    wCtx.fillRect(x, 0, 10, 256);
    const grad = wCtx.createLinearGradient(x + 10, 0, x + 32, 0);
    grad.addColorStop(0, '#2a201b');
    grad.addColorStop(0.5, '#3b2c24');
    grad.addColorStop(1, '#201814');
    wCtx.fillStyle = grad;
    wCtx.fillRect(x + 10, 0, 22, 256);
    wCtx.strokeStyle = 'rgba(0,0,0,0.22)';
    wCtx.lineWidth = 1;
    wCtx.beginPath();
    wCtx.moveTo(x + 16, 0);
    wCtx.lineTo(x + 15, 256);
    wCtx.moveTo(x + 25, 0);
    wCtx.lineTo(x + 26, 256);
    wCtx.stroke();
  }
  const wallMap = configureColorTexture(new THREE.CanvasTexture(wallCanvas), maxAnisotropy, 4, 1);

  const wallBumpCanvas = document.createElement('canvas');
  wallBumpCanvas.width = 128;
  wallBumpCanvas.height = 128;
  const wbCtx = wallBumpCanvas.getContext('2d')!;
  for (let x = 0; x < 128; x += 16) {
    wbCtx.fillStyle = '#202020';
    wbCtx.fillRect(x, 0, 5, 128);
    wbCtx.fillStyle = '#dcdcdc';
    wbCtx.fillRect(x + 5, 0, 11, 128);
  }
  const wallBump = configureDataTexture(new THREE.CanvasTexture(wallBumpCanvas), maxAnisotropy, 4, 1);

  // 3. Soft radial contact shadow
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sCtx = shadowCanvas.getContext('2d')!;
  const sg = sCtx.createRadialGradient(64, 64, 10, 64, 64, 62);
  sg.addColorStop(0, 'rgba(0,0,0,0.72)');
  sg.addColorStop(0.55, 'rgba(0,0,0,0.34)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  sCtx.fillStyle = sg;
  sCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shadowCanvas);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;

  return {
    carpetMap,
    carpetBump,
    wallMap,
    wallBump,
    contactShadowMap,
    dispose() {
      carpetMap.dispose();
      carpetBump.dispose();
      wallMap.dispose();
      wallBump.dispose();
      contactShadowMap.dispose();
    },
  };
}

export class ImageTextureCache {
  private imgs = new Map<string, HTMLImageElement | 'failed' | 'loading'>();
  private listeners = new Set<() => void>();

  onLoad(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  get(url: string): HTMLImageElement | null {
    if (!url) return null;
    const existing = this.imgs.get(url);
    if (existing === 'failed' || existing === 'loading') return null;
    if (existing) return existing;

    this.imgs.set(url, 'loading');
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    img.onload = () => {
      this.imgs.set(url, img);
      this.listeners.forEach((fn) => fn());
    };
    img.onerror = () => {
      this.imgs.set(url, 'failed');
    };
    img.src = url;
    return null;
  }
}

export function drawMainScreenCanvas(
  canvas: HTMLCanvasElement,
  item: VRAnimeItem | null,
  imgCache: ImageTextureCache,
  accent: string,
  hasTrailer: boolean,
  isZoomed: boolean,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;

  // Base cinema backdrop
  const baseGrad = ctx.createLinearGradient(0, 0, W, H);
  baseGrad.addColorStop(0, '#0d0c14');
  baseGrad.addColorStop(0.55, '#171422');
  baseGrad.addColorStop(1, '#09090d');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, W, H);

  if (!item) {
    // Elegant ambient Larp Anime cinema marquee
    const glow = ctx.createRadialGradient(W * 0.5, H * 0.44, 20, W * 0.5, H * 0.44, W * 0.46);
    glow.addColorStop(0, `${accent}36`);
    glow.addColorStop(0.5, 'rgba(90, 62, 118, 0.12)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Subtle cinema frame lines
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 48, W - 96, H - 96);

    ctx.textAlign = 'center';
    ctx.fillStyle = accent;
    ctx.font = '600 26px "DM Sans", sans-serif';
    ctx.fillText('LARP ANIME THEATER', W / 2, H / 2 - 66);

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 76px "Space Grotesk", sans-serif';
    ctx.fillText('Take a seat & pick a show', W / 2, H / 2 + 12);

    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.font = '500 28px "DM Sans", sans-serif';
    ctx.fillText('Use the controller console next to your seat to browse anime', W / 2, H / 2 + 78);
    ctx.textAlign = 'left';
    return;
  }

  // Draw backdrop image with cover fit
  const bg = imgCache.get(item.backdropUrl || item.posterUrl);
  if (bg) {
    const scale = Math.max(W / bg.width, H / bg.height);
    const dw = bg.width * scale;
    const dh = bg.height * scale;
    ctx.drawImage(bg, (W - dw) / 2, (H - dh) / 2, dw, dh);
  } else {
    const glow = ctx.createRadialGradient(W * 0.7, H * 0.35, 30, W * 0.6, H * 0.45, W * 0.55);
    glow.addColorStop(0, `${accent}44`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  }

  // Measured contrast scrim
  const scrimBottom = ctx.createLinearGradient(0, H * 0.22, 0, H);
  scrimBottom.addColorStop(0, 'rgba(6,6,10,0.08)');
  scrimBottom.addColorStop(0.55, 'rgba(6,6,10,0.68)');
  scrimBottom.addColorStop(1, 'rgba(6,6,10,0.94)');
  ctx.fillStyle = scrimBottom;
  ctx.fillRect(0, 0, W, H);

  const scrimLeft = ctx.createLinearGradient(0, 0, W * 0.65, 0);
  scrimLeft.addColorStop(0, 'rgba(6,6,10,0.88)');
  scrimLeft.addColorStop(0.6, 'rgba(6,6,10,0.34)');
  scrimLeft.addColorStop(1, 'rgba(6,6,10,0)');
  ctx.fillStyle = scrimLeft;
  ctx.fillRect(0, 0, W, H);

  // Poster inset on left
  const poster = imgCache.get(item.posterUrl);
  const padX = 76;
  const posterW = 196;
  const posterH = 290;
  const posterY = H - posterH - 72;
  let textX = padX;
  if (poster) {
    ctx.save();
    roundRectPath(ctx, padX, posterY, posterW, posterH, 16);
    ctx.clip();
    const ps = Math.max(posterW / poster.width, posterH / poster.height);
    ctx.drawImage(poster, padX + (posterW - poster.width * ps) / 2, posterY + (posterH - poster.height * ps) / 2, poster.width * ps, poster.height * ps);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 2;
    roundRectPath(ctx, padX, posterY, posterW, posterH, 16);
    ctx.stroke();
    textX = padX + posterW + 44;
  }

  // Metadata kicker (clean unboxed text with separators)
  const metaParts = [
    item.mediaType === 'movie' ? 'Film' : 'Series',
    item.year || '',
    item.rating ? `Score ${item.rating}` : '',
    item.season && item.episode && item.category === 'continue' ? `S${item.season} E${item.episode}` : '',
  ].filter(Boolean);

  ctx.fillStyle = accent;
  ctx.font = '600 24px "DM Sans", sans-serif';
  ctx.fillText(metaParts.join('  ·  '), textX, H - 284);

  // Title
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 58px "Space Grotesk", sans-serif';
  wrapText(ctx, item.title, textX, H - 216, W - textX - 88, 66, 2);

  // Overview
  if (item.overview) {
    ctx.fillStyle = 'rgba(236, 236, 242, 0.86)';
    ctx.font = '400 25px "DM Sans", sans-serif';
    wrapText(ctx, item.overview, textX, H - 122, Math.min(780, W - textX - 88), 34, 2);
  }

  // Action hint footer right
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.font = '600 21px "DM Sans", sans-serif';
  const hint = isZoomed
    ? hasTrailer ? 'Zoomed  ·  Press Play Trailer for fullscreen video' : 'Zoomed  ·  Press Exit Zoom to lean back'
    : hasTrailer ? 'Press Play Trailer or Zoom Screen on your seat controller' : 'Press Zoom Screen or Open Player on your seat controller';
  ctx.fillText(hint, W - 76, H - 34);
  ctx.textAlign = 'left';
}

export interface ControllerDrawState {
  items: VRAnimeItem[];
  activeCategory: CatalogCategory;
  page: number;
  selectedId: string | null;
  hoveredButtonId: string | null;
  isSeated: boolean;
  isZoomed: boolean;
  hasTrailer: boolean;
  lights: LightingPreset;
  accent: string;
}

export function drawControllerCanvas(
  canvas: HTMLCanvasElement,
  state: ControllerDrawState,
  imgCache: ImageTextureCache,
): ControllerButtonRect[] {
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  const W = canvas.width;
  const H = canvas.height;
  const rects: ControllerButtonRect[] = [];

  // Deep console glass background
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#16161e');
  bg.addColorStop(1, '#0b0b10');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Outer hairline frame
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 3;
  roundRectPath(ctx, 10, 10, W - 20, H - 20, 26);
  ctx.stroke();

  // Header
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 32px "Space Grotesk", sans-serif';
  ctx.fillText('Seat Controller', 36, 56);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.52)';
  ctx.font = '500 20px "DM Sans", sans-serif';
  const pageSize = 6;
  const totalPages = Math.max(1, Math.ceil(state.items.length / pageSize));
  const safePage = Math.min(state.page, totalPages - 1);
  ctx.fillText(`Page ${safePage + 1} / ${totalPages}`, W - 36, 54);
  ctx.textAlign = 'left';

  // Category Tabs
  const tabs: { id: CatalogCategory; label: string }[] = [
    { id: 'featured', label: 'Featured' },
    { id: 'trending', label: 'Trending' },
    { id: 'movies', label: 'Movies' },
    { id: 'continue', label: 'Continue' },
  ];
  let tx = 36;
  const ty = 78;
  const tw = 166;
  const th = 46;
  for (const tab of tabs) {
    const id = `tab:${tab.id}`;
    const isActive = state.activeCategory === tab.id;
    const isHov = state.hoveredButtonId === id;
    ctx.fillStyle = isActive ? '#ffffff' : isHov ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.07)';
    roundRectPath(ctx, tx, ty, tw, th, 12);
    ctx.fill();
    ctx.fillStyle = isActive ? '#0a0a0f' : '#e4e4e7';
    ctx.font = '600 21px "DM Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(tab.label, tx + tw / 2, ty + 30);
    ctx.textAlign = 'left';
    rects.push({ id, x: tx, y: ty, w: tw, h: th, action: 'tab', value: tab.id });
    tx += tw + 12;
  }

  // Prev / Next buttons on top right
  const prevId = 'nav:prev';
  const nextId = 'nav:next';
  const navY = 78;
  const navW = 84;
  ctx.fillStyle = state.hoveredButtonId === prevId ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.08)';
  roundRectPath(ctx, W - 216, navY, navW, th, 12);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.font = '700 22px "DM Sans", sans-serif';
  ctx.fillText('◀', W - 216 + navW / 2, navY + 31);
  rects.push({ id: prevId, x: W - 216, y: navY, w: navW, h: th, action: 'prev' });

  ctx.fillStyle = state.hoveredButtonId === nextId ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.08)';
  roundRectPath(ctx, W - 120, navY, navW, th, 12);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.fillText('▶', W - 120 + navW / 2, navY + 31);
  ctx.textAlign = 'left';
  rects.push({ id: nextId, x: W - 120, y: navY, w: navW, h: th, action: 'next' });

  // Anime Cards Grid (3 × 2)
  const slice = state.items.slice(safePage * pageSize, safePage * pageSize + pageSize);
  const cols = 3;
  const cardGap = 18;
  const gridX = 36;
  const gridY = 148;
  const cardW = (W - 72 - cardGap * (cols - 1)) / cols;
  const cardH = 192;

  if (slice.length === 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.textAlign = 'center';
    ctx.font = '500 24px "DM Sans", sans-serif';
    ctx.fillText('No titles in this list yet', W / 2, gridY + 190);
    ctx.textAlign = 'left';
  } else {
    slice.forEach((item, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = gridX + col * (cardW + cardGap);
      const y = gridY + row * (cardH + cardGap);
      const id = `item:${item.id}`;
      const isSelected = state.selectedId === item.id;
      const isHov = state.hoveredButtonId === id;

      ctx.save();
      roundRectPath(ctx, x, y, cardW, cardH, 16);
      ctx.clip();

      ctx.fillStyle = '#1f1d28';
      ctx.fillRect(x, y, cardW, cardH);

      const img = imgCache.get(item.backdropUrl || item.posterUrl);
      if (img) {
        const s = Math.max(cardW / img.width, cardH / img.height);
        ctx.drawImage(img, x + (cardW - img.width * s) / 2, y + (cardH - img.height * s) / 2, img.width * s, img.height * s);
      }

      const sc = ctx.createLinearGradient(0, y + cardH * 0.3, 0, y + cardH);
      sc.addColorStop(0, 'rgba(0,0,0,0.05)');
      sc.addColorStop(1, 'rgba(0,0,0,0.88)');
      ctx.fillStyle = sc;
      ctx.fillRect(x, y, cardW, cardH);

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 21px "DM Sans", sans-serif';
      let label = item.title;
      while (label.length > 4 && ctx.measureText(label).width > cardW - 26) {
        label = label.slice(0, -1);
      }
      ctx.fillText(label === item.title ? label : `${label}…`, x + 14, y + cardH - 36);

      ctx.fillStyle = isSelected ? state.accent : 'rgba(255,255,255,0.68)';
      ctx.font = '500 17px "DM Sans", sans-serif';
      const meta = [item.year, item.rating ? `${item.rating}` : '', isSelected ? 'On Screen' : ''].filter(Boolean).join(' · ');
      ctx.fillText(meta || (item.mediaType === 'movie' ? 'Film' : 'Series'), x + 14, y + cardH - 13);

      ctx.restore();

      ctx.strokeStyle = isSelected ? state.accent : isHov ? '#ffffff' : 'rgba(255,255,255,0.14)';
      ctx.lineWidth = isSelected ? 4 : isHov ? 3 : 1.5;
      roundRectPath(ctx, x, y, cardW, cardH, 16);
      ctx.stroke();

      rects.push({ id, x, y, w: cardW, h: cardH, action: 'select', value: item.id });
    });
  }

  // Bottom Control Strip
  const footY = H - 102;
  const footH = 66;
  const controls: { id: string; label: string; action: ControllerButtonRect['action']; active?: boolean; primary?: boolean }[] = [
    { id: 'act:zoom', label: state.isZoomed ? 'Exit Zoom' : 'Zoom Screen', action: 'zoom', primary: true },
    { id: 'act:trailer', label: state.hasTrailer ? 'Play Trailer' : 'No Trailer', action: 'trailer' },
    { id: 'act:player', label: 'Open Player', action: 'player' },
    { id: 'act:lights', label: `Lights: ${state.lights[0].toUpperCase()}${state.lights.slice(1)}`, action: 'lights' },
    { id: 'act:stand', label: state.isSeated ? 'Stand Up' : 'Take Seat', action: 'stand' },
  ];
  const gap = 12;
  const bw = (W - 72 - gap * (controls.length - 1)) / controls.length;
  controls.forEach((ctrl, idx) => {
    const bx = 36 + idx * (bw + gap);
    const isHov = state.hoveredButtonId === ctrl.id;
    const isDisabled = ctrl.id === 'act:trailer' && !state.hasTrailer;

    ctx.fillStyle = ctrl.primary
      ? state.accent
      : isHov && !isDisabled
        ? 'rgba(255,255,255,0.22)'
        : 'rgba(255,255,255,0.09)';
    roundRectPath(ctx, bx, footY, bw, footH, 14);
    ctx.fill();

    ctx.fillStyle = ctrl.primary ? '#0b0b10' : isDisabled ? 'rgba(255,255,255,0.35)' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = ctrl.primary ? '700 20px "DM Sans", sans-serif' : '600 19px "DM Sans", sans-serif';
    ctx.fillText(ctrl.label, bx + bw / 2, footY + 40);
    ctx.textAlign = 'left';

    rects.push({ id: ctrl.id, x: bx, y: footY, w: bw, h: footH, action: ctrl.action });
  });

  return rects;
}

export function drawPosterLightboxCanvas(canvas: HTMLCanvasElement, item: VRAnimeItem | null, imgCache: ImageTextureCache, accent: string): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  ctx.fillStyle = '#12101a';
  ctx.fillRect(0, 0, W, H);
  if (!item) {
    ctx.strokeStyle = `${accent}66`;
    ctx.lineWidth = 6;
    ctx.strokeRect(18, 18, W - 36, H - 36);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.textAlign = 'center';
    ctx.font = '700 28px "Space Grotesk", sans-serif';
    ctx.fillText('LARP', W / 2, H / 2 - 6);
    ctx.fillText('ANIME', W / 2, H / 2 + 28);
    ctx.textAlign = 'left';
    return;
  }
  const img = imgCache.get(item.posterUrl || item.backdropUrl);
  if (img) {
    const s = Math.max(W / img.width, H / img.height);
    ctx.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s);
  }
  const grad = ctx.createLinearGradient(0, H * 0.68, 0, H);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.85)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fff';
  ctx.font = '700 22px "DM Sans", sans-serif';
  let t = item.title;
  while (t.length > 4 && ctx.measureText(t).width > W - 32) t = t.slice(0, -1);
  ctx.fillText(t === item.title ? t : `${t}…`, 16, H - 20);
}
