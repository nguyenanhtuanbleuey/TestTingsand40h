import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { resolveStateDir } from './paths.mjs';
import { collectHistory, findCompletion, historyURL } from './history.mjs';
import { acquireLock, releaseLock } from './lifecycle.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const stateDir = resolveStateDir(here);
const lockPath = path.join(stateDir, 'run.lock');
acquireLock(lockPath);
process.on('exit', () => releaseLock(lockPath));
const state = JSON.parse(fs.readFileSync(path.join(stateDir, 'state.json'), 'utf8'));
const latestOnly = process.argv.includes('--latest-run');
const latestSlugs = new Set((state.runs?.at(-1)?.courses || []).map((course) => course.slug));
const records = Object.values(state.courses || {}).filter((record) =>
  process.argv.includes('--all') || (latestOnly ? latestSlugs.has(record.slug) : record.status !== 'history_confirmed'));
if (latestOnly && records.length === 0) throw new Error('Latest run has no selected courses to audit');
const context = await chromium.launchPersistentContext(path.join(stateDir, 'chrome-profile'), {
  executablePath: process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  viewport: { width: 1440, height: 900 },
  acceptDownloads: false
});
await context.addInitScript(() => {
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () { return window.hiecPlay ? play.call(this) : Promise.resolve(); };
  document.addEventListener('play', (event) => { if (!window.hiecPlay) event.target.pause(); }, true);
});

const results = [];
try {
  const historyPage = await context.newPage();
  await historyPage.goto(historyURL, { waitUntil: 'domcontentloaded' });
  const history = await collectHistory(historyPage);
  await historyPage.close();
  for (const record of records) {
    const result = { title: record.title, slug: record.slug, stateStatus: record.status,
      history: findCompletion(history.cards, record), historyComplete: history.complete };
    result.similarHistoryCards = history.cards.filter((card) =>
      card.title.toLowerCase().includes(record.title.split(' ')[0].toLowerCase()))
      .map((card) => ({ title: card.title, path: card.path, text: card.text.replace(/\s+/g, ' ').slice(0, 180) }));
    const page = await context.newPage();
    try {
      await page.goto(record.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.locator('a.classroom-toc-item__link').first().waitFor({ state: 'attached', timeout: 60000 });
      await page.waitForTimeout(4000);
      const collapsed = page.locator('.classroom-toc-section button[aria-expanded="false"]');
      for (let n = await collapsed.count(); n > 0 && await collapsed.count(); n--) await collapsed.first().click({ timeout: 5000 });
      const lessons = await page.locator('a.classroom-toc-item__link').evaluateAll((anchors, slug) => anchors
        .filter((anchor) => new URL(anchor.href).pathname.startsWith('/learning/' + slug + '/')
          && /video$/i.test((anchor.textContent || '').trim()))
        .map((anchor) => ({ title: (anchor.textContent || '').replace(/\s+/g, ' ').trim(),
          path: new URL(anchor.href).pathname,
          viewed: anchor.hasAttribute('data-live-test-classroom-toc-item-completed') })), record.slug);
      result.totalVideos = lessons.length;
      result.viewedVideos = lessons.filter((lesson) => lesson.viewed).length;
      result.unviewed = lessons.filter((lesson) => !lesson.viewed);
      const items = await page.locator('a.classroom-toc-item__link').evaluateAll((anchors, slug) => anchors
        .filter((anchor) => new URL(anchor.href).pathname.startsWith('/learning/' + slug + '/'))
        .map((anchor) => ({ title: (anchor.textContent || '').replace(/\s+/g, ' ').trim(),
          path: new URL(anchor.href).pathname,
          viewed: anchor.hasAttribute('data-live-test-classroom-toc-item-completed') })), record.slug);
      result.totalItems = items.length;
      result.viewedItems = items.filter((item) => item.viewed).length;
      result.unviewedItems = items.filter((item) => !item.viewed);
      result.completionControls = await page.locator('button, a').evaluateAll((elements) => elements
        .map((element) => ({ text: (element.innerText || element.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim(),
          href: element.tagName === 'A' ? new URL(element.href).origin + new URL(element.href).pathname : null }))
        .filter((item) => /complet|certificate|progress|finish|mark done/i.test(item.text)).slice(0, 20));
      if (!result.history.confirmed) await page.screenshot({ path: path.join(stateDir, 'pending-course-audit.png') });
    } catch (error) { result.error = error.message; }
    finally { await page.close(); }
    results.push(result);
    console.log(JSON.stringify(result));
  }
  fs.writeFileSync(path.join(stateDir, latestOnly ? 'completion-audit-latest.json' : 'completion-audit.json'), JSON.stringify({ checkedAt: new Date().toISOString(),
    historyComplete: history.complete, historyCardCount: history.cards.length, results }, null, 2));
} finally { await context.close(); releaseLock(lockPath); }
