import test from 'node:test';
import assert from 'node:assert/strict';
import { TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';
import { plan } from './plan.ts';
import { encode, decode } from '../src/core/code.ts';
import { hex } from '../src/core/values.ts';
import { instructions, setupWidth } from '../src/protocol/instructions.ts';
import { network } from '../src/stellar/network.ts';

function permits(tx: Transaction, seq: bigint, ledger: number) {
  const { minLedger, maxLedger } = tx.ledgerBounds!;
  return ledger >= minLedger && (!maxLedger || ledger < maxLedger)
    && seq >= BigInt(tx.minAccountSequence!) && seq < BigInt(tx.sequence);
}

test('the handoff reconstitutes unique unsigned envelopes on Testnet', () => {
  const p = plan();
  const { all, payment } = instructions(p);
  assert.deepEqual(all.map(t => t.toXDR()), instructions(decode(encode(p))).all.map(t => t.toXDR()));
  assert.equal(new Set(all.map(t => t.sequence)).size, all.length);
  for (const tx of all) {
    const copy = TransactionBuilder.fromXDR(tx.toXDR(), network);
    assert.equal(copy.signatures.length, 0);
    assert.equal(hex(copy.hash()), hex(tx.hash()));
  }
  assert.equal(payment.memo.type, p.memo.type);
  assert.equal(payment.memo.value, p.memo.value);
  assert.deepEqual(payment.operations.map(op => op.type), ['payment']);
});

test('every allowed creation ledger supports delivery or timeout, never both at once', () => {
  const p = plan();
  const { payment, returns, closes } = instructions(p);
  for (let offset = 0; offset < setupWidth; offset++) {
    const seq = BigInt(p.born + offset) << 32n;
    for (let ledger = p.born + offset; ledger <= p.cutoff + 1; ledger++) {
      assert.equal(permits(payment, seq, ledger), ledger < p.cutoff);
      assert.equal(permits(returns[0]!, seq, ledger), ledger >= p.cutoff);
      assert.equal(returns.slice(1).some(tx => permits(tx, seq, ledger)), false);
      if (ledger < p.cutoff) assert.equal(closes.some(tx => permits(tx, seq, ledger)), false);
    }
  }
});

test('an included failure or failed empty-account close cannot consume the next return', () => {
  const p = plan();
  const { payment, returns, closes } = instructions(p);
  let previous = BigInt(payment.sequence);
  for (const tx of returns) {
    assert.ok(permits(tx, previous, p.cutoff));
    for (const close of closes.filter(c => permits(c, previous, p.cutoff))) {
      assert.ok(permits(tx, BigInt(close.sequence), p.cutoff));
    }
    previous = BigInt(tx.sequence);
    assert.ok(!permits(tx, previous, p.cutoff));
    assert.ok(!permits(payment, previous, p.cutoff));
    assert.ok(closes.some(c => permits(c, previous, p.cutoff)));
  }
});

test('memo type, amount, recipient and return address change the relevant authorizations', () => {
  const p = plan();
  const original = instructions(p);
  for (const change of [
    { memo: { type: 'text' as const, value: p.memo.value } },
    { amount: p.amount + 1n }, { recipient: p.sponsor },
  ]) {
    const altered = instructions({ ...p, ...change });
    assert.notEqual(hex(original.payment.hash()), hex(altered.payment.hash()));
    assert.notEqual(hex(original.closes[0]!.hash()), hex(altered.closes[0]!.hash()));
  }
  const redirected = instructions({ ...p, wallet: plan().wallet });
  original.returns.forEach((tx, i) => assert.notEqual(hex(tx.hash()), hex(redirected.returns[i]!.hash())));
});
