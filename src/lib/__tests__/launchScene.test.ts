import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LAUNCH_SEQUENCE_MS,
  computeEnergyWaveY,
  computeNeuralLinks,
  computeSceneBudget,
  createAmbientParticles,
  createDataPackets,
  createDeterministicRng,
  createNeuralNodes,
  shouldSkipLaunchIntro,
  stepAmbientParticles,
  stepDataPackets,
  stepNeuralNodes,
} from '../launchScene';
import { OFFICIAL_BRANDING } from '../branding';

test('OFFICIAL_BRANDING contains all mandatory OMNI AGENT 2.0 cinematic launch copy', () => {
  assert.equal(OFFICIAL_BRANDING.productName, 'OMNI AGENT 2.0');
  assert.equal(OFFICIAL_BRANDING.heroTagline, 'THE NEXT EVOLUTION OF INTELLIGENCE.');
  assert.equal(OFFICIAL_BRANDING.primaryTagline, 'Simple Outside. Powerful Inside.');
  assert.equal(
    OFFICIAL_BRANDING.developerAttribution,
    'An Independent AI Innovation by K. Naga Rohith'
  );
  assert.equal(OFFICIAL_BRANDING.ownershipStatement, 'Conceptualised • Developed • Owned');
  assert.equal(
    OFFICIAL_BRANDING.secondaryBrandStatement,
    'BUILT WITH VISION. DRIVEN BY INNOVATION.'
  );
  assert.equal(OFFICIAL_BRANDING.secondaryTagline, 'Built with Vision. Driven by Innovation.');
});

test('LAUNCH_SEQUENCE_MS stages are strictly ordered and complete swiftly (< 2s)', () => {
  assert.ok(LAUNCH_SEQUENCE_MS.backdropMs <= LAUNCH_SEQUENCE_MS.particlesMs);
  assert.ok(LAUNCH_SEQUENCE_MS.particlesMs < LAUNCH_SEQUENCE_MS.networkMs);
  assert.ok(LAUNCH_SEQUENCE_MS.networkMs < LAUNCH_SEQUENCE_MS.titleMs);
  assert.ok(LAUNCH_SEQUENCE_MS.titleMs < LAUNCH_SEQUENCE_MS.taglineMs);
  assert.ok(LAUNCH_SEQUENCE_MS.taglineMs < LAUNCH_SEQUENCE_MS.actionsMs);
  assert.ok(LAUNCH_SEQUENCE_MS.actionsMs < LAUNCH_SEQUENCE_MS.attributionMs);
  assert.ok(LAUNCH_SEQUENCE_MS.attributionMs < LAUNCH_SEQUENCE_MS.statementMs);
  assert.ok(LAUNCH_SEQUENCE_MS.statementMs < LAUNCH_SEQUENCE_MS.totalMs);
  assert.ok(LAUNCH_SEQUENCE_MS.totalMs <= 2000);
});

test('computeSceneBudget scales cleanly across mobile, tablet, desktop, ambient, and reduced motion', () => {
  const mobile = computeSceneBudget(390, 844, false, 'hero');
  const tablet = computeSceneBudget(768, 1024, false, 'hero');
  const desktop = computeSceneBudget(1440, 900, false, 'hero');
  const ambient = computeSceneBudget(1440, 900, false, 'ambient');
  const reduced = computeSceneBudget(1440, 900, true, 'hero');

  assert.equal(mobile.tier, 'mobile');
  assert.equal(tablet.tier, 'tablet');
  assert.equal(desktop.tier, 'desktop');

  assert.ok(mobile.nodeCount < tablet.nodeCount && tablet.nodeCount < desktop.nodeCount);
  assert.ok(mobile.particleCount < desktop.particleCount);
  assert.ok(ambient.nodeCount < desktop.nodeCount);
  assert.ok(ambient.motionScale < desktop.motionScale);

  assert.equal(reduced.motionScale, 0);
  assert.equal(reduced.packetCount, 0);
  assert.ok(desktop.maxDpr <= 2);
});

test('deterministic RNG and node/particle creation produce valid bounded entities', () => {
  const rngA = createDeterministicRng(42);
  const rngB = createDeterministicRng(42);
  assert.equal(rngA(), rngB());
  assert.equal(rngA(), rngB());

  const nodesA = createNeuralNodes(1440, 900, 48, 12345);
  const nodesB = createNeuralNodes(1440, 900, 48, 12345);
  assert.equal(nodesA.length, 48);
  assert.deepEqual(nodesA, nodesB);

  for (const n of nodesA) {
    assert.ok(n.x >= 0 && n.x <= 1440);
    assert.ok(n.y >= 0 && n.y <= 900);
    assert.ok(n.z >= 0.25 && n.z <= 1.0);
    assert.ok(n.radius > 0);
  }

  const particles = createAmbientParticles(390, 844, 30, 999);
  assert.equal(particles.length, 30);
  for (const p of particles) {
    assert.ok(p.x >= 0 && p.x <= 390);
    assert.ok(p.y >= 0 && p.y <= 844);
    assert.ok(p.vy < 0, 'ambient dust particles should drift upward');
  }
});

test('stepNeuralNodes wraps out-of-bounds nodes and respects motionScale = 0', () => {
  const nodes = createNeuralNodes(800, 600, 6, 77);
  const snapX = nodes[0].x;
  const snapY = nodes[0].y;

  // Frozen under reduced motion
  stepNeuralNodes(nodes, 800, 600, 0.032, 0);
  assert.equal(nodes[0].x, snapX);
  assert.equal(nodes[0].y, snapY);

  // Force boundary wrap
  nodes[0].x = -30;
  nodes[0].vx = -10;
  nodes[1].y = 630;
  nodes[1].vy = 10;
  stepNeuralNodes(nodes, 800, 600, 0.032, 1, { x: 400, y: 300, active: true });
  assert.ok(nodes[0].x > 800, 'left overflow should wrap to right side');
  assert.ok(nodes[1].y < 0, 'bottom overflow should wrap to top side');

  const particles = createAmbientParticles(800, 600, 4, 88);
  particles[0].y = -12;
  stepAmbientParticles(particles, 800, 600, 0.032, 1);
  assert.ok(particles[0].y > 600, 'top particle overflow should wrap to bottom');
});

test('computeNeuralLinks caps per-node degree and data packets recycle cleanly', () => {
  const clustered = Array.from({ length: 10 }, (_, i) => ({
    id: i,
    x: 200 + (i % 3) * 15,
    y: 200 + Math.floor(i / 3) * 15,
    z: 0.7,
    vx: 0,
    vy: 0,
    radius: 2,
    phase: 0,
    hueMix: 0.5,
  }));

  const maxPerNode = 3;
  const links = computeNeuralLinks(clustered, 150, maxPerNode);
  assert.ok(links.length > 0);

  const degrees = new Map<number, number>();
  for (const link of links) {
    assert.ok(link.strength > 0 && link.strength <= 1);
    degrees.set(link.fromIndex, (degrees.get(link.fromIndex) ?? 0) + 1);
    degrees.set(link.toIndex, (degrees.get(link.toIndex) ?? 0) + 1);
  }
  for (const deg of degrees.values()) {
    assert.ok(deg <= maxPerNode, `degree ${deg} exceeded cap ${maxPerNode}`);
  }

  const packets = createDataPackets(8, 555);
  packets[0].progress = 0.99;
  const prevDir = packets[0].direction;
  stepDataPackets(packets, links.length, 0.05, 1);
  assert.ok(packets[0].progress >= 0 && packets[0].progress < 1);
  assert.ok(packets[0].linkIndex >= 0 && packets[0].linkIndex < links.length);
  assert.equal(packets[0].direction, prevDir === 1 ? -1 : 1);
});

test('computeEnergyWaveY returns finite horizon values and shouldSkipLaunchIntro parses flags', () => {
  for (let w = 0; w < 3; w++) {
    const yMid = computeEnergyWaveY(720, 1440, 900, 2.5, w);
    assert.ok(Number.isFinite(yMid));
    assert.ok(yMid > 300 && yMid < 650);
  }

  assert.equal(shouldSkipLaunchIntro('', false), false);
  assert.equal(shouldSkipLaunchIntro('', true), true);
  assert.equal(shouldSkipLaunchIntro('?autostart=1', false), true);
  assert.equal(shouldSkipLaunchIntro('?skipIntro=1', false), true);
  assert.equal(shouldSkipLaunchIntro('?foo=bar', false), false);
});
