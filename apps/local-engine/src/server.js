import http from 'node:http';
import os from 'node:os';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { normalizeWorkflow, executeGraph } from './graph.js';

const port = Number(process.env.AAOS_PORT || 4317);
const host = '127.0.0.1';
const dataDir = process.env.AAOS_DATA_DIR || path.join(os.homedir(), '.aaos');
fs.mkdirSync(dataDir, { recursive: true });
const tokenFile = path.join(dataDir, 'pairing-token');
let token;
if (fs.existsSync(tokenFile)) token = fs.readFileSync(tokenFile, 'utf8').trim();
else {
  token = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(tokenFile, token, { mode: 0o600 });
}
const db = new DatabaseSync(path.join(dataDir, 'aaos.sqlite'));
db.exec(`
  CREATE TABLE IF NOT EXISTS executions (
    id TEXT PRIMARY KEY, workflow TEXT NOT NULL, status TEXT NOT NULL,
    result TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS workflows (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, definition TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

const extraOrigins = (process.env.AAOS_WEB_ORIGIN || '').split(',').map(s => s.trim()).filter(Boolean);
const allowedOrigin = (origin) => {
  if (!origin) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return extraOrigins.includes(origin);
};
const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store' });
  res.end(JSON.stringify(body));
};
const readBody = async (req) => {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 256_000) throw new Error('Request body too large');
  }
  return raw ? JSON.parse(raw) : {};
};
const browserCapabilities = {
  userAgent: 'reported-by-browser', secureContext: true, webWorker: true,
  webAssembly: true, webGPU: 'reported-by-browser', deviceMemoryGB: 'reported-by-browser',
  hardwareConcurrency: 'reported-by-browser'
};

function capabilities() {
  const cpus = os.cpus() || [];
  return {
    platform: process.platform, architecture: process.arch, nodeVersion: process.version,
    logicalCpuCount: cpus.length, totalMemoryBytes: os.totalmem(), freeMemoryBytes: os.freemem(),
    uptimeSeconds: os.uptime(), hostname: os.hostname(), browserProbe: browserCapabilities,
    limits: [
      'Exact GPU model and VRAM are not reported by this M1 engine.',
      'Installed applications and API credentials are not enumerated.',
      'Browser hardware signals are approximate and browser-dependent.'
    ]
  };
}

function runLegacyWorkflow(input) {
  if (input?.template !== 'hello-local') throw new Error('Unsupported workflow template');
  const name = typeof input.name === 'string' ? input.name.slice(0, 80) : 'there';
  return {
    message: `Hello ${name}. Your local automation engine executed this workflow.`,
    executedOn: `${process.platform}/${process.arch}`, executionMode: 'local',
    steps: [
      { id:'trigger', status:'success', detail:'Manual trigger accepted' },
      { id:'capability', status:'success', detail:'Local runtime capabilities read' },
      { id:'finish', status:'success', detail:'Demo workflow completed' }
    ]
  };
}


const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  if (!allowedOrigin(origin)) return json(res, 403, { error:'Origin not allowed' });
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-AAOS-Token');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, `http://${host}:${port}`);
  if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok:true, service:'aaos-local-engine', version:'0.2.0' });
  if (req.method === 'POST' && url.pathname === '/pair/auto') {
    if (!origin || !allowedOrigin(origin)) return json(res, 403, { error:'Automatic pairing requires an approved AAOS web origin.' });
    try {
      const body = await readBody(req);
      if (body.client !== 'aaos-web') return json(res, 400, { error:'Invalid pairing client.' });
      return json(res, 200, { paired:true, token, engine:'AAOS Local Engine', version:'0.2.0' });
    } catch { return json(res, 400, { error:'Invalid pairing request.' }); }
  }
  if (req.method === 'POST' && url.pathname === '/pair') {
    try {
      const body = await readBody(req);
      const supplied = Buffer.from(typeof body.token === 'string' ? body.token : '');
      const expected = Buffer.from(token);
      if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return json(res, 401, { error:'Invalid pairing token' });
      return json(res, 200, { paired:true, engine:'AAOS Local Engine', version:'0.2.0' });
    } catch { return json(res, 400, { error:'Invalid request' }); }
  }
  const supplied = req.headers['x-aaos-token'];
  if (typeof supplied !== 'string' || supplied !== token) return json(res, 401, { error:'Pair local engine first' });
  if (req.method === 'GET' && url.pathname === '/capabilities') return json(res, 200, capabilities());
  if (req.method === 'GET' && url.pathname === '/workflows') {
    const rows = db.prepare('SELECT id, name, definition, updated_at FROM workflows ORDER BY updated_at DESC').all();
    return json(res, 200, rows.map(row => { const definition = normalizeWorkflow(JSON.parse(row.definition)); return { id:row.id, name:row.name, nodes:definition.nodes, edges:definition.edges, updatedAt:row.updated_at }; }));
  }
  if (req.method === 'POST' && url.pathname === '/workflows') {
    try {
      const body = await readBody(req);
      const workflow = normalizeWorkflow(body);
      const id = typeof body.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(body.id) ? body.id : crypto.randomUUID();
      const updatedAt = new Date().toISOString();
      db.prepare('INSERT INTO workflows (id, name, definition, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, definition=excluded.definition, updated_at=excluded.updated_at')
        .run(id, workflow.name, JSON.stringify(workflow), updatedAt);
      return json(res, 200, { id, name:workflow.name, nodes:workflow.nodes, edges:workflow.edges, updatedAt });
    } catch (error) { return json(res, 400, { error:error.message || 'Could not save workflow' }); }
  }
  const runMatch = url.pathname.match(/^\/workflows\/([a-zA-Z0-9_-]{1,80})\/run$/);
  if (req.method === 'POST' && runMatch) {
    try {
      const row = db.prepare('SELECT name, definition FROM workflows WHERE id = ?').get(runMatch[1]);
      if (!row) return json(res, 404, { error:'Workflow not found' });
      const definition = JSON.parse(row.definition);
      const result = await executeGraph(normalizeWorkflow(definition));
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      db.prepare('INSERT INTO executions (id, workflow, status, result, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, row.name, 'success', JSON.stringify(result), createdAt);
      return json(res, 200, { id, status:'success', result, createdAt });
    } catch (error) { return json(res, 400, { error:error.message || 'Workflow failed' }); }
  }
  if (req.method === 'POST' && url.pathname === '/execute') {
    try {
      const body = await readBody(req);
      const result = runLegacyWorkflow(body);
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      db.prepare('INSERT INTO executions (id, workflow, status, result, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(id, body.template, 'success', JSON.stringify(result), createdAt);
      return json(res, 200, { id, status:'success', result, createdAt });
    } catch (error) { return json(res, 400, { error:error.message || 'Execution failed' }); }
  }
  if (req.method === 'GET' && url.pathname === '/executions') {
    const rows = db.prepare('SELECT id, workflow, status, result, created_at FROM executions ORDER BY created_at DESC LIMIT 20').all();
    return json(res, 200, rows.map(row => ({ ...row, result:JSON.parse(row.result) })));
  }
  return json(res, 404, { error:'Not found' });
});
server.listen(port, host, () => {
  console.log('\nAdaptive Automation OS — Local Engine v0.2.0');
  console.log(`Listening: http://${host}:${port}`);
  console.log(`Data: ${dataDir}`);
  console.log('\nPAIRING TOKEN (keep private; enter in the web app):');
  console.log(token);
  console.log('\nPress Ctrl+C to stop.\n');
});
function shutdown() { try { db.close(); } catch {} server.close(() => process.exit(0)); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
