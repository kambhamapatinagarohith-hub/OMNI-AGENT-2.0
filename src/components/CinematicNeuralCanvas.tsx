import { useEffect, useRef, useState } from 'react';
import launchBackdropUrl from '../assets/images/omni_launch_backdrop_1796461132713.jpg';
import {
  computeEnergyWaveY,
  computeNeuralLinks,
  computeSceneBudget,
  createAmbientParticles,
  createDataPackets,
  createNeuralNodes,
  stepAmbientParticles,
  stepDataPackets,
  stepNeuralNodes,
  type AmbientParticle,
  type DataPacket,
  type NeuralNode,
  type PointerInfluence,
  type SceneBudget,
} from '../lib/launchScene';

import type { ResolvedTheme } from '../lib/themeEngine';

interface CinematicNeuralCanvasProps {
  /** 'hero' gives full luminous neural depth; 'ambient' softens contrast for forms. */
  intensity: 'hero' | 'ambient';
  theme?: ResolvedTheme;
}

const TARGET_FRAME_INTERVAL_MS = 42; // ~24 fps gentle space drift — ultra-low CPU & battery draw

function createGlowSprite(isLight: boolean): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const sprite = document.createElement('canvas');
  sprite.width = 48;
  sprite.height = 48;
  const sctx = sprite.getContext('2d');
  if (!sctx) return null;
  const grad = sctx.createRadialGradient(24, 24, 0, 24, 24, 24);
  if (isLight) {
    grad.addColorStop(0, 'rgba(37, 99, 235, 0.52)');
    grad.addColorStop(0.32, 'rgba(14, 165, 233, 0.22)');
    grad.addColorStop(0.68, 'rgba(59, 130, 246, 0.06)');
    grad.addColorStop(1, 'rgba(59, 130, 246, 0)');
  } else {
    grad.addColorStop(0, 'rgba(125, 211, 252, 0.9)');
    grad.addColorStop(0.28, 'rgba(56, 189, 248, 0.36)');
    grad.addColorStop(0.65, 'rgba(37, 99, 235, 0.08)');
    grad.addColorStop(1, 'rgba(37, 99, 235, 0)');
  }
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 48, 48);
  return sprite;
}

export function CinematicNeuralCanvas({
  intensity,
  theme = 'dark',
}: CinematicNeuralCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const intensityRef = useRef<'hero' | 'ambient'>(intensity);
  const [imageFailed, setImageFailed] = useState(false);
  const isLight = theme === 'light';

  useEffect(() => {
    intensityRef.current = intensity;
  }, [intensity]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const glowSprite = createGlowSprite(isLight);

    const motionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    let reducedMotion = motionQuery?.matches ?? false;
    let width = Math.max(320, window.innerWidth);
    let height = Math.max(320, window.innerHeight);
    let dpr = 1;
    let budget: SceneBudget = computeSceneBudget(width, height, reducedMotion, intensityRef.current);
    let nodes: NeuralNode[] = [];
    let particles: AmbientParticle[] = [];
    let packets: DataPacket[] = [];
    let waveGradientPrimary: CanvasGradient | null = null;
    let waveGradientSecondary: CanvasGradient | null = null;
    let elapsedSec = 0;
    let lastTimestamp = 0;
    let rafId: number | null = null;
    let resizeTimer: number | null = null;
    let isDisposed = false;

    const pointer: PointerInfluence = { x: width * 0.5, y: height * 0.5, active: false };

    const buildWaveGradient = (w: number, alpha: number) => {
      const g = ctx.createLinearGradient(0, 0, w, 0);
      if (isLight) {
        g.addColorStop(0, 'rgba(37, 99, 235, 0)');
        g.addColorStop(0.16, `rgba(29, 78, 216, ${(alpha * 0.72).toFixed(3)})`);
        g.addColorStop(0.38, `rgba(2, 132, 199, ${(alpha * 0.34).toFixed(3)})`);
        g.addColorStop(0.5, `rgba(59, 130, 246, ${(alpha * 0.16).toFixed(3)})`);
        g.addColorStop(0.62, `rgba(2, 132, 199, ${(alpha * 0.34).toFixed(3)})`);
        g.addColorStop(0.84, `rgba(29, 78, 216, ${(alpha * 0.72).toFixed(3)})`);
        g.addColorStop(1, 'rgba(37, 99, 235, 0)');
        return g;
      }
      g.addColorStop(0, 'rgba(37, 99, 235, 0)');
      g.addColorStop(0.16, `rgba(56, 189, 248, ${alpha.toFixed(3)})`);
      g.addColorStop(0.38, `rgba(96, 165, 250, ${(alpha * 0.44).toFixed(3)})`);
      g.addColorStop(0.5, `rgba(147, 197, 253, ${(alpha * 0.25).toFixed(3)})`);
      g.addColorStop(0.62, `rgba(96, 165, 250, ${(alpha * 0.44).toFixed(3)})`);
      g.addColorStop(0.84, `rgba(56, 189, 248, ${alpha.toFixed(3)})`);
      g.addColorStop(1, 'rgba(37, 99, 235, 0)');
      return g;
    };

    const rebuildScene = () => {
      width = Math.max(320, window.innerWidth);
      height = Math.max(320, window.innerHeight);
      budget = computeSceneBudget(width, height, reducedMotion, intensityRef.current);
      dpr = Math.min(window.devicePixelRatio || 1, budget.maxDpr);

      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      waveGradientPrimary = buildWaveGradient(width, 0.36);
      waveGradientSecondary = buildWaveGradient(width, 0.2);

      nodes = createNeuralNodes(width, height, budget.nodeCount, 20260201);
      particles = createAmbientParticles(width, height, budget.particleCount, 20260909);
      packets = createDataPackets(budget.packetCount, 20260777);
    };

    const drawFrame = (timeSec: number) => {
      const mode = intensityRef.current;
      const globalAlpha = mode === 'ambient' ? 0.45 : 1;
      ctx.clearRect(0, 0, width, height);

      // 1. Subtle holographic digital energy waves along the horizon wings
      const stepX = width < 640 ? 28 : 24;
      ctx.save();
      ctx.globalAlpha = globalAlpha;
      for (let w = 0; w < budget.waveCount; w++) {
        const strokeGrad = w === 1 ? waveGradientPrimary : waveGradientSecondary;
        if (!strokeGrad) continue;
        ctx.beginPath();
        for (let x = 0; x <= width + stepX; x += stepX) {
          const clampedX = Math.min(width, x);
          const y = computeEnergyWaveY(clampedX, width, height, timeSec, w);
          if (x === 0) ctx.moveTo(clampedX, y);
          else ctx.lineTo(clampedX, y);
        }
        ctx.strokeStyle = strokeGrad;
        ctx.lineWidth = w === 1 ? 1.5 : 1.0;
        ctx.stroke();
      }
      ctx.restore();

      // 2. Interconnected AI neural network edges (softened inside title focus zone)
      const links = computeNeuralLinks(nodes, budget.maxLinkDistance, budget.maxLinksPerNode);
      const centerX = width * 0.5;
      const centerY = height * 0.48;
      const safeRx = width * 0.25;
      const safeRy = height * 0.19;

      for (let i = 0; i < links.length; i++) {
        const link = links[i];
        const a = nodes[link.fromIndex];
        const b = nodes[link.toIndex];

        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        const centerDist = Math.hypot((mx - centerX) / safeRx, (my - centerY) / safeRy);
        const focusMask = centerDist < 1 ? 0.22 + centerDist * 0.78 : 1;

        const alpha = Math.min(0.68, link.strength * 0.68) * globalAlpha * focusMask;
        if (alpha < 0.02) continue;

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = isLight
          ? link.depth > 0.6
            ? '#0284c7'
            : '#2563eb'
          : link.depth > 0.6
            ? '#7dd3fc'
            : '#3b82f6';
        ctx.globalAlpha = isLight ? alpha * 0.58 : alpha;
        ctx.lineWidth = 0.75 + link.depth * 0.65;
        ctx.stroke();
      }

      // 3. Futuristic interconnected data stream packets gliding along active links
      if (links.length > 0 && packets.length > 0) {
        for (let i = 0; i < packets.length; i++) {
          const pkt = packets[i];
          const link = links[pkt.linkIndex % links.length];
          if (!link) continue;
          const a = nodes[link.fromIndex];
          const b = nodes[link.toIndex];
          const t = pkt.direction === 1 ? pkt.progress : 1 - pkt.progress;
          const tTail = Math.max(0, Math.min(1, t - pkt.direction * 0.18));

          const px = a.x + (b.x - a.x) * t;
          const py = a.y + (b.y - a.y) * t;
          const tx = a.x + (b.x - a.x) * tTail;
          const ty = a.y + (b.y - a.y) * tTail;

          const edgeFade = Math.sin(pkt.progress * Math.PI);
          const pktAlpha =
            edgeFade * Math.min(1, link.strength * 2.5) * (isLight ? 0.62 : 0.95) * globalAlpha;
          if (pktAlpha < 0.03) continue;

          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(px, py);
          ctx.strokeStyle = isLight ? '#2563eb' : '#7dd3fc';
          ctx.globalAlpha = pktAlpha * 0.68;
          ctx.lineWidth = pkt.size * 1.05;
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(px, py, pkt.size * 1.25, 0, Math.PI * 2);
          ctx.fillStyle = isLight ? '#1d4ed8' : '#e0f2fe';
          ctx.globalAlpha = pktAlpha;
          ctx.fill();
        }
      }

      // 4. Neural nodes with pre-rendered holographic depth halos (zero per-frame gradient allocs)
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const pulse = 0.82 + Math.sin(n.phase) * 0.18;
        const centerDist = Math.hypot((n.x - centerX) / safeRx, (n.y - centerY) / safeRy);
        const focusMask = centerDist < 1 ? 0.34 + centerDist * 0.66 : 1;
        const coreAlpha =
          Math.min(0.95, (0.48 + n.z * 0.5) * pulse) *
          globalAlpha *
          focusMask *
          (isLight ? 0.68 : 1);

        if (glowSprite && n.z > 0.42) {
          const haloSize = n.radius * 11;
          ctx.globalAlpha = coreAlpha * 0.68;
          ctx.drawImage(glowSprite, n.x - haloSize * 0.5, n.y - haloSize * 0.5, haloSize, haloSize);
        }

        ctx.beginPath();
        ctx.arc(n.x, n.y, n.radius * 1.08, 0, Math.PI * 2);
        ctx.fillStyle = isLight
          ? n.hueMix > 0.5
            ? '#0284c7'
            : '#1d4ed8'
          : n.hueMix > 0.5
            ? '#e0f2fe'
            : '#60a5fa';
        ctx.globalAlpha = coreAlpha;
        ctx.fill();
      }

      // 5. Rising glowing electric-blue technological micro-particles
      ctx.fillStyle = isLight ? '#3b82f6' : '#bae6fd';
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const twinkle = 0.72 + Math.sin(p.phase * 1.4) * 0.28;
        ctx.globalAlpha =
          Math.min(0.92, p.alpha * (isLight ? 0.62 : 1.25)) * twinkle * globalAlpha;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * 1.06, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalAlpha = 1;
      return links.length;
    };

    let frameTimer: number | null = null;

    const scheduleNextFrame = () => {
      if (isDisposed || reducedMotion) return;
      frameTimer = window.setTimeout(() => {
        frameTimer = null;
        if (isDisposed || reducedMotion) return;
        rafId = window.requestAnimationFrame(tick);
      }, TARGET_FRAME_INTERVAL_MS);
    };

    const tick = (timestamp: number) => {
      rafId = null;
      if (isDisposed) return;

      if (document.hidden) {
        lastTimestamp = timestamp;
        scheduleNextFrame();
        return;
      }

      const dtSeconds = lastTimestamp ? Math.min(0.06, (timestamp - lastTimestamp) / 1000) : 0.042;
      lastTimestamp = timestamp;

      const scale = reducedMotion ? 0 : intensityRef.current === 'ambient' ? 0.5 : 1;
      elapsedSec += dtSeconds * scale;

      stepNeuralNodes(nodes, width, height, dtSeconds, scale, pointer);
      stepAmbientParticles(particles, width, height, dtSeconds, scale);
      const linkCount = drawFrame(elapsedSec);
      stepDataPackets(packets, linkCount, dtSeconds, scale);

      scheduleNextFrame();
    };

    const startLoop = () => {
      if (frameTimer !== null) {
        window.clearTimeout(frameTimer);
        frameTimer = null;
      }
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      drawFrame(elapsedSec);
      if (!reducedMotion) {
        lastTimestamp = 0;
        scheduleNextFrame();
      }
    };

    const handleResize = () => {
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (isDisposed) return;
        rebuildScene();
        drawFrame(elapsedSec);
      }, 120);
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;
    };

    const handlePointerLeave = () => {
      pointer.active = false;
    };

    const handleMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      rebuildScene();
      startLoop();
    };

    rebuildScene();
    startLoop();

    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave, { passive: true });
    motionQuery?.addEventListener('change', handleMotionChange);

    return () => {
      isDisposed = true;
      if (frameTimer !== null) window.clearTimeout(frameTimer);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (resizeTimer !== null) window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
      motionQuery?.removeEventListener('change', handleMotionChange);
    };
  }, [isLight]);

  return (
    <div
      aria-hidden="true"
      className={`${
        isLight ? 'omni-launch-bg-light' : 'omni-launch-bg-fallback'
      } pointer-events-none fixed inset-0 overflow-hidden select-none transition-colors duration-300`}
    >
      {/* Generated cinematic widescreen atmospheric backdrop (shown in dark mode) */}
      {!imageFailed && !isLight && (
        <div
          className={`absolute inset-0 transition-opacity duration-500 ${
            intensity === 'ambient' ? 'opacity-40' : 'opacity-100'
          }`}
        >
          <img
            src={launchBackdropUrl}
            alt=""
            referrerPolicy="no-referrer"
            decoding="async"
            onError={() => setImageFailed(true)}
            className="omni-anim-backdrop absolute inset-0 h-full w-full object-cover object-center"
          />
        </div>
      )}

      {/* Subtle volumetric sapphire atmospheric glow */}
      <div
        className={`absolute inset-0 transition-opacity duration-500 ${
          intensity === 'ambient' ? 'opacity-45' : 'opacity-100'
        } ${
          isLight
            ? 'bg-[radial-gradient(ellipse_56%_44%_at_50%_47%,rgba(37,99,235,0.12)_0%,rgba(14,165,233,0.06)_44%,transparent_74%)]'
            : 'bg-[radial-gradient(ellipse_56%_44%_at_50%_47%,rgba(37,99,235,0.22)_0%,rgba(14,116,144,0.08)_42%,transparent_72%)]'
        }`}
      />

      {/* Lightweight live 2D neural network, electric-blue particles & digital energy waves */}
      <canvas
        ref={canvasRef}
        data-testid="omni-neural-canvas"
        className="omni-anim-canvas absolute inset-0 h-full w-full"
      />

      {/* Fine top & bottom cinematic vignette scrim for unmistakable text legibility */}
      {isLight ? (
        <>
          <div
            className={`absolute inset-0 transition-opacity duration-500 ${
              intensity === 'ambient'
                ? 'bg-gradient-to-b from-white/75 via-[#f4f8ff]/68 to-[#e8f1ff]/82'
                : 'bg-gradient-to-b from-white/55 via-transparent to-[#e4efff]/72'
            }`}
          />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_48%,rgba(255,255,255,0.52)_0%,transparent_58%,rgba(191,219,254,0.34)_100%)]" />
        </>
      ) : (
        <>
          <div
            className={`absolute inset-0 transition-opacity duration-500 ${
              intensity === 'ambient'
                ? 'bg-gradient-to-b from-[#01040d]/85 via-[#020817]/74 to-[#01040d]/92'
                : 'bg-gradient-to-b from-[#01030a]/78 via-[#020612]/28 to-[#01030a]/88'
            }`}
          />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_48%,transparent_26%,rgba(1,3,10,0.72)_100%)]" />
        </>
      )}
    </div>
  );
}
