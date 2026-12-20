import { extractBaseAddress, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import type { Payment } from '../core/code.ts';
import { amountOf, checkAccount, ensure, hex, stellarMemo } from '../core/values.ts';
import { checkResult } from './confirmation.ts';
import { beforeLedger, horizon, issuer, network, usdc } from './network.ts';

export type PaymentRecord = {
  id: string;
  type: string;
  to: string;
  to_muxed?: string;
  from: string;
  asset_code: string;
  asset_issuer: string;
  amount: string;
  transaction_hash: string;
  transaction_successful: boolean;
  transaction: {
    hash: string; ledger: number; memo?: string; memo_bytes?: string; memo_type: string;
    paging_token: string; successful: boolean; envelope_xdr: string; result_xdr: string;
  };
};

// A transaction can contain several payments. The low 12 bits of Horizon's
// operation ID select exactly one of them, starting at 1 (SEP-35).
const operationMask = 4095n;
export const operationNumber = (id: string) => Number(BigInt(id) & operationMask);

function deposit(item: PaymentRecord, account: string) {
  if (!item.transaction_successful || item.type !== 'payment' || item.to !== account ||
    item.from === account || item.asset_code !== 'USDC' || item.asset_issuer !== issuer) return false;
  ensure(/^[1-9]\d{0,18}$/.test(item.id) && operationNumber(item.id) > 0 &&
    /^[0-9a-f]{64}$/.test(item.transaction_hash) && item.transaction?.hash === item.transaction_hash &&
    item.transaction.successful && Number.isSafeInteger(item.transaction.ledger) && item.transaction.ledger > 0,
  'Could not verify the transaction details of an incoming USDC payment.');
  return true;
}

function verifyPayment(item: PaymentRecord) {
  const tx = item.transaction;
  const outer = TransactionBuilder.fromXDR(tx.envelope_xdr, network);
  const inner = 'innerTransaction' in outer ? outer.innerTransaction : outer;
  const id = BigInt(item.id);
  const index = operationNumber(item.id) - 1;
  const op = inner.operations[index];
  const result = xdr.TransactionResult.fromXDR(tx.result_xdr, 'base64');
  checkResult(outer, result, true);
  const status = result.result.type === 'txFeeBumpInnerSuccess'
    ? result.result.innerResultPair.result.result : result.result;
  const outcome = status.type === 'txSuccess' && status.results[index];
  ensure(hex(outer.hash()) === item.transaction_hash &&
    (id >> 32n) === BigInt(tx.ledger) && (id & ~operationMask) === BigInt(tx.paging_token) &&
    op?.type === 'payment' && op.destination === item.to &&
    extractBaseAddress(op.source ?? inner.source) === item.from &&
    op.asset.equals(usdc) && amountOf(op.amount) === amountOf(item.amount) &&
    outcome && status.results.length === inner.operations.length && outcome.type === 'opInner' &&
    outcome.tr.type === 'payment' && outcome.tr.value.type === 'paymentSuccess',
  'Inconsistent payment operation.');
  return inner.memo;
}

// An unrelated payment is a non-match. A possible match with inconsistent
// evidence must stop the search and hide the request, including its QR.
export function matches(item: PaymentRecord, request: Payment, afterLedger: number) {
  const { transaction: tx } = item;
  const { recipient, amount, memo } = request;
  if (!deposit(item, recipient) || item.to_muxed || !(tx.ledger > afterLedger)) return false;
  try {
    // A wrong summary can also hide a paid request. Check the operation
    // before treating a different amount or memo as an unrelated payment.
    const actual = verifyPayment(item);
    const expected = stellarMemo(memo).toXDRObject().toXDR('hex');
    const sameMemo = actual.toXDRObject().toXDR('hex') === expected;
    ensure(sameMemo === (tx.memo_type === memo.type && tx.memo === memo.value),
      'Inconsistent transaction memo.');
    if (!sameMemo || amountOf(item.amount) !== amount) return false;
    if (memo.type !== 'text' || tx.memo_bytes === undefined ||
      tx.memo_bytes === btoa(String.fromCharCode(...new TextEncoder().encode(memo.value)))) return true;
  } catch {
    // A missing or unreadable envelope is also inconclusive.
  }
  throw new Error('Could not verify a possible deposit against its Stellar transaction. Check the account history before requesting another payment.');
}

async function payments(account: string, query: string): Promise<PaymentRecord[]> {
  checkAccount(account);
  const url = `${horizon}/accounts/${account}/payments?${query}&join=transactions`;
  const result = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(12_000) });
  ensure(result.ok, 'Incoming payments are unavailable right now.');
  return (await result.json())._embedded.records;
}

export async function inbox(account: string, request?: Payment, afterLedger = 0) {
  const rows = await payments(account, 'order=desc&limit=30');
  const deposits = rows.filter(item => deposit(item, account));
  if (!request) return { deposits };
  ensure(request.recipient === account && afterLedger > 0, 'Check the receiving account and request ledger.');

  // Resolve the inbox and request against the same read. Fall back to the
  // original request boundary when the latest page no longer covers it.
  const recent = deposits.filter(item => matches(item, request, afterLedger));
  const covered = rows.length < 30 || rows.at(-1)!.transaction.ledger <= afterLedger;
  const received = recent.length || covered ? recent : await requestedPayments(request, afterLedger);
  return { deposits, received };
}

// A moving inbox window can forget a paid request and show its QR again.
// Read forwards from the request's fixed boundary instead.
export async function requestedPayments(request: Payment, afterLedger: number) {
  ensure(afterLedger > 0, 'Invalid request ledger.');
  const cursor = beforeLedger(afterLedger + 1);
  const rows = await payments(request.recipient, `cursor=${cursor}&order=asc&limit=200`);
  const received = rows.filter(item => matches(item, request, afterLedger));
  ensure(received.length || rows.length < 200,
    'This request spans at least 200 payment operations. Check the account history before requesting another payment.');
  return received;
}
