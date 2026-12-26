import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = process.env.CX_WORK || path.resolve(HERE, '..', 'work');
try { (await import('node:fs')).mkdirSync(WORK, { recursive: true }); } catch {}
// Screenshot the quiz iframe content (full height) -> D:/DSH/cdp/quiz_full.png
import fs from 'node:fs';
const PORT = 9222;
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const t = list.find(x => x.type === 'page' && /chaoxing/.test(x.url));
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map();
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true }); return r.result && r.result.result ? r.result.result.value : undefined; };

const rectJson = await ev(`(() => { const f=document.querySelector('#iframe'); if(!f) return 'null'; const r=f.getBoundingClientRect(); return JSON.stringify({x: Math.max(0, Math.round(r.left)), y: Math.max(0, Math.round(r.top)), w: Math.round(r.width), h: Math.round(r.height), sh: document.documentElement.scrollHeight}); })()`);
const rect = JSON.parse(rectJson);
console.log('rect', rect);
const clip = { x: rect.x, y: rect.y, width: rect.w, height: rect.h, scale: 1 };
const r = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true });
if (!r.result || !r.result.data) { console.log('shot fail', JSON.stringify(r).slice(0, 200)); process.exit(1); }
fs.writeFileSync(path.join(WORK,'quiz_full.png'), Buffer.from(r.result.data, 'base64'));
console.log('saved', fs.statSync(path.join(WORK,'quiz_full.png')).size);
process.exit(0);
