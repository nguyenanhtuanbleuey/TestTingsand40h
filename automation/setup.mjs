// Option parsing and sign-in verification for "setup", kept testable without a browser.

export function parseSetupArgs(args) {
  const unknown = args.filter((arg) => arg !== '--hiec-only');
  if (unknown.length) throw new Error('Unknown setup option: ' + unknown.join(' '));
  return { hiecOnly: args.includes('--hiec-only') };
}

const hostOf = (url) => {
  try { return new URL(url).hostname; }
  catch { return ''; }
};

async function signedIn(pages, host, link) {
  for (const page of pages)
    if (hostOf(page.url()) === host && await page.getByRole('link', { name: link }).count()) return true;
  return false;
}

export async function verifySignIn(pages, { hiecOnly }) {
  if (!await signedIn(pages, 'member.hiec.com.vn', /EC Points/i)) throw new Error('HIEC login not verified');
  if (!hiecOnly && !await signedIn(pages, 'www.linkedin.com', /My Content/i))
    throw new Error('LinkedIn Learning login not verified');
}

// Drops saved HIEC entries so an expired session is not replayed over a fresh sign-in. Other sites are kept.
export function withoutHiec(auth) {
  const isHiec = (host) => /(^|\.)hiec\.com\.vn$/.test(String(host).replace(/^\./, ''));
  return {
    cookies: (auth.cookies || []).filter((cookie) => !isHiec(cookie.domain)),
    origins: (auth.origins || []).filter((entry) => !isHiec(hostOf(entry.origin)))
  };
}
