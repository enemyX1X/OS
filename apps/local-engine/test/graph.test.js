import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWorkflow, executeGraph } from '../src/graph.js';

const node=(id,type,config={})=>({id,type,config});
const edge=(source,target,sourceHandle=null)=>({id:source+'-'+target+'-'+(sourceHandle||'out'),source,target,sourceHandle});
const base=(contains='windows')=>({
 name:'Branch test',
 nodes:[node('start','manual_trigger'),node('probe','read_capabilities'),node('check','condition',{contains}),node('yes','text',{text:'YES {{hostname}}'}),node('no','text',{text:'NO'}),node('save','save_result')],
 edges:[edge('start','probe'),edge('probe','check'),edge('check','yes','true'),edge('check','no','false'),edge('yes','save'),edge('no','save')]
});

test('validates and preserves graph nodes and connections',()=>{
 const graph=normalizeWorkflow(base());
 assert.equal(graph.nodes.length,6);
 assert.equal(graph.edges.length,6);
});

test('routes only the true branch when condition matches',async()=>{
 const graph=normalizeWorkflow(base('Windows'));
 const result=await executeGraph(graph,()=>({platform:'Windows',hostname:'test-pc'}));
 assert.deepEqual(result.steps.map(s=>s.nodeId),['start','probe','check','yes','save']);
 assert.equal(result.steps[2].detail.includes('True'),true);
});

test('routes only the false branch when condition does not match',async()=>{
 const graph=normalizeWorkflow(base('macOS'));
 const result=executeGraph(graph,()=>({platform:'Windows',hostname:'test-pc'}));
 assert.deepEqual(result.steps.map(s=>s.nodeId),['start','probe','check','no','save']);
});

test('rejects cycles',()=>{
 const input=base();
 input.edges.push(edge('save','probe'));
 assert.throws(()=>normalizeWorkflow(input),/Cycles are not supported/);
});

test('rejects nodes disconnected from the trigger',()=>{
 const input=base();
 input.nodes.push(node('orphan','text'));
 assert.throws(()=>normalizeWorkflow(input),/Every node must be connected/);
});

test('rejects condition connections without a true/false output handle',()=>{
 const input=base();
 input.edges[2].sourceHandle=null;
 assert.throws(()=>normalizeWorkflow(input),/True or False output/);
});

test('supports legacy sequential definitions without explicit edges',async()=>{
 const graph=normalizeWorkflow({name:'Legacy',nodes:[node('start','manual_trigger'),node('probe','read_capabilities'),node('save','save_result')]});
 assert.equal(graph.edges.length,2);
 assert.deepEqual(executeGraph(graph,()=>({ok:true})).steps.map(s=>s.nodeId),['start','probe','save']);
});

test('preserves old condition steps as sequential legacy workflows',async()=>{
 const graph=normalizeWorkflow({name:'Old workflow',nodes:[node('start','manual_trigger'),node('check','condition',{contains:'missing'}),node('save','save_result')]});
 assert.equal(graph.legacy,true);
 assert.deepEqual(executeGraph(graph,()=>({message:'present'})).steps.map(s=>s.nodeId),['start','check','save']);
});


test('supports the expanded safe data and text node library',async()=>{
 const workflow={name:'Utility nodes',nodes:[
  node('start','manual_trigger'),node('value','number',{value:'21'}),node('calc','math',{operand:'2'}),
  node('text','text',{text:'AAOS local'}),node('upper','text_uppercase'),node('length','text_length'),
  node('save','save_result')
 ],edges:[edge('start','value'),edge('value','calc'),edge('calc','text'),edge('text','upper'),edge('upper','length'),edge('length','save')]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.deepEqual(result.steps.map(s=>s.type),['manual_trigger','number','math','text','text_uppercase','text_length','save_result']);
 assert.equal(result.output,10);
});

test('rejects invalid arithmetic and malformed JSON safely',()=>{
 const math={name:'Bad math',nodes:[node('start','manual_trigger'),node('value','number',{value:'5'}),node('calc','math',{operand:'0',operation:'divide'}),node('save','save_result')],edges:[edge('start','value'),edge('value','calc'),edge('calc','save')]};
 assert.throws(()=>executeGraph(normalizeWorkflow(math)),/invalid result/);
 const json={name:'Bad JSON',nodes:[node('start','manual_trigger'),node('parse','json_parse',{json:'{bad}'}),node('save','save_result')],edges:[edge('start','parse'),edge('parse','save')]};
 assert.throws(()=>executeGraph(normalizeWorkflow(json)),/JSON input is not valid/);
});

test('creates timestamps and joins text using safe configured values',async()=>{
 const workflow={name:'Timestamp and join',nodes:[node('start','manual_trigger'),node('clock','current_time'),node('join','join_text',{suffix:'AAOS',separator:' · '}),node('save','save_result')],edges:[edge('start','clock'),edge('clock','join'),edge('join','save')]};
 const result=executeGraph(normalizeWorkflow(workflow));
 assert.match(result.steps[1].output.iso,/^\d{4}-\d\d-/);
 assert.match(result.output,/AAOS$/);
});
