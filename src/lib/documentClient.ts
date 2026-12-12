import {
  classifyDocumentFormat,
  generateDocumentId,
  inferDocumentNameFromUrl,
  isGeminiInlineMimeType,
  isOfficeExtractableFile,
  isTextReadableFile,
  MAX_DOCUMENT_TEXT_CHARS,
  MAX_INLINE_BINARY_BYTES,
  normalizeCloudUrl,
  truncateDocumentText,
  type AttachedDocument,
  type CloudProviderId,
} from './documents';
import { getOptionalAuthHeaders } from './autonomousClient';

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function compressImageForUpload(
  file: File,
  mimeType: string
): Promise<{ buffer: ArrayBuffer; mimeType: string; sizeBytes: number } | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const lower = mimeType.toLowerCase();
  if (!lower.startsWith('image/') || lower === 'image/svg+xml' || lower === 'image/gif') {
    return null;
  }

  const needsFormatConversion = lower === 'image/bmp' || lower === 'image/tiff';
  const needsSizeReduction = file.size > 850 * 1024;
  if (!needsFormatConversion && !needsSizeReduction) {
    return null;
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = objectUrl;
      });

      const maxDim = 1920;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const targetW = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const targetH = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const targetMime = lower === 'image/png' ? 'image/webp' : 'image/jpeg';
      let blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, targetMime, 0.84)
      );
      if (blob && blob.size > 2.2 * 1024 * 1024) {
        blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, 'image/jpeg', 0.72)
        );
      }
      if (!blob) return null;
      // Only adopt compressed asset if smaller or format conversion was required
      if (!needsFormatConversion && blob.size >= file.size) {
        return null;
      }
      const buffer = await blob.arrayBuffer();
      return {
        buffer,
        mimeType: blob.type || targetMime,
        sizeBytes: blob.size,
      };
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return null;
  }
}

export async function readDeviceFile(file: File): Promise<AttachedDocument> {
  let mimeType = file.type || 'application/octet-stream';
  const classified = classifyDocumentFormat(file.name, mimeType);
  const id = generateDocumentId();
  const addedAt = new Date().toISOString();

  if (isTextReadableFile(file.name, mimeType)) {
    const rawText = await file.text();
    return {
      id,
      name: file.name,
      mimeType: mimeType === 'application/octet-stream' ? 'text/plain' : mimeType,
      extension: classified.extension,
      sizeBytes: file.size,
      source: 'device',
      formatLabel: classified.formatLabel,
      category: classified.category,
      textContent: truncateDocumentText(rawText, MAX_DOCUMENT_TEXT_CHARS),
      addedAt,
    };
  }

  let base64Data: string | undefined;
  let textContent: string | undefined;
  let effectiveSize = file.size;

  const compressedImage = await compressImageForUpload(file, mimeType);
  if (compressedImage) {
    mimeType = compressedImage.mimeType;
    effectiveSize = compressedImage.sizeBytes;
    const encoded = arrayBufferToBase64(compressedImage.buffer);
    if (isGeminiInlineMimeType(mimeType)) {
      base64Data = encoded;
    }
  } else if (file.size <= MAX_INLINE_BINARY_BYTES) {
    const buffer = await file.arrayBuffer();
    const encoded = arrayBufferToBase64(buffer);
    const shouldExtractText =
      isOfficeExtractableFile(file.name, mimeType) ||
      classified.category === 'pdf' ||
      file.name.toLowerCase().endsWith('.rtf');

    if (shouldExtractText) {
      try {
        const res = await fetch('/api/documents/extract', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...getOptionalAuthHeaders(),
          },
          body: JSON.stringify({
            fileName: file.name,
            mimeType,
            base64Data: encoded,
          }),
        });
        if (res.ok) {
          const payload = (await res.json()) as { textContent?: string };
          if (payload.textContent?.trim()) {
            textContent = truncateDocumentText(payload.textContent, MAX_DOCUMENT_TEXT_CHARS);
          }
        }
      } catch {
        // Keep metadata fallback if extraction endpoint fails
      }
    }

    if (isGeminiInlineMimeType(mimeType)) {
      base64Data = encoded;
    }
  }

  return {
    id,
    name: file.name,
    mimeType,
    extension: classified.extension,
    sizeBytes: effectiveSize,
    source: 'device',
    formatLabel: classified.formatLabel,
    category: classified.category,
    textContent,
    base64Data,
    addedAt,
  };
}

export async function readDeviceFiles(fileList: FileList | File[]): Promise<AttachedDocument[]> {
  const files = Array.from(fileList);
  return Promise.all(files.map((file) => readDeviceFile(file)));
}

export async function createCloudDocument(params: {
  name?: string;
  provider: CloudProviderId;
  cloudUrl?: string;
  pastedContent?: string;
  presetMimeType: string;
  presetLabel: string;
}): Promise<{ document: AttachedDocument; warning?: string }> {
  const trimmedUrl = params.cloudUrl?.trim() ?? '';
  const trimmedContent = params.pastedContent?.trim() ?? '';
  const { validUrl, detectedProvider } = normalizeCloudUrl(trimmedUrl, params.provider);

  let resolvedName =
    params.name?.trim() ||
    (validUrl ? inferDocumentNameFromUrl(validUrl, `${params.presetLabel} Document`) : `${params.presetLabel} Document`);
  let resolvedMime = params.presetMimeType;
  let resolvedText = trimmedContent ? truncateDocumentText(trimmedContent, MAX_DOCUMENT_TEXT_CHARS) : '';
  let warning: string | undefined;

  if (validUrl && !resolvedText) {
    try {
      const res = await fetch('/api/documents/import-cloud', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getOptionalAuthHeaders(),
        },
        body: JSON.stringify({
          url: validUrl,
          provider: detectedProvider,
          name: params.name?.trim(),
        }),
      });
      if (res.ok) {
        const payload = (await res.json()) as {
          name?: string;
          mimeType?: string;
          textContent?: string;
          fetchWarning?: string;
        };
        if (payload.name) resolvedName = payload.name;
        if (payload.mimeType) resolvedMime = payload.mimeType;
        if (payload.textContent) resolvedText = payload.textContent;
        if (payload.fetchWarning) warning = payload.fetchWarning;
      } else {
        const errPayload = (await res.json().catch(() => ({}))) as { error?: string };
        warning = errPayload.error ?? 'Cloud link attached as reference.';
      }
    } catch {
      warning = 'Cloud link attached as reference (could not fetch live preview).';
    }
  }

  const classified = classifyDocumentFormat(resolvedName, resolvedMime);
  const providerTag =
    detectedProvider === 'google_docs'
      ? 'Google Docs'
      : detectedProvider === 'google_sheets'
        ? 'Google Sheets'
        : detectedProvider === 'google_slides'
          ? 'Google Slides'
          : detectedProvider === 'google_drive'
            ? 'Google Drive'
            : detectedProvider === 'onedrive'
              ? 'OneDrive'
              : detectedProvider === 'dropbox'
                ? 'Dropbox'
                : detectedProvider === 'notion'
                  ? 'Notion'
                  : detectedProvider === 'icloud'
                    ? 'iCloud'
                    : classified.formatLabel;

  return {
    document: {
      id: generateDocumentId(),
      name: resolvedName,
      mimeType: resolvedMime,
      extension: classified.extension,
      sizeBytes: resolvedText ? new Blob([resolvedText]).size : 0,
      source: 'cloud',
      cloudProvider: detectedProvider,
      cloudUrl: validUrl ?? undefined,
      formatLabel: providerTag,
      category: classified.category,
      textContent: resolvedText || undefined,
      addedAt: new Date().toISOString(),
    },
    warning,
  };
}
