// Dependency-free Excel (.xlsx) and PDF (via the browser's print dialog) export.

export type Cell = string | number;

export interface ExportColumn {
  header: string;
  /** money → ₹ number format, num → plain number, text → left-aligned text */
  kind?: 'text' | 'money' | 'num';
}

export interface ExportTable {
  name: string; // sheet name / section heading
  columns: ExportColumn[];
  rows: Cell[][];
  footer?: Cell[]; // totals row
}

export interface ExportDoc {
  title: string;
  subtitle?: string;
  filename: string; // without extension
  tables: ExportTable[];
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

export const fmtDate = (iso: string): string =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';

const money = (n: number): string => (n < 0 ? '-' : '') + '₹' + Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 0 });

const stamp = () =>
  new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const safeName = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'export';

const xml = (s: string) =>
  s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ------------------------------------------------------------------ */
/* minimal ZIP (store, no compression) – enough for an .xlsx package   */
/* ------------------------------------------------------------------ */

const enc = new TextEncoder();

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const size = f.data.length;

    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(4, 20, true);
    lh.setUint16(6, 0x0800, true); // UTF-8 names
    lh.setUint16(8, 0, true); // stored
    lh.setUint16(10, 0, true);
    lh.setUint16(12, 0x21, true); // 1980-01-01
    lh.setUint32(14, crc, true);
    lh.setUint32(18, size, true);
    lh.setUint32(22, size, true);
    lh.setUint16(26, name.length, true);
    lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), name, f.data);

    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(4, 20, true);
    ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, 0, true);
    ch.setUint16(12, 0, true);
    ch.setUint16(14, 0x21, true);
    ch.setUint32(16, crc, true);
    ch.setUint32(20, size, true);
    ch.setUint32(24, size, true);
    ch.setUint16(28, name.length, true);
    ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), name);

    offset += 30 + name.length + size;
  }
  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const p of all) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Excel                                                               */
/* ------------------------------------------------------------------ */

const colLetter = (i: number): string => {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

// cellXfs indexes (see STYLES below)
const S = { normal: 0, header: 1, money: 2, bold: 3, boldMoney: 4, title: 5, footText: 6, headerRight: 7, muted: 8 };

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;₹&quot;#,##0;[Red]\\-&quot;₹&quot;#,##0"/></numFmts>
<fonts count="4">
<font><sz val="11"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><name val="Calibri"/></font>
<font><b/><sz val="14"/><name val="Calibri"/></font>
<font><sz val="10"/><color rgb="FF64748B"/><name val="Calibri"/></font>
</fonts>
<fills count="3">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left/><right/><top style="thin"><color rgb="FF475569"/></top><bottom/><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="9">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function sheetXml(doc: ExportDoc, t: ExportTable, company: string): string {
  const rows: string[] = [];
  let r = 0;
  const text = (c: number, v: string, style: number) => `<c r="${colLetter(c)}${r}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
  const num = (c: number, v: number, style: number) => `<c r="${colLetter(c)}${r}" s="${style}"><v>${Number.isFinite(v) ? v : 0}</v></c>`;
  const addRow = (cells: string[]) => rows.push(`<row r="${r}">${cells.join('')}</row>`);

  r++; addRow([text(0, company ? `${company} — ${doc.title}` : doc.title, S.title)]);
  if (doc.subtitle) { r++; addRow([text(0, doc.subtitle, S.muted)]); }
  r++; addRow([text(0, `Generated ${stamp()}`, S.muted)]);
  r++; // blank spacer row

  r++;
  addRow(t.columns.map((c, i) => text(i, c.header, c.kind === 'money' || c.kind === 'num' ? S.headerRight : S.header)));

  const body = (cells: Cell[], bold: boolean) => {
    r++;
    addRow(
      t.columns.map((c, i) => {
        const v = cells[i] ?? '';
        if (typeof v === 'number') {
          if (c.kind === 'money') return num(i, v, bold ? S.boldMoney : S.money);
          return num(i, v, bold ? S.bold : S.normal);
        }
        return text(i, v, bold ? S.footText : S.normal);
      }),
    );
  };
  t.rows.forEach((row) => body(row, false));
  if (t.footer) body(t.footer, true);

  const widths = t.columns.map((c, i) => {
    const longest = Math.max(
      c.header.length,
      ...t.rows.map((row) => String(typeof row[i] === 'number' && c.kind === 'money' ? money(row[i] as number) : row[i] ?? '').length),
      t.footer ? String(t.footer[i] ?? '').length : 0,
    );
    return Math.min(Math.max(longest + 3, 10), 50);
  });
  const cols = widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>${cols}</cols><sheetData>${rows.join('')}</sheetData></worksheet>`;
}

export function exportExcel(doc: ExportDoc, company = ''): void {
  const used = new Set<string>();
  const sheetNames = doc.tables.map((t, i) => {
    let n = t.name.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || `Sheet${i + 1}`;
    let k = 2;
    while (used.has(n.toLowerCase())) n = `${n.slice(0, 28)} ${k++}`;
    used.add(n.toLowerCase());
    return n;
  });

  const files: { name: string; data: Uint8Array }[] = [
    {
      name: '[Content_Types].xml',
      data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${doc.tables
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('')}</Types>`),
    },
    {
      name: '_rels/.rels',
      data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    },
    {
      name: 'xl/workbook.xml',
      data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetNames
        .map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('')}</sheets></workbook>`),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${doc.tables
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('')}<Relationship Id="rId${doc.tables.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    },
    { name: 'xl/styles.xml', data: enc.encode(STYLES) },
    ...doc.tables.map((t, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: enc.encode(sheetXml(doc, t, company)) })),
  ];

  const blob = new Blob([zip(files) as Uint8Array<ArrayBuffer>], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  download(blob, `${safeName(doc.filename)}.xlsx`);
}

/* ------------------------------------------------------------------ */
/* PDF – clean print layout in a hidden frame ("Save as PDF")          */
/* ------------------------------------------------------------------ */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function printHtml(doc: ExportDoc, company: string): string {
  const wide = doc.tables.some((t) => t.columns.length > 6);
  const fmtCell = (c: ExportColumn, v: Cell | undefined) => {
    if (typeof v === 'number') return c.kind === 'money' ? money(v) : String(v);
    return v ?? '';
  };
  const tables = doc.tables
    .map((t) => {
      const head = t.columns
        .map((c) => `<th class="${c.kind === 'money' || c.kind === 'num' ? 'r' : ''}">${esc(c.header)}</th>`)
        .join('');
      const cells = (row: Cell[]) =>
        t.columns
          .map((c, i) => {
            const v = row[i];
            const right = c.kind === 'money' || c.kind === 'num';
            const neg = typeof v === 'number' && v < 0 && c.kind === 'money';
            return `<td class="${right ? 'r' : ''}${neg ? ' neg' : ''}">${esc(String(fmtCell(c, v)))}</td>`;
          })
          .join('');
      const body = t.rows.length
        ? t.rows.map((row) => `<tr>${cells(row)}</tr>`).join('')
        : `<tr><td colspan="${t.columns.length}" class="empty">No records</td></tr>`;
      const foot = t.footer ? `<tfoot><tr>${cells(t.footer)}</tr></tfoot>` : '';
      return `<section>${doc.tables.length > 1 ? `<h2>${esc(t.name)}</h2>` : ''}<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table></section>`;
    })
    .join('');

  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(safeName(doc.filename))}</title>
<style>
  @page { size: A4 ${wide ? 'landscape' : 'portrait'}; margin: 14mm 12mm; }
  * { box-sizing: border-box; }
  body { font-family: Inter, 'Segoe UI', Arial, sans-serif; color: #0f172a; font-size: 11px; margin: 0; font-variant-numeric: tabular-nums; }
  header { border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; }
  h1 { font-size: 18px; margin: 0; }
  .co { font-size: 11px; color: #475569; margin-bottom: 2px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; }
  .meta { font-size: 10px; color: #475569; text-align: right; }
  h2 { font-size: 12px; margin: 16px 0 6px; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  th { background: #e2e8f0; text-align: left; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; padding: 6px 8px; border-bottom: 1px solid #94a3b8; }
  td { padding: 5px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  tr { break-inside: avoid; }
  .r { text-align: right; white-space: nowrap; }
  .neg { color: #b91c1c; }
  .empty { text-align: center; color: #64748b; padding: 18px; }
  tfoot td { font-weight: 700; border-top: 2px solid #475569; border-bottom: 0; background: #f1f5f9; }
</style></head><body>
<header><div>${company ? `<div class="co">${esc(company)}</div>` : ''}<h1>${esc(doc.title)}</h1>${doc.subtitle ? `<div class="meta" style="text-align:left;margin-top:2px">${esc(doc.subtitle)}</div>` : ''}</div>
<div class="meta">Generated ${esc(stamp())}</div></header>
${tables}
</body></html>`;
}

export function exportPdf(doc: ExportDoc, company = ''): void {
  printDocument(printHtml(doc, company), doc.filename);
}

/** Prints a full HTML document from a hidden frame; the browser offers "Save as PDF". */
export function printDocument(html: string, filename: string): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  // No scripts run inside the printed document; it may only open the print dialog.
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  const previousTitle = document.title;

  const cleanup = () => {
    document.title = previousTitle;
    frame.remove();
  };

  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) { cleanup(); return; }
    document.title = safeName(filename); // used as the default PDF file name
    win.addEventListener('afterprint', cleanup);
    setTimeout(cleanup, 120_000); // safety net if afterprint never fires
    win.focus();
    win.print();
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}
