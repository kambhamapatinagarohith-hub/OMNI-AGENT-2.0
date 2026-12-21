import * as THREE from 'three';

export type ThreeModelPresetId = 'orbiter' | 'pavilion' | 'chronometer';
export type ThreeEnvPresetId = 'studio' | 'obsidian' | 'blueprint';

export interface ThreeModelPreset {
  id: ThreeModelPresetId;
  label: string;
  subtitle: string;
}

export interface ThreeEnvPreset {
  id: ThreeEnvPresetId;
  label: string;
  backgroundHex: number;
  fogHex: number;
  floorTintHex: number;
  floorGridHex: string;
  floorBgHex: string;
  keyColor: number;
  keyIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  exposure: number;
}

export const THREE_MODEL_PRESETS: ThreeModelPreset[] = [
  { id: 'orbiter', label: 'Orbiter', subtitle: 'Autonomous sensor drone' },
  { id: 'pavilion', label: 'Pavilion', subtitle: 'Cantilevered glass atrium' },
  { id: 'chronometer', label: 'Engine Core', subtitle: 'Layered turbine assembly' },
];

export const THREE_ENV_PRESETS: Record<ThreeEnvPresetId, ThreeEnvPreset> = {
  studio: {
    id: 'studio',
    label: 'Studio',
    backgroundHex: 0xdfe7f2,
    fogHex: 0xdfe7f2,
    floorTintHex: 0xffffff,
    floorGridHex: 'rgba(30, 41, 91, 0.14)',
    floorBgHex: '#e7edf6',
    keyColor: 0xfff3de,
    keyIntensity: 2.35,
    hemiSky: 0xdbeafe,
    hemiGround: 0x64748b,
    hemiIntensity: 1.05,
    exposure: 1.08,
  },
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian',
    backgroundHex: 0x0b1224,
    fogHex: 0x0b1224,
    floorTintHex: 0xffffff,
    floorGridHex: 'rgba(148, 197, 255, 0.16)',
    floorBgHex: '#0f172a',
    keyColor: 0xffe8c8,
    keyIntensity: 2.6,
    hemiSky: 0x60a5fa,
    hemiGround: 0x0f172a,
    hemiIntensity: 0.9,
    exposure: 1.15,
  },
  blueprint: {
    id: 'blueprint',
    label: 'Warm',
    backgroundHex: 0xeae2d6,
    fogHex: 0xeae2d6,
    floorTintHex: 0xffffff,
    floorGridHex: 'rgba(92, 64, 51, 0.14)',
    floorBgHex: '#efe8dd',
    keyColor: 0xffebd2,
    keyIntensity: 2.25,
    hemiSky: 0xcbe2f6,
    hemiGround: 0x7c6a57,
    hemiIntensity: 1.0,
    exposure: 1.06,
  },
};

export const THREE_ACCENT_SWATCHES = [
  { id: 'cobalt', label: 'Cobalt', hex: '#2563eb' },
  { id: 'indigo', label: 'Indigo', hex: '#4f46e5' },
  { id: 'teal', label: 'Teal', hex: '#0d9488' },
  { id: 'amber', label: 'Amber', hex: '#d97706' },
] as const;

export function resolveModelPresetId(id?: string): ThreeModelPresetId {
  if (id === 'pavilion' || id === 'chronometer' || id === 'orbiter') return id;
  return 'orbiter';
}

export function resolveEnvPresetId(id?: string): ThreeEnvPresetId {
  if (id === 'obsidian' || id === 'blueprint' || id === 'studio') return id;
  return 'studio';
}

export function createBrushedMetalMap(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 256);

  for (let y = 0; y < 256; y++) {
    const shade = 112 + Math.floor(Math.sin(y * 0.45) * 14 + (Math.random() * 20 - 10));
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

export function createStudioFloorTexture(
  bgHex: string,
  gridHex: string,
  maxAnisotropy: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = gridHex;
  ctx.lineWidth = 1.5;
  const step = 64;
  for (let i = 0; i <= 512; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createContactShadowDisc(): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 18, 128, 128, 120);
  grad.addColorStop(0, 'rgba(15, 23, 42, 0.52)');
  grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.18)');
  grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.CircleGeometry(2.6, 48);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  });
  const disc = new THREE.Mesh(geo, mat);
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.015;
  disc.name = 'contact-shadow';
  return disc;
}

export interface BuiltSceneModel {
  group: THREE.Group;
  animatedParts: THREE.Object3D[];
  accentMaterials: THREE.MeshStandardMaterial[];
  allMaterials: THREE.Material[];
}

function buildOrbiterModel(accentColor: string, bumpTex: THREE.CanvasTexture): BuiltSceneModel {
  const group = new THREE.Group();
  const animatedParts: THREE.Object3D[] = [];
  const accentMaterials: THREE.MeshStandardMaterial[] = [];
  const allMaterials: THREE.Material[] = [];

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.68,
    metalness: 0.15,
    bumpMap: bumpTex,
    bumpScale: 0.015,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.32,
    metalness: 0.85,
    bumpMap: bumpTex,
    bumpScale: 0.01,
  });
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.12,
    metalness: 0.9,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentColor),
    emissive: new THREE.Color(accentColor),
    emissiveIntensity: 0.55,
    roughness: 0.25,
    metalness: 0.35,
  });
  accentMaterials.push(accentMat);
  allMaterials.push(hullMat, alloyMat, lensMat, accentMat);

  // 1. Pedestal base seated flush at y=0
  const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.32, 0.16, 40), alloyMat);
  baseRing.position.y = 0.08;
  group.add(baseRing);

  const baseTrim = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.028, 12, 64), accentMat);
  baseTrim.rotation.x = Math.PI / 2;
  baseTrim.position.y = 0.16;
  group.add(baseTrim);

  // 2. Three angled landing struts connecting base to floating body assembly
  const strutGeo = new THREE.CylinderGeometry(0.038, 0.055, 0.92, 12);
  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI * 2) / 3;
    const strut = new THREE.Mesh(strutGeo, alloyMat);
    strut.position.set(Math.cos(angle) * 0.72, 0.56, Math.sin(angle) * 0.72);
    strut.rotation.z = Math.cos(angle) * 0.48;
    strut.rotation.x = -Math.sin(angle) * 0.48;
    group.add(strut);
  }

  // 3. Elevated drone assembly (animated gentle bob/rotate)
  const drone = new THREE.Group();
  drone.position.y = 1.55;
  group.add(drone);
  animatedParts.push(drone);

  // Primary lathed aerodynamic body shell
  const profile = [
    new THREE.Vector2(0.0, -0.45),
    new THREE.Vector2(0.45, -0.4),
    new THREE.Vector2(0.88, -0.15),
    new THREE.Vector2(1.02, 0.08),
    new THREE.Vector2(0.82, 0.38),
    new THREE.Vector2(0.38, 0.52),
    new THREE.Vector2(0.0, 0.54),
  ];
  const coreMesh = new THREE.Mesh(new THREE.LatheGeometry(profile, 36), hullMat);
  drone.add(coreMesh);

  // Equatorial machined collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(1.01, 0.065, 16, 48), alloyMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.04;
  drone.add(collar);

  // Recessed front optical visor housing & lens
  const visorBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.38, 0.24, 28), alloyMat);
  visorBezel.rotation.x = Math.PI / 2;
  visorBezel.position.set(0, 0.08, 0.88);
  drone.add(visorBezel);

  const lensSphere = new THREE.Mesh(new THREE.SphereGeometry(0.26, 28, 20), lensMat);
  lensSphere.scale.set(1, 1, 0.45);
  lensSphere.position.set(0, 0.08, 0.96);
  drone.add(lensSphere);

  const lensRing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.024, 12, 36), accentMat);
  lensRing.position.set(0, 0.08, 1.0);
  drone.add(lensRing);

  // Twin side thruster pods (secondary silhouette)
  const podGeo = new THREE.CapsuleGeometry(0.22, 0.58, 12, 20);
  const nozzleGeo = new THREE.TorusGeometry(0.16, 0.03, 10, 24);
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.32), alloyMat);
    arm.position.set(side * 1.12, 0.02, -0.04);
    drone.add(arm);

    const pod = new THREE.Mesh(podGeo, hullMat);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(side * 1.38, 0.02, -0.08);
    drone.add(pod);

    const glowRing = new THREE.Mesh(nozzleGeo, accentMat);
    glowRing.position.set(side * 1.38, 0.02, -0.52);
    drone.add(glowRing);
  }

  // Curved TubeGeometry halo antenna (accent detail)
  const arcPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    const angle = -Math.PI * 0.72 + t * Math.PI * 1.44;
    arcPts.push(new THREE.Vector3(Math.sin(angle) * 0.92, 0.62 + Math.cos(angle) * 0.32, -0.35));
  }
  const curve = new THREE.CatmullRomCurve3(arcPts);
  const halo = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.032, 10, false), alloyMat);
  drone.add(halo);

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  return { group, animatedParts, accentMaterials, allMaterials };
}

function buildPavilionModel(accentColor: string, bumpTex: THREE.CanvasTexture): BuiltSceneModel {
  const group = new THREE.Group();
  const animatedParts: THREE.Object3D[] = [];
  const accentMaterials: THREE.MeshStandardMaterial[] = [];
  const allMaterials: THREE.Material[] = [];

  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0xd8dee6,
    roughness: 0.85,
    metalness: 0.04,
    bumpMap: bumpTex,
    bumpScale: 0.02,
  });
  const timberMat = new THREE.MeshStandardMaterial({
    color: 0x8b6748,
    roughness: 0.72,
    metalness: 0.05,
    bumpMap: bumpTex,
    bumpScale: 0.018,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.3,
    metalness: 0.82,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x93c5fd,
    roughness: 0.08,
    metalness: 0.12,
    transparent: true,
    opacity: 0.38,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentColor),
    emissive: new THREE.Color(accentColor),
    emissiveIntensity: 0.35,
    roughness: 0.28,
    metalness: 0.35,
  });
  accentMaterials.push(accentMat);
  allMaterials.push(concreteMat, timberMat, steelMat, glassMat, accentMat);

  // Stepped concrete plinth seated flush at y=0
  const plinth1 = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.18, 3.1), concreteMat);
  plinth1.position.y = 0.09;
  group.add(plinth1);

  const plinth2 = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.14, 2.5), concreteMat);
  plinth2.position.y = 0.25;
  group.add(plinth2);

  // Warm timber interior deck
  const deck = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.06, 2.1), timberMat);
  deck.position.y = 0.35;
  group.add(deck);

  // Recessed glazed enclosure
  const glassCore = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.5, 1.6), glassMat);
  glassCore.position.y = 1.13;
  group.add(glassCore);

  // Interior architectural sculpture (focal point)
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.48, 24), concreteMat);
  pedestal.position.y = 0.62;
  group.add(pedestal);

  const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 1), accentMat);
  orb.position.y = 1.18;
  group.add(orb);
  animatedParts.push(orb);

  // Four structural steel colonnade columns
  const colGeo = new THREE.BoxGeometry(0.14, 1.56, 0.14);
  for (const x of [-1.45, 1.45]) {
    for (const z of [-0.95, 0.95]) {
      const col = new THREE.Mesh(colGeo, steelMat);
      col.position.set(x, 1.16, z);
      group.add(col);
    }
  }

  // Cantilevered architectural roof slab
  const roof = new THREE.Mesh(new THREE.BoxGeometry(4.45, 0.2, 3.0), concreteMat);
  roof.position.set(0.2, 2.02, 0);
  group.add(roof);

  // Dark steel fascia trim band
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.06, 3.05), steelMat);
  fascia.position.set(0.2, 2.12, 0);
  group.add(fascia);

  // Skylight louver array
  const louverGeo = new THREE.BoxGeometry(0.08, 0.09, 2.2);
  for (let i = -3; i <= 3; i++) {
    const louver = new THREE.Mesh(louverGeo, timberMat);
    louver.position.set(0.2 + i * 0.36, 2.2, 0);
    group.add(louver);
  }

  // Entrance step accent light bar
  const stepStrip = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.04, 0.06), accentMat);
  stepStrip.position.set(0, 0.2, 1.28);
  group.add(stepStrip);

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  return { group, animatedParts, accentMaterials, allMaterials };
}

function buildChronometerModel(accentColor: string, bumpTex: THREE.CanvasTexture): BuiltSceneModel {
  const group = new THREE.Group();
  const animatedParts: THREE.Object3D[] = [];
  const accentMaterials: THREE.MeshStandardMaterial[] = [];
  const allMaterials: THREE.Material[] = [];

  const graphiteMat = new THREE.MeshStandardMaterial({
    color: 0x263147,
    roughness: 0.72,
    metalness: 0.2,
    bumpMap: bumpTex,
    bumpScale: 0.015,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc99c55,
    roughness: 0.24,
    metalness: 0.88,
    bumpMap: bumpTex,
    bumpScale: 0.01,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4f0,
    roughness: 0.16,
    metalness: 0.92,
  });
  const domeMat = new THREE.MeshStandardMaterial({
    color: 0xbae6fd,
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.3,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentColor),
    emissive: new THREE.Color(accentColor),
    emissiveIntensity: 0.65,
    roughness: 0.22,
    metalness: 0.4,
  });
  accentMaterials.push(accentMat);
  allMaterials.push(graphiteMat, brassMat, chromeMat, domeMat, accentMat);

  // Base flange flush at y=0
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.65, 0.24, 48), graphiteMat);
  base.position.y = 0.12;
  group.add(base);

  const baseCollar = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.055, 12, 48), brassMat);
  baseCollar.rotation.x = Math.PI / 2;
  baseCollar.position.y = 0.24;
  group.add(baseCollar);

  // Outer stator housing
  const stator = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.24, 1.15, 36), graphiteMat);
  stator.position.y = 0.82;
  group.add(stator);

  // 8 radial cooling fins around stator
  const finGeo = new THREE.BoxGeometry(0.14, 0.98, 0.48);
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI * 2) / 8;
    const fin = new THREE.Mesh(finGeo, chromeMat);
    fin.position.set(Math.cos(angle) * 1.18, 0.82, Math.sin(angle) * 1.18);
    fin.rotation.y = -angle + Math.PI / 2;
    group.add(fin);
  }

  // Central rotating rotor + brass ring
  const rotor = new THREE.Group();
  rotor.position.y = 1.56;
  group.add(rotor);
  animatedParts.push(rotor);

  const rotorDisk = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 0.92, 0.16, 36), brassMat);
  rotor.add(rotorDisk);

  const gearSpokeGeo = new THREE.BoxGeometry(1.65, 0.1, 0.16);
  for (let i = 0; i < 3; i++) {
    const spoke = new THREE.Mesh(gearSpokeGeo, chromeMat);
    spoke.rotation.y = (i * Math.PI) / 3;
    spoke.position.y = 0.12;
    rotor.add(spoke);
  }

  const coreBeacon = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.42, 24), accentMat);
  coreBeacon.position.y = 0.24;
  rotor.add(coreBeacon);

  // Glowing power collar
  const accentRing = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.045, 14, 48), accentMat);
  accentRing.rotation.x = Math.PI / 2;
  accentRing.position.y = 1.44;
  group.add(accentRing);

  // Protective quartz dome
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1.06, 32, 20, 0, Math.PI * 2, 0, Math.PI / 2),
    domeMat,
  );
  dome.position.y = 1.44;
  group.add(dome);

  // Three curved power conduit tubes
  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI * 2) / 3 + Math.PI / 6;
    const pts = [
      new THREE.Vector3(Math.cos(angle) * 1.46, 0.2, Math.sin(angle) * 1.46),
      new THREE.Vector3(Math.cos(angle) * 1.62, 0.8, Math.sin(angle) * 1.62),
      new THREE.Vector3(Math.cos(angle) * 1.18, 1.38, Math.sin(angle) * 1.18),
    ];
    const conduit = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.05, 10, false),
      brassMat,
    );
    group.add(conduit);
  }

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  return { group, animatedParts, accentMaterials, allMaterials };
}

export function buildCompositeSceneModel(
  preset: ThreeModelPresetId,
  accentColor: string,
  bumpTex: THREE.CanvasTexture,
): BuiltSceneModel {
  switch (preset) {
    case 'pavilion':
      return buildPavilionModel(accentColor, bumpTex);
    case 'chronometer':
      return buildChronometerModel(accentColor, bumpTex);
    case 'orbiter':
    default:
      return buildOrbiterModel(accentColor, bumpTex);
  }
}

export function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry) geometries.add(obj.geometry);
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) materials.add(m);
      } else if (obj.material) {
        materials.add(obj.material);
      }
    }
  });
  for (const g of geometries) g.dispose();
  for (const m of materials) {
    const std = m as THREE.MeshStandardMaterial & { map?: THREE.Texture | null };
    std.map?.dispose();
    m.dispose();
  }
}
