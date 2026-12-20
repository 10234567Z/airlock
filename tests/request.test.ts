import test from 'node:test';
import assert from 'node:assert/strict';
import { requestCode, parseRequest } from '../src/core/request.ts';
import { plan } from './plan.ts';

test('request URIs preserve non-ASCII, reserved characters and numeric text', () => {
  const { amount, recipient } = plan();
  for (const value of ['00012', '費用 & 1+2=?', 'A/B#%']) {
    const payment = { amount, recipient, memo: { type: 'text' as const, value } };
    assert.deepEqual(parseRequest(requestCode(payment)), payment);
  }
});

test('request import fails closed on untrusted networks, assets or callbacks', () => {
  const code = requestCode(plan());
  for (const invalid of [
    code + '&amount=1', code.replace('USDC', 'USD'), code.replace('Test', 'Public'),
    code.replace('MEMO_ID', 'MEMO_HASH'), code + '&callback=url%3Ahttps%3A%2F%2Fexample.org',
  ]) assert.throws(() => parseRequest(invalid));
});

test('a memo cannot change because of a raw plus or broken URL encoding', () => {
  const request = requestCode({ ...plan(), memo: { type: 'text', value: 'A+B C' } });
  const original = 'A%2BB%20C';
  assert.ok(request.includes(original));
  for (const invalid of ['A+B%20C', 'A%2BB C', 'A%', 'a%F', '%EE%FF', '%EF%BF%BD', 'a%00b']) {
    assert.throws(() => parseRequest(request.replace(original, invalid)));
  }
  assert.equal(parseRequest(request.replace('%2B', '%2b')).memo.value, 'A+B C');
});
