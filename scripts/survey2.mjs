import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = process.env.CX_WORK || path.resolve(HERE, '..', 'work');
try { (await import('node:fs')).mkdirSync(WORK, { recursive: true }); } catch {}
// Survey (v2): per course, open studentcourse page directly in the tab, then read its DOM.
import fs from 'node:fs';
const PORT = 9222;
const COURSES_JSON = JSON.parse(fs.readFileSync(path.join(HERE, '..', 'config', 'courses.json'), 'utf8'));
const courses = COURSES_JSON.courses;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getPage() {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  let p = list.find(x => x.type === 'page' && /chaoxing|mooc/.test(x.url)) || list.find(x => x.type === 'page');
  if (!p) {
    const r = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('https://i.chaoxing.com/base')}`, { method: 'PUT' });
    p = await r.json();
    await sleep(4000);
  }
  if (!p || !p.webSocketDebuggerUrl) throw new Error('no page target on :9222 (Edge not started with --remote-debugging-port=9222?)');
  return p;
}
class CDP {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.id = 0; this.pending = new Map(); }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); p(m); } };
    this.ws.onclose = () => { this.closed = true; for (const [id, p] of this.pending) { try { p({ error: { message: 'ws closed' } }); } catch {} } this.pending.clear(); };
  }
  send(method, params = {}) { return new Promise(res => { if (this.closed) return res({ error: { message: 'ws closed' } }); const id = ++this.id; this.pending.set(id, res); this.ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); res({ error: { message: 'timeout ' + method } }); } }, 60000); }); }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.error) throw new Error(JSON.stringify(r.error));
    const res = r.result;
    if (res && res.exceptionDetails) throw new Error(JSON.stringify(res.exceptionDetails).slice(0, 200));
    return res && res.result ? res.result.value : undefined;
  }
}
const page = await getPage();
const cdp = new CDP(page.webSocketDebuggerUrl);
await cdp.connect();

const all = [];
for (const c of courses) {
  try {
    await cdp.send('Page.navigate', { url: `https://mooc1-1.chaoxing.com/mooc-ans/visit/stucoursemiddle?courseid=${c.id}&clazzid=${c.clazzid}&vc=1&cpi=${c.cpi}&ismooc2=1&v=2` });
    let src = null;
    for (let i = 0; i < 30; i++) {
      await sleep(1000);
      try {
        src = await cdp.eval(`(() => { const f = [...document.querySelectorAll('iframe')].find(x => (x.src||'').includes('studentcourse')); return f ? f.src : null; })()`);
        if (!src && i === 4) await cdp.eval(`(() => { const li = [...document.querySelectorAll('li')].find(e => (e.innerText||'').trim() === '章节'); if (li) { li.click(); const sp = li.querySelector('.nav_content'); if (sp) sp.click(); } return 1; })()`);
      } catch { }
      if (src) break;
    }
    if (!src) throw new Error('no studentcourse iframe');
    await cdp.send('Page.navigate', { url: src });
    await sleep(6000);
    let data = null;
    for (let i = 0; i < 15; i++) {
      data = await cdp.eval(`(() => {
        const items = [...document.querySelectorAll('.chapter_item')];
        const nodes = items.map(e => {
          const t = e.getAttribute('title') || '';
          const h = e.querySelector('input.knowledgeJobCount');
          const mm = (e.getAttribute('onclick')||'').match(/toOld\\(\\s*'(\\d+)',\\s*'(\\d+)'/);
          return { kid: mm ? mm[2] : null, text: t + ' ' + ((e.querySelector('.catalog_sbar')||{}).innerText||'').trim(), pending: h ? Number(h.value) : 0 };
        }).filter(Boolean);
        const m = (document.body.innerText.match(/已完成任务点[:：]?\\s*(\\d+)\\s*\\/\\s*(\\d+)/) || []);
        return JSON.stringify({ done: m[1] ? Number(m[1]) : null, total: m[2] ? Number(m[2]) : null, nodes });
      })()`);
      const d = data ? JSON.parse(data) : null;
      if (d && d.nodes && d.nodes.length) break;
      await sleep(1000);
    }
    if (!data) throw new Error('no chapter data (studentcourse page not loaded?)');
    const d = JSON.parse(data);
    const leaves = d.nodes;
    if (!leaves.length) throw new Error('no chapter items (page not loaded / DOM changed / login lost?)');
    const sum = leaves.reduce((a, n) => a + n.pending, 0);
    console.log(`${c.name}: done ${d.done}/${d.total} pendingSum ${sum} nodes ${leaves.length}`);
    all.push({ ...c, done: d.done, total: d.total, pendingSum: sum, nodes: d.nodes });
  } catch (e) { console.log('FAILED', c.name, e.message.slice(0, 120)); all.push({ ...c, fail: true }); }
}
fs.writeFileSync(path.join(WORK,'survey2.json'), JSON.stringify(all, null, 1));
console.log('saved');
process.exit(0);
