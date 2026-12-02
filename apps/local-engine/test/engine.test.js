import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aaos-test-'));
const port = 44000 + Math.floor(Math.random() * 1000);
const child = spawn(process.execPath, ['src/server.js'], {
  cwd: new URL('..', import.meta.url),
  env: { ...process.env, AAOS_PORT:String(port), AAOS_DATA_DIR:temp },
  stdio:['ignore','pipe','inherit']
});
let output = '';
child.stdout.on('data', chunk => output += chunk.toString());
const base = `http://127.0.0.1:${port}`;
async function waitReady() {
  for (let i=0;i<60;i++) {
    try { const r = await fetch(`${base}/health`); if (r.ok) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Engine did not start');
}
test('local engine pairing, capabilities, workflow execution and persistence', async (t) => {
  t.after(() => { child.kill(); fs.rmSync(temp, { recursive:true, force:true }); });
  await waitReady();
  const tokenPath = path.join(temp, 'pairing-token');
  const token = fs.readFileSync(tokenPath, 'utf8').trim();

  const bad = await fetch(`${base}/pair`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({token:'wrong'}) });
  assert.equal(bad.status, 401);

  const pair = await fetch(`${base}/pair`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({token}) });
  assert.equal(pair.status, 200);
  assert.equal((await pair.json()).paired, true);

  const caps = await fetch(`${base}/capabilities`, { headers:{'X-AAOS-Token':token} });
  assert.equal(caps.status, 200);
  const capabilityData = await caps.json();
  assert.ok(capabilityData.logicalCpuCount >= 1);
  assert.ok(capabilityData.totalMemoryBytes > 0);

  const run = await fetch(`${base}/execute`, { method:'POST', headers:{'Content-Type':'application/json','X-AAOS-Token':token}, body:JSON.stringify({template:'hello-local',name:'Test'}) });
  assert.equal(run.status, 200);
  assert.equal((await run.json()).result.message.includes('Hello Test'), true);

  const history = await fetch(`${base}/executions`, { headers:{'X-AAOS-Token':token} });
  assert.equal(history.status, 200);
  assert.equal((await history.json()).length, 1);

  const rejected = await fetch(`${base}/execute`, { method:'POST', headers:{'Content-Type':'application/json','X-AAOS-Token':token}, body:JSON.stringify({template:'arbitrary-code'}) });
  assert.equal(rejected.status, 400);
});
