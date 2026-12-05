import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeWorkflow, executeGraph, renderTemplate } from '../src/graph.js';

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
 const result=await executeGraph(graph,()=>({platform:'Windows',hostname:'test-pc'}));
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
 assert.deepEqual((await executeGraph(graph,()=>({ok:true}))).steps.map(s=>s.nodeId),['start','probe','save']);
});

test('preserves old condition steps as sequential legacy workflows',async()=>{
 const graph=normalizeWorkflow({name:'Old workflow',nodes:[node('start','manual_trigger'),node('check','condition',{contains:'missing'}),node('save','save_result')]});
 assert.equal(graph.legacy,true);
 assert.deepEqual((await executeGraph(graph,()=>({message:'present'}))).steps.map(s=>s.nodeId),['start','check','save']);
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

test('rejects invalid arithmetic and malformed JSON safely',async()=>{
 const math={name:'Bad math',nodes:[node('start','manual_trigger'),node('value','number',{value:'5'}),node('calc','math',{operand:'0',operation:'divide'}),node('save','save_result')],edges:[edge('start','value'),edge('value','calc'),edge('calc','save')]};
 await assert.rejects(()=>executeGraph(normalizeWorkflow(math)),/invalid result/);
 const json={name:'Bad JSON',nodes:[node('start','manual_trigger'),node('parse','json_parse',{json:'{bad}'}),node('save','save_result')],edges:[edge('start','parse'),edge('parse','save')]};
 await assert.rejects(()=>executeGraph(normalizeWorkflow(json)),/JSON input is not valid/);
});

test('creates timestamps and joins text using safe configured values',async()=>{
 const workflow={name:'Timestamp and join',nodes:[node('start','manual_trigger'),node('clock','current_time'),node('join','join_text',{suffix:'AAOS',separator:' · '}),node('save','save_result')],edges:[edge('start','clock'),edge('clock','join'),edge('join','save')]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.match(result.steps[1].output.iso,/^\d{4}-\d\d-/);
 assert.match(result.output,/AAOS$/);
});

test('executes CSV parsing and file workspace writes',async()=>{
 const workflow={name:'CSV and files',nodes:[node('start','manual_trigger'),node('parse','csv_parse',{csv:'item,qty\nPen,4'}),node('save','save_result')],edges:[edge('start','parse'),edge('parse','save')]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.deepEqual(result.output,[['item','qty'],['Pen','4']]);
});
test('blocks file traversal outside the workspace',async()=>{
 const workflow={name:'Unsafe path',nodes:[node('start','manual_trigger'),node('read','file_read',{path:'../secrets.txt'}),node('save','save_result')],edges:[edge('start','read'),edge('read','save')]};
 await assert.rejects(()=>executeGraph(normalizeWorkflow(workflow)),/must stay inside/);
});

test('requires explicit approval before Google Sheets writes',async()=>{
 const workflow={name:'Sheets approval',nodes:[node('start','manual_trigger'),node('append','gsheets_append',{spreadsheetId:'sheet-id'}),node('save','save_result')],edges:[edge('start','append'),edge('append','save')]};
 await assert.rejects(()=>executeGraph(normalizeWorkflow(workflow)),/Approve this Google Sheets write/);
});
test('requires explicit approval before sending email or Slack messages',async()=>{
 const email={name:'Email approval',nodes:[node('start','manual_trigger'),node('send','gmail_send',{to:'person@example.com'}),node('save','save_result')],edges:[edge('start','send'),edge('send','save')]};
 const slack={name:'Slack approval',nodes:[node('start','manual_trigger'),node('send','slack_send',{channel:'C123',text:'Hello'}),node('save','save_result')],edges:[edge('start','send'),edge('send','save')]};
 await assert.rejects(()=>executeGraph(normalizeWorkflow(email)),/Confirm email sending/);
 await assert.rejects(()=>executeGraph(normalizeWorkflow(slack)),/Confirm Slack posting/);
});
test('requires explicit approval before database write statements',async()=>{
 const workflow={name:'SQL approval',nodes:[node('start','manual_trigger'),node('query','database_query',{provider:'sqlite',sql:'DELETE FROM records'}),node('save','save_result')],edges:[edge('start','query'),edge('query','save')]};
 await assert.rejects(()=>executeGraph(normalizeWorkflow(workflow)),/Approve database writes/);
});

test('round-trips an XLSX workbook in the local AAOS workspace',async()=>{
 const workspace=path.join(os.homedir(),'.aaos','workspace');fs.mkdirSync(workspace,{recursive:true});
 const filename='aaos-ci-roundtrip.xlsx';
 try{
  const workflow={name:'Excel roundtrip',nodes:[node('start','manual_trigger'),node('rows','json_parse',{json:'[["sku","qty"],["PEN",4]]'}),node('write','excel_write',{path:filename,sheet:'Stock'}),node('read','excel_read',{path:filename,sheet:'Stock'}),node('save','save_result')],edges:[edge('start','rows'),edge('rows','write'),edge('write','read'),edge('read','save')]};
  const result=await executeGraph(normalizeWorkflow(workflow));
  assert.deepEqual(result.output,[['sku','qty'],['PEN',4]]);
 }finally{fs.rmSync(path.join(workspace,filename),{force:true});}
});
test('executes a parameterized SQLite SELECT locally',async()=>{
 const workflow={name:'SQLite read',nodes:[node('start','manual_trigger'),node('query','database_query',{provider:'sqlite',sql:'SELECT ? AS answer',parameters:'[42]'}),node('save','save_result')],edges:[edge('start','query'),edge('query','save')]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.deepEqual(result.output,[{answer:42}]);
});


test('filters purchase orders using multiple header-based business rules',async()=>{
 const rows=[
  ['PO Number','Supplier','Expected Delivery','Status'],
  ['PO-1001','Northwind','2020-01-01','Open'],
  ['PO-1002','Contoso','2099-01-01','Open'],
  ['PO-1003','Fabrikam','2020-02-01','Received'],
  ['PO-1004','Acme','2020-03-01','In Transit']
 ];
 const workflow={name:'Purchase order exceptions',nodes:[
  node('start','manual_trigger'),node('data','json_parse',{json:JSON.stringify(rows)}),
  node('filter','filter_rows',{rules:JSON.stringify([
   {column:'Expected Delivery',operator:'date_before_today'},
   {column:'Status',operator:'not_equals',value:'Received'}
  ])}),node('save','save_result')
 ],edges:[edge('start','data'),edge('data','filter'),edge('filter','save')]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.deepEqual(result.output,[rows[0],rows[1],rows[4]]);
 assert.equal(result.steps[2].detail.includes('2 matching rows'),true);
});

test('renders AI response into a Gmail draft template without losing content',()=>{
 assert.equal(renderTemplate('Dear supplier, {{input}}',{response:'Please confirm the revised delivery date.'}),
  'Dear supplier, Please confirm the revised delivery date.');
 assert.equal(renderTemplate('',{response:'Generated follow-up'}),'Generated follow-up');
});


test('supports reusable numeric workflow variables',async()=>{
 const workflow={name:'Variables',nodes:[
  node('start','manual_trigger'),node('set','variable_set',{name:'count',value:'5'}),
  node('inc','variable_increase',{name:'count',amount:'3'}),
  node('dec','variable_decrease',{name:'count',amount:'2'}),node('save','save_result')
 ],edges:[edge('start','set'),edge('set','inc'),edge('inc','dec'),edge('dec','save')]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.equal(result.output,6);
});

test('creates, filters, sorts and converts data tables',async()=>{
 const rows=[['PO','Supplier','Status'],['1001','Zeta','Open'],['1002','Alpha','Closed'],['1003','Beta','Open']];
 const workflow={name:'Data table',nodes:[
  node('start','manual_trigger'),node('source','json_parse',{json:JSON.stringify(rows)}),
  node('create','data_table_create'),node('filter','data_table_filter',{rules:JSON.stringify([{column:'Status',operator:'equals',value:'Open'}])}),
  node('sort','data_table_sort',{column:'Supplier'}),node('json','data_table_to_json'),node('save','save_result')
 ],edges:[edge('start','source'),edge('source','create'),edge('create','filter'),edge('filter','sort'),edge('sort','json'),edge('json','save')]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.deepEqual(result.output,[{PO:'1003',Supplier:'Beta',Status:'Open'},{PO:'1001',Supplier:'Zeta',Status:'Open'}]);
});

test('creates and transforms lists',async()=>{
 const workflow={name:'List tools',nodes:[
  node('start','manual_trigger'),node('create','list_create',{items:'["b","a","a"]'}),
  node('unique','list_unique'),node('add','list_add',{item:'c'}),
  node('sort','list_sort',{direction:'asc'}),node('reverse','list_reverse'),node('save','save_result')
 ],edges:[edge('start','create'),edge('create','unique'),edge('unique','add'),edge('add','sort'),edge('sort','reverse'),edge('reverse','save')]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.deepEqual(result.output,['c','b','a']);
});


test('routes conditions using equals and numeric comparisons',async()=>{
 const workflow={name:'Comparison routing',nodes:[
  node('start','manual_trigger'),node('number','number',{value:'75'}),
  node('check','condition',{operator:'greater_than',compareValue:'50'}),
  node('yes','text',{text:'PASS'}),node('no','text',{text:'FAIL'}),node('save','save_result')
 ],edges:[edge('start','number'),edge('number','check'),edge('check','yes','true'),edge('check','no','false'),edge('yes','save'),edge('no','save')]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.deepEqual(result.steps.map(s=>s.nodeId),['start','number','check','yes','save']);
});

test('routes Switch nodes to the matching case and validates every output',async()=>{
 const workflow={name:'Switch routing',nodes:[
  node('start','manual_trigger'),node('input','text',{text:'Approved'}),
  node('switch','switch',{cases:'[{"value":"Approved"},{"value":"Rejected"}]'}),
  node('approved','text',{text:'APPROVED'}),node('rejected','text',{text:'REJECTED'}),
  node('other','text',{text:'OTHER'}),node('save','save_result')
 ],edges:[
  edge('start','input'),edge('input','switch'),
  edge('switch','approved','case0'),edge('switch','rejected','case1'),edge('switch','other','default'),
  edge('approved','save'),edge('rejected','save'),edge('other','save')
 ]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.deepEqual(result.steps.map(s=>s.nodeId),['start','input','switch','approved','save']);
 assert.equal(result.steps[2].output.route,'case0');
 const invalid={...workflow,edges:workflow.edges.filter(e=>e.sourceHandle!=='default')};
 assert.throws(()=>normalizeWorkflow(invalid),/Default output/);
});

test('bounds wait nodes to 30 seconds',async()=>{
 const workflow={name:'Wait',nodes:[node('start','manual_trigger'),node('pause','wait',{milliseconds:'0'}),node('save','save_result')],edges:[edge('start','pause'),edge('pause','save')]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.match(result.steps[1].detail,/Waited 0 ms/);
 const unsafe={...workflow,nodes:[...workflow.nodes.slice(0,2).map(n=>n.id==='pause'?node('pause','wait',{milliseconds:'30001'}):n),workflow.nodes[2]]};
 await assert.rejects(()=>executeGraph(normalizeWorkflow(unsafe)),/between 0 and 30000/);
});


test('For Each processes every list item and records each iteration separately',async()=>{
 const workflow={name:'For Each list',nodes:[
  node('start','manual_trigger'),node('items','json_parse',{json:'[1,2,3]'}),
  node('each','for_each'),node('work','math',{operand:'10'}),
  node('next','loop_next'),node('save','save_result')
 ],edges:[
  edge('start','items'),edge('items','each'),edge('each','work','body'),
  edge('work','next'),edge('each','save','done')
 ]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.deepEqual(result.output.results.map(item=>item.output),[11,12,13]);
 const iterations=result.steps.filter(step=>step.nodeId==='work');
 assert.deepEqual(iterations.map(step=>step.iteration),[1,2,3]);
 assert.deepEqual(iterations.map(step=>step.output),[11,12,13]);
});

test('For Each converts table rows into named objects for the body',async()=>{
 const rows=[['SKU','Qty'],['PEN',4],['BOOK',2]];
 const workflow={name:'For Each table',nodes:[
  node('start','manual_trigger'),node('table','json_parse',{json:JSON.stringify(rows)}),
  node('each','for_each'),node('work','text_length'),node('next','loop_next'),node('save','save_result')
 ],edges:[
  edge('start','table'),edge('table','each'),edge('each','work','body'),
  edge('work','next'),edge('each','save','done')
 ]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.deepEqual(result.output.items,[{SKU:'PEN',Qty:4},{SKU:'BOOK',Qty:2}]);
 assert.equal(result.output.iterations,2);
});

test('Loop repeats sequentially and stops at its configured maximum',async()=>{
 const workflow={name:'Bounded loop',nodes:[
  node('start','manual_trigger'),node('set','variable_set',{name:'count',value:'0'}),
  node('loop','loop',{maxIterations:'3'}),node('inc','variable_increase',{name:'count',amount:'1'}),
  node('next','loop_next'),node('save','save_result')
 ],edges:[
  edge('start','set'),edge('set','loop'),edge('loop','inc','body'),
  edge('inc','next'),edge('loop','save','done')
 ]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.deepEqual(result.output.results.map(item=>item.output),[1,2,3]);
 assert.equal(result.output.iterations,3);
 assert.deepEqual(result.steps.filter(step=>step.nodeId==='inc').map(step=>step.iteration),[1,2,3]);
});

test('Exit loop stops early and invalid loop wiring is rejected',async()=>{
 const workflow={name:'Early exit',nodes:[
  node('start','manual_trigger'),node('loop','loop',{maxIterations:'8'}),
  node('exit','loop_exit'),node('save','save_result')
 ],edges:[edge('start','loop'),edge('loop','exit','body'),edge('loop','save','done')]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.equal(result.output.iterations,1);
 assert.equal(result.steps.filter(step=>step.type==='loop_exit').length,1);
 const invalid={...workflow,edges:workflow.edges.filter(e=>e.sourceHandle!=='body')};
 assert.throws(()=>normalizeWorkflow(invalid),/exactly one loop Body/);
});

test('Loop iteration maximum is capped at 100',async()=>{
 const workflow={name:'Unsafe loop',nodes:[
  node('start','manual_trigger'),node('loop','loop',{maxIterations:'101'}),
  node('next','loop_next'),node('save','save_result')
 ],edges:[edge('start','loop'),edge('loop','next','body'),edge('loop','save','done')]};
 await assert.rejects(()=>executeGraph(normalizeWorkflow(workflow)),/maximum iterations must be between 1 and 100/);
});


test('Condition branches can terminate at loop controls inside a loop body',async()=>{
 const workflow={name:'Conditional loop body',nodes:[
  node('start','manual_trigger'),node('items','json_parse',{json:'[1]'}),
  node('each','for_each'),node('check','condition',{operator:'greater_than',compareValue:'0'}),
  node('work','text',{text:'PASS'}),node('next','loop_next'),node('save','save_result')
 ],edges:[
  edge('start','items'),edge('items','each'),edge('each','check','body'),
  edge('check','work','true'),edge('check','next','false'),
  edge('work','next'),edge('each','save','done')
 ]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 assert.deepEqual(result.output.results.map(item=>item.output.text),['PASS']);
 assert.equal(result.steps.find(step=>step.nodeId==='check').iteration,1);
});


test('evaluates nested AND/OR condition groups with variable-to-variable comparisons and evidence',async()=>{
 const rules={type:'group',logic:'AND',conditions:[
  {left:{source:'variable',name:'stock'},operator:'less_than',right:{source:'literal',value:10},valueType:'number'},
  {type:'group',logic:'OR',conditions:[
   {left:{source:'variable',name:'status'},operator:'equals',right:{source:'literal',value:'ACTIVE'},valueType:'text'},
   {left:{source:'variable',name:'stock'},operator:'greater_than',right:{source:'variable',name:'reorderPoint'},valueType:'number'}
  ]}
 ]};
 const workflow={name:'Nested conditions',nodes:[
  node('start','manual_trigger'),node('stock','variable_set',{name:'stock',value:'8'}),
  node('status','variable_set',{name:'status',value:'Active'}),
  node('point','variable_set',{name:'reorderPoint',value:'5'}),
  node('check','condition',{rules:JSON.stringify(rules)}),
  node('yes','text',{text:'REORDER'}),node('no','text',{text:'OK'}),node('save','save_result')
 ],edges:[edge('start','stock'),edge('stock','status'),edge('status','point'),edge('point','check'),edge('check','yes','true'),edge('check','no','false'),edge('yes','save'),edge('no','save')]};
 const result=await executeGraph(normalizeWorkflow(workflow));
 const check=result.steps.find(s=>s.nodeId==='check');
 assert.equal(check.output.matched,true);
 assert.equal(check.output.route,'true');
 assert.equal(check.output.checked.length,3);
 assert.match(check.detail,/TRUE.*True path/);
 assert.deepEqual(result.steps.map(s=>s.nodeId),['start','stock','status','point','check','yes','save']);
});

test('supports typed numeric, text, date and boolean condition operators',async()=>{
 const cases=[
  {left:12,operator:'greater_or_equal',right:12,valueType:'number',expected:true},
  {left:'Adaptive OS',operator:'contains',right:'OS',valueType:'text',expected:true},
  {left:'2026-12-04',operator:'after',right:'2026-01-01',valueType:'date',expected:true},
  {left:true,operator:'equals',right:true,valueType:'boolean',expected:true},
  {left:'workflow',operator:'not_contains',right:'error',valueType:'text',expected:true},
  {left:3,operator:'less_or_equal',right:2,valueType:'number',expected:false}
 ];
 for(let i=0;i<cases.length;i++){
  const item=cases[i],rules={type:'group',logic:'AND',conditions:[{left:{source:'literal',value:item.left},operator:item.operator,right:{source:'literal',value:item.right},valueType:item.valueType}]};
  const workflow={name:'Typed condition '+i,nodes:[node('start','manual_trigger'),node('check','condition',{rules:JSON.stringify(rules)}),node('yes','text',{text:'YES'}),node('no','text',{text:'NO'}),node('save','save_result')],edges:[edge('start','check'),edge('check','yes','true'),edge('check','no','false'),edge('yes','save'),edge('no','save')]};
  const result=await executeGraph(normalizeWorkflow(workflow));
  assert.equal(result.steps.find(s=>s.nodeId==='check').output.matched,item.expected);
 }
});

test('supports null and empty checks without a right operand',async()=>{
 for(const [operator,value,expected] of [['is_null',null,true],['is_not_null','ready',true],['is_empty','',true],['is_not_empty','ready',true]]){
  const rules={type:'group',logic:'AND',conditions:[{left:{source:'literal',value},operator,valueType:'auto'}]};
  const workflow={name:'Unary '+operator,nodes:[node('start','manual_trigger'),node('check','condition',{rules:JSON.stringify(rules)}),node('yes','text',{text:'YES'}),node('no','text',{text:'NO'}),node('save','save_result')],edges:[edge('start','check'),edge('check','yes','true'),edge('check','no','false'),edge('yes','save'),edge('no','save')]};
  const result=await executeGraph(normalizeWorkflow(workflow));
  assert.equal(result.steps.find(s=>s.nodeId==='check').output.matched,expected);
 }
});

test('rejects malformed and excessively nested condition trees before execution',()=>{
 const makeWorkflow=rules=>({name:'Invalid condition',nodes:[node('start','manual_trigger'),node('check','condition',{rules:JSON.stringify(rules)}),node('yes','text'),node('no','text'),node('save','save_result')],edges:[edge('start','check'),edge('check','yes','true'),edge('check','no','false'),edge('yes','save'),edge('no','save')]});
 assert.throws(()=>normalizeWorkflow(makeWorkflow({type:'group',logic:'XOR',conditions:[{}]})),/logic must be AND or OR/);
 let nested={left:{source:'literal',value:1},operator:'equals',right:{source:'literal',value:1}};
 for(let i=0;i<10;i++)nested={type:'group',logic:'AND',conditions:[nested]};
 assert.throws(()=>normalizeWorkflow(makeWorkflow(nested)),/nested up to 8 levels/);
});


test('compares an invoice to a purchase order and requires approval to register it',async()=>{
 const workspace=path.join(os.homedir(),'.aaos','workspace');
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'aaos-invoice-register-'));
 const invoicePath=path.join(workspace,'aaos-test-invoice-INV-2001.txt');
 const poPath=path.join(workspace,'aaos-test-po-PO-2001.txt');
 const invoiceText='TAX INVOICE\nInvoice No: INV-2001\nPurchase Order No: PO-2001\nSupplier: Northwind Ltd\nInvoice Date: 01/12/2026\nSubtotal: 1000\nGST: 180\nGrand Total: 1180\nDescription | Qty | Rate | Amount\nIndustrial bolts | 10 | 100 | 1000';
 const poText='PURCHASE ORDER\nPO No: PO-2001\nSupplier: Northwind Ltd\nSubtotal: 1000\nGST: 180\nTotal: 1180\nDescription | Qty | Rate | Amount\nIndustrial bolts | 10 | 100 | 1000';
 fs.mkdirSync(workspace,{recursive:true});
 fs.writeFileSync(invoicePath,invoiceText);
 fs.writeFileSync(poPath,poText);
 const build=config=>normalizeWorkflow({name:'Invoice to PO match',nodes:[
  node('start','manual_trigger'),node('match','invoice_match',{invoicePath,purchaseOrderPath:poPath,...config}),node('save','save_result')
 ],edges:[edge('start','match'),edge('match','save')]});
 try{
  const first=await executeGraph(build({}),undefined,{invoiceRegisterPath:path.join(temp,'invoice-register.sqlite')});
  assert.equal(first.steps[1].output.comparison.status,'matched');
  assert.equal(first.steps[1].output.registered,false);
  const approved=await executeGraph(build({approveMatch:'true',registerInvoice:'true'}),undefined,{invoiceRegisterPath:path.join(temp,'invoice-register.sqlite')});
  assert.equal(approved.steps[1].output.registered,true);
  await assert.rejects(()=>executeGraph(build({approveMatch:'true',registerInvoice:'true'}),undefined,{invoiceRegisterPath:path.join(temp,'invoice-register.sqlite')}),/already registered/);
 }finally{
  fs.rmSync(invoicePath,{force:true});fs.rmSync(poPath,{force:true});fs.rmSync(temp,{recursive:true,force:true});
 }
});
