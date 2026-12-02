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

test('routes only the true branch when condition matches',()=>{
 const graph=normalizeWorkflow(base('Windows'));
 const result=executeGraph(graph,()=>({platform:'Windows',hostname:'test-pc'}));
 assert.deepEqual(result.steps.map(s=>s.nodeId),['start','probe','check','yes','save']);
 assert.equal(result.steps[2].detail.includes('True'),true);
});

test('routes only the false branch when condition does not match',()=>{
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

test('supports legacy sequential definitions without explicit edges',()=>{
 const graph=normalizeWorkflow({name:'Legacy',nodes:[node('start','manual_trigger'),node('probe','read_capabilities'),node('save','save_result')]});
 assert.equal(graph.edges.length,2);
 assert.deepEqual(executeGraph(graph,()=>({ok:true})).steps.map(s=>s.nodeId),['start','probe','save']);
});

test('preserves old condition steps as sequential legacy workflows',()=>{
 const graph=normalizeWorkflow({name:'Old workflow',nodes:[node('start','manual_trigger'),node('check','condition',{contains:'missing'}),node('save','save_result')]});
 assert.equal(graph.legacy,true);
 assert.deepEqual(executeGraph(graph,()=>({message:'present'})).steps.map(s=>s.nodeId),['start','check','save']);
});
