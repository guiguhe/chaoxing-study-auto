import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = process.env.CX_WORK || path.resolve(HERE, '..', 'work');
try { (await import('node:fs')).mkdirSync(WORK, { recursive: true }); } catch {}
// Auto-continue: after runner.mjs exits, re-survey pending counts and start runner again.
// Robust: a failed/empty/stale survey is NOT treated as "all done".
import fs from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
const LOGF = path.join(WORK,'continue.log');
const SURVEY = path.join(WORK,'survey2.json');
const log = (...a) => { const s = `[${new Date().toISOString().slice(11, 19)}] ` + a.join(' '); fs.appendFileSync(LOGF, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// 单实例锁：防止重复启动两个 continue 同时操作
const LOCK = 'D:/DSH/cdp/continue.lock';
try {
  const oldPid = Number(fs.readFileSync(LOCK, 'utf8').trim());
  if (oldPid && oldPid !== process.pid) {
    let alive = false;
    try { process.kill(oldPid, 0); alive = true; } catch { }
    if (alive) { console.log('another continue is alive (pid ' + oldPid + ') -> exit'); process.exit(0); }
  }
} catch { }
fs.writeFileSync(LOCK, String(process.pid));
process.on('exit', () => { try { if (Number(fs.readFileSync(LOCK, 'utf8').trim()) === process.pid) fs.unlinkSync(LOCK); } catch { } });

function runnerCount() {
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command',
      "$c=(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'runner\\.mjs' } | Measure-Object).Count; Write-Output $c"],
      { timeout: 30000 }).toString();
    return Number(out.trim()) || 0;
  } catch { return 1; } // 查询失败时按"还在跑"处理，避免误判导致双 runner
}

let round = 0, prevPend = Infinity, stuck = 0;
while (round < 50) {
  // wait until no runner is alive
  while (runnerCount() > 0) await sleep(20000);
  await sleep(1000);
  if (runnerCount() > 0) continue; // 醒来后再确认一次，避免和刚起的 runner 抢

  const t0 = Date.now();
  try { execFileSync(process.execPath, [path.join(HERE,'survey2.mjs')], { stdio: 'ignore', timeout: 900000 }); }
  catch (e) { log('survey err ' + e.message.slice(0, 120)); }

  let survey = null;
  try { survey = JSON.parse(fs.readFileSync(SURVEY, 'utf8')); } catch { }
  let fresh = false;
  try { fresh = fs.statSync(SURVEY).mtimeMs >= t0 - 2000; } catch { }
  const failed = Array.isArray(survey) ? survey.filter(c => c.fail).map(c => c.name) : ['<unparseable>'];
  if (!Array.isArray(survey) || !survey.length || failed.length || !fresh) {
    log('round', round + 1, ': survey invalid -> retry in 60s (failed: ' + failed.join(',') + ', fresh: ' + fresh + ')');
    await sleep(60000);
    continue;
  }
  round++;
  const pend = survey.reduce((a, c) => a + (c.pendingSum || 0), 0);
  log('round', round, ': total pending =', pend);
  if (pend === 0) { log('ALL TASKS DONE'); break; }

  if (pend >= prevPend) stuck++; else stuck = 0;
  prevPend = pend;
  if (stuck >= 2) { log('no progress for ' + stuck + ' rounds (' + pend + ' pending left) -> stop'); break; }

  const child = spawn(process.execPath, [path.join(HERE,'runner.mjs')], { detached: true, stdio: 'ignore' });
  child.on('error', e => log('spawn err ' + e.message));
  child.unref();
  log('runner restarted pid', child.pid);
  await sleep(5000);
}
log('continue loop exit');
process.exit(0);
