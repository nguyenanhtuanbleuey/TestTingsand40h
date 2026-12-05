import test from 'node:test';
import assert from 'node:assert/strict';
import { awaitingHistory, checkRecording } from '../history.mjs';
import { confirmRecord, courseMinutes, dayMinutes, freshTarget, plannedMinutes, runMinutes, seedLedger, selectCourse,
  unfinishedCourses, watchCourse } from '../ledger.mjs';

const lesson = (n, extra = {}) => ({ path: '/learning/c/' + n, title: 'L' + n, seconds: 600, completed: false, ...extra });
const newState = () => {
  const state = { runs: [] };
  return { state, record: selectCourse(state, { slug: 'c', title: 'C', catalogMinutes: 40 }, 't0') };
};
// Plays with a fake LinkedIn that remembers which lessons it marked Viewed, and a store that keeps saved copies.
async function play(state, record, linkedin, { run, date = '2026-12-05', resumed = false, fail = {} }) {
  const played = [];
  let saved;
  const lessons = [1, 2, 3, 4].map((n) => lesson(n, { completed: linkedin.has(n) }));
  const result = watchCourse({
    record, lessons, runStartedAt: run, resumed,
    isContent: () => true,
    save: () => { saved = JSON.parse(JSON.stringify(state)); },
    clock: () => ({ at: run, date }),
    view: async (item) => {
      const n = Number(item.title.slice(1));
      if (fail[n]) return fail[n]();
      played.push(n);
      linkedin.add(n);
      return true;
    }
  });
  const error = await result.then(() => null, (reason) => reason);
  return { played, error, saved };
}

test('an interrupted course resumes with only the remaining lessons', async () => {
  const { state, record } = newState();
  const linkedin = new Set();
  const interrupt = () => { throw Object.assign(new Error('stopped'), { name: 'AuthError' }); };
  const first = await play(state, record, linkedin, { run: 'r1', fail: { 3: interrupt } });
  assert.equal(first.error.message, 'stopped');
  const reloaded = first.saved; // Only what had been written to disk survives.
  const [again] = unfinishedCourses(reloaded);
  assert.equal(again.status, 'in_progress');
  const second = await play(reloaded, again, linkedin, { run: 'r2', resumed: true });
  assert.deepEqual(second.played, [3, 4]);
  assert.equal(again.status, 'videos_viewed');
  assert.equal(runMinutes(again, 'r1'), 20);
  assert.equal(runMinutes(again, 'r2'), 20);
  assert.equal(dayMinutes(reloaded, '2026-12-05'), 40);
  assert.equal(unfinishedCourses(reloaded).length, 0);
});

test('a failed lesson is retried next run and counted once', async () => {
  const { state, record } = newState();
  const linkedin = new Set();
  const first = await play(state, record, linkedin, { run: 'r1', date: '2026-12-04', fail: { 2: () => false } });
  assert.match(first.error.message, /1 of 4 videos not marked viewed/);
  assert.equal(unfinishedCourses(state).length, 1);
  assert.equal(courseMinutes(record), 30);
  linkedin.delete(1); // LinkedIn loses a marker: replaying must not count lesson 1 again.
  const second = await play(state, record, linkedin, { run: 'r2', resumed: true });
  assert.deepEqual(second.played, [1, 2]);
  assert.equal(courseMinutes(record), 40);
  assert.equal(runMinutes(record, 'r2'), 10);
  assert.equal(dayMinutes(state, '2026-12-05'), 10);
  assert.equal(Object.keys(record.viewedLessons).length, 4);
});

test('a new course with nothing to play is not accepted as viewed', async () => {
  const { state, record } = newState();
  const outcome = await play(state, record, new Set([1, 2, 3, 4]), { run: 'r1' });
  assert.match(outcome.error.message, /No video was newly viewed/);
  assert.equal(record.status, 'in_progress');
});

test('history_pending is rechecked, not replayed, and counted once for EC Points', () => {
  const { state, record } = newState();
  record.status = 'videos_viewed';
  state.runs = [{ courses: [{ slug: 'c', status: 'failed' }] },
    { baseline: { hours: 0, month: 'DEC' }, courses: [{ slug: 'c', status: 'videos_viewed', creditedMinutes: 40, newlyViewedMinutes: 10 }] }];
  confirmRecord(state, record, { confirmed: false, reason: 'not_in_history' }, '2026-12-05T00:00:00Z');
  assert.equal(record.status, 'history_pending');
  assert.ok(awaitingHistory(record));
  assert.equal(unfinishedCourses(state).length, 0);
  confirmRecord(state, record, { confirmed: true, completedOn: '12/5/2025' }, '2026-12-05T01:00:00Z');
  assert.equal(record.status, 'history_confirmed');
  assert.equal(state.runs[1].courses[0].status, 'history_confirmed');
  assert.equal(state.runs[0].courses[0].status, 'failed');
  checkRecording(state.runs, { hours: 0, month: 'DEC' }, Date.parse('2026-12-08T00:00:00Z'));
  assert.equal(state.runs[1].ecCheck.expectedMinutes, 40);
});

test('daily target counts remaining and already viewed minutes only', () => {
  const { state, record } = newState();
  record.viewedLessons = {
    a: { seconds: 3600, date: '2026-12-05', counted: true },
    b: { seconds: 6000, date: '2026-12-04', counted: true },
    trailer: { seconds: 120, date: '2026-12-05', counted: false }
  };
  assert.equal(dayMinutes(state, '2026-12-05'), 60);
  assert.equal(freshTarget(480, 60, plannedMinutes(record, 150)), 270);
  record.runsWithoutProgress = 2;
  assert.equal(freshTarget(480, 60, plannedMinutes(record, 150)), 420);
  assert.equal(freshTarget(480, 60, 600), 0);
});

test('earlier selections are imported once, without text or invalid courses', () => {
  const state = { runs: [{ startedAt: 't', courses: [
    { title: 'A', status: 'interrupted', unviewedVideoMinutes: 81, catalogMinutes: 82 },
    { title: 'Text', status: 'invalid_no_video', unviewedVideoMinutes: 0 },
    { title: 'Lost', status: 'failed', unviewedVideoMinutes: 5 }
  ] }] };
  const urls = { A: 'https://www.linkedin.com/learning/a-course/intro', Text: 'https://www.linkedin.com/learning/text' };
  assert.deepEqual(seedLedger(state, urls), { added: ['A'], missing: ['Lost'] });
  assert.deepEqual(seedLedger(state, urls).added, []);
  assert.deepEqual(unfinishedCourses(state).map((entry) => entry.url), ['https://www.linkedin.com/learning/a-course']);
});
