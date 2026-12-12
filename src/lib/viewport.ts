export type ScreenOrientationMode = 'auto' | 'portrait' | 'landscape';
export type PhysicalOrientation = 'portrait' | 'landscape';
export type DeviceClass = 'phone' | 'tablet' | 'desktop';

export interface ViewportMetrics {
  width: number;
  height: number;
  orientation: PhysicalOrientation;
  deviceClass: DeviceClass;
  isCompactLandscape: boolean;
  aspectRatio: number;
}

export interface EffectiveFrameDimensions {
  mode: ScreenOrientationMode;
  effectiveWidth: number;
  effectiveHeight: number;
  effectiveOrientation: PhysicalOrientation;
  deviceClass: DeviceClass;
  isFramedPreview: boolean;
  isCompactLandscape: boolean;
  useDrawerSidebar: boolean;
}

export function classifyViewport(rawWidth: number, rawHeight: number): ViewportMetrics {
  const width = Math.max(240, Math.round(Number.isFinite(rawWidth) ? rawWidth : 1024));
  const height = Math.max(240, Math.round(Number.isFinite(rawHeight) ? rawHeight : 768));
  const orientation: PhysicalOrientation = width > height ? 'landscape' : 'portrait';
  const shortestSide = Math.min(width, height);
  const longestSide = Math.max(width, height);

  let deviceClass: DeviceClass = 'desktop';
  if (shortestSide < 600) {
    deviceClass = 'phone';
  } else if (shortestSide < 1024 && longestSide < 1280) {
    deviceClass = 'tablet';
  }

  const isCompactLandscape = orientation === 'landscape' && height <= 540;
  const aspectRatio = Number((width / height).toFixed(2));

  return {
    width,
    height,
    orientation,
    deviceClass,
    isCompactLandscape,
    aspectRatio,
  };
}

export function getNextRotationMode(
  currentMode: ScreenOrientationMode,
  physicalOrientation: PhysicalOrientation
): ScreenOrientationMode {
  if (currentMode !== 'auto') {
    return 'auto';
  }
  return physicalOrientation === 'landscape' ? 'portrait' : 'landscape';
}

export function resolveEffectiveFrameDimensions(
  rawViewportWidth: number,
  rawViewportHeight: number,
  mode: ScreenOrientationMode
): EffectiveFrameDimensions {
  const physical = classifyViewport(rawViewportWidth, rawViewportHeight);

  if (mode === 'auto' || mode === physical.orientation) {
    return {
      mode,
      effectiveWidth: physical.width,
      effectiveHeight: physical.height,
      effectiveOrientation: physical.orientation,
      deviceClass: physical.deviceClass,
      isFramedPreview: false,
      isCompactLandscape: physical.isCompactLandscape,
      useDrawerSidebar: physical.width < 1024,
    };
  }

  if (mode === 'portrait') {
    const maxAvailWidth = Math.max(280, physical.width - 24);
    const maxAvailHeight = Math.max(360, physical.height - 24);
    const targetWidth = Math.min(430, maxAvailWidth);
    const targetHeight = Math.min(Math.max(560, Math.round(targetWidth * 1.95)), maxAvailHeight);
    const clampedMetrics = classifyViewport(targetWidth, targetHeight);

    return {
      mode,
      effectiveWidth: targetWidth,
      effectiveHeight: targetHeight,
      effectiveOrientation: 'portrait',
      deviceClass: clampedMetrics.deviceClass,
      isFramedPreview: true,
      isCompactLandscape: false,
      useDrawerSidebar: targetWidth < 1024,
    };
  }

  // mode === 'landscape' while physically portrait
  const maxAvailWidth = Math.max(300, physical.width - 16);
  const maxAvailHeight = Math.max(240, physical.height - 24);
  const targetWidth = Math.min(920, maxAvailWidth);
  const targetHeight = Math.min(
    Math.max(260, Math.round(targetWidth * 0.62)),
    maxAvailHeight
  );
  const clampedMetrics = classifyViewport(targetWidth, targetHeight);

  return {
    mode,
    effectiveWidth: targetWidth,
    effectiveHeight: targetHeight,
    effectiveOrientation: 'landscape',
    deviceClass: clampedMetrics.deviceClass,
    isFramedPreview: true,
    isCompactLandscape: clampedMetrics.isCompactLandscape || targetHeight <= 540,
    useDrawerSidebar: targetWidth < 1024,
  };
}

interface ScreenOrientationLike {
  lock?: (orientation: 'portrait' | 'landscape' | 'any') => Promise<void>;
  unlock?: () => void;
}

export async function trySyncNativeOrientation(
  mode: ScreenOrientationMode
): Promise<boolean> {
  if (typeof window === 'undefined' || typeof window.screen === 'undefined') {
    return false;
  }
  const orientationApi = window.screen.orientation as ScreenOrientationLike | undefined;
  if (!orientationApi) return false;

  try {
    if (mode === 'auto') {
      orientationApi.unlock?.();
      return true;
    }
    if (typeof orientationApi.lock === 'function') {
      await orientationApi.lock(mode);
      return true;
    }
    return false;
  } catch {
    // Most desktop and non-fullscreen mobile browsers reject lock(); software framing handles fallback cleanly.
    return false;
  }
}
