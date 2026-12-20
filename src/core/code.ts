import { StrKey } from '@stellar/stellar-sdk';
import { type DepositMemo, amountOf, checkAccount, decimal, ensure, hex, stellarMemo, unhex } from './values.ts';

export type Payment = {
  recipient: string;
  amount: bigint;
  memo: DepositMemo;
};

export type Plan = Payment & {
  transit: string;
  wallet: string;
  sponsor: string;
  born: number;
  cutoff: number;
};

// A new transfer account or delivery window can still pay the same request.
export function samePayment(a: Payment, b: Payment) {
  return a.recipient === b.recipient && a.amount === b.amount &&
    a.memo.type === b.memo.type && a.memo.value === b.memo.value;
}

export function validate(plan: Plan) {
  const { transit, sponsor, recipient, amount, born, cutoff, wallet, memo } = plan;
  [transit, sponsor, recipient].forEach(checkAccount);
  ensure(transit !== sponsor && transit !== recipient, 'Invalid transfer account.');
  ensure(StrKey.isValidContract(wallet), 'Invalid return wallet.');
  ensure(Number.isSafeInteger(born) && Number.isSafeInteger(cutoff) &&
    born > 0 && cutoff < 2 ** 31 && cutoff - born >= 12 && cutoff - born <= 17_280,
  'Choose a delivery window between 12 and 17,280 ledgers.');
  ensure(amount > 0n && amountOf(decimal(amount)) === amount, 'Invalid payment amount.');
  stellarMemo(memo);
}

// T1 binds the network, asset and transaction templates. Never accept arbitrary
// XDR, URLs, resource limits, fee bids or signing instructions from a QR.
export function encode(plan: Plan) {
  validate(plan);
  const { transit, wallet, sponsor, recipient, amount, born, cutoff, memo } = plan;
  const text = hex(new TextEncoder().encode(memo.value)).toUpperCase();
  return [
    'AIRLOCK', 'T1', transit, wallet, sponsor, recipient, decimal(amount), born, cutoff,
    memo.type === 'id' ? 'I' : 'T', text,
  ].join(':');
}

export function decode(input: string): Plan {
  const code = input.trim();
  ensure(code.length <= 384 && code.startsWith('AIRLOCK:T1:'), 'Use an Airlock Testnet transfer code.');
  const [, , transit, wallet, sponsor, recipient, amount, born, cutoff, kind, text] = code.split(':');
  ensure(transit && wallet && sponsor && recipient && amount && born && cutoff && text,
    'The transfer code is incomplete.');
  const value = new TextDecoder('utf-8', { fatal: true }).decode(unhex(text));
  const plan: Plan = {
    transit, wallet, sponsor, recipient, amount: amountOf(amount),
    born: Number(born), cutoff: Number(cutoff), memo: { type: kind === 'I' ? 'id' : 'text', value },
  };
  ensure(encode(plan) === code, 'The transfer code is malformed.');
  return plan;
}
