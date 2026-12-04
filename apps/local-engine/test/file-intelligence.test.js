import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { classifyFile, readFileIntelligence } from '../src/file-intelligence.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aaos-file-intel-'));
function fixture(name, content) {
  const target = path.join(root, name);
  fs.writeFileSync(target, content);
  return target;
}

test('classifies common local file families', () => {
  assert.equal(classifyFile('report.docx').kind, 'document');
  assert.equal(classifyFile('sheet.xlsx').kind, 'spreadsheet');
  assert.equal(classifyFile('photo.png').kind, 'image');
  assert.equal(classifyFile('recording.mp3').kind, 'audio');
  assert.equal(classifyFile('clip.mp4').kind, 'video');
  assert.equal(classifyFile('bundle.zip').kind, 'archive');
  assert.equal(classifyFile('unknown.bin').supported, false);
});

test('extracts and formats JSON and plain text files', async () => {
  const json = await readFileIntelligence(fixture('data.json', '{"items":[1,2]}'));
  assert.match(json.text, /"items"/);
  const text = await readFileIntelligence(fixture('notes.md', '# Notes\nLocal first'));
  assert.match(text.text, /Local first/);
  assert.equal(text.capability, 'text-extracted');
});

test('removes markup from HTML and extracts RTF text', async () => {
  const html = await readFileIntelligence(fixture('page.html', '<h1>Title</h1><script>secret()</script><p>Hello &amp; welcome</p>'));
  assert.match(html.text, /Hello & welcome/);
  assert.doesNotMatch(html.text, /secret/);
  const rtf = await readFileIntelligence(fixture('note.rtf', '{\\rtf1\\ansi Hello\\par AAOS}'));
  assert.match(rtf.text, /Hello/);
});

test('extracts paragraphs from DOCX and slide text from PPTX packages', async () => {
  const docx = new JSZip();
  docx.file('word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Procurement report</w:t></w:r></w:p></w:body></w:document>');
  const docxPath = path.join(root, 'report.docx');
  fs.writeFileSync(docxPath, await docx.generateAsync({ type: 'nodebuffer' }));
  const doc = await readFileIntelligence(docxPath);
  assert.match(doc.text, /Procurement report/);

  const pptx = new JSZip();
  pptx.file('ppt/slides/slide1.xml', '<p:sld><a:p><a:r><a:t>Quarterly results</a:t></a:r></a:p></p:sld>');
  pptx.file('ppt/slides/slide2.xml', '<p:sld><a:p><a:r><a:t>Next steps</a:t></a:r></a:p></p:sld>');
  const pptxPath = path.join(root, 'deck.pptx');
  fs.writeFileSync(pptxPath, await pptx.generateAsync({ type: 'nodebuffer' }));
  const deck = await readFileIntelligence(pptxPath);
  assert.match(deck.text, /Quarterly results/);
  assert.match(deck.text, /Next steps/);
});

test('indexes ZIP entries without extracting files to disk', async () => {
  const zip = new JSZip();
  zip.file('docs/readme.txt', 'hello');
  const target = path.join(root, 'bundle.zip');
  fs.writeFileSync(target, await zip.generateAsync({ type: 'nodebuffer' }));
  const result = await readFileIntelligence(target);
  assert.equal(result.capability, 'archive-indexed');
  assert.match(result.text, /docs\/readme.txt/);
});

test('identifies raster images and allows metadata-only inspection when OCR is disabled', async () => {
  const target = fixture('scan.png', Buffer.from('not-decoded-because-ocr-is-disabled'));
  const result = await readFileIntelligence(target, { ocr: false });
  assert.equal(result.kind, 'image');
  assert.equal(result.capability, 'metadata-only');
  assert.match(result.metadata.note, /OCR is available/);
});

test('rejects files above the configured processing limit', async () => {
  const target = fixture('large.txt', '1234567890');
  await assert.rejects(() => readFileIntelligence(target, { maxBytes: 4 }), /processing limit/);
});

test('rejects unsupported binary formats instead of decoding them as text', async () => {
  const target = fixture('unknown.bin', Buffer.from([0, 1, 2, 3]));
  await assert.rejects(() => readFileIntelligence(target), /No safe reader is installed/);
});
