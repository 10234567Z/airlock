import test from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode } from '../src/core/code.ts';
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
