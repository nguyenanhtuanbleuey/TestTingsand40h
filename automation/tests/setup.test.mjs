import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSetupArgs, verifySignIn, withoutHiec } from '../setup.mjs';

const page = (url, links = []) => ({
  url: () => url,
  getByRole: (role, { name }) => ({ count: async () => links.filter((link) => name.test(link)).length })
});
const hiec = page('https://member.hiec.com.vn/ec/course', ['EC Points']);
const linkedin = page('https://www.linkedin.com/learning/', ['My Content']);

test('parses the setup option and refuses unknown ones', () => {
  assert.deepEqual(parseSetupArgs([]), { hiecOnly: false });
  assert.deepEqual(parseSetupArgs(['--hiec-only']), { hiecOnly: true });
  assert.throws(() => parseSetupArgs(['--hiec']), /Unknown setup option/);
});

test('HIEC-only needs just HIEC; normal setup needs both', async () => {
  await verifySignIn([page('about:blank'), hiec], { hiecOnly: true });
  await verifySignIn([hiec, linkedin], { hiecOnly: false });
  await assert.rejects(verifySignIn([hiec], { hiecOnly: false }), /LinkedIn Learning login not verified/);
  await assert.rejects(verifySignIn([linkedin], { hiecOnly: true }), /HIEC login not verified/);
});

test('a HIEC page without the EC Points link, or another host, is not verified', async () => {
  for (const other of [page('https://member.hiec.com.vn/login'),
    page('https://sso.test/login?next=member.hiec.com.vn', ['EC Points'])])
    await assert.rejects(verifySignIn([other], { hiecOnly: true }), /HIEC login not verified/);
});

test('HIEC-only does not restore the old HIEC session but keeps other sites', () => {
  const kept = withoutHiec({
    cookies: [{ domain: '.hiec.com.vn' }, { domain: 'member.hiec.com.vn' }, { domain: '.linkedin.com' }],
    origins: [{ origin: 'https://member.hiec.com.vn' }, { origin: 'https://www.linkedin.com' }]
  });
  assert.deepEqual(kept, { cookies: [{ domain: '.linkedin.com' }], origins: [{ origin: 'https://www.linkedin.com' }] });
});
