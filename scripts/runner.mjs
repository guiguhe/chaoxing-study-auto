import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = process.env.CX_WORK || path.resolve(HERE, '..', 'work');
try { (await import('node:fs')).mkdirSync(WORK, { recursive: true }); } catch {}
﻿// Chaoxing task runner: docs (finishJob) + videos (play at 2x). Quizzes skipped (logged).
// Run:  node D:/DSH/cdp/runner.mjs [courseNameFilter]
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
function ensureForeground() {
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-Command',
      "$p = Get-Process msedge | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; if ($p) { $ws = New-Object -ComObject WScript.Shell; $ws.AppActivate($p.Id) | Out-Null }"],
      { timeout: 20000, stdio: 'ignore' });
  } catch { }
}
const PORT = 9222;
const LOG = path.join(WORK,'runner.log');
const log = (...a) => { const s = `[${new Date().toISOString().slice(11, 19)}] ` + a.join(' '); fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// 单实例锁：防止重复启动两个 runner 同时操作
const LOCK = path.join(WORK,'runner.lock');
try {
  const oldPid = Number(fs.readFileSync(LOCK, 'utf8').trim());
  if (oldPid && oldPid !== process.pid) {
    let alive = false;
    try { process.kill(oldPid, 0); alive = true; } catch { }
    if (alive) { console.log('another runner is alive (pid ' + oldPid + ') -> exit'); process.exit(0); }
  }
} catch { }
fs.writeFileSync(LOCK, String(process.pid));
process.on('exit', () => { try { if (Number(fs.readFileSync(LOCK, 'utf8').trim()) === process.pid) fs.unlinkSync(LOCK); } catch { } });

class CDP {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.id = 0; this.pending = new Map(); this.events = []; this.ctx = new Map(); }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); p(m); } else if (m.method) {
      this.events.push(m); if (this.events.length > 2000) this.events.splice(0, 1000);
      if (m.method === 'Runtime.executionContextCreated') { this.ctx.set(m.params.context.id, m.params.context); }
      else if (m.method === 'Runtime.executionContextDestroyed') { this.ctx.delete(m.params.executionContextId); }
      else if (m.method === 'Runtime.executionContextsCleared') { this.ctx.clear(); }
    } };
    this.ws.onclose = () => { this.closed = true; for (const [id, p] of this.pending) { try { p({ error: { message: 'ws closed' } }); } catch {} } this.pending.clear(); };
  }
  send(method, params = {}) { return new Promise(res => { if (this.closed) return res({ error: { message: 'ws closed' } }); const id = ++this.id; this.pending.set(id, res); this.ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); res({ error: { message: 'timeout ' + method } }); } }, 60000); }); }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.error) throw new Error(JSON.stringify(r.error));
    const res = r.result;
    if (res && res.exceptionDetails) throw new Error('exc:' + (res.exceptionDetails.exception ? res.exceptionDetails.exception.description : res.exceptionDetails.text).slice(0, 200));
    return res && res.result ? res.result.value : undefined;
  }
  async frameTree() { const r = await this.send('Page.getFrameTree'); return r.result ? r.result.frameTree : null; }
  async findFrame(sub) {
    const ft = await this.frameTree(); let found = null;
    const walk = f => { if (!found && f.frame && (f.frame.url || '').includes(sub)) found = f.frame; (f.childFrames || []).forEach(walk); };
    if (ft) walk(ft);
    return found ? found.id : null;
  }
  async evalFrame(sub, expr) {
    const fid = await this.findFrame(sub);
    if (!fid) throw new Error('frame not found ' + sub);
    await this.send('Runtime.enable');
    await sleep(250);
    let cands = [];
    for (const c of this.ctx.values()) if (c.auxData && c.auxData.frameId === fid) cands.push(c);
    cands.sort((a, b) => b.id - a.id);
    const ctx = { params: { context: cands.find(c => c.auxData.isDefault) || cands[0] } };
    if (!ctx.params.context) throw new Error('no ctx for ' + sub);
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, contextId: ctx.params.context.id });
    if (r.result && r.result.exceptionDetails) throw new Error('exc:' + (r.result.exceptionDetails.exception ? r.result.exceptionDetails.exception.description : '').slice(0, 200));
    return r.result && r.result.result ? r.result.result.value : undefined;
  }
  async evalFid(fid, expr) {
    await this.send('Runtime.enable');
    await sleep(200);
    let cands = [];
    for (const c of this.ctx.values()) if (c.auxData && c.auxData.frameId === fid) cands.push(c);
    cands.sort((a, b) => b.id - a.id);
    const context = cands.find(c => c.auxData.isDefault) || cands[0];
    if (!context) throw new Error('no ctx for fid ' + fid);
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, contextId: context.id });
    if (r.result && r.result.exceptionDetails) throw new Error('exc:' + (r.result.exceptionDetails.exception ? r.result.exceptionDetails.exception.description : '').slice(0, 200));
    return r.result && r.result.result ? r.result.result.value : undefined;
  }
  async navigate(url) { await this.send('Page.navigate', { url }); }
}

async function getPageTarget() {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  let t = list.find(x => x.type === 'page' && /studentstudy|studentcourse|stucoursemiddle|knowledge\/cards/.test(x.url))
    || list.find(x => x.type === 'page' && /chaoxing/.test(x.url))
    || list.find(x => x.type === 'page');
  if (!t) {
    const r = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('https://i.chaoxing.com/base')}`, { method: 'PUT' });
    t = await r.json();
    if (!t || !t.webSocketDebuggerUrl) throw new Error('no page target on :9222 (Edge not started with --remote-debugging-port=9222?)');
    await new Promise(r => setTimeout(r, 4000));
  }
  return t;
}

const census = JSON.parse(fs.readFileSync(path.join(WORK,'census.json'), 'utf8'));
const survey = JSON.parse(fs.readFileSync(path.join(WORK,'survey2.json'), 'utf8'));
const courseFilter = process.argv[2] || null;

const t = await getPageTarget();
const cdp = new CDP(t.webSocketDebuggerUrl);
await cdp.connect();

async function waitFor(fn, timeoutMs, every = 1000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) { } await sleep(every); }
  return null;
}

async function openCourse(course, kid) {
  // go to middle page -> click 章节 -> studentcourse page -> toOld(kid) -> studentstudy
  const mid = `https://mooc1-1.chaoxing.com/mooc-ans/visit/stucoursemiddle?courseid=${course.id}&clazzid=${course.clazzid}&vc=1&cpi=${course.cpi}&ismooc2=1&v=2`;
  await cdp.navigate(mid);
  await sleep(1500);
  try {
    const href = await cdp.eval('location.href');
    if (/passport|\/login/i.test(String(href))) throw new Error('LOGIN_LOST ' + String(href).slice(0, 120));
  } catch (e) { if (String(e.message).startsWith('LOGIN_LOST')) throw e; }
  let src = null;
  for (let i = 0; i < 30; i++) {
    await sleep(1000);
    try { src = await cdp.eval(`(() => { const f=[...document.querySelectorAll('iframe')].find(x=>(x.src||'').includes('studentcourse')); return f?f.src:null; })()`); } catch { }
    if (!src && i === 4) await cdp.eval(`(() => { const li=[...document.querySelectorAll('li')].find(e=>(e.innerText||'').trim()==='章节'); if(li){li.click(); const sp=li.querySelector('.nav_content'); if(sp) sp.click();} return 1; })()`).catch(() => { });
    if (src) break;
  }
  if (!src) throw new Error('no studentcourse src');
  await cdp.navigate(src);
  await waitFor(() => cdp.eval(`document.querySelectorAll('.chapter_item').length > 0 && document.readyState === 'complete'`), 25000);
  await waitFor(() => cdp.eval(`typeof toOld === 'function'`).catch(() => false), 15000);
  const ok = await cdp.eval(`(() => { try { if (typeof toOld === 'function') { toOld('${course.id}', '${kid}', '${course.clazzid}', 0); return 'called'; } const el = document.getElementById('cur${kid}'); if (el) { el.click(); return 'clicked-chapter'; } return 'no toOld'; } catch(e){ return 'err '+e.message; } })()`);
  log('  openCourse toOld:', ok);
  const loaded = await waitFor(() => cdp.eval(`document.title === '学生学习页面' && document.querySelectorAll('.posCatalog_select').length > 0`), 30000);
  if (!loaded) throw new Error('studentstudy not loaded');
  await sleep(1500);
}

async function readSidebarPending() {
  const cnt = await cdp.eval(`document.querySelectorAll('.posCatalog_select').length`).catch(() => 0);
  if (!cnt) throw new Error('sidebar empty: ' + (await cdp.eval(`location.href.slice(0,100)`).catch(() => '?')));
  return await cdp.eval(`(() => {
    const out = {};
    document.querySelectorAll('.posCatalog_select').forEach(div => {
      const name = div.querySelector('.posCatalog_name'); if (!name) return;
      const li = div.parentElement; const h = li.querySelector('input.jobUnfinishCount');
      const m = (name.getAttribute('onclick')||'').match(/getTeacherAjax\\(\\s*'(\\d+)'\\s*,\\s*'(\\d+)'\\s*,\\s*'(\\d+)'\\s*\\)/);
      if (m) out[m[3]] = h ? Number(h.value) : 0;
    });
    return JSON.stringify(out);
  })()`).then(s => JSON.parse(s));
}

async function processNode(course, kid, text) {
  // open node
  await cdp.eval(`getTeacherAjax('${course.id}','${course.clazzid}','${kid}')`);
  const ready = await waitFor(async () => { const src = await cdp.eval(`(() => { const f=document.querySelector('#iframe'); return f?f.src:''; })()`); return src && src.includes(kid); }, 25000);
  if (!ready) { log(`  node ${kid} content not loaded`); return; }
  await sleep(2500);
  // tabs
  const tabs = await cdp.eval(`(() => { const lis=[...document.querySelectorAll('.prev_ul li')]; return JSON.stringify(lis.map(li => (li.getAttribute('onclick')||''))); })()`);
  let onclicks = [];
  try { onclicks = JSON.parse(tabs); } catch { }
  const n = onclicks.length || 1;
  log(`  node ${kid} ${text} tabs=${n}`);
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      await cdp.eval(`(() => { const li=document.querySelectorAll('.prev_ul li')[${i}]; if(li) li.click(); return 1; })()`);
      await sleep(2500);
      const ok = await waitFor(async () => { try { const s = await cdp.eval(`(() => { const f=document.querySelector('#iframe'); return f&&f.src?f.src:''; })()`); return s && s.includes(kid); } catch { return false; } }, 15000);
    }
    await handleCard(course, kid, i);
  }
}

function fmtTime(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + 'm' + (s % 60) + 's'; }

async function evalCard(expr) { return await cdp.evalFrame('knowledge/cards', expr); }

async function handleModule(ai, type, label) {
  // 通过 cards 帧主世界的 iframe.contentWindow 直接操作第 ai 个附件窗口（同源）
  const win = `document.querySelectorAll('.ans-attach-ct')[${ai}].querySelector('iframe').contentWindow`;
  // 静音：把该附件窗口里的 video/audio 和 videojs player 静音（只影响这个附件窗口）
  try { await evalCard(`(() => { try { const w=${win}; w.document.querySelectorAll('video,audio').forEach(m=>{ try{ m.muted = true; }catch(e){} }); if (w.videojs && w.videojs.getPlayers) { const ps=w.videojs.getPlayers(); for (const k in ps) { try { ps[k].muted(true); } catch(e){} } } return 1; } catch(e){ return 0; } })()`); } catch { }
  if (type === 'video') {
    let info = null;
    for (let a = 0; a < 15; a++) {
      try {
        info = await evalCard(`(() => { try { const w=${win}; const ps=w.videojs.getPlayers(); const k=Object.keys(ps)[0]; const p=ps[k]; if(!p) return JSON.stringify({err:'no player'}); try{p.muted(true);}catch(e){} p.playbackRate(2); p.play(); return JSON.stringify({started:true,dur:p.duration(),t:p.currentTime(),rate:p.playbackRate()}); } catch(e){ return JSON.stringify({err:e.message}); } })()`);
      } catch (e) { log('     video err ' + e.message); }
      if (info && String(info).includes('"started":true')) break;
      await sleep(2000);
    }
    log('     video start: ' + JSON.stringify(info));
    const t0 = Date.now();
    let lastT = -1; let stall = 0; let iter = 0; let allow2x = true;
    while (true) {
      await sleep(10000);
      iter++;
      let st;
      try {
        st = JSON.parse(await evalCard(`(() => { try { const w=${win}; const ps=w.videojs.getPlayers(); const k=Object.keys(ps)[0]; const p=ps[k]; try{p.muted(true);}catch(e){} return JSON.stringify({t:p.currentTime(), d:p.duration(), paused:p.paused(), rate:p.playbackRate(), ended:p.ended()}); } catch(e){ return JSON.stringify({err:e.message}); } })()`));
      } catch (e) { log('     poll err ' + e.message); break; }
      if (st.err) { log('     video error ' + JSON.stringify(st)); break; }
      if (st.rate !== undefined && st.rate < 1.5) allow2x = false;
      const el = Math.round((Date.now() - t0) / 1000);
      if (lastT >= 0 && Math.abs(st.t - lastT) < 1) stall++; else stall = 0;
      lastT = st.t;
      if (stall >= 3) {
        log('     video stalled -> nudge');
        try { await evalCard(`(() => { const w=${win}; const ps=w.videojs.getPlayers(); const p=ps[Object.keys(ps)[0]]; try { p.currentTime(p.currentTime() + 0.5); } catch(e) {} try { ${allow2x ? 'p.playbackRate(2);' : ''} p.play(); } catch(e) {} return 1; })()`); } catch { }
        stall = 0;
      }
      const dur = st.d || 0;
      if (st.ended || (dur > 0 && st.t >= dur - 1)) { log(`     video done t=${Math.round(st.t)}/${Math.round(dur)} elapsed=${fmtTime(el)}`); break; }
      if (dur === 0 && el > 120) { log('     no duration after 120s, skip'); break; }
      if (el > 60) log(`     playing ${Math.round(st.t)}/${Math.round(dur || 0)} rate=${st.rate} paused=${st.paused}`);
      if (dur > 0 && el > (dur / 1.5) + 180) { log('     video timeout guard'); break; }
      if (st.paused && !st.ended) {
        try { await evalCard(`(() => { const w=${win}; const p=w.videojs.getPlayers()[Object.keys(w.videojs.getPlayers())[0]]; p.muted(true); ${allow2x ? 'p.playbackRate(2);' : ''} p.play(); return 1; })()`); } catch { }
      }
    }
    await sleep(2000);
    return;
  }
  if (type === 'work') { log('     work/quiz pending -> skip'); return; }
  try {
    const r = await evalCard(`(() => { try { const w=${win}; if (typeof w.finishJob === 'function') { w.finishJob(); return 'finishJob called'; } if (typeof w.ed_complete === 'function') { w.ed_complete(); return 'ed_complete called'; } return 'no finishJob'; } catch(e){ return 'err ' + e.message; } })()`);
    log('     doc: ' + r);
  } catch (e) { log('     doc err ' + e.message); }
  await sleep(1500);
}

async function handleCard(course, kid, idx) {
  await sleep(1200);
  // 一个卡（tab）里可能有多个任务点：多个视频/文档 iframe，必须逐个处理
  let atts = null;
  for (let a = 0; a < 12 && !(atts && atts.length); a++) {
    try {
      const s = await evalCard(`(() => { try { const sc=document.scrollingElement||document.documentElement; window.scrollTo(0, sc.scrollHeight); } catch(e){} return JSON.stringify([...document.querySelectorAll('.ans-attach-ct')].map((c,i)=>({i, fin:c.classList.contains('ans-job-finished'), src:(c.querySelector('iframe')||{}).src||''}))); })()`);
      atts = JSON.parse(s || 'null');
    } catch (e) { log('    attlist err ' + e.message.slice(0, 80)); }
    if (!(atts && atts.length)) await sleep(1000);
  }
  if (!atts || !atts.length) { log(`    card#${idx} no attachment found`); return; }
  log(`    card#${idx} attachments=${atts.length} (unfinished ${atts.filter(a => !a.fin).length})`);
  for (const att of atts) {
    const m = (att.src || '').match(/\/modules\/([a-z0-9]+)\/index\.html/);
    const type = m ? m[1] : 'none';
    const label = `card#${idx}.${att.i}`;
    if (att.fin) { log(`    ${label} (${type}) already finished -> skip`); continue; }
    if (type === 'none') { log(`    ${label} no module`); continue; }
    log(`    ${label} type=${type}`);
    await handleModule(att.i, type, label);
  }
}

// main loop
const names = Object.keys(census).filter(n => !courseFilter || n.includes(courseFilter));
for (const name of names) {
  const c = census[name]; const sc = survey.find(s => s.name === name);
  if (!sc) { log('no survey record ' + name); continue; }
  // build ordered pending node list from survey snapshot
  const pendingNodes = (sc.nodes || []).filter(n => n.pending > 0);
  if (!pendingNodes.length) { log(`== ${name}: no pending nodes`); continue; }
  log(`== ${name}: ${pendingNodes.length} pending nodes`);
  let first = true;
  for (const n of pendingNodes) {
    try {
      if (first) { await openCourse(sc, n.kid); first = false; }
      // re-check pending from live sidebar (self-heal if the tab lost its course page)
      let sb;
      try { sb = await readSidebarPending(); } catch (e) {
        log(`  sidebar err -> reopen course: ${e.message.slice(0, 80)}`);
        await openCourse(sc, n.kid);
        sb = await readSidebarPending();
      }
      if (!(n.kid in sb)) { log(`  kid not in sidebar -> reopen ${n.kid}`); await openCourse(sc, n.kid); sb = await readSidebarPending(); }
      if (!(n.kid in sb) || sb[n.kid] === 0) { log(`  skip ${n.kid} (sidebar says done)`); continue; }
      await processNode(sc, n.kid, n.text);
      await sleep(1000);
    } catch (e) { log(`  ERR node ${n.kid}: ${e.message.slice(0, 160)}`); }
  }
  log(`== ${name}: queue done`);
}
log('ALL DONE');
process.exit(0);
