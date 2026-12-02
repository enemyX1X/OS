import http from 'node:http';
import os from 'node:os';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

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
  if (/^https?:\\/\\/(localhost|127\\.0\\.0\\.1)(:\\d+)?$/.test(origin)) return true;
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

const NODE_TYPES = new Set(['manual_trigger', 'read_capabilities', 'text', 'condition', 'save_result']);
function validateWorkflow(workflow) {
  if (!workflow || typeof workflow !== 'object') throw new Error('Workflow definition is required');
  const name = typeof workflow.name === 'string' ? workflow.name.trim().slice(0, 100) : '';
  if (!name) throw new Error('Give this workflow a name');
  if (!Array.isArray(workflow.nodes) || workflow.nodes.length < 2 || workflow.nodes.length > 30) throw new Error('A workflow must contain between 2 and 30 nodes');
  const nodes = workflow.nodes.map((node, index) => {
    if (!node || !NODE_TYPES.has(node.type)) throw new Error(`Unsupported node at position ${index + 1}`);
    return { id: String(node.id || crypto.randomUUID()).slice(0, 80), type: node.type, config: node.config && typeof node.config === 'object' ? node.config : {} };
  });
  if (nodes[0].type !== 'manual_trigger') throw new Error('The first node must be a Manual trigger');
  if (!nodes.some(node => node.type === 'save_result')) throw new Error('Add a Save result node to persist workflow output');
  return { name, nodes };
}
function executeDefinition(definition) {
  const trace = [];
  let value = { startedAt: new Date().toISOString() };
  for (const node of definition.nodes) {
    let detail = '';
    if (node.type === 'manual_trigger') detail = 'Manual trigger accepted';
    else if (node.type === 'read_capabilities') { value = capabilities(); detail = 'Read local machine capabilities'; }
    else if (node.type === 'text') {
      const template = typeof node.config.text === 'string' ? node.config.text.slice(0, 2000) : 'Local workflow step completed';
      value = { text: template.replaceAll('{{hostname}}', os.hostname()).replaceAll('{{platform}}', process.platform), previous: value };
      detail = 'Generated text from the configured template';
    } else if (node.type === 'condition') {
      const needle = typeof node.config.contains === 'string' ? node.config.contains : '';
      const haystack = JSON.stringify(value);
      value = { matched: needle.length === 0 || haystack.toLowerCase().includes(needle.toLowerCase()), checked: needle };
      detail = value.matched ? 'Condition matched' : 'Condition did not match';
    } else if (node.type === 'save_result') detail = 'Output marked for local execution history';
    trace.push({ nodeId: node.id, type: node.type, status: 'success', detail });
  }
  return { message: 'Visual workflow completed on your local machine.', executionMode: 'local', executedOn: `${process.platform}/${process.arch}`, output: value, steps: trace };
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
    return json(res, 200, rows.map(row => ({ id:row.id, name:row.name, nodes:JSON.parse(row.definition).nodes, updatedAt:row.updated_at })));
  }
  if (req.method === 'POST' && url.pathname === '/workflows') {
    try {
      const body = await readBody(req);
      const workflow = validateWorkflow(body);
      const id = typeof body.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(body.id) ? body.id : crypto.randomUUID();
      const updatedAt = new Date().toISOString();
      db.prepare('INSERT INTO workflows (id, name, definition, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, definition=excluded.definition, updated_at=excluded.updated_at')
        .run(id, workflow.name, JSON.stringify(workflow), updatedAt);
      return json(res, 200, { id, name:workflow.name, nodes:workflow.nodes, updatedAt });
    } catch (error) { return json(res, 400, { error:error.message || 'Could not save workflow' }); }
  }
  const runMatch = url.pathname.match(/^\\/workflows\\/([a-zA-Z0-9_-]{1,80})\\/run$/);
  if (req.method === 'POST' && runMatch) {
    try {
      const row = db.prepare('SELECT name, definition FROM workflows WHERE id = ?').get(runMatch[1]);
      if (!row) return json(res, 404, { error:'Workflow not found' });
      const result = executeDefinition(JSON.parse(row.definition));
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
