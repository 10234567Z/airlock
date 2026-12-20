import assert from 'node:assert/strict';
import test from 'node:test';
import { TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { instructions } from '../src/protocol/instructions.ts';
import { checkResult, resultCode } from '../src/stellar/confirmation.ts';
import { network } from '../src/stellar/network.ts';
import { plan } from './plan.ts';

const p = plan();
const { payment, closes } = instructions(p);
const bumped = TransactionBuilder.buildFeeBumpTransaction(p.sponsor, '1000', payment, network);
const paid = xdr.OperationResult.opInner(xdr.OperationResultTr.payment(xdr.PaymentResult.paymentSuccess()));
const declined = xdr.OperationResult.opInner(xdr.OperationResultTr.payment(xdr.PaymentResult.paymentLineFull()));
const trust = xdr.OperationResult.opInner(xdr.OperationResultTr.changeTrust(xdr.ChangeTrustResult.changeTrustSuccess()));
const merge = xdr.OperationResult.opInner(xdr.OperationResultTr.accountMerge(xdr.AccountMergeResult.accountMergeSuccess(0n)));

function result(status: xdr.TransactionResultResult) {
  return new xdr.TransactionResult({
    feeCharged: 200n, result: status, ext: xdr.TransactionResultExt.v0(),
  });
}

function pair(status: xdr.InnerTransactionResultResult, hash = payment.hash()) {
  return new xdr.InnerTransactionResultPair({
    transactionHash: hash,
    result: new xdr.InnerTransactionResult({ feeCharged: 0n, result: status, ext: xdr.InnerTransactionResultExt.v0() }),
  });
}

test('confirmation requires one successful result per envelope operation in order', () => {
  const success = (...ops: xdr.OperationResult[]) => result(xdr.TransactionResultResult.txSuccess(ops));
  checkResult(payment, success(paid), true);
  const close = closes[0]!;
  checkResult(close, success(trust, merge), true);
  for (const status of [success(), success(paid, paid), success(declined), success(trust)]) {
    assert.throws(() => checkResult(payment, status, true));
  }
  assert.throws(() => checkResult(close, success(merge, trust), true));
  assert.throws(() => checkResult(close, success(trust), true));
  assert.throws(() => checkResult(bumped, success(paid), true));
});

test('fee bump confirmation checks the inner hash, status and operation results', () => {
  const success = xdr.TransactionResultResult.txFeeBumpInnerSuccess;
  const failure = xdr.TransactionResultResult.txFeeBumpInnerFailed;
  const inner = xdr.InnerTransactionResultResult;
  const ok = inner.txSuccess([paid]);
  const failed = inner.txFailed([declined]);
  checkResult(bumped, result(success(pair(ok))), true);
  const rejected = result(failure(pair(failed)));
  checkResult(bumped, rejected, false);
  assert.equal(resultCode(rejected), 'paymentLineFull');
  for (const invalid of [failed, inner.txSuccess([declined]), inner.txSuccess([]), inner.txSuccess([merge])]) {
    assert.throws(() => checkResult(bumped, result(success(pair(invalid))), true));
  }
  assert.throws(() => checkResult(bumped, result(failure(pair(ok))), false));
  assert.throws(() => checkResult(bumped, result(success(pair(ok, closes[0]!.hash()))), true));
  assert.throws(() => checkResult(payment, result(success(pair(ok))), true));
  assert.throws(() => checkResult(bumped, rejected, true));
});
