import test from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode, samePayment } from '../src/core/code.ts';
import { plan } from './plan.ts';

test('the handoff round-trips exact payment data and the last possible text byte', () => {
  const p = plan();
  assert.deepEqual(decode(encode(p)), p);
  p.amount = 2n ** 63n - 1n;
  p.memo = { type: 'text', value: 'ø'.repeat(14) };
  assert.deepEqual(decode(encode(p)), p);
});

test('only canonical, bounded Airlock Testnet codes are accepted', () => {
  const p = plan();
  const code = encode(p);
  for (const input of [
    code.replace('T1', 'T2'), code.replace(p.wallet, p.recipient),
    code.replace(p.recipient, p.transit), code.replace('1024:', '1001:'),
    code.replace('1000:', '1e3:'), code.replace(':I:', ':Z:'), code + ':extra',
    code.slice(0, -2) + 'FF', 'X'.repeat(5000), 'https://example.com',
  ]) assert.throws(() => decode(input));
});

test('repeat payments match the recipient, integer amount and exact typed memo', () => {
  const p = plan();
  const second = { ...p, transit: plan().transit, cutoff: p.cutoff + 24 };
  assert.ok(samePayment(p, second));
  assert.ok(!samePayment(p, { ...p, amount: p.amount + 1n }));
  assert.ok(!samePayment(p, { ...p, recipient: p.sponsor }));
  assert.ok(!samePayment(p, { ...p, memo: { type: 'text', value: p.memo.value } }));
  p.memo = { type: 'text', value: '007  café' };
  assert.ok(samePayment(p, decode(encode(p))));
  for (const value of ['007 café', '007  Café', '007  cafe\u0301']) {
    assert.ok(!samePayment(p, { ...p, memo: { type: 'text', value } }));
  }
});
