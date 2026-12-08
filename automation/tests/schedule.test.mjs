import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { isKnownPartial, isTrailer, lessonSeconds, rejectionReason, requiredUnviewedItems, selectFreshCourses, tocProgress } from '../core.mjs';
import { serveReviewRequests, waitForReview } from '../handoff.mjs';
import { resolveStateDir } from '../paths.mjs';

const envWithout = (extra = {}) => ({ ...Object.fromEntries(Object.entries(process.env)
  .filter(([name]) => !['HIEC_STATE_DIR', 'LOCALAPPDATA'].includes(name.toUpperCase()))), ...extra });
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'hiec test '));
const locked = async () => { throw Object.assign(new Error('busy'), { name: 'LockedError' }); };

test('excludes only the exact known partly viewed titles', () => {
  assert.ok(isKnownPartial('DevOps Foundations'));
  assert.ok(isKnownPartial('Urban Futures by SDG Academy'));
  assert.ok(isKnownPartial('Measuring Sustainable Development by SDG Academy'));
  assert.ok(!isKnownPartial('DevOps Foundations: DevSecOps'));
});

test('counts unviewed video time from contents entries', () => {
  assert.equal(lessonSeconds('What is DevOps? (Viewed) 4m 56s video'), 296);
  assert.equal(lessonSeconds('The foundations of DevOps 50s video'), 50);
  assert.equal(lessonSeconds('Chapter Quiz 8 questions'), 0);
  assert.deepEqual(tocProgress([{ completed: true, seconds: 300 }, { completed: false, seconds: 120 }]),
    { viewedVideos: 1, unviewedMinutes: 2, videoMinutes: 7 });
});

test('requires unread articles while leaving optional quizzes out of course completion', () => {
  const article = { path: '/learning/dbt-essential-training/articles/install-dbt', completed: false };
  const video = { path: '/learning/dbt-essential-training/watch-intro', completed: false };
  const quiz = { path: '/learning/dbt-essential-training/quiz/chapter-1', completed: false };
  const viewed = { path: '/learning/dbt-essential-training/articles/read', completed: true };
  assert.deepEqual(requiredUnviewedItems([article, video, quiz, viewed]), [article, video]);
});

const select = async (minutes, video = {}, viewed = [], options = {}) => {
  const calls = { rejected: [], released: [] };
  const accepted = await selectFreshCourses({
    candidates: minutes.map((value, n) => ({ title: 'C' + n, minutes: value })),
    inspect: async (item) => ({ viewedVideos: viewed.includes(item.title) ? 3 : 0,
      unviewedMinutes: video[item.title] ?? item.minutes, videoMinutes: video[item.title] ?? item.minutes }),
    reject: async (item) => calls.rejected.push(item.title),
    release: async (entry) => calls.released.push(entry.item.title),
    onError: async (item, error) => { throw error; },
    ...options
  });
  return { ...calls, titles: accepted.map((entry) => entry.item.title),
    verified: accepted.reduce((sum, entry) => sum + entry.unviewedMinutes, 0) };
};

test('replaces a partly viewed course and does not count it', async () => {
  const result = await select([200, 200, 100, 100, 210], {}, ['C0']);
  assert.deepEqual(result.rejected, ['C0']);
  assert.ok(!result.titles.includes('C0'));
  assert.ok(result.verified >= 480);
});

test('adds a course when verified video time is below the catalog total', async () => {
  const result = await select([240, 240, 90], { C0: 200 });
  assert.deepEqual(result.titles.sort(), ['C0', 'C1', 'C2']);
  assert.equal(result.verified, 530);
});

test('swaps the shortest course when all four slots are short', async () => {
  const result = await select([120, 120, 120, 120, 300], { C3: 100 });
  assert.deepEqual(result.released, ['C3']);
  assert.ok(result.titles.includes('C4'));
  assert.equal(result.verified, 660);
});

test('a catalog total of 480 does not count as reaching the target', async () => {
  const result = await select([120, 120, 120, 120], { C0: 60 });
  assert.equal(result.verified, 420);
});

test('review gets values from the run that holds the browser', async () => {
  const requestPath = path.join(temp(), 'request');
  let state = {};
  const stop = serveReviewRequests({ requestPath, intervalMs: 5, onError: assert.fail,
    read: async () => { state = { lastReview: { hours: 2, checkedAt: new Date().toISOString() } }; } });
  const result = await waitForReview({ runOwn: locked, readState: () => state, requestPath, pollMs: 10, timeoutMs: 5000 });
  await stop();
  assert.equal(result.hours, 2);
  assert.ok(!fs.existsSync(requestPath));
});

test('review gives up after its time limit and ignores an old result', async () => {
  const requestPath = path.join(temp(), 'request');
  const old = { lastReview: { hours: 9, checkedAt: '2000-01-01T00:00:00Z' } };
  await assert.rejects(waitForReview({ runOwn: locked, readState: () => old, requestPath, pollMs: 5, timeoutMs: 30 }),
    /not completed/);
  assert.ok(!fs.existsSync(requestPath));
});

test('task wrapper keeps UTF-8 output, stderr and the exit code', { skip: process.platform !== 'win32' }, () => {
  const root = temp();
  const base = path.join(root, 'outputs', 'project');
  const stateDir = path.join(root, 'work', 'hiec-automation');
  fs.mkdirSync(base, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  fs.copyFileSync(new URL('../run-task.ps1', import.meta.url), path.join(base, 'run-task.ps1'));
  fs.writeFileSync(path.join(base, 'automation.mjs'),
    "console.log('out Nguyễn ' + process.argv[2]); console.error('warn on stderr'); console.log('after'); process.exitCode = 3;");
  const log = path.join(stateDir, 'scheduler-review.log');
  fs.writeFileSync(log, Buffer.from('﻿old', 'utf16le'));
  const run = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    path.join(base, 'run-task.ps1'), '-Mode', 'review'], { env: envWithout() });
  assert.equal(run.status, 3);
  assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split(/\r?\n/), ['out Nguyễn review', 'warn on stderr', 'after']);
  assert.ok(fs.existsSync(log + '.utf16.bak'));
});

test('state folder: override, then existing legacy folder, then per-user default', { skip: process.platform !== 'win32' }, () => {
  const root = fs.realpathSync.native(temp());
  const base = path.join(root, 'outputs', 'project');
  const local = path.join(root, 'local');
  const legacy = path.join(root, 'work', 'hiec-automation');
  fs.mkdirSync(base, { recursive: true });
  fs.copyFileSync(new URL('../run-task.ps1', import.meta.url), path.join(base, 'run-task.ps1'));
  fs.writeFileSync(path.join(base, 'automation.mjs'), "console.log('ran');");
  const check = (extra, expected) => {
    const env = envWithout({ LOCALAPPDATA: local, ...extra });
    assert.equal(resolveStateDir(base, env), expected);
    const run = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
      path.join(base, 'run-task.ps1'), '-Mode', 'start'], { env });
    assert.equal(run.status, 0, String(run.stderr));
    assert.ok(fs.existsSync(path.join(expected, 'scheduler-start.log')), expected);
    fs.rmSync(path.join(expected, 'scheduler-start.log'));
  };
  check({}, path.join(local, 'hiec-automation'));
  fs.mkdirSync(legacy, { recursive: true });
  check({}, legacy);
  check({ HIEC_STATE_DIR: path.join(root, 'custom state') }, path.join(root, 'custom state'));
  check({ HIEC_STATE_DIR: 'relative-state' }, path.join(base, 'relative-state'));
});

test('trailers never count, viewed or not', () => {
  assert.ok(isTrailer('Insurance and the SDGs trailer 2m 44s video'));
  assert.ok(isTrailer('Breast cancer care: Course format  5s video'));
  assert.ok(isTrailer('Format note 5s video'));
  assert.ok(!isTrailer('How to cut a trailer for your film 4m 2s video'));
  const trailer = { title: 'X trailer 2m video', seconds: 120 };
  const lesson = { title: 'Basics 5m video', seconds: 300, completed: false };
  for (const completed of [false, true])
    assert.deepEqual(tocProgress([{ ...trailer, completed }, lesson]),
      { viewedVideos: 0, unviewedMinutes: 5, videoMinutes: 5 });
});

test('rejects zero-minute, trailer-only and text courses', async () => {
  const trailerOnly = tocProgress([{ title: 'Format note 5s video', seconds: 5, completed: true }]);
  assert.equal(rejectionReason(trailerOnly, 146), 'no_video_content');
  assert.equal(rejectionReason({ viewedVideos: 0, unviewedMinutes: 3, videoMinutes: 3 }, 146), 'no_video_content');
  assert.equal(rejectionReason({ viewedVideos: 9, unviewedMinutes: 0, videoMinutes: 146 }, 146), 'partly_viewed');
  const result = await select([146, 118, 240, 240], { C0: 0, C1: 0 });
  assert.deepEqual(result.titles.sort(), ['C2', 'C3']);
});

test('keeps replacing beyond three rejections, within the limit', async () => {
  const minutes = [240, 240, 240, 240, 240, 240, 240];
  const text = { C0: 0, C1: 0, C2: 0, C3: 0, C4: 0 };
  assert.equal((await select(minutes, text)).verified, 480);
  const limited = await select(minutes, text, [], { maxInspections: 3 });
  assert.equal(limited.rejected.length, 3);
  assert.equal(limited.verified, 0);
});

test('fills the available slots when the target cannot be reached', async () => {
  const result = await select([30, 40, 50, 60, 20]);
  assert.deepEqual(result.titles.sort(), ['C0', 'C1', 'C2', 'C3']);
  assert.equal(result.verified, 180);
});

test('one extra course selects exactly one with enough unseen video', async () => {
  const result = await select([90, 70, 65], {}, [], { target: 60, maxCourses: 1 });
  assert.deepEqual(result.titles, ['C2']);
  assert.equal(result.verified, 65);
});

test('runner exits when the task wrapper is killed', { skip: process.platform !== 'win32' }, async () => {
  const root = temp();
  const base = path.join(root, 'project');
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(base, { recursive: true });
  for (const name of ['run-task.ps1', 'handoff.mjs'])
    fs.copyFileSync(new URL('../' + name, import.meta.url), path.join(base, name));
  fs.writeFileSync(path.join(base, 'automation.mjs'), `import fs from 'node:fs';
import { watchParent } from './handoff.mjs';
watchParent(Number(process.env.HIEC_PARENT_PID), () => process.exit(1), 100);
fs.writeFileSync('pid.txt', String(process.pid));
setTimeout(() => {}, 30000);`);
  const wrapper = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    path.join(base, 'run-task.ps1'), '-Mode', 'start'], { env: envWithout({ HIEC_STATE_DIR: stateDir }) });
  const until = async (check) => {
    for (let n = 0; n < 150 && !check(); n++) await new Promise((resolve) => setTimeout(resolve, 100));
    return check();
  };
  const pidFile = path.join(base, 'pid.txt');
  assert.ok(await until(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8')));
  const pid = Number(fs.readFileSync(pidFile, 'utf8'));
  const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
  wrapper.kill();
  assert.ok(await until(() => !alive()), 'runner still alive');
});
