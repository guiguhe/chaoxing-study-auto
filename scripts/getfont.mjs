import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = process.env.CX_WORK || path.resolve(HERE, '..', 'work');
try { (await import('node:fs')).mkdirSync(WORK, { recursive: true }); } catch {}
// dump the cxsecret font from the work page to a ttf file
import fs from 'node:fs';
const port = 9222;
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const t = list.find(x => x.type === 'page' && (x.title || '').includes('学习'));
if (!t) { console.log('no page'); process.exit(1); }
const ws = new WebSocket(t.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map();
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
function send(method, params = {}) { return new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); }); }

// find the target frame url
const ft = await send('Page.getFrameTree');
let target = null;
const walk = f => { if (!target && f.frame.url.includes('doHomeWorkNew')) target = f.frame; (f.childFrames || []).forEach(walk); };
walk(ft.result.frameTree);
console.log('frame', target && target.url);
await send('Runtime.enable');
await new Promise(r => setTimeout(r, 500));
// We need main world context of the frame. Use Page.createIsolatedWorld only gives isolated world without page's styleSheets (styles are shared though: document.styleSheets is accessible in isolated world).
const w = await send('Page.createIsolatedWorld', { frameId: target.id, worldName: 'dsh-font', grantUniveralAccess: true });
const ctxId = w.result.executionContextId;
const expr = `(() => { for (const sh of document.styleSheets) { try { for (const r of sh.cssRules) { if (r.cssText && r.cssText.includes('font-cxsecret')) return r.cssText; } } catch(e){} } return 'none'; })()`;
const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, contextId: ctxId });
const css = r.result.result.value || '';
console.log('css len', css.length);
const m = css.match(/base64,([A-Za-z0-9+/=]+)/);
if (!m) { console.log('no base64', css.slice(0, 200)); process.exit(1); }
fs.writeFileSync(path.join(WORK,'secret.ttf'), Buffer.from(m[1], 'base64'));
console.log('wrote ttf bytes', Buffer.byteLength(m[1], 'base64'));
process.exit(0);
