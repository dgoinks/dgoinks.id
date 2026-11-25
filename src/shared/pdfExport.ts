/**
 * Pure TypeScript PDF 1.4 generator for DGOINKS Advanced Reporting Center.
 * Produces valid multi-page A4 landscape PDF documents using standard built-in
 * Helvetica Type1 fonts with zero external native/binary dependencies.
 */

export interface PdfReportMetadataItem {
  label: string;
  value: string;
}

export interface PdfReportPayload {
  title: string;
  subtitle?: string;
  companyName?: string;
  periodLabel: string;
  generatedAtWib: string;
  filtersSummary: string;
  dataSource: string;
  creatorIdentity: string;
  summaryItems?: PdfReportMetadataItem[];
  headers: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
  totalsRow?: Array<string | number | null | undefined>;
  emptyMessage?: string;
}

function toAsciiPdfSafe(input: unknown): string {
  const raw = input == null ? '-' : String(input);
  // Normalize common Indonesian/typographic characters to WinAnsi-safe ASCII
  return raw
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/\u2192/g, '->')
    .replace(/\u00F7/g, '/')
    .replace(/\r?\n/g, ' ')
    .replace(/[^\x20-\x7E]/g, ' ')
    .trim();
}

function pdfEscape(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function truncateToFit(text: string, maxChars: number): string {
  if (maxChars <= 3) return text.slice(0, Math.max(1, maxChars));
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 2)}..`;
}

function computeColumnWidths(headers: string[], usableWidth: number): number[] {
  const count = Math.max(1, headers.length);
  const weights = headers.map((h) => {
    const low = h.toLowerCase();
    if (/^(no|id|sku|kode|code|currency|mata uang|status)$/i.test(low)) return 0.85;
    if (/tanggal|date|waktu|timestamp|dibuat|created/i.test(low)) return 1.15;
    if (/nama|name|mitra|partner|produk|product|catatan|reason|alasan|detail|email/i.test(low)) return 1.45;
    return 1.0;
  });
  const totalWeight = weights.reduce((s, w) => s + w, 0) || count;
  return weights.map((w) => (w / totalWeight) * usableWidth);
}

export function buildReportPdfBytes(payload: PdfReportPayload): Uint8Array {
  // A4 Landscape: 842 x 595 pt
  const pageWidth = 842;
  const pageHeight = 595;
  const marginX = 32;
  const marginTop = 34;
  const marginBottom = 34;
  const usableWidth = pageWidth - marginX * 2;

  const company = toAsciiPdfSafe(payload.companyName ?? 'PT AINK JAYA SEJAHTERA - DGOINKS');
  const title = toAsciiPdfSafe(payload.title);
  const periodLabel = toAsciiPdfSafe(payload.periodLabel);
  const generatedAtWib = toAsciiPdfSafe(payload.generatedAtWib);
  const filtersSummary = toAsciiPdfSafe(payload.filtersSummary || 'Tanpa filter tambahan');
  const dataSource = toAsciiPdfSafe(payload.dataSource);
  const creatorIdentity = toAsciiPdfSafe(payload.creatorIdentity);

  const headers = payload.headers.length > 0 ? payload.headers.map(toAsciiPdfSafe) : ['Data'];
  const colWidths = computeColumnWidths(headers, usableWidth);
  const maxCharsPerCol = colWidths.map((w) => Math.max(6, Math.floor((w - 8) / 4.2)));

  const normalizedRows = payload.rows.map((r) =>
    headers.map((_, idx) => truncateToFit(toAsciiPdfSafe(r[idx] ?? '-'), maxCharsPerCol[idx]))
  );

  const pagesContentStreams: string[] = [];

  const drawHeaderAndMeta = (cmds: string[], isFirstPage: boolean): number => {
    let y = pageHeight - marginTop;
    // Top green bar (#174B3D => 0.090, 0.294, 0.239)
    cmds.push('0.090 0.294 0.239 rg');
    cmds.push(`${marginX} ${y - 26} ${usableWidth} 28 re f`);
    cmds.push('1 1 1 rg');
    cmds.push(`BT /F2 11 Tf ${marginX + 10} ${y - 11} Td (${pdfEscape(company)}) Tj ET`);
    cmds.push(`BT /F1 8 Tf ${pageWidth - marginX - 185} ${y - 11} Td (${pdfEscape(`Dibuat: ${generatedAtWib}`)}) Tj ET`);
    y -= 42;

    cmds.push('0.090 0.102 0.094 rg');
    cmds.push(`BT /F2 14 Tf ${marginX} ${y} Td (${pdfEscape(title)}) Tj ET`);
    y -= 15;

    if (isFirstPage) {
      cmds.push('0.408 0.443 0.420 rg');
      const metaLine1 = truncateToFit(
        `Periode: ${periodLabel}  |  Pembuat: ${creatorIdentity}  |  Sumber: ${dataSource}`,
        145
      );
      cmds.push(`BT /F1 8 Tf ${marginX} ${y} Td (${pdfEscape(metaLine1)}) Tj ET`);
      y -= 12;
      const metaLine2 = truncateToFit(`Filter: ${filtersSummary}`, 145);
      cmds.push(`BT /F1 8 Tf ${marginX} ${y} Td (${pdfEscape(metaLine2)}) Tj ET`);
      y -= 14;

      if (payload.summaryItems && payload.summaryItems.length > 0) {
        const boxH = 26;
        cmds.push('0.973 0.980 0.973 rg');
        cmds.push(`${marginX} ${y - boxH + 8} ${usableWidth} ${boxH} re f`);
        cmds.push('0.906 0.922 0.910 RG 0.5 w');
        cmds.push(`${marginX} ${y - boxH + 8} ${usableWidth} ${boxH} re S`);
        const items = payload.summaryItems.slice(0, 4);
        const itemW = usableWidth / items.length;
        items.forEach((item, idx) => {
          const ix = marginX + idx * itemW + 8;
          cmds.push('0.408 0.443 0.420 rg');
          cmds.push(`BT /F1 7 Tf ${ix} ${y - 2} Td (${pdfEscape(truncateToFit(toAsciiPdfSafe(item.label), 32))}) Tj ET`);
          cmds.push('0.090 0.294 0.239 rg');
          cmds.push(`BT /F2 9 Tf ${ix} ${y - 13} Td (${pdfEscape(truncateToFit(toAsciiPdfSafe(item.value), 28))}) Tj ET`);
        });
        y -= boxH + 8;
      }
    } else {
      cmds.push('0.408 0.443 0.420 rg');
      cmds.push(`BT /F1 8 Tf ${marginX} ${y} Td (${pdfEscape(`Lanjutan - Periode: ${periodLabel}`)}) Tj ET`);
      y -= 14;
    }

    // Table header bar
    const rowH = 18;
    cmds.push('0.090 0.294 0.239 rg');
    cmds.push(`${marginX} ${y - rowH + 5} ${usableWidth} ${rowH} re f`);
    cmds.push('1 1 1 rg');
    let cx = marginX + 4;
    headers.forEach((h, idx) => {
      const lbl = truncateToFit(h, maxCharsPerCol[idx]);
      cmds.push(`BT /F2 7.5 Tf ${cx.toFixed(1)} ${y - 7} Td (${pdfEscape(lbl)}) Tj ET`);
      cx += colWidths[idx];
    });
    return y - rowH;
  };

  let currentCmds: string[] = [];
  let yCursor = drawHeaderAndMeta(currentCmds, true);
  const rowHeight = 16;

  if (normalizedRows.length === 0) {
    const emptyMsg = toAsciiPdfSafe(payload.emptyMessage ?? 'Belum ada baris data yang cocok dengan filter.');
    currentCmds.push('0.408 0.443 0.420 rg');
    currentCmds.push(`BT /F1 9 Tf ${marginX + 8} ${yCursor - 16} Td (${pdfEscape(emptyMsg)}) Tj ET`);
    pagesContentStreams.push(currentCmds.join('\n'));
  } else {
    normalizedRows.forEach((row, rIdx) => {
      if (yCursor - rowHeight < marginBottom + 24) {
        pagesContentStreams.push(currentCmds.join('\n'));
        currentCmds = [];
        yCursor = drawHeaderAndMeta(currentCmds, false);
      }

      if (rIdx % 2 === 1) {
        currentCmds.push('0.973 0.980 0.973 rg');
        currentCmds.push(`${marginX} ${yCursor - rowHeight + 4} ${usableWidth} ${rowHeight} re f`);
      }
      currentCmds.push('0.906 0.922 0.910 RG 0.4 w');
      currentCmds.push(`${marginX} ${yCursor - rowHeight + 4} m ${marginX + usableWidth} ${yCursor - rowHeight + 4} l S`);

      currentCmds.push('0.090 0.102 0.094 rg');
      let cx = marginX + 4;
      row.forEach((cell, cIdx) => {
        currentCmds.push(`BT /F1 7.2 Tf ${cx.toFixed(1)} ${yCursor - 7} Td (${pdfEscape(cell)}) Tj ET`);
        cx += colWidths[cIdx];
      });
      yCursor -= rowHeight;
    });

    if (payload.totalsRow && payload.totalsRow.length > 0) {
      if (yCursor - rowHeight < marginBottom + 24) {
        pagesContentStreams.push(currentCmds.join('\n'));
        currentCmds = [];
        yCursor = drawHeaderAndMeta(currentCmds, false);
      }
      currentCmds.push('0.918 0.965 0.898 rg');
      currentCmds.push(`${marginX} ${yCursor - rowHeight + 4} ${usableWidth} ${rowHeight} re f`);
      currentCmds.push('0.090 0.294 0.239 rg');
      let cx = marginX + 4;
      headers.forEach((_, cIdx) => {
        const val = truncateToFit(toAsciiPdfSafe(payload.totalsRow?.[cIdx] ?? ''), maxCharsPerCol[cIdx]);
        currentCmds.push(`BT /F2 7.5 Tf ${cx.toFixed(1)} ${yCursor - 7} Td (${pdfEscape(val)}) Tj ET`);
        cx += colWidths[cIdx];
      });
    }

    pagesContentStreams.push(currentCmds.join('\n'));
  }

  // Stamp page footers on every page
  const totalPages = pagesContentStreams.length;
  const finalizedStreams = pagesContentStreams.map((stream, idx) => {
    const footer = [
      '0.408 0.443 0.420 rg',
      `BT /F1 7.5 Tf ${marginX} 18 Td (${pdfEscape(`DGOINKS Enterprise BI & Reporting - Sumber: ${dataSource} - Total Baris: ${payload.rows.length}`)}) Tj ET`,
      `BT /F1 7.5 Tf ${pageWidth - marginX - 95} 18 Td (${pdfEscape(`Halaman ${idx + 1} dari ${totalPages}`)}) Tj ET`,
    ].join('\n');
    return `${stream}\n${footer}`;
  });

  // Assemble PDF objects
  // 1: Catalog, 2: Pages, 3: Font F1 (Helvetica), 4: Font F2 (Helvetica-Bold)
  // For each page i: PageObj = 5 + i*2, ContentObj = 6 + i*2
  const objects: string[] = [];
  const pageObjNums: number[] = [];

  for (let i = 0; i < finalizedStreams.length; i++) {
    pageObjNums.push(5 + i * 2);
  }

  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>\nendobj\n`
  );
  objects.push(
    '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n'
  );
  objects.push(
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n'
  );

  finalizedStreams.forEach((content, i) => {
    const pageNum = 5 + i * 2;
    const contentNum = 6 + i * 2;
    objects.push(
      `${pageNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNum} 0 R >>\nendobj\n`
    );
    const byteLength = new TextEncoder().encode(content).length;
    objects.push(
      `${contentNum} 0 obj\n<< /Length ${byteLength} >>\nstream\n${content}\nendstream\nendobj\n`
    );
  });

  const headerStr = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const chunks: string[] = [headerStr];
  const offsets: number[] = [0]; // obj 0 free
  let cursor = new TextEncoder().encode(headerStr).length;

  for (const objStr of objects) {
    offsets.push(cursor);
    chunks.push(objStr);
    cursor += new TextEncoder().encode(objStr).length;
  }

  const xrefOffset = cursor;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i++) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  const fullString = chunks.join('') + xrefLines.join('') + trailer;
  return new TextEncoder().encode(fullString);
}
