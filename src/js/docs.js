// Text extraction from office documents (lazy chunk, main thread).
import { openZip } from './zip.js';
import { toTsv } from './table-core.js';
import { t } from './util.js';

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('invalid XML');
  return doc;
}

// ---------------------------------------------------------------- DOCX ----

export async function extractDocx(buf) {
  const zip = openZip(buf);
  const xml = await zip.text('word/document.xml');
  if (!xml) throw new Error('not a Word document');
  const doc = parseXml(xml);
  const lines = [];
  let cur = null;
  const walk = (node) => {
    for (let c = node.firstChild; c; c = c.nextSibling) {
      if (c.nodeType !== 1) continue;
      const n = c.localName;
      if (n === 'p') {
        const saved = cur;
        cur = [];
        walk(c);
        lines.push(cur.join(''));
        cur = saved;
      } else if (n === 't') {
        if (cur) cur.push(c.textContent);
      } else if (n === 'tab') {
        if (cur) cur.push('\t');
      } else if (n === 'br' || n === 'cr') {
        if (cur) cur.push('\n');
      } else if (n === 'delText' || n === 'instrText' || n === 'del') {
        // tracked deletions and field codes are not part of the visible text
      } else walk(c);
    }
  };
  walk(doc.documentElement);
  return lines.join('\n');
}

// ----------------------------------------------------------------- PDF ----

let pdfjsPromise = null;

export async function extractPdf(buf) {
  if (!pdfjsPromise) {
    const base = new URL('../vendor/pdfjs/', import.meta.url);
    const libUrl = new URL('pdf.min.mjs', base).href;
    pdfjsPromise = import(/* @vite-ignore */ libUrl).then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', base).href;
      return lib;
    });
    pdfjsPromise.catch(() => {
      pdfjsPromise = null;
    });
  }
  let lib;
  try {
    lib = await pdfjsPromise;
  } catch {
    throw new Error(t('err.pdfOffline')); // the reader is fetched on first use
  }
  const task = lib.getDocument({
    data: new Uint8Array(buf),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    useWasm: false,
    stopAtErrors: false,
  });
  const pdf = await task.promise;
  const pages = [];
  try {
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      let out = '';
      for (const it of tc.items) {
        if (typeof it.str !== 'string') continue;
        out += it.str;
        if (it.hasEOL) out += '\n';
      }
      pages.push(out.replace(/[ \t]+\n/g, '\n').replace(/\n+$/, ''));
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  return pages.join('\n\n');
}

// ---------------------------------------------------------------- XLSX ----

const BUILTIN_DATE_FMT = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

function isDateFormat(code) {
  // strip quoted text, escaped chars and [colour]/[locale] sections
  const c = code.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, '');
  return /[dmyhs]/i.test(c) && !/general/i.test(c);
}

function colIndex(ref) {
  let n = 0;
  for (let i = 0; i < ref.length; i++) {
    const c = ref.charCodeAt(i);
    if (c >= 65 && c <= 90) n = n * 26 + (c - 64);
    else if (c >= 97 && c <= 122) n = n * 26 + (c - 96);
    else break;
  }
  return n - 1;
}

function pad(n, w = 2) {
  return String(n).padStart(w, '0');
}

function serialToDate(v, date1904) {
  // Excel serial date -> ISO-like string (UTC maths, no time zone involved)
  const days = Math.floor(v);
  const frac = v - days;
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const d = new Date(epoch + days * 86400000);
  let secs = Math.round(frac * 86400);
  if (secs >= 86400) secs = 86399;
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const time = `${pad(Math.floor(secs / 3600))}:${pad(Math.floor((secs % 3600) / 60))}:${pad(secs % 60)}`;
  if (days === 0 && frac > 0) return time;
  return secs ? `${date} ${time}` : date;
}

function siText(si) {
  // concatenates <t> of a shared string item, skipping phonetic runs (<rPh>)
  let out = '';
  const walk = (node) => {
    for (let c = node.firstChild; c; c = c.nextSibling) {
      if (c.nodeType !== 1) continue;
      if (c.localName === 'rPh' || c.localName === 'phoneticPr') continue;
      if (c.localName === 't') out += c.textContent;
      else walk(c);
    }
  };
  walk(si);
  return out;
}

/**
 * @returns {Promise<{names:string[], load:(index:number)=>Promise<string[][]>}>}
 */
export async function openXlsx(buf) {
  const zip = openZip(buf);
  const wbXml = await zip.text('xl/workbook.xml');
  if (!wbXml) throw new Error('not an Excel workbook');
  const wb = parseXml(wbXml);
  const relsXml = await zip.text('xl/_rels/workbook.xml.rels');
  const rels = new Map();
  if (relsXml) {
    for (const r of parseXml(relsXml).getElementsByTagName('Relationship')) {
      let target = r.getAttribute('Target') || '';
      target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
      rels.set(r.getAttribute('Id'), target);
    }
  }
  const sheets = [];
  for (const s of wb.getElementsByTagName('sheet')) {
    const rid =
      s.getAttribute('r:id') ||
      s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const path = rels.get(rid);
    if (path && /worksheets\//.test(path)) sheets.push({ name: s.getAttribute('name') || `Sheet${sheets.length + 1}`, path });
  }
  const pr = wb.getElementsByTagName('workbookPr')[0];
  const date1904 = !!pr && /^(1|true)$/.test(pr.getAttribute('date1904') || '');

  let shared = null;
  let dateStyles = null;
  const loadShared = async () => {
    if (shared) return;
    shared = [];
    const ssXml = await zip.text('xl/sharedStrings.xml');
    if (ssXml) for (const si of parseXml(ssXml).getElementsByTagName('si')) shared.push(siText(si));
    dateStyles = [];
    const stXml = await zip.text('xl/styles.xml');
    if (stXml) {
      const st = parseXml(stXml);
      const custom = new Map();
      for (const nf of st.getElementsByTagName('numFmt')) {
        custom.set(Number(nf.getAttribute('numFmtId')), nf.getAttribute('formatCode') || '');
      }
      const xfs = st.getElementsByTagName('cellXfs')[0];
      if (xfs) {
        for (const xf of xfs.getElementsByTagName('xf')) {
          const id = Number(xf.getAttribute('numFmtId') || 0);
          dateStyles.push(BUILTIN_DATE_FMT.has(id) || (custom.has(id) && isDateFormat(custom.get(id))));
        }
      }
    }
  };

  const load = async (index) => {
    await loadShared();
    const xml = await zip.text(sheets[index].path);
    if (!xml) return [];
    const doc = parseXml(xml);
    const rows = [];
    let rowNo = 0;
    for (const rowEl of doc.getElementsByTagName('row')) {
      const r = Number(rowEl.getAttribute('r'));
      rowNo = r > 0 ? r : rowNo + 1;
      if (rowNo > 1048576) break;
      const row = [];
      let colNo = 0;
      for (let c = rowEl.firstElementChild; c; c = c.nextElementSibling) {
        if (c.localName !== 'c') continue;
        const ref = c.getAttribute('r');
        const ci = ref ? colIndex(ref) : colNo;
        colNo = ci + 1;
        if (ci < 0 || ci > 16383) continue;
        const type = c.getAttribute('t');
        let v = '';
        let vEl = null;
        let isEl = null;
        for (let x = c.firstElementChild; x; x = x.nextElementSibling) {
          if (x.localName === 'v') vEl = x;
          else if (x.localName === 'is') isEl = x;
        }
        if (type === 'inlineStr') v = isEl ? siText(isEl) : '';
        else if (vEl) {
          const raw = vEl.textContent;
          if (type === 's') v = shared[Number(raw)] ?? '';
          else if (type === 'b') v = raw === '1' ? 'TRUE' : 'FALSE';
          else if (type === 'str' || type === 'e' || type === 'd') v = raw;
          else {
            const num = Number(raw);
            if (raw === '' || Number.isNaN(num)) v = raw;
            else if (dateStyles[Number(c.getAttribute('s') || 0)] && num >= 0) v = serialToDate(num, date1904);
            else v = String(parseFloat(num.toPrecision(15)));
          }
        }
        while (row.length < ci) row.push('');
        row[ci] = v;
      }
      while (rows.length < rowNo - 1) rows.push([]);
      rows[rowNo - 1] = row;
    }
    while (rows.length && rows[rows.length - 1].every((v) => v === '')) rows.pop();
    return rows;
  };
  return { names: sheets.map((s) => s.name), load };
}

export async function xlsxToTsv(buf, index = 0) {
  const wb = await openXlsx(buf);
  if (!wb.names.length) return '';
  return toTsv(await wb.load(index));
}
