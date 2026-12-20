import type { Payment } from '../core/code.ts';
import { amountOf, checkAccount, ensure } from '../core/values.ts';
import { horizon, issuer } from './network.ts';

export type PaymentRecord = {
  id: string;
  type: string;
  to: string;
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
    item.asset_code === 'USDC' && item.asset_issuer === issuer &&
    item.transaction?.hash === item.transaction_hash;
}

// Identical terms on an older payment cannot fulfill a new request. The
// request identifies a destination and memo, not a particular sender.
export function matches(item: PaymentRecord, request: Payment, afterLedger: number) {
  const { transaction: tx } = item;
  const { recipient, amount, memo } = request;
  if (!deposit(item, recipient) || !(tx.ledger > afterLedger)) return false;
  if (tx.memo_type !== memo.type || tx.memo !== memo.value || amountOf(item.amount) !== amount) return false;
  if (memo.type === 'text' && tx.memo_bytes !== undefined) {
    return tx.memo_bytes === btoa(String.fromCharCode(...new TextEncoder().encode(memo.value)));
  }
  return true;
}

export async function incoming(account: string) {
  checkAccount(account);
  const url = `${horizon}/accounts/${account}/payments?order=desc&limit=30&join=transactions`;
  const result = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(12_000) });
  ensure(result.ok, 'Incoming payments are unavailable right now.');
  const rows: PaymentRecord[] = (await result.json())._embedded.records;
  return rows.filter(item => deposit(item, account));
}
