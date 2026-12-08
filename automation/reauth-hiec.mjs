import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { resolveStateDir } from './paths.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const profileDir = path.join(resolveStateDir(here), 'chrome-profile');
const pointsURL = 'https://member.hiec.com.vn/ec/ec-points';
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const context = await chromium.launchPersistentContext(profileDir, {
  executablePath: chromePath,
  headless: false,
  viewport: { width: 1440, height: 900 },
  acceptDownloads: false
});

try {
  const page = await context.newPage();
  await page.goto(pointsURL, { waitUntil: 'domcontentloaded' });
  const alreadySignedIn = new URL(page.url()).hostname === 'member.hiec.com.vn'
    && await page.getByRole('link', { name: 'EC Points' }).isVisible().catch(() => false);
  if (!alreadySignedIn) {
    const fpt = page.getByRole('button', { name: 'FPT Software' });
    const fptVisible = await fpt.waitFor({ state: 'visible', timeout: 30000 }).then(() => true).catch(() => false);
    if (fptVisible) {
      console.log('HIEC session expired; clicking FPT Software sign-in');
      await fpt.click();
    }
  }
  const signedIn = await page.waitForURL((url) => url.hostname === 'member.hiec.com.vn' && url.pathname.startsWith('/ec/'), { timeout: 60000, waitUntil: 'domcontentloaded' }).then(() => true).catch(() => false);
  if (signedIn) {
    await page.getByRole('link', { name: 'EC Points' }).waitFor({ timeout: 30000 });
    console.log('HIEC signed-in page verified');
  } else {
    const pagePaths = context.pages().map((tab) => { const url = new URL(tab.url()); return url.origin + url.pathname; });
    const buttons = (await page.getByRole('button').allTextContents()).map((label) => label.trim()).filter(Boolean).slice(0, 12);
    console.log(JSON.stringify({ pagePaths, buttons }));
    throw new Error('HIEC sign-in did not reach EC Points');
  }
} finally {
  await context.close();
}
