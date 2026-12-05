import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright-core';
import { applyHistory, cardMonth, checkRecording, collectHistory, confirmWithRetry, findCompletion, parseHistoryCard,
  runStatus } from '../history.mjs';

const card = (title, slug, extra = 'Completed 12/4/2025') =>
  ({ title: '  ' + title + ' ', path: '/learning/' + slug, text: '50m\n' + title + '\nCourse\nJun 2025\n' + extra });

test('parses a history card', () => {
  assert.deepEqual(parseHistoryCard(card('Problem Solving', 'problem-solving')),
    { title: 'Problem Solving', slug: 'problem-solving', completedOn: '12/4/2025' });
  assert.equal(parseHistoryCard(card('X', 'x', 'Updated Dec 2024')).completedOn, null);
});

test('confirms only an exact title with a Completed date', () => {
  const cards = [card('DevOps Foundations: DevSecOps', 'devsecops'), card('Git Basics', 'git-basics', 'Saved')];
  assert.equal(findCompletion(cards, { title: 'DevOps Foundations' }).reason, 'not_in_history');
  assert.equal(findCompletion(cards, { title: 'Git Basics' }).reason, 'card_without_completed_date');
  assert.equal(findCompletion(cards, { title: 'DevSecOps', slug: 'devsecops' }).reason, 'title_differs');
  assert.equal(findCompletion(cards, { title: 'DevOps Foundations: DevSecOps', slug: 'other' }).confirmed, false);
  assert.deepEqual(findCompletion(cards, { title: 'DevOps Foundations: DevSecOps', slug: 'devsecops' }),
    { confirmed: true, completedOn: '12/4/2025' });
});

test('waits a bounded time and reports why a course is pending', async () => {
  const course = { title: 'A', slug: 'a' };
  let loads = 0;
  const late = await confirmWithRetry({ course, sleep: async () => {},
    load: async () => ({ complete: true, cards: ++loads < 3 ? [] : [card('A', 'a')] }) });
  assert.ok(late.confirmed);
  assert.equal(loads, 3);
  loads = 0;
  const never = await confirmWithRetry({ course, attempts: 4, sleep: async () => {},
    load: async () => { loads++; return { complete: false, cards: [] }; } });
  assert.equal(never.reason, 'history_not_fully_loaded');
  assert.equal(loads, 4);
  const broken = await confirmWithRetry({ course, attempts: 2, sleep: async () => {},
    load: async () => { throw new Error('offline'); } });
  assert.equal(broken.reason, 'history_unavailable');
});

test('status moves from videos viewed to pending to confirmed', () => {
  const course = { status: 'videos_viewed' };
  applyHistory(course, { confirmed: false, reason: 'not_in_history' }, 't1');
  assert.equal(course.status, 'history_pending');
  assert.equal(course.historyConfirmedAt, undefined);
  assert.equal(runStatus([course]), 'history_pending');
  applyHistory(course, { confirmed: true, completedOn: '12/4/2025' }, 't2');
  assert.deepEqual(course, { status: 'history_confirmed', historyCheckedAt: 't2', historyConfirmedAt: 't2',
    completedOn: '12/4/2025' });
  const failed = { status: 'failed' };
  assert.equal(applyHistory(failed, { confirmed: true }, 't3'), false);
  assert.equal(failed.status, 'failed');
  assert.equal(runStatus([course]), 'completed');
  assert.equal(runStatus([course, failed]), 'partial');
  assert.equal(runStatus([failed]), 'failed');
});

test('compares EC Points 48 hours after confirmation', () => {
  const now = Date.parse('2026-12-10T00:00:00Z');
  const runs = (confirmedAt) => [{ baseline: { hours: 2, month: 'DEC' },
    courses: [{ status: 'history_confirmed', historyConfirmedAt: confirmedAt, newlyViewedMinutes: 480 }] }];
  const check = (hours, month = 'DEC', confirmedAt = '2026-12-07T00:00:00Z') => {
    const list = runs(confirmedAt);
    checkRecording(list, { hours, month }, now);
    return list[0].ecCheck?.status;
  };
  assert.equal(check(10, 'DEC', '2026-12-09T00:00:00Z'), undefined);
  assert.equal(check(10), 'recorded');
  assert.equal(check(2), 'not_recorded');
  assert.equal(check(5), 'partially_recorded');
  assert.equal(check(0, 'JAN'), 'cannot_compare_month_changed');
  assert.equal(cardMonth('LEARNING HOURS (DEC)\n\n0h'), 'DEC');
});

const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
test('loads cards behind a show more button without opening card menus', { skip: !fs.existsSync(chromePath) }, async () => {
  const browser = await chromium.launch({ executablePath: chromePath });
  try {
    const page = await browser.newPage();
    const html = (n) => '<div class="lls-card-detail-card"><h3><a href="https://www.linkedin.com/learning/c' + n +
      '?u=1">Course ' + n + '</a></h3><p>Completed 12/4/2025</p><button onclick="document.title=1">Show more options for ' + n + '</button></div>';
    await page.setContent('<a>Learning history (3)</a><main>' + html(1) + '</main><button id="more">Show more</button>');
    await page.evaluate((rest) => {
      document.querySelector('#more').onclick = () => {
        document.querySelector('main').insertAdjacentHTML('beforeend', rest.shift());
        if (!rest.length) document.querySelector('#more').remove();
      };
    }, [html(2), html(3)]);
    const { cards, complete } = await collectHistory(page, { settleMs: 50 });
    assert.ok(complete);
    assert.deepEqual(cards.map((entry) => entry.path), ['/learning/c1', '/learning/c2', '/learning/c3']);
    assert.ok(findCompletion(cards, { title: 'Course 3', slug: 'c3' }).confirmed);
    assert.equal(await page.title(), '');
  } finally { await browser.close(); }
});
