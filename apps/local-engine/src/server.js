import http from 'node:http';
import os from 'node:os';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execFileAsync = promisify(execFile);
import { DatabaseSync } from 'node:sqlite';
import { normalizeWorkflow, executeGraph } from './graph.js';
import { putSecret, getSecret, deleteSecret, listSecrets } from './vault.js';
import { readFileIntelligence } from './file-intelligence.js';
import { analyzeDocumentText } from './document-intelligence.js';
import { compareInvoiceToPurchaseOrder } from './invoice-matching.js';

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
  CREATE TABLE IF NOT EXISTS aaos_invoice_register (
    supplier_key TEXT NOT NULL, invoice_number_key TEXT NOT NULL, invoice_number TEXT NOT NULL,
    supplier TEXT, po_number TEXT, total_amount REAL, invoice_date TEXT, source_path TEXT,
    registered_at TEXT NOT NULL, PRIMARY KEY(supplier_key, invoice_number_key)
  );
`);

const oauthStates = new Map();
const approvedFilesPath=path.join(dataDir,'approved-files.json');
let approvedFiles=new Set();
try{approvedFiles=new Set(JSON.parse(fs.readFileSync(approvedFilesPath,'utf8')));}catch{}
function rememberApprovedFile(file){approvedFiles.add(path.resolve(file));fs.writeFileSync(approvedFilesPath,JSON.stringify([...approvedFiles],null,2),{mode:0o600});}
async function nativeFileDialog(mode='open'){
 if(process.platform==='win32'){
  const script=mode==='save'?'Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.SaveFileDialog; $d.Filter=\'All files (*.*)|*.*\'; $d.Title=\'AAOS - Choose output file\'; if($d.ShowDialog() -eq \'OK\'){[Console]::Write($d.FileName)}':'Add-Type -AssemblyName System.Windows.Forms; $d=New-Object System.Windows.Forms.OpenFileDialog; $d.Filter=\'All files (*.*)|*.*\'; $d.Title=\'AAOS - Select local file\'; $d.Multiselect=$false; if($d.ShowDialog() -eq \'OK\'){[Console]::Write($d.FileName)}';
  const {stdout}=await execFileAsync('powershell.exe',['-NoProfile','-STA','-Command',script],{windowsHide:true,timeout:120000,maxBuffer:1024*1024});return stdout.trim()||null;
 }
 const command=process.platform==='darwin'?(mode==='save'?'osascript':['osascript','-e','POSIX path of (choose file)']):'zenity';
 if(process.platform==='darwin'){const args=mode==='save'?['-e','POSIX path of (choose file name)']:['-e','POSIX path of (choose file)'];const {stdout}=await execFileAsync('osascript',args,{timeout:120000});return stdout.trim()||null;}
 const args=mode==='save'?['--file-selection','--save','--confirm-overwrite']:['--file-selection'];const {stdout}=await execFileAsync(command,args,{timeout:120000});return stdout.trim()||null;
}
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
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-AAOS-Token');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, `http://${host}:${port}`);

  const oauthMatch=url.pathname.match(/^\/oauth\/(google|slack)\/callback$/);
  if(req.method==='GET'&&oauthMatch){
    const provider=oauthMatch[1],state=url.searchParams.get('state'),code=url.searchParams.get('code');
    const pending=oauthStates.get(state);oauthStates.delete(state);
    if(!pending||pending.provider!==provider)return json(res,400,{error:'OAuth state expired or invalid'});
    if(url.searchParams.get('error'))return json(res,400,{error:'Authorization was declined: '+url.searchParams.get('error')});
    try{
      const cfg=getSecret(provider);const endpoint=provider==='google'?'https://oauth2.googleapis.com/token':'https://slack.com/api/oauth.v2.access';
      const form=new URLSearchParams({code,client_id:cfg.clientId,client_secret:cfg.clientSecret,redirect_uri:pending.redirectUri,grant_type:'authorization_code'});
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form,signal:AbortSignal.timeout(20000)});
      const data=await response.json();if(!response.ok||(provider==='slack'&&!data.ok))throw new Error(data.error||'Token exchange failed');
      const accessToken=data.access_token;
      const refreshToken=provider==='google'?data.refresh_token:undefined;
      if(!accessToken)throw new Error('Provider did not return an access token');
      putSecret(provider,{...cfg,accessToken,refreshToken,expiresAt:Date.now()+(data.expires_in||3600)*1000,scopes:provider==='google'?pending.scopes:(data.scope||'').split(','),account:data.email||data.team?.name||'Connected account',team:data.team?.name});
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end('<!doctype html><html><body style="font:16px system-ui;background:#07111f;color:#eaf4ff;padding:48px"><h2>AAOS connection complete</h2><p>You can close this tab and return to your workflow builder.</p></body></html>');
    }catch(error){return json(res,400,{error:error.message||'OAuth exchange failed'});}
  }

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

  if(req.method==='POST'&&url.pathname==='/files/pick'){
    try{const body=await readBody(req);const selected=await nativeFileDialog(body.mode==='save'?'save':'open');if(!selected)return json(res,200,{cancelled:true});const resolved=path.resolve(selected);if(body.mode!=='save'&&!fs.statSync(resolved).isFile())throw new Error('Select a file, not a folder');rememberApprovedFile(resolved);return json(res,200,{cancelled:false,path:resolved,name:path.basename(resolved),extension:path.extname(resolved).toLowerCase(),size:body.mode==='save'?null:fs.statSync(resolved).size});}catch(error){return json(res,400,{error:error.message||'Native file picker failed. On Linux, install zenity.'});}
  }
  if(req.method==='POST'&&url.pathname==='/documents/analyze'){
    try{
      const body=await readBody(req);
      const target=path.resolve(String(body.path||''));
      const workspaceRoot=path.resolve(process.env.AAOS_WORKSPACE||path.join(os.homedir(),'.aaos','workspace'));
      if(!approvedFiles.has(target)&&!(target===workspaceRoot||target.startsWith(workspaceRoot+path.sep)))throw new Error('Choose this document using Browse before analyzing it');
      const file=await readFileIntelligence(target,{ocr:body.ocr!==false,maxOcrPages:10});
      if(!file.text)throw new Error('No document text was extracted. Install the required OCR language model for scanned files, or choose a text-based document.');
      const analysis=analyzeDocumentText(file.text,{confidenceThreshold:Number(body.confidenceThreshold)||0.8});
      return json(res,200,{source:{name:file.name,path:file.path,extension:file.extension,kind:file.kind,capability:file.capability,metadata:file.metadata},...analysis});
    }catch(error){return json(res,400,{error:error.message||'Document analysis failed'});}
  }
  if(req.method==='POST'&&url.pathname==='/documents/match'){
    try{
      const body=await readBody(req);
      const workspaceRoot=path.resolve(process.env.AAOS_WORKSPACE||path.join(os.homedir(),'.aaos','workspace'));
      const readApproved=async raw=>{
        const target=path.resolve(String(raw||''));
        if(!approvedFiles.has(target)&&!(target===workspaceRoot||target.startsWith(workspaceRoot+path.sep)))throw new Error('Choose both documents using Browse before comparing them');
        const file=await readFileIntelligence(target,{ocr:body.ocr!==false,maxOcrPages:10});
        if(!file.text)throw new Error('No text could be extracted from '+path.basename(target)+'. Enable local OCR for scanned documents.');
        return {file,analysis:analyzeDocumentText(file.text,{confidenceThreshold:Number(body.confidenceThreshold)||0.8})};
      };
      const [invoice, purchaseOrder]=await Promise.all([readApproved(body.invoicePath),readApproved(body.purchaseOrderPath)]);
      const supplierKey=String(invoice.analysis.fields.supplierName?.value||'').toLowerCase().replace(/[^a-z0-9]+/g,'');
      const invoiceNumberKey=String(invoice.analysis.fields.invoiceNumber?.value||'').toLowerCase().replace(/[^a-z0-9]+/g,'');
      const existing=invoiceNumberKey?db.prepare('SELECT invoice_number FROM aaos_invoice_register WHERE supplier_key=? AND invoice_number_key=?').all(supplierKey,invoiceNumberKey):[];
      const comparison=compareInvoiceToPurchaseOrder(invoice.analysis,purchaseOrder.analysis,{existingInvoiceNumbers:existing.map(row=>row.invoice_number)});
      return json(res,200,{
        invoice:{source:{name:invoice.file.name,path:invoice.file.path,extension:invoice.file.extension,kind:invoice.file.kind,capability:invoice.file.capability,metadata:invoice.file.metadata},...invoice.analysis},
        purchaseOrder:{source:{name:purchaseOrder.file.name,path:purchaseOrder.file.path,extension:purchaseOrder.file.extension,kind:purchaseOrder.file.kind,capability:purchaseOrder.file.capability,metadata:purchaseOrder.file.metadata},...purchaseOrder.analysis},
        comparison
      });
    }catch(error){return json(res,400,{error:error.message||'Invoice comparison failed'});}
  }
  if(req.method==='POST'&&url.pathname==='/files/inspect'){
    try{
      const body=await readBody(req);
      const target=path.resolve(String(body.path||''));
      const workspaceRoot=path.resolve(process.env.AAOS_WORKSPACE||path.join(os.homedir(),'.aaos','workspace'));
      if(!approvedFiles.has(target)&&!(target===workspaceRoot||target.startsWith(workspaceRoot+path.sep)))throw new Error('Choose this file using Browse before inspecting it');
      const info=await readFileIntelligence(target);
      const preview=info.preview || (info.text ? info.text.split(/\\r?\\n/).slice(0,10) : null);
      return json(res,200,{...info,text:undefined,preview});
    }catch(error){return json(res,400,{error:error.message||'Could not inspect selected file'});}
  }
  if(req.method==='GET'&&url.pathname==='/integrations')return json(res,200,listSecrets());
  const integrationMatch=url.pathname.match(/^\/integrations\/(google|slack|openai|anthropic|postgres|mysql|sqlite)(?:\/(credentials|oauth\/start|test))?$/);
  if(integrationMatch){
    const provider=integrationMatch[1],action=integrationMatch[2]||'credentials';
    try{
      if(req.method==='DELETE'&&action==='credentials'){deleteSecret(provider);return json(res,200,{ok:true});}
      if(req.method==='POST'&&action==='credentials'){
        const body=await readBody(req);
        if(provider==='google'||provider==='slack'){if(!body.clientId||!body.clientSecret)throw new Error('OAuth client ID and client secret are required');putSecret(provider,{clientId:String(body.clientId),clientSecret:String(body.clientSecret)});}
        else if(provider==='openai'||provider==='anthropic'){if(!body.apiKey)throw new Error('API key is required');putSecret(provider,{apiKey:String(body.apiKey)});}
        else {if(!body.connectionString)throw new Error('Database connection string is required');putSecret(provider,{connectionString:String(body.connectionString)});}
        return json(res,200,{ok:true,provider});
      }
      if(req.method==='POST'&&action==='oauth/start'){
        if(!['google','slack'].includes(provider))throw new Error('OAuth is available for Google and Slack');
        const body=await readBody(req);if(body.clientId&&body.clientSecret)putSecret(provider,{clientId:String(body.clientId),clientSecret:String(body.clientSecret)});
        const cfg=getSecret(provider);if(!cfg?.clientId||!cfg?.clientSecret)throw new Error('Save your OAuth client ID and secret first');
        const state=crypto.randomBytes(24).toString('hex'),redirectUri='http://127.0.0.1:'+port+'/oauth/'+provider+'/callback';
        const scopes=provider==='google'?['https://www.googleapis.com/auth/spreadsheets','https://www.googleapis.com/auth/gmail.modify','https://www.googleapis.com/auth/userinfo.email']:['channels:read','channels:history','chat:write','users:read'];
        oauthStates.set(state,{provider,redirectUri,scopes,createdAt:Date.now()});
        const authUrl=provider==='google'?'https://accounts.google.com/o/oauth2/v2/auth':'https://slack.com/oauth/v2/authorize';
        const params=new URLSearchParams({client_id:cfg.clientId,redirect_uri:redirectUri,response_type:'code',scope:provider==='google'?scopes.join(' '):scopes.join(','),state});
        if(provider==='google'){params.set('access_type','offline');params.set('prompt','consent');}
        return json(res,200,{authorizationUrl:authUrl+'?'+params.toString(),redirectUri});
      }
      if(req.method==='POST'&&action==='test'){
        const cfg=getSecret(provider);if(!cfg)throw new Error('Connect this integration first');
        let response,data;
        if(provider==='google'){if(!cfg.accessToken)throw new Error('Google OAuth is not complete');response=await fetch('https://www.googleapis.com/oauth2/v2/userinfo',{headers:{Authorization:'Bearer '+cfg.accessToken}});data=await response.json();}
        else if(provider==='slack'){response=await fetch('https://slack.com/api/auth.test',{headers:{Authorization:'Bearer '+cfg.accessToken}});data=await response.json();if(!data.ok)throw new Error(data.error||'Slack test failed');}
        else if(provider==='openai'){response=await fetch('https://api.openai.com/v1/models',{headers:{Authorization:'Bearer '+cfg.apiKey}});data=await response.json();}else if(provider==='anthropic'){response=await fetch('https://api.anthropic.com/v1/models',{headers:{'x-api-key':cfg.apiKey,'anthropic-version':'2023-06-01'}});data=await response.json();}
        else if(provider==='sqlite'){data={driver:'node:sqlite',status:'available'};}
        else if(provider==='postgres'){const cfg=getSecret('postgres');const pg=await import('pg');const client=new pg.Client({connectionString:cfg.connectionString,connectionTimeoutMillis:10000});await client.connect();try{await client.query('SELECT 1');}finally{await client.end();}data={status:'ok'};}else if(provider==='mysql'){const cfg=getSecret('mysql');const mysql=await import('mysql2/promise');const conn=await mysql.createConnection(cfg.connectionString);try{await conn.query('SELECT 1');}finally{await conn.end();}data={status:'ok'};}else throw new Error('Unsupported integration provider');
        if(response&&!response.ok)throw new Error('Connection test returned HTTP '+response.status);
        return json(res,200,{ok:true,account:data.email||data.user||data.team||provider,detail:'Connection test passed'});
      }
    }catch(error){return json(res,400,{error:error.message||'Integration request failed'});}
  }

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
