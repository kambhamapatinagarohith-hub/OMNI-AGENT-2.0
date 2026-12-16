import { crc32, deflateRawSync } from 'node:zlib';

export interface ZipFileInput {
  name: string;
  content: Buffer | string;
}

function dosTimeAndDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);

  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

/**
 * Build a standard ZIP buffer (PKZIP 2.0 compatible) with DEFLATE compression
 * using Node's built-in zlib so generated .docx/.xlsx/.pptx files are real
 * binary Office OpenXML packages readable by Word, Excel, PowerPoint, and
 * `extractOfficeTextFromBuffer`.
 */
export function buildZipArchive(files: ZipFileInput[]): Buffer {
  const now = new Date();
  const { dosTime, dosDate } = dosTimeAndDate(now);

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const cleanName = file.name.replace(/^\/+/, '');
    const nameBuf = Buffer.from(cleanName, 'utf8');
    const rawBuf = Buffer.isBuffer(file.content)
      ? file.content
      : Buffer.from(file.content, 'utf8');

    const checksum = crc32(rawBuf) >>> 0;
    const compressed = deflateRawSync(rawBuf);
    const useStore = compressed.length >= rawBuf.length;
    const payload = useStore ? rawBuf : compressed;
    const method = useStore ? 0 : 8;

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localParts.push(localHeader, nameBuf, payload);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 filename flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk number
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE(0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuffer = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirBuffer.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirBuffer, eocd]);
}

function escapeXml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface WordSectionInput {
  heading?: string;
  paragraphs?: string[];
  bullets?: string[];
}

export interface WordDocumentSpec {
  title: string;
  subtitle?: string;
  sections: WordSectionInput[];
}

export function generateDocxBuffer(spec: WordDocumentSpec): Buffer {
  const title = (spec.title || 'OmniAgent Report').trim();
  const paragraphsXml: string[] = [];

  const addParagraph = (text: string, opts?: { bold?: boolean; sizeHalfPt?: number }) => {
    const runProps: string[] = [];
    if (opts?.bold) runProps.push('<w:b/>');
    if (opts?.sizeHalfPt) {
      runProps.push(`<w:sz w:val="${opts.sizeHalfPt}"/><w:szCs w:val="${opts.sizeHalfPt}"/>`);
    }
    const rPr = runProps.length > 0 ? `<w:rPr>${runProps.join('')}</w:rPr>` : '';
    paragraphsXml.push(
      `<w:p><w:r>${rPr}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`
    );
  };

  addParagraph(title, { bold: true, sizeHalfPt: 36 });
  if (spec.subtitle?.trim()) {
    addParagraph(spec.subtitle.trim(), { sizeHalfPt: 22 });
  }
  addParagraph('');

  for (const section of spec.sections) {
    if (section.heading?.trim()) {
      addParagraph(section.heading.trim(), { bold: true, sizeHalfPt: 28 });
    }
    for (const para of section.paragraphs ?? []) {
      if (para.trim()) addParagraph(para.trim(), { sizeHalfPt: 22 });
    }
    for (const bullet of section.bullets ?? []) {
      if (bullet.trim()) addParagraph(`• ${bullet.trim()}`, { sizeHalfPt: 22 });
    }
    addParagraph('');
  }

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${paragraphsXml.join('\n    ')}
    <w:sectPr/>
  </w:body>
</w:document>`;

  return buildZipArchive([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: relsXml },
    { name: 'word/document.xml', content: documentXml },
  ]);
}

import type { RichWordBlock, RichWordInlineRun } from './exportShared.ts';
export type { RichWordBlock, RichWordInlineRun };

export interface RichWordDocumentSpec {
  title: string;
  subtitle?: string;
  blocks: RichWordBlock[];
}

function renderWordRunsXml(runs: RichWordInlineRun[], sizeHalfPt = 21, defaultColor = '1E293B'): string {
  return runs
    .filter((r) => r.text.length > 0)
    .map((run) => {
      const rPr: string[] = [];
      if (run.bold) rPr.push('<w:b/>');
      if (run.italic) rPr.push('<w:i/>');
      if (run.code) {
        rPr.push('<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>');
        rPr.push('<w:shd w:val="clear" w:color="auto" w:fill="EEF2FF"/>');
      }
      rPr.push(`<w:color w:val="${run.color || defaultColor}"/>`);
      rPr.push(`<w:sz w:val="${sizeHalfPt}"/><w:szCs w:val="${sizeHalfPt}"/>`);
      return `<w:r><w:rPr>${rPr.join('')}</w:rPr><w:t xml:space="preserve">${escapeXml(run.text)}</w:t></w:r>`;
    })
    .join('');
}

export function generateRichDocxBuffer(spec: RichWordDocumentSpec): Buffer {
  const title = (spec.title || 'OMNI AGENT 2.0 Document').trim();
  const bodyNodes: string[] = [];

  // Title paragraph
  bodyNodes.push(
    `<w:p><w:pPr><w:spacing w:before="0" w:after="80"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="0F172A"/><w:sz w:val="40"/><w:szCs w:val="40"/></w:rPr><w:t xml:space="preserve">${escapeXml(title)}</w:t></w:r></w:p>`
  );
  if (spec.subtitle?.trim()) {
    bodyNodes.push(
      `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="6" w:color="CBD5E1"/></w:pBdr><w:spacing w:before="0" w:after="200"/></w:pPr><w:r><w:rPr><w:color w:val="475569"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr><w:t xml:space="preserve">${escapeXml(spec.subtitle.trim())}</w:t></w:r></w:p>`
    );
  }

  for (const block of spec.blocks) {
    if (block.type === 'heading') {
      const sz = block.level === 1 ? 30 : block.level === 2 ? 26 : 23;
      const color = block.level === 1 ? '1E3A8A' : block.level === 2 ? '1E293B' : '334155';
      bodyNodes.push(
        `<w:p><w:pPr><w:spacing w:before="200" w:after="90"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${color}"/><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr><w:t xml:space="preserve">${escapeXml(block.text)}</w:t></w:r></w:p>`
      );
    } else if (block.type === 'meta_banner') {
      const stamp = block.timestamp ? `  ·  ${block.timestamp}` : '';
      bodyNodes.push(
        `<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="EEF2FF"/><w:spacing w:before="180" w:after="80"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="1D4ED8"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr><w:t xml:space="preserve"> ${escapeXml(block.label)}</w:t></w:r>${
          stamp
            ? `<w:r><w:rPr><w:color w:val="64748B"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr><w:t xml:space="preserve">${escapeXml(stamp)} </w:t></w:r>`
            : ''
        }</w:p>`
      );
    } else if (block.type === 'paragraph') {
      const runsXml = renderWordRunsXml(block.runs, 21, '1E293B');
      if (runsXml) {
        bodyNodes.push(
          `<w:p><w:pPr><w:spacing w:before="40" w:after="110" w:line="276" w:lineRule="auto"/></w:pPr>${runsXml}</w:p>`
        );
      }
    } else if (block.type === 'bullet') {
      const indent = 360 + Math.max(0, block.depth ?? 0) * 280;
      const runsXml = renderWordRunsXml(block.runs, 21, '1E293B');
      bodyNodes.push(
        `<w:p><w:pPr><w:ind w:left="${indent}" w:hanging="180"/><w:spacing w:before="20" w:after="70"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="2563EB"/><w:sz w:val="21"/></w:rPr><w:t xml:space="preserve">• </w:t></w:r>${runsXml}</w:p>`
      );
    } else if (block.type === 'ordered') {
      const runsXml = renderWordRunsXml(block.runs, 21, '1E293B');
      bodyNodes.push(
        `<w:p><w:pPr><w:ind w:left="360" w:hanging="220"/><w:spacing w:before="20" w:after="70"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="1D4ED8"/><w:sz w:val="21"/></w:rPr><w:t xml:space="preserve">${block.index}. </w:t></w:r>${runsXml}</w:p>`
      );
    } else if (block.type === 'blockquote') {
      bodyNodes.push(
        `<w:p><w:pPr><w:ind w:left="320" w:right="160"/><w:shd w:val="clear" w:color="auto" w:fill="F8FAFC"/><w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="3B82F6"/></w:pBdr><w:spacing w:before="80" w:after="100"/></w:pPr><w:r><w:rPr><w:i/><w:color w:val="334155"/><w:sz w:val="20"/></w:rPr><w:t xml:space="preserve">${escapeXml(block.text)}</w:t></w:r></w:p>`
      );
    } else if (block.type === 'code') {
      const codeLines = block.code.replace(/\r\n/g, '\n').split('\n');
      if (block.language) {
        bodyNodes.push(
          `<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="0F172A"/><w:spacing w:before="100" w:after="20"/></w:pPr><w:r><w:rPr><w:b/><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:color w:val="93C5FD"/><w:sz w:val="17"/></w:rPr><w:t xml:space="preserve"> ${escapeXml(block.language.toUpperCase())}</w:t></w:r></w:p>`
        );
      }
      for (const line of codeLines) {
        bodyNodes.push(
          `<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/><w:ind w:left="180" w:right="180"/><w:spacing w:before="0" w:after="20"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:color w:val="0F172A"/><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">${escapeXml(line || ' ')}</w:t></w:r></w:p>`
        );
      }
    } else if (block.type === 'table' && block.headers.length > 0) {
      const colCount = block.headers.length;
      const colWidth = Math.max(1200, Math.floor(9000 / colCount));
      const makeRow = (cells: string[], isHeader: boolean) => {
        const tcXml = Array.from({ length: colCount }, (_, idx) => {
          const val = cells[idx] ?? '';
          const fill = isHeader ? 'E0E7FF' : 'FFFFFF';
          const textColor = isHeader ? '1E3A8A' : '1E293B';
          return `<w:tc><w:tcPr><w:tcW w:w="${colWidth}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/></w:tcPr><w:p><w:pPr><w:spacing w:before="40" w:after="40"/></w:pPr><w:r><w:rPr>${
            isHeader ? '<w:b/>' : ''
          }<w:color w:val="${textColor}"/><w:sz w:val="19"/></w:rPr><w:t xml:space="preserve">${escapeXml(val)}</w:t></w:r></w:p></w:tc>`;
        }).join('');
        return `<w:tr>${tcXml}</w:tr>`;
      };
      const tblXml = `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/></w:tblBorders></w:tblPr>${makeRow(
        block.headers,
        true
      )}${block.rows.map((r) => makeRow(r, false)).join('')}</w:tbl>`;
      bodyNodes.push(tblXml);
      bodyNodes.push('<w:p><w:pPr><w:spacing w:before="0" w:after="80"/></w:pPr></w:p>');
    } else if (block.type === 'hr') {
      bodyNodes.push(
        `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="CBD5E1"/></w:pBdr><w:spacing w:before="100" w:after="140"/></w:pPr></w:p>`
      );
    }
  }

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/content-types/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`.replace(
    'http://schemas.openxmlformats.org/package/content-types/relationships',
    'http://schemas.openxmlformats.org/package/2006/relationships'
  );

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyNodes.join('\n    ')}
    <w:sectPr><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080"/></w:sectPr>
  </w:body>
</w:document>`;

  return buildZipArchive([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: relsXml },
    { name: 'word/document.xml', content: documentXml },
  ]);
}


export interface ExcelSheetSpec {
  name: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null>>;
}

export interface ExcelWorkbookSpec {
  title?: string;
  sheets: ExcelSheetSpec[];
}

function columnIndexToLetter(index: number): string {
  let n = index + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export function generateXlsxBuffer(spec: ExcelWorkbookSpec): Buffer {
  const sheets = spec.sheets.length > 0
    ? spec.sheets
    : [{ name: 'Summary', headers: ['Metric', 'Value'], rows: [['Status', 'Generated']] }];

  const sharedStrings: string[] = [];
  const sharedStringIndex = new Map<string, number>();

  const internString = (str: string): number => {
    const existing = sharedStringIndex.get(str);
    if (existing !== undefined) return existing;
    const idx = sharedStrings.length;
    sharedStrings.push(str);
    sharedStringIndex.set(str, idx);
    return idx;
  };

  const sheetXmlFiles: Array<{ name: string; sheetName: string; xml: string }> = [];

  sheets.forEach((sheet, sIdx) => {
    const cleanSheetName = (sheet.name || `Sheet${sIdx + 1}`)
      .replace(/[\\/?*[\]:]/g, ' ')
      .trim()
      .slice(0, 31) || `Sheet${sIdx + 1}`;

    const allRows: Array<Array<string | number | boolean | null>> = [];
    if (sheet.headers.length > 0) {
      allRows.push(sheet.headers);
    }
    for (const row of sheet.rows) {
      allRows.push(row);
    }

    const rowXmlParts: string[] = [];
    allRows.forEach((row, rIdx) => {
      const rowNum = rIdx + 1;
      const cellXmlParts: string[] = [];
      row.forEach((val, cIdx) => {
        const ref = `${columnIndexToLetter(cIdx)}${rowNum}`;
        if (typeof val === 'number' && Number.isFinite(val)) {
          cellXmlParts.push(`<c r="${ref}"><v>${val}</v></c>`);
        } else if (typeof val === 'boolean') {
          cellXmlParts.push(`<c r="${ref}" t="b"><v>${val ? 1 : 0}</v></c>`);
        } else {
          const idx = internString(val === null || val === undefined ? '' : String(val));
          cellXmlParts.push(`<c r="${ref}" t="s"><v>${idx}</v></c>`);
        }
      });
      rowXmlParts.push(`<row r="${rowNum}">${cellXmlParts.join('')}</row>`);
    });

    const colWidths: number[] = [];
    allRows.forEach((row) => {
      row.forEach((val, cIdx) => {
        const len = String(val ?? '').length;
        colWidths[cIdx] = Math.min(48, Math.max(colWidths[cIdx] ?? 12, len + 4));
      });
    });
    const colsXml =
      colWidths.length > 0
        ? `<cols>${colWidths
            .map(
              (w, cIdx) =>
                `<col min="${cIdx + 1}" max="${cIdx + 1}" width="${w}" customWidth="1"/>`
            )
            .join('')}</cols>`
        : '';

    const worksheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${colsXml}
  <sheetData>
    ${rowXmlParts.join('\n    ')}
  </sheetData>
</worksheet>`;

    sheetXmlFiles.push({
      name: `xl/worksheets/sheet${sIdx + 1}.xml`,
      sheetName: cleanSheetName,
      xml: worksheetXml,
    });
  });

  const sharedStringsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">
  ${sharedStrings.map((s) => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`).join('\n  ')}
</sst>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${sheetXmlFiles
      .map(
        (s, idx) =>
          `<sheet name="${escapeXml(s.sheetName)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
      )
      .join('\n    ')}
  </sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetXmlFiles
    .map(
      (s, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
    )
    .join('\n  ')}
  <Relationship Id="rId${sheetXmlFiles.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
  ${sheetXmlFiles
    .map(
      (_s, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('\n  ')}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  return buildZipArchive([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/sharedStrings.xml', content: sharedStringsXml },
    ...sheetXmlFiles.map((s) => ({ name: s.name, content: s.xml })),
  ]);
}

export interface PowerPointSlideSpec {
  title: string;
  subtitle?: string;
  bullets: string[];
  speakerNotes?: string;
}

export interface PowerPointDeckSpec {
  deckTitle: string;
  slides: PowerPointSlideSpec[];
}

export function generatePptxBuffer(spec: PowerPointDeckSpec): Buffer {
  const slides: PowerPointSlideSpec[] =
    spec.slides.length > 0
      ? spec.slides
      : [{ title: spec.deckTitle || 'OmniAgent Presentation', bullets: ['Executive Summary'] }];

  const totalSlides = slides.length;
  const slideXmlEntries: Array<{ path: string; relPath: string; xml: string; relXml: string }> =
    slides.map((slide, idx) => {
      const slideNum = idx + 1;
      const bodyParas = slide.bullets
        .filter((b) => b.trim().length > 0)
        .map(
          (b) =>
            `<a:p><a:pPr marL="180000" indent="-180000" spcAft="120000"/><a:r><a:rPr lang="en-US" sz="1700"><a:solidFill><a:srgbClr val="1E293B"/></a:solidFill></a:rPr><a:t>${escapeXml(`• ${b.trim()}`)}</a:t></a:r></a:p>`
        )
        .join('\n');

      const subtitlePara = slide.subtitle?.trim()
        ? `<a:p><a:r><a:rPr lang="en-US" sz="1400"><a:solidFill><a:srgbClr val="475569"/></a:solidFill></a:rPr><a:t>${escapeXml(slide.subtitle.trim())}</a:t></a:r></a:p>`
        : '';

      const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="10" name="AccentBar ${slideNum}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="9144000" cy="114300"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="2563EB"/></a:solidFill></p:spPr>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title ${slideNum}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="457200" y="320000"/><a:ext cx="8229600" cy="960000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p><a:r><a:rPr lang="en-US" sz="2600" b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:rPr><a:t>${escapeXml(slide.title)}</a:t></a:r></a:p>
          ${subtitlePara}
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Content ${slideNum}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="457200" y="1420000"/><a:ext cx="8229600" cy="4650000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          ${bodyParas || '<a:p><a:r><a:t></a:t></a:r></a:p>'}
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="4" name="Footer ${slideNum}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="457200" y="6280000"/><a:ext cx="8229600" cy="360000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p><a:r><a:rPr lang="en-US" sz="1100"><a:solidFill><a:srgbClr val="64748B"/></a:solidFill></a:rPr><a:t>${escapeXml(`OMNI AGENT 2.0  ·  Slide ${slideNum} of ${totalSlides}`)}</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`;

      const relXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
</Relationships>`;

      return {
        path: `ppt/slides/slide${slideNum}.xml`,
        relPath: `ppt/slides/_rels/slide${slideNum}.xml.rels`,
        xml,
        relXml,
      };
    });

  const presentationXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldIdLst>
    ${slides.map((_s, idx) => `<p:sldId id="${256 + idx}" r:id="rId${idx + 1}"/>`).join('\n    ')}
  </p:sldIdLst>
  <p:sldSz cx="9144000" cy="6858000" type="screen4x3"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`;

  const presentationRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${slides
    .map(
      (_s, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${idx + 1}.xml"/>`
    )
    .join('\n  ')}
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  ${slides
    .map(
      (_s, idx) =>
        `<Override PartName="/ppt/slides/slide${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
    )
    .join('\n  ')}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`;

  return buildZipArchive([
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'ppt/presentation.xml', content: presentationXml },
    { name: 'ppt/_rels/presentation.xml.rels', content: presentationRelsXml },
    ...slideXmlEntries.flatMap((s) => [
      { name: s.path, content: s.xml },
      { name: s.relPath, content: s.relXml },
    ]),
  ]);
}
