export type ImageExportFormat = 'png' | 'jpeg' | 'webp' | 'svg';

export const IMAGE_EXPORT_FORMAT_OPTIONS: ReadonlyArray<{
  id: ImageExportFormat;
  label: string;
  ext: string;
  mimeType: string;
}> = [
  { id: 'png', label: 'PNG', ext: 'png', mimeType: 'image/png' },
  { id: 'jpeg', label: 'JPEG', ext: 'jpg', mimeType: 'image/jpeg' },
  { id: 'webp', label: 'WebP', ext: 'webp', mimeType: 'image/webp' },
  { id: 'svg', label: 'SVG', ext: 'svg', mimeType: 'image/svg+xml' },
] as const;

export function sanitizeImageExportBaseName(rawName?: string, fallbackId = 'omni-visual'): string {
  const cleaned = (rawName || fallbackId)
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  return cleaned || fallbackId;
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(href), 1500);
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image for format export.'));
    img.src = src;
  });
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not encode image payload.'));
    reader.readAsDataURL(blob);
  });
}

export async function exportImageSourceAsFormat(params: {
  sourceUrl: string;
  sourceMimeType?: string;
  baseFileName?: string;
  format: ImageExportFormat;
}): Promise<string> {
  const { sourceUrl, sourceMimeType, baseFileName, format } = params;
  const cleanBase = sanitizeImageExportBaseName(baseFileName);
  const meta =
    IMAGE_EXPORT_FORMAT_OPTIONS.find((item) => item.id === format) ??
    IMAGE_EXPORT_FORMAT_OPTIONS[0];
  const outputFileName = `${cleanBase}.${meta.ext}`;

  const res = await fetch(sourceUrl);
  if (!res.ok) {
    throw new Error('Could not read source image for export.');
  }
  const sourceBlob = await res.blob();
  const effectiveMime = (sourceMimeType || sourceBlob.type || 'image/png').toLowerCase();

  // Direct SVG preservation when source already is SVG
  if (format === 'svg' && effectiveMime.includes('svg')) {
    triggerBlobDownload(sourceBlob, outputFileName);
    return outputFileName;
  }

  // Direct pass-through when exact raster MIME already matches
  if (
    (format === 'png' && effectiveMime === 'image/png') ||
    (format === 'jpeg' && (effectiveMime === 'image/jpeg' || effectiveMime === 'image/jpg')) ||
    (format === 'webp' && effectiveMime === 'image/webp')
  ) {
    triggerBlobDownload(sourceBlob, outputFileName);
    return outputFileName;
  }

  // Decode via canvas for raster conversions or SVG embedding
  const tempUrl = sourceUrl.startsWith('blob:') || sourceUrl.startsWith('data:')
    ? sourceUrl
    : URL.createObjectURL(sourceBlob);
  const shouldRevokeTemp = tempUrl !== sourceUrl;

  try {
    const img = await loadImageElement(tempUrl);
    const width = Math.max(1, img.naturalWidth || 1024);
    const height = Math.max(1, img.naturalHeight || 1024);

    if (format === 'svg') {
      const pngCanvas = document.createElement('canvas');
      pngCanvas.width = width;
      pngCanvas.height = height;
      const ctx = pngCanvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      ctx.drawImage(img, 0, 0, width, height);
      const pngBlob = await new Promise<Blob>((resolve, reject) => {
        pngCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('PNG rasterization failed.'))),
          'image/png'
        );
      });
      const dataUri = await blobToDataUrl(pngBlob);
      const svgMarkup = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
        `  <image href="${dataUri}" width="${width}" height="${height}" />`,
        `</svg>`,
      ].join('\n');
      triggerBlobDownload(new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' }), outputFileName);
      return outputFileName;
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');

    if (format === 'jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(img, 0, 0, width, height);

    const outBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error(`Could not convert image to ${meta.label}.`))),
        meta.mimeType,
        format === 'jpeg' || format === 'webp' ? 0.92 : undefined
      );
    });
    triggerBlobDownload(outBlob, outputFileName);
    return outputFileName;
  } finally {
    if (shouldRevokeTemp) {
      setTimeout(() => URL.revokeObjectURL(tempUrl), 1500);
    }
  }
}
