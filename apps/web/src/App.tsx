import { useMemo, useState } from 'react';
import WorkflowStudio from './WorkflowStudio';
import { Activity, ArrowUpRight, Bot, Check, CircleAlert, Cpu, Database, HardDrive, KeyRound, Link2, LockKeyhole, Play, RefreshCw, ShieldCheck, Sparkles, Workflow, Zap } from 'lucide-react';

const ENGINE = import.meta.env.VITE_ENGINE_URL || 'http://127.0.0.1:4317';
type Status = 'idle'|'connected'|'error';
type Capabilities = { platform:string; architecture:string; nodeVersion:string; logicalCpuCount:number; totalMemoryBytes:number; freeMemoryBytes:number; uptimeSeconds:number; hostname:string; limits:string[] };

function browserProbe() {
  const nav = navigator as Navigator & { deviceMemory?:number; gpu?:unknown };
  return { cores:navigator.hardwareConcurrency ?? null, deviceMemoryGB:nav.deviceMemory ?? null, webGPU:!!nav.gpu, worker:typeof Worker !== 'undefined', wasm:typeof WebAssembly !== 'undefined', secureContext:window.isSecureContext };
}
function fmt(bytes:number) { return `${(bytes/1024**3).toFixed(1)} GB`; }

export default function App() {
  const [token,setToken] = useState(localStorage.getItem('aaos-token') || '');
  const [connecting,setConnecting] = useState(false);
  const [status,setStatus] = useState<Status>('idle');
  const [caps,setCaps] = useState<Capabilities|null>(null);
  const [error,setError] = useState('');
  const [name,setName] = useState('my first automation');
  const [running,setRunning] = useState(false);
  const [result,setResult] = useState<any>(null);
  const [history,setHistory] = useState<any[]>([]);
  const [workflows,setWorkflows] = useState<any[]>([]);
  const [selectedWorkflowId,setSelectedWorkflowId] = useState('');
  const [probe,setProbe] = useState(browserProbe());
  const [view,setView] = useState<'overview'|'builder'>('overview');

  const headers = useMemo(()=>({'Content-Type':'application/json','X-AAOS-Token':token}),[token]);
  async function connect() {
    setError(''); setConnecting(true);
    try {
      const health = await fetch(`${ENGINE}/health`);
      if (!health.ok) throw new Error('Local engine did not respond. Start AAOS Local Engine on your Windows PC, then click Connect again.');
      const paired = await fetch(`${ENGINE}/pair/auto`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({client:'aaos-web'})});
      const pairData = await paired.json();
      if (!paired.ok || !pairData.token) throw new Error(pairData.error || 'Automatic pairing was refused. Check that this AAOS web origin is allowed by your local engine.');
      const activeToken = pairData.token;
      setToken(activeToken); localStorage.setItem('aaos-token',activeToken);
      const [c,h,w] = await Promise.all([
        fetch(`${ENGINE}/capabilities`,{headers:{'X-AAOS-Token':activeToken}}),
        fetch(`${ENGINE}/executions`,{headers:{'X-AAOS-Token':activeToken}}),
        fetch(`${ENGINE}/workflows`,{headers:{'X-AAOS-Token':activeToken}})
      ]);
      if (!c.ok || !h.ok || !w.ok) throw new Error('Could not load local engine data.');
      const workflowList=await w.json();
      setCaps(await c.json()); setHistory(await h.json()); setWorkflows(workflowList); setSelectedWorkflowId(workflowList[0]?.id || ''); setStatus('connected');
    } catch(e:any) { setStatus('error'); setError(e.message || 'Could not connect.'); }
    finally { setConnecting(false); }
  }
  async function refresh() {
    setProbe(browserProbe());
    if (!token) return;
    try {
      const r=await fetch(`${ENGINE}/capabilities`,{headers});
      if(r.ok) setCaps(await r.json());
    } catch {}
  }
  async function execute() {
    setRunning(true); setError(''); setResult(null);
    try {
      const r=await fetch(`${ENGINE}/execute`,{method:'POST',headers,body:JSON.stringify({template:'hello-local',name})});
      const data=await r.json();
      if(!r.ok) throw new Error(data.error || 'Execution failed');
      setResult(data); setHistory(await (await fetch(`${ENGINE}/executions`,{headers})).json());
    } catch(e:any) { setError(e.message || 'Execution failed'); }
    finally { setRunning(false); }
  }

  const connected=status==='connected';
  if (view === 'builder') return <WorkflowStudio initialWorkflowId={selectedWorkflowId} onBack={() => setView('overview')} />;

  return <div className="shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Workflow size={21}/></div><div><b>AAOS</b><small>ADAPTIVE AUTOMATION</small></div></div>
      <div className="workspace"><span className="workspace-dot"/> Personal workspace <span className="chevron">⌄</span></div>
      <div className="nav-label">WORKSPACE</div>
      <button className="nav active" onClick={() => setView('overview')}><Workflow size={17}/> Overview</button>
      <button className="nav" onClick={() => setView('builder')}><Workflow size={17}/> Workflow builder <span className="soon">M2</span></button>
      <a className="nav"><Bot size={17}/> Agent studio <span className="soon">SOON</span></a>
      <a className="nav"><Activity size={17}/> Executions</a>
      <a className="nav"><Database size={17}/> Local data</a>
      <div className="sidebar-bottom"><div className="privacy-icon"><ShieldCheck size={17}/></div><b>Your data stays yours</b><p>Workflows, credentials and execution history stay on this device.</p><span className="local-badge"><span/> LOCAL-FIRST MODE</span></div>
    </aside>
    <main className="main">
      <header className="topbar"><div className="crumb">Workspace <span>/</span> Overview</div><div className="top-right"><span className={`status-pill ${connected?'good':''}`}><i/>{connected?'Local engine connected':'Engine not connected'}</span><div className="avatar">U</div></div></header>
      <section className="content">
        <div className="welcome"><div><div className="eyebrow"><Sparkles size={13}/> YOUR PERSONAL AUTOMATION OS</div><h1>Make your machine<br/><em>work smarter.</em></h1><p>Describe what you want to automate. AAOS checks your capabilities, prepares what is missing, and runs locally.</p></div><div className="hero-art"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="core"><Zap size={34}/></div><span className="orb o1"><Cpu/></span><span className="orb o2"><Database/></span><span className="orb o3"><Bot/></span></div></div>
        <div className="section-heading"><div><h2>Local environment</h2><p>Connect your private engine to begin.</p></div><button className="ghost" onClick={refresh}><RefreshCw size={15}/> Refresh</button></div>
        <div className="aaos-start-card">
          <div className="aaos-start-copy">
            <span className="aaos-start-kicker"><span/> WINDOWS QUICK LAUNCH</span>
            <h3>Start your local engine</h3>
            <p>Download the trusted AAOS launcher. Open the downloaded file to update this project and open the local engine terminal.</p>
            <small>Requires Git for Windows and Node.js 22.16+. The launcher checks port 4317 and will not terminate an existing process.</small>
          </div>
          <a className="aaos-start-button" href="/AAOS-START.bat" download="AAOS-START.bat">
            <span className="aaos-start-light"/> START
          </a>
          <div className="aaos-start-steps"><span>1 · Download</span><span>2 · Open AAOS-START.bat</span><span>3 · Keep engine terminal open</span></div>
        </div>
        <style>{`
          .aaos-start-card{position:relative;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:14px 24px;align-items:center;margin:0 0 26px;padding:22px 24px;border:1px solid rgba(255,72,92,.32);border-radius:16px;background:radial-gradient(ellipse at 88% 45%,rgba(164,23,48,.17),transparent 42%),linear-gradient(120deg,#151a2b,#101321 65%,#1d111d);box-shadow:0 14px 38px rgba(0,0,0,.2),inset 0 1px rgba(255,255,255,.04)}
          .aaos-start-copy{min-width:0}.aaos-start-kicker{display:flex;align-items:center;gap:8px;color:#ff8793;font-size:9px;font-weight:800;letter-spacing:1.6px}.aaos-start-kicker>span{width:7px;height:7px;border-radius:50%;background:#ff4d62;box-shadow:0 0 11px #ff435d;animation:aaos-start-pulse 1.5s infinite}
          .aaos-start-copy h3{margin:8px 0 5px;color:#fff;font-size:17px}.aaos-start-copy p{margin:0;color:#bdc5d6;font-size:11px;line-height:1.55}.aaos-start-copy small{display:block;margin-top:7px;color:#8792a8;font-size:9px;line-height:1.5}
          .aaos-start-button{position:relative;display:flex;align-items:center;justify-content:center;gap:10px;min-width:145px;padding:17px 24px;border:1px solid #ff7b89;border-radius:11px;background:linear-gradient(145deg,#ff5368,#bd1738 72%,#84152f);box-shadow:0 0 10px #ff3d5b88,0 0 28px #ed294955,inset 0 1px #ffffff70;color:white;text-decoration:none;font-size:16px;font-weight:900;letter-spacing:2px;text-shadow:0 1px 4px #64101f;transition:transform .18s,box-shadow .18s}
          .aaos-start-button:hover{transform:translateY(-2px);box-shadow:0 0 15px #ff526c,0 0 38px #ed294988,inset 0 1px #ffffff80}.aaos-start-light{width:8px;height:8px;border-radius:50%;background:#fff;box-shadow:0 0 9px 3px #fff,0 0 18px 5px #ff9eaa}
          .aaos-start-steps{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:8px 20px;padding-top:12px;border-top:1px solid #ffffff12;color:#aeb8ca;font-size:9px}
          @keyframes aaos-start-pulse{50%{opacity:.45;box-shadow:0 0 3px #ff435d}}
          @media(max-width:650px){.aaos-start-card{grid-template-columns:1fr}.aaos-start-button{justify-self:start}.aaos-start-steps{gap:8px 12px}}
        `}</style>
        {!connected ? <div className="connect-card">
          <div className="connect-icon"><Link2 size={20}/></div><div className="connect-copy"><h3>Connect your local engine</h3><p>Connect securely to the AAOS engine running on this computer. No pairing token needs to be copied.</p>
          <div className="connect-form"><button onClick={connect} disabled={connecting} className="connect-primary"><Link2 size={15}/>{connecting?'Connecting…':'Connect engine'}</button><span className="connect-hint">If the engine is stopped, start it on Windows and try again.</span></div>{error&&<div className="error"><CircleAlert size={14}/>{error}</div>}</div>
        </div> : <div className="connected-banner"><div className="success-icon"><Check/></div><div><b>Local engine paired</b><p>Connected securely to {caps?.hostname || 'your device'} · {caps?.platform}/{caps?.architecture}</p></div><button className="ghost" onClick={()=>{setStatus('idle');setCaps(null);}}>Disconnect</button></div>}
        <div className="section-heading"><div><h2>Capability assessment</h2><p>Signals available to the browser and local runtime.</p></div><span className="live-label"><i/> LIVE READOUT</span></div>
        <div className="metric-grid">
          <Metric icon={<Cpu/>} label="Logical CPU cores" value={caps?String(caps.logicalCpuCount):String(probe.cores??'—')} note={caps?'Detected by local engine':'Browser-reported'} />
          <Metric icon={<Activity/>} label="System memory" value={caps?fmt(caps.totalMemoryBytes):(probe.deviceMemoryGB?`~${probe.deviceMemoryGB} GB`:'Restricted')} note={caps?`${fmt(caps.freeMemoryBytes)} currently free`:'Browser signal may be unavailable'} />
          <Metric icon={<HardDrive/>} label="WebGPU" value={probe.webGPU?'Available':'Not detected'} note="Browser GPU interface" />
          <Metric icon={<Database/>} label="Local database" value={connected?'SQLite ready':'Not connected'} note="Stored on this device" />
        </div>
        <div className="section-heading"><div><h2>Build an automation</h2><p>Milestone 1 includes a safe local demo workflow.</p></div><span className="tag">MILESTONE 01</span></div>
        <div className="workflow-picker-card">
          <div><b>Choose a saved workflow</b><p>Open a workflow stored in your local engine, or create a new one in Workflow Builder.</p></div>
          <div className="workflow-picker-controls">
            <select value={selectedWorkflowId} onChange={e=>setSelectedWorkflowId(e.target.value)} disabled={!connected||workflows.length===0}>
              {workflows.length===0?<option value="">No saved workflows yet</option>:workflows.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            <button className="ghost" onClick={()=>setView('builder')} disabled={!connected}>Open workflow builder</button>
          </div>
          {connected&&workflows.length===0&&<small className="workflow-picker-hint">Create and save your first workflow in Workflow Builder.</small>}
        </div>
        <div className="builder-card">
          <div className="builder-top"><div className="builder-symbol"><Workflow/></div><div><b>Try your first local workflow</b><p>This demo reads local runtime capabilities and writes its result to your local execution history.</p></div></div>
          <label>Give this run a name</label><input className="name-input" value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. inventory check"/>
          <div className="workflow-preview"><div className="node"><span className="node-icon trigger"><Play size={14}/></span><div><b>Manual trigger</b><small>Start workflow</small></div></div><div className="connector-line"/><div className="node"><span className="node-icon inspect"><Cpu size={14}/></span><div><b>Read capabilities</b><small>Local runtime</small></div></div><div className="connector-line"/><div className="node"><span className="node-icon done"><Check size={14}/></span><div><b>Save result</b><small>Local SQLite</small></div></div></div>
          <div className="builder-footer"><span><LockKeyhole size={14}/> Executes on your device</span><button className="primary" onClick={execute} disabled={!connected||running}>{running?<><RefreshCw className="spin" size={15}/> Running…</>:<><Play size={15} fill="currentColor"/> Run locally</>}</button></div>
          {!connected&&<div className="hint">Connect your local engine to enable execution.</div>}
          {error&&<div className="error"><CircleAlert size={14}/>{error}</div>}
          {result&&<div className="result"><div className="result-head"><Check size={16}/> Workflow completed <span>{new Date(result.createdAt).toLocaleTimeString()}</span></div><p>{result.result.message}</p><small>Execution ID: {result.id}</small></div>}
        </div>
        <div className="section-heading"><div><h2>Recent local executions</h2><p>History is stored in your local SQLite database.</p></div><span className="count">{history.length} runs</span></div>
        <div className="history-card">{history.length===0?<div className="empty"><Activity size={22}/><b>No executions yet</b><span>Your local workflow runs will appear here.</span></div>:history.slice(0,5).map(item=><div className="history-row" key={item.id}><div className="history-check"><Check size={14}/></div><div className="history-name"><b>{item.workflow}</b><small>{item.id.slice(0,18)}…</small></div><span className="run-success">SUCCESS</span><time>{new Date(item.created_at).toLocaleString()}</time><ArrowUpRight size={15}/></div>)}</div>
        <footer><span>AAOS v0.1.0 · Milestone 1</span><span><ShieldCheck size={13}/> Local-first by design</span></footer>
      </section>
    </main>
  </div>;
}
function Metric({icon,label,value,note}:{icon:any;label:string;value:string;note:string}) { return <div className="metric"><div className="metric-icon">{icon}</div><span>{label}</span><strong>{value}</strong><small>{note}</small></div>; }
