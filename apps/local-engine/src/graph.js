import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { getSecret, putSecret } from './vault.js';
import { readFileIntelligence } from './file-intelligence.js';
import { analyzeDocumentText } from './document-intelligence.js';
import { compareInvoiceToPurchaseOrder } from './invoice-matching.js';

export const NODE_TYPES = new Set(['manual_trigger', 'invoice_match', 'read_capabilities', 'text', 'condition', 'switch', 'for_each', 'loop', 'loop_next', 'loop_exit', 'wait', 'filter_rows', 'variable_set', 'variable_increase', 'variable_decrease', 'data_table_create', 'data_table_filter', 'data_table_sort', 'data_table_to_json', 'json_to_data_table', 'list_create', 'list_add', 'list_remove', 'list_sort', 'list_merge', 'list_reverse', 'list_unique', 'save_result', 'current_time', 'number', 'math', 'json_parse', 'text_uppercase', 'text_lowercase', 'text_length', 'join_text', 'document_extract', 'file_read', 'file_write', 'file_list', 'csv_parse', 'csv_stringify', 'http_request', 'webhook_send', 'ai_agent', 'gsheets_read', 'gsheets_append', 'gsheets_update', 'excel_read', 'excel_write', 'gmail_search', 'gmail_read', 'gmail_draft', 'gmail_send', 'slack_read', 'slack_send', 'database_query']);

export function normalizeWorkflow(workflow) {
  if (!workflow || typeof workflow !== 'object') throw new Error('Workflow definition is required');
  const name = typeof workflow.name === 'string' ? workflow.name.trim().slice(0, 100) : '';
  if (!name) throw new Error('Give this workflow a name');
  if (!Array.isArray(workflow.nodes) || workflow.nodes.length < 2 || workflow.nodes.length > 30) throw new Error('A workflow must contain between 2 and 30 nodes');
  const seenIds = new Set();
  const nodes = workflow.nodes.map((node, index) => {
    if (!node || !NODE_TYPES.has(node.type)) throw new Error(`Unsupported node at position ${index + 1}`);
    const id = String(node.id || '').slice(0, 80);
    if (!id || seenIds.has(id)) throw new Error('Every node needs a unique ID');
    seenIds.add(id);
    return { id, type: node.type, config: node.config && typeof node.config === 'object' ? node.config : {}, position: node.position && Number.isFinite(node.position.x) && Number.isFinite(node.position.y) ? { x: node.position.x, y: node.position.y } : undefined };
  });
  if (nodes.filter(n => n.type === 'manual_trigger').length !== 1) throw new Error('A workflow needs exactly one Manual trigger');
  const trigger = nodes.find(n => n.type === 'manual_trigger');
  for (const condition of nodes.filter(n => n.type === 'condition')) validateConditionTree(normalizeConditionTree(condition.config));
  const legacy = !Array.isArray(workflow.edges);
  const edges = Array.isArray(workflow.edges) ? workflow.edges.map((edge, i) => ({ id: String(edge.id || `edge-${i}`).slice(0, 100), source: String(edge.source || ''), target: String(edge.target || ''), sourceHandle: edge.sourceHandle == null ? null : String(edge.sourceHandle) })) : nodes.slice(1).flatMap((n, i) => nodes[i].type === 'condition' ? [{ id: `legacy-${i}-true`, source: nodes[i].id, target: n.id, sourceHandle: 'true' }, { id: `legacy-${i}-false`, source: nodes[i].id, target: n.id, sourceHandle: 'false' }] : [{ id: `legacy-${i}`, source: nodes[i].id, target: n.id, sourceHandle: null }]);
  const ids = new Set(nodes.map(n => n.id));
  if (edges.length > 80) throw new Error('A workflow can contain at most 80 connections');
  for (const edge of edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target) || edge.source === edge.target) throw new Error('A connection refers to an invalid node');
    const sourceType = nodes.find(n => n.id === edge.source)?.type;
    if (!legacy && sourceType === 'condition' && !['true', 'false'].includes(edge.sourceHandle)) throw new Error('Connect Condition nodes using their True or False output');
    if (!legacy && (sourceType === 'for_each' || sourceType === 'loop')) {
      if (!['body', 'done'].includes(edge.sourceHandle)) throw new Error('Connect loop nodes using their Body or Done output');
    }
    if (!legacy && sourceType === 'switch') {
      let cases; try { cases = JSON.parse(String(nodes.find(n => n.id === edge.source).config.cases || '[{"value":"Approved"},{"value":"Rejected"}]')); } catch { throw new Error('Switch cases must be valid JSON'); }
      const allowed = [...cases.map((_, i) => 'case' + i), 'default'];
      if (!allowed.includes(edge.sourceHandle)) throw new Error('Connect Switch nodes using a configured Case or Default output');
    }
    if (!['condition', 'switch', 'for_each', 'loop'].includes(sourceType) && edge.sourceHandle) throw new Error('This node does not have named outputs');
    if ((sourceType === 'loop_next' || sourceType === 'loop_exit') && edges.some(e => e.source === edge.source)) throw new Error('Next iteration and Exit loop are terminal control nodes');
    if (nodes.find(n => n.id === edge.target)?.type === 'manual_trigger') throw new Error('Nothing can connect into the Manual trigger');
  }
  const incoming = new Map(nodes.map(n => [n.id, 0]));
  for (const edge of edges) incoming.set(edge.target, incoming.get(edge.target) + 1);
  if (incoming.get(trigger.id) !== 0) throw new Error('Nothing can connect into the Manual trigger');
  const visited = new Set(), active = new Set();
  const walk = id => {
    if (active.has(id)) throw new Error('Cycles are not supported yet; connect nodes in a directed acyclic graph');
    if (visited.has(id)) return;
    active.add(id);
    edges.filter(e => e.source === id).forEach(e => walk(e.target));
    active.delete(id); visited.add(id);
  };
  walk(trigger.id);
  if (!nodes.some(n => n.type === 'save_result' && visited.has(n.id))) throw new Error('Connect at least one Save result node to the workflow');
  const saves = new Set(nodes.filter(n => n.type === 'save_result').map(n => n.id));
  const reachesSave = (start, handle) => {
    const seen = new Set(), pending = [start];
    while (pending.length) {
      const current = pending.pop();
      if (saves.has(current)) return true;
      if (seen.has(current)) continue;
      seen.add(current);
      edges.filter(e => e.source === current && (current !== start || e.sourceHandle === handle)).forEach(e => pending.push(e.target));
    }
    return false;
  };
  const loopBodyIds = new Set();
  for (const loopNode of nodes.filter(n => n.type === 'for_each' || n.type === 'loop')) {
    const start = edges.find(e => e.source === loopNode.id && e.sourceHandle === 'body')?.target;
    const pending = start ? [start] : [];
    while (pending.length) {
      const current = pending.pop(); if (loopBodyIds.has(current)) continue;
      loopBodyIds.add(current);
      const currentNode = nodes.find(n => n.id === current);
      if (currentNode?.type === 'loop_next' || currentNode?.type === 'loop_exit') continue;
      edges.filter(e => e.source === current).forEach(e => pending.push(e.target));
    }
  }
  const reachesLoopControl = (start, handle) => {
    const seen = new Set(), pending = edges.filter(e => e.source === start && e.sourceHandle === handle).map(e => e.target);
    while (pending.length) {
      const current = pending.pop(); if (seen.has(current)) continue; seen.add(current);
      const currentNode = nodes.find(n => n.id === current);
      if (currentNode?.type === 'loop_next' || currentNode?.type === 'loop_exit') return true;
      edges.filter(e => e.source === current).forEach(e => pending.push(e.target));
    }
    return false;
  };
  for (const condition of (legacy ? [] : nodes.filter(n => n.type === 'condition'))) {
    for (const handle of ['true', 'false']) {
      if (!edges.some(e => e.source === condition.id && e.sourceHandle === handle)) throw new Error(`Connect the Condition's ${handle === 'true' ? 'True' : 'False'} output`);
      if (!reachesSave(condition.id, handle) && !(loopBodyIds.has(condition.id) && reachesLoopControl(condition.id, handle))) throw new Error(`The Condition's ${handle === 'true' ? 'True' : 'False'} path must reach Save result or a loop control node`);
    }
  }
  for (const sw of (legacy ? [] : nodes.filter(n => n.type === 'switch'))) {
    let cases; try { cases = JSON.parse(String(sw.config.cases || '[{"value":"Approved"},{"value":"Rejected"}]')); } catch { throw new Error('Switch cases must be valid JSON'); }
    if (!Array.isArray(cases) || cases.length < 1 || cases.length > 3 || cases.some(item => !item || !Object.hasOwn(item, 'value'))) throw new Error('Switch needs 1 to 3 cases, each with a value');
    for (const handle of [...cases.map((_, i) => 'case' + i), 'default']) {
      if (!edges.some(e => e.source === sw.id && e.sourceHandle === handle)) throw new Error('Connect every configured Switch case and its Default output');
      if (!reachesSave(sw.id, handle) && !(loopBodyIds.has(sw.id) && reachesLoopControl(sw.id, handle))) throw new Error('Every Switch output must reach Save result or a loop control node');
    }
  }
  for (const loopNode of (legacy ? [] : nodes.filter(n => n.type === 'for_each' || n.type === 'loop'))) {
    for (const handle of ['body', 'done']) {
      const count = edges.filter(e => e.source === loopNode.id && e.sourceHandle === handle).length;
      if (count !== 1) throw new Error('Connect exactly one loop Body and one Done output');
    }
    if (!reachesSave(loopNode.id, 'done') && !(loopBodyIds.has(loopNode.id) && reachesLoopControl(loopNode.id, 'done'))) throw new Error('The loop Done output must reach Save result or an enclosing loop control node');
    const bodyStart = edges.find(e => e.source === loopNode.id && e.sourceHandle === 'body')?.target;
    const bodySeen = new Set(), pending = bodyStart ? [bodyStart] : []; let hasControl = false;
    while (pending.length) {
      const current = pending.pop(); if (bodySeen.has(current)) continue; bodySeen.add(current);
      const bodyNode = nodes.find(n => n.id === current); if (!bodyNode) continue;
      if (bodyNode.type === 'loop_next' || bodyNode.type === 'loop_exit') { hasControl = true; continue; }
      if (bodyNode.type === 'save_result') throw new Error('Loop body must end with Next iteration or Exit loop, not Save result');
      edges.filter(e => e.source === current).forEach(e => pending.push(e.target));
    }
    if (!hasControl) throw new Error('Connect the loop Body path to Next iteration or Exit loop');
  }
  for (const control of nodes.filter(n => n.type === 'loop_next' || n.type === 'loop_exit')) {
    if (edges.some(e => e.source === control.id)) throw new Error('Next iteration and Exit loop are terminal control nodes');
    if (!edges.some(e => e.target === control.id)) throw new Error('Connect Next iteration or Exit loop inside a loop Body');
  }
  if (visited.size !== nodes.length) throw new Error('Every node must be connected to the Manual trigger');
  return { name, nodes, edges, legacy };
}


const workspace = path.resolve(process.env.AAOS_WORKSPACE || path.join(os.homedir(), '.aaos', 'workspace'));
function workspacePath(name) {
  if (typeof name !== 'string' || !name.trim()) throw new Error('Choose a file using Browse');
  const target = path.resolve(path.isAbsolute(name) ? name : path.join(workspace,name));
  if (target !== workspace && !target.startsWith(workspace + path.sep)) {
    const approvalFile=path.join(process.env.AAOS_DATA_DIR||path.join(os.homedir(),'.aaos'),'approved-files.json');
    let approved=[];try{approved=JSON.parse(fs.readFileSync(approvalFile,'utf8'));}catch{}
    if(!approved.includes(target))throw new Error('File access must stay inside the AAOS workspace unless the location has been approved using Browse.');
  }
  return target;
}
function parseCsv(input) {
  const rows=[]; let row=[], cell='', quoted=false; const source=String(input ?? '');
  for(let i=0;i<source.length;i++){const ch=source[i];if(quoted){if(ch==='"'&&source[i+1]==='"'){cell+='"';i++;}else if(ch==='"')quoted=false;else cell+=ch;}else if(ch==='"')quoted=true;else if(ch===','){row.push(cell);cell='';}else if(ch==='\n'){row.push(cell);rows.push(row);row=[];cell='';}else if(ch!=='\r')cell+=ch;}
  if(quoted)throw new Error('CSV has an unterminated quoted field');
  if(cell.length||row.length){row.push(cell);rows.push(row);} return rows;
}
function stringifyCsv(rows) {
  if(!Array.isArray(rows))throw new Error('CSV stringify expects rows');
  return rows.map(row=>(Array.isArray(row)?row:Object.values(row)).map(v=>{const cell=String(v??'');return /[",\n\r]/.test(cell)?'"'+cell.replaceAll('"','""')+'"':cell;}).join(',')).join('\r\n');
}
async function publicHttpsRequest(urlValue, method, body, headers={}) {
  let url; try{url=new URL(String(urlValue||''));}catch{throw new Error('Enter a valid HTTPS API URL');}
  if(url.protocol!=='https:'||url.username||url.password)throw new Error('API nodes require public HTTPS URLs; credentials in URLs are blocked');
  const host=url.hostname.toLowerCase();
  if(host==='localhost'||host.endsWith('.localhost')||host==='127.0.0.1'||host==='::1'||/^10\./.test(host)||/^192\.168\./.test(host)||/^172\.(1[6-9]|2\d|3[01])\./.test(host))throw new Error('Private network API destinations are blocked');
  const response=await fetch(url,{method,headers:{'Content-Type':'application/json',...headers},body:['GET','HEAD'].includes(method)||body==null?undefined:typeof body==='string'?body:JSON.stringify(body),signal:AbortSignal.timeout(20000),redirect:'error'});
  const raw=await response.text(); if(raw.length>1000000)throw new Error('API response exceeded 1 MB');
  let data=raw;try{data=JSON.parse(raw);}catch{}
  if(!response.ok)throw new Error('API returned HTTP '+response.status);
  return {status:response.status,body:data};
}


async function googleToken(){
 const cfg=getSecret('google');if(!cfg?.accessToken)throw new Error('Connect Google in Integration Manager first');
 if(cfg.expiresAt&&cfg.expiresAt>Date.now()+60000)return cfg.accessToken;
 if(!cfg.refreshToken)throw new Error('Google session expired; reconnect Google in Integration Manager');
 const form=new URLSearchParams({client_id:cfg.clientId,client_secret:cfg.clientSecret,refresh_token:cfg.refreshToken,grant_type:'refresh_token'});
 const r=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:form});const d=await r.json();if(!r.ok)throw new Error(d.error_description||'Google token refresh failed');
 putSecret('google',{...cfg,accessToken:d.access_token,expiresAt:Date.now()+(d.expires_in||3600)*1000});return d.access_token;
}
async function googleApi(url,method='GET',body){
 const token=await googleToken(),r=await fetch(url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
 const d=await r.json();if(!r.ok)throw new Error(d.error?.message||'Google API returned HTTP '+r.status);return d;
}
async function gmailApi(method,pathName,body){
 const data=await googleApi('https://gmail.googleapis.com/gmail/v1/users/me/'+pathName,method,body);return data;
}
function base64url(value){return Buffer.from(value).toString('base64').replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');}
async function slackApi(method,payload){
 const cfg=getSecret('slack');if(!cfg?.accessToken)throw new Error('Connect Slack in Integration Manager first');
 const r=await fetch('https://slack.com/api/'+method,{method:'POST',headers:{Authorization:'Bearer '+cfg.accessToken,'Content-Type':'application/json; charset=utf-8'},body:JSON.stringify(payload||{}),signal:AbortSignal.timeout(20000)});
 const d=await r.json();if(!d.ok)throw new Error('Slack: '+(d.error||'request failed'));return d;
}


const CONDITION_OPERATORS = new Set(['equals','not_equals','greater_than','greater_or_equal','less_than','less_or_equal','contains','not_contains','starts_with','ends_with','is_empty','is_not_empty','is_null','is_not_null','before','after','on_or_before','on_or_after']);
function readPath(source, pathValue) {
  if (!pathValue) return source;
  return String(pathValue).split('.').reduce((value, key) => { if (['__proto__','prototype','constructor'].includes(key)) throw new Error('Unsafe condition property path'); return value == null ? undefined : value[key]; }, source);
}
function resolveConditionOperand(operand, input, variables) {
  if (!operand || typeof operand !== 'object' || Array.isArray(operand)) return operand;
  if (operand.source === 'variable') {
    if (!variables.has(String(operand.name || ''))) throw new Error('Condition variable is not set: ' + String(operand.name || ''));
    return readPath(variables.get(String(operand.name)), operand.path);
  }
  if (operand.source === 'input') return operand.path ? readPath(input, operand.path) : (input?.value ?? input?.text ?? input);
  if (operand.source === 'literal') return operand.value;
  throw new Error('Condition operand source must be literal, input or variable');
}
function compareConditionValues(left, right, operator, valueType='auto') {
  if (!CONDITION_OPERATORS.has(operator)) throw new Error('Unsupported condition operator: ' + operator);
  if (operator === 'is_null') return left === null || left === undefined;
  if (operator === 'is_not_null') return left !== null && left !== undefined;
  if (operator === 'is_empty') return left == null || left === '' || (Array.isArray(left) && left.length === 0) || (typeof left === 'object' && left !== null && !Array.isArray(left) && Object.keys(left).length === 0);
  if (operator === 'is_not_empty') return !(left == null || left === '' || (Array.isArray(left) && left.length === 0) || (typeof left === 'object' && left !== null && !Array.isArray(left) && Object.keys(left).length === 0));
  if (left == null || right == null) return operator === 'not_equals' && left !== right;
  if (valueType === 'number' || (valueType === 'auto' && ['greater_than','greater_or_equal','less_than','less_or_equal'].includes(operator))) {
    const a=Number(left), b=Number(right);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    if(operator==='greater_than')return a>b;if(operator==='greater_or_equal')return a>=b;if(operator==='less_than')return a<b;if(operator==='less_or_equal')return a<=b;
    return operator==='equals'?a===b:operator==='not_equals'?a!==b:false;
  }
  if (valueType === 'date' || ['before','after','on_or_before','on_or_after'].includes(operator)) {
    const a=Date.parse(String(left)), b=Date.parse(String(right));
    if(!Number.isFinite(a)||!Number.isFinite(b))return false;
    if(operator==='before')return a<b;if(operator==='after')return a>b;if(operator==='on_or_before')return a<=b;if(operator==='on_or_after')return a>=b;
    return operator==='equals'?a===b:operator==='not_equals'?a!==b:false;
  }
  if (valueType === 'boolean') {
    const parse=v=>v===true||v===1||String(v).toLowerCase()==='true';
    const a=parse(left),b=parse(right);
    return operator==='equals'?a===b:operator==='not_equals'?a!==b:false;
  }
  const a=left&&typeof left==='object'?JSON.stringify(left):String(left), b=right&&typeof right==='object'?JSON.stringify(right):String(right);
  const x=valueType==='text'||valueType==='auto'?a.toLocaleLowerCase():a, y=valueType==='text'||valueType==='auto'?b.toLocaleLowerCase():b;
  if(operator==='equals')return x===y;if(operator==='not_equals')return x!==y;
  if(operator==='contains')return x.includes(y);if(operator==='not_contains')return !x.includes(y);
  if(operator==='starts_with')return x.startsWith(y);if(operator==='ends_with')return x.endsWith(y);
  return false;
}
function evaluateConditionTree(tree, input, variables, depth=0, evidence=[]) {
  if(depth>8)throw new Error('Condition groups may be nested up to 8 levels');
  if(!tree||typeof tree!=='object'||Array.isArray(tree))throw new Error('Condition rules must be a group or comparison object');
  if(tree.type==='group'||Array.isArray(tree.conditions)) {
    const logic=String(tree.logic||'AND').toUpperCase();
    if(!['AND','OR'].includes(logic))throw new Error('Condition group logic must be AND or OR');
    if(!Array.isArray(tree.conditions)||tree.conditions.length<1||tree.conditions.length>20)throw new Error('Each condition group must contain 1 to 20 rules');
    const results=tree.conditions.map(child=>evaluateConditionTree(child,input,variables,depth+1,evidence));
    return logic==='AND'?results.every(Boolean):results.some(Boolean);
  }
  const operator=String(tree.operator||'equals'), valueType=String(tree.valueType||'auto');
  const left=resolveConditionOperand(tree.left,input,variables);
  const right=resolveConditionOperand(tree.right,input,variables);
  const matched=compareConditionValues(left,right,operator,valueType);
  evidence.push({left,right,operator,valueType,matched,description:`${JSON.stringify(left)} ${operator} ${JSON.stringify(right)} → ${matched?'TRUE':'FALSE'}`});
  return matched;
}
function validateConditionTree(tree, depth=0, budget={count:0}) {
  if(depth>8)throw new Error('Condition groups may be nested up to 8 levels');
  if(!tree||typeof tree!=='object'||Array.isArray(tree))throw new Error('Condition rules must be a group or comparison object');
  budget.count++;if(budget.count>50)throw new Error('A Condition node supports at most 50 comparisons and groups');
  if(tree.type==='group'||Array.isArray(tree.conditions)){
    if(!['AND','OR'].includes(String(tree.logic||'AND').toUpperCase()))throw new Error('Condition group logic must be AND or OR');
    if(!Array.isArray(tree.conditions)||tree.conditions.length<1||tree.conditions.length>20)throw new Error('Each condition group must contain 1 to 20 rules');
    tree.conditions.forEach(child=>validateConditionTree(child,depth+1,budget));return;
  }
  if(!CONDITION_OPERATORS.has(String(tree.operator||'equals')))throw new Error('Unsupported condition operator: '+String(tree.operator));
  if(!['auto','number','text','date','boolean'].includes(String(tree.valueType||'auto')))throw new Error('Condition value type must be auto, number, text, date or boolean');
  for(const side of ['left','right']){const unary=['is_empty','is_not_empty','is_null','is_not_null'].includes(String(tree.operator||''));const operand=tree[side];if(side==='right'&&unary&&!operand)continue;if(!operand||typeof operand!=='object'||!['literal','input','variable'].includes(operand.source))throw new Error('Each condition needs left and right operands with literal, input or variable sources');if(operand.source==='variable'&&!/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(operand.name||'')))throw new Error('Condition variable references need a valid variable name');}
}
function normalizeConditionTree(config) {
  if(config.rules){let parsed;try{parsed=typeof config.rules==='string'?JSON.parse(config.rules):config.rules;}catch{throw new Error('Condition rules must be valid JSON');}return parsed;}
  return {type:'group',logic:'AND',conditions:[{left:{source:'input'},operator:String(config.operator||'contains'),right:{source:'literal',value:config.compareValue??config.contains??''},valueType:config.valueType||'auto'}]};
}

export function renderTemplate(template, input) {
  const incoming = typeof input === 'string' ? input : (input?.response ?? input?.text ?? JSON.stringify(input ?? ''));
  return String(template || '{{input}}').replaceAll('{{input}}', String(incoming)).slice(0, 100000);
}

export async function executeGraph(definition, capabilityReader = () => ({ hostname: os.hostname(), platform: process.platform }), runtime = {}) {
  const byId = new Map(definition.nodes.map(n => [n.id, n]));
  const outgoing = new Map(definition.nodes.map(n => [n.id, definition.edges.filter(e => e.source === n.id)]));
  const trace = [], values = new Map(), variables = runtime.variables || new Map();
  const triggerId = definition.nodes.find(n => n.type === 'manual_trigger').id;
  values.set(triggerId, runtime.initialValue ?? { startedAt: new Date().toISOString() });
  const queue = [triggerId];
  function buildLoopBody(loopNode) {
    const bodyEdge = (outgoing.get(loopNode.id) || []).find(e => e.sourceHandle === 'body');
    if (!bodyEdge) throw new Error('Loop Body connection is missing');
    const bodyIds = new Set(), pending = [bodyEdge.target];
    while (pending.length) {
      const current = pending.pop(); if (bodyIds.has(current)) continue;
      const currentNode = byId.get(current); if (!currentNode) continue;
      bodyIds.add(current);
      if (currentNode.type === 'loop_next' || currentNode.type === 'loop_exit') continue;
      if (currentNode.type === 'save_result') throw new Error('Save result cannot be placed inside a loop Body');
      for (const edge of outgoing.get(current) || []) pending.push(edge.target);
    }
    const bodyNodes = [...bodyIds].map(id => byId.get(id));
    const syntheticStart = '__aaos_loop_trigger__', syntheticSave = '__aaos_loop_save__';
    if (bodyIds.has(syntheticStart) || bodyIds.has(syntheticSave)) throw new Error('Reserved loop node ID collision');
    const bodyEdges = definition.edges.filter(e => bodyIds.has(e.source) && bodyIds.has(e.target));
    const terminals = bodyNodes.filter(n => n.type === 'loop_next' || n.type === 'loop_exit');
    if (!terminals.length) throw new Error('Loop Body must reach Next iteration or Exit loop');
    return { name: definition.name + ' · loop body', legacy: false,
      nodes: [{ id: syntheticStart, type: 'manual_trigger', config: {} }, ...bodyNodes, { id: syntheticSave, type: 'save_result', config: {} }],
      edges: [{ id: 'loop-entry', source: syntheticStart, target: bodyEdge.target, sourceHandle: null }, ...bodyEdges, ...terminals.map(n => ({ id: 'loop-terminal-' + n.id, source: n.id, target: syntheticSave, sourceHandle: null }))]
    };
  }
  while (queue.length) {
    const id = queue.shift(), node = byId.get(id);
    let value = values.get(id) ?? { startedAt: new Date().toISOString() }, detail = '', selected = null;
    if (node.type === 'manual_trigger') detail = 'Manual trigger accepted';
    else if (node.type === 'read_capabilities') { value = capabilityReader(); detail = 'Read local machine capabilities'; }
    else if (node.type === 'text') {
      const template = typeof node.config.text === 'string' ? node.config.text.slice(0, 2000) : 'Local workflow step completed';
      value = { text: template.replaceAll('{{hostname}}', os.hostname()).replaceAll('{{platform}}', process.platform), previous: value };
      detail = 'Generated text from the configured template';
    } else if (node.type === 'condition') {
      const tree=normalizeConditionTree(node.config), evidence=[];
      const matched=evaluateConditionTree(tree,value,variables,0,evidence);
      selected=matched?'true':'false';
      value={matched,route:selected,checked:evidence,expression:tree};
      detail=`Condition ${matched?'TRUE':'FALSE'} · ${matched?'True':'False'} path selected · ${evidence.length} comparison(s) evaluated`;
    } else if (node.type === 'switch') {
      let cases; try { cases = JSON.parse(String(node.config.cases || '[{"value":"Approved"},{"value":"Rejected"}]')); } catch { throw new Error('Switch cases must be valid JSON'); }
      if (!Array.isArray(cases) || cases.length < 1 || cases.length > 3) throw new Error('Switch supports 1 to 3 cases');
      const actual = value?.value ?? value?.text ?? value;
      const match = cases.findIndex(item => String(actual ?? '').toLowerCase() === String(item.value ?? '').toLowerCase());
      selected = match >= 0 ? 'case' + match : 'default';
      value = { value: actual, matchedCase: match >= 0 ? cases[match].value : null, route: selected };
      detail = match >= 0 ? 'Switch matched case ' + (match + 1) : 'Switch selected Default output';
    } else if (node.type === 'for_each' || node.type === 'loop') {
      const bodyGraph = buildLoopBody(node); const iterations = [];
      if (node.type === 'for_each') {
        let source = Array.isArray(value) ? value : node.config.items ? JSON.parse(String(node.config.items)) : null;
        if (!Array.isArray(source)) throw new Error('For Each expects a list or a table as input');
        if (source.length && Array.isArray(source[0])) {
          const headers = source[0].map(h => String(h));
          source = source.slice(1).map(row => Object.fromEntries(headers.map((h, i) => [h, row?.[i] ?? null])));
        }
        if (source.length > 500) throw new Error('For Each is limited to 500 items per run');
        for (let index = 0; index < source.length; index++) {
          const bodyResult = await executeGraph(bodyGraph, capabilityReader, { initialValue: source[index], variables });
          const steps = bodyResult.steps.filter(step => step.nodeId !== '__aaos_loop_trigger__' && step.nodeId !== '__aaos_loop_save__');
          trace.push(...steps.map(step => ({ ...step, loopId: id, iteration: index + 1, itemIndex: index })));
          iterations.push({ index, item: source[index], output: bodyResult.output });
          if (steps.some(step => step.type === 'loop_exit')) break;
        }
        value = { items: source, results: iterations, iterations: iterations.length, completed: true };
        detail = 'Processed ' + iterations.length + ' of ' + source.length + ' items';
      } else {
        const max = Number(node.config.maxIterations ?? 10);
        if (!Number.isInteger(max) || max < 1 || max > 100) throw new Error('Loop maximum iterations must be between 1 and 100');
        let loopInput = value;
        for (let index = 0; index < max; index++) {
          const bodyResult = await executeGraph(bodyGraph, capabilityReader, { initialValue: loopInput, variables });
          const steps = bodyResult.steps.filter(step => step.nodeId !== '__aaos_loop_trigger__' && step.nodeId !== '__aaos_loop_save__');
          trace.push(...steps.map(step => ({ ...step, loopId: id, iteration: index + 1 })));
          iterations.push({ index: index + 1, output: bodyResult.output });
          loopInput = bodyResult.output;
          if (steps.some(step => step.type === 'loop_exit')) break;
        }
        value = { results: iterations, iterations: iterations.length, maxIterations: max, completed: true };
        detail = 'Completed ' + iterations.length + ' bounded loop iterations';
      }
    } else if (node.type === 'wait') {
      const ms = Number(node.config.milliseconds ?? 1000);
      if (!Number.isInteger(ms) || ms < 0 || ms > 30000) throw new Error('Wait duration must be between 0 and 30000 milliseconds');
      if (ms) await new Promise(resolve => setTimeout(resolve, ms));
      detail = 'Waited ' + ms + ' ms';
    }
    else if (node.type === 'filter_rows') {
      if (!Array.isArray(value) || value.length < 1 || !Array.isArray(value[0])) throw new Error('Filter rows expects a table with a header row');
      let rules; try { rules = JSON.parse(String(node.config.rules || '[]')); } catch { throw new Error('Filter rules must be valid JSON'); }
      if (!Array.isArray(rules) || rules.length > 12) throw new Error('Provide up to 12 filter rules as a JSON array');
      const headers = value[0].map(h => String(h).trim().toLowerCase());
      const matches = row => rules.every(rule => {
        const col = headers.indexOf(String(rule.column || '').trim().toLowerCase());
        if (col < 0) throw new Error('Filter column not found: ' + String(rule.column || ''));
        const actual = row[col] ?? '', expected = rule.value ?? '';
        const op = String(rule.operator || 'equals');
        if (op === 'equals') return String(actual).trim().toLowerCase() === String(expected).trim().toLowerCase();
        if (op === 'not_equals') return String(actual).trim().toLowerCase() !== String(expected).trim().toLowerCase();
        if (op === 'contains') return String(actual).toLowerCase().includes(String(expected).toLowerCase());
        if (op === 'greater_than' || op === 'less_than') { const a=Number(actual), b=Number(expected); if(!Number.isFinite(a)||!Number.isFinite(b)) return false; return op==='greater_than'?a>b:a<b; }
        if (op === 'date_before_today') { const d=Date.parse(String(actual)); return Number.isFinite(d) && d < new Date().setHours(0,0,0,0); }
        if (op === 'date_after_today') { const d=Date.parse(String(actual)); return Number.isFinite(d) && d > new Date().setHours(23,59,59,999); }
        throw new Error('Unsupported filter operator: ' + op);
      });
      const rows = value.slice(1).filter(row => Array.isArray(row) && matches(row));
      value = [value[0], ...rows]; detail = 'Filtered ' + (value.length - 1) + ' matching rows from ' + (trace.at(-1)?.output?.length - 1 || 0) + ' input rows';
    } else if (node.type === 'variable_set') {
      const name=String(node.config.name||'').trim().slice(0,80); if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name))throw new Error('Variable name must use letters, numbers and underscores');
      const raw=node.config.value!==undefined&&node.config.value!==''?String(node.config.value):value;
      let next=raw; if(typeof raw==='string'){try{next=JSON.parse(raw);}catch{}}
      variables.set(name,next); value=next; detail='Set variable '+name;
    } else if (node.type === 'variable_increase' || node.type === 'variable_decrease') {
      const name=String(node.config.name||'').trim(); if(!variables.has(name))throw new Error('Variable is not set: '+name);
      const current=Number(variables.get(name)), amount=Number(node.config.amount??1); if(!Number.isFinite(current)||!Number.isFinite(amount))throw new Error('Variable and amount must be numbers');
      value=current+(node.type==='variable_increase'?amount:-amount); variables.set(name,value); detail=(node.type==='variable_increase'?'Increased ':'Decreased ')+name;
    } else if (node.type === 'data_table_create' || node.type === 'json_to_data_table') {
      let source=node.config.rows?JSON.parse(String(node.config.rows)):value;
      if(node.type==='json_to_data_table'&&source&&!Array.isArray(source)&&typeof source==='object')source=Object.values(source);
      if(!Array.isArray(source))throw new Error('Data table input must be an array of rows');
      if(source.length&&Array.isArray(source[0])) value=source.map(row=>row.slice());
      else if(source.length&&typeof source[0]==='object') { const columns=Object.keys(source[0]); value=[columns,...source.map(row=>columns.map(k=>row[k]??''))]; }
      else if(source.length===0) value=[[]];
      else throw new Error('Data table rows must be arrays or objects');
      detail='Created data table with '+Math.max(0,value.length-1)+' rows';
    } else if (node.type === 'data_table_filter') {
      if(!Array.isArray(value)||!Array.isArray(value[0]))throw new Error('Filter data table expects a header row');
      let rules;try{rules=JSON.parse(String(node.config.rules||'[]'));}catch{throw new Error('Filter rules must be valid JSON');}
      if(!Array.isArray(rules)||rules.length>12)throw new Error('Provide up to 12 filter rules');
      const headers=value[0].map(x=>String(x).toLowerCase().trim());
      const rows=value.slice(1).filter(row=>rules.every(rule=>{const i=headers.indexOf(String(rule.column||'').toLowerCase().trim());if(i<0)throw new Error('Column not found: '+rule.column);const a=row[i]??'',b=rule.value??'';const op=rule.operator||'equals';if(op==='equals')return String(a).toLowerCase()===String(b).toLowerCase();if(op==='not_equals')return String(a).toLowerCase()!==String(b).toLowerCase();if(op==='contains')return String(a).toLowerCase().includes(String(b).toLowerCase());if(op==='greater_than'||op==='less_than'){const x=Number(a),y=Number(b);return Number.isFinite(x)&&Number.isFinite(y)&&(op==='greater_than'?x>y:x<y);}return false;}));
      value=[value[0],...rows];detail='Filtered data table to '+rows.length+' rows';
    } else if (node.type === 'data_table_sort') {
      if(!Array.isArray(value)||!Array.isArray(value[0]))throw new Error('Sort data table expects a header row');
      const i=value[0].findIndex(x=>String(x).toLowerCase()===String(node.config.column||'').toLowerCase());if(i<0)throw new Error('Sort column not found');
      const direction=node.config.direction==='desc'?-1:1;value=[value[0],...value.slice(1).sort((a,b)=>String(a[i]??'').localeCompare(String(b[i]??''),undefined,{numeric:true,sensitivity:'base'})*direction)];detail='Sorted data table by '+node.config.column;
    } else if (node.type === 'data_table_to_json') {
      if(!Array.isArray(value)||!Array.isArray(value[0]))throw new Error('Convert to JSON expects a table with headers');
      const headers=value[0];value=value.slice(1).map(row=>Object.fromEntries(headers.map((key,i)=>[String(key),row[i]??null])));detail='Converted data table to JSON objects';
    } else if (node.type === 'list_create') { const raw=node.config.items?JSON.parse(String(node.config.items)):value;value=Array.isArray(raw)?raw:[raw];detail='Created list with '+value.length+' items'; }
    else if (node.type === 'list_add') { if(!Array.isArray(value))throw new Error('Add to list expects a list');let item=node.config.item;try{item=JSON.parse(String(item));}catch{}value=[...value,item];detail='Added item to list'; }
    else if (node.type === 'list_remove') { if(!Array.isArray(value))throw new Error('Remove from list expects a list');const item=String(node.config.item??'');value=value.filter(x=>String(x)!==item);detail='Removed matching list items'; }
    else if (node.type === 'list_sort') { if(!Array.isArray(value))throw new Error('Sort list expects a list');value=[...value].sort((a,b)=>String(a).localeCompare(String(b),undefined,{numeric:true,sensitivity:'base'}));if(node.config.direction==='desc')value.reverse();detail='Sorted list'; }
    else if (node.type === 'list_merge') { if(!Array.isArray(value))throw new Error('Merge lists expects a list');let other;try{other=JSON.parse(String(node.config.items||'[]'));}catch{throw new Error('Second list must be valid JSON');}if(!Array.isArray(other))throw new Error('Second input must be a list');value=[...value,...other];detail='Merged two lists'; }
    else if (node.type === 'list_reverse') { if(!Array.isArray(value))throw new Error('Reverse list expects a list');value=[...value].reverse();detail='Reversed list'; }
    else if (node.type === 'list_unique') { if(!Array.isArray(value))throw new Error('Remove duplicates expects a list');value=[...new Map(value.map(x=>[JSON.stringify(x),x])).values()];detail='Removed duplicate list items'; }
    else if (node.type === 'current_time') { value = { iso: new Date().toISOString(), unixMs: Date.now() }; detail = 'Generated current timestamp on this device'; }
    else if (node.type === 'number') { const n = Number(node.config.value ?? 0); if (!Number.isFinite(n)) throw new Error('Number node needs a valid finite value'); value = n; detail = 'Created a numeric value'; }
    else if (node.type === 'math') {
      const a = Number(value?.value ?? value?.text ?? value), b = Number(node.config.operand ?? 0), op = String(node.config.operation || 'add');
      if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error('Math node needs numeric input and operand');
      const result = op === 'subtract' ? a-b : op === 'multiply' ? a*b : op === 'divide' ? (b===0 ? NaN : a/b) : a+b;
      if (!Number.isFinite(result)) throw new Error('Math operation produced an invalid result');
      value = result; detail = 'Calculated ' + op;
    }
    else if (node.type === 'json_parse') { const raw = String(node.config.json ?? (typeof value === 'string' ? value : JSON.stringify(value))); try { value = JSON.parse(raw); } catch { throw new Error('JSON input is not valid'); } detail = 'Parsed JSON safely'; }
    else if (node.type === 'text_uppercase') { const raw = value?.text ?? value; value = String(raw ?? '').toUpperCase(); detail = 'Converted text to uppercase'; }
    else if (node.type === 'text_lowercase') { const raw = value?.text ?? value; value = String(raw ?? '').toLowerCase(); detail = 'Converted text to lowercase'; }
    else if (node.type === 'text_length') { const raw = value?.text ?? value; value = String(raw ?? '').length; detail = 'Counted text characters'; }
    else if (node.type === 'join_text') { const raw = value?.text ?? value; value = [String(raw ?? ''), String(node.config.suffix ?? '')].filter(Boolean).join(String(node.config.separator ?? ' ')); detail = 'Joined text with the configured suffix'; }
    else if (node.type === 'loop_next') detail = 'Advanced to the next loop iteration';
    else if (node.type === 'loop_exit') detail = 'Exited the current loop';
    else if (node.type === 'save_result') detail = 'Output recorded in local execution history';

    else if (node.type === 'invoice_match') {
      const invoicePath=workspacePath(node.config.invoicePath);
      const purchaseOrderPath=workspacePath(node.config.purchaseOrderPath);
      const invoiceFile=await readFileIntelligence(invoicePath);
      const purchaseOrderFile=await readFileIntelligence(purchaseOrderPath);
      if(!invoiceFile.text||!purchaseOrderFile.text)throw new Error('Both selected documents must contain extractable text. Enable local OCR for scanned files.');
      const invoiceAnalysis=analyzeDocumentText(invoiceFile.text);
      const purchaseOrderAnalysis=analyzeDocumentText(purchaseOrderFile.text);
      const dataDir=process.env.AAOS_DATA_DIR||path.join(os.homedir(),'.aaos');
      fs.mkdirSync(dataDir,{recursive:true});
      const {DatabaseSync}=await import('node:sqlite');
      const registerDb=new DatabaseSync(runtime.invoiceRegisterPath||path.join(dataDir,'aaos.sqlite'));
      let comparison,registered=false;
      try {
        registerDb.exec('CREATE TABLE IF NOT EXISTS aaos_invoice_register (supplier_key TEXT NOT NULL, invoice_number_key TEXT NOT NULL, invoice_number TEXT NOT NULL, supplier TEXT, po_number TEXT, total_amount REAL, invoice_date TEXT, source_path TEXT, registered_at TEXT NOT NULL, PRIMARY KEY(supplier_key, invoice_number_key))');
        const supplier=String(invoiceAnalysis.fields.supplierName?.value||'').trim();
        const invoiceNumber=String(invoiceAnalysis.fields.invoiceNumber?.value||'').trim();
        const supplierKey=supplier.toLowerCase().replace(/[^a-z0-9]+/g,'');
        const invoiceNumberKey=invoiceNumber.toLowerCase().replace(/[^a-z0-9]+/g,'');
        const existing=invoiceNumberKey?registerDb.prepare('SELECT invoice_number FROM aaos_invoice_register WHERE supplier_key=? AND invoice_number_key=?').all(supplierKey,invoiceNumberKey):[];
        comparison=compareInvoiceToPurchaseOrder(invoiceAnalysis,purchaseOrderAnalysis,{existingInvoiceNumbers:existing.map(row=>row.invoice_number)});
        if((comparison.validation.reviewRequired||node.config.registerInvoice==='true')&&node.config.approveMatch!=='true')throw new Error('Invoice comparison requires explicit human approval. Review both documents and the comparison report before continuing.');
        if(node.config.registerInvoice==='true'){
          if(comparison.duplicate)throw new Error('This invoice is already registered. Duplicate invoices cannot be registered again.');
          if(!supplierKey||!invoiceNumberKey)throw new Error('A supplier and invoice number are required before registering this invoice.');
          registerDb.prepare('INSERT INTO aaos_invoice_register (supplier_key,invoice_number_key,invoice_number,supplier,po_number,total_amount,invoice_date,source_path,registered_at) VALUES (?,?,?,?,?,?,?,?,?)').run(supplierKey,invoiceNumberKey,invoiceNumber,supplier,String(comparison.purchaseOrderNumber||''),comparison.totals.invoiceTotal, String(invoiceAnalysis.fields.invoiceDate?.value||''),invoicePath,new Date().toISOString());
          registered=true;
        }
      } finally { registerDb.close(); }
      value={invoice:{source:{name:invoiceFile.name,path:invoiceFile.path},...invoiceAnalysis},purchaseOrder:{source:{name:purchaseOrderFile.name,path:purchaseOrderFile.path},...purchaseOrderAnalysis},comparison,registered};
      detail='Compared invoice '+(comparison.invoiceNumber||'(number not found)')+' with PO '+(comparison.purchaseOrderNumber||'(number not found)')+': '+comparison.summary+(registered?'; added to local duplicate register':'');
    }
    else if (node.type === 'document_extract') { const file=await readFileIntelligence(workspacePath(node.config.path)); if(!file.text)throw new Error('Selected file has no extractable text. Enable local OCR for scanned documents or choose a supported document.'); const analysis=analyzeDocumentText(file.text); if(analysis.validation.reviewRequired&&node.config.approveReview!=='true')throw new Error('Document extraction requires human review. Inspect the document in Workflow Studio and explicitly approve the extracted values before continuing.'); const mapped={}; for(const [key,target] of Object.entries(node.config)){if(key.startsWith('map_')&&String(target||'').trim()){const field=key.slice(4);if(analysis.fields[field]?.value!=null)mapped[String(target).trim().slice(0,80)]=analysis.fields[field].value;}} value={source:{name:file.name,path:file.path,kind:file.kind,capability:file.capability},...analysis,mapped}; detail='Classified '+value.documentType+' document; extracted '+Object.values(value.fields).filter(f=>f.value).length+' fields and '+value.lineItems.length+' line items'+(value.validation.reviewRequired?'; human review required':' ; validation passed'); }
    else if (node.type === 'file_read') { const file=await readFileIntelligence(workspacePath(node.config.path)); value=file.text || JSON.stringify({name:file.name,kind:file.kind,capability:file.capability,metadata:file.metadata},null,2); detail='Read '+file.name+' ('+file.kind+', '+file.capability+')'; }
    else if (node.type === 'file_write') { const target=workspacePath(node.config.path); fs.mkdirSync(path.dirname(target),{recursive:true}); const raw=node.config.content ?? (typeof value==='string'?value:JSON.stringify(value,null,2)); fs.writeFileSync(target,String(raw),'utf8'); value={path:path.relative(workspace,target),bytes:Buffer.byteLength(String(raw))}; detail='Wrote file inside AAOS workspace'; }
    else if (node.type === 'file_list') { const target=workspacePath(node.config.path||'.'); if(!fs.existsSync(target))throw new Error('Workspace folder does not exist'); value=fs.readdirSync(target,{withFileTypes:true}).map(entry=>({name:entry.name,type:entry.isDirectory()?'folder':'file'})); detail='Listed AAOS workspace folder'; }
    else if (node.type === 'csv_parse') { value=parseCsv(node.config.csv ?? (typeof value==='string'?value:JSON.stringify(value))); detail='Parsed CSV rows locally'; }
    else if (node.type === 'csv_stringify') { const rows=Array.isArray(value)?value:JSON.parse(node.config.rows||'[]'); value=stringifyCsv(rows); detail='Generated CSV text locally'; }
    else if (node.type === 'http_request' || node.type === 'webhook_send') { const method=node.type==='webhook_send'?'POST':String(node.config.method||'GET').toUpperCase(); if(!['GET','POST','PUT','PATCH','DELETE'].includes(method))throw new Error('Unsupported HTTP method'); const envName=String(node.config.tokenEnv||'').trim(); const secret=envName?process.env[envName]:''; if(envName&&!secret)throw new Error('Local engine environment variable '+envName+' is not set'); const headers=secret?{Authorization:'Bearer '+secret}:{}; value=await publicHttpsRequest(node.config.url,method,node.config.body|| (node.type==='webhook_send'?value:undefined),headers); detail='Completed HTTPS '+method+' request'; }
    else if (node.type === 'ai_agent') { const provider=String(node.config.provider||'ollama'); if(provider==='openai'){const cfg=getSecret('openai');if(!cfg?.apiKey)throw new Error('Save an OpenAI API key in Integration Manager first');const model=String(node.config.model||'gpt-4.1-mini');const prompt=String(node.config.prompt||'Summarize: {{input}}').replaceAll('{{input}}',typeof value==='string'?value:JSON.stringify(value)).slice(0,8000);const r=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:'Bearer '+cfg.apiKey,'Content-Type':'application/json'},body:JSON.stringify({model,input:prompt}),signal:AbortSignal.timeout(120000)});const d=await r.json();if(!r.ok)throw new Error(d.error?.message||'OpenAI request failed');value={response:d.output_text||d.output?.map(x=>x.content?.map(c=>c.text||'').join('')).join('')||'',model};detail='Generated response using connected OpenAI model';}else if(provider==='anthropic'){const cfg=getSecret('anthropic');if(!cfg?.apiKey)throw new Error('Save an Anthropic API key in Integration Manager first');const model=String(node.config.model||'claude-3-5-haiku-latest');const prompt=String(node.config.prompt||'Summarize: {{input}}').replaceAll('{{input}}',typeof value==='string'?value:JSON.stringify(value)).slice(0,8000);const r=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'x-api-key':cfg.apiKey,'anthropic-version':'2023-06-01','Content-Type':'application/json'},body:JSON.stringify({model,max_tokens:1024,messages:[{role:'user',content:prompt}]}),signal:AbortSignal.timeout(120000)});const d=await r.json();if(!r.ok)throw new Error(d.error?.message||'Anthropic request failed');value={response:d.content?.map(x=>x.text||'').join('')||'',model};detail='Generated response using connected Anthropic model';}else { const endpoint=String(node.config.endpoint||'http://127.0.0.1:11434').replace(/\/$/,''); if(!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(endpoint))throw new Error('AI Agent currently connects only to local Ollama'); const model=String(node.config.model||'llama3.2').slice(0,80); const prompt=String(node.config.prompt||'Summarize this input: {{input}}').replaceAll('{{input}}',typeof value==='string'?value:JSON.stringify(value)).slice(0,8000); const response=await fetch(endpoint+'/api/generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({model,prompt,stream:false}),signal:AbortSignal.timeout(120000)}); const data=await response.json(); if(!response.ok)throw new Error(data.error||'Local AI model request failed'); value={response:data.response,model:data.model||model}; detail='Generated response using local Ollama model'; } }

    else if (node.type === 'gsheets_read') { const id=String(node.config.spreadsheetId||'');const range=String(node.config.range||'Sheet1!A:Z');if(!id)throw new Error('Google Sheets node needs a spreadsheet ID');const d=await googleApi('https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(id)+'/values/'+encodeURIComponent(range));value=d.values||[];detail='Read '+value.length+' rows from Google Sheets'; }
    else if (node.type === 'gsheets_append' || node.type === 'gsheets_update') { if(node.config.allowWrite!=='true')throw new Error('Approve this Google Sheets write in the node settings before running'); const id=String(node.config.spreadsheetId||'');const range=String(node.config.range||'Sheet1!A1');if(!id)throw new Error('Google Sheets node needs a spreadsheet ID');let rows=Array.isArray(value)?value:node.config.values?JSON.parse(node.config.values):[[String(value??'')]];if(!Array.isArray(rows))throw new Error('Sheets input must be rows');const endpoint='https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(id)+'/values/'+encodeURIComponent(range);const d=await googleApi(endpoint+(node.type==='gsheets_append'?':append?valueInputOption=USER_ENTERED':'?valueInputOption=USER_ENTERED'),node.type==='gsheets_append'?'POST':'PUT',{majorDimension:'ROWS',values:rows});value=d;detail=node.type==='gsheets_append'?'Appended rows to Google Sheets':'Updated Google Sheets range'; }
    else if (node.type === 'excel_read' || node.type === 'excel_write') { const target=workspacePath(node.config.path||'workbook.xlsx');const importedXlsx=await import('xlsx');const XLSX=importedXlsx.default||importedXlsx;if(node.type==='excel_read'){const wb=XLSX.read(fs.readFileSync(target),{type:'buffer'});const sheet=String(node.config.sheet||wb.SheetNames[0]);if(!wb.Sheets[sheet])throw new Error('Worksheet not found: '+sheet);value=XLSX.utils.sheet_to_json(wb.Sheets[sheet],{header:1,defval:''});detail='Read Excel worksheet '+sheet;}else{const rows=Array.isArray(value)?value:node.config.rows?JSON.parse(node.config.rows):[[String(value??'')]];const wb=XLSX.utils.book_new();const ws=XLSX.utils.aoa_to_sheet(rows);XLSX.utils.book_append_sheet(wb,ws,String(node.config.sheet||'Sheet1').slice(0,31));fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,XLSX.write(wb,{type:'buffer',bookType:'xlsx'}));value={path:path.relative(workspace,target),rows:rows.length};detail='Wrote XLSX workbook in AAOS workspace';} }
    else if (node.type === 'gmail_search') { const q=String(node.config.query||'newer_than:30d').slice(0,500);const d=await gmailApi('GET','messages?maxResults=20&q='+encodeURIComponent(q));value=d.messages||[];detail='Found '+value.length+' Gmail message references'; }
    else if (node.type === 'gmail_read') { const id=String(node.config.messageId||value?.id||value?.[0]?.id||'');if(!id)throw new Error('Provide a Gmail message ID or connect Gmail search before this node');const d=await gmailApi('GET','messages/'+encodeURIComponent(id)+'?format=full');const headers=d.payload?.headers||[];value={id:d.id,threadId:d.threadId,snippet:d.snippet,headers:Object.fromEntries(headers.filter(h=>['From','To','Subject','Date'].includes(h.name)).map(h=>[h.name,h.value])),payload:d.payload};detail='Read Gmail message'; }
    else if (node.type === 'gmail_draft' || node.type === 'gmail_send') { if(node.type==='gmail_send'&&node.config.confirmSend!=='true')throw new Error('Confirm email sending in the node settings before running'); const to=String(node.config.to||'');const subject=String(node.config.subject||'AAOS workflow message');const body=renderTemplate(node.config.body,value);if(!to)throw new Error('Gmail node requires a recipient');const raw=base64url('To: '+to+'\\r\\nSubject: '+subject+'\\r\\nContent-Type: text/plain; charset=utf-8\\r\\n\\r\\n'+body);const d=node.type==='gmail_draft'?await gmailApi('POST','drafts',{message:{raw}}):await gmailApi('POST','messages/send',{raw});value={id:d.id,threadId:d.message?.threadId||d.threadId,mode:node.type};detail=node.type==='gmail_draft'?'Created Gmail draft':'Sent Gmail message'; }
    else if (node.type === 'slack_read') { const channel=String(node.config.channel||'');if(!channel)throw new Error('Slack read needs a channel ID');const d=await slackApi('conversations.history',{channel,limit:Math.min(100,Number(node.config.limit||20))});value=d.messages||[];detail='Read '+value.length+' Slack messages'; }
    else if (node.type === 'slack_send') { if(node.config.confirmSend!=='true')throw new Error('Confirm Slack posting in the node settings before running'); const channel=String(node.config.channel||'');const textValue=String(node.config.text||value?.text||value||'');if(!channel||!textValue)throw new Error('Slack send needs a channel ID and message text');const d=await slackApi('chat.postMessage',{channel,text:textValue});value={channel:d.channel,ts:d.ts,message:d.message};detail='Sent Slack message'; }
    else if (node.type === 'database_query') { const provider=String(node.config.provider||'sqlite');const sql=String(node.config.sql||'').trim();if(!sql||sql.includes(';')&&sql.replace(/;$/,'').includes(';'))throw new Error('Enter one SQL statement only');if(!/^(SELECT|INSERT|UPDATE|DELETE)\b/i.test(sql))throw new Error('Database node permits SELECT, INSERT, UPDATE and DELETE only');if(!/^SELECT\b/i.test(sql)&&node.config.allowWrite!=='true')throw new Error('Approve database writes in the node settings before running');const params=node.config.parameters?JSON.parse(node.config.parameters):[];if(!Array.isArray(params))throw new Error('SQL parameters must be a JSON array');if(provider==='sqlite'){const dbPath=workspacePath(node.config.path||'aaos-data.sqlite');const {DatabaseSync}=await import('node:sqlite');const db=new DatabaseSync(dbPath);try{const stmt=db.prepare(sql);value=/^SELECT\b/i.test(sql)?stmt.all(...params).map(row=>({...row})):stmt.run(...params);}finally{db.close();}}else if(provider==='postgres'){const cfg=getSecret('postgres');if(!cfg?.connectionString)throw new Error('Connect PostgreSQL in Integration Manager first');const pg=await import('pg');const client=new pg.Client({connectionString:cfg.connectionString,connectionTimeoutMillis:10000,ssl:cfg.ssl?{rejectUnauthorized:true}:undefined});await client.connect();try{const d=await client.query({text:sql,values:params});value={rows:d.rows,rowCount:d.rowCount};}finally{await client.end();}}else if(provider==='mysql'){const cfg=getSecret('mysql');if(!cfg?.connectionString)throw new Error('Connect MySQL in Integration Manager first');const mysql=await import('mysql2/promise');const conn=await mysql.createConnection(cfg.connectionString);try{const [rows]=await conn.execute(sql,params);value=rows;}finally{await conn.end();}}else throw new Error('Unsupported database provider');detail='Executed '+provider+' SQL statement'; }

    values.set(id, value);
    trace.push({ nodeId: id, type: node.type, status: 'success', detail, output: value });
    const next = outgoing.get(id) || [];
    for (const edge of next) {
      if ((node.type === 'condition' || node.type === 'switch') && (definition.legacy ? edge.sourceHandle !== 'true' : edge.sourceHandle !== selected)) continue;
      if ((node.type === 'for_each' || node.type === 'loop') && edge.sourceHandle !== 'done') continue;
      if (edge.sourceHandle == null || node.type === 'condition' || node.type === 'switch' || node.type === 'for_each' || node.type === 'loop') { values.set(edge.target, value); queue.push(edge.target); }
    }
  }
  const output = trace.filter(s => s.type === 'save_result').at(-1)?.output ?? trace.at(-1)?.output;
  return { message: 'Graph workflow completed on your local machine.', executionMode: 'local', executedOn: `${process.platform}/${process.arch}`, output, steps: trace };
}
