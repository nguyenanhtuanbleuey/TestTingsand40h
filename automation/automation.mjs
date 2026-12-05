import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline/promises';
import { chromium } from 'playwright-core';
import { chooseCourses, contentLessons, courseSlugOf, durationFromCard, hasVideoContent, isKnownPartial, isLoginUrl, lessonSeconds, parseCardValue, redact,
  safeUrl, selectFreshCourses, tocProgress } from './core.mjs';
import { serveReviewRequests, waitForReview, watchParent } from './handoff.mjs';
import { resolveStateDir } from './paths.mjs';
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
const targetMinutes = 480;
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
  fs.renameSync(temp, statePath);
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

async function browser(headless) {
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
  const auth = readAuth();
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

async function setup() {
  const context = await browser(false);
  try {
    await context.newPage().then((page) => page.goto(hiecURL));
    await context.newPage().then((page) => page.goto(linkedinURL));
    console.log('\nSign in to HIEC and LinkedIn Learning in the Chrome windows just opened.');
    const input = readline.createInterface({ input: process.stdin, output: process.stdout });
    await input.question('Press Enter here after both sites show your signed-in account: ');
    input.close();
    const hiec = context.pages().find((page) => page.url().includes('member.hiec.com.vn'));
    const linkedin = context.pages().find((page) => page.url().includes('linkedin.com'));
    if (!hiec || !(await hiec.getByRole('link', { name: /EC Points/i }).count())) throw new Error('HIEC login not verified');
    if (!linkedin || !(await linkedin.getByRole('link', { name: /My Content/i }).count())) throw new Error('LinkedIn Learning login not verified');
    await saveAuth(context);
    log('Profile setup complete');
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
  for (let pageNo = 1; pageNo <= 10; pageNo++) {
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
async function readToc(page, slug) {
  const collapsed = page.locator('.classroom-toc-section button[aria-expanded="false"]');
  for (let n = await collapsed.count(); n > 0 && await collapsed.count(); n--) await collapsed.first().click({ timeout: 5000 });
  return page.locator('a.classroom-toc-item__link').evaluateAll((anchors, courseSlug) => anchors
    .filter((anchor) => new URL(anchor.href).pathname.startsWith('/learning/' + courseSlug + '/') && /video$/i.test((anchor.textContent || '').trim()))
    .map((anchor) => ({
      title: (anchor.textContent || '').replace(/\s+/g, ' ').replace(/\((?:Viewed|In progress)\)/i, '').trim(),
      href: anchor.href,
      path: new URL(anchor.href).pathname,
      completed: anchor.hasAttribute('data-live-test-classroom-toc-item-completed'),
      text: (anchor.textContent || '').replace(/\s+/g, ' ').trim()
    })), slug)
    .then((lessons) => lessons.map(({ text, ...lesson }) => ({ ...lesson, seconds: lessonSeconds(text) })));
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

async function playCourse(page, item, state, gate) {
  const found = await lessonsFor(page);
  const { slug } = found;
  // Trailers are neither played nor counted.
  const lessons = contentLessons(found.lessons);
  const { videoMinutes } = tocProgress(lessons);
  if (!hasVideoContent(videoMinutes, item.minutes))
    throw new Error('Only ' + videoMinutes + ' of ' + item.minutes + ' catalog minutes are course video');
  const alreadyViewed = lessons.filter((lesson) => lesson.completed).length;
  log('Course lessons found', { title: item.title, count: lessons.length, alreadyViewed, videoMinutes });
  const unverified = [];
  const newlyViewed = [];
  let failedInARow = 0;
  for (const lesson of lessons) {
    if (lesson.completed) continue;
    let verified = false;
    for (let attempt = 1; attempt <= 2 && !verified; attempt++) {
      try {
        verified = await viewLesson(page, slug, lesson, item.title, gate);
        if (!verified) log('Lesson not marked viewed', { courseTitle: item.title, lesson: lesson.title, attempt });
      } catch (error) {
        if (error.name === 'AuthError') throw error;
        log('Lesson attempt failed', { courseTitle: item.title, lesson: lesson.title, attempt, error: error.message });
        await sleep(30_000); // Give a network drop time to pass.
      }
    }
    if (verified) {
      newlyViewed.push(lesson);
      log('Lesson marked viewed', { courseTitle: item.title, lesson: lesson.title });
    } else unverified.push(lesson.title);
    failedInARow = verified ? 0 : failedInARow + 1;
    if (failedInARow >= 3) throw new Error('Stopped after 3 lessons in a row could not be viewed');
  }
  if (unverified.length) throw new Error(unverified.length + ' of ' + lessons.length + ' videos not marked viewed by LinkedIn');
  if (!newlyViewed.length) throw new Error('No video was newly viewed in this run');
  const result = { newlyViewedVideos: newlyViewed.length,
    newlyViewedMinutes: Math.floor(newlyViewed.reduce((sum, lesson) => sum + lesson.seconds, 0) / 60) };
  state.playedTitles ||= [];
  if (!state.playedTitles.includes(item.title)) state.playedTitles.push(item.title);
  saveState(state);
  log('All course videos marked viewed', { title: item.title, lessons: lessons.length, alreadyViewed, ...result });
  return result;
}

async function start() {
  return withLock(async () => {
    const state = readState();
    const run = { date: localDate(), startedAt: stamp(), status: 'running', courses: [] };
    state.runs.push(run);
    saveState(state);
    activeState = state;
    let context;
    let stopServing;
    try {
      context = await browser(true);
      const catalog = await context.newPage();
      const used = [...(state.playedTitles || []), ...(state.partlyViewedTitles || []), ...(state.noVideoTitles || [])];
      const candidates = await catalogCandidates(catalog, new Set(used.map((x) => x.toLowerCase())));
      run.skipped = [];
      const fail = (index, error) => {
        Object.assign(run.courses[index], { status: 'failed', error: redact(error.message) });
        saveState(state);
        log('Course failed', { title: run.courses[index].title, kind: error.name, error: error.message });
      };
      const accepted = await selectFreshCourses({
        candidates,
        target: targetMinutes,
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
      if (!accepted.length) throw new Error('No unviewed LinkedIn course could be opened from the catalog');
      run.courses = accepted.map(({ item, unviewedMinutes }) =>
        ({ title: item.title, catalogMinutes: item.minutes, unviewedVideoMinutes: unviewedMinutes, status: 'pending' }));
      run.catalogMinutes = run.courses.reduce((sum, course) => sum + course.catalogMinutes, 0);
      run.unviewedVideoMinutes = run.courses.reduce((sum, course) => sum + course.unviewedVideoMinutes, 0);
      run.shortfallMinutes = Math.max(0, targetMinutes - run.unviewedVideoMinutes);
      saveState(state);
      log('Daily plan selected', { date: run.date, courses: run.courses, catalogMinutes: run.catalogMinutes,
        unviewedVideoMinutes: run.unviewedVideoMinutes, targetMinutes, shortfallMinutes: run.shortfallMinutes,
        totalsDiffer: run.catalogMinutes !== run.unviewedVideoMinutes });
      if (run.shortfallMinutes)
        log('Target not reachable', { targetMinutes, verifiedMinutes: run.unviewedVideoMinutes,
          shortfallMinutes: run.shortfallMinutes, skipped: run.skipped.length });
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
      log('Playback starting', { courses: accepted.length, concurrency: gate.limit });
      const opened = accepted.map(({ item, page }, index) => ({ index, item, page }));
      // Each course settles on its own so one failure does not close the browser under the others.
      await Promise.all(opened.map(async ({ index, item, page }) => {
        try {
          Object.assign(run.courses[index], await playCourse(page, item, state, gate), { status: 'videos_viewed' });
          saveState(state);
        } catch (error) { fail(index, error); }
      }));
      run.newlyViewedMinutes = run.courses.reduce((sum, course) => sum + (course.newlyViewedMinutes || 0), 0);
      const done = run.courses.filter((course) => course.status === 'videos_viewed').length;
      run.status = done === run.courses.length ? 'videos_viewed' : done ? 'partial' : 'failed';
      if (done !== run.courses.length || run.shortfallMinutes) process.exitCode = 1;
      log('Daily run finished', { date: run.date, status: run.status, viewed: done, planned: run.courses.length,
        newlyViewedMinutes: run.newlyViewedMinutes, shortfallMinutes: run.shortfallMinutes });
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
      log('Lesson check', { slug, lesson: lesson.title, markedViewed: verified });
      if (!verified) process.exitCode = 1;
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
  if (command === 'setup') await setup();
  else if (command === 'start') await start();
  else if (command === 'review') await review();
  else if (command === 'smoke') await smoke(process.argv[3]);
  else if (command === 'lesson') await lessonCheck(process.argv[3]);
  else if (command === 'status') {
    if (!lockHolder(lockPath)) await withLock(async () => {});
    console.log(JSON.stringify(readState(), null, 2));
  }
  else throw new Error('Usage: node automation.mjs <setup|start|review|status|smoke|lesson>');
} catch (error) {
  log('Command failed', { command, kind: error.name, error: error.message });
  process.exitCode = 1;
}
