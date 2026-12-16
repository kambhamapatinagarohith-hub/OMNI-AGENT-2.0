import { type ExcelSheetSpec } from './officeGenerate.ts';
import {
  buildCleanExportFilename,
  getExportMimeType,
  parseInlineMarkdownRuns,
  parseMarkdownToBlocks,
  sanitizeExportBaseName,
  toExportMessageInputs,
  type ExportDocumentFormat,
  type ExportDocumentScope,
  type ExportMessageInput,
  type RichWordBlock,
  type RichWordInlineRun,
} from './exportShared.ts';

export {
  buildCleanExportFilename,
  getExportMimeType,
  parseInlineMarkdownRuns,
  parseMarkdownToBlocks,
  sanitizeExportBaseName,
  toExportMessageInputs,
  type ExportDocumentFormat,
  type ExportDocumentScope,
  type ExportMessageInput,
  type RichWordBlock,
  type RichWordInlineRun,
};

// -------------------- Pure-Node Multi-Page PDF 1.4 Generator --------------------

function toPdfWinAnsiSafe(text: string): string {
  const normalized = String(text || '')
    .replace(/[\u2018\u2019\u201A]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '--')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u00B7/g, '·')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u2713|\u2714/g, '[OK]')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
  return normalized
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapTextToCols(text: string, maxCols: number): string[] {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [''];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (word.length > maxCols) {
      if (current) {
        lines.push(current);
        current = '';
      }
      for (let idx = 0; idx < word.length; idx += maxCols) {
        lines.push(word.slice(idx, idx + maxCols));
      }
      continue;
    }
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxCols) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

export interface StructuredPdfRenderInput {
  title: string;
  subtitle?: string;
  blocks: RichWordBlock[];
  footerBrand?: string;
}

export function buildStructuredPdfBuffer(spec: StructuredPdfRenderInput): Buffer {
  const pageWidth = 612;
  const pageHeight = 792;
  const marginX = 50;
  const topY = 740;
  const bottomY = 56;
  const contentWidth = pageWidth - marginX * 2;

  const pages: string[][] = [[]];
  let cursorY = topY;

  const currentPage = () => pages[pages.length - 1];
  const pushOp = (op: string) => currentPage().push(op);

  const ensureSpace = (neededPt: number) => {
    if (cursorY - neededPt < bottomY) {
      pages.push([]);
      cursorY = topY;
    }
  };

  const drawTextLine = (params: {
    text: string;
    x: number;
    y: number;
    font: 'F1' | 'F2' | 'F3' | 'F4';
    size: number;
    rgb?: [number, number, number];
  }) => {
    const [r, g, b] = params.rgb ?? [0.1, 0.14, 0.24];
    pushOp(
      `BT /${params.font} ${params.size} Tf ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(
        3
      )} rg ${params.x.toFixed(1)} ${params.y.toFixed(1)} Td (${toPdfWinAnsiSafe(
        params.text
      )}) Tj ET`
    );
  };

  const drawRect = (params: {
    x: number;
    y: number;
    w: number;
    h: number;
    fillRgb?: [number, number, number];
    strokeRgb?: [number, number, number];
  }) => {
    if (params.fillRgb) {
      const [r, g, b] = params.fillRgb;
      pushOp(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`);
    }
    if (params.strokeRgb) {
      const [r, g, b] = params.strokeRgb;
      pushOp(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG 0.6 w`);
    }
    const mode = params.fillRgb && params.strokeRgb ? 'B' : params.fillRgb ? 'f' : 'S';
    pushOp(
      `${params.x.toFixed(1)} ${params.y.toFixed(1)} ${params.w.toFixed(1)} ${params.h.toFixed(
        1
      )} re ${mode}`
    );
  };

  const titleLines = wrapTextToCols(spec.title || 'OMNI AGENT 2.0 Document', 54);
  for (const line of titleLines) {
    ensureSpace(24);
    drawTextLine({ text: line, x: marginX, y: cursorY, font: 'F2', size: 17, rgb: [0.07, 0.11, 0.25] });
    cursorY -= 22;
  }
  if (spec.subtitle?.trim()) {
    const subLines = wrapTextToCols(spec.subtitle.trim(), 84);
    for (const sLine of subLines) {
      ensureSpace(15);
      drawTextLine({ text: sLine, x: marginX, y: cursorY, font: 'F1', size: 9.5, rgb: [0.35, 0.42, 0.55] });
      cursorY -= 13;
    }
  }
  pushOp(`0.82 0.86 0.94 RG 0.8 w ${marginX} ${cursorY.toFixed(1)} m ${pageWidth - marginX} ${cursorY.toFixed(1)} l S`);
  cursorY -= 16;

  for (const block of spec.blocks) {
    if (block.type === 'meta_banner') {
      ensureSpace(26);
      drawRect({
        x: marginX,
        y: cursorY - 5,
        w: contentWidth,
        h: 19,
        fillRgb: [0.93, 0.95, 1.0],
      });
      const label = `${block.label}${block.timestamp ? `  ·  ${block.timestamp}` : ''}`;
      drawTextLine({
        text: label,
        x: marginX + 8,
        y: cursorY + 1,
        font: 'F2',
        size: 9.5,
        rgb: [0.12, 0.3, 0.78],
      });
      cursorY -= 24;
    } else if (block.type === 'heading') {
      const size = block.level === 1 ? 13.5 : block.level === 2 ? 12 : 10.8;
      const maxCols = Math.floor(contentWidth / (size * 0.54));
      const lines = wrapTextToCols(block.text, maxCols);
      cursorY -= 4;
      for (const line of lines) {
        ensureSpace(size + 6);
        drawTextLine({
          text: line,
          x: marginX,
          y: cursorY,
          font: 'F2',
          size,
          rgb: [0.09, 0.14, 0.3],
        });
        cursorY -= size + 5;
      }
      cursorY -= 2;
    } else if (block.type === 'paragraph') {
      const plain = block.runs.map((r) => r.text).join('');
      const lines = wrapTextToCols(plain, 88);
      for (const line of lines) {
        ensureSpace(15);
        drawTextLine({ text: line, x: marginX, y: cursorY, font: 'F1', size: 10.2 });
        cursorY -= 14.5;
      }
      cursorY -= 5;
    } else if (block.type === 'bullet' || block.type === 'ordered') {
      const indentPx = block.type === 'bullet' ? 14 + (block.depth ?? 0) * 14 : 16;
      const prefix = block.type === 'bullet' ? '*' : `${block.index}.`;
      const plain = block.runs.map((r) => r.text).join('');
      const lines = wrapTextToCols(plain, Math.max(40, Math.floor((contentWidth - indentPx - 14) / 5.4)));
      lines.forEach((line, lIdx) => {
        ensureSpace(15);
        if (lIdx === 0) {
          drawTextLine({
            text: prefix,
            x: marginX + indentPx - 10,
            y: cursorY,
            font: 'F2',
            size: 10,
            rgb: [0.15, 0.38, 0.92],
          });
        }
        drawTextLine({ text: line, x: marginX + indentPx, y: cursorY, font: 'F1', size: 10 });
        cursorY -= 14;
      });
      cursorY -= 3;
    } else if (block.type === 'blockquote') {
      const lines = wrapTextToCols(block.text, 80);
      const boxH = lines.length * 13.5 + 8;
      ensureSpace(boxH + 4);
      drawRect({
        x: marginX + 4,
        y: cursorY - (lines.length - 1) * 13.5 - 4,
        w: contentWidth - 4,
        h: boxH,
        fillRgb: [0.96, 0.97, 0.99],
      });
      drawRect({
        x: marginX + 4,
        y: cursorY - (lines.length - 1) * 13.5 - 4,
        w: 2.5,
        h: boxH,
        fillRgb: [0.23, 0.51, 0.96],
      });
      for (const line of lines) {
        drawTextLine({
          text: line,
          x: marginX + 14,
          y: cursorY,
          font: 'F3',
          size: 9.8,
          rgb: [0.22, 0.28, 0.4],
        });
        cursorY -= 13.5;
      }
      cursorY -= 6;
    } else if (block.type === 'code') {
      const rawLines = block.code.replace(/\r\n/g, '\n').split('\n');
      const wrappedCode: string[] = [];
      for (const rl of rawLines) {
        if (!rl) {
          wrappedCode.push('');
        } else {
          for (let k = 0; k < rl.length; k += 82) {
            wrappedCode.push(rl.slice(k, k + 82));
          }
        }
      }
      if (block.language) {
        ensureSpace(16);
        drawRect({ x: marginX, y: cursorY - 4, w: contentWidth, h: 15, fillRgb: [0.1, 0.15, 0.3] });
        drawTextLine({
          text: block.language.toUpperCase(),
          x: marginX + 8,
          y: cursorY,
          font: 'F4',
          size: 8.5,
          rgb: [0.78, 0.85, 1],
        });
        cursorY -= 15;
      }
      for (const cl of wrappedCode) {
        ensureSpace(13);
        drawRect({ x: marginX, y: cursorY - 3, w: contentWidth, h: 12.5, fillRgb: [0.94, 0.96, 0.99] });
        drawTextLine({
          text: cl || ' ',
          x: marginX + 8,
          y: cursorY,
          font: 'F4',
          size: 8.8,
          rgb: [0.08, 0.12, 0.22],
        });
        cursorY -= 12.2;
      }
      cursorY -= 7;
    } else if (block.type === 'table' && block.headers.length > 0) {
      const cols = Math.min(6, block.headers.length);
      const colW = contentWidth / cols;
      const cellMaxChars = Math.max(8, Math.floor((colW - 10) / 5.2));
      const allRows = [block.headers.slice(0, cols), ...block.rows.map((r) => r.slice(0, cols))];
      allRows.forEach((row, rIdx) => {
        const isHeader = rIdx === 0;
        const wrappedCells = Array.from({ length: cols }, (_, cIdx) =>
          wrapTextToCols(row[cIdx] ?? '', cellMaxChars)
        );
        const maxLines = Math.max(1, ...wrappedCells.map((c) => c.length));
        const rowH = maxLines * 12 + 8;
        ensureSpace(rowH + 2);
        const rowTop = cursorY + 10;
        const rowBottom = rowTop - rowH;
        drawRect({
          x: marginX,
          y: rowBottom,
          w: contentWidth,
          h: rowH,
          fillRgb: isHeader ? [0.91, 0.94, 1.0] : rIdx % 2 === 0 ? [0.98, 0.99, 1.0] : [1, 1, 1],
          strokeRgb: [0.82, 0.86, 0.93],
        });
        wrappedCells.forEach((cellLines, cIdx) => {
          cellLines.forEach((line, lIdx) => {
            drawTextLine({
              text: line,
              x: marginX + cIdx * colW + 5,
              y: rowTop - 12 - lIdx * 11.5,
              font: isHeader ? 'F2' : 'F1',
              size: 8.8,
              rgb: isHeader ? [0.1, 0.22, 0.55] : [0.15, 0.2, 0.3],
            });
          });
        });
        cursorY = rowBottom - 10;
      });
      cursorY -= 4;
    } else if (block.type === 'hr') {
      ensureSpace(14);
      pushOp(
        `0.85 0.88 0.95 RG 0.6 w ${marginX} ${cursorY.toFixed(1)} m ${pageWidth - marginX} ${cursorY.toFixed(1)} l S`
      );
      cursorY -= 12;
    }
  }

  const totalPages = pages.length;
  const brand = (spec.footerBrand || 'OMNI AGENT 2.0').trim();
  pages.forEach((ops, idx) => {
    const footerY = 30;
    const footerText = `${brand}  ·  Page ${idx + 1} of ${totalPages}`;
    ops.push(
      `BT /F1 8.5 Tf 0.45 0.50 0.60 rg ${marginX}.0 ${footerY}.0 Td (${toPdfWinAnsiSafe(
        footerText
      )}) Tj ET`
    );
  });

  const objects: string[] = [];
  const pageObjIds: number[] = [];

  objects.push('');
  objects.push('');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');

  for (const ops of pages) {
    const pageObjId = objects.length + 1;
    const contentObjId = objects.length + 2;
    pageObjIds.push(pageObjId);
    const streamBody = ops.join('\n');
    const streamBytes = Buffer.byteLength(streamBody, 'latin1');

    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> >> /Contents ${contentObjId} 0 R >>`
    );
    objects.push(`<< /Length ${streamBytes} >>\nstream\n${streamBody}\nendstream`);
  }

  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Count ${pageObjIds.length} /Kids [${pageObjIds
    .map((id) => `${id} 0 R`)
    .join(' ')}] >>`;

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
  const offsets: number[] = [0];
  let byteOffset = chunks[0].length;

  objects.forEach((objBody, idx) => {
    offsets.push(byteOffset);
    const serialized = `${idx + 1} 0 obj\n${objBody}\nendobj\n`;
    const buf = Buffer.from(serialized, 'latin1');
    chunks.push(buf);
    byteOffset += buf.length;
  });

  const xrefOffset = byteOffset;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(xrefLines.join('') + trailer, 'latin1'));

  return Buffer.concat(chunks);
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  if (typeof value === 'boolean') {
    return value ? 'TRUE' : 'FALSE';
  }
  let str = String(value);
  const trimmed = str.trimStart();
  const isNumericString = /^-?\d+(?:\.\d+)?$/.test(trimmed);
  if (!isNumericString && /^[=+\-@\t\r]/.test(trimmed)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvBufferFromSheet(sheet: ExcelSheetSpec): Buffer {
  const lines: string[] = [];
  if (sheet.headers.length > 0) {
    lines.push(sheet.headers.map((h) => escapeCsvCell(h)).join(','));
  }
  for (const row of sheet.rows) {
    lines.push(row.map((cell) => escapeCsvCell(cell)).join(','));
  }
  return Buffer.from(lines.join('\r\n') + '\r\n', 'utf8');
}
