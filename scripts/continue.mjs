import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORK = process.env.CX_WORK || path.resolve(HERE, '..', 'work');
try { (await import('node:fs')).mkdirSync(WORK, { recursive: true }); } catch {}
// Auto-continue: after runner.mjs exits, re-survey pending counts and start runner again.
// Stops when total pending == 0 or after 6 rounds.
import fs from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
const LOGF = path.join(WORK,'continue.log');
const log = (...a) => { const s = `[${new Date().toISOString().slice(11, 19)}] ` + a.join(' '); fs.appendFileSync(LOGF, s + '\n'); console.log(s); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function runnerCount() {
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command',
      "$c=(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'runner\\.mjs' } | Measure-Object).Count; Write-Output $c"],
      { timeout: 30000 }).toString();
    return Number(out.trim()) || 0;
  } catch { return 1; } // 查询失败时按还在跑处理，避免误判导致双 runner
}

for (let round = 1; round <= 6; round++) {
  // wait until runner is not running
  while (runnerCount() > 0) await sleep(20000);
  await sleep(1000);
  if (runnerCount() > 0) continue;
  log('round', round, ': runner not running -> survey');
  try { execFileSync(process.execPath, [path.join(HERE,'survey2.mjs')], { stdio: 'ignore', timeout: 600000 }); } catch (e) { log('survey err ' + e.message.slice(0, 100)); }
  let survey = [];
  try { survey = JSON.parse(fs.readFileSync(path.join(WORK,'survey2.json'), 'utf8')); } catch { }
  const pend = survey.reduce((a, c) => a + (c.pendingSum || 0), 0);
  log('round', round, ': total pending =', pend);
  if (pend === 0) { log('ALL TASKS DONE'); break; }
  const child = spawn(process.execPath, [path.join(HERE,'runner.mjs')], { detached: true, stdio: 'ignore' });
  child.unref();
  log('runner restarted pid', child.pid);
  await sleep(5000);
}
log('continue loop exit');
process.exit(0);
