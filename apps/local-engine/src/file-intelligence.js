import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const TEXT_EXTENSIONS = new Set([
  '.txt','.md','.markdown','.csv','.tsv','.json','.jsonl','.ndjson','.xml','.yaml','.yml',
  '.html','.htm','.css','.js','.jsx','.ts','.tsx','.mjs','.cjs','.py','.java','.c','.h',
  '.cpp','.hpp','.cs','.go','.rs','.php','.rb','.sh','.bat','.cmd','.ps1','.sql','.log',
  '.ini','.cfg','.conf','.toml','.env','.properties','.graphql','.gql','.proto'
]);
const OFFICE_EXTENSIONS = new Set(['.docx','.pptx']);
const SPREADSHEET_EXTENSIONS = new Set(['.xlsx','.xls','.xlsm','.xlsb','.ods']);
const IMAGE_EXTENSIONS = new Set(['.png','.jpg','.jpeg','.gif','.webp','.bmp','.tif','.tiff','.svg','.heic']);
const AUDIO_EXTENSIONS = new Set(['.mp3','.wav','.m4a','.aac','.flac','.ogg','.opus']);
const VIDEO_EXTENSIONS = new Set(['.mp4','.mov','.mkv','.avi','.webm','.m4v']);
const ARCHIVE_EXTENSIONS = new Set(['.zip','.7z','.rar','.tar','.gz','.tgz']);
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_TEXT_CHARS = 2_000_000;
const MAX_ARCHIVE_ENTRIES = 5_000;
const MAX_ARCHIVE_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;
function validateZipContents(zip) {
  const entries = Object.values(zip.files);
  if (entries.length > MAX_ARCHIVE_ENTRIES) throw new Error('Archive contains too many entries for safe inspection');
  const total = entries.reduce((sum, entry) => sum + (entry._data?.uncompressedSize || 0), 0);
  if (total > MAX_ARCHIVE_UNCOMPRESSED_BYTES) throw new Error('Archive expands beyond the 100 MB AAOS inspection limit');
  return entries;
}

export function classifyFile(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  let kind = 'unsupported';
  if (TEXT_EXTENSIONS.has(extension)) kind = 'text';
  else if (OFFICE_EXTENSIONS.has(extension) || extension === '.pdf' || extension === '.rtf') kind = 'document';
  else if (SPREADSHEET_EXTENSIONS.has(extension)) kind = 'spreadsheet';
  else if (IMAGE_EXTENSIONS.has(extension)) kind = 'image';
  else if (AUDIO_EXTENSIONS.has(extension)) kind = 'audio';
  else if (VIDEO_EXTENSIONS.has(extension)) kind = 'video';
  else if (ARCHIVE_EXTENSIONS.has(extension)) kind = 'archive';
  return { extension, kind, supported: kind !== 'unsupported' };
}

function decodeXml(value) {
  return value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}
function xmlText(xml) {
  return decodeXml(xml.replace(/<w:tab\b[^>]*\/>/g, '\t').replace(/<a:br\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n').replace(/<\/a:p>/g, '\n').replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function htmlText(html) {
  return decodeXml(html.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?\s*>|<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&#39;/g, "'"))
    .replace(/[ \t]+/g, ' ').replace(/\n\s+/g, '\n').trim();
}
function rtfText(rtf) {
  return rtf.replace(/\\'[\da-f]{2}/gi, '').replace(/\\u(-?\d+)\??/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\\(par|line)\b ?/g, '\n').replace(/\\'[\da-f]{2}/gi, '')
    .replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, '').trim();
}

async function readOfficeXml(filePath, extension) {
  const imported = await import('jszip');
  const JSZip = imported.default || imported;
  const zip = await JSZip.loadAsync(fs.readFileSync(filePath), { checkCRC32: false });
  validateZipContents(zip);
  let text = '';
  if (extension === '.docx') {
    const doc = zip.file('word/document.xml');
    if (!doc) throw new Error('DOCX package is missing word/document.xml');
    text = xmlText(await doc.async('string'));
    const headers = Object.keys(zip.files).filter(n => /^word\/header\d+\.xml$/.test(n)).sort();
    const footers = Object.keys(zip.files).filter(n => /^word\/footer\d+\.xml$/.test(n)).sort();
    for (const name of [...headers, ...footers]) text += '\n' + xmlText(await zip.file(name).async('string'));
  } else {
    const slides = Object.keys(zip.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((a,b) => Number(a.match(/slide(\d+)/)[1]) - Number(b.match(/slide(\d+)/)[1]));
    if (!slides.length) throw new Error('PPTX package contains no readable slides');
    const parts = [];
    for (const name of slides) parts.push(xmlText(await zip.file(name).async('string')));
    text = parts.map((part, i) => 'Slide ' + (i + 1) + '\n' + part).join('\n\n');
  }
  return { text, metadata: { packageEntries: Object.keys(zip.files).length } };
}

const OCR_IMAGE_EXTENSIONS = new Set(['.png','.jpg','.jpeg','.bmp','.tif','.tiff','.webp']);
const OCR_MAX_PDF_PAGES = 10;
const OCR_RENDER_SCALE = 1.5;

function ocrSettings() {
  const languages = String(process.env.AAOS_OCR_LANGS || 'eng').split('+').map(value => value.trim()).filter(Boolean);
  if (!languages.length || languages.some(language => !/^[a-zA-Z0-9_]+$/.test(language))) throw new Error('AAOS_OCR_LANGS must contain valid Tesseract language codes such as eng or eng+hin');
  const tessdataDir = path.resolve(process.env.AAOS_TESSDATA_DIR || path.join(os.homedir(), '.aaos', 'tessdata'));
  const compressed = languages.every(language => fs.existsSync(path.join(tessdataDir, language + '.traineddata.gz')));
  const plain = languages.every(language => fs.existsSync(path.join(tessdataDir, language + '.traineddata')));
  return { languages, tessdataDir, available: compressed || plain, gzip: compressed };
}
function ocrUnavailableMessage(settings = ocrSettings()) {
  return 'Local OCR language data is not installed. Place ' + settings.languages.map(language => language + '.traineddata or ' + language + '.traineddata.gz').join(' and ') + ' in ' + settings.tessdataDir + '. See docs/integrations.md → Local OCR setup. OCR never uploads your file.';
}
async function withOcrWorker(callback) {
  const settings = ocrSettings();
  if (!settings.available) throw new Error(ocrUnavailableMessage(settings));
  const { createWorker } = await import('tesseract.js');
  const cachePath = path.join(process.env.AAOS_DATA_DIR || path.join(os.homedir(), '.aaos'), 'tesseract-cache');
  fs.mkdirSync(cachePath, { recursive: true });
  const worker = await createWorker(settings.languages.join('+'), 1, {
    langPath: settings.tessdataDir, cachePath,
    gzip: settings.gzip, logger: () => {}
  });
  try { return await callback(worker); }
  finally { await worker.terminate(); }
}
async function recognizeImage(buffer) {
  const { loadImage } = await import('@napi-rs/canvas');
  const image = await loadImage(buffer);
  if (image.width * image.height > 40_000_000) throw new Error('Image exceeds the 40-megapixel AAOS OCR safety limit');
  return withOcrWorker(async worker => {
    const result = await worker.recognize(buffer);
    return { text: String(result.data.text || '').trim(), confidence: Number(result.data.confidence || 0) };
  });
}
async function renderPdfPage(page) {
  const { createCanvas } = await import('@napi-rs/canvas');
  const viewport = page.getViewport({ scale: OCR_RENDER_SCALE });
  if (viewport.width * viewport.height > 25_000_000) throw new Error('PDF page exceeds the 25-megapixel AAOS OCR render limit');
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const context = canvas.getContext('2d');
  await page.render({ canvasContext: context, viewport }).promise;
  return canvas.toBuffer('image/png');
}

async function readPdf(filePath, options = {}) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(fs.readFileSync(filePath));
  const pdf = await pdfjs.getDocument({ data, useSystemFonts: true, isEvalSupported: false }).promise;
  const pages = [];
  const ocrPages = [];
  let ocrNote = '';
  const pageLimit = Math.min(pdf.numPages, options.maxOcrPages ?? OCR_MAX_PDF_PAGES);
  try {
    const scanned = [];
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
      const page = await pdf.getPage(pageNo);
      const content = await page.getTextContent();
      const extracted = content.items.map(item => item.str || '').join(' ').trim();
      pages.push(extracted);
      if (options.ocr !== false && extracted.replace(/\s/g, '').length < 12 && pageNo <= pageLimit) scanned.push({ pageNo, page });
    }
    if (scanned.length) {
      const settings = ocrSettings();
      if (!settings.available) ocrNote = ocrUnavailableMessage(settings);
      else {
        await withOcrWorker(async worker => {
          for (const item of scanned) {
            const png = await renderPdfPage(item.page);
            const recognized = await worker.recognize(png);
            const text = String(recognized.data.text || '').trim();
            if (text) { pages[item.pageNo - 1] = text; ocrPages.push({ page: item.pageNo, confidence: Number(recognized.data.confidence || 0) }); }
          }
        });
      }
    }
  } finally { await pdf.destroy(); }
  return {
    text: pages.map((value, i) => 'Page ' + (i + 1) + '\n' + value).join('\n\n'),
    capability: ocrPages.length ? 'ocr-extracted' : 'text-extracted',
    metadata: { pages: pdf.numPages, ocrPages, ...(ocrNote ? { ocrNote } : {}), ...(pdf.numPages > pageLimit ? { ocrPageLimit: pageLimit } : {}) }
  };
}
async function readSpreadsheet(filePath) {
  const imported = await import('xlsx');
  const XLSX = imported.default || imported;
  const workbook = XLSX.read(fs.readFileSync(filePath), { type: 'buffer', cellDates: true });
  const sheets = workbook.SheetNames.map(name => {
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '' });
    return { name, rows: rows.slice(0, 100), rowCount: rows.length };
  });
  const text = sheets.map(sheet => 'Sheet: ' + sheet.name + '\n' + sheet.rows.map(row => row.join('\t')).join('\n')).join('\n\n');
  return { text, metadata: { sheets: sheets.map(({ name, rowCount }) => ({ name, rowCount })) }, preview: sheets[0]?.rows.slice(0, 10) || [], sheets: sheets.map(s => s.name) };
}

async function listZip(filePath) {
  const imported = await import('jszip');
  const JSZip = imported.default || imported;
  const zip = await JSZip.loadAsync(fs.readFileSync(filePath), { checkCRC32: false });
  const allEntries = validateZipContents(zip);
  const entries = allEntries.slice(0, 500).map(entry => ({
    name: entry.name, directory: entry.dir, size: entry._data?.uncompressedSize ?? null
  }));
  return { text: entries.filter(e => !e.directory).map(e => e.name).join('\n'), metadata: { entries: Object.keys(zip.files).length }, entries };
}

export async function readFileIntelligence(filePath, options = {}) {
  const resolved = path.resolve(filePath);
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) throw new Error('Selected path is not a file');
  const maxBytes = options.maxBytes ?? MAX_FILE_BYTES;
  if (stat.size > maxBytes) throw new Error('File exceeds the AAOS processing limit of ' + Math.round(maxBytes / 1024 / 1024) + ' MB');
  const classification = classifyFile(resolved);
  const ext = classification.extension;
  let result = { text: '', metadata: {}, preview: null, sheets: [], entries: null, capability: 'metadata-only' };
  if (TEXT_EXTENSIONS.has(ext)) {
    let text = fs.readFileSync(resolved, 'utf8');
    if (ext === '.html' || ext === '.htm') text = htmlText(text);
    else if (ext === '.rtf') text = rtfText(text);
    else if (ext === '.json') { const parsed = JSON.parse(text); text = JSON.stringify(parsed, null, 2); }
    else if (ext === '.jsonl' || ext === '.ndjson') text = text.split(/\r?\n/).filter(Boolean).map(line => JSON.stringify(JSON.parse(line))).join('\n');
    result = { ...result, text, preview: text.split(/\r?\n/).slice(0, 10), capability: 'text-extracted' };
  } else if (ext === '.rtf') {
    result = { ...result, text: rtfText(fs.readFileSync(resolved, 'utf8')), capability: 'text-extracted' };
  } else if (OFFICE_EXTENSIONS.has(ext)) {
    result = { ...result, ...(await readOfficeXml(resolved, ext)), capability: 'text-extracted' };
  } else if (ext === '.pdf') {
    result = { ...result, ...(await readPdf(resolved, options)) };
  } else if (SPREADSHEET_EXTENSIONS.has(ext)) {
    result = { ...result, ...(await readSpreadsheet(resolved)), capability: 'table-extracted' };
  } else if (ext === '.zip') {
    result = { ...result, ...(await listZip(resolved)), capability: 'archive-indexed' };
  } else if (classification.kind === 'image') {
    if (options.ocr !== false && OCR_IMAGE_EXTENSIONS.has(ext)) {
      try {
        const recognized = await recognizeImage(fs.readFileSync(resolved));
        result = { ...result, text: recognized.text, preview: recognized.text.split(/\r?\n/).slice(0, 10), capability: 'ocr-extracted', metadata: { ocrConfidence: recognized.confidence, ocrLanguages: ocrSettings().languages } };
      } catch (error) {
        if (/language data is not installed/i.test(error.message)) result.metadata = { note: error.message, ocrAvailable: false };
        else throw error;
      }
    } else {
      result.metadata = { note: options.ocr === false ? 'OCR was skipped for this inspection.' : 'OCR is available for PNG, JPEG, BMP, TIFF and WebP when local language data is installed.', ocrAvailable: ocrSettings().available };
    }
  } else if (classification.kind === 'audio' || classification.kind === 'video') {
    result.metadata = { note: 'Media transcription and frame analysis are not enabled in this release.' };
  } else if (classification.kind === 'archive') {
    result.metadata = { note: 'Only ZIP archive indexing is enabled; 7Z, RAR, TAR and GZ extraction are not enabled.' };
  } else {
    throw new Error('No safe reader is installed for ' + (ext || 'this file type'));
  }
  if (result.text.length > MAX_TEXT_CHARS) result.text = result.text.slice(0, MAX_TEXT_CHARS) + '\n[Content truncated by AAOS safety limit]';
  return {
    name: path.basename(resolved), path: resolved, extension: ext, kind: classification.kind,
    size: stat.size, modifiedAt: stat.mtime.toISOString(), capability: result.capability,
    text: result.text, preview: result.preview, sheets: result.sheets, entries: result.entries,
    metadata: result.metadata
  };
}

export const FILE_INTELLIGENCE_LIMITS = Object.freeze({ maxFileBytes: MAX_FILE_BYTES, maxTextChars: MAX_TEXT_CHARS });
