import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createGate, monitorPlayback } from '../player.mjs';
import { acquireLock, lockHolder, markInterrupted, releaseLock } from '../lifecycle.mjs';

// A fake clock and a scripted player.
function monitor(times, extra = {}) {
  let clock = 0;
  const calls = { reloads: 0, stalls: [] };
  const result = monitorPlayback({
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    sample: async () => times(calls, clock),
    reload: async () => { calls.reloads++; },
    onStall: (stall) => calls.stalls.push(stall),
    ...extra
  });
  return { result, calls };
}

test('a stalled lesson is reloaded and resumes', async () => {
  let position = 10;
  const run = monitor((calls) => {
    if (calls.reloads) position += 10;
    return { currentTime: position, duration: 60, ended: position >= 60 };
  });
  assert.equal(await run.result, 'ended');
  assert.equal(run.calls.reloads, 1);
  assert.equal(run.calls.stalls[0].player.currentTime, 10);
});

test('a lesson that never advances fails after bounded reloads', async () => {
  for (const player of [{ currentTime: 0, duration: null, ended: false }, null]) {
    const run = monitor(() => player);
    await assert.rejects(run.result, { name: 'StallError' });
    assert.equal(run.calls.reloads, 2);
  }
});

test('a player frozen at the very end is left to the Viewed marker check', async () => {
  const run = monitor(() => ({ currentTime: 105.8, duration: 106, ended: false }));
  assert.equal(await run.result, 'near_end');
});

test('the gate limits parallel lessons and can only be lowered to one', async () => {
  const gate = createGate(2);
  let active = 0;
  const peaks = [];
  const job = () => gate.run(async () => {
    peaks.push(++active);
    await new Promise((resolve) => setTimeout(resolve, 5));
    active--;
  });
  await Promise.all([job(), job(), job(), job()]);
  assert.equal(Math.max(...peaks), 2);
  assert.ok(gate.lower());
  assert.ok(!gate.lower());
  peaks.length = 0;
  await Promise.all([job(), job(), job()]);
  assert.deepEqual(peaks, [1, 1, 1]);
});

test('lock and status recover after exit and after a hard kill', () => {
  const lock = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hiec-lock-')), 'run.lock');
  const child = (code) => spawnSync(process.execPath, ['--input-type=module', '-e',
    "import { acquireLock, releaseLock } from " + JSON.stringify(new URL('../lifecycle.mjs', import.meta.url).href) +
    "; const lock = process.argv[1]; acquireLock(lock); " + code, lock]);
  assert.equal(child("process.on('exit', () => releaseLock(lock)); process.exit(1);").status, 1);
  assert.ok(!fs.existsSync(lock));
  child("process.kill(process.pid, 'SIGKILL');");
  assert.ok(fs.existsSync(lock));
  assert.equal(lockHolder(lock), null);
  acquireLock(lock);
  assert.throws(() => acquireLock(lock), { name: 'LockedError' });
  releaseLock(lock);
  assert.ok(!fs.existsSync(lock));

  fs.writeFileSync(lock, String(process.pid));
  fs.utimesSync(lock, new Date(0), new Date(0));
  assert.equal(lockHolder(lock, 1), process.pid);
  assert.throws(() => acquireLock(lock), { name: 'LockedError' });
  releaseLock(lock);
  assert.ok(!fs.existsSync(lock));

  const state = { runs: [{ status: 'running', courses: [{ status: 'pending' }, { status: 'videos_viewed' }] }] };
  assert.equal(markInterrupted(state, 'now'), 1);
  assert.deepEqual(state.runs[0], { status: 'interrupted', finishedAt: 'now',
    courses: [{ status: 'interrupted' }, { status: 'videos_viewed' }] });
});
