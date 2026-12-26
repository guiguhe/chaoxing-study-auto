import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = process.env.CX_WORK || path.resolve(HERE, '..', 'work');
try { (await import('node:fs')).mkdirSync(WORK, { recursive: true }); } catch {}
// Full census: for each course / pending node / card num -> module type
import fs from 'node:fs';
const PORT = 9222;
const all = JSON.parse(fs.readFileSync(path.join(WORK,'survey2.json'), 'utf8'));
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
let page = list.find(x => x.type === 'page' && /chaoxing/.test(x.url)) || list.find(x => x.type === 'page');
if (!page) { console.log('no page target on :9222'); process.exit(2); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map();
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => { if (pending.has(i)) { pending.delete(i); res({ error: { message: 'timeout ' + method } }); } }, 60000); });
const evalIn = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result && r.result.exceptionDetails) throw new Error('exc'); return r.result && r.result.result ? r.result.result.value : undefined; };

const out = {};
for (const c of all) {
  if (c.fail) continue;
  const nodes = (c.nodes || []).filter(n => n.pending > 0);
  const rec = {};
  for (const n of nodes) {
    const maxN = Math.min(n.pending, 25);
    const expr = `(async () => {
      const types = [];
      for (let k=0;k<${maxN};k++) {
        const p = new URLSearchParams({clazzid:'${c.clazzid}', courseid:'${c.id}', knowledgeid:'${n.kid}', num:String(k), ut:'s', cpi:'${c.cpi}', v:'2025-0424-1038-3', mooc2:'1', isMicroCourse:'false', editorPreview:'0'});
        try { const t = await (await fetch('https://mooc1.chaoxing.com/mooc-ans/knowledge/cards?'+p.toString())).text();
          const m = t.match(/module="([a-zA-Z0-9]+)"/); types.push(m? m[1] : 'none'); } catch(e){ types.push('err'); }
      }
      return types.join(',');
    })()`;
    try { rec[n.kid] = { text: n.text, pending: n.pending, types: await evalIn(expr) }; } catch (e) { rec[n.kid] = { text: n.text, pending: n.pending, types: 'ER' }; }
  }
  out[c.name] = { id: c.id, clazzid: c.clazzid, cpi: c.cpi, nodes: rec };
  const flat = Object.values(rec).flatMap(r => (r.types || '').split(','));
  const cnt = {}; flat.forEach(t => cnt[t] = (cnt[t] || 0) + 1);
  console.log(c.name, JSON.stringify(cnt));
}
fs.writeFileSync(path.join(WORK,'census.json'), JSON.stringify(out, null, 1));
process.exit(0);
