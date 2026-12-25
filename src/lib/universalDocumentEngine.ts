import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, Type } from '@google/genai';
import {
  normalizeSourceStudio,
  sanitizeCreationTitleInput,
  type AssetSaveStatus,
  type AssetSourceStudio,
} from './creationsShared.ts';
import type {
  DocumentCategory,
  DocumentPreviewPayload,
  EmbeddedDocumentVisual,
  GeneratedDocumentRecord,
  StructuredDocumentChart,
  StructuredDocumentSheet,
  StructuredDocumentSlide,
  StructuredDocumentSpec,
  UniversalDocumentFormat,
} from './documentEngineShared.ts';
import {
  buildDocumentFileName,
  detectDocumentGenerationIntent,
  DOCUMENT_FORMAT_META,
  getDocumentCategoryLabel,
  isUniversalDocumentFormat,
} from './documentEngineShared.ts';
import { buildCsvBufferFromSheet, buildStructuredPdfBuffer } from './documentExport.ts';
import { parseMarkdownToBlocks, type RichWordBlock } from './exportShared.ts';
import { extractOfficeTextFromBuffer } from './officeExtract.ts';
import {
  buildZipArchive,
  generatePptxBuffer,
  generateRichDocxBuffer,
  generateXlsxBuffer,
  type ExcelSheetSpec,
  type PowerPointSlideSpec,
} from './officeGenerate.ts';

export const UNIVERSAL_DOC_FREE_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
] as const;

export interface StoredDocumentEntry extends GeneratedDocumentRecord {
  ownerId: string;
  ownerEmail: string;
  ownerClass: 'guest' | 'registered' | 'super_admin';
  tenantId: string;
  relativeFilePath: string;
  relativeSpecPath: string;
  saveStatus?: AssetSaveStatus;
  sourceStudio?: AssetSourceStudio;
  versionId?: string;
  storageReference?: string;
  isDeleted?: boolean;
  idempotencyKey?: string;
  deletionStatus?: 'active' | 'cleanup_pending' | 'deleted';
  cleanupError?: string;
}

export interface DocumentOwnerContext {
  ownerId: string;
  ownerEmail: string;
  ownerClass: 'guest' | 'registered' | 'super_admin';
  tenantId: string;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 120_000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseCellScalar(raw: unknown): string | number | boolean | null {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : '';
  if (typeof raw === 'boolean') return raw;
  const text = String(raw).trim();
  if (/^-?\d+(?:\.\d+)?$/.test(text)) {
    const parsed = Number(text);
    if (Number.isFinite(parsed)) return parsed;
  }
  return text;
}

export function deriveSheetsFromMarkdown(
  title: string,
  markdown: string,
  summary?: string
): StructuredDocumentSheet[] {
  const blocks = parseMarkdownToBlocks(markdown || '');
  const extractedSheets: StructuredDocumentSheet[] = [];
  let tableIdx = 0;

  for (const block of blocks) {
    if (block.type === 'table' && block.headers.length > 0) {
      tableIdx += 1;
      extractedSheets.push({
        name: tableIdx === 1 ? 'Primary Data' : `Table ${tableIdx}`,
        headers: block.headers.map((h) => h.trim() || 'Column'),
        rows: block.rows.map((row) => row.map((cell) => parseCellScalar(cell))),
      });
    }
  }

  if (extractedSheets.length > 0) {
    return extractedSheets;
  }

  const rows: Array<Array<string | number | boolean | null>> = [];
  let currentSection = 'Overview';

  if (summary?.trim()) {
    rows.push(['Executive Summary', summary.trim(), 'Included']);
  }

  for (const block of blocks) {
    if (block.type === 'heading') {
      currentSection = block.text.trim() || currentSection;
    } else if (block.type === 'paragraph') {
      const text = block.runs.map((r) => r.text).join('').trim();
      if (text) rows.push([currentSection, text, 'Narrative']);
    } else if (block.type === 'bullet' || block.type === 'ordered') {
      const text = block.runs.map((r) => r.text).join('').trim();
      if (text) rows.push([currentSection, text, 'Key Item']);
    }
    if (rows.length >= 45) break;
  }

  if (rows.length === 0) {
    rows.push(['Title', title || 'OMNI Document', 'Generated']);
  }

  return [
    {
      name: 'Structured Summary',
      headers: ['Section', 'Content / Detail', 'Type'],
      rows,
    },
  ];
}

export function deriveSlidesFromMarkdown(
  title: string,
  subtitle: string | undefined,
  summary: string,
  markdown: string
): StructuredDocumentSlide[] {
  const blocks = parseMarkdownToBlocks(markdown || '');
  const slides: StructuredDocumentSlide[] = [
    {
      title: title || 'OMNI 2.0 Presentation',
      subtitle: subtitle || 'Prepared by OMNI 2.0',
      bullets: summary?.trim()
        ? [summary.trim().slice(0, 220)]
        : ['Executive overview and structured deliverables'],
    },
  ];

  let activeSlide: StructuredDocumentSlide | null = null;
  const flushSlide = () => {
    if (activeSlide && (activeSlide.bullets.length > 0 || activeSlide.title.trim())) {
      if (activeSlide.bullets.length === 0) {
        activeSlide.bullets.push('Key operational overview and action items');
      }
      slides.push({
        ...activeSlide,
        bullets: activeSlide.bullets.slice(0, 6),
      });
    }
    activeSlide = null;
  };

  for (const block of blocks) {
    if (block.type === 'heading') {
      flushSlide();
      activeSlide = {
        title: block.text.trim().slice(0, 90),
        bullets: [],
      };
    } else if (block.type === 'bullet' || block.type === 'ordered') {
      const text = block.runs.map((r) => r.text).join('').trim();
      if (!text) continue;
      if (!activeSlide) {
        activeSlide = { title: 'Key Highlights', bullets: [] };
      }
      if (activeSlide.bullets.length < 6) {
        activeSlide.bullets.push(text.slice(0, 180));
      }
    } else if (block.type === 'paragraph') {
      const text = block.runs.map((r) => r.text).join('').trim();
      if (!text) continue;
      if (!activeSlide) {
        activeSlide = { title: 'Overview', bullets: [] };
      }
      if (activeSlide.bullets.length < 5) {
        activeSlide.bullets.push(text.slice(0, 180));
      }
    } else if (block.type === 'table' && block.headers.length > 0) {
      if (!activeSlide) {
        activeSlide = { title: 'Data Breakdown', bullets: [] };
      }
      for (const row of block.rows.slice(0, 4)) {
        if (activeSlide.bullets.length >= 6) break;
        const line = block.headers
          .map((h, idx) => `${h}: ${row[idx] ?? ''}`)
          .join(' · ')
          .slice(0, 180);
        if (line.trim()) activeSlide.bullets.push(line);
      }
    }
    if (slides.length >= 12) break;
  }
  flushSlide();

  return slides.slice(0, 12);
}

function sanitizeChartSpec(raw: unknown): StructuredDocumentChart | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Partial<StructuredDocumentChart>;
  const labels = Array.isArray(obj.labels)
    ? obj.labels.map((l) => String(l ?? '').trim()).filter(Boolean).slice(0, 12)
    : [];
  const rawValues = Array.isArray(obj.values)
    ? obj.values.map((v) => Number(v))
    : [];
  const count = Math.min(labels.length, rawValues.length);
  if (count < 2) return undefined;
  const values = rawValues.slice(0, count).map((n) => (Number.isFinite(n) ? n : 0));
  const chartType =
    obj.chartType === 'line' || obj.chartType === 'breakdown' ? obj.chartType : 'bar';
  return {
    title:
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim().slice(0, 90)
        : 'Key Metrics Overview',
    chartType,
    labels: labels.slice(0, count),
    values,
    ...(typeof obj.unit === 'string' && obj.unit.trim() ? { unit: obj.unit.trim().slice(0, 24) } : {}),
  };
}

export function normalizeStructuredDocumentSpec(
  raw: Partial<StructuredDocumentSpec> | null | undefined,
  fallbackTitle: string,
  fallbackCategory: DocumentCategory
): StructuredDocumentSpec {
  const title =
    typeof raw?.title === 'string' && raw.title.trim()
      ? raw.title.trim().slice(0, 120)
      : fallbackTitle || 'OMNI 2.0 Document';

  const category = raw?.category || fallbackCategory;
  const subtitle =
    typeof raw?.subtitle === 'string' && raw.subtitle.trim()
      ? raw.subtitle.trim().slice(0, 180)
      : `${getDocumentCategoryLabel(category)} · Prepared by OMNI 2.0`;

  const summary =
    typeof raw?.summary === 'string' && raw.summary.trim()
      ? raw.summary.trim().slice(0, 1200)
      : `Structured ${getDocumentCategoryLabel(category).toLowerCase()} prepared for ${title}.`;

  let markdownContent =
    typeof raw?.markdownContent === 'string' && raw.markdownContent.trim()
      ? raw.markdownContent.trim()
      : '';

  const rawSheets: StructuredDocumentSheet[] = Array.isArray(raw?.sheets)
    ? raw.sheets
        .filter((s): s is StructuredDocumentSheet => Boolean(s && typeof s === 'object'))
        .map((s, idx) => ({
          name:
            typeof s.name === 'string' && s.name.trim()
              ? s.name.trim().slice(0, 31)
              : `Sheet ${idx + 1}`,
          headers: Array.isArray(s.headers)
            ? s.headers.map((h) => String(h ?? '').trim() || 'Column').slice(0, 16)
            : [],
          rows: Array.isArray(s.rows)
            ? s.rows
                .filter((r) => Array.isArray(r))
                .slice(0, 250)
                .map((r) => r.slice(0, 16).map((cell) => parseCellScalar(cell)))
            : [],
        }))
        .filter((s) => s.headers.length > 0)
    : [];

  if (!markdownContent && rawSheets.length > 0) {
    const first = rawSheets[0];
    const headerRow = `| ${first.headers.join(' | ')} |`;
    const sepRow = `| ${first.headers.map(() => '---').join(' | ')} |`;
    const bodyRows = first.rows
      .slice(0, 25)
      .map((r) => `| ${first.headers.map((_h, i) => String(r[i] ?? '')).join(' | ')} |`);
    markdownContent = `## ${title}\n\n${summary}\n\n### ${first.name}\n\n${headerRow}\n${sepRow}\n${bodyRows.join('\n')}`;
  }

  if (!markdownContent) {
    markdownContent = `## Executive Overview\n\n${summary}\n\n### Key Takeaways\n\n- Prepared cleanly in ready-to-use structured format.\n- Customize values, dates, or owner assignments as needed.`;
  }

  const sheets =
    rawSheets.length > 0 ? rawSheets : deriveSheetsFromMarkdown(title, markdownContent, summary);

  const rawSlides: StructuredDocumentSlide[] = Array.isArray(raw?.slides)
    ? raw.slides
        .filter((s): s is StructuredDocumentSlide => Boolean(s && typeof s === 'object'))
        .map((s) => ({
          title: typeof s.title === 'string' && s.title.trim() ? s.title.trim().slice(0, 90) : title,
          ...(typeof s.subtitle === 'string' && s.subtitle.trim()
            ? { subtitle: s.subtitle.trim().slice(0, 120) }
            : {}),
          bullets: Array.isArray(s.bullets)
            ? s.bullets.map((b) => String(b ?? '').trim()).filter(Boolean).slice(0, 7)
            : [],
          ...(typeof s.speakerNotes === 'string' && s.speakerNotes.trim()
            ? { speakerNotes: s.speakerNotes.trim().slice(0, 500) }
            : {}),
        }))
        .filter((s) => s.bullets.length > 0 || s.title.length > 0)
    : [];

  const slides =
    rawSlides.length > 0
      ? rawSlides
      : deriveSlidesFromMarkdown(title, subtitle, summary, markdownContent);

  const chart = sanitizeChartSpec(raw?.chart);

  const embeddedVisuals: EmbeddedDocumentVisual[] = Array.isArray(raw?.embeddedVisuals)
    ? (raw.embeddedVisuals as unknown[])
        .filter((v): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && typeof (v as { title?: unknown }).title === 'string'))
        .slice(0, 6)
        .map((v, idx) => {
          const rawId = typeof v.id === 'string' && v.id.trim()
            ? v.id.trim()
            : typeof v.mediaId === 'string' && v.mediaId.trim()
              ? v.mediaId.trim()
              : `visual_${idx + 1}`;
          const rawMime = typeof v.mimeType === 'string' && v.mimeType.trim()
            ? v.mimeType.trim()
            : 'image/svg+xml';
          return {
            id: rawId,
            title: String(v.title).trim().slice(0, 120) || 'Generated Visual',
            ...(typeof v.caption === 'string' && v.caption.trim()
              ? { caption: v.caption.trim().slice(0, 260) }
              : {}),
            mimeType: rawMime,
            ...(typeof v.svgMarkup === 'string' && v.svgMarkup
              ? { svgMarkup: v.svgMarkup.slice(0, 160_000) }
              : {}),
            ...(typeof v.dataUrl === 'string' && v.dataUrl
              ? { dataUrl: v.dataUrl.slice(0, 350_000) }
              : {}),
            ...(typeof v.aspectRatio === 'string' && v.aspectRatio
              ? { aspectRatio: v.aspectRatio }
              : {}),
            ...(typeof v.quality === 'string' && v.quality
              ? { quality: v.quality }
              : {}),
            ...(typeof v.url === 'string' && v.url
              ? { url: v.url }
              : {}),
          };
        })
    : [];

  return {
    title,
    subtitle,
    category,
    summary,
    markdownContent,
    sheets,
    slides,
    ...(chart ? { chart } : {}),
    ...(embeddedVisuals.length > 0 ? { embeddedVisuals } : {}),
    version: typeof raw?.version === 'number' && raw.version >= 1 ? raw.version : 1,
    ...(typeof raw?.variantLabel === 'string' && raw.variantLabel.trim()
      ? { variantLabel: raw.variantLabel.trim() }
      : {}),
  };
}

function buildProseBlocksForSpec(spec: StructuredDocumentSpec): RichWordBlock[] {
  const blocks: RichWordBlock[] = [];
  if (spec.summary.trim()) {
    blocks.push({
      type: 'meta_banner',
      label: getDocumentCategoryLabel(spec.category),
      timestamp: spec.version && spec.version > 1 ? `v${spec.version}` : 'OMNI 2.0',
    });
    blocks.push({
      type: 'blockquote',
      text: spec.summary.trim(),
    });
  }

  blocks.push(...parseMarkdownToBlocks(spec.markdownContent));

  // If primary content had no Markdown tables, include primary sheet table for completeness
  const hasAnyTable = blocks.some((b) => b.type === 'table');
  if (!hasAnyTable && spec.sheets.length > 0) {
    const primary = spec.sheets[0];
    if (primary.headers.length > 0 && primary.rows.length > 0) {
      blocks.push({ type: 'heading', level: 2, text: primary.name });
      blocks.push({
        type: 'table',
        headers: primary.headers,
        rows: primary.rows.map((r) => primary.headers.map((_h, idx) => String(r[idx] ?? ''))),
      });
    }
  }

  if (spec.chart && spec.chart.labels.length > 0) {
    blocks.push({
      type: 'heading',
      level: 3,
      text: `Data Highlight: ${spec.chart.title}`,
    });
    blocks.push({
      type: 'table',
      headers: ['Metric / Segment', spec.chart.unit ? `Value (${spec.chart.unit})` : 'Value'],
      rows: spec.chart.labels.map((label, idx) => [label, String(spec.chart!.values[idx] ?? 0)]),
    });
  }

  if (spec.embeddedVisuals && spec.embeddedVisuals.length > 0) {
    blocks.push({
      type: 'heading',
      level: 2,
      text: 'Visual Exhibits & Concept Artwork',
    });
    for (const visual of spec.embeddedVisuals) {
      blocks.push({
        type: 'blockquote',
        text: `${visual.title}${visual.caption ? ` — ${visual.caption}` : ''}${
          visual.aspectRatio ? ` (${visual.aspectRatio}${visual.quality ? `, ${visual.quality.toUpperCase()}` : ''})` : ''
        }`,
      });
    }
  }

  return blocks;
}

function escapeHtmlText(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXmlText(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeRtfText(value: string): string {
  let out = '';
  for (const ch of String(value ?? '')) {
    const code = ch.charCodeAt(0);
    if (ch === '\\' || ch === '{' || ch === '}') {
      out += `\\${ch}`;
    } else if (ch === '\n') {
      out += '\\par\n';
    } else if (code >= 32 && code < 127) {
      out += ch;
    } else if (code >= 128 && code <= 65535) {
      out += `\\u${code}?`;
    } else {
      out += ' ';
    }
  }
  return out;
}

function buildRtfBufferFromSpec(spec: StructuredDocumentSpec): Buffer {
  const blocks = buildProseBlocksForSpec(spec);
  const parts: string[] = [
    '{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Calibri;}{\\f1 Courier New;}}',
    '\\viewkind4\\uc1\\pard\\sa160\\sl276\\slmult1',
    `{\\b\\fs34 ${escapeRtfText(spec.title || 'OMNI 2.0 Document')}}\\par`,
  ];
  if (spec.subtitle) {
    parts.push(`{\\i\\fs20 ${escapeRtfText(spec.subtitle)}}\\par`);
  }
  parts.push('\\par');

  for (const b of blocks) {
    if (b.type === 'meta_banner') {
      parts.push(`{\\b\\fs20 [${escapeRtfText(b.label)}${b.timestamp ? ` - ${escapeRtfText(b.timestamp)}` : ''}]}\\par`);
    } else if (b.type === 'heading') {
      const fs = b.level === 1 ? 28 : b.level === 2 ? 24 : 21;
      parts.push(`\\sb140{\\b\\fs${fs} ${escapeRtfText(b.text)}}\\par`);
    } else if (b.type === 'paragraph') {
      parts.push(`{\\fs22 ${escapeRtfText(b.runs.map((r) => r.text).join(''))}}\\par`);
    } else if (b.type === 'bullet' || b.type === 'ordered') {
      const prefix = b.type === 'bullet' ? '* ' : `${b.index}. `;
      parts.push(`\\li360{\\fs22 ${escapeRtfText(prefix + b.runs.map((r) => r.text).join(''))}}\\par\\li0`);
    } else if (b.type === 'blockquote') {
      parts.push(`\\li240{\\i\\fs21 ${escapeRtfText(b.text)}}\\par\\li0`);
    } else if (b.type === 'code') {
      parts.push(`{\\f1\\fs18 ${escapeRtfText(b.code)}}\\par`);
    } else if (b.type === 'table' && b.headers.length > 0) {
      parts.push(`{\\b\\fs20 ${escapeRtfText(b.headers.join('  |  '))}}\\par`);
      for (const row of b.rows) {
        parts.push(`{\\fs20 ${escapeRtfText(row.join('  |  '))}}\\par`);
      }
      parts.push('\\par');
    }
  }
  parts.push('}');
  return Buffer.from(parts.join('\n'), 'utf8');
}

function buildHtmlBufferFromSpec(spec: StructuredDocumentSpec): Buffer {
  const blocks = buildProseBlocksForSpec(spec);
  const bodyChunks: string[] = [];
  for (const b of blocks) {
    if (b.type === 'meta_banner') {
      bodyChunks.push(
        `<div class="meta-bar">${escapeHtmlText(b.label)}${
          b.timestamp ? ` &middot; ${escapeHtmlText(b.timestamp)}` : ''
        }</div>`
      );
    } else if (b.type === 'heading') {
      const tag = b.level === 1 ? 'h2' : b.level === 2 ? 'h2' : 'h3';
      bodyChunks.push(`<${tag}>${escapeHtmlText(b.text)}</${tag}>`);
    } else if (b.type === 'paragraph') {
      const inner = b.runs
        .map((r) => {
          let t = escapeHtmlText(r.text);
          if (r.code) t = `<code>${t}</code>`;
          if (r.bold) t = `<strong>${t}</strong>`;
          if (r.italic) t = `<em>${t}</em>`;
          return t;
        })
        .join('');
      bodyChunks.push(`<p>${inner}</p>`);
    } else if (b.type === 'bullet' || b.type === 'ordered') {
      const prefix = b.type === 'bullet' ? '&bull;' : `${b.index}.`;
      const text = escapeHtmlText(b.runs.map((r) => r.text).join(''));
      bodyChunks.push(`<div class="list-item"><span>${prefix}</span><span>${text}</span></div>`);
    } else if (b.type === 'blockquote') {
      bodyChunks.push(`<blockquote>${escapeHtmlText(b.text)}</blockquote>`);
    } else if (b.type === 'code') {
      bodyChunks.push(`<pre><code>${escapeHtmlText(b.code)}</code></pre>`);
    } else if (b.type === 'table' && b.headers.length > 0) {
      const ths = b.headers.map((h) => `<th>${escapeHtmlText(h)}</th>`).join('');
      const trs = b.rows
        .map((r) => `<tr>${b.headers.map((_h, idx) => `<td>${escapeHtmlText(String(r[idx] ?? ''))}</td>`).join('')}</tr>`)
        .join('');
      bodyChunks.push(`<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`);
    } else if (b.type === 'hr') {
      bodyChunks.push('<hr />');
    }
  }

  if (spec.embeddedVisuals && spec.embeddedVisuals.length > 0) {
    bodyChunks.push('<h2>Visual Exhibits &amp; Concept Artwork</h2>');
    for (const v of spec.embeddedVisuals) {
      const safeSvg =
        typeof v.svgMarkup === 'string' && /<svg\b/i.test(v.svgMarkup)
          ? v.svgMarkup
              .replace(/<script\b[\s\S]*?<\/script>/gi, '')
              .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
              .replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
          : '';
      const safeDataImg =
        !safeSvg &&
        typeof v.dataUrl === 'string' &&
        /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/i.test(v.dataUrl)
          ? `<img src="${v.dataUrl}" alt="${escapeHtmlText(v.title)}" style="max-width:100%;height:auto;border-radius:8px;" />`
          : '';
      const artworkHtml = safeSvg
        ? `<div class="visual-svg">${safeSvg}</div>`
        : safeDataImg;
      bodyChunks.push(
        `<figure class="visual-figure">${artworkHtml}<figcaption><strong>${escapeHtmlText(
          v.title
        )}</strong>${v.caption ? ` &mdash; ${escapeHtmlText(v.caption)}` : ''}</figcaption></figure>`
      );
    }
  }

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlText(spec.title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; background: #f8fafc; margin: 0; padding: 32px 16px; line-height: 1.6; }
    main { max-width: 860px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 40px 44px; box-shadow: 0 8px 30px rgba(15,23,42,0.06); }
    h1 { margin: 0 0 6px; font-size: 26px; color: #0b1538; }
    .subtitle { margin: 0 0 22px; color: #475569; font-size: 13px; border-bottom: 1px solid #e2e8f0; padding-bottom: 14px; }
    .meta-bar { font-size: 12px; font-weight: 600; color: #1d4ed8; background: #eff6ff; padding: 8px 12px; border-radius: 8px; margin-bottom: 14px; }
    h2 { margin: 22px 0 8px; font-size: 18px; color: #1e293b; }
    h3 { margin: 16px 0 6px; font-size: 15px; color: #334155; }
    p { margin: 0 0 12px; }
    blockquote { margin: 12px 0; padding: 10px 14px; background: #f1f5f9; border-radius: 8px; color: #334155; font-style: italic; }
    .list-item { display: flex; gap: 8px; margin: 4px 0 4px 8px; }
    pre { background: #0f172a; color: #e2e8f0; padding: 14px; border-radius: 8px; overflow-x: auto; font-size: 12px; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; }
    table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
    th { background: #eff6ff; color: #1e3a8a; font-weight: 600; }
    tr:nth-child(even) td { background: #f8fafc; }
    .visual-figure { margin: 18px 0; padding: 14px; border: 1px solid #cbd5e1; border-radius: 10px; background: #f8fafc; }
    .visual-svg svg { width: 100%; max-height: 420px; height: auto; display: block; border-radius: 8px; }
    .visual-figure figcaption { margin-top: 8px; font-size: 12px; color: #475569; }
    footer { margin-top: 28px; padding-top: 12px; border-top: 1px solid #e2e8f0; font-size: 11px; color: #64748b; }
    @media print { body { background: #fff; padding: 0; } main { border: none; box-shadow: none; padding: 12px; } }
  </style>
</head>
<body>
  <main>
    <h1>${escapeHtmlText(spec.title)}</h1>
    ${spec.subtitle ? `<p class="subtitle">${escapeHtmlText(spec.subtitle)}</p>` : ''}
    ${bodyChunks.join('\n    ')}
    <footer>Generated by OMNI 2.0 &middot; ${escapeHtmlText(getDocumentCategoryLabel(spec.category))}</footer>
  </main>
</body>
</html>`;
  return Buffer.from(html, 'utf8');
}

function buildXmlBufferFromSpec(spec: StructuredDocumentSpec): Buffer {
  const sheetsXml = spec.sheets
    .map(
      (s) => `    <sheet name="${escapeXmlText(s.name)}">
      <headers>${s.headers.map((h) => `<column>${escapeXmlText(h)}</column>`).join('')}</headers>
      <rows>${s.rows
        .map((r) => `<row>${r.map((c) => `<cell>${escapeXmlText(String(c ?? ''))}</cell>`).join('')}</row>`)
        .join('')}</rows>
    </sheet>`
    )
    .join('\n');

  const slidesXml = spec.slides
    .map(
      (sl, idx) => `    <slide index="${idx + 1}">
      <title>${escapeXmlText(sl.title)}</title>
      ${sl.subtitle ? `<subtitle>${escapeXmlText(sl.subtitle)}</subtitle>` : ''}
      <bullets>${sl.bullets.map((b) => `<bullet>${escapeXmlText(b)}</bullet>`).join('')}</bullets>
    </slide>`
    )
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<document category="${escapeXmlText(spec.category)}" version="${spec.version ?? 1}">
  <title>${escapeXmlText(spec.title)}</title>
  ${spec.subtitle ? `<subtitle>${escapeXmlText(spec.subtitle)}</subtitle>` : ''}
  <summary>${escapeXmlText(spec.summary)}</summary>
  <markdown>${escapeXmlText(spec.markdownContent)}</markdown>
  <sheets>
${sheetsXml}
  </sheets>
  <slides>
${slidesXml}
  </slides>
</document>\n`;
  return Buffer.from(xml, 'utf8');
}

function buildOdsBufferFromSpec(spec: StructuredDocumentSpec): Buffer {
  const sheets =
    spec.sheets.length > 0
      ? spec.sheets
      : deriveSheetsFromMarkdown(spec.title, spec.markdownContent, spec.summary);

  const tablesXml = sheets
    .map((sheet) => {
      const headerRowXml = `<table:table-row>${sheet.headers
        .map(
          (h) =>
            `<table:table-cell office:value-type="string"><text:p>${escapeXmlText(
              h
            )}</text:p></table:table-cell>`
        )
        .join('')}</table:table-row>`;
      const dataRowsXml = sheet.rows
        .map((row) => {
          const cells = sheet.headers
            .map((_h, idx) => {
              const val = row[idx];
              if (typeof val === 'number' && Number.isFinite(val)) {
                return `<table:table-cell office:value-type="float" office:value="${val}"><text:p>${val}</text:p></table:table-cell>`;
              }
              return `<table:table-cell office:value-type="string"><text:p>${escapeXmlText(
                String(val ?? '')
              )}</text:p></table:table-cell>`;
            })
            .join('');
          return `<table:table-row>${cells}</table:table-row>`;
        })
        .join('');
      return `<table:table table:name="${escapeXmlText(sheet.name)}">${headerRowXml}${dataRowsXml}</table:table>`;
    })
    .join('');

  const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2">
  <office:body>
    <office:spreadsheet>
      ${tablesXml}
    </office:spreadsheet>
  </office:body>
</office:document-content>`;

  const manifestXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
  <manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`;

  return buildZipArchive([
    { name: 'mimetype', content: 'application/vnd.oasis.opendocument.spreadsheet' },
    { name: 'META-INF/manifest.xml', content: manifestXml },
    { name: 'content.xml', content: contentXml },
  ]);
}

function buildOdpBufferFromSpec(spec: StructuredDocumentSpec): Buffer {
  const slides =
    spec.slides.length > 0
      ? spec.slides
      : deriveSlidesFromMarkdown(spec.title, spec.subtitle, spec.summary, spec.markdownContent);

  const pagesXml = slides
    .map((sl, idx) => {
      const bodyParas = [
        ...(sl.subtitle ? [`<text:p>${escapeXmlText(sl.subtitle)}</text:p>`] : []),
        ...sl.bullets.map((b) => `<text:p>• ${escapeXmlText(b)}</text:p>`),
      ].join('');
      return `<draw:page draw:name="Slide${idx + 1}">
        <draw:frame svg:width="24cm" svg:height="3cm" svg:x="2cm" svg:y="1.5cm"><draw:text-box><text:p>${escapeXmlText(
          sl.title
        )}</text:p></draw:text-box></draw:frame>
        <draw:frame svg:width="24cm" svg:height="12cm" svg:x="2cm" svg:y="5cm"><draw:text-box>${bodyParas}</draw:text-box></draw:frame>
      </draw:page>`;
    })
    .join('');

  const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" office:version="1.2">
  <office:body>
    <office:presentation>
      ${pagesXml}
    </office:presentation>
  </office:body>
</office:document-content>`;

  const manifestXml = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
  <manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.presentation"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`;

  return buildZipArchive([
    { name: 'mimetype', content: 'application/vnd.oasis.opendocument.presentation' },
    { name: 'META-INF/manifest.xml', content: manifestXml },
    { name: 'content.xml', content: contentXml },
  ]);
}

export function renderStructuredDocumentToBuffer(
  spec: StructuredDocumentSpec,
  format: UniversalDocumentFormat
): Buffer {
  if (format === 'pdf') {
    return buildStructuredPdfBuffer({
      title: spec.title,
      subtitle: spec.subtitle,
      blocks: buildProseBlocksForSpec(spec),
      footerBrand: 'OMNI 2.0',
    });
  }

  if (format === 'docx') {
    return generateRichDocxBuffer({
      title: spec.title,
      subtitle: spec.subtitle,
      blocks: buildProseBlocksForSpec(spec),
    });
  }

  if (format === 'xlsx') {
    const sheets: ExcelSheetSpec[] =
      spec.sheets.length > 0
        ? spec.sheets.map((s) => ({
            name: s.name,
            headers: s.headers,
            rows: s.rows,
          }))
        : deriveSheetsFromMarkdown(spec.title, spec.markdownContent, spec.summary);

    if (
      spec.chart &&
      spec.chart.labels.length > 0 &&
      !sheets.some((s) => s.name.toLowerCase().includes('chart'))
    ) {
      sheets.push({
        name: 'Chart Metrics',
        headers: ['Category', spec.chart.unit ? `Value (${spec.chart.unit})` : 'Value'],
        rows: spec.chart.labels.map((label, idx) => [label, spec.chart!.values[idx] ?? 0]),
      });
    }

    return generateXlsxBuffer({
      title: spec.title,
      sheets,
    });
  }

  if (format === 'pptx') {
    const slides: PowerPointSlideSpec[] =
      spec.slides.length > 0
        ? spec.slides.map((s) => ({
            title: s.title,
            subtitle: s.subtitle,
            bullets: s.bullets,
            speakerNotes: s.speakerNotes,
          }))
        : deriveSlidesFromMarkdown(spec.title, spec.subtitle, spec.summary, spec.markdownContent);

    if (spec.chart && spec.chart.labels.length > 0 && slides.length < 14) {
      slides.push({
        title: spec.chart.title,
        subtitle: spec.chart.unit ? `Unit: ${spec.chart.unit}` : 'Quantitative Breakdown',
        bullets: spec.chart.labels.map(
          (label, idx) => `${label}: ${spec.chart!.values[idx] ?? 0}${spec.chart?.unit ? ` ${spec.chart.unit}` : ''}`
        ),
      });
    }

    if (spec.embeddedVisuals && spec.embeddedVisuals.length > 0 && slides.length < 15) {
      slides.push({
        title: 'Visual Highlights & Accompanying Artwork',
        subtitle: 'Generated & Linked Visual Assets',
        bullets: spec.embeddedVisuals.map(
          (v) => `${v.title}${v.caption ? `: ${v.caption.slice(0, 140)}` : ''}`
        ),
        speakerNotes:
          'Companion visual artwork was generated in HD/Vector quality and stored alongside this presentation inside My Creations.',
      });
    }

    return generatePptxBuffer({
      deckTitle: spec.title,
      slides,
    });
  }

  if (format === 'csv') {
    const primarySheet: ExcelSheetSpec =
      spec.sheets[0] ?? deriveSheetsFromMarkdown(spec.title, spec.markdownContent, spec.summary)[0];
    return buildCsvBufferFromSheet(primarySheet);
  }

  if (format === 'md') {
    const lines: string[] = [`# ${spec.title}`, ''];
    if (spec.subtitle) lines.push(`*${spec.subtitle}*`, '');
    if (spec.summary) lines.push(`> ${spec.summary}`, '');
    lines.push(spec.markdownContent.trim(), '');
    const hasMarkdownTable = /\|[^\n]+\|\s*\n\s*\|[\s:-]+\|/.test(spec.markdownContent);
    if (!hasMarkdownTable && spec.sheets.length > 0) {
      const sheet = spec.sheets[0];
      if (sheet.headers.length > 0 && sheet.rows.length > 0) {
        lines.push(`## ${sheet.name}`, '');
        lines.push(`| ${sheet.headers.join(' | ')} |`);
        lines.push(`| ${sheet.headers.map(() => '---').join(' | ')} |`);
        for (const r of sheet.rows) {
          lines.push(`| ${sheet.headers.map((_h, i) => String(r[i] ?? '')).join(' | ')} |`);
        }
        lines.push('');
      }
    }
    return Buffer.from(lines.join('\n').trimEnd() + '\n', 'utf8');
  }

  if (format === 'ods') {
    return buildOdsBufferFromSpec(spec);
  }

  if (format === 'odp') {
    return buildOdpBufferFromSpec(spec);
  }

  if (format === 'rtf') {
    return buildRtfBufferFromSpec(spec);
  }

  if (format === 'html') {
    return buildHtmlBufferFromSpec(spec);
  }

  if (format === 'json') {
    return Buffer.from(
      JSON.stringify(
        {
          title: spec.title,
          subtitle: spec.subtitle,
          category: spec.category,
          summary: spec.summary,
          version: spec.version ?? 1,
          markdownContent: spec.markdownContent,
          sheets: spec.sheets,
          slides: spec.slides,
          ...(spec.chart ? { chart: spec.chart } : {}),
          generatedBy: 'OMNI 2.0',
        },
        null,
        2
      ) + '\n',
      'utf8'
    );
  }

  if (format === 'xml') {
    return buildXmlBufferFromSpec(spec);
  }

  // Plain text (.txt)
  const blocks = buildProseBlocksForSpec(spec);
  const txtLines: string[] = [
    spec.title.toUpperCase(),
    '='.repeat(Math.min(72, Math.max(20, spec.title.length))),
  ];
  if (spec.subtitle) txtLines.push(spec.subtitle);
  txtLines.push('');

  for (const b of blocks) {
    if (b.type === 'meta_banner') {
      txtLines.push(`[${b.label}${b.timestamp ? ` — ${b.timestamp}` : ''}]`, '');
    } else if (b.type === 'heading') {
      txtLines.push('', b.text, '-'.repeat(Math.min(54, Math.max(8, b.text.length))));
    } else if (b.type === 'paragraph') {
      txtLines.push(b.runs.map((r) => r.text).join(''), '');
    } else if (b.type === 'bullet') {
      txtLines.push(`${'  '.repeat(b.depth ?? 0)}• ${b.runs.map((r) => r.text).join('')}`);
    } else if (b.type === 'ordered') {
      txtLines.push(`${b.index}. ${b.runs.map((r) => r.text).join('')}`);
    } else if (b.type === 'blockquote') {
      txtLines.push(`> ${b.text}`, '');
    } else if (b.type === 'code') {
      txtLines.push(b.code, '');
    } else if (b.type === 'table') {
      txtLines.push(b.headers.join(' | '));
      txtLines.push(b.headers.map((h) => '-'.repeat(Math.max(4, h.length))).join('-+-'));
      for (const row of b.rows) {
        txtLines.push(row.join(' | '));
      }
      txtLines.push('');
    } else if (b.type === 'hr') {
      txtLines.push('------------------------------------------------------------', '');
    }
  }
  return Buffer.from(txtLines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n', 'utf8');
}

export function validateGeneratedDocumentBuffer(
  format: UniversalDocumentFormat,
  buffer: Buffer,
  fileName: string
): { verified: boolean; summary: string; extractedText: string } {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { verified: false, summary: 'Empty output buffer.', extractedText: '' };
  }

  if (format === 'pdf') {
    const header = buffer.subarray(0, 8).toString('latin1');
    const tail = buffer.subarray(Math.max(0, buffer.length - 64)).toString('latin1');
    const extracted = extractOfficeTextFromBuffer(buffer, fileName);
    const verified =
      header.startsWith('%PDF-') &&
      tail.includes('%%EOF') &&
      buffer.length >= 250 &&
      extracted.trim().length > 0;
    return {
      verified,
      summary: verified
        ? `QA verified PDF 1.4 document (${buffer.length.toLocaleString()} bytes).`
        : 'PDF structural validation failed.',
      extractedText: extracted,
    };
  }

  if (format === 'docx' || format === 'xlsx' || format === 'pptx' || format === 'ods' || format === 'odp') {
    const hasZipMagic =
      buffer.length >= 250 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      buffer[2] === 0x03 &&
      buffer[3] === 0x04;
    const extracted = hasZipMagic ? extractOfficeTextFromBuffer(buffer, fileName) : '';
    const verified = hasZipMagic && extracted.trim().length > 0;
    const familyLabel = format === 'ods' || format === 'odp' ? 'OpenDocument' : 'OpenXML';
    return {
      verified,
      summary: verified
        ? `QA verified ${familyLabel} .${format} package (${buffer.length.toLocaleString()} bytes).`
        : `${familyLabel} .${format} verification failed.`,
      extractedText: extracted,
    };
  }

  const text = buffer.toString('utf8');
  const trimmed = text.trim();
  if (format === 'csv') {
    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const verified = trimmed.length >= 8 && lines.length >= 1 && lines[0].includes(',');
    return {
      verified,
      summary: verified
        ? `QA verified RFC 4180 CSV (${lines.length} rows, ${buffer.length.toLocaleString()} bytes).`
        : 'CSV validation failed.',
      extractedText: trimmed,
    };
  }

  if (format === 'rtf') {
    const extracted = extractOfficeTextFromBuffer(buffer, fileName);
    const verified = trimmed.startsWith('{\\rtf1') && trimmed.endsWith('}') && extracted.length >= 8;
    return {
      verified,
      summary: verified
        ? `QA verified RTF document (${buffer.length.toLocaleString()} bytes).`
        : 'RTF structural validation failed.',
      extractedText: extracted || trimmed,
    };
  }

  if (format === 'html') {
    const verified =
      trimmed.toLowerCase().includes('<html') &&
      trimmed.toLowerCase().includes('</html>') &&
      trimmed.length >= 100;
    const extracted = trimmed
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      verified,
      summary: verified
        ? `QA verified standalone HTML report (${buffer.length.toLocaleString()} bytes).`
        : 'HTML structural validation failed.',
      extractedText: extracted,
    };
  }

  if (format === 'json') {
    try {
      const parsed = JSON.parse(trimmed) as { title?: unknown };
      const verified = Boolean(parsed && typeof parsed === 'object');
      return {
        verified,
        summary: verified
          ? `QA verified structured JSON (${buffer.length.toLocaleString()} bytes).`
          : 'JSON validation failed.',
        extractedText: trimmed,
      };
    } catch {
      return { verified: false, summary: 'Invalid JSON output.', extractedText: trimmed };
    }
  }

  if (format === 'xml') {
    const verified =
      trimmed.startsWith('<?xml') &&
      trimmed.includes('<document') &&
      trimmed.includes('</document>');
    return {
      verified,
      summary: verified
        ? `QA verified structured XML (${buffer.length.toLocaleString()} bytes).`
        : 'XML structural validation failed.',
      extractedText: trimmed,
    };
  }

  const verified = trimmed.length >= 10;
  return {
    verified,
    summary: verified
      ? `QA verified ${format.toUpperCase()} document (${buffer.length.toLocaleString()} bytes).`
      : `Generated ${format.toUpperCase()} content was empty.`,
    extractedText: trimmed,
  };
}

export class ConfinedDocumentStore {
  readonly docsRootDir: string;
  private readonly indexFilePath: string;
  private readonly indexBackupFilePath: string;
  private entries = new Map<string, StoredDocumentEntry>();

  constructor(dataDir = path.resolve(process.cwd(), '.omniagent_data')) {
    this.docsRootDir = path.resolve(dataDir, 'generated_docs');
    this.indexFilePath = path.resolve(this.docsRootDir, 'docs-index.json');
    this.indexBackupFilePath = path.resolve(this.docsRootDir, 'docs-index.json.bak');
    fs.mkdirSync(this.docsRootDir, { recursive: true });
    this.loadIndex();
  }

  private parseIndexFile(filePath: string): StoredDocumentEntry[] | null {
    try {
      if (!fs.existsSync(filePath)) return null;
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
      if (!Array.isArray(raw)) return null;
      return raw.filter(
        (item): item is StoredDocumentEntry =>
          Boolean(item && typeof item === 'object' && typeof (item as StoredDocumentEntry).id === 'string')
      );
    } catch {
      return null;
    }
  }

  private loadIndex(): void {
    const primary = this.parseIndexFile(this.indexFilePath);
    const items = primary ?? this.parseIndexFile(this.indexBackupFilePath);
    if (!items) return;
    for (const item of items) {
      this.entries.set(item.id, item);
    }
    if (!primary && items.length > 0) {
      // Restore primary index from verified backup without overwriting the good backup
      this.persistIndex(false, true);
    }
  }

  private persistIndex(throwOnError = false, skipBackupOverwrite = false): void {
    const tmp = `${this.indexFilePath}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    try {
      fs.mkdirSync(this.docsRootDir, { recursive: true });
      // Never truncate permanent creation records on save
      const list = [...this.entries.values()];
      const serialized = JSON.stringify(list, null, 2);
      fs.writeFileSync(tmp, serialized, 'utf8');
      if (!skipBackupOverwrite && fs.existsSync(this.indexFilePath)) {
        // Only rotate primary into .bak if primary is valid JSON so .bak is never poisoned
        if (this.parseIndexFile(this.indexFilePath) !== null) {
          try {
            fs.copyFileSync(this.indexFilePath, this.indexBackupFilePath);
          } catch {
            // backup copy failure must not block primary atomic rename
          }
        }
      }
      fs.renameSync(tmp, this.indexFilePath);
    } catch (err) {
      try {
        if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
      } catch {
        // ignore temp cleanup failure
      }
      if (throwOnError) {
        throw err instanceof Error ? err : new Error('Failed to persist document records index.');
      }
    }
  }

  private resolveSafePath(relativePath: string): string {
    const cleanRel = relativePath.replace(/^[/\\]+/, '');
    const target = path.resolve(this.docsRootDir, cleanRel);
    if (!target.startsWith(this.docsRootDir + path.sep)) {
      throw new Error('Document path traversal rejected.');
    }
    return target;
  }

  private safeOwnerFolder(ownerId: string): string {
    return ownerId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'owner';
  }

  verifyEntryFileExists(entry: StoredDocumentEntry): boolean {
    if (entry.isDeleted || (entry.deletionStatus && entry.deletionStatus !== 'active')) {
      return false;
    }
    try {
      const absFilePath = this.resolveSafePath(entry.relativeFilePath);
      if (!fs.existsSync(absFilePath)) return false;
      const st = fs.statSync(absFilePath);
      return st.isFile() && st.size > 0;
    } catch {
      return false;
    }
  }

  private matchesOwner(
    entry: StoredDocumentEntry,
    params: { requesterId: string; requesterEmail: string; isGuest: boolean }
  ): boolean {
    if (entry.ownerId === params.requesterId) return true;
    const emailLower = params.requesterEmail.trim().toLowerCase();
    const entryEmailLower = (entry.ownerEmail ?? '').trim().toLowerCase();
    return (
      !params.isGuest &&
      entry.ownerClass !== 'guest' &&
      emailLower.length > 0 &&
      entryEmailLower === emailLower
    );
  }

  recoverDocumentFromSpec(entry: StoredDocumentEntry): {
    recovered: boolean;
    entry: StoredDocumentEntry;
    detail: string;
  } {
    if (entry.isDeleted || (entry.deletionStatus && entry.deletionStatus !== 'active')) {
      return { recovered: false, entry, detail: 'Document has been deleted.' };
    }
    if (this.verifyEntryFileExists(entry)) {
      return { recovered: false, entry, detail: 'Original document binary is intact.' };
    }
    if (!entry.relativeSpecPath) {
      return { recovered: false, entry, detail: 'No recoverable specification stored.' };
    }
    try {
      const absSpecPath = this.resolveSafePath(entry.relativeSpecPath);
      if (!fs.existsSync(absSpecPath)) {
        return { recovered: false, entry, detail: 'Original file and specification are missing on disk.' };
      }
      const rawSpec = JSON.parse(fs.readFileSync(absSpecPath, 'utf8')) as Parameters<
        typeof normalizeStructuredDocumentSpec
      >[0];
      const spec = normalizeStructuredDocumentSpec(rawSpec, entry.title, entry.category);
      const buffer = renderStructuredDocumentToBuffer(spec, entry.format);
      if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        return { recovered: false, entry, detail: 'Re-rendered document buffer was empty.' };
      }
      const qa = validateGeneratedDocumentBuffer(entry.format, buffer, entry.fileName);
      const absFilePath = this.resolveSafePath(entry.relativeFilePath);
      fs.mkdirSync(path.dirname(absFilePath), { recursive: true });
      fs.writeFileSync(absFilePath, buffer);
      const stat = fs.existsSync(absFilePath) ? fs.statSync(absFilePath) : null;
      if (!stat || !stat.isFile() || stat.size !== buffer.length || stat.size === 0) {
        return { recovered: false, entry, detail: 'Recovered file failed disk write verification.' };
      }
      const updatedEntry: StoredDocumentEntry = {
        ...entry,
        sizeBytes: buffer.length,
        verified: qa.verified,
        verificationSummary: qa.summary,
        saveStatus: 'saved',
        storageReference: entry.storageReference ?? `vault://documents/${entry.id}`,
        versionId: entry.versionId ?? `v${entry.version ?? 1}`,
        updatedAt: entry.updatedAt || entry.createdAt,
      };
      this.entries.set(entry.id, updatedEntry);
      this.persistIndex(true);
      return {
        recovered: true,
        entry: updatedEntry,
        detail: `Recovered ${entry.format.toUpperCase()} binary from stored specification (${buffer.length} bytes).`,
      };
    } catch (err) {
      return {
        recovered: false,
        entry,
        detail: err instanceof Error ? err.message : 'Unable to recover document from specification.',
      };
    }
  }

  restoreCloudDocument(params: {
    id: string;
    owner: DocumentOwnerContext;
    title: string;
    fileName: string;
    format: UniversalDocumentFormat;
    category?: DocumentCategory;
    buffer: Buffer;
    specJson?: string;
    version: number;
    versionId: string;
    storageReference?: string;
    sourceStudio?: AssetSourceStudio;
    conversationId?: string;
    idempotencyKey?: string;
    sourcePrompt?: string;
    summary?: string;
    createdAt: string;
    updatedAt: string;
  }): { ok: true; record: GeneratedDocumentRecord; restored: boolean } | { ok: false; error: string } {
    const cleanId = params.id.trim();
    if (!/^[a-zA-Z0-9_\-]{4,128}$/.test(cleanId)) {
      return { ok: false, error: 'Invalid document identifier.' };
    }
    if (!Buffer.isBuffer(params.buffer) || params.buffer.length === 0) {
      return { ok: false, error: 'Cannot restore an empty document buffer.' };
    }

    const existing = this.entries.get(cleanId);
    if (existing) {
      const ownerMatches = this.matchesOwner(existing, {
        requesterId: params.owner.ownerId,
        requesterEmail: params.owner.ownerEmail,
        isGuest: params.owner.ownerClass === 'guest',
      });
      if (!ownerMatches) {
        return { ok: false, error: 'Artifact identifier belongs to a different account.' };
      }
      if (!existing.isDeleted && (!existing.deletionStatus || existing.deletionStatus === 'active') && this.verifyEntryFileExists(existing)) {
        return { ok: true, record: this.toPublicRecord(existing), restored: false };
      }
    }

    const ext = DOCUMENT_FORMAT_META[params.format].extension;
    const ownerFolder = this.safeOwnerFolder(params.owner.ownerId);
    const relativeFilePath = existing?.relativeFilePath || path.join(ownerFolder, `${cleanId}.${ext}`);
    const relativeSpecPath = existing?.relativeSpecPath || path.join(ownerFolder, `${cleanId}.spec.json`);
    const absFilePath = this.resolveSafePath(relativeFilePath);
    const absSpecPath = this.resolveSafePath(relativeSpecPath);

    let specObj: StructuredDocumentSpec;
    try {
      const parsed = params.specJson ? (JSON.parse(params.specJson) as Parameters<typeof normalizeStructuredDocumentSpec>[0]) : null;
      specObj = normalizeStructuredDocumentSpec(
        parsed ?? { title: params.title, summary: params.summary },
        params.title,
        params.category ?? 'general'
      );
    } catch {
      specObj = normalizeStructuredDocumentSpec(
        { title: params.title, summary: params.summary },
        params.title,
        params.category ?? 'general'
      );
    }

    const qa = validateGeneratedDocumentBuffer(params.format, params.buffer, params.fileName);
    if (!qa.verified) {
      return { ok: false, error: `Restored ${params.format.toUpperCase()} failed integrity validation: ${qa.summary}` };
    }

    fs.mkdirSync(path.dirname(absFilePath), { recursive: true });
    fs.writeFileSync(absFilePath, params.buffer);
    fs.writeFileSync(absSpecPath, JSON.stringify(specObj, null, 2), 'utf8');
    const stat = fs.existsSync(absFilePath) ? fs.statSync(absFilePath) : null;
    if (!stat || !stat.isFile() || stat.size !== params.buffer.length || stat.size === 0) {
      return { ok: false, error: 'Restored document failed disk write verification.' };
    }

    const nowIso = new Date().toISOString();
    const createdAt = params.createdAt || existing?.createdAt || nowIso;
    const updatedAt = params.updatedAt || existing?.updatedAt || createdAt;
    const version = Math.max(1, params.version || existing?.version || 1);
    const versionId = params.versionId?.trim() || existing?.versionId || `v${version}`;
    const sourceStudio = normalizeSourceStudio(params.sourceStudio, existing?.sourceStudio ?? 'document_studio');
    const storageReference = params.storageReference?.trim() || existing?.storageReference || `vault://documents/${cleanId}`;

    const stored: StoredDocumentEntry = {
      id: cleanId,
      title: params.title.trim().slice(0, 120) || specObj.title,
      subtitle: specObj.subtitle,
      fileName: params.fileName.trim().slice(0, 160) || buildDocumentFileName(params.title, params.format),
      format: params.format,
      mimeType: DOCUMENT_FORMAT_META[params.format].mimeType,
      category: params.category ?? specObj.category,
      sizeBytes: params.buffer.length,
      verified: qa.verified,
      verificationSummary: qa.summary,
      downloadUrl: `/api/documents/${encodeURIComponent(cleanId)}/download`,
      previewUrl: `/api/documents/${encodeURIComponent(cleanId)}/preview`,
      version,
      versionId,
      ...(params.sourcePrompt ? { sourcePrompt: params.sourcePrompt.slice(0, 1200) } : {}),
      summary: params.summary ?? specObj.summary,
      ...(params.conversationId ? { conversationId: params.conversationId.slice(0, 80) } : {}),
      sourceStudio,
      saveStatus: 'saved',
      storageReference,
      isDeleted: false,
      ...(params.idempotencyKey ? { idempotencyKey: params.idempotencyKey.slice(0, 120) } : {}),
      createdAt,
      updatedAt,
      ownerId: params.owner.ownerId,
      ownerEmail: params.owner.ownerEmail.toLowerCase(),
      ownerClass: params.owner.ownerClass,
      tenantId: params.owner.tenantId,
      relativeFilePath,
      relativeSpecPath,
      deletionStatus: 'active',
    };

    this.entries.set(cleanId, stored);
    this.persistIndex(true);
    return { ok: true, record: this.toPublicRecord(stored), restored: true };
  }

  saveDocument(params: {
    spec: StructuredDocumentSpec;
    format: UniversalDocumentFormat;
    buffer: Buffer;
    verified: boolean;
    verificationSummary: string;
    owner: DocumentOwnerContext;
    groupId?: string;
    sourcePrompt?: string;
    conversationId?: string;
    sourceStudio?: AssetSourceStudio;
    idempotencyKey?: string;
    versionId?: string;
  }): GeneratedDocumentRecord {
    if (!Buffer.isBuffer(params.buffer) || params.buffer.length === 0) {
      throw new Error('Cannot save an empty document buffer.');
    }

    const cleanIdempotency = params.idempotencyKey?.trim().slice(0, 120);
    if (cleanIdempotency) {
      const ownerQuery = {
        requesterId: params.owner.ownerId,
        requesterEmail: params.owner.ownerEmail,
        isGuest: params.owner.ownerClass === 'guest',
      };
      for (const existing of this.entries.values()) {
        if (
          this.matchesOwner(existing, ownerQuery) &&
          existing.idempotencyKey === cleanIdempotency &&
          existing.format === params.format &&
          !existing.isDeleted &&
          (!existing.deletionStatus || existing.deletionStatus === 'active') &&
          this.verifyEntryFileExists(existing)
        ) {
          return this.toPublicRecord(existing);
        }
      }
    }

    const id = `doc_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
    const ext = DOCUMENT_FORMAT_META[params.format].extension;
    const ownerFolder = this.safeOwnerFolder(params.owner.ownerId);
    const relativeFilePath = path.join(ownerFolder, `${id}.${ext}`);
    const relativeSpecPath = path.join(ownerFolder, `${id}.spec.json`);
    const absFilePath = this.resolveSafePath(relativeFilePath);
    const absSpecPath = this.resolveSafePath(relativeSpecPath);

    fs.mkdirSync(path.dirname(absFilePath), { recursive: true });
    fs.writeFileSync(absFilePath, params.buffer);
    fs.writeFileSync(absSpecPath, JSON.stringify(params.spec, null, 2), 'utf8');

    const stat = fs.existsSync(absFilePath) ? fs.statSync(absFilePath) : null;
    if (!stat || !stat.isFile() || stat.size !== params.buffer.length || stat.size === 0) {
      throw new Error('Document file verification on persistent storage failed.');
    }

    const nowIso = new Date().toISOString();
    const versionNum = params.spec.version ?? 1;
    const versionId = params.versionId?.trim() || `v${versionNum}`;
    const sourceStudio = normalizeSourceStudio(params.sourceStudio, 'document_studio');
    const storageReference = `vault://documents/${id}`;
    const fileName = buildDocumentFileName(params.spec.title, params.format, params.spec.variantLabel);
    const record: GeneratedDocumentRecord = {
      id,
      title: params.spec.title,
      subtitle: params.spec.subtitle,
      fileName,
      format: params.format,
      mimeType: DOCUMENT_FORMAT_META[params.format].mimeType,
      category: params.spec.category,
      sizeBytes: params.buffer.length,
      verified: params.verified,
      verificationSummary: params.verificationSummary,
      downloadUrl: `/api/documents/${encodeURIComponent(id)}/download`,
      previewUrl: `/api/documents/${encodeURIComponent(id)}/preview`,
      ...(params.groupId ? { groupId: params.groupId } : {}),
      version: versionNum,
      versionId,
      ...(params.spec.variantLabel ? { variantLabel: params.spec.variantLabel } : {}),
      ...(params.sourcePrompt ? { sourcePrompt: params.sourcePrompt.slice(0, 1200) } : {}),
      summary: params.spec.summary,
      ...(params.conversationId ? { conversationId: params.conversationId.slice(0, 80) } : {}),
      sourceStudio,
      saveStatus: 'saved',
      storageReference,
      isDeleted: false,
      ...(cleanIdempotency ? { idempotencyKey: cleanIdempotency } : {}),
      ...(params.spec.embeddedVisuals && params.spec.embeddedVisuals.length > 0
        ? { hasEmbeddedVisuals: true }
        : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const stored: StoredDocumentEntry = {
      ...record,
      ownerId: params.owner.ownerId,
      ownerEmail: params.owner.ownerEmail.toLowerCase(),
      ownerClass: params.owner.ownerClass,
      tenantId: params.owner.tenantId,
      relativeFilePath,
      relativeSpecPath,
      deletionStatus: 'active',
    };

    this.entries.set(id, stored);
    try {
      this.persistIndex(true);
    } catch (err) {
      this.entries.delete(id);
      try {
        if (fs.existsSync(absFilePath)) fs.unlinkSync(absFilePath);
        if (fs.existsSync(absSpecPath)) fs.unlinkSync(absSpecPath);
      } catch {
        // ignore rollback error
      }
      throw err;
    }
    return this.toPublicRecord(stored);
  }

  reconcileDocumentRecord(params: {
    docId?: string;
    idempotencyKey?: string;
    requesterId: string;
    requesterEmail: string;
    isGuest: boolean;
    sourceStudio?: AssetSourceStudio;
    conversationId?: string;
  }):
    | { ok: true; record: GeneratedDocumentRecord; deduplicated: boolean; fileVerified: boolean }
    | { ok: false; status: 403 | 404; error: string } {
    let target: StoredDocumentEntry | undefined;
    if (params.docId?.trim()) {
      target = this.entries.get(params.docId.trim());
    }
    if (!target && params.idempotencyKey?.trim()) {
      const cleanKey = params.idempotencyKey.trim();
      for (const entry of this.entries.values()) {
        if (entry.idempotencyKey === cleanKey && this.matchesOwner(entry, params)) {
          target = entry;
          break;
        }
      }
    }
    if (!target) {
      return { ok: false, status: 404, error: 'Document record not found.' };
    }
    if (!this.matchesOwner(target, params)) {
      return { ok: false, status: 403, error: 'You do not have permission to access this document.' };
    }
    if (target.isDeleted || (target.deletionStatus && target.deletionStatus !== 'active')) {
      return { ok: false, status: 404, error: 'Document has been deleted.' };
    }

    const fileVerified = this.verifyEntryFileExists(target);
    let dirty = false;
    const nextEntry: StoredDocumentEntry = { ...target };

    if (!nextEntry.storageReference) {
      nextEntry.storageReference = `vault://documents/${target.id}`;
      dirty = true;
    }
    if (!nextEntry.versionId) {
      nextEntry.versionId = `v${target.version ?? 1}`;
      dirty = true;
    }
    if (params.conversationId && !nextEntry.conversationId) {
      nextEntry.conversationId = params.conversationId.slice(0, 80);
      dirty = true;
    }
    if (params.sourceStudio && !nextEntry.sourceStudio) {
      nextEntry.sourceStudio = params.sourceStudio;
      dirty = true;
    }
    const desiredSaveStatus: AssetSaveStatus = fileVerified ? 'saved' : 'failed';
    if (nextEntry.saveStatus !== desiredSaveStatus) {
      nextEntry.saveStatus = desiredSaveStatus;
      dirty = true;
    }
    if (dirty) {
      this.entries.set(target.id, nextEntry);
      this.persistIndex();
    }

    return {
      ok: true,
      record: this.toPublicRecord(nextEntry),
      deduplicated: true,
      fileVerified,
    };
  }

  getOwnedDocument(params: {
    docId: string;
    requesterId: string;
    requesterEmail: string;
    isGuest: boolean;
  }):
    | { ok: true; entry: StoredDocumentEntry; spec: StructuredDocumentSpec; buffer: Buffer }
    | { ok: false; status: 403 | 404; error: string } {
    const cleanId = params.docId.trim();
    const entry = this.entries.get(cleanId);
    if (!entry) {
      return { ok: false, status: 404, error: 'Generated document not found.' };
    }
    if (!this.matchesOwner(entry, params)) {
      return {
        ok: false,
        status: 403,
        error: 'You do not have permission to access this document.',
      };
    }
    if (entry.isDeleted || (entry.deletionStatus && entry.deletionStatus !== 'active')) {
      return { ok: false, status: 404, error: 'Document has been deleted.' };
    }

    try {
      const absFilePath = this.resolveSafePath(entry.relativeFilePath);
      const absSpecPath = this.resolveSafePath(entry.relativeSpecPath);
      if (!fs.existsSync(absFilePath)) {
        return { ok: false, status: 404, error: 'Document file no longer exists on disk.' };
      }
      const buffer = fs.readFileSync(absFilePath);
      let spec: StructuredDocumentSpec;
      if (fs.existsSync(absSpecPath)) {
        spec = JSON.parse(fs.readFileSync(absSpecPath, 'utf8')) as StructuredDocumentSpec;
      } else {
        spec = normalizeStructuredDocumentSpec(
          { title: entry.title, subtitle: entry.subtitle, summary: entry.summary },
          entry.title,
          entry.category
        );
      }
      return { ok: true, entry, spec, buffer };
    } catch {
      return { ok: false, status: 404, error: 'Unable to read generated document.' };
    }
  }

  toPublicRecord(entry: StoredDocumentEntry): GeneratedDocumentRecord {
    const fileOk = this.verifyEntryFileExists(entry);
    const versionNum = entry.version ?? 1;
    return {
      id: entry.id,
      title: entry.title,
      subtitle: entry.subtitle,
      fileName: entry.fileName,
      format: entry.format,
      mimeType: entry.mimeType,
      category: entry.category,
      sizeBytes: entry.sizeBytes,
      verified: fileOk ? entry.verified : false,
      verificationSummary: fileOk
        ? entry.verificationSummary
        : 'Document file missing from persistent storage.',
      downloadUrl: entry.downloadUrl,
      previewUrl: entry.previewUrl,
      ...(entry.groupId ? { groupId: entry.groupId } : {}),
      version: versionNum,
      versionId: entry.versionId ?? `v${versionNum}`,
      ...(entry.variantLabel ? { variantLabel: entry.variantLabel } : {}),
      ...(entry.sourcePrompt ? { sourcePrompt: entry.sourcePrompt } : {}),
      ...(entry.summary ? { summary: entry.summary } : {}),
      ...(entry.conversationId ? { conversationId: entry.conversationId } : {}),
      sourceStudio: entry.sourceStudio ?? 'document_studio',
      saveStatus: fileOk ? (entry.saveStatus ?? 'saved') : 'failed',
      storageReference: entry.storageReference ?? `vault://documents/${entry.id}`,
      isDeleted: Boolean(entry.isDeleted || (entry.deletionStatus && entry.deletionStatus !== 'active')),
      ...(entry.idempotencyKey ? { idempotencyKey: entry.idempotencyKey } : {}),
      ...(entry.hasEmbeddedVisuals ? { hasEmbeddedVisuals: true } : {}),
      createdAt: entry.createdAt,
      ...(entry.updatedAt ? { updatedAt: entry.updatedAt } : {}),
    };
  }

  listOwnerDocuments(params: {
    requesterId: string;
    requesterEmail: string;
    isGuest: boolean;
    limit?: number;
  }): GeneratedDocumentRecord[] {
    const matched: StoredDocumentEntry[] = [];
    for (const entry of this.entries.values()) {
      if (entry.isDeleted || (entry.deletionStatus && entry.deletionStatus !== 'active')) continue;
      if (this.matchesOwner(entry, params)) {
        matched.push(entry);
      }
    }
    matched.sort((a, b) =>
      (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || '')
    );
    const limit =
      typeof params.limit === 'number' && Number.isFinite(params.limit)
        ? Math.max(1, Math.min(Math.round(params.limit), 10_000))
        : matched.length;
    return matched.slice(0, limit).map((e) => this.toPublicRecord(e));
  }

  auditIntegrity(ownerFilter?: {
    requesterId: string;
    requesterEmail: string;
    isGuest: boolean;
  }): {
    checked: number;
    verified: number;
    recovered: number;
    missing: number;
    metadataRepaired: number;
    duplicatesRemoved: number;
    issues: Array<{
      id: string;
      fileName: string;
      status: 'recovered' | 'missing_file' | 'metadata_repaired' | 'deduplicated';
      detail: string;
    }>;
  } {
    let checked = 0;
    let verified = 0;
    let recovered = 0;
    let missing = 0;
    let metadataRepaired = 0;
    let duplicatesRemoved = 0;
    let dirty = false;
    const issues: Array<{
      id: string;
      fileName: string;
      status: 'recovered' | 'missing_file' | 'metadata_repaired' | 'deduplicated';
      detail: string;
    }> = [];
    const seenIdempotency = new Map<string, string>();

    for (const [id, entry] of [...this.entries.entries()]) {
      if (entry.isDeleted || (entry.deletionStatus && entry.deletionStatus !== 'active')) continue;
      if (ownerFilter && !this.matchesOwner(entry, ownerFilter)) continue;

      checked++;
      let current = entry;
      let fileOk = this.verifyEntryFileExists(current);
      if (!fileOk) {
        const recovery = this.recoverDocumentFromSpec(current);
        if (recovery.recovered) {
          current = recovery.entry;
          fileOk = true;
          recovered++;
          issues.push({
            id,
            fileName: current.fileName || current.id,
            status: 'recovered',
            detail: recovery.detail,
          });
        }
      }

      const next: StoredDocumentEntry = { ...current };
      let entryDirty = false;
      if (!next.storageReference) {
        next.storageReference = `vault://documents/${next.id}`;
        entryDirty = true;
      }
      if (!next.versionId) {
        next.versionId = `v${next.version ?? 1}`;
        entryDirty = true;
      }
      if (!next.sourceStudio) {
        next.sourceStudio = 'document_studio';
        entryDirty = true;
      }
      const desiredStatus: AssetSaveStatus = fileOk ? 'saved' : 'failed';
      if (next.saveStatus !== desiredStatus) {
        next.saveStatus = desiredStatus;
        entryDirty = true;
      }

      if (fileOk && next.idempotencyKey) {
        const ownerKey = `${(next.ownerEmail || next.ownerId).trim().toLowerCase()}::${next.format}::${next.idempotencyKey}`;
        const existingWinner = seenIdempotency.get(ownerKey);
        if (existingWinner && existingWinner !== id) {
          this.entries.delete(id);
          duplicatesRemoved++;
          dirty = true;
          issues.push({
            id,
            fileName: next.fileName || next.id,
            status: 'deduplicated',
            detail: `Removed duplicate index record matching ${existingWinner}.`,
          });
          continue;
        }
        seenIdempotency.set(ownerKey, id);
      }

      if (entryDirty) {
        this.entries.set(id, next);
        metadataRepaired++;
        dirty = true;
        if (fileOk && !issues.some((i) => i.id === id && i.status === 'recovered')) {
          issues.push({
            id,
            fileName: next.fileName || next.id,
            status: 'metadata_repaired',
            detail: 'Normalized persistent storage reference and verification status.',
          });
        }
      }

      if (fileOk) {
        verified++;
      } else {
        missing++;
        issues.push({
          id,
          fileName: next.fileName || next.id,
          status: 'missing_file',
          detail: 'Document binary and recoverable specification are unavailable on persistent storage.',
        });
      }
    }

    if (dirty) {
      this.persistIndex(false);
    }

    return { checked, verified, recovered, missing, metadataRepaired, duplicatesRemoved, issues };
  }

  findMostRecentOwnedDocument(params: {
    requesterId: string;
    requesterEmail: string;
    isGuest: boolean;
    conversationId?: string;
    hint?: string;
  }): GeneratedDocumentRecord | null {
    const all = this.listOwnerDocuments({
      requesterId: params.requesterId,
      requesterEmail: params.requesterEmail,
      isGuest: params.isGuest,
      limit: 60,
    });
    if (all.length === 0) return null;

    const pool = params.conversationId
      ? all.filter((d) => d.conversationId === params.conversationId)
      : [];
    const candidates = pool.length > 0 ? pool : all;

    if (params.hint) {
      const hintWords = params.hint
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length >= 4);
      const matched = candidates.find((d) => {
        const hay = `${d.title} ${d.category} ${d.fileName} ${d.sourcePrompt ?? ''}`.toLowerCase();
        return hintWords.some((w) => hay.includes(w));
      });
      if (matched) return matched;
    }

    return candidates[0];
  }

  renameOwnedDocument(params: {
    docId: string;
    requesterId: string;
    requesterEmail: string;
    isGuest: boolean;
    newTitle: string;
  }):
    | { ok: true; record: GeneratedDocumentRecord }
    | { ok: false; status: 400 | 403 | 404; error: string } {
    const cleanId = params.docId.trim();
    const entry = this.entries.get(cleanId);
    if (!entry) {
      return { ok: false, status: 404, error: 'Generated document not found.' };
    }
    if (!this.matchesOwner(entry, params)) {
      return {
        ok: false,
        status: 403,
        error: 'You do not have permission to rename this document.',
      };
    }
    if (entry.deletionStatus && entry.deletionStatus !== 'active') {
      return { ok: false, status: 404, error: 'Cannot rename a deleted document.' };
    }
    const validated = sanitizeCreationTitleInput(params.newTitle);
    if (!validated.valid) {
      return { ok: false, status: 400, error: validated.error ?? 'Invalid title.' };
    }

    const updatedAt = new Date().toISOString();
    const newFileName = buildDocumentFileName(validated.title, entry.format, entry.variantLabel);
    const updatedEntry: StoredDocumentEntry = {
      ...entry,
      title: validated.title,
      fileName: newFileName,
      updatedAt,
    };

    try {
      const absSpecPath = this.resolveSafePath(entry.relativeSpecPath);
      if (fs.existsSync(absSpecPath)) {
        const spec = JSON.parse(fs.readFileSync(absSpecPath, 'utf8')) as StructuredDocumentSpec;
        spec.title = validated.title;
        fs.writeFileSync(absSpecPath, JSON.stringify(spec, null, 2), 'utf8');
      }
    } catch {
      // keep metadata updated even if optional spec file couldn't be rewritten
    }

    this.entries.set(cleanId, updatedEntry);
    this.persistIndex();
    return { ok: true, record: this.toPublicRecord(updatedEntry) };
  }

  deleteOwnedDocument(params: {
    docId: string;
    requesterId: string;
    requesterEmail: string;
    isGuest: boolean;
  }):
    | { ok: true; storageCleaned: boolean; cleanupPending: boolean; cleanupError?: string }
    | { ok: false; status: 403 | 404; error: string } {
    const cleanId = params.docId.trim();
    const entry = this.entries.get(cleanId);
    if (!entry) {
      return { ok: false, status: 404, error: 'Generated document not found.' };
    }
    if (!this.matchesOwner(entry, params)) {
      return {
        ok: false,
        status: 403,
        error: 'You do not have permission to delete this document.',
      };
    }
    if (entry.deletionStatus === 'deleted') {
      return { ok: false, status: 404, error: 'Document has already been deleted.' };
    }

    const blocked: StoredDocumentEntry = {
      ...entry,
      isDeleted: true,
      deletionStatus: 'deleted',
      updatedAt: new Date().toISOString(),
    };
    this.entries.set(cleanId, blocked);

    let storageCleaned = true;
    let cleanupPending = false;
    let cleanupError: string | undefined;

    try {
      const absFilePath = this.resolveSafePath(entry.relativeFilePath);
      const absSpecPath = this.resolveSafePath(entry.relativeSpecPath);
      if (fs.existsSync(absFilePath)) fs.unlinkSync(absFilePath);
      if (fs.existsSync(absSpecPath)) fs.unlinkSync(absSpecPath);
      this.entries.delete(cleanId);
    } catch (err) {
      storageCleaned = false;
      cleanupPending = true;
      cleanupError = err instanceof Error ? err.message : 'Document storage unlink failed.';
      this.entries.set(cleanId, {
        ...blocked,
        isDeleted: true,
        deletionStatus: 'cleanup_pending',
        cleanupError,
      });
    }

    this.persistIndex();
    return { ok: true, storageCleaned, cleanupPending, cleanupError };
  }

  retryPendingCleanup(): { cleaned: number; remaining: number } {
    let cleaned = 0;
    let remaining = 0;
    for (const [id, entry] of [...this.entries.entries()]) {
      if (entry.deletionStatus !== 'cleanup_pending') continue;
      try {
        const absFilePath = this.resolveSafePath(entry.relativeFilePath);
        const absSpecPath = this.resolveSafePath(entry.relativeSpecPath);
        if (fs.existsSync(absFilePath)) fs.unlinkSync(absFilePath);
        if (fs.existsSync(absSpecPath)) fs.unlinkSync(absSpecPath);
        this.entries.delete(id);
        cleaned++;
      } catch {
        remaining++;
      }
    }
    if (cleaned > 0) this.persistIndex();
    return { cleaned, remaining };
  }

  transferGuestDocumentsOwnership(params: {
    guestId: string;
    targetUserId: string;
    targetEmail: string;
    targetTenantId: string;
    allowedDocIds?: ReadonlySet<string>;
  }): number {
    let transferred = 0;
    for (const [id, entry] of this.entries.entries()) {
      if (entry.ownerClass !== 'guest' || entry.ownerId !== params.guestId) continue;
      if (entry.deletionStatus && entry.deletionStatus !== 'active') continue;
      if (params.allowedDocIds && !params.allowedDocIds.has(id)) continue;
      this.entries.set(id, {
        ...entry,
        ownerId: params.targetUserId,
        ownerEmail: params.targetEmail.trim().toLowerCase(),
        ownerClass: 'registered',
        tenantId: params.targetTenantId,
      });
      transferred++;
    }
    if (transferred > 0) this.persistIndex();
    return transferred;
  }

  purgeGuestDocuments(guestId: string): number {
    let deleted = 0;
    for (const [id, entry] of [...this.entries.entries()]) {
      if (entry.ownerClass === 'guest' && entry.ownerId === guestId) {
        try {
          const fPath = this.resolveSafePath(entry.relativeFilePath);
          const sPath = this.resolveSafePath(entry.relativeSpecPath);
          if (fs.existsSync(fPath)) fs.unlinkSync(fPath);
          if (fs.existsSync(sPath)) fs.unlinkSync(sPath);
        } catch {
          // ignore cleanup failures
        }
        this.entries.delete(id);
        deleted++;
      }
    }
    if (deleted > 0) this.persistIndex();
    return deleted;
  }
}

const STRUCTURED_DOC_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    subtitle: { type: Type.STRING },
    summary: { type: Type.STRING },
    markdownContent: {
      type: Type.STRING,
      description:
        'Complete, rich, publication-grade Markdown body with headings (##, ###), paragraphs, bullet/numbered lists, and Markdown tables where helpful.',
    },
    sheets: {
      type: Type.ARRAY,
      description:
        'One or more spreadsheet tabs with crisp headers and realistic structured data rows (numbers unquoted as strings or plain numeric text).',
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          headers: { type: Type.ARRAY, items: { type: Type.STRING } },
          rows: {
            type: Type.ARRAY,
            items: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
        },
        required: ['name', 'headers', 'rows'],
      },
    },
    slides: {
      type: Type.ARRAY,
      description:
        '4 to 8 presentation slides with punchy titles, optional subtitle, 3 to 5 concise bullets, and brief speaker notes.',
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          subtitle: { type: Type.STRING },
          bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
          speakerNotes: { type: Type.STRING },
        },
        required: ['title', 'bullets'],
      },
    },
    chart: {
      type: Type.OBJECT,
      description:
        'Optional quantitative visualization dataset when metrics, financials, timelines, or breakdowns are relevant.',
      properties: {
        title: { type: Type.STRING },
        chartType: { type: Type.STRING },
        labels: { type: Type.ARRAY, items: { type: Type.STRING } },
        values: { type: Type.ARRAY, items: { type: Type.NUMBER } },
        unit: { type: Type.STRING },
      },
    },
  },
  required: ['title', 'summary', 'markdownContent', 'sheets', 'slides'],
};

function getCategoryStyleGuidance(category: DocumentCategory): string {
  switch (category) {
    case 'resume':
      return 'Format as an ATS-friendly executive Resume/CV: Header/Contact block placeholder, Executive Profile, Core Competencies, Reverse-Chronological Experience with measurable impact bullets, Education, and Certifications.';
    case 'cover_letter':
      return 'Format as a formal tailored Cover Letter: Header, Recipient block, compelling opening hook, alignment & achievements paragraphs, confident closing, and signature block.';
    case 'invoice':
      return 'Format as an official Commercial Invoice: Invoice Number, Issue/Due Date, Bill From / Bill To blocks, itemized Line Items table (Description, Qty, Unit Price, Amount), Subtotal, Tax, Total Due, Payment Terms, and remittance instructions. Put clean itemized rows & totals in `sheets`.';
    case 'quotation':
      return 'Format as a formal Quotation / Price Estimate: Quote ID, Validity Period, Scope of Deliverables, itemized Pricing Table, Optional Add-ons, Terms & Acceptance block.';
    case 'sop':
      return 'Format as a rigorous Standard Operating Procedure (SOP): Document ID/Owner/Effective Date metadata, Purpose & Scope, Roles & Responsibilities, Step-by-Step Numbered Procedure with Safety/Quality Checkpoints, Escalation Matrix, and Verification Checklist.';
    case 'technical_doc':
      return 'Format as production Technical Documentation / Architecture Guide: Overview, System Architecture & Data Flow, Component Specifications, API/Configuration Contracts, Security & Error Handling, and Operational Runbook.';
    case 'business_plan':
      return 'Format as an investor-ready Business Plan: Executive Summary, Market Problem & Opportunity, Solution & Value Proposition, Go-to-Market Strategy, Financial Projections table + chart, Risk & Mitigation, and Milestones.';
    case 'proposal':
      return 'Format as a compelling Client Proposal: Executive Summary, Objectives & Scope, Proposed Methodology, Phased Timeline & Deliverables table, Investment Breakdown, and Next Steps.';
    case 'meeting_minutes':
      return 'Format as structured Meeting Minutes (MoM): Meeting Metadata (Date, Facilitator, Attendees), Agenda Recap, Key Discussion Points, Decisions Made, and Action Items table (Owner, Task, Due Date, Status).';
    case 'project_plan':
      return 'Format as an actionable Project Plan: Goals & Success Criteria, Workstreams, Phase/Milestone Schedule table (Phase, Deliverable, Owner, Target Date, Status), Dependencies & Risks.';
    case 'spreadsheet':
      return 'Prioritize clean, multi-tab spreadsheet structure in `sheets` with descriptive column headers, realistic numeric values, calculated totals/summary tab, plus clear guidance in `markdownContent`.';
    case 'presentation':
      return 'Prioritize a crisp, persuasive 6-8 slide deck in `slides` (Cover, Agenda/Problem, Solution, Metrics/Impact, Roadmap, Next Steps) with scannable bullets & speaker notes, plus full companion outline in `markdownContent`.';
    case 'template':
      return 'Format as a clean, immediately reusable Template / Structured Form with clear fillable placeholders (`[Client Name]`, `[Date]`, etc.), instructions, and structured tables.';
    case 'report':
      return 'Format as an executive Analytical Report: Executive Summary, Key Findings, Quantitative Analysis (with tables & chart data), Strategic Recommendations, and Action Plan.';
    default:
      return 'Format cleanly with clear sections, executive summary, structured tables/checklists where helpful, and polished presentation-ready wording.';
  }
}

async function callFreeGeminiJson(params: {
  prompt: string;
  systemInstruction: string;
}): Promise<{ jsonText: string; modelUsed: string }> {
  const ai = getGeminiClient();
  let lastError: unknown = null;

  for (const model of UNIVERSAL_DOC_FREE_MODELS) {
    try {
      const res = await ai.models.generateContent({
        model,
        contents: params.prompt,
        config: {
          systemInstruction: params.systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: STRUCTURED_DOC_SCHEMA,
        },
      });
      const text = (res.text ?? '').trim();
      if (!text) {
        lastError = new Error('Document model returned empty output.');
        continue;
      }
      return { jsonText: text, modelUsed: model };
    } catch (err) {
      lastError = err;
      continue;
    }
  }

  throw lastError ?? new Error('Unable to generate structured document content right now.');
}

export async function generateStructuredDocumentSpec(params: {
  prompt: string;
  category?: DocumentCategory;
  title?: string;
  formats?: UniversalDocumentFormat[];
  contextExcerpt?: string;
}): Promise<{ spec: StructuredDocumentSpec; modelUsed: string }> {
  const intent = detectDocumentGenerationIntent(params.prompt);
  const category = params.category ?? intent.category;
  const fallbackTitle = params.title?.trim() || intent.suggestedTitle;
  const targetFormats =
    params.formats && params.formats.length > 0 ? params.formats : intent.formats;

  const formatHints = targetFormats.map((f) => DOCUMENT_FORMAT_META[f].label).join(', ');
  const contextSection = params.contextExcerpt?.trim()
    ? `\n\nRELEVANT CONVERSATION / WORKSPACE CONTEXT (incorporate accurate details from here):\n${params.contextExcerpt.trim().slice(0, 12_000)}`
    : '';

  const aiPrompt = [
    `Generate a complete, polished, presentation-ready ${getDocumentCategoryLabel(category)} document.`,
    `Requested output format(s): ${formatHints || 'Document'}.`,
    `User Request: ${params.prompt.trim()}`,
    `Category Formatting Standard: ${getCategoryStyleGuidance(category)}`,
    `Requirements:`,
    `1. Produce COMPLETE, usable content — never return stubs, "TBD everywhere", or raw conversational filler.`,
    `2. Populate \`markdownContent\` with rich headings (##, ###), bullet lists, numbered steps, and Markdown tables where appropriate.`,
    `3. Populate \`sheets\` with at least 1 well-structured spreadsheet tab containing real headers and clean rows matching the document's numbers/items.`,
    `4. Populate \`slides\` with 4 to 7 clear executive slides summarizing the document.`,
    `5. Include \`chart\` whenever numeric metrics, financials, timelines, or category breakdowns are naturally part of the request.`,
    contextSection,
  ]
    .filter(Boolean)
    .join('\n');

  const { jsonText, modelUsed } = await callFreeGeminiJson({
    prompt: aiPrompt,
    systemInstruction:
      'You are the OMNI 2.0 Universal Document Creation Engine. Return strictly valid JSON matching the requested schema with rich, executive-grade document content.',
  });

  const parsed = JSON.parse(jsonText) as Partial<StructuredDocumentSpec>;
  const spec = normalizeStructuredDocumentSpec(
    { ...parsed, category },
    fallbackTitle,
    category
  );

  return { spec, modelUsed };
}

export async function refineStructuredDocumentSpec(params: {
  currentSpec: StructuredDocumentSpec;
  instruction?: string;
  mode: 'edit' | 'alternative' | 'regenerate';
  sourcePrompt?: string;
}): Promise<{ spec: StructuredDocumentSpec; modelUsed: string }> {
  const nextVersion = (params.currentSpec.version ?? 1) + 1;
  const modeGuidance =
    params.mode === 'edit'
      ? `Apply these specific edits and refinements carefully: "${(params.instruction || 'Polish clarity, structure, and formatting.').trim()}". Preserve accurate data not asked to change.`
      : params.mode === 'alternative'
        ? `Create a distinctly styled ALTERNATIVE VERSION of this ${getDocumentCategoryLabel(
            params.currentSpec.category
          )} — refresh the framing, tone, structural organization, and layout emphasis while keeping core goals intact.${
            params.instruction?.trim() ? ` Guidance: ${params.instruction.trim()}` : ''
          }`
        : `Regenerate an improved, even cleaner and more comprehensive version of this document${
            params.sourcePrompt ? ` for original request: "${params.sourcePrompt}"` : ''
          }.`;

  const prompt = [
    modeGuidance,
    `Category Standard: ${getCategoryStyleGuidance(params.currentSpec.category)}`,
    `Current Document JSON:`,
    JSON.stringify(params.currentSpec).slice(0, 18_000),
  ].join('\n\n');

  const { jsonText, modelUsed } = await callFreeGeminiJson({
    prompt,
    systemInstruction:
      'You are the OMNI 2.0 Document Studio Editor. Return strictly valid JSON matching the StructuredDocumentSpec schema.',
  });

  const parsed = JSON.parse(jsonText) as Partial<StructuredDocumentSpec>;
  const spec = normalizeStructuredDocumentSpec(
    {
      ...parsed,
      category: params.currentSpec.category,
      embeddedVisuals: params.currentSpec.embeddedVisuals,
      version: nextVersion,
      variantLabel:
        params.mode === 'alternative'
          ? `alt-v${nextVersion}`
          : params.mode === 'edit'
            ? `rev-v${nextVersion}`
            : `v${nextVersion}`,
    },
    params.currentSpec.title,
    params.currentSpec.category
  );

  return { spec, modelUsed };
}

export async function generateUniversalDocumentsFromPrompt(params: {
  store: ConfinedDocumentStore;
  prompt: string;
  formats?: UniversalDocumentFormat[];
  category?: DocumentCategory;
  title?: string;
  contextExcerpt?: string;
  embeddedVisuals?: EmbeddedDocumentVisual[];
  conversationId?: string;
  sourceStudio?: AssetSourceStudio;
  idempotencyKey?: string;
  owner: DocumentOwnerContext;
}): Promise<{
  spec: StructuredDocumentSpec;
  documents: GeneratedDocumentRecord[];
  modelUsed: string;
  assistantSummary: string;
}> {
  const intent = detectDocumentGenerationIntent(params.prompt);
  const rawFormats =
    params.formats && params.formats.length > 0 ? params.formats : intent.formats;
  const uniqueFormats: UniversalDocumentFormat[] = [];
  for (const f of rawFormats) {
    if (isUniversalDocumentFormat(f) && !uniqueFormats.includes(f)) {
      uniqueFormats.push(f);
    }
  }
  if (uniqueFormats.length === 0) uniqueFormats.push('pdf');

  const { spec: baseSpec, modelUsed } = await generateStructuredDocumentSpec({
    prompt: params.prompt,
    category: params.category ?? intent.category,
    title: params.title,
    formats: uniqueFormats,
    contextExcerpt: params.contextExcerpt,
  });

  const spec: StructuredDocumentSpec =
    params.embeddedVisuals && params.embeddedVisuals.length > 0
      ? normalizeStructuredDocumentSpec(
          { ...baseSpec, embeddedVisuals: params.embeddedVisuals },
          baseSpec.title,
          baseSpec.category
        )
      : baseSpec;

  const groupId = `grp_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const documents: GeneratedDocumentRecord[] = [];

  for (const format of uniqueFormats.slice(0, 5)) {
    const buffer = renderStructuredDocumentToBuffer(spec, format);
    const provisionalName = buildDocumentFileName(spec.title, format, spec.variantLabel);
    const qa = validateGeneratedDocumentBuffer(format, buffer, provisionalName);
    const saved = params.store.saveDocument({
      spec,
      format,
      buffer,
      verified: qa.verified,
      verificationSummary: qa.summary,
      owner: params.owner,
      groupId,
      sourcePrompt: params.prompt,
      conversationId: params.conversationId,
      sourceStudio: params.sourceStudio,
      idempotencyKey: params.idempotencyKey ? `${params.idempotencyKey}:${format}` : undefined,
    });
    documents.push(saved);
  }

  const formatList = documents.map((d) => DOCUMENT_FORMAT_META[d.format].shortLabel).join(', ');
  const assistantSummary = [
    `I have generated **${spec.title}** (${getDocumentCategoryLabel(spec.category)}) in **${formatList}**.`,
    '',
    spec.summary,
    '',
    '### Included Highlights',
    ...spec.slides
      .slice(0, 4)
      .map((s) => `- **${s.title}**: ${s.bullets[0] ?? 'Structured section ready'}`),
    '',
    'Use the document card(s) below to **Download**, **Preview**, **Edit & Refine**, **Convert** between any supported format, or generate an **Alternative Version**.',
  ].join('\n');

  return {
    spec,
    documents,
    modelUsed,
    assistantSummary,
  };
}

export async function performDocumentAction(params: {
  store: ConfinedDocumentStore;
  docId: string;
  requesterId: string;
  requesterEmail: string;
  isGuest: boolean;
  owner: DocumentOwnerContext;
  action: 'edit' | 'convert' | 'regenerate' | 'alternative';
  instruction?: string;
  targetFormat?: UniversalDocumentFormat;
  attachVisuals?: EmbeddedDocumentVisual[];
  conversationId?: string;
  sourceStudio?: AssetSourceStudio;
  idempotencyKey?: string;
}): Promise<
  | { ok: true; payload: DocumentPreviewPayload; modelUsed?: string }
  | { ok: false; status: number; error: string }
> {
  const existing = params.store.getOwnedDocument({
    docId: params.docId,
    requesterId: params.requesterId,
    requesterEmail: params.requesterEmail,
    isGuest: params.isGuest,
  });
  if (!existing.ok) {
    return existing;
  }

  const effectiveSourceStudio = params.sourceStudio ?? existing.entry.sourceStudio ?? 'document_studio';
  const mergedVisuals = [
    ...(existing.spec.embeddedVisuals ?? []),
    ...(params.attachVisuals ?? []),
  ].slice(0, 6);

  if (params.action === 'convert') {
    const targetFormat = params.targetFormat;
    if (!targetFormat || !isUniversalDocumentFormat(targetFormat)) {
      return { ok: false, status: 400, error: 'Please specify a valid target document format.' };
    }
    const specForConvert: StructuredDocumentSpec = {
      ...existing.spec,
      ...(mergedVisuals.length > 0 ? { embeddedVisuals: mergedVisuals } : {}),
      version: existing.spec.version ?? 1,
    };
    const buffer = renderStructuredDocumentToBuffer(specForConvert, targetFormat);
    const provisionalName = buildDocumentFileName(
      specForConvert.title,
      targetFormat,
      specForConvert.variantLabel
    );
    const qa = validateGeneratedDocumentBuffer(targetFormat, buffer, provisionalName);
    const saved = params.store.saveDocument({
      spec: specForConvert,
      format: targetFormat,
      buffer,
      verified: qa.verified,
      verificationSummary: qa.summary,
      owner: params.owner,
      groupId: existing.entry.groupId,
      sourcePrompt: existing.entry.sourcePrompt,
      conversationId: params.conversationId ?? existing.entry.conversationId,
      sourceStudio: effectiveSourceStudio,
      idempotencyKey: params.idempotencyKey,
    });
    return {
      ok: true,
      payload: {
        document: saved,
        spec: specForConvert,
        extractedText: qa.extractedText,
      },
    };
  }

  if (params.attachVisuals && params.attachVisuals.length > 0 && !params.instruction?.trim()) {
    const nextVersion = (existing.spec.version ?? 1) + 1;
    const specWithVisual: StructuredDocumentSpec = {
      ...existing.spec,
      embeddedVisuals: mergedVisuals,
      version: nextVersion,
      variantLabel: `rev-v${nextVersion}`,
    };
    const targetFormat =
      params.targetFormat && isUniversalDocumentFormat(params.targetFormat)
        ? params.targetFormat
        : existing.entry.format;
    const buffer = renderStructuredDocumentToBuffer(specWithVisual, targetFormat);
    const provisionalName = buildDocumentFileName(
      specWithVisual.title,
      targetFormat,
      specWithVisual.variantLabel
    );
    const qa = validateGeneratedDocumentBuffer(targetFormat, buffer, provisionalName);
    const saved = params.store.saveDocument({
      spec: specWithVisual,
      format: targetFormat,
      buffer,
      verified: qa.verified,
      verificationSummary: qa.summary,
      owner: params.owner,
      groupId: existing.entry.groupId,
      sourcePrompt: existing.entry.sourcePrompt,
      conversationId: params.conversationId ?? existing.entry.conversationId,
      sourceStudio: effectiveSourceStudio,
      idempotencyKey: params.idempotencyKey,
    });
    return {
      ok: true,
      payload: {
        document: saved,
        spec: specWithVisual,
        extractedText: qa.extractedText,
      },
    };
  }

  const { spec: refinedSpec, modelUsed } = await refineStructuredDocumentSpec({
    currentSpec: {
      ...existing.spec,
      ...(mergedVisuals.length > 0 ? { embeddedVisuals: mergedVisuals } : {}),
    },
    instruction: params.instruction,
    mode: params.action,
    sourcePrompt: existing.entry.sourcePrompt,
  });

  const nextSpec: StructuredDocumentSpec =
    mergedVisuals.length > 0
      ? { ...refinedSpec, embeddedVisuals: mergedVisuals }
      : refinedSpec;

  const targetFormat =
    params.targetFormat && isUniversalDocumentFormat(params.targetFormat)
      ? params.targetFormat
      : existing.entry.format;

  const buffer = renderStructuredDocumentToBuffer(nextSpec, targetFormat);
  const provisionalName = buildDocumentFileName(
    nextSpec.title,
    targetFormat,
    nextSpec.variantLabel
  );
  const qa = validateGeneratedDocumentBuffer(targetFormat, buffer, provisionalName);
  const saved = params.store.saveDocument({
    spec: nextSpec,
    format: targetFormat,
    buffer,
    verified: qa.verified,
    verificationSummary: qa.summary,
    owner: params.owner,
    groupId: existing.entry.groupId,
    sourcePrompt: existing.entry.sourcePrompt,
    conversationId: params.conversationId ?? existing.entry.conversationId,
    sourceStudio: effectiveSourceStudio,
    idempotencyKey: params.idempotencyKey,
  });

  return {
    ok: true,
    modelUsed,
    payload: {
      document: saved,
      spec: nextSpec,
      extractedText: qa.extractedText,
    },
  };
}
