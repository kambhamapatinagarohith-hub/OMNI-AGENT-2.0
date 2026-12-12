/**
 * Pure deterministic geometry, budgeting, and choreography utilities for the
 * OMNI AGENT 2.0 cinematic launch backdrop (zero DOM/browser dependencies).
 */

export interface LaunchSequenceTimings {
  backdropMs: number;
  particlesMs: number;
  networkMs: number;
  crestMs: number;
  titleMs: number;
  dividerMs: number;
  taglineMs: number;
  actionsMs: number;
  attributionMs: number;
  statementMs: number;
  totalMs: number;
}

export const LAUNCH_SEQUENCE_MS: Readonly<LaunchSequenceTimings> = {
  backdropMs: 0,
  particlesMs: 80,
  networkMs: 200,
  crestMs: 280,
  titleMs: 420,
  dividerMs: 640,
  taglineMs: 760,
  actionsMs: 980,
  attributionMs: 1160,
  statementMs: 1320,
  totalMs: 1620,
};

export interface SceneBudget {
  tier: 'mobile' | 'tablet' | 'desktop';
  nodeCount: number;
  particleCount: number;
  packetCount: number;
  waveCount: number;
  maxLinkDistance: number;
  maxLinksPerNode: number;
  maxDpr: number;
  motionScale: number;
}

export interface NeuralNode {
  id: number;
  x: number;
  y: number;
  /** Depth in [0.25, 1.0]; larger values are visually closer and brighter. */
  z: number;
  vx: number;
  vy: number;
  radius: number;
  phase: number;
  hueMix: number;
}

export interface AmbientParticle {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  vy: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  alpha: number;
}

export interface NeuralLink {
  fromIndex: number;
  toIndex: number;
  strength: number;
  depth: number;
}

export interface DataPacket {
  id: number;
  linkIndex: number;
  /** Normalized progress in [0, 1] along the assigned link. */
  progress: number;
  speed: number;
  direction: 1 | -1;
  size: number;
}

export interface PointerInfluence {
  x: number;
  y: number;
  active: boolean;
}

/**
 * Deterministic mulberry32 PRNG for reproducible neural constellation layouts.
 */
export function createDeterministicRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes responsive rendering budgets keeping frame cost lightweight on mobile
 * devices and honoring prefers-reduced-motion.
 */
export function computeSceneBudget(
  viewportWidth: number,
  viewportHeight: number,
  reducedMotion: boolean,
  intensity: 'hero' | 'ambient' = 'hero'
): SceneBudget {
  const safeW = Math.max(320, Math.round(viewportWidth));
  const safeH = Math.max(320, Math.round(viewportHeight));
  const diag = Math.hypot(safeW, safeH);
  const ambientFactor = intensity === 'ambient' ? 0.68 : 1;

  let tier: SceneBudget['tier'] = 'desktop';
  let baseNodes = 64;
  let baseParticles = 74;
  let basePackets = 16;
  let maxLinkDistance = Math.min(250, Math.max(175, Math.round(diag * 0.145)));
  let maxLinksPerNode = 4;
  let maxDpr = 2;

  if (safeW < 640) {
    tier = 'mobile';
    baseNodes = 30;
    baseParticles = 38;
    basePackets = 8;
    maxLinkDistance = Math.min(168, Math.max(124, Math.round(diag * 0.17)));
    maxLinksPerNode = 3;
    maxDpr = 1.75;
  } else if (safeW < 1024) {
    tier = 'tablet';
    baseNodes = 46;
    baseParticles = 54;
    basePackets = 12;
    maxLinkDistance = Math.min(210, Math.max(150, Math.round(diag * 0.155)));
    maxLinksPerNode = 4;
    maxDpr = 2;
  }

  return {
    tier,
    nodeCount: Math.max(12, Math.round(baseNodes * ambientFactor)),
    particleCount: Math.max(16, Math.round(baseParticles * ambientFactor)),
    packetCount: reducedMotion ? 0 : Math.max(4, Math.round(basePackets * ambientFactor)),
    waveCount: intensity === 'ambient' ? 2 : 3,
    maxLinkDistance,
    maxLinksPerNode,
    maxDpr,
    motionScale: reducedMotion ? 0 : intensity === 'ambient' ? 0.55 : 1,
  };
}

/**
 * Generates interconnected 3D-depth neural network nodes with gentle center framing
 * so the monumental title zone stays visually serene and legible.
 */
export function createNeuralNodes(
  width: number,
  height: number,
  count: number,
  seed = 20260201
): NeuralNode[] {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const rng = createDeterministicRng(seed);
  const nodes: NeuralNode[] = [];

  for (let i = 0; i < count; i++) {
    let x = rng() * safeW;
    let y = rng() * safeH;

    // Softly nudge ~60% of nodes out of the tight central text core into the framing aura
    const nx = (x - safeW * 0.5) / (safeW * 0.3);
    const ny = (y - safeH * 0.48) / (safeH * 0.22);
    const distFromTitleCore = Math.hypot(nx, ny);
    if (distFromTitleCore < 0.72 && rng() < 0.7) {
      const angle = rng() * Math.PI * 2;
      const ringRadiusX = safeW * (0.24 + rng() * 0.24);
      const ringRadiusY = safeH * (0.22 + rng() * 0.26);
      x = Math.min(safeW - 8, Math.max(8, safeW * 0.5 + Math.cos(angle) * ringRadiusX));
      y = Math.min(safeH - 8, Math.max(8, safeH * 0.48 + Math.sin(angle) * ringRadiusY));
    }

    const z = 0.28 + rng() * 0.72;
    const speed = (6 + rng() * 14) * (0.45 + z * 0.55);
    const dir = rng() * Math.PI * 2;

    nodes.push({
      id: i,
      x,
      y,
      z,
      vx: Math.cos(dir) * speed,
      vy: Math.sin(dir) * speed,
      radius: 1.15 + z * 1.95,
      phase: rng() * Math.PI * 2,
      hueMix: rng(),
    });
  }

  return nodes;
}

/**
 * Generates rising micro-scale glowing electric-blue dust particles.
 */
export function createAmbientParticles(
  width: number,
  height: number,
  count: number,
  seed = 20260909
): AmbientParticle[] {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const rng = createDeterministicRng(seed);
  const particles: AmbientParticle[] = [];

  for (let i = 0; i < count; i++) {
    const z = 0.2 + rng() * 0.8;
    particles.push({
      id: i,
      x: rng() * safeW,
      y: rng() * safeH,
      z,
      radius: 0.65 + z * 1.45,
      vy: -(4.5 + rng() * 11) * (0.4 + z * 0.6),
      swayAmp: 3 + rng() * 9,
      swayFreq: 0.25 + rng() * 0.55,
      phase: rng() * Math.PI * 2,
      alpha: 0.18 + z * 0.58,
    });
  }

  return particles;
}

/**
 * Advances neural nodes smoothly with toroidal edge wrap and optional subtle pointer parallax.
 */
export function stepNeuralNodes(
  nodes: NeuralNode[],
  width: number,
  height: number,
  dtSeconds: number,
  motionScale = 1,
  pointer?: PointerInfluence
): void {
  if (motionScale <= 0 || dtSeconds <= 0) return;
  const dt = Math.min(0.05, dtSeconds) * motionScale;
  const margin = 24;

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    let px = 0;
    let py = 0;

    if (pointer?.active) {
      const dx = pointer.x - node.x;
      const dy = pointer.y - node.y;
      const distSq = dx * dx + dy * dy;
      const influenceRadius = 210;
      if (distSq > 9 && distSq < influenceRadius * influenceRadius) {
        const dist = Math.sqrt(distSq);
        const pull = (1 - dist / influenceRadius) * 10 * node.z;
        px = (dx / dist) * pull;
        py = (dy / dist) * pull;
      }
    }

    node.x += (node.vx + px) * dt;
    node.y += (node.vy + py) * dt;
    node.phase += dt * (0.9 + node.z * 0.7);

    if (node.x < -margin) node.x = width + margin;
    else if (node.x > width + margin) node.x = -margin;

    if (node.y < -margin) node.y = height + margin;
    else if (node.y > height + margin) node.y = -margin;
  }
}

/**
 * Advances ambient electric-blue particles gently upward across the frame.
 */
export function stepAmbientParticles(
  particles: AmbientParticle[],
  width: number,
  height: number,
  dtSeconds: number,
  motionScale = 1
): void {
  if (motionScale <= 0 || dtSeconds <= 0) return;
  const dt = Math.min(0.05, dtSeconds) * motionScale;

  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    p.y += p.vy * dt;
    p.phase += dt * p.swayFreq * Math.PI * 2;
    p.x += Math.sin(p.phase) * p.swayAmp * dt * 0.35;

    if (p.y < -10) {
      p.y = height + 10;
    } else if (p.y > height + 10) {
      p.y = -10;
    }

    if (p.x < -10) {
      p.x = width + 10;
    } else if (p.x > width + 10) {
      p.x = -10;
    }
  }
}

/**
 * Computes distance-weighted synaptic connections with per-node degree capping so
 * the neural mesh remains sleek, futuristic, and lightweight to render.
 */
export function computeNeuralLinks(
  nodes: readonly NeuralNode[],
  maxDistance: number,
  maxLinksPerNode: number
): NeuralLink[] {
  if (nodes.length < 2 || maxDistance <= 0 || maxLinksPerNode <= 0) return [];
  const maxDistSq = maxDistance * maxDistance;
  const degrees = new Int16Array(nodes.length);
  const links: NeuralLink[] = [];

  for (let i = 0; i < nodes.length; i++) {
    if (degrees[i] >= maxLinksPerNode) continue;
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      if (degrees[i] >= maxLinksPerNode) break;
      if (degrees[j] >= maxLinksPerNode) continue;
      const b = nodes[j];
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const distSq = dx * dx + dy * dy;
      if (distSq <= maxDistSq) {
        const ratio = 1 - Math.sqrt(distSq) / maxDistance;
        const depth = (a.z + b.z) * 0.5;
        links.push({
          fromIndex: i,
          toIndex: j,
          strength: ratio * ratio * (0.35 + depth * 0.65),
          depth,
        });
        degrees[i]++;
        degrees[j]++;
      }
    }
  }

  return links;
}

/**
 * Creates luminous data stream packets that travel along live neural connections.
 */
export function createDataPackets(count: number, seed = 20260777): DataPacket[] {
  const rng = createDeterministicRng(seed);
  const packets: DataPacket[] = [];
  for (let i = 0; i < count; i++) {
    packets.push({
      id: i,
      linkIndex: i * 3,
      progress: rng(),
      speed: 0.24 + rng() * 0.34,
      direction: rng() > 0.5 ? 1 : -1,
      size: 1.5 + rng() * 1.4,
    });
  }
  return packets;
}

/**
 * Steps data stream packets along available links, reassigning smoothly at endpoints.
 */
export function stepDataPackets(
  packets: DataPacket[],
  linkCount: number,
  dtSeconds: number,
  motionScale = 1
): void {
  if (linkCount <= 0 || motionScale <= 0 || dtSeconds <= 0) return;
  const dt = Math.min(0.05, dtSeconds) * motionScale;

  for (let i = 0; i < packets.length; i++) {
    const pkt = packets[i];
    pkt.progress += pkt.speed * dt;
    if (pkt.progress >= 1) {
      pkt.progress = pkt.progress - Math.floor(pkt.progress);
      pkt.linkIndex = (pkt.linkIndex + 7 + (i % 5)) % linkCount;
      pkt.direction = pkt.direction === 1 ? -1 : 1;
    } else if (pkt.linkIndex >= linkCount) {
      pkt.linkIndex = pkt.linkIndex % linkCount;
    }
  }
}

/**
 * Evaluates vertical position for subtle layered holographic horizon energy waves.
 */
export function computeEnergyWaveY(
  x: number,
  width: number,
  height: number,
  timeSeconds: number,
  waveIndex: number
): number {
  const safeW = Math.max(1, width);
  const u = x / safeW;
  const baseline = height * (0.52 + (waveIndex - 1) * 0.055);
  const envelope = Math.sin(u * Math.PI);
  const freqA = 2.1 + waveIndex * 0.55;
  const freqB = 4.6 + waveIndex * 0.9;
  const ampA = height * (0.018 + waveIndex * 0.005);
  const ampB = height * (0.007 + waveIndex * 0.0025);
  const primary = Math.sin(u * Math.PI * freqA + timeSeconds * (0.36 + waveIndex * 0.09) + waveIndex * 1.4) * ampA;
  const harmonic = Math.cos(u * Math.PI * freqB - timeSeconds * (0.24 + waveIndex * 0.06) + waveIndex * 0.7) * ampB;
  return baseline + (primary + harmonic) * (0.25 + envelope * 0.75);
}

/**
 * Determines whether the launch animation should settle immediately based on
 * query params (?autostart=1 or ?skipIntro=1) or system reduced-motion setting.
 */
export function shouldSkipLaunchIntro(search: string, reducedMotion: boolean): boolean {
  if (reducedMotion) return true;
  if (!search) return false;
  const params = new URLSearchParams(search);
  return params.get('autostart') === '1' || params.get('skipIntro') === '1';
}
