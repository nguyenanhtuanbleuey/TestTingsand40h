import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseCourses, durationMinutes } from '../core.mjs';

test('parses catalog durations', () => {
  assert.equal(durationMinutes('4h 47m'), 287);
  assert.equal(durationMinutes('35m'), 35);
  assert.equal(durationMinutes('2h'), 120);
  assert.equal(durationMinutes('EN'), 0);
});

test('selects four shorter parallel courses instead of one long course', () => {
  const plan = chooseCourses([
    { title: 'Long', minutes: 540 },
    { title: 'A', minutes: 154 },
    { title: 'B', minutes: 122 },
    { title: 'C', minutes: 121 },
    { title: 'D', minutes: 116 }
  ]);
  assert.deepEqual(plan.courses.map((course) => course.title), ['A', 'B', 'C', 'D']);
  assert.equal(plan.total, 513);
});
