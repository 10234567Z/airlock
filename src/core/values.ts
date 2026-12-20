import { Memo, StrKey } from '@stellar/stellar-sdk';

export function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

export function hex(bytes: Uint8Array) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

export function unhex(text: string) {
  ensure(/^(?:[a-fA-F0-9]{2})+$/.test(text), 'Invalid hex encoding.');
  return Uint8Array.from(text.match(/../g)!, pair => parseInt(pair, 16));
}

const UNIT = 10_000_000n;

// All ledger arithmetic uses stroops, even for amounts smaller than one cent.
export function amountOf(value: string) {
  ensure(/^(0|[1-9]\d{0,11})(\.\d{1,7})?$/.test(value),
    'Enter a decimal amount with up to seven fractional digits.');
  const [whole, fraction = ''] = value.split('.');
  const amount = BigInt(whole!) * UNIT + BigInt(fraction.padEnd(7, '0'));
  ensure(amount > 0n && amount < 2n ** 63n, 'Amount is outside the Stellar payment range.');
  return amount;
}

export function decimal(amount: bigint) {
  const digits = amount.toString().padStart(8, '0');
  const tail = digits.slice(-7).replace(/0+$/, '');
  return digits.slice(0, -7) + (tail ? `.${tail}` : '');
}

export type DepositMemo = { type: 'id' | 'text'; value: string };

export function stellarMemo({ type, value }: DepositMemo) {
  if (type === 'id') {
    ensure(/^(0|[1-9]\d{0,19})$/.test(value) && BigInt(value) < 2n ** 64n,
      'Enter a numeric memo ID from 0 to 18446744073709551615. For leading zeros use text.');
    return Memo.id(value);
  }
  const bytes = new TextEncoder().encode(value);
  ensure(type === 'text' && bytes.length > 0 && bytes.length <= 28,
    'A text memo requires 1 to 28 UTF-8 bytes.');
  ensure(!value.includes('\uFFFD'), 'Check the text encoding of the memo.');
  ensure(value === value.trim() && !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value),
    'Remove hidden characters and spaces at the start or end of the memo.');
  return Memo.text(value);
}

export function checkAccount(id: string) {
  ensure(StrKey.isValidEd25519PublicKey(id), 'Enter a valid classic Stellar address starting with G.');
}
