import test from 'node:test';
import assert from 'node:assert/strict';
import { Account, Operation, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import type { Plan } from '../src/core/code.ts';
import { matches, type PaymentRecord } from '../src/stellar/incoming.ts';
import { issuer, network, usdc } from '../src/stellar/network.ts';
import { decimal, hex, stellarMemo } from '../src/core/values.ts';
import { plan } from './plan.ts';

// Offline SDK fixture: a second payment in the same transaction has the
// same memo and recipient but a different amount and operation source.
function paymentRecord(p: Plan): PaymentRecord {
  const tx = new TransactionBuilder(new Account(p.sponsor, '1'), { fee: '100', networkPassphrase: network })
    .setTimeout(0).addMemo(stellarMemo(p.memo))
    .addOperation(Operation.payment({ destination: p.recipient, asset: usdc, amount: decimal(p.amount + 1n) }))
    .addOperation(Operation.payment({ source: p.transit, destination: p.recipient, asset: usdc, amount: decimal(p.amount) }))
    .build();
  const hash = hex(tx.hash());
  const paid = xdr.OperationResult.opInner(xdr.OperationResultTr.payment(xdr.PaymentResult.paymentSuccess()));
  const result = new xdr.TransactionResult({
    feeCharged: 200n, result: xdr.TransactionResultResult.txSuccess([paid, paid]), ext: xdr.TransactionResultExt.v0(),
  });
  const token = (BigInt(p.born) << 32n) + (1n << 12n);
  return {
    id: String(token + 2n), transaction_hash: hash, transaction_successful: true,
    type: 'payment', from: p.transit, to: p.recipient, asset_code: 'USDC',
    asset_issuer: issuer, amount: decimal(p.amount),
    transaction: {
      hash, ledger: p.born, paging_token: String(token), memo_type: p.memo.type, memo: p.memo.value,
      successful: true, envelope_xdr: tx.toXDR(), result_xdr: result.toXDR('base64'),
    },
  };
}

test('only a new successful payment with the exact destination, USDC amount and typed memo matches', () => {
  const p = plan();
  const row = paymentRecord(p);
  const check = (patch: Partial<PaymentRecord>) => matches({ ...row, ...patch }, p, p.born - 1);
  assert.equal(check({}), true);
  assert.equal(matches(row, p, p.born), false);
  for (const patch of [
    { to: p.sponsor }, { type: 'path_payment_strict_receive' },
    { from: p.recipient }, { to_muxed: 'M' },
    { asset_code: 'USD' }, { asset_issuer: p.sponsor }, { transaction_successful: false },
  ]) assert.equal(check(patch), false);

  assert.equal(matches(row, { ...p, amount: p.amount + 1n }, p.born - 1), false);
  for (const memo of [{ ...p.memo, type: 'text' as const }, { ...p.memo, value: String(Number(p.memo.value)) }]) {
    assert.equal(matches(row, { ...p, memo }, p.born - 1), false);
  }
  assert.throws(() => check({ transaction: { ...row.transaction, hash: 'b'.repeat(64) } }), /transaction details/);
});

test('a matching summary needs the right operation, envelope and successful result', () => {
  const p = { ...plan(), born: 6_340_000 };
  const row = paymentRecord(p);
  const tx = row.transaction;
  assert.ok(BigInt(row.id) > BigInt(Number.MAX_SAFE_INTEGER));
  assert.equal(matches(row, p, p.born - 1), true);
  for (const change of [
    { id: String(BigInt(row.id) - 1n) }, { id: String(BigInt(row.id) + 1n) }, { from: p.sponsor },
    { amount: decimal(p.amount + 1n) },
    ...[{ ledger: p.born + 1 }, { paging_token: '1' }, { successful: false }, { memo: '123' }, { memo_type: 'text' },
      { envelope_xdr: '' }, { result_xdr: '' }, { envelope_xdr: paymentRecord(plan()).transaction.envelope_xdr }]
      .map(patch => ({ transaction: { ...tx, ...patch } })),
  ]) assert.throws(() => matches({ ...row, ...change }, p, p.born - 1), /Could not verify/);
  const amount = p.amount + 1n;
  assert.throws(() => matches({ ...row, amount: decimal(amount) }, { ...p, amount }, p.born - 1), /Could not verify/);
});

test('the envelope fixes the exact text memo even if the display string or raw bytes disagree', () => {
  const p = plan();
  p.memo = { type: 'text', value: 'A  café 001' };
  const row = paymentRecord(p);
  const check = (value: string, bytes?: string) => matches({
    ...row, transaction: { ...row.transaction, memo: value, memo_bytes: bytes },
  }, { ...p, memo: { type: 'text', value } }, p.born - 1);
  assert.equal(check(p.memo.value, Buffer.from(p.memo.value).toString('base64')), true);
  assert.equal(check(p.memo.value), true);
  assert.throws(() => check(p.memo.value, btoa('A 001')), /Could not verify/);
  assert.throws(() => check(p.memo.value.normalize('NFD')), /Could not verify/);
});

test('a successful summary cannot override a failed, incomplete or mismatched XDR result', () => {
  const p = plan();
  const row = paymentRecord(p);
  const ok = xdr.OperationResult.opInner(xdr.OperationResultTr.payment(xdr.PaymentResult.paymentSuccess()));
  const failed = xdr.OperationResult.opInner(xdr.OperationResultTr.payment(xdr.PaymentResult.paymentLineFull()));
  for (const result of [
    xdr.TransactionResultResult.txFailed([ok, failed]),
    xdr.TransactionResultResult.txSuccess([ok]),
    xdr.TransactionResultResult.txSuccess([ok, ok, ok]),
    xdr.TransactionResultResult.txSuccess([failed, ok]),
    xdr.TransactionResultResult.txSuccess([ok, failed]),
  ]) {
    const status = new xdr.TransactionResult({ feeCharged: 200n, result, ext: xdr.TransactionResultExt.v0() });
    const transaction = { ...row.transaction, result_xdr: status.toXDR('base64') };
    assert.throws(() => matches({ ...row, transaction }, p, p.born - 1), /Could not verify/);
  }
});
