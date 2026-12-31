import * as THREE from '@iwsdk/core';
import { createCinemaMaterialMaps, drawPosterLightboxCanvas, type ImageTextureCache } from './textures.ts';
import type { VRAnimeItem, VRSeatDef } from './types.ts';

export interface CinemaRoomRefs {
  root: THREE.Group;
  walkableMeshes: THREE.Object3D[];
  seatDefs: VRSeatDef[];
  seatGroups: { def: VRSeatDef; group: THREE.Group; hitMesh: THREE.Mesh; glowMat: THREE.MeshStandardMaterial }[];
  screenGroup: THREE.Group;
  screenMesh: THREE.Mesh;
  screenTexture: THREE.CanvasTexture;
  screenCanvas: HTMLCanvasElement;
  screenGlowLight: THREE.PointLight;
  controllerGroup: THREE.Group;
  controllerDeckGroup: THREE.Group;
  controllerDisplayMesh: THREE.Mesh;
  controllerTexture: THREE.CanvasTexture;
  controllerCanvas: HTMLCanvasElement;
  controllerAccentMat: THREE.MeshStandardMaterial;
  posterSlots: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture }[];
  sconceLights: THREE.PointLight[];
  sconceBulbMats: THREE.MeshStandardMaterial[];
  stepLedMats: THREE.MeshStandardMaterial[];
  ceilingLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  beamMesh: THREE.Mesh;
  dustPoints: THREE.Points;
  floorHeightAt: (x: number, z: number) => number;
  setAccentColor: (hex: string) => void;
  updatePosterWall: (items: VRAnimeItem[], imgCache: ImageTextureCache, accent: string) => void;
  dispose: () => void;
}

export const CONTROLLER_DISPLAY_W = 0.90;
export const CONTROLLER_DISPLAY_H = 0.5625;

const ROOM_W = 18;
const ROOM_L = 20; // z from -10 (front screen wall) to +10 (back projection wall)
const ROOM_H = 8.4;

// Curved stadium tiers
const TIERS = [
  { row: 0, zCenter: 0.4, zStart: -1.1, zEnd: 1.9, y: 0.14 },
  { row: 1, zCenter: 2.75, zStart: 1.9, zEnd: 3.7, y: 0.42 },
  { row: 2, zCenter: 4.85, zStart: 3.7, zEnd: 5.9, y: 0.72 },
  { row: 3, zCenter: 6.95, zStart: 5.9, zEnd: 8.1, y: 1.04 },
];

export function floorHeightAt(x: number, z: number): number {
  // Outside seats (front apron or rear walkway)
  if (z < -1.1) return 0;
  if (z > 8.1) return 1.04;
  for (const tier of TIERS) {
    if (z >= tier.zStart && z <= tier.zEnd) {
      return tier.y;
    }
  }
  // Smooth fallback along central aisle
  if (Math.abs(x) < 1.35) {
    const t = THREE.MathUtils.clamp((z + 1.1) / 9.2, 0, 1);
    return t * 1.04;
  }
  return 0.14;
}

function buildSeatDefs(): VRSeatDef[] {
  const defs: VRSeatDef[] = [];
  const rowLabels = ['A', 'B', 'C', 'D'];
  const colXs = [-4.6, -2.55, 2.55, 4.6];
  let idx = 0;

  for (let r = 0; r < TIERS.length; r++) {
    const tier = TIERS[r];
    for (let c = 0; c < colXs.length; c++) {
      const x = colXs[c];
      const curveZ = -Math.abs(x) * 0.08;
      const z = tier.zCenter + curveZ;
      // Gently angle seats toward screen center (0, 2.9, -9.2)
      const yaw = Math.atan2(-x, -9.2 - z) + Math.PI;
      defs.push({
        index: idx++,
        row: r,
        col: c,
        label: `${rowLabels[r]}${c + 1}`,
        x,
        floorY: tier.y,
        z,
        yaw,
      });
    }
  }
  return defs;
}

/** Multi-part plush cinema armchair with bottom-center pivot sitting flush at y=0 */
function createCinemaSeat(
  def: VRSeatDef,
  velvetMat: THREE.MeshStandardMaterial,
  trimMat: THREE.MeshStandardMaterial,
  metalMat: THREE.MeshStandardMaterial,
  woodMat: THREE.MeshStandardMaterial,
  contactShadowMat: THREE.MeshBasicMaterial,
  accentColor: THREE.Color,
) {
  const group = new THREE.Group();
  group.position.set(def.x, def.floorY, def.z);
  group.rotation.y = def.yaw;

  // Ground contact shadow
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.38, 1.38), contactShadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  group.add(shadow);

  // 1. Cast base flange + pedestal pillar
  const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.05, 16), metalMat);
  basePlate.position.y = 0.025;
  basePlate.receiveShadow = true;
  group.add(basePlate);

  const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.34), metalMat);
  pedestal.position.y = 0.21;
  pedestal.castShadow = true;
  group.add(pedestal);

  // 2. Sculpted seat cushion + rounded front bolster
  const seatPan = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.14, 0.66), velvetMat);
  seatPan.position.set(0, 0.44, -0.02);
  seatPan.castShadow = true;
  seatPan.receiveShadow = true;
  group.add(seatPan);

  const frontBolster = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.76, 12), velvetMat);
  frontBolster.rotation.z = Math.PI / 2;
  frontBolster.position.set(0, 0.44, -0.35);
  group.add(frontBolster);

  // 3. Reclined quilted backrest + headrest
  const backLower = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.62, 0.16), velvetMat);
  backLower.position.set(0, 0.77, 0.27);
  backLower.rotation.x = -0.18;
  backLower.castShadow = true;
  group.add(backLower);

  const backShell = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.68, 0.05), woodMat);
  backShell.position.set(0, 0.78, 0.36);
  backShell.rotation.x = -0.18;
  group.add(backShell);

  const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.24, 0.19), velvetMat);
  headrest.position.set(0, 1.14, 0.31);
  headrest.rotation.x = -0.12;
  headrest.castShadow = true;
  group.add(headrest);

  // 4. Left & right armrests + walnut top caps + brushed cupholder
  for (const side of [-1, 1]) {
    const armBody = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.42, 0.66), trimMat);
    armBody.position.set(side * 0.44, 0.45, -0.02);
    armBody.castShadow = true;
    group.add(armBody);

    const armCap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.72), woodMat);
    armCap.position.set(side * 0.44, 0.67, -0.04);
    group.add(armCap);

    const cupHolder = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.048, 0.06, 16), metalMat);
    cupHolder.position.set(side * 0.44, 0.69, -0.32);
    group.add(cupHolder);
  }

  // 5. Subtle hover/selection accent strip along front edge
  const glowMat = new THREE.MeshStandardMaterial({
    color: accentColor.clone(),
    emissive: accentColor.clone(),
    emissiveIntensity: 0.18,
    roughness: 0.35,
    metalness: 0.1,
  });
  const glowStrip = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.025, 0.025), glowMat);
  glowStrip.position.set(0, 0.36, -0.37);
  group.add(glowStrip);

  // Simplified invisible raycast hit box (fast raycasting)
  const hitMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.06, 1.32, 0.96),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitMesh.position.set(0, 0.66, 0.02);
  hitMesh.userData['seatIndex'] = def.index;
  group.add(hitMesh);

  return { def, group, hitMesh, glowMat };
}

/** Articulated composite side-seat controller console */
function createControllerConsole(accentColor: THREE.Color, maxAnisotropy: number) {
  const group = new THREE.Group();

  const chassisMat = new THREE.MeshStandardMaterial({ color: 0x1e2028, roughness: 0.34, metalness: 0.78 });
  const brushedMat = new THREE.MeshStandardMaterial({ color: 0x3b3f4c, roughness: 0.24, metalness: 0.92 });
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x121216, roughness: 0.85, metalness: 0.06 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor.clone(),
    emissive: accentColor.clone(),
    emissiveIntensity: 0.95,
    roughness: 0.25,
    metalness: 0.2,
  });

  // Floor base & articulated arm column (sits flush at y=0)
  const baseDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.04, 24), brushedMat);
  baseDisc.position.y = 0.02;
  group.add(baseDisc);

  const lowerStem = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.042, 0.68, 16), chassisMat);
  lowerStem.position.y = 0.38;
  group.add(lowerStem);

  const knuckle = new THREE.Mesh(new THREE.SphereGeometry(0.052, 16, 16), brushedMat);
  knuckle.position.y = 0.74;
  group.add(knuckle);

  // Angled tablet deck
  const deckGroup = new THREE.Group();
  deckGroup.position.set(0, 0.82, 0.02);
  deckGroup.rotation.x = -0.62;
  group.add(deckGroup);

  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.60, 0.045), chassisMat);
  housing.position.z = -0.026;
  housing.castShadow = true;
  deckGroup.add(housing);

  const accentRim = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.62, 0.018), accentMat);
  accentRim.position.z = -0.034;
  deckGroup.add(accentRim);

  // Grip pods on left & right sides
  for (const side of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.044, 0.32, 12), gripMat);
    pod.position.set(side * 0.51, 0, -0.02);
    deckGroup.add(pod);
  }

  // Mini tactile joystick nub
  const joyBase = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.018, 14), brushedMat);
  joyBase.rotation.x = Math.PI / 2;
  joyBase.position.set(0.51, -0.04, 0.008);
  deckGroup.add(joyBase);

  const joyStick = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 12), accentMat);
  joyStick.position.set(0.51, -0.04, 0.024);
  deckGroup.add(joyStick);

  // High-resolution interactive display canvas
  const controllerCanvas = document.createElement('canvas');
  controllerCanvas.width = 1024;
  controllerCanvas.height = 680;
  const controllerTexture = new THREE.CanvasTexture(controllerCanvas);
  controllerTexture.colorSpace = THREE.SRGBColorSpace;
  controllerTexture.anisotropy = maxAnisotropy;

  const displayMat = new THREE.MeshBasicMaterial({ map: controllerTexture });
  const controllerDisplayMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(CONTROLLER_DISPLAY_W, CONTROLLER_DISPLAY_H),
    displayMat,
  );
  controllerDisplayMesh.position.z = 0.002;
  controllerDisplayMesh.userData['isControllerScreen'] = true;
  deckGroup.add(controllerDisplayMesh);

  return { group, deckGroup, controllerDisplayMesh, controllerTexture, controllerCanvas, accentMat };
}

/** Curved cinema screen geometry */
function createCurvedScreenGeometry(width: number, height: number, curveDepth = 0.55, segX = 36): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, height, segX, 1);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const nx = x / (width / 2);
    const zOffset = (nx * nx) * curveDepth;
    pos.setZ(i, zOffset);
  }
  geo.computeVertexNormals();
  return geo;
}

export function buildCinemaRoom(renderer: THREE.WebGLRenderer, initialAccent: string): CinemaRoomRefs {
  const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
  const maps = createCinemaMaterialMaps(maxAnisotropy);
  const accentColor = new THREE.Color(initialAccent);

  const root = new THREE.Group();
  const walkableMeshes: THREE.Object3D[] = [];

  // Shared PBR Materials (clear roughness/metalness contrast)
  const carpetMat = new THREE.MeshStandardMaterial({
    map: maps.carpetMap,
    bumpMap: maps.carpetBump,
    bumpScale: 0.02,
    roughness: 0.94,
    metalness: 0.02,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    map: maps.wallMap,
    bumpMap: maps.wallBump,
    bumpScale: 0.04,
    roughness: 0.82,
    metalness: 0.04,
  });
  const ceilingMat = new THREE.MeshStandardMaterial({
    color: 0x0e0d12,
    roughness: 0.92,
    metalness: 0.02,
  });
  const stageWoodMat = new THREE.MeshStandardMaterial({
    color: 0x201815,
    roughness: 0.58,
    metalness: 0.06,
  });
  const velvetMat = new THREE.MeshStandardMaterial({
    color: 0x4b1a25,
    roughness: 0.92,
    metalness: 0.02,
  });
  const curtainMat = new THREE.MeshStandardMaterial({
    color: 0x35121b,
    roughness: 0.95,
    metalness: 0.0,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x19181e,
    roughness: 0.65,
    metalness: 0.15,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x363a45,
    roughness: 0.28,
    metalness: 0.88,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x2d2018,
    roughness: 0.62,
    metalness: 0.05,
  });
  const contactShadowMat = new THREE.MeshBasicMaterial({
    map: maps.contactShadowMap,
    transparent: true,
    depthWrite: false,
    opacity: 0.52,
  });

  // ── 1. Floor, Stage & Tiered Stadium Risers ──
  const mainFloor = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, 0.2, ROOM_L), carpetMat);
  mainFloor.position.set(0, -0.1, 0);
  mainFloor.receiveShadow = true;
  root.add(mainFloor);
  walkableMeshes.push(mainFloor);

  const stageDeck = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W - 0.8, 0.36, 2.5), stageWoodMat);
  stageDeck.position.set(0, 0.18, -8.75);
  stageDeck.receiveShadow = true;
  root.add(stageDeck);

  const stepLedMats: THREE.MeshStandardMaterial[] = [];
  for (const tier of TIERS) {
    const depth = tier.zEnd - tier.zStart;
    const riser = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, tier.y, depth), carpetMat);
    riser.position.set(0, tier.y / 2, (tier.zStart + tier.zEnd) / 2);
    riser.receiveShadow = true;
    root.add(riser);
    walkableMeshes.push(riser);

    // Glowing recessed aisle LED strip along front edge of each riser
    const ledMat = new THREE.MeshStandardMaterial({
      color: accentColor.clone(),
      emissive: accentColor.clone(),
      emissiveIntensity: 0.8,
      roughness: 0.3,
    });
    stepLedMats.push(ledMat);
    const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W - 1.6, 0.028, 0.035), ledMat);
    ledStrip.position.set(0, tier.y - 0.014, tier.zStart - 0.012);
    root.add(ledStrip);
  }

  // Rear walkway landing behind last row
  const rearLanding = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, 1.04, 1.9), carpetMat);
  rearLanding.position.set(0, 0.52, 9.05);
  rearLanding.receiveShadow = true;
  root.add(rearLanding);
  walkableMeshes.push(rearLanding);

  // ── 2. Walls, Ceiling Baffles & Pilasters ──
  const frontWall = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, ROOM_H, 0.4), trimMat);
  frontWall.position.set(0, ROOM_H / 2, -ROOM_L / 2);
  root.add(frontWall);

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, ROOM_H, 0.4), wallMat);
  backWall.position.set(0, ROOM_H / 2, ROOM_L / 2);
  root.add(backWall);

  for (const side of [-1, 1]) {
    const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.4, ROOM_H, ROOM_L), wallMat);
    sideWall.position.set(side * (ROOM_W / 2), ROOM_H / 2, 0);
    root.add(sideWall);

    // Architectural pilasters framing bays
    for (let z = -7; z <= 8; z += 5) {
      const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.42, ROOM_H, 0.48), trimMat);
      pilaster.position.set(side * (ROOM_W / 2 - 0.2), ROOM_H / 2, z);
      root.add(pilaster);
    }
  }

  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, 0.4, ROOM_L), ceilingMat);
  ceiling.position.set(0, ROOM_H, 0);
  root.add(ceiling);

  // Acoustic ceiling baffles with subtle metal trim
  for (let z = -7; z <= 7; z += 2.8) {
    const baffle = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W - 1.2, 0.24, 0.55), trimMat);
    baffle.position.set(0, ROOM_H - 0.3, z);
    root.add(baffle);
  }

  // ── 3. Warm Wall Sconces (6 emissive fixtures, 2 dynamic fill PointLights for smooth FPS) ──
  const sconceLights: THREE.PointLight[] = [];
  const sconceBulbMats: THREE.MeshStandardMaterial[] = [];
  for (const side of [-1, 1]) {
    for (const z of [-4.5, 0.5, 5.5]) {
      const sconceGroup = new THREE.Group();
      sconceGroup.position.set(side * (ROOM_W / 2 - 0.34), 3.4, z);
      const backplate = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.66, 0.24), metalMat);
      sconceGroup.add(backplate);

      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xffd7a8,
        emissive: 0xffb36b,
        emissiveIntensity: 1.05,
        roughness: 0.2,
      });
      sconceBulbMats.push(bulbMat);
      const diffuser = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.085, 0.48, 10), bulbMat);
      diffuser.position.x = -side * 0.09;
      sconceGroup.add(diffuser);
      root.add(sconceGroup);
    }
    const pt = new THREE.PointLight(0xffc288, 2.8, 18, 1.5);
    pt.position.set(side * (ROOM_W / 2 - 1.5), 3.8, 1.0);
    root.add(pt);
    sconceLights.push(pt);
  }

  // ── 4. Illuminated Anime Poster Lightboxes on Side Walls ──
  const posterSlots: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture }[] = [];
  const posterCoords = [
    { side: -1, z: -2.0 },
    { side: -1, z: 3.0 },
    { side: 1, z: -2.0 },
    { side: 1, z: 3.0 },
  ];
  for (const slot of posterCoords) {
    const pCanvas = document.createElement('canvas');
    pCanvas.width = 256;
    pCanvas.height = 384;
    const pTex = new THREE.CanvasTexture(pCanvas);
    pTex.colorSpace = THREE.SRGBColorSpace;
    pTex.anisotropy = maxAnisotropy;
    posterSlots.push({ canvas: pCanvas, texture: pTex });

    const frameGroup = new THREE.Group();
    frameGroup.position.set(slot.side * (ROOM_W / 2 - 0.25), 3.1, slot.z);
    frameGroup.rotation.y = slot.side === -1 ? Math.PI / 2 : -Math.PI / 2;

    const frameBack = new THREE.Mesh(new THREE.BoxGeometry(1.56, 2.24, 0.09), metalMat);
    frameGroup.add(frameBack);

    const art = new THREE.Mesh(
      new THREE.PlaneGeometry(1.38, 2.06),
      new THREE.MeshBasicMaterial({ map: pTex }),
    );
    art.position.z = 0.052;
    frameGroup.add(art);

    root.add(frameGroup);
  }

  // ── 5. Giant Curved Cinema Screen & Stage Curtains ──
  const screenGroup = new THREE.Group();
  screenGroup.position.set(0, 3.85, -9.2);
  root.add(screenGroup);

  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = 1280;
  screenCanvas.height = 720;
  const screenTexture = new THREE.CanvasTexture(screenCanvas);
  screenTexture.colorSpace = THREE.SRGBColorSpace;
  screenTexture.anisotropy = maxAnisotropy;

  const screenW = 11.4;
  const screenH = 6.4;
  const screenGeo = createCurvedScreenGeometry(screenW, screenH, 0.52, 20);
  const screenMesh = new THREE.Mesh(
    screenGeo,
    new THREE.MeshBasicMaterial({ map: screenTexture }),
  );
  screenGroup.add(screenMesh);

  // Curved brushed bezel frame around screen
  const frameGeo = createCurvedScreenGeometry(screenW + 0.42, screenH + 0.42, 0.52, 20);
  const frameMesh = new THREE.Mesh(frameGeo, trimMat);
  frameMesh.position.z = -0.05;
  screenGroup.add(frameMesh);

  // Stage acoustic speaker bar below screen
  const speakerBar = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.34, 0.32), metalMat);
  speakerBar.position.set(0, -screenH / 2 - 0.34, 0.14);
  screenGroup.add(speakerBar);

  // Velvet curtain wings on left & right of stage
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const drape = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.48, ROOM_H - 0.4, 14), curtainMat);
      drape.position.set(side * (6.45 + i * 0.64), ROOM_H / 2 - 0.1, -9.35 + (i % 2) * 0.14);
      root.add(drape);
    }
  }

  // Dynamic screen bounce light
  const screenGlowLight = new THREE.PointLight(accentColor.getHex(), 4.2, 16, 1.5);
  screenGlowLight.position.set(0, 3.6, -5.8);
  root.add(screenGlowLight);

  // ── 6. Back Projection Booth & Twin Lenses + Volumetric Cone ──
  const boothWindow = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.4, 0.14), metalMat);
  boothWindow.position.set(0, 5.9, ROOM_L / 2 - 0.24);
  root.add(boothWindow);

  const lensMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xdceeff,
    emissiveIntensity: 1.5,
    roughness: 0.1,
    metalness: 0.5,
  });
  for (const lx of [-0.55, 0.55]) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.32, 16), metalMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(lx, 5.9, ROOM_L / 2 - 0.36);
    root.add(barrel);

    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.12, 16), lensMat);
    lens.position.set(lx, 5.9, ROOM_L / 2 - 0.53);
    lens.rotation.y = Math.PI;
    root.add(lens);
  }

  const beamGeo = new THREE.ConeGeometry(4.6, 18.6, 28, 1, true);
  beamGeo.translate(0, -9.3, 0);
  beamGeo.rotateX(Math.PI / 2);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xcfe2ff,
    transparent: true,
    opacity: 0.032,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const beamMesh = new THREE.Mesh(beamGeo, beamMat);
  beamMesh.position.set(0, 5.85, ROOM_L / 2 - 0.5);
  beamMesh.lookAt(0, 3.85, -9.2);
  root.add(beamMesh);

  // Subtle floating dust motes in projector beam
  const dustCount = 56;
  const dustPositions = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustPositions[i * 3] = (Math.random() - 0.5) * 11;
    dustPositions[i * 3 + 1] = 2.0 + Math.random() * 4.8;
    dustPositions[i * 3 + 2] = -8.2 + Math.random() * 17;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dustPoints = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({ color: 0xffffff, size: 0.045, transparent: true, opacity: 0.28, depthWrite: false }),
  );
  root.add(dustPoints);

  // ── 7. 16 Interactive Plush Cinema Seats ──
  const seatDefs = buildSeatDefs();
  const seatGroups = seatDefs.map((def) =>
    createCinemaSeat(def, velvetMat, trimMat, metalMat, woodMat, contactShadowMat, accentColor),
  );
  seatGroups.forEach((sg) => root.add(sg.group));

  // ── 8. Side-Seat Interactive Controller Console ──
  const controller = createControllerConsole(accentColor, maxAnisotropy);
  // Start parked beside seat A3 (or center-right aisle when standing)
  const defaultSeat = seatDefs.find((s) => s.label === 'B3') ?? seatDefs[0];
  controller.group.position.set(defaultSeat.x + 0.88, defaultSeat.floorY, defaultSeat.z - 0.42);
  controller.group.rotation.y = defaultSeat.yaw - 0.26;
  root.add(controller.group);

  // ── 9. Warm / Cool Balanced Lighting Rig ──
  const hemiLight = new THREE.HemisphereLight(0x8aa2d4, 0x2a1d19, 0.55);
  hemiLight.position.set(0, ROOM_H, 0);
  root.add(hemiLight);

  const ceilingLight = new THREE.DirectionalLight(0xffe0be, 0.72);
  ceilingLight.position.set(0, 7.6, 2.5);
  ceilingLight.target.position.set(0, 0.5, -2.5);
  ceilingLight.castShadow = true;
  ceilingLight.shadow.mapSize.set(512, 512);
  ceilingLight.shadow.camera.left = -10;
  ceilingLight.shadow.camera.right = 10;
  ceilingLight.shadow.camera.top = 10;
  ceilingLight.shadow.camera.bottom = -10;
  ceilingLight.shadow.bias = -0.0005;
  ceilingLight.shadow.normalBias = 0.02;
  root.add(ceilingLight);
  root.add(ceilingLight.target);

  function setAccentColor(hex: string) {
    const c = new THREE.Color(hex);
    stepLedMats.forEach((m) => {
      m.color.copy(c);
      m.emissive.copy(c);
    });
    seatGroups.forEach((sg) => {
      sg.glowMat.color.copy(c);
      sg.glowMat.emissive.copy(c);
    });
    controller.accentMat.color.copy(c);
    controller.accentMat.emissive.copy(c);
    screenGlowLight.color.copy(c);
  }

  function updatePosterWall(items: VRAnimeItem[], imgCache: ImageTextureCache, accent: string) {
    for (let i = 0; i < posterSlots.length; i++) {
      const slot = posterSlots[i];
      const item = items[i] ?? null;
      drawPosterLightboxCanvas(slot.canvas, item, imgCache, accent);
      slot.texture.needsUpdate = true;
    }
  }

  function dispose() {
    maps.dispose();
    screenTexture.dispose();
    controller.controllerTexture.dispose();
    posterSlots.forEach((p) => p.texture.dispose());
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => m?.dispose());
      }
    });
  }

  return {
    root,
    walkableMeshes,
    seatDefs,
    seatGroups,
    screenGroup,
    screenMesh,
    screenTexture,
    screenCanvas,
    screenGlowLight,
    controllerGroup: controller.group,
    controllerDeckGroup: controller.deckGroup,
    controllerDisplayMesh: controller.controllerDisplayMesh,
    controllerTexture: controller.controllerTexture,
    controllerCanvas: controller.controllerCanvas,
    controllerAccentMat: controller.accentMat,
    posterSlots,
    sconceLights,
    sconceBulbMats,
    stepLedMats,
    ceilingLight,
    hemiLight,
    beamMesh,
    dustPoints,
    floorHeightAt,
    setAccentColor,
    updatePosterWall,
    dispose,
  };
}
