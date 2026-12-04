import test from 'node:test';
import assert from 'node:assert/strict';
import { courseSlugOf, durationFromCard, isLoginUrl, parseCardValue, redact, safeUrl } from '../core.mjs';

test('reads EC card values and rejects loading placeholders', () => {
  assert.equal(parseCardValue('LEARNING HOURS (DEC)\n\nView details\n\n0h', 'hours'), 0);
  assert.equal(parseCardValue('LEARNING HOURS (DEC)\n\nView details\n\n7.5h', 'hours'), 7.5);
  assert.equal(parseCardValue('Learning hours (Dec) View details right 8h', 'hours'), 8);
  assert.equal(parseCardValue('POINTS (DEC)\n\nView details\n\n0', 'points'), 0);
  assert.equal(parseCardValue('Points (Dec) View details right 12', 'points'), 12);
  assert.equal(parseCardValue('LEARNING HOURS (DEC)\n\nView details\n\n...', 'hours'), null);
  assert.equal(parseCardValue('POINTS (DEC)\n\nView details\n\n...', 'points'), null);
  assert.equal(parseCardValue('POINTS (DEC)\n\nView details', 'points'), null);
});

test('reads the standalone duration line of a catalog card', () => {
  assert.equal(durationFromCard('LinkedIn Learning\ndbt Essential Training\n2h 1m\nBeginner\nEN'), 121);
  assert.equal(durationFromCard('LinkedIn Learning\nLearn X in 5m a day\nEN'), 0);
});

test('recognises login redirects', () => {
  assert.ok(isLoginUrl('https://hiec.com.vn/login'));
  assert.ok(isLoginUrl('https://www.linkedin.com/uas/login?x=1'));
  assert.ok(isLoginUrl('https://www.linkedin.com/checkpoint/challenge/abc'));
  assert.ok(isLoginUrl('https://www.linkedin.com/learning-login/'));
  assert.ok(!isLoginUrl('https://member.hiec.com.vn/ec/ec-points'));
  assert.ok(!isLoginUrl('https://www.linkedin.com/learning/login-security-basics/intro'));
});

test('strips tokens from logged URLs and errors', () => {
  assert.equal(safeUrl('https://hiec.com.vn/login?code=secret#t=1'), 'https://hiec.com.vn/login');
  assert.equal(redact('goto https://a.test/cb?code=secret failed'), 'goto https://a.test/cb failed');
  assert.equal(redact('at https://a.test/cb#access_token=secret'), 'at https://a.test/cb');
});

test('identifies the course slug', () => {
  assert.equal(courseSlugOf('https://www.linkedin.com/learning/devops-1/what-is?u=1'), 'devops-1');
  assert.equal(courseSlugOf('https://www.linkedin.com/feed/'), null);
});
