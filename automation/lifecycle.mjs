// Run lock and run status that survive an interrupted process. Everything here is synchronous so it can run
// from process.on('exit').
import fs from 'node:fs';

export function processAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return error.code === 'EPERM'; }
}

export function lockHolder(lockPath, maxAgeMs = 12 * 60 * 60_000) {
  if (!fs.existsSync(lockPath)) return null;
  const pid = Number(fs.readFileSync(lockPath, 'utf8'));
  const age = Date.now() - fs.statSync(lockPath).mtimeMs;
  if (pid) return processAlive(pid) ? pid : null;
  return age > maxAgeMs ? null : 'unknown';
}

export function acquireLock(lockPath) {
  const holder = lockHolder(lockPath);
  if (holder) throw Object.assign(new Error('Another automation run is still active (pid ' + holder + ')'),
    { name: 'LockedError' });
  fs.rmSync(lockPath, { force: true });
  fs.writeFileSync(lockPath, String(process.pid), { flag: 'wx' });
}

export function releaseLock(lockPath) {
  try {
    if (fs.readFileSync(lockPath, 'utf8') === String(process.pid)) fs.rmSync(lockPath, { force: true });
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

// Returns how many runs were still marked "running" and are now "interrupted".
export function markInterrupted(state, at = new Date().toISOString()) {
  const stale = (state.runs || []).filter((run) => run.status === 'running');
  for (const run of stale) {
    run.status = 'interrupted';
    run.finishedAt = at;
    for (const course of run.courses || []) if (course.status === 'pending') course.status = 'interrupted';
  }
  return stale.length;
}
