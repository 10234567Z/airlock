import { ensure } from '../core/values.ts';
import { SubmissionError, type Payer, type Progress } from '../stellar/submit.ts';
import { topUp, type DepositStep, type Quote } from '../stellar/topup.ts';
import { storage } from './journal.ts';

const key = (payer: Payer) => `airlock:testnet:deposit:${payer.id}`;

export function lastSubmission(payer: Payer) {
  const raw = storage().getItem(key(payer));
  if (!raw) return;
  try {
    const item: DepositStep = JSON.parse(raw);
    if (typeof item.hash === 'string' && /^[0-9a-f]{64}$/.test(item.hash) &&
      Number.isSafeInteger(item.maxTime) && item.maxTime > 0 &&
      (item.stage === 'exchange' || item.stage === 'deposit')) return item;
  } catch {
    // Require acknowledgement even if a partial record cannot be looked up.
  }
  return { stage: 'unavailable', hash: '' } as const;
}

export function acknowledge(payer: Payer, hash: string) {
  if (lastSubmission(payer)?.hash === hash) storage().removeItem(key(payer));
}

// Persist each hash before the first byte of its transaction can leave this
// browser. A page reload or lost response leaves a lookup, never a resubmit.
export async function deposit(payer: Payer, wallet: string, offer: Quote, progress: Progress) {
  let previous: string | undefined;
  function record(step: DepositStep) {
    ensure(lastSubmission(payer)?.hash === previous, 'Review the previous transaction before continuing.');
    ensure(step.maxTime > 0, 'A deposit must have a transaction deadline.');
    try {
      storage().setItem(key(payer), JSON.stringify(step));
    } catch {
      throw new Error('Free space for the transaction record. This step has not been submitted.');
    }
    previous = step.hash;
  }
  try {
    const receipts = await topUp(payer, wallet, offer, progress, record);
    acknowledge(payer, receipts.deposit.hash);
    return receipts;
  } catch (error) {
    if (error instanceof SubmissionError && error.hash === previous) acknowledge(payer, error.hash);
    throw error;
  }
}
