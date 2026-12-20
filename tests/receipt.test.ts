import assert from 'node:assert/strict';
import test from 'node:test';
import { type Event, settlement } from '../src/protocol/history.ts';
import { beforeLedger } from '../src/stellar/network.ts';
import { plan } from './plan.ts';

test('a history query starts just before the first transaction in its ledger', () => {
  for (const ledger of [1, 100, 6_346_324, 2 ** 31]) {
    const cursor = beforeLedger(ledger);
    assert.equal(cursor >> 32n, BigInt(ledger - 1));
    assert.equal((cursor + 1n) >> 32n, BigInt(ledger));
  }
  for (const ledger of [0, -1, 1.25, 2 ** 31 + 1, NaN]) assert.throws(() => beforeLedger(ledger));
});

test('a receipt needs a funded transfer and a successful settlement in its ledger window', () => {
  const p = plan();
  const row = (kind: Event['kind'], ledger: number): Event => ({
    kind, ledger, hash: 'b'.repeat(64), fee: '100', payer: p.sponsor, time: new Date().toISOString(),
  });
  const setup = row('setup', p.born);
  const fund = row('fund', p.born + 1);
  const pay = row('payment', p.cutoff - 1);
  const failed = { ...pay, failure: 'paymentLineFull' };
  const refund = row('return', p.cutoff);
  const close = row('close', p.cutoff + 1);
  assert.equal(settlement(p, [setup, fund, pay]).result, pay);
  assert.equal(settlement(p, [setup, fund, failed, refund, close]).result, refund);
  for (const invalid of [
    [], [fund, pay], [setup, pay], [setup, fund, failed, close],
    [setup, fund, pay, refund], [setup, fund, close, pay],
    [setup, fund, { ...pay, ledger: p.cutoff }], [setup, fund, { ...refund, ledger: p.cutoff - 1 }],
    [setup, { ...fund, ledger: p.born - 1 }, pay],
  ]) assert.throws(() => settlement(p, invalid));
});
