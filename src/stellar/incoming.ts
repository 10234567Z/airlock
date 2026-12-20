import type { Payment } from '../core/code.ts';
import { amountOf, checkAccount, ensure } from '../core/values.ts';
import { beforeLedger, horizon, issuer } from './network.ts';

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
  transaction: { hash: string; ledger: number; memo?: string; memo_bytes?: string; memo_type: string };
};

function deposit(item: PaymentRecord, account: string) {
  return item.transaction_successful && item.type === 'payment' && item.to === account &&
    item.from !== account &&
    item.asset_code === 'USDC' && item.asset_issuer === issuer &&
    /^[0-9a-f]{64}$/.test(item.transaction_hash) && item.transaction?.hash === item.transaction_hash;
}

// Identical terms on an older payment cannot fulfill a new request. The
// request identifies a destination and memo, not a particular sender.
export function matches(item: PaymentRecord, request: Payment, afterLedger: number) {
  const { transaction: tx } = item;
  const { recipient, amount, memo } = request;
  if (!deposit(item, recipient) || item.to_muxed || !(tx.ledger > afterLedger)) return false;
  if (tx.memo_type !== memo.type || tx.memo !== memo.value || amountOf(item.amount) !== amount) return false;
  if (memo.type === 'text' && tx.memo_bytes !== undefined) {
    return tx.memo_bytes === btoa(String.fromCharCode(...new TextEncoder().encode(memo.value)));
  }
  return true;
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
