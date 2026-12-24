import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline/promises';
import { chromium } from 'playwright-core';
import { chooseCourses, contentLessons, courseSlugOf, durationFromCard, hasVideoContent, isKnownPartial, isLoginUrl, lessonSeconds, parseCardValue, redact, requiredUnviewedItems,
  safeUrl, selectFreshCourses, tocProgress } from './core.mjs';
import { serveReviewRequests, waitForReview, watchParent } from './handoff.mjs';
import { resolveStateDir } from './paths.mjs';
import { awaitingHistory, cardMonth, checkRecording, collectHistory, confirmWithRetry, historyURL,
  runStatus } from './history.mjs';
import { confirmRecord, courseMinutes, dayMinutes, freshTarget, plannedMinutes, recordViewed, runMinutes, seedLedger,
  selectCourse, unfinishedCourses, watchCourse } from './ledger.mjs';
import { parseSetupArgs, verifySignIn, withoutHiec } from './setup.mjs';
import { createGate, monitorPlayback, samplePlayer } from './player.mjs';
import { acquireLock, lockHolder, markInterrupted, releaseLock } from './lifecycle.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const stateDir = resolveStateDir(here);
const profileDir = path.join(stateDir, 'chrome-profile');
const statePath = path.join(stateDir, 'state.json');
const authPath = path.join(stateDir, 'auth-state.json');
const logPath = path.join(stateDir, 'automation.log');
const lockPath = path.join(stateDir, 'run.lock');
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const hiecURL = 'https://member.hiec.com.vn/ec/course';
const pointsURL = 'https://member.hiec.com.vn/ec/ec-points';
const linkedinURL = 'https://www.linkedin.com/learning/';
const reviewRequestPath = path.join(stateDir, 'review-request');
// A one-off higher target can add courses after the normal daily run has finished.
const configuredTargetMinutes = Number(process.env.HIEC_TARGET_MINUTES);
const targetMinutes = Number.isFinite(configuredTargetMinutes) && configuredTargetMinutes >= 480 && configuredTargetMinutes <= 1440
  ? Math.trunc(configuredTargetMinutes) : 480;
const oneExtraCourse = process.env.HIEC_ONE_EXTRA_COURSE === '1';
const startConcurrency = Math.min(4, Math.max(1, Math.trunc(Number(process.env.HIEC_CONCURRENCY)) || 2));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

fs.mkdirSync(stateDir, { recursive: true });

function stamp() { return new Date().toISOString(); }
function localDate() { return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }); }
function readState() {
  try { return JSON.parse(fs.readFileSync(statePath, 'utf8')); }
  catch { return { playedTitles: [], runs: [] }; }
}
function saveState(state) {
  const temp = statePath + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(state, null, 2));
  // Windows can briefly deny replacement while another process scans state.json.
  for (let attempt = 0; attempt < 5; attempt++) {
    try { fs.renameSync(temp, statePath); return; }
    catch (error) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt === 4) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150 * (attempt + 1));
    }
  }
}
function log(message, details = {}) {
  const line = redact(JSON.stringify({ at: stamp(), message, ...details }));
  fs.appendFileSync(logPath, line + '\n');
  console.log(line);
}
class AuthError extends Error {
  constructor(site, url) {
    super(site + ' login required (at ' + safeUrl(url) + '). Run "npm run setup" and sign in.');
    this.name = 'AuthError';
  }
}
// Marks runs left "running" by a killed process. Only call while no other process holds the lock.
function recoverInterrupted() {
  const state = readState();
  const count = markInterrupted(state);
  if (count) {
    saveState(state);
    log('Marked unfinished runs as interrupted', { count });
  }
}
async function withLock(fn) {
  acquireLock(lockPath);
  try {
    recoverInterrupted();
    return await fn();
  } finally { releaseLock(lockPath); }
}
// A run in progress, so that an abrupt exit can still record it.
let activeState = null;
process.on('exit', () => {
  try {
    if (activeState && markInterrupted(activeState)) saveState(activeState);
  } finally { releaseLock(lockPath); }
});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, () => process.exit(130));
function readAuth() {
  return fs.existsSync(authPath) ? JSON.parse(fs.readFileSync(authPath, 'utf8')) : null;
}

async function browser(headless, restore = (auth) => auth) {
  if (!fs.existsSync(chromePath)) throw new Error('Chrome executable not found: ' + chromePath);
  const context = await chromium.launchPersistentContext(profileDir, {
    executablePath: chromePath,
    headless,
    viewport: { width: 1440, height: 900 },
    args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'],
    acceptDownloads: false
  });
  // LinkedIn autoplays on open, which marks videos viewed. Media stays paused until playLesson allows it.
  await context.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { return window.hiecPlay ? play.call(this) : Promise.resolve(); };
    document.addEventListener('play', (event) => { if (!window.hiecPlay) event.target.pause(); }, true);
  });
  // The snapshot only fills gaps. Overwriting live values would replay stale SSO tokens on every navigation.
  const saved = readAuth();
  const auth = saved && restore(saved);
  if (auth) {
    const key = (cookie) => [cookie.name, cookie.domain, cookie.path].join('|');
    const present = new Set((await context.cookies()).map(key));
    const missing = (auth.cookies || []).filter((cookie) => !present.has(key(cookie)));
    if (missing.length) await context.addCookies(missing);
    await context.addInitScript((entries) => {
      const item = entries.find((entry) => entry.origin === location.origin);
      if (!item) return;
      for (const { name, value } of item.localStorage || [])
        if (localStorage.getItem(name) === null) localStorage.setItem(name, value);
      for (const [key, value] of item.sessionStorage || [])
        if (sessionStorage.getItem(key) === null) sessionStorage.setItem(key, value);
    }, auth.origins || []);
  }
  return context;
}

async function saveAuth(context) {
  const origins = new Map((readAuth()?.origins || []).map((entry) => [entry.origin, entry]));
  const auth = await context.storageState();
  for (const entry of auth.origins || []) origins.set(entry.origin, { ...origins.get(entry.origin), ...entry });
  for (const page of context.pages()) {
    const entry = await page.evaluate(() => ({
      origin: location.origin,
      localStorage: Object.entries(localStorage).map(([name, value]) => ({ name, value })),
      sessionStorage: Object.entries(sessionStorage)
    })).catch(() => null);
    if (entry && entry.origin !== 'null') origins.set(entry.origin, entry);
  }
  auth.origins = [...origins.values()];
  fs.writeFileSync(authPath + '.tmp', JSON.stringify(auth));
  fs.renameSync(authPath + '.tmp', authPath);
}

async function setup(args) {
  const { hiecOnly } = parseSetupArgs(args);
  const context = await browser(false, hiecOnly ? withoutHiec : undefined);
  try {
    const hiecPage = await context.newPage();
    try { await hiecPage.goto(hiecURL); }
    catch (error) {
      // Keep the visible setup window open so the user can inspect a TLS or navigation error.
      console.log('HIEC did not open automatically: ' + error.message.split('\n')[0]);
    }
    if (!hiecOnly) await context.newPage().then((page) => page.goto(linkedinURL));
    console.log('\nSign in to ' + (hiecOnly ? 'HIEC' : 'HIEC and LinkedIn Learning') + ' in the Chrome window just opened.');
    const input = readline.createInterface({ input: process.stdin, output: process.stdout });
    await input.question('Press Enter here after ' + (hiecOnly ? 'HIEC shows' : 'both sites show') + ' your signed-in account: ');
    input.close();
    await verifySignIn(context.pages(), { hiecOnly });
    await saveAuth(context);
    log(hiecOnly ? 'HIEC setup complete (LinkedIn not checked)' : 'Profile setup complete');
  } finally { await context.close(); }
}

async function openCatalog(page, pageNo = 1) {
  await page.goto(hiecURL, { waitUntil: 'domcontentloaded' });
  const filter = page.getByRole('button', { name: /LinkedIn Learning\s+[\d,]+/i }).first();
  try { await filter.waitFor({ timeout: 45000 }); }
  catch {
    if (isLoginUrl(page.url())) throw new AuthError('HIEC', page.url());
    throw new Error('HIEC catalog filter not found at ' + safeUrl(page.url()));
  }
  await filter.click();
  await page.getByText(/Showing\s+12\s+of\s+[\d,]+\s+courses\s+in\s+LinkedIn Learning/i).waitFor({ timeout: 30000 });
  for (let n = 1; n < pageNo; n++) await nextCatalogPage(page, n);
}

async function nextCatalogPage(page, pageNo) {
  const titles = () => page.locator('h3').allTextContents().then((list) => list.join('|'));
  const before = await titles();
  await page.locator('.ant-pagination-next button').click();
  await page.getByText(new RegExp('Page\\s+' + (pageNo + 1) + '\\s+of')).waitFor({ timeout: 30000 });
  const deadline = Date.now() + 30000;
  while (await titles() === before) {
    if (Date.now() > deadline) throw new Error('Catalog page ' + (pageNo + 1) + ' did not load');
    await sleep(500);
  }
}

async function catalogCandidates(page, usedTitles) {
  await openCatalog(page);
  const candidates = [];
  // Older catalog pages can still contain long, untouched courses after the first pages are exhausted.
  for (let pageNo = 1; pageNo <= 30; pageNo++) {
    const items = await page.locator('h3').evaluateAll((headings) => headings.map((heading) => ({
      title: heading.textContent?.trim() || '',
      cardText: heading.parentElement?.innerText || ''
    })));
    for (const item of items) {
      const minutes = durationFromCard(item.cardText);
      if (minutes && !isKnownPartial(item.title) && !usedTitles.has(item.title.toLowerCase()) && !candidates.some((x) => x.title === item.title))
        candidates.push({ title: item.title, minutes, pageNo });
    }
    // Keep spare candidates to replace any that turn out to be partly viewed.
    if (candidates.length >= 48 && chooseCourses(candidates.slice(-40), targetMinutes, 4)) break;
    const next = page.locator('.ant-pagination-next button');
    if (!(await next.count()) || !(await next.isEnabled())) break;
    await nextCatalogPage(page, pageNo);
  }
  return candidates;
}

async function openDrawer(catalog, item) {
  await openCatalog(catalog, item.pageNo);
  await catalog.getByRole('heading', { name: item.title, exact: true }).click({ timeout: 30000 });
  const start = catalog.getByRole('button', { name: /Start learning/i });
  await start.waitFor({ timeout: 30000 });
  return start;
}

async function openCourse(context, catalog, item) {
  const start = await openDrawer(catalog, item);
  const [coursePage] = await Promise.all([context.waitForEvent('page', { timeout: 30000 }), start.click()]);
  try {
    await coursePage.waitForURL((url) => url.hostname.endsWith('linkedin.com') && url.pathname.startsWith('/learning/'),
      { timeout: 60000, waitUntil: 'domcontentloaded' });
  } catch {
    const url = coursePage.url();
    await coursePage.close();
    if (url.startsWith('http') && isLoginUrl(url)) throw new AuthError('LinkedIn Learning', url);
    throw new Error('Course did not open on LinkedIn Learning: ' + safeUrl(url));
  }
  log('Opened course', { title: item.title, minutes: item.minutes, url: safeUrl(coursePage.url()) });
  return coursePage;
}

// Signed-out LinkedIn still shows a preview <video>, so the table of contents is the login signal.
async function waitForToc(page) {
  try { await page.locator('a.classroom-toc-item__link').first().waitFor({ state: 'attached', timeout: 60000 }); }
  catch {
    const signIn = await page.getByRole('link', { name: /^(sign in|join now)$/i }).count().catch(() => 0);
    if (isLoginUrl(page.url()) || signIn) throw new AuthError('LinkedIn Learning', page.url());
    throw new Error('LinkedIn table of contents not found at ' + safeUrl(page.url()));
  }
}

// Sections collapse again after navigation or reload, which would hide lessons and their Viewed markers.
async function readCourseItems(page, slug) {
  const collapsed = page.locator('.classroom-toc-section button[aria-expanded="false"]');
  for (let n = await collapsed.count(); n > 0 && await collapsed.count(); n--) await collapsed.first().click({ timeout: 5000 });
  return page.locator('a.classroom-toc-item__link').evaluateAll((anchors, courseSlug) => anchors
    .filter((anchor) => new URL(anchor.href).pathname.startsWith('/learning/' + courseSlug + '/'))
    .map((anchor) => ({
      title: (anchor.textContent || '').replace(/\s+/g, ' ').replace(/\((?:Viewed|In progress)\)/i, '').trim(),
      href: anchor.href,
      path: new URL(anchor.href).pathname,
      completed: anchor.hasAttribute('data-live-test-classroom-toc-item-completed'),
      text: (anchor.textContent || '').replace(/\s+/g, ' ').trim()
    })), slug);
}

async function readToc(page, slug) {
  return (await readCourseItems(page, slug)).filter((item) => /video$/i.test(item.text))
    .map(({ text, ...lesson }) => ({ ...lesson, seconds: lessonSeconds(text) }));
}

async function lessonsFor(page) {
  await waitForToc(page);
  const slug = courseSlugOf(page.url());
  if (!slug) throw new Error('Cannot identify LinkedIn course at ' + safeUrl(page.url()));
  const lessons = [...new Map((await readToc(page, slug)).map((lesson) => [lesson.path, lesson])).values()];
  if (!lessons.length) throw new Error('No video lessons found for ' + slug);
  return { slug, lessons };
}

// Stops playback, including LinkedIn's automatic next lesson, when this lesson gives up its turn.
async function pausePlayer(page) {
  await page.evaluate(() => {
    window.hiecPlay = false;
    document.querySelector('video')?.pause();
  }).catch(() => {});
}

async function playLesson(page, slug, lesson, courseTitle, gate) {
  const open = async () => {
    await page.goto(lesson.href, { waitUntil: 'domcontentloaded' });
    await waitForToc(page);
  };
  await open();
  const details = { courseTitle, lesson: lesson.title };
  let reported = 0;
  const outcome = await monitorPlayback({
    sample: async () => {
      const url = page.url();
      if (isLoginUrl(url)) throw new AuthError('LinkedIn Learning', url);
      if (new URL(url).pathname !== lesson.path) {
        // LinkedIn moves on by itself when a video ends; completion is checked separately.
        if (courseSlugOf(url) === slug) return { advanced: true };
        throw new Error('Unexpected navigation during lesson: ' + safeUrl(url));
      }
      // page.evaluate returns at once when the element is gone, unlike locator.evaluate.
      const data = await page.evaluate(samplePlayer).catch(() => null);
      if (data && Date.now() - reported >= 60_000) {
        reported = Date.now();
        log('Player status', { ...details, ...data });
      }
      return data;
    },
    reload: open,
    onStall: (stall) => {
      log('Player stalled', { ...details, reloads: stall.recoveries, videoMissing: stall.videoMissing,
        concurrency: gate.limit, ...stall.player });
      if (gate.lower()) log('Concurrency lowered', { concurrency: gate.limit });
    }
  });
  log('Playback finished', { ...details, outcome });
}

async function markedComplete(page, slug, lesson) {
  const check = async () => (await readToc(page, slug).catch(() => []))
    .some((entry) => entry.path === lesson.path && entry.completed);
  for (let attempt = 0; attempt < 2; attempt++) {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      if (await check()) return true;
      await sleep(2000);
    }
    if (attempt === 0) {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitForToc(page);
    }
  }
  return false;
}

// Plays one lesson in its turn and reports whether LinkedIn then marks it viewed.
async function viewLesson(page, slug, lesson, courseTitle, gate) {
  return gate.run(async () => {
    try {
      await playLesson(page, slug, lesson, courseTitle, gate);
      return await markedComplete(page, slug, lesson);
    } finally { await pausePlayer(page); }
  });
}

async function loadHistory(context) {
  const page = await context.newPage();
  try {
    await page.goto(historyURL, { waitUntil: 'domcontentloaded' });
    try { return await collectHistory(page); }
    catch (error) {
      if (isLoginUrl(page.url())) throw new AuthError('LinkedIn Learning', page.url());
      throw new Error('Learning History not loaded at ' + safeUrl(page.url()) + ': ' + error.message.split('\n')[0]);
    }
  } finally { await page.close(); }
}

function logHistory(record, result) {
  log(result.confirmed ? 'Course confirmed in Learning History' : 'Course pending in Learning History',
    { title: record.title, status: record.status, ...result });
}

async function confirmCourse(context, record, state) {
  const result = await confirmWithRetry({ load: () => loadHistory(context), course: record });
  if (!confirmRecord(state, record, result, stamp())) return;
  saveState(state);
  logHistory(record, result);
}

// Rechecks every course whose videos are viewed but which Learning History had not listed yet. No replay.
async function recheckHistory(context, state) {
  const waiting = Object.values(state.courses || {}).filter(awaitingHistory);
  if (waiting.length) {
    let loaded;
    const load = () => (loaded ||= loadHistory(context)); // One page load serves all of them.
    for (const record of waiting) {
      const result = await confirmWithRetry({ load, course: record, attempts: 1 });
      if (confirmRecord(state, record, result, stamp())) logHistory(record, result);
    }
    for (const run of state.runs)
      if (run.status === 'history_pending') run.status = runStatus(run.courses);
    saveState(state);
  }
  return waiting.length;
}

async function finishRequiredItems(page, slug, record, gate, state, runStartedAt) {
  const title = record.title;
  const items = await readCourseItems(page, slug);
  for (const item of requiredUnviewedItems(items)) {
    if (/video$/i.test(item.text)) {
      const lesson = { ...item, seconds: lessonSeconds(item.text) };
      let verified = false;
      for (let attempt = 1; attempt <= 2 && !verified; attempt++) {
        try { verified = await viewLesson(page, slug, lesson, title, gate); }
        catch (error) {
          if (error.name === 'AuthError') throw error;
          log('Required video retry failed', { courseTitle: title, item: item.title, attempt, error: error.message });
        }
      }
      if (!verified) throw new Error('Required video still not marked viewed: ' + item.title);
      recordViewed(record, lesson, { at: stamp(), date: localDate(), runStartedAt,
        counted: contentLessons([lesson]).length > 0 });
      saveState(state);
      log('Required video marked viewed after recheck', { courseTitle: title, item: item.title });
      continue;
    }
    if (!item.path.includes('/articles/'))
      throw new Error('Unviewed required course item needs inspection: ' + item.title);
    await page.goto(item.href, { waitUntil: 'domcontentloaded' });
    await waitForToc(page);
    let marked = false;
    for (let attempt = 0; attempt < 5; attempt++) {
      await sleep(2000);
      marked = (await readCourseItems(page, slug)).find((entry) => entry.path === item.path)?.completed === true;
      if (marked) break;
    }
    if (!marked) throw new Error('Article not marked viewed by LinkedIn: ' + item.title);
    log('Required article marked viewed', { courseTitle: title, item: item.title });
  }
  // LinkedIn can show an article as Viewed on its page before the whole-course
  // table of contents catches up. Recheck that table before failing the run.
  let remaining;
  for (let attempt = 0; attempt < 5; attempt++) {
    remaining = requiredUnviewedItems(await readCourseItems(page, slug));
    if (!remaining.length) break;
    if (attempt < 4) await sleep(2000);
  }
  if (remaining.length) throw new Error(remaining.length + ' required course items not marked viewed by LinkedIn: '
    + remaining.map((item) => item.title).join('; '));
  log('All required course items marked viewed', { title });
}

async function playCourse(page, record, state, gate, { runStartedAt, resumed }) {
  const { slug, lessons } = await lessonsFor(page);
  // Every video is played so LinkedIn can complete the course; trailers never count towards minutes.
  const content = new Set(contentLessons(lessons));
  const { videoMinutes } = tocProgress(lessons);
  // A directly selected reading course can have only a short format-note trailer.
  if (record.catalogMinutes > 0 && !hasVideoContent(videoMinutes, record.catalogMinutes))
    throw new Error('Only ' + videoMinutes + ' of ' + record.catalogMinutes + ' catalog minutes are course video');
  const alreadyViewed = lessons.filter((lesson) => lesson.completed).length;
  log('Course lessons found', { title: record.title, count: lessons.length, alreadyViewed, videoMinutes, resumed });
  await watchCourse({
    record,
    lessons,
    isContent: (lesson) => content.has(lesson),
    view: async (lesson, attempt) => {
      const verified = await viewLesson(page, slug, lesson, record.title, gate);
      if (!verified) log('Lesson not marked viewed', { courseTitle: record.title, lesson: lesson.title, attempt });
      return verified;
    },
    save: () => saveState(state),
    runStartedAt,
    resumed: resumed || content.size === 0 || alreadyViewed === lessons.length,
    clock: () => ({ at: stamp(), date: localDate() }),
    onViewed: (lesson) => log('Lesson marked viewed', { courseTitle: record.title, lesson: lesson.title }),
    onError: async (lesson, attempt, error) => {
      log('Lesson attempt failed', { courseTitle: record.title, lesson: lesson.title, attempt, error: error.message });
      await sleep(30_000); // Give a network drop time to pass.
    }
  });
  await finishRequiredItems(page, slug, record, gate, state, runStartedAt);
  state.playedTitles ||= [];
  if (!state.playedTitles.includes(record.title)) state.playedTitles.push(record.title);
  saveState(state);
  log('All course videos marked viewed', { title: record.title, lessons: lessons.length, alreadyViewed });
}

// Course URLs of earlier selections, taken from this runner's own log.
function openedCourseURLs() {
  const urls = {};
  const lines = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8').split('\n') : [];
  for (const line of lines) {
    if (!line.includes('"Opened course"')) continue;
    try {
      const { title, url } = JSON.parse(line);
      urls[title] = url;
    } catch { /* a partly written line */ }
  }
  return urls;
}

// Reopens previously selected, unfinished courses through their normal course pages.
async function reopenUnfinished(context, state) {
  const resumed = [];
  for (const record of unfinishedCourses(state)) {
    const page = await context.newPage();
    try {
      await page.goto(record.url, { waitUntil: 'domcontentloaded' });
      await waitForToc(page);
      await sleep(5000); // Let the Viewed markers render.
      const found = tocProgress((await lessonsFor(page)).lessons);
      if (!hasVideoContent(found.videoMinutes, record.catalogMinutes)) {
        record.status = 'ineligible';
        log('Dropped course without video content', { title: record.title, videoMinutes: found.videoMinutes });
        await page.close();
      } else resumed.push({ record, page, resumed: true, unviewedMinutes: found.unviewedMinutes });
    } catch (error) {
      await page.close();
      if (error.name === 'AuthError') throw error;
      record.lastError = redact(error.message);
      log('Unfinished course could not be reopened', { title: record.title, error: error.message });
    }
    saveState(state);
  }
  return resumed;
}

// Opens new HIEC LinkedIn courses until their unviewed video covers "target" minutes.
async function selectNewCourses(context, catalog, state, run, target, maxCourses = 4) {
  const used = [...Object.values(state.courses || {}).map((record) => record.title), ...(state.playedTitles || []),
    ...(state.partlyViewedTitles || []), ...(state.noVideoTitles || [])];
  const candidates = await catalogCandidates(catalog, new Set(used.map((x) => x.toLowerCase())));
  const accepted = await selectFreshCourses({
    candidates,
    target,
    maxCourses,
    inspect: async (item) => {
      const page = await openCourse(context, catalog, item);
      try {
        await sleep(5000); // Let the Viewed markers render.
        return { page, ...tocProgress((await lessonsFor(page)).lessons) };
      } catch (error) {
        await page.close();
        throw error;
      }
    },
    reject: async (item, found, reason) => {
      const skipped = { title: item.title, reason, catalogMinutes: item.minutes, videoMinutes: found.videoMinutes,
        viewedVideos: found.viewedVideos };
      run.skipped.push(skipped);
      const list = reason === 'partly_viewed' ? 'partlyViewedTitles' : 'noVideoTitles';
      state[list] = [...new Set([...(state[list] || []), item.title])];
      saveState(state);
      log('Skipped course', skipped);
      await found.page.close();
    },
    release: async (entry) => entry.page.close(),
    onError: async (item, error) => log('Course could not be opened', { title: item.title, error: error.message })
  });
  return accepted.map(({ item, page, unviewedMinutes }) => ({ page, resumed: false, unviewedMinutes,
    record: selectCourse(state, { slug: courseSlugOf(page.url()), title: item.title, catalogMinutes: item.minutes }, stamp()) }));
}

async function start() {
  return withLock(async () => {
    const state = readState();
    const run = { date: localDate(), startedAt: stamp(), status: 'running', courses: [], skipped: [] };
    const seeded = seedLedger(state, openedCourseURLs());
    if (seeded.added.length || seeded.missing.length) log('Earlier selections recorded', seeded);
    state.runs.push(run);
    saveState(state);
    activeState = state;
    let context;
    let stopServing;
    try {
      context = await browser(true);
      const catalog = await context.newPage();
      try {
        const { hours, points, hoursText } = await readPoints(catalog);
        run.baseline = { hours, points, month: cardMonth(hoursText), at: stamp() };
        log('EC Points baseline', run.baseline);
      } catch (error) { log('EC Points baseline unavailable', { kind: error.name, error: error.message }); }
      try { await recheckHistory(context, state); }
      catch (error) { log('Learning History recheck failed', { error: error.message }); }

      // Unfinished selections come first; new courses only make up the rest of today's target.
      const resumed = await reopenUnfinished(context, state);
      run.viewedEarlierTodayMinutes = dayMinutes(state, run.date);
      const resumedMinutes = resumed.reduce((sum, entry) => sum + plannedMinutes(entry.record, entry.unviewedMinutes), 0);
      const remainingTarget = freshTarget(targetMinutes, run.viewedEarlierTodayMinutes, resumedMinutes);
      const target = oneExtraCourse ? Math.max(remainingTarget, 60) : remainingTarget;
      let fresh = [];
      if (target) {
        try { fresh = await selectNewCourses(context, catalog, state, run, target, oneExtraCourse ? 1 : 4); }
        catch (error) { log('New course selection failed', { kind: error.name, error: error.message }); }
      }
      const entries = [...resumed, ...fresh];
      run.courses = entries.map(({ record, resumed: again, unviewedMinutes }) => ({ title: record.title, slug: record.slug,
        resumed: again, catalogMinutes: record.catalogMinutes, unviewedVideoMinutes: unviewedMinutes, status: 'pending' }));
      run.unviewedVideoMinutes = run.courses.reduce((sum, course) => sum + course.unviewedVideoMinutes, 0);
      const planned = run.viewedEarlierTodayMinutes + resumedMinutes +
        fresh.reduce((sum, entry) => sum + entry.unviewedMinutes, 0);
      run.shortfallMinutes = Math.max(0, targetMinutes - planned);
      saveState(state);
      log('Daily plan selected', { date: run.date, courses: run.courses, viewedEarlierTodayMinutes: run.viewedEarlierTodayMinutes,
        resumedMinutes, newCourseTargetMinutes: target, targetMinutes, oneExtraCourse, shortfallMinutes: run.shortfallMinutes });
      if (run.shortfallMinutes)
        log('Target not reachable', { targetMinutes, plannedMinutes: planned, shortfallMinutes: run.shortfallMinutes,
          skipped: run.skipped.length });
      if (oneExtraCourse && fresh.length !== 1) throw new Error('One extra course could not be selected');
      if (!entries.length && run.shortfallMinutes) throw new Error('No course available to play');
      await saveAuth(context);
      stopServing = serveReviewRequests({
        requestPath: reviewRequestPath,
        read: async () => {
          const page = await context.newPage();
          try { await recordReview(page, state); }
          finally { await page.close(); }
        },
        onError: (error) => log('Review during run failed', { kind: error.name, error: error.message })
      });
      const gate = createGate(startConcurrency);
      log('Playback starting', { courses: entries.length, concurrency: gate.limit });
      const confirmations = [];
      // Workers take courses in order, so resumed ones start first. One failure does not stop the others.
      const queue = entries.map((entry, index) => ({ ...entry, course: run.courses[index] }));
      const playOne = async ({ record, page, resumed: again, course }) => {
        try {
          await playCourse(page, record, state, gate, { runStartedAt: run.startedAt, resumed: again });
          Object.assign(course, { status: 'videos_viewed', videosViewedAt: record.videosViewedAt,
            creditedMinutes: courseMinutes(record) });
        } catch (error) {
          record.lastError = redact(error.message);
          Object.assign(course, { status: 'failed', error: record.lastError });
          log('Course failed', { title: course.title, kind: error.name, error: error.message });
        }
        course.newlyViewedMinutes = runMinutes(record, run.startedAt);
        record.runsWithoutProgress = course.newlyViewedMinutes || course.status === 'videos_viewed'
          ? 0 : (record.runsWithoutProgress || 0) + 1;
        saveState(state);
        await page.close();
        // A history problem leaves the course pending; it never turns viewed videos into a failure.
        if (course.status === 'videos_viewed')
          confirmations.push(confirmCourse(context, record, state)
            .catch((error) => log('Learning History check failed', { title: course.title, error: error.message })));
      };
      await Promise.all(Array.from({ length: startConcurrency }, async () => {
        while (queue.length) await playOne(queue.shift());
      }));
      await Promise.all(confirmations);
      run.newlyViewedMinutes = run.courses.reduce((sum, course) => sum + (course.newlyViewedMinutes || 0), 0);
      run.dayNewMinutes = dayMinutes(state, run.date);
      run.targetMet = run.dayNewMinutes >= targetMinutes;
      run.status = run.courses.length ? runStatus(run.courses) : 'completed';
      const confirmed = run.courses.filter((course) => course.status === 'history_confirmed').length;
      if (!['completed', 'history_pending'].includes(run.status) || !run.targetMet) process.exitCode = 1;
      log('Daily run finished', { date: run.date, status: run.status, historyConfirmed: confirmed, planned: run.courses.length,
        newlyViewedMinutes: run.newlyViewedMinutes, dayNewMinutes: run.dayNewMinutes, targetMet: run.targetMet });
    } catch (error) {
      run.status = 'failed';
      run.error = redact(error.message);
      log('Daily run failed', { kind: error.name, error: error.message });
      process.exitCode = 1;
    } finally {
      run.finishedAt = stamp();
      saveState(state);
      await stopServing?.();
      await context?.close();
    }
  });
}

// The EC Points cards are custom controls with role="button"; values show "..." while loading.
async function readPoints(page, timeout = 90000) {
  await page.goto(pointsURL, { waitUntil: 'domcontentloaded' });
  const cards = {
    hours: page.getByRole('button', { name: /Learning hours \(/i }),
    points: page.getByRole('button', { name: /Points \(/i })
  };
  const deadline = Date.now() + timeout;
  let previous = '';
  let phase = 'cards not found';
  while (Date.now() < deadline) {
    await sleep(3000);
    if (isLoginUrl(page.url())) { phase = 'login'; continue; } // SSO may bounce through and return.
    const read = (locator) => locator.innerText({ timeout: 1000 }).catch(() => null);
    const hoursText = await read(cards.hours);
    const pointsText = await read(cards.points);
    if (hoursText === null || pointsText === null) { phase = 'cards not found'; previous = ''; continue; }
    const hours = parseCardValue(hoursText, 'hours');
    const points = parseCardValue(pointsText, 'points');
    if (hours === null || points === null) { phase = 'values still loading'; previous = ''; continue; }
    // Require two identical readings before trusting the numbers.
    const current = hours + '|' + points;
    if (current === previous) {
      const completedText = await page.getByText(/Completed courses:/i).first()
        .evaluate((node) => (node.innerText.match(/\d/) ? node : node.parentElement).innerText, null, { timeout: 2000 })
        .catch(() => '');
      return { hours, points, hoursText, pointsText, completedText: completedText.replace(/\s+/g, ' ').trim() };
    }
    previous = current;
    phase = 'values unstable';
  }
  if (phase === 'login') throw new AuthError('HIEC', page.url());
  throw new Error('EC Points not readable: ' + phase + ' at ' + safeUrl(page.url()));
}

async function recordReview(page, state) {
  const values = await readPoints(page);
  const result = { date: localDate(), ...values, checkedAt: stamp() };
  state.lastReview = result;
  saveState(state);
  log('Evening review', result);
  try { await recheckHistory(page.context(), state); }
  catch (error) { log('Learning History recheck failed', { error: error.message }); }
  for (const run of checkRecording(state.runs || [], { hours: result.hours, month: cardMonth(result.hoursText) })) {
    const bug = ['not_recorded', 'partially_recorded'].includes(run.ecCheck.status);
    log(bug ? 'BUG: completed learning not recorded in EC Points' : 'EC Points comparison', { date: run.date, ...run.ecCheck });
  }
  saveState(state);
  return result;
}

async function review() {
  const result = await waitForReview({
    requestPath: reviewRequestPath,
    readState,
    onWait: () => log('Review waiting for the active run to read EC Points'),
    runOwn: () => withLock(async () => {
      const context = await browser(true);
      try {
        const values = await recordReview(await context.newPage(), readState());
        await saveAuth(context);
        return values;
      } finally { await context.close(); }
    })
  });
  console.log('Learning hours: ' + result.hours);
  console.log('Points: ' + result.points);
  console.log(result.completedText);
}

// Plays a single lesson end to end and checks LinkedIn's Viewed marker. This does change course progress.
async function lessonCheck(lessonURL) {
  if (!lessonURL) throw new Error('Usage: node automation.mjs lesson <linkedin-lesson-url>');
  return withLock(async () => {
    const context = await browser(true);
    try {
      const page = await context.newPage();
      await page.goto(lessonURL, { waitUntil: 'domcontentloaded' });
      const { slug, lessons } = await lessonsFor(page);
      const lesson = lessons.find((entry) => entry.path === new URL(lessonURL).pathname);
      if (!lesson) throw new Error('That URL is not a video lesson of ' + slug);
      if (lesson.completed) throw new Error('Lesson is already marked viewed; choose an unviewed one');
      const verified = await viewLesson(page, slug, lesson, slug, createGate(1));
      const state = readState();
      const record = state.courses?.[slug];
      if (verified && record) {
        recordViewed(record, lesson, { at: stamp(), date: localDate(), runStartedAt: null,
          counted: contentLessons([lesson]).length > 0 });
        saveState(state);
      }
      log('Lesson check', { slug, lesson: lesson.title, markedViewed: verified });
      if (!verified) process.exitCode = 1;
    } finally { await context.close(); }
  });
}

// Complete one course discovered directly on LinkedIn Learning when the HIEC catalog is unavailable.
// This records LinkedIn evidence separately from any later EC Points check.
async function directCourse(inputURL, title) {
  if (!inputURL || !title) throw new Error('Usage: node automation.mjs direct <linkedin-course-url> <title>');
  const input = new URL(inputURL);
  const slug = courseSlugOf(input.href);
  if (input.origin !== 'https://www.linkedin.com' || !slug)
    throw new Error('Expected a LinkedIn Learning course URL');
  return withLock(async () => {
    const state = readState();
    const run = { date: localDate(), startedAt: stamp(), status: 'running', source: 'linkedin_direct',
      courses: [], skipped: [] };
    state.runs.push(run);
    saveState(state);
    let context;
    try {
      context = await browser(true);
      const page = await context.newPage();
      await page.goto('https://www.linkedin.com/learning/' + slug, { waitUntil: 'domcontentloaded' });
      const found = await lessonsFor(page);
      if (found.slug !== slug) throw new Error('LinkedIn opened another course');
      const { videoMinutes, unviewedMinutes } = tocProgress(found.lessons);
      if (unviewedMinutes <= 0 && !requiredUnviewedItems(await readCourseItems(page, slug)).length)
        throw new Error('Course has no new video minutes or required items');
      const record = selectCourse(state, { slug, title, catalogMinutes: videoMinutes }, run.startedAt);
      const course = { title, slug, catalogMinutes: videoMinutes, unviewedVideoMinutes: unviewedMinutes,
        status: 'pending', source: 'linkedin_direct' };
      run.courses.push(course);
      saveState(state);
      log('Direct LinkedIn course selected', { title, slug, videoMinutes, unviewedMinutes });
      await playCourse(page, record, state, createGate(1), { runStartedAt: run.startedAt, resumed: false });
      Object.assign(course, { status: 'videos_viewed', videosViewedAt: record.videosViewedAt,
        creditedMinutes: courseMinutes(record), newlyViewedMinutes: runMinutes(record, run.startedAt) });
      saveState(state);
      await page.close();
      await confirmCourse(context, record, state);
      run.newlyViewedMinutes = course.newlyViewedMinutes;
      run.dayNewMinutes = dayMinutes(state, run.date);
      run.status = runStatus(run.courses);
      if (run.status !== 'completed') process.exitCode = 1;
      log('Direct LinkedIn course finished', { title, status: run.status,
        newlyViewedMinutes: run.newlyViewedMinutes, dayNewMinutes: run.dayNewMinutes });
    } catch (error) {
      run.status = 'failed';
      run.error = redact(error.message);
      log('Direct LinkedIn course failed', { title, kind: error.name, error: error.message });
      process.exitCode = 1;
    } finally {
      run.finishedAt = stamp();
      saveState(state);
      await context?.close();
    }
  });
}

// Read-only recheck of Learning History; with a title, reports whether that exact course is listed.
async function history(title) {
  return withLock(async () => {
    const context = await browser(true);
    try {
      if (title) {
        const result = await confirmWithRetry({ load: () => loadHistory(context), course: { title }, attempts: 1 });
        log('Learning History lookup', { title, ...result });
      } else if (!await recheckHistory(context, readState())) log('No course is waiting for Learning History');
    } finally { await context.close(); }
  });
}

// Read-only: never clicks "Start learning", plays video, or writes run state.
async function smoke(courseURL) {
  return withLock(async () => {
    const context = await browser(true);
    try {
      const page = await context.newPage();
      const { hours, points, completedText } = await readPoints(page);
      log('Smoke: EC Points readable', { hours, points, completedText });
      const state = readState();
      const used = new Set([...(state.playedTitles || []), ...(state.partlyViewedTitles || []), ...(state.noVideoTitles || [])].map((x) => x.toLowerCase()));
      const plan = chooseCourses((await catalogCandidates(page, used)).slice(-40), targetMinutes, 4);
      if (!plan) throw new Error('No eligible plan');
      log('Smoke: provisional plan (viewed lessons are checked only by start)', { courses: plan.courses, catalogMinutes: plan.total });
      await openDrawer(page, plan.courses.at(-1));
      log('Smoke: drawer has Start learning', { title: plan.courses.at(-1).title });
      await openCatalog(page, 2);
      log('Smoke: catalog pagination reaches page 2');
      if (courseURL) {
        await page.goto(courseURL, { waitUntil: 'domcontentloaded' });
        const { slug, lessons } = await lessonsFor(page);
        log('Smoke: LinkedIn contents', { slug, videos: lessons.length, ...tocProgress(lessons) });
      }
    } finally { await context.close(); }
  });
}

watchParent(Number(process.env.HIEC_PARENT_PID), () => {
  log('Task wrapper was stopped; exiting');
  process.exit(1);
});

const command = process.argv[2];
try {
  if (command === 'setup') await setup(process.argv.slice(3));
  else if (command === 'start') await start();
  else if (command === 'review') await review();
  else if (command === 'smoke') await smoke(process.argv[3]);
  else if (command === 'history') await history(process.argv[3]);
  else if (command === 'lesson') await lessonCheck(process.argv[3]);
  else if (command === 'direct') await directCourse(process.argv[3], process.argv[4]);
  else if (command === 'status') {
    if (!lockHolder(lockPath)) await withLock(async () => {});
    console.log(JSON.stringify(readState(), null, 2));
  }
  else throw new Error('Usage: node automation.mjs <setup|start|direct|review|status|smoke|lesson|history>');
} catch (error) {
  log('Command failed', { command, kind: error.name, error: error.message });
  process.exitCode = 1;
}
