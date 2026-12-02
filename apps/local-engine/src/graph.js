import os from 'node:os';

export const NODE_TYPES = new Set(['manual_trigger', 'read_capabilities', 'text', 'condition', 'save_result', 'current_time', 'number', 'math', 'json_parse', 'text_uppercase', 'text_lowercase', 'text_length', 'join_text']);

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
  const legacy = !Array.isArray(workflow.edges);
  const edges = Array.isArray(workflow.edges) ? workflow.edges.map((edge, i) => ({ id: String(edge.id || `edge-${i}`).slice(0, 100), source: String(edge.source || ''), target: String(edge.target || ''), sourceHandle: edge.sourceHandle == null ? null : String(edge.sourceHandle) })) : nodes.slice(1).flatMap((n, i) => nodes[i].type === 'condition' ? [{ id: `legacy-${i}-true`, source: nodes[i].id, target: n.id, sourceHandle: 'true' }, { id: `legacy-${i}-false`, source: nodes[i].id, target: n.id, sourceHandle: 'false' }] : [{ id: `legacy-${i}`, source: nodes[i].id, target: n.id, sourceHandle: null }]));
  const ids = new Set(nodes.map(n => n.id));
  if (edges.length > 80) throw new Error('A workflow can contain at most 80 connections');
  for (const edge of edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target) || edge.source === edge.target) throw new Error('A connection refers to an invalid node');
    const sourceType = nodes.find(n => n.id === edge.source)?.type;
    if (!legacy && sourceType === 'condition' && !['true', 'false'].includes(edge.sourceHandle)) throw new Error('Connect Condition nodes using their True or False output');
    if (sourceType !== 'condition' && edge.sourceHandle) throw new Error('Only Condition nodes have named outputs');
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
  if (visited.size !== nodes.length) throw new Error('Every node must be connected to the Manual trigger');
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
  for (const condition of (legacy ? [] : nodes.filter(n => n.type === 'condition'))) {
    for (const handle of ['true', 'false']) {
      if (!edges.some(e => e.source === condition.id && e.sourceHandle === handle)) throw new Error(`Connect the Condition's ${handle === 'true' ? 'True' : 'False'} output`);
      if (!reachesSave(condition.id, handle)) throw new Error(`The Condition's ${handle === 'true' ? 'True' : 'False'} path must reach Save result`);
    }
  }
  return { name, nodes, edges, legacy };
}

export function executeGraph(definition, capabilityReader = () => ({ hostname: os.hostname(), platform: process.platform })) {
  const byId = new Map(definition.nodes.map(n => [n.id, n]));
  const outgoing = new Map(definition.nodes.map(n => [n.id, definition.edges.filter(e => e.source === n.id)]));
  const trace = [], values = new Map();
  const queue = [definition.nodes.find(n => n.type === 'manual_trigger').id];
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
      const needle = typeof node.config.contains === 'string' ? node.config.contains : '';
      const matched = needle.length === 0 || JSON.stringify(value).toLowerCase().includes(needle.toLowerCase());
      value = { matched, checked: needle }; selected = matched ? 'true' : 'false';
      detail = matched ? 'Condition matched · True path selected' : 'Condition did not match · False path selected';
    } else if (node.type === 'current_time') { value = { iso: new Date().toISOString(), unixMs: Date.now() }; detail = 'Generated current timestamp on this device'; }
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
    else if (node.type === 'save_result') detail = 'Output recorded in local execution history';
    values.set(id, value);
    trace.push({ nodeId: id, type: node.type, status: 'success', detail, output: value });
    const next = outgoing.get(id) || [];
    for (const edge of next) {
      if (node.type === 'condition' && (definition.legacy ? edge.sourceHandle !== 'true' : edge.sourceHandle !== selected)) continue;
      if (edge.sourceHandle == null || node.type === 'condition') { values.set(edge.target, value); queue.push(edge.target); }
    }
  }
  const output = trace.filter(s => s.type === 'save_result').at(-1)?.output ?? trace.at(-1)?.output;
  return { message: 'Graph workflow completed on your local machine.', executionMode: 'local', executedOn: `${process.platform}/${process.arch}`, output, steps: trace };
}
