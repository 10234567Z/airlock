import type { Transaction } from '@stellar/stellar-sdk';
import type { Plan } from '../core/code.ts';
import { ensure } from '../core/values.ts';
import { classic } from '../stellar/network.ts';
import { history, type Event } from './history.ts';
import { baseSequence, instructions } from './instructions.ts';
import { verifyLock } from './lock.ts';

export type Phase = 'prepared' | 'ready' | 'waiting' | 'returnable' | 'delivered' | 'returned' | 'expired' | 'unfunded';
export type Action = 'deliver' | 'return' | 'close';
export type Snapshot = {
  ledger: number;
  phase: Phase;
  held: bigint;
  closed: boolean;
  events: Event[];
  action?: Action;
  attempt?: number;
};

function eligible(tx: Transaction, seq: bigint, ledger: number) {
  const bounds = tx.ledgerBounds!;
  return seq >= BigInt(tx.minAccountSequence!) && seq < BigInt(tx.sequence)
    && ledger >= bounds.minLedger && (!bounds.maxLedger || ledger + 1 < bounds.maxLedger);
}

export async function inspect(p: Plan, receipts = true): Promise<Snapshot> {
  const { ledger, account, line } = await classic(p.transit);
  const changed = !account || account.seqNum > baseSequence(p);
  // A Horizon outage should not prevent a locked, funded account from settling.
  let events: Event[] = [];
  if (!line || (changed && line.balance === 0n)) events = await history(p);
  else if (receipts) events = await history(p).catch(() => []);
  const success = (kind: Event['kind']) => events.some(e => e.kind === kind && !e.failure);
  const outcome = success('payment') ? 'delivered' : success('return') ? 'returned' : undefined;
  const failedBeforeFunding = !outcome && !success('fund') && success('setup') &&
    events.some(e => e.failure && e.kind === 'payment');

  if (!account) {
    ensure(success('setup') && success('close'),
      'No matching transfer found. Check the code or retry after Horizon catches up.');
    ensure(outcome || !success('fund'), 'No matching settlement found for this funded transfer.');
    return { phase: outcome ?? (failedBeforeFunding ? 'unfunded' : 'expired'), ledger, events, held: 0n, closed: true };
  }
  ensure(line, 'The transfer is missing its USDC trustline.');
  const authorized = verifyLock(p, account, line);
  const state = { ledger, events, held: line.balance, closed: false };
  const { payment, returns, closes } = instructions(p);
  const canRun = (tx: Transaction) => eligible(tx, account.seqNum, ledger) && authorized(tx);
  if (line.balance === 0n) {
    ensure(changed || (!outcome && !success('fund')), 'Waiting for the latest Stellar ledger.');
    if (!changed && ledger < p.cutoff) return { ...state, phase: 'prepared' };
    // A payment submitted before funding can be included and fail, spending
    // its signer. Wait for the exact sequence before offering cleanup.
    const failedEmpty = !success('fund') && success('setup') &&
      events.some(e => e.failure && e.sequence === String(account.seqNum));
    ensure(!changed || outcome || failedEmpty, 'Waiting for Stellar Horizon to index the settlement.');
    const phase = outcome ?? (failedBeforeFunding ? 'unfunded' : 'expired');
    const attempt = closes.findIndex(canRun);
    return attempt < 0 ? { ...state, phase } : { ...state, phase, action: 'close', attempt };
  }

  ensure(!outcome && line.balance === p.amount, 'Unexpected USDC balance. Check the transfer account on Testnet.');
  if (canRun(payment)) return { ...state, phase: 'ready', action: 'deliver' };
  if (ledger < p.cutoff) return { ...state, phase: 'waiting' };
  const attempt = returns.findIndex(canRun);
  ensure(attempt >= 0, 'All return attempts have been consumed. Funds may be stranded.');
  return { ...state, phase: 'returnable', action: 'return', attempt };
}

export function nextInstruction(p: Plan, current: Snapshot) {
  const { payment, returns, closes } = instructions(p);
  if (current.action === 'deliver') return payment;
  if (current.action === 'return') return returns[current.attempt!]!;
  if (current.action === 'close') return closes[current.attempt!]!;
  throw new Error('There is no available transaction in this ledger.');
}
