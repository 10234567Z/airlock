import type { Plan } from '../core/code.ts';
import { ensure } from '../core/values.ts';
import { fund } from '../protocol/fund.ts';
import { confirmation, SubmissionError } from '../stellar/confirmation.ts';
import type { Payer, Progress } from '../stellar/submit.ts';
import type { Wallet } from '../stellar/wallet.ts';
import { withIdlePayer } from './deposits.ts';
import { findTransfer, remember } from './journal.ts';
import { signChallenge } from './passkey.ts';

// The previous tab may have closed after signing but before Stellar included
// the transaction. An empty trustline alone is not permission to sign again.
export async function fundingReview(hash: string, deadline?: number) {
  try {
    const { receipt, closedThrough } = await confirmation(hash);
    if (receipt) return 'confirmed';
    ensure(closedThrough, 'Cannot reach Stellar. Reconnect to check the signed funding transaction.');
    if (deadline && closedThrough > deadline) return 'expired';
    return 'pending';
  } catch (error) {
    if (error instanceof SubmissionError && error.included) return 'failed';
    throw error;
  }
}

export function approveFunding(
  payer: Payer, wallet: Wallet, plan: Plan, progress: Progress, reviewed?: string,
) {
  return withIdlePayer(payer, async () => {
    // Re-read under the lock before opening WebAuthn, even if the storage
    // event from a competing tab has not arrived yet.
    const current = () => findTransfer(plan.transit).hashes.fund;
    ensure(current() === reviewed, 'Funding changed in another tab. Check the transfer status.');
    try {
      await fund(payer, wallet, plan, signChallenge, progress, (id, deadline) => {
        ensure(deadline > 0, 'Funding must have a transaction deadline.');
        remember(plan, { fund: id }, deadline);
      });
    } catch (error) {
      // Only an explicit rejection rules out inclusion. A lost response
      // keeps the hash and deadline available to this and other tabs.
      if (error instanceof SubmissionError && !error.included && current() === error.hash) {
        remember(plan, { fund: undefined });
      }
      throw error;
    }
  });
}
