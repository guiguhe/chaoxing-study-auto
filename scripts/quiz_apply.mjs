import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = process.env.CX_WORK || path.resolve(HERE, '..', 'work');
try { (await import('node:fs')).mkdirSync(WORK, { recursive: true }); } catch {}
// Answer the currently loaded quiz (doHomeWorkNew frame) and submit.
import fs from 'node:fs';
const PORT = 9222;
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const t = list.find(x => x.type === 'page' && /chaoxing/.test(x.url));
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map(); let ctxs = new Map();
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); p(m); } else if (m.method === 'Runtime.executionContextCreated') ctxs.set(m.params.context.id, m.params.context); else if (m.method === 'Runtime.executionContextDestroyed') ctxs.delete(m.params.executionContextId); else if (m.method === 'Runtime.executionContextsCleared') ctxs.clear(); };
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ev = async (expr, contextId) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, contextId }); if (r.result && r.result.exceptionDetails) return { exc: (r.result.exceptionDetails.exception ? r.result.exceptionDetails.exception.description : r.result.exceptionDetails.text).slice(0, 200) }; return r.result && r.result.result ? r.result.result.value : undefined; };

await send('Runtime.enable');
await sleep(500);
// find frame id by url
const ft = await send('Page.getFrameTree');
let fid = null;
const walk = f => { if (!fid && f.frame && /doHomeWorkNew|selectWorkQuestion/.test(f.frame.url)) fid = f.frame.id; (f.childFrames || []).forEach(walk); };
walk(ft.result.frameTree);
if (!fid) { console.log('no work frame'); process.exit(1); }
const c = [...ctxs.values()].filter(x => x.auxData && x.auxData.frameId === fid).sort((a, b) => b.id - a.id)[0];
if (!c) { console.log('no ctx'); process.exit(1); }
const ctxId = c.id;

// 1. check if already answered / state
let st = await ev(`JSON.stringify({mus: document.querySelectorAll('.TiMu').length, hasSubmit: !!document.querySelector('.btnSubmit'), text:(document.body.innerText||'').slice(0,80)})`, ctxId);
console.log('state', st);

// 2. select answers
const sel = await ev(`(() => {
  const mus=[...document.querySelectorAll('.TiMu')];
  const out=[];
  mus.forEach((m,i)=>{
    const lis=[...m.querySelectorAll('li[onclick]')];
    const q=lis[0]? lis[0].getAttribute('qtype'):'0';
    let picks;
    if(q==='3'){ picks=[0]; }               // 判断: 对
    else if(q==='1'){ const ls=lis.map(li=>((li.querySelector('a')||{}).innerText||'').length); const avg=ls.reduce((a,b)=>a+b,0)/Math.max(1,ls.length); picks=ls.map((L,k)=>L>=avg?k:-1).filter(k=>k>=0).slice(0,3); if(!picks.length) picks=[0]; }
    else { const ls=lis.map(li=>((li.querySelector('a')||{}).innerText||'').length); let bi=0,bv=-1; ls.forEach((L,k)=>{if(L>bv){bv=L;bi=k;}}); picks=[bi]; }
    picks.forEach(k=>{ if(lis[k]) lis[k].click(); });
    out.push(q+':'+picks.join(''));
  });
  return out.join(' ');
})()`, ctxId);
console.log('selected', sel);

// 3. submit
let r1 = await ev(`(() => { const b=document.querySelector('.btnSubmit'); if(!b) return 'no btn'; b.click(); return 'clicked'; })()`, ctxId);
console.log('submit click', r1);
await sleep(800);
let r2 = await ev(`(() => { const d=document.querySelector('#confirmSubWin'); const a=document.querySelector('#confirmSubWin a.bluebtn'); if(!d) return 'no dlg'; if(a){a.click(); return 'confirmed';} return 'no confirm btn'; })()`, ctxId);
console.log('confirm', r2);
await sleep(2500);
let r3 = await ev(`(document.body.innerText||'').replace(/\\s+/g,' ').slice(0,300)`, ctxId);
console.log('after', r3);
await sleep(3000);
let r4 = await ev(`(() => { try { return location.href.slice(0,120) + ' | ' + (document.body.innerText||'').replace(/\\s+/g,' ').slice(0,200); } catch(e){ return 'nav'; } })()`, ctxId).catch(e => 'ctx gone');
console.log('final', r4);
process.exit(0);
