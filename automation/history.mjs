// LinkedIn Learning History confirmation and the later EC Points comparison. Read-only: never opens card menus
// or downloads certificates.

// No account id in the URL; LinkedIn resolves the signed-in member.
export const historyURL = 'https://www.linkedin.com/learning/me/my-library/completed';
const cardSelector = '.lls-card-detail-card';
const squash = (text) => String(text || '').replace(/\s+/g, ' ').trim();

// Runs in the page. Only the title, the link path (no query) and the card text leave the browser.
function readCards(cards) {
  return cards.map((card) => {
    const link = card.querySelector('h3 > a');
    return { title: link ? link.textContent : '', path: link ? new URL(link.href, location.href).pathname : '',
      text: card.innerText };
  });
}

export function parseHistoryCard({ title, path, text }) {
  const completed = String(text || '').match(/\bCompleted\s+(\d{1,2}\/\d{1,2}\/\d{4})\b/);
  const slug = String(path || '').match(/^\/learning\/([^/]+)/);
  return { title: squash(title), slug: slug ? slug[1] : null, completedOn: completed ? completed[1] : null };
}

// Confirmed only by a card with the exact selected title and "Completed <date>".
export function findCompletion(cards, course) {
  const parsed = cards.map(parseHistoryCard);
  const sameSlug = (card) => !course.slug || !card.slug || card.slug === course.slug;
  const exact = parsed.find((card) => card.title === squash(course.title) && sameSlug(card));
  if (exact?.completedOn) return { confirmed: true, completedOn: exact.completedOn };
  if (exact) return { confirmed: false, reason: 'card_without_completed_date' };
  const renamed = course.slug && parsed.find((card) => card.slug === course.slug);
  if (renamed) return { confirmed: false, reason: 'title_differs', cardTitle: renamed.title };
  return { confirmed: false, reason: 'not_in_history' };
}

// Loads every card: follows "show more" or scrolls until the tab's own count is reached or nothing new appears.
export async function collectHistory(page, { settleMs = 2000, readyMs = 45000, maxRounds = 60 } = {}) {
  await page.waitForFunction((selector) => document.querySelector(selector) ||
    /Learning history\s*\(0\)/i.test(document.body.innerText), cardSelector, { timeout: readyMs });
  const cards = page.locator(cardSelector);
  const expectedCount = () => page.evaluate(() => {
    const match = document.body.innerText.match(/Learning history\s*\((\d+)\)/i);
    return match ? Number(match[1]) : null;
  });
  let previous = -1;
  let unchanged = 0;
  for (let round = 0; round < maxRounds && unchanged < 3; round++) {
    const count = await cards.count();
    const expected = await expectedCount();
    if (expected !== null && count >= expected) break;
    unchanged = count === previous ? unchanged + 1 : 0;
    previous = count;
    const more = page.getByRole('button', { name: /^(show|load|see) more( results)?$/i }).first();
    if (await more.isVisible()) await more.click({ timeout: 5000 }).catch(() => {});
    else await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(settleMs);
  }
  const found = await cards.evaluateAll(readCards);
  const expected = await expectedCount();
  return { cards: found, complete: expected === null ? unchanged >= 3 : found.length >= expected };
}

// LinkedIn may take a while to list a finished course, so look a bounded number of times.
export async function confirmWithRetry({ load, course, attempts = 10, delayMs = 60_000,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  let result = { confirmed: false, reason: 'not_checked' };
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const { cards, complete } = await load();
      result = findCompletion(cards, course);
      if (!result.confirmed && result.reason === 'not_in_history' && !complete)
        result.reason = 'history_not_fully_loaded';
    } catch (error) {
      result = { confirmed: false, reason: 'history_unavailable', error: error.message };
      if (error.name === 'AuthError') break;
    }
    if (result.confirmed || attempt === attempts) break;
    await sleep(delayMs);
  }
  return result;
}

const watched = ['videos_viewed', 'history_pending'];
export const awaitingHistory = (course) => watched.includes(course.status);

// videos_viewed -> history_pending -> history_confirmed. Other statuses are never promoted.
export function applyHistory(course, result, at) {
  if (!awaitingHistory(course)) return false;
  course.historyCheckedAt = at;
  if (result.confirmed) {
    course.status = 'history_confirmed';
    course.historyConfirmedAt = at;
    course.completedOn = result.completedOn;
    delete course.historyNote;
  } else {
    course.status = 'history_pending';
    course.historyNote = result.reason;
  }
  return true;
}

export function runStatus(courses) {
  const finished = courses.filter((course) => course.status === 'history_confirmed' || awaitingHistory(course));
  if (!finished.length) return 'failed';
  if (finished.length < courses.length) return 'partial';
  return courses.every((course) => course.status === 'history_confirmed') ? 'completed' : 'history_pending';
}

// The EC Points cards are monthly, e.g. "LEARNING HOURS (DEC)".
export const cardMonth = (text) => String(text).match(/\(([A-Za-z]{3,})\)/)?.[1].toUpperCase() || null;

// For each run with confirmations at least 48h old, compare the hours gained since that run's baseline with the
// minutes confirmed from that run onwards. Returns the runs whose ecCheck was updated.
export function checkRecording(runs, current, now = Date.now(), { waitMs = 48 * 3600_000, toleranceMinutes = 30 } = {}) {
  const due = (course) => course.status === 'history_confirmed' && now - Date.parse(course.historyConfirmedAt) >= waitMs;
  const updated = [];
  runs.forEach((run, index) => {
    if (!run.baseline || run.ecCheck?.status === 'recorded' || !(run.courses || []).some(due)) return;
    const expectedMinutes = runs.slice(index).flatMap((later) => later.courses || []).filter(due)
      .reduce((sum, course) => sum + (course.creditedMinutes ?? course.newlyViewedMinutes ?? 0), 0);
    const gainedMinutes = Math.round((current.hours - run.baseline.hours) * 60);
    const comparable = run.baseline.month && run.baseline.month === current.month;
    const status = !comparable ? 'cannot_compare_month_changed'
      : gainedMinutes >= expectedMinutes - toleranceMinutes ? 'recorded'
        : gainedMinutes <= 0 ? 'not_recorded' : 'partially_recorded';
    run.ecCheck = { status, expectedMinutes, gainedMinutes: comparable ? gainedMinutes : null,
      checkedAt: new Date(now).toISOString() };
    updated.push(run);
  });
  return updated;
}
