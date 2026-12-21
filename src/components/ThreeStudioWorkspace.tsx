import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  Pause,
  Play,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  buildCompositeSceneModel,
  createBrushedMetalMap,
  createContactShadowDisc,
  createStudioFloorTexture,
  disposeObjectTree,
  resolveEnvPresetId,
  resolveModelPresetId,
  THREE_ACCENT_SWATCHES,
  THREE_ENV_PRESETS,
  THREE_MODEL_PRESETS,
  type BuiltSceneModel,
  type ThreeEnvPresetId,
  type ThreeModelPresetId,
} from '../lib/threeScenes';
import {
  deleteScene3dFromSql,
  fetchSqlSummary,
  saveScene3dToSql,
  type SavedScene3dRow,
} from '../lib/studioClient';

interface ThreeStudioWorkspaceProps {
  isGuest?: boolean;
  onRequestSignIn?: () => void;
  onSendToChat: (promptText: string) => void;
  onNotify: (tone: 'info' | 'success' | 'error' | 'warning', message: string) => void;
}

const DEFAULT_CAMERA_POS = new THREE.Vector3(4.6, 3.2, 5.4);
const DEFAULT_TARGET = new THREE.Vector3(0, 1.05, 0);

function detectSoftwareWebGl(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const info = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
    return /SwiftShader|llvmpipe|Software|Mesa OffScreen/i.test(info);
  } catch {
    return false;
  }
}

export function ThreeStudioWorkspace({
  isGuest = false,
  onRequestSignIn,
  onSendToChat,
  onNotify,
}: ThreeStudioWorkspaceProps) {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);

  const [modelPreset, setModelPreset] = useState<ThreeModelPresetId>('orbiter');
  const [envPreset, setEnvPreset] = useState<ThreeEnvPresetId>('studio');
  const [accentColor, setAccentColor] = useState<string>('#2563eb');
  const [wireframe, setWireframe] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);
  const [dockExpanded, setDockExpanded] = useState(true);
  const [savedScenes, setSavedScenes] = useState<SavedScene3dRow[]>([]);
  const [showSavedDrawer, setShowSavedDrawer] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Refs for imperative Three.js lifecycle (prevents tearing down WebGL on React state updates)
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight | null>(null);
  const floorMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const bumpTexRef = useRef<THREE.CanvasTexture | null>(null);
  const activeModelRef = useRef<BuiltSceneModel | null>(null);
  const requestRenderRef = useRef<() => void>(() => undefined);
  const autoRotateRef = useRef(autoRotate);
  const accentRef = useRef(accentColor);
  const wireframeRef = useRef(wireframe);

  autoRotateRef.current = autoRotate;
  accentRef.current = accentColor;
  wireframeRef.current = wireframe;

  const loadSavedScenes = useCallback(async () => {
    try {
      const summary = await fetchSqlSummary();
      if (summary) {
        setSavedScenes(summary.scenes ?? []);
      }
    } catch {
      // Omit when signed out
    }
  }, []);

  useEffect(() => {
    void loadSavedScenes();
  }, [loadSavedScenes]);

  // Mount WebGLRenderer once
  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
    } catch {
      setWebglError('WebGL is unavailable in this browser environment.');
      return;
    }

    const isSoftGl = detectSoftwareWebGl(renderer);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = THREE_ENV_PRESETS.studio.exposure;
    renderer.setPixelRatio(isSoftGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftGl;
    if (!isSoftGl) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.setAttribute('data-testid', 'three-studio-canvas');
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    const initialEnv = THREE_ENV_PRESETS.studio;
    scene.background = new THREE.Color(initialEnv.backgroundHex);
    scene.fog = new THREE.FogExp2(initialEnv.fogHex, 0.032);
    sceneRef.current = scene;

    // Studio IBL environment via RoomEnvironment (no external HDR)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 120);
    camera.position.copy(DEFAULT_CAMERA_POS);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.target.copy(DEFAULT_TARGET);
    controls.minDistance = 2.6;
    controls.maxDistance = 16;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.update();
    controlsRef.current = controls;

    // Warm key + cool HemisphereLight fill
    const keyLight = new THREE.DirectionalLight(initialEnv.keyColor, initialEnv.keyIntensity);
    keyLight.position.set(6, 9, 5);
    if (!isSoftGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 25;
      keyLight.shadow.camera.left = -5.5;
      keyLight.shadow.camera.right = 5.5;
      keyLight.shadow.camera.top = 5.5;
      keyLight.shadow.camera.bottom = -5.5;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);
    keyLightRef.current = keyLight;

    const hemiLight = new THREE.HemisphereLight(
      initialEnv.hemiSky,
      initialEnv.hemiGround,
      initialEnv.hemiIntensity,
    );
    scene.add(hemiLight);
    hemiLightRef.current = hemiLight;

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const floorTex = createStudioFloorTexture(
      initialEnv.floorBgHex,
      initialEnv.floorGridHex,
      maxAniso,
    );
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: floorTex,
      roughness: 0.9,
      metalness: 0.05,
    });
    floorMatRef.current = floorMat;

    const floorMesh = new THREE.Mesh(new THREE.CircleGeometry(32, 64), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const contactShadow = createContactShadowDisc();
    scene.add(contactShadow);

    const bumpTex = createBrushedMetalMap();
    bumpTexRef.current = bumpTex;

    const initialModel = buildCompositeSceneModel('orbiter', accentRef.current, bumpTex);
    scene.add(initialModel.group);
    activeModelRef.current = initialModel;

    if (!isSoftGl) {
      renderer.compile(scene, camera);
    }

    let rafId = 0;
    let softTimerId = 0;
    let disposed = false;
    let needsRender = true;
    let lastTime = performance.now();
    let elapsed = 0;

    const renderFrame = (now: number) => {
      if (disposed) return;
      rafId = 0;
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      elapsed += dt;

      if (autoRotateRef.current && activeModelRef.current) {
        activeModelRef.current.group.rotation.y += dt * 0.28;
        for (const part of activeModelRef.current.animatedParts) {
          part.rotation.y += dt * 0.45;
          part.position.y += Math.sin(elapsed * 2.2) * 0.0008;
        }
        needsRender = true;
      }

      const dampingChanged = controls.update();
      if (needsRender || dampingChanged) {
        renderer.render(scene, camera);
        needsRender = false;
      }

      if (autoRotateRef.current || dampingChanged) {
        if (isSoftGl) {
          softTimerId = window.setTimeout(() => {
            if (!disposed) rafId = requestAnimationFrame(renderFrame);
          }, 90);
        } else {
          rafId = requestAnimationFrame(renderFrame);
        }
      }
    };

    const scheduleRender = () => {
      if (disposed) return;
      needsRender = true;
      if (!rafId) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };
    requestRenderRef.current = scheduleRender;

    controls.addEventListener('change', scheduleRender);
    scheduleRender();

    const onResize = () => {
      if (disposed || !container) return;
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      scheduleRender();
    };

    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (softTimerId) clearTimeout(softTimerId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', scheduleRender);
      controls.dispose();
      if (activeModelRef.current) {
        disposeObjectTree(activeModelRef.current.group);
      }
      floorTex.dispose();
      bumpTex.dispose();
      envTarget.dispose();
      renderer.dispose();
    };
  }, []);

  // Swap procedural model preset cleanly
  useEffect(() => {
    const scene = sceneRef.current;
    const bumpTex = bumpTexRef.current;
    if (!scene || !bumpTex) return;

    if (activeModelRef.current) {
      scene.remove(activeModelRef.current.group);
      disposeObjectTree(activeModelRef.current.group);
    }
    const nextModel = buildCompositeSceneModel(modelPreset, accentRef.current, bumpTex);
    for (const mat of nextModel.allMaterials) {
      if ('wireframe' in mat) {
        (mat as THREE.MeshStandardMaterial).wireframe = wireframeRef.current;
      }
    }
    scene.add(nextModel.group);
    activeModelRef.current = nextModel;
    requestRenderRef.current();
  }, [modelPreset]);

  // Update environment preset without tearing down WebGL
  useEffect(() => {
    const scene = sceneRef.current;
    const renderer = rendererRef.current;
    const keyLight = keyLightRef.current;
    const hemiLight = hemiLightRef.current;
    const floorMat = floorMatRef.current;
    if (!scene || !renderer || !keyLight || !hemiLight || !floorMat) return;

    const env = THREE_ENV_PRESETS[envPreset];
    scene.background = new THREE.Color(env.backgroundHex);
    scene.fog = new THREE.FogExp2(env.fogHex, 0.032);
    renderer.toneMappingExposure = env.exposure;
    keyLight.color.setHex(env.keyColor);
    keyLight.intensity = env.keyIntensity;
    hemiLight.color.setHex(env.hemiSky);
    hemiLight.groundColor.setHex(env.hemiGround);
    hemiLight.intensity = env.hemiIntensity;

    const prevMap = floorMat.map;
    const nextMap = createStudioFloorTexture(
      env.floorBgHex,
      env.floorGridHex,
      renderer.capabilities.getMaxAnisotropy(),
    );
    floorMat.map = nextMap;
    floorMat.needsUpdate = true;
    prevMap?.dispose();

    requestRenderRef.current();
  }, [envPreset]);

  // Update accent color live
  useEffect(() => {
    const model = activeModelRef.current;
    if (!model) return;
    const col = new THREE.Color(accentColor);
    for (const mat of model.accentMaterials) {
      mat.color.copy(col);
      mat.emissive.copy(col);
    }
    requestRenderRef.current();
  }, [accentColor]);

  // Update wireframe mode live
  useEffect(() => {
    const model = activeModelRef.current;
    if (!model) return;
    for (const mat of model.allMaterials) {
      if ('wireframe' in mat) {
        (mat as THREE.MeshStandardMaterial).wireframe = wireframe;
      }
    }
    requestRenderRef.current();
  }, [wireframe]);

  // Kick animation loop when auto-rotate resumes
  useEffect(() => {
    if (autoRotate) {
      requestRenderRef.current();
    }
  }, [autoRotate]);

  const handleResetCamera = () => {
    if (cameraRef.current && controlsRef.current) {
      cameraRef.current.position.copy(DEFAULT_CAMERA_POS);
      controlsRef.current.target.copy(DEFAULT_TARGET);
      controlsRef.current.update();
      requestRenderRef.current();
    }
  };

  const handleSavePreset = async () => {
    if (isGuest && onRequestSignIn) {
      onRequestSignIn();
      return;
    }
    const cam = cameraRef.current;
    const presetMeta = THREE_MODEL_PRESETS.find((p) => p.id === modelPreset) ?? THREE_MODEL_PRESETS[0];
    setIsSaving(true);
    try {
      const saved = await saveScene3dToSql({
        name: `${presetMeta.label} · ${THREE_ENV_PRESETS[envPreset].label}`,
        modelPreset,
        environmentPreset: envPreset,
        config: {
          wireframe,
          autoRotate,
          accentColor,
          exposure: THREE_ENV_PRESETS[envPreset].exposure,
          cameraPosition: cam
            ? [
                Number(cam.position.x.toFixed(2)),
                Number(cam.position.y.toFixed(2)),
                Number(cam.position.z.toFixed(2)),
              ]
            : undefined,
        },
      });
      if (saved) {
        setSavedScenes((prev) => [saved, ...prev]);
        onNotify('success', '3D scene preset saved to your account.');
      } else {
        onNotify('info', 'Sign in with Google to save 3D scene presets.');
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save 3D scene preset.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteSaved = async (sceneId: number) => {
    try {
      const ok = await deleteScene3dFromSql(sceneId);
      if (ok) {
        setSavedScenes((prev) => prev.filter((s) => s.id !== sceneId));
        onNotify('success', 'Scene preset removed.');
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to remove scene.');
    }
  };

  const handleApplySaved = (row: SavedScene3dRow) => {
    setModelPreset(resolveModelPresetId(row.modelPreset));
    setEnvPreset(resolveEnvPresetId(row.environmentPreset));
    if (row.config?.accentColor) setAccentColor(row.config.accentColor);
    if (typeof row.config?.wireframe === 'boolean') setWireframe(row.config.wireframe);
    if (typeof row.config?.autoRotate === 'boolean') setAutoRotate(row.config.autoRotate);
    if (
      Array.isArray(row.config?.cameraPosition) &&
      row.config.cameraPosition.length === 3 &&
      cameraRef.current &&
      controlsRef.current
    ) {
      const [x, y, z] = row.config.cameraPosition;
      cameraRef.current.position.set(x, y, z);
      controlsRef.current.update();
    }
    setShowSavedDrawer(false);
    requestRenderRef.current();
  };

  const handleSendToChat = () => {
    const presetMeta = THREE_MODEL_PRESETS.find((p) => p.id === modelPreset) ?? THREE_MODEL_PRESETS[0];
    onSendToChat(
      `I am inspecting the "${presetMeta.label}" 3D scene in OMNI 3D Studio (${THREE_ENV_PRESETS[envPreset].label} lighting, accent ${accentColor}, wireframe ${wireframe ? 'on' : 'off'}). Suggest 3 concrete industrial design, lighting, and material refinements to elevate this concept.`,
    );
  };

  const isDarkEnv = envPreset === 'obsidian';
  const dockBg = isDarkEnv
    ? 'bg-[rgba(11,18,36,0.92)] border-[rgba(148,163,184,0.22)] text-slate-100'
    : 'bg-[rgba(255,255,255,0.94)] border-[rgba(148,163,184,0.38)] text-[#141b3a]';

  return (
    <div
      data-testid="three-studio-workspace"
      className="relative flex h-full w-full flex-1 overflow-hidden"
    >
      {/* Isolated WebGL canvas mount (no sibling HUD inside this node, zero backdrop-blur over WebGL) */}
      <div
        ref={canvasMountRef}
        className="h-full w-full"
        aria-label="Interactive Three.js 3D viewport"
      />

      {webglError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
          <div className={`max-w-sm rounded-2xl border p-5 text-center text-sm shadow-lg ${dockBg}`}>
            {webglError}
          </div>
        </div>
      )}

      {/* Minimal Top-Left Corner Title (solid rgba fill, zero backdrop-filter) */}
      <div className="pointer-events-none absolute left-4 top-4 flex flex-col gap-0.5">
        <span
          className={`text-[11px] font-bold uppercase tracking-[0.16em] ${
            isDarkEnv ? 'text-sky-300' : 'text-[#2563eb]'
          }`}
        >
          3D Studio
        </span>
        <span
          className={`font-display text-base font-bold leading-tight ${
            isDarkEnv ? 'text-white' : 'text-[#0f172a]'
          }`}
        >
          {(THREE_MODEL_PRESETS.find((p) => p.id === modelPreset) ?? THREE_MODEL_PRESETS[0]).label}
        </span>
      </div>

      {/* Collapsible Saved Presets Popover (solid rgba fill, zero backdrop-filter) */}
      {showSavedDrawer && savedScenes.length > 0 && (
        <div
          className={`absolute bottom-20 right-4 z-20 max-h-56 w-64 overflow-y-auto rounded-2xl border p-2.5 shadow-xl ${dockBg}`}
        >
          <p className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider opacity-70">
            Saved Scene Presets
          </p>
          <ul className="space-y-1">
            {savedScenes.map((row) => (
              <li
                key={row.id}
                className="flex items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-xs hover:bg-blue-500/10"
              >
                <button
                  type="button"
                  onClick={() => handleApplySaved(row)}
                  className="min-w-0 flex-1 truncate text-left font-medium"
                >
                  {row.name}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteSaved(row.id)}
                  aria-label={`Delete scene ${row.name}`}
                  className="shrink-0 rounded p-1 opacity-65 hover:text-rose-500 hover:opacity-100"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Collapsible Bottom Dock (<= 15% viewport height, solid rgba fills — NO backdrop-filter over WebGL) */}
      <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-3">
        <div
          className={`pointer-events-auto flex max-w-full flex-col rounded-2xl border shadow-[0_12px_32px_-12px_rgba(15,23,42,0.28)] ${dockBg}`}
        >
          <div className="flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-2">
            {/* Collapse toggle */}
            <button
              type="button"
              onClick={() => setDockExpanded((v) => !v)}
              aria-label={dockExpanded ? 'Collapse 3D controls' : 'Expand 3D controls'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent hover:border-slate-400/30 hover:bg-slate-500/10"
            >
              {dockExpanded ? (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            {/* Model selector */}
            <div className="flex items-center gap-1 rounded-xl bg-slate-500/10 p-0.5">
              {THREE_MODEL_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setModelPreset(preset.id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    modelPreset === preset.id
                      ? 'bg-[#2563eb] text-white'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {dockExpanded && (
              <>
                <span className="mx-0.5 hidden h-5 w-px bg-slate-400/30 sm:inline-block" aria-hidden="true" />

                {/* Environment selector */}
                <div className="flex items-center gap-1 rounded-xl bg-slate-500/10 p-0.5">
                  {(['studio', 'obsidian', 'blueprint'] as const).map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setEnvPreset(id)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors ${
                        envPreset === id
                          ? 'bg-slate-900 text-white dark:bg-sky-400 dark:text-slate-950'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                    >
                      {THREE_ENV_PRESETS[id].label}
                    </button>
                  ))}
                </div>

                {/* Accent swatches */}
                <div className="flex items-center gap-1 px-1" aria-label="Accent color">
                  {THREE_ACCENT_SWATCHES.map((sw) => (
                    <button
                      key={sw.id}
                      type="button"
                      aria-label={`Accent ${sw.label}`}
                      onClick={() => setAccentColor(sw.hex)}
                      className={`h-4 w-4 rounded-full border-2 transition-transform ${
                        accentColor === sw.hex ? 'scale-125 border-white shadow-xs' : 'border-transparent opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  ))}
                </div>

                {/* Utility toggles */}
                <button
                  type="button"
                  onClick={() => setWireframe((v) => !v)}
                  className={`inline-flex h-8 items-center rounded-lg px-2 text-[11px] font-semibold ${
                    wireframe ? 'bg-indigo-600 text-white' : 'hover:bg-slate-500/10'
                  }`}
                >
                  Wire
                </button>
                <button
                  type="button"
                  onClick={() => setAutoRotate((v) => !v)}
                  aria-label={autoRotate ? 'Pause rotation' : 'Resume rotation'}
                  title={autoRotate ? 'Pause rotation' : 'Auto rotate'}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-slate-500/10"
                >
                  {autoRotate ? (
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleResetCamera}
                  aria-label="Reset camera"
                  title="Reset camera"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-slate-500/10"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                </button>

                {savedScenes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowSavedDrawer((v) => !v)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-500/10 px-2.5 text-[11px] font-semibold"
                  >
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Saved ({savedScenes.length})</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={isSaving}
                  title={isGuest ? 'Sign in to save 3D scene presets' : 'Save 3D scene preset'}
                  onClick={() => void handleSavePreset()}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-500/15 px-2.5 text-[11px] font-semibold hover:bg-slate-500/25 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">{isGuest ? 'Sign in to Save' : 'Save'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleSendToChat}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#2563eb] px-3 text-[11px] font-semibold text-white hover:bg-[#1d4ed8]"
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ask AI</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
