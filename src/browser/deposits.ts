import { ensure } from '../core/values.ts';
import { SubmissionError, type Payer, type Progress } from '../stellar/submit.ts';
import { topUp, type DepositStep, type Quote } from '../stellar/topup.ts';
import { storage } from './journal.ts';

const key = (payer: Payer) => `airlock:testnet:deposit:${payer.id}`;
export const payerBusy = 'Another tab is using this fee account. Wait for it to finish.';

// One tab owns both steps. A second tab must not acknowledge a completed
// exchange while the first is still preparing the corresponding deposit.
async function exclusive<T>(payer: Payer, task: () => Promise<T>) {
  ensure(navigator.locks, 'Use a browser with Web Locks support to continue.');
  return navigator.locks.request(key(payer), { ifAvailable: true }, lock => {
    ensure(lock, payerBusy);
    return task();
  });
}

export function watchDeposits(payer: Payer, update: () => void) {
  const sync = (event: StorageEvent) => {
    if (event.key === null || event.key === key(payer)) update();
  };
  window.addEventListener('storage', sync);
  return () => window.removeEventListener('storage', sync);
}

export async function depositing(payer: Payer) {
  const locks = await navigator.locks?.query();
  return locks?.held?.some(lock => lock.name === key(payer));
}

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

function clear(payer: Payer, hash: string) {
  if (lastSubmission(payer)?.hash === hash) storage().removeItem(key(payer));
}

export function acknowledge(payer: Payer, hash: string) {
  return exclusive(payer, async () => clear(payer, hash));
}

// Claim the fee account before prompting for approval. A queued signature
// could outlive its review or take the sequence needed for a wallet deposit.
export function withIdlePayer<T>(payer: Payer, task: () => Promise<T>) {
  return exclusive(payer, async () => {
    ensure(!lastSubmission(payer), 'Review the previous transaction first. Select “Check previous deposit” in the wallet.');
    return task();
  });
}

export function deposit(payer: Payer, wallet: string, offer: Quote, progress: Progress) {
  return withIdlePayer(payer, () => submitDeposit(payer, wallet, offer, progress));
}

// Persist each hash before the first byte of its transaction can leave this
// browser. A page reload or lost response leaves a lookup, never a resubmit.
async function submitDeposit(payer: Payer, wallet: string, offer: Quote, progress: Progress) {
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
    clear(payer, receipts.deposit.hash);
    return receipts;
  } catch (error) {
    if (error instanceof SubmissionError && error.hash === previous) clear(payer, error.hash);
    throw error;
  }
}
