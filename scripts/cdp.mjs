import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = process.env.CX_WORK || path.resolve(HERE, '..', 'work');
try { (await import('node:fs')).mkdirSync(WORK, { recursive: true }); } catch {}
// Minimal CDP CLI for Edge on 127.0.0.1:9222
// usage:
//   node cdp.mjs targets
//   node cdp.mjs targets-full
//   node cdp.mjs eval <pageIdOrTitleSubstr> <exprOr@file.js>
//   node cdp.mjs shot <pageIdOrTitleSubstr> <out.png>
//   node cdp.mjs nav <pageIdOrTitleSubstr> <url>
//   node cdp.mjs cookies
//   node cdp.mjs newtab <url>
import fs from 'node:fs';

const PORT = process.env.CDP_PORT || '9222';
const BASE = `http://127.0.0.1:${PORT}`;

async function getTargets() {
  const r = await fetch(`${BASE}/json/list`);
  return await r.json();
}

async function pickTarget(sel, type = 'page') {
  const ts = await getTargets();
  let list = ts.filter(t => t.type === type);
  if (sel === 'any') list = ts;
  let t = list.find(x => x.id === sel);
  if (!t) t = list.find(x => (x.title || '').includes(sel));
  if (!t) t = list.find(x => (x.url || '').includes(sel));
  if (!t) throw new Error('target not found: ' + sel + ' ; available: ' + list.map(x => `[${x.id.slice(0,8)}] ${x.title} | ${x.url}`).join(' ;; '));
  return t;
}

class CDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((res, rej) => {
      this.ws.onopen = res;
      this.ws.onerror = (e) => rej(new Error('ws error ' + (e.message || '')));
    });
    this.ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && this.pending.has(m.id)) {
        const { res, rej } = this.pending.get(m.id);
        this.pending.delete(m.id);
        if (m.error) rej(new Error(JSON.stringify(m.error)));
        else res(m.result);
      } else if (m.method) {
        this.events.push(m);
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); rej(new Error('timeout ' + method)); } }, 120000);
    });
  }
  close() { try { this.ws.close(); } catch { } }
}

async function evalIn(cdp, expr, awaitPromise = true) {
  const r = await cdp.send('Runtime.evaluate', { expression: expr, awaitPromise, returnByValue: true });
  if (r.exceptionDetails) {
    const e = r.exceptionDetails;
    throw new Error('eval exception: ' + (e.exception && (e.exception.description || e.exception.value) || e.text));
  }
  return r.result ? r.result.value : undefined;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'targets') {
    const ts = await getTargets();
    for (const t of ts) if (t.type === 'page' || t.type === 'webview' || t.type === 'iframe') console.log(`[${t.id}] (${t.type}) ${t.title} | ${t.url}`);
    return;
  }
  if (cmd === 'targets-full') {
    console.log(JSON.stringify(await getTargets(), null, 1));
    return;
  }
  if (cmd === 'cookies') {
    const v = await (await fetch(`${BASE}/json/version`)).json();
    const cdp = new CDP(v.webSocketDebuggerUrl);
    await cdp.connect();
    const r = await cdp.send('Storage.getCookies');
    for (const c of r.cookies) console.log([c.domain, c.name, c.path, c.expires, c.httpOnly, c.secure, (c.value || '').slice(0, 60)].join(' | '));
    cdp.close();
    return;
  }
  if (cmd === 'newtab') {
    const v = await (await fetch(`${BASE}/json/version`)).json();
    const cdp = new CDP(v.webSocketDebuggerUrl);
    await cdp.connect();
    const r = await cdp.send('Target.createTarget', { url: rest[0] || 'about:blank' });
    console.log(r.targetId);
    cdp.close();
    return;
  }
  if (cmd === 'eval') {
    const [sel, ...exprParts] = rest;
    let expr = exprParts.join(' ');
    if (expr.startsWith('@')) expr = fs.readFileSync(expr.slice(1), 'utf8');
    const t = await pickTarget(sel);
    const cdp = new CDP(t.webSocketDebuggerUrl);
    await cdp.connect();
    const v = await evalIn(cdp, expr);
    if (v === undefined) console.log('undefined');
    else if (typeof v === 'string') console.log(v);
    else console.log(JSON.stringify(v, null, 1));
    cdp.close();
    return;
  }
  if (cmd === 'frames') {
    const [sel] = rest;
    const t = await pickTarget(sel);
    const cdp = new CDP(t.webSocketDebuggerUrl);
    await cdp.connect();
    const ft = await cdp.send('Page.getFrameTree');
    const walk = (f, d) => { console.log(' '.repeat(d) + `[${f.frame.id}] ${f.frame.name} | ${f.frame.url.slice(0, 200)}`); (f.childFrames || []).forEach(c => walk(c, d + 2)); };
    walk(ft.frameTree, 0);
    cdp.close();
    return;
  }
  if (cmd === 'evalf') {
    const [sel, sub, ...exprParts] = rest;
    let expr = exprParts.join(' ');
    if (expr.startsWith('@')) expr = fs.readFileSync(expr.slice(1), 'utf8');
    const t = await pickTarget(sel);
    const cdp = new CDP(t.webSocketDebuggerUrl);
    await cdp.connect();
    const ft = await cdp.send('Page.getFrameTree');
    let found = null;
    const walk = (f) => { if (!found && (f.frame.url.includes(sub) || f.frame.id === sub || f.frame.name === sub)) found = f.frame; (f.childFrames || []).forEach(walk); };
    walk(ft.frameTree);
    if (!found) throw new Error('frame not found: ' + sub);
    const w = await cdp.send('Page.createIsolatedWorld', { frameId: found.id, worldName: 'dsh', grantUniveralAccess: true });
    const r = await cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, contextId: w.executionContextId });
    if (r.exceptionDetails) {
      const e = r.exceptionDetails;
      console.log('EXC ' + (e.exception && (e.exception.description || e.exception.value) || e.text));
    } else if (r.result && r.result.value !== undefined) console.log(typeof r.result.value === 'string' ? r.result.value : JSON.stringify(r.result.value, null, 1));
    cdp.close();
    return;
  }
  if (cmd === 'evalm') {
    const [sel, sub, ...exprParts] = rest;
    let expr = exprParts.join(' ');
    if (expr.startsWith('@')) expr = fs.readFileSync(expr.slice(1), 'utf8');
    const t = await pickTarget(sel);
    const cdp = new CDP(t.webSocketDebuggerUrl);
    await cdp.connect();
    const ft = await cdp.send('Page.getFrameTree');
    let found = null;
    const walk = (f) => { if (!found && (f.frame.url.includes(sub) || f.frame.id === sub || f.frame.name === sub)) found = f.frame; (f.childFrames || []).forEach(walk); };
    walk(ft.frameTree);
    if (!found) throw new Error('frame not found: ' + sub);
    await cdp.send('Runtime.enable');
    await new Promise(r => setTimeout(r, 600));
    const created = cdp.events.filter(e => e.method === 'Runtime.executionContextCreated');
    let ctx = created.find(e => e.params.context.auxData && e.params.context.auxData.frameId === found.id && e.params.context.auxData.isDefault);
    if (!ctx) ctx = created.find(e => e.params.context.auxData && e.params.context.auxData.frameId === found.id);
    if (!ctx) throw new Error('no main-world context for frame; got ' + created.length + ' contexts');
    const r = await cdp.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, contextId: ctx.params.context.id });
    if (r.exceptionDetails) {
      const e = r.exceptionDetails;
      console.log('EXC ' + (e.exception && (e.exception.description || e.exception.value) || e.text));
    } else if (r.result && r.result.value !== undefined) console.log(typeof r.result.value === 'string' ? r.result.value : JSON.stringify(r.result.value, null, 1));
    cdp.close();
    return;
  }
  if (cmd === 'nav') {
    const [sel, url] = rest;
    const t = await pickTarget(sel);
    const cdp = new CDP(t.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.navigate', { url });
    console.log('navigated');
    cdp.close();
    return;
  }
  if (cmd === 'shot') {
    const [sel, out] = rest;
    const t = await pickTarget(sel);
    const cdp = new CDP(t.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.bringToFront').catch(() => { });
    const r = await cdp.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(out, Buffer.from(r.data, 'base64'));
    console.log('saved', out);
    cdp.close();
    return;
  }
  if (cmd === 'front') {
    const [sel] = rest;
    const t = await pickTarget(sel);
    const cdp = new CDP(t.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.bringToFront').catch(e => console.log('bringToFront err', e.message));
    console.log('ok');
    cdp.close();
    return;
  }
  console.log('unknown cmd');
}
main().then(async () => { await new Promise(r => setTimeout(r, 400)); process.exit(0); }).catch(e => { console.error('ERR', e.message); process.exit(1); });
