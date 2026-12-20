import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, type PaymentRecord } from '../src/stellar/incoming.ts';
import { issuer } from '../src/stellar/network.ts';
import { decimal } from '../src/core/values.ts';
import { plan } from './plan.ts';

test('only a new successful payment with the exact destination, USDC amount and typed memo matches', () => {
  const p = plan();
  const row: PaymentRecord = {
    id: '1', transaction_hash: 'a'.repeat(64), transaction_successful: true,
    type: 'payment', from: p.transit, to: p.recipient, asset_code: 'USDC',
    asset_issuer: issuer, amount: decimal(p.amount),
    transaction: { hash: 'a'.repeat(64), ledger: p.born, memo_type: p.memo.type, memo: p.memo.value },
  };
  const check = (patch: Partial<PaymentRecord>) => matches({ ...row, ...patch }, p, p.born - 1);
  assert.equal(check({}), true);
  assert.equal(matches(row, p, p.born), false);
  for (const patch of [
    { amount: decimal(p.amount + 1n) }, { to: p.sponsor }, { type: 'path_payment_strict_receive' },
    { from: p.recipient }, { to_muxed: 'M' },
    { asset_code: 'USD' }, { asset_issuer: p.sponsor }, { transaction_successful: false },
    ...[{ memo_type: 'text' }, { memo: String(Number(p.memo.value)) }, { hash: 'b'.repeat(64) }]
      .map(part => ({ transaction: { ...row.transaction, ...part } })),
  ]) assert.equal(check(patch), false);

  p.memo = { type: 'text', value: 'A  001' };
  const tx = { ...row.transaction, memo_type: 'text', memo: p.memo.value };
  assert.equal(check({ transaction: { ...tx, memo_bytes: btoa(p.memo.value) } }), true);
  assert.equal(check({ transaction: { ...tx, memo_bytes: btoa('A 001') } }), false);
});
