import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = process.env.CX_WORK || path.resolve(HERE, '..', 'work');
try { (await import('node:fs')).mkdirSync(WORK, { recursive: true }); } catch {}
// Process all pending quiz (work) nodes across courses: fill via heuristic + submit.
import fs from 'node:fs';
const PORT = 9222;
const LOGF = path.join(WORK,'quiz.log');
const log = (...a) => { const s = `[${new Date().toISOString().slice(11, 19)}] ` + a.join(' '); fs.appendFileSync(LOGF, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const census = JSON.parse(fs.readFileSync(path.join(WORK,'census.json'), 'utf8'));
const survey = JSON.parse(fs.readFileSync(path.join(WORK,'survey2.json'), 'utf8'));

class CDP {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.id = 0; this.pending = new Map(); this.ctx = new Map(); }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); p(m); } else if (m.method === 'Runtime.executionContextCreated') { this.ctx.set(m.params.context.id, m.params.context); } else if (m.method === 'Runtime.executionContextDestroyed') { this.ctx.delete(m.params.executionContextId); } else if (m.method === 'Runtime.executionContextsCleared') { this.ctx.clear(); } };
  }
  send(method, params = {}) { return new Promise(res => { const id = ++this.id; this.pending.set(id, res); this.ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); res({ error: { message: 'timeout ' + method } }); } }, 60000); }); }
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.error) throw new Error(JSON.stringify(r.error)); const res = r.result; if (res && res.exceptionDetails) throw new Error('exc:' + (res.exceptionDetails.exception ? res.exceptionDetails.exception.description : res.exceptionDetails.text).slice(0, 200)); return res && res.result ? res.result.value : undefined; }
  async frames() { const r = await this.send('Page.getFrameTree'); const out = []; const walk = f => { if (f.frame) out.push(f.frame); (f.childFrames || []).forEach(walk); }; if (r.result) walk(r.result.frameTree); return out; }
  async ctxOf(fid) { const l = [...this.ctx.values()].filter(x => x.auxData && x.auxData.frameId === fid).sort((a, b) => b.id - a.id); return l.find(x => x.auxData.isDefault) || l[0]; }
  async evalFrameMatch(sub, expr) {
    const f = (await this.frames()).find(x => (x.url || '').includes(sub));
    if (!f) throw new Error('no frame ' + sub);
    const c = await this.ctxOf(f.id); if (!c) throw new Error('no ctx ' + sub);
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, contextId: c.id });
    if (r.result && r.result.exceptionDetails) throw new Error('exc:' + (r.result.exceptionDetails.exception ? r.result.exceptionDetails.exception.description : '').slice(0, 200));
    return r.result && r.result.result ? r.result.result.value : undefined;
  }
}

async function getPage() { const l = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); let p = l.find(x => x.type === 'page' && /chaoxing/.test(x.url)) || l.find(x => x.type === 'page'); if (!p) { const r = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('https://i.chaoxing.com/base')}`, { method: 'PUT' }); p = await r.json(); await sleep(4000); } if (!p || !p.webSocketDebuggerUrl) throw new Error('no page target on :9222'); return p; }
const page = await getPage();
const cdp = new CDP(page.webSocketDebuggerUrl);
await cdp.connect();
await cdp.send('Runtime.enable');

async function waitUntil(fn, ms, every = 800) { const end = Date.now() + ms; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch { } await sleep(every); } return null; }

async function openCourse(c, kid) {
  const mid = `https://mooc1-1.chaoxing.com/mooc-ans/visit/stucoursemiddle?courseid=${c.id}&clazzid=${c.clazzid}&vc=1&cpi=${c.cpi}&ismooc2=1&v=2`;
  await cdp.send('Page.navigate', { url: mid });
  let src = null;
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    try { src = await cdp.eval(`(() => { const f=[...document.querySelectorAll('iframe')].find(x=>(x.src||'').includes('studentcourse')); return f?f.src:null; })()`); } catch { }
    if (!src && i === 4) await cdp.eval(`(() => { const li=[...document.querySelectorAll('li')].find(e=>(e.innerText||'').trim()==='章节'); if(li){li.click(); const sp=li.querySelector('.nav_content'); if(sp) sp.click();} return 1; })()`).catch(() => { });
    if (src) break;
  }
  if (!src) throw new Error('no studentcourse iframe');
  await cdp.send('Page.navigate', { url: src });
  await waitUntil(() => cdp.eval(`document.querySelectorAll('.chapter_item').length > 0 && document.readyState === 'complete'`), 25000);
  await waitUntil(() => cdp.eval(`typeof toOld === 'function'`).catch(() => false), 15000);
  await cdp.eval(`(() => { if (typeof toOld === 'function') { toOld('${c.id}','${kid}','${c.clazzid}',0); return 'called'; } const el=document.getElementById('cur${kid}'); if(el) el.click(); return 'clicked'; })()`);
  await waitUntil(() => cdp.eval(`document.title==='学生学习页面' && document.querySelectorAll('.posCatalog_select').length>0`), 30000);
  await sleep(1500);
}

async function doQuiz(c, kid, text) {
  await cdp.eval(`getTeacherAjax('${c.id}','${c.clazzid}','${kid}')`);
  let ok = await waitUntil(async () => (await cdp.frames()).find(x => /doHomeWorkNew|selectWorkQuestion/.test(x.url || '')), 15000);
  if (!ok) {
    const n = await cdp.eval(`document.querySelectorAll('.prev_ul li').length`).catch(() => 0);
    for (let i = 0; i < n && !ok; i++) {
      await cdp.eval(`(() => { const li=document.querySelectorAll('.prev_ul li')[${i}]; if(li) li.click(); return 1; })()`).catch(() => { });
      await sleep(3000);
      ok = (await cdp.frames()).find(x => /doHomeWorkNew|selectWorkQuestion/.test(x.url || '')) || null;
    }
  }
  if (!ok) ok = await waitUntil(async () => (await cdp.frames()).find(x => /doHomeWorkNew|selectWorkQuestion/.test(x.url || '')), 8000);
  if (!ok) { log(`  ${kid} ${text}: no work frame`); return false; }
  if ((ok.url || '').includes('selectWorkQuestion')) { log(`  ${kid} ${text}: already submitted`); return true; }
  await sleep(1500);
  const sel = await cdp.evalFrameMatch('doHomeWorkNew', `(() => {
    const mus=[...document.querySelectorAll('.TiMu')]; if(!mus.length) return 'no mus';
    const out=[];
    mus.forEach((m,i)=>{
      const lis=[...m.querySelectorAll('li[onclick]')]; const q=lis[0]?lis[0].getAttribute('qtype'):'0';
      let picks;
      if(q==='3'){ picks=[0]; }
      else if(q==='1'){ const ls=lis.map(li=>((li.querySelector('a')||{}).innerText||'').length); const avg=ls.reduce((a,b)=>a+b,0)/Math.max(1,ls.length); picks=ls.map((L,k)=>L>=avg?k:-1).filter(k=>k>=0).slice(0,3); if(!picks.length) picks=[0]; }
      else { const ls=lis.map(li=>((li.querySelector('a')||{}).innerText||'').length); let bi=0,bv=-1; ls.forEach((L,k)=>{if(L>bv){bv=L;bi=k;}}); picks=[bi]; }
      picks.forEach(k=>{ if(lis[k]) lis[k].click(); });
      out.push(q+':'+picks.join(''));
    });
    return 'answered ' + out.length;
  })()`);
  log(`  ${kid} ${text}: ${sel}`);
  const b = await cdp.evalFrameMatch('doHomeWorkNew', `(() => { const b=document.querySelector('.btnSubmit'); if(!b) return 'no btn'; b.click(); return 'clicked'; })()`);
  await sleep(700);
  const cf = await cdp.evalFrameMatch('doHomeWorkNew', `(() => { const a=document.querySelector('#confirmSubWin a.bluebtn'); if(a){ a.click(); return 'confirmed'; } return 'no dlg'; })()`).catch(() => 'gone');
  log(`     submit=${b} confirm=${cf}`);
  const res = await waitUntil(async () => { const f = (await cdp.frames()).find(x => (x.url || '').includes('selectWorkQuestion')); if (!f) return null; try { return await cdp.evalFrameMatch('selectWorkQuestion', `(document.body.innerText||'').replace(/\\s+/g,' ').slice(0,160)`); } catch { return null; } }, 20000);
  log(`     result: ${res}`);
  return true;
}

const filter = process.argv[2] || null;
for (const [cname, rec] of Object.entries(census)) {
  if (filter && !cname.includes(filter)) continue;
  const sc = survey.find(s => s.name === cname); if (!sc) continue;
  const quizKids = Object.entries(rec.nodes).filter(([k, v]) => (v.types || '').split(',').includes('work'));
  if (!quizKids.length) continue;
  log(`== ${cname}: ${quizKids.length} quiz nodes`);
  let opened = false;
  for (const [kid, v] of quizKids) {
    try {
      if (!opened) { await openCourse(sc, kid); opened = true; }
      await doQuiz(sc, kid, v.text);
      await sleep(800);
    } catch (e) { log(`  ERR ${kid}: ${e.message.slice(0, 150)}`); }
  }
}
log('QUIZ RUN DONE');
process.exit(0);
