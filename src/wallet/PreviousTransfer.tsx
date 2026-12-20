import { History } from 'lucide-preact';
import { useCallback, useLayoutEffect, useMemo, useState } from 'preact/hooks';
import { previousTransfers, watchTransfers } from '../browser/journal.ts';
import type { Payment } from '../core/code.ts';
import { amountOf, type DepositMemo } from '../core/values.ts';
import { inspect } from '../protocol/state.ts';
import { savedStatus } from '../ui/Activity.tsx';
import { useLive } from '../ui/hooks.ts';

type Matches = ReturnType<typeof previousTransfers>;

function Review({ item, count, repeat }: { item: Matches[number]; count: number; repeat: () => void }) {
  const { plan, hashes } = item;
  const { data, error } = useLive(() => inspect(plan, false), plan.transit, 10_000, state => state.closed);
  const checkFunding = hashes.fund && (!data || data.phase === 'prepared');
  return <aside class="note stack tight" aria-label="Possible duplicate payment">
    <strong class="row"><History size={17} />{count === 1 ? 'Matching transfer saved' : `${count} matching transfers saved`}</strong>
    <span>The recipient, amount and memo match this wallet’s activity in this browser. Check before paying again.</span>
    <span role="status">{count > 1 ? 'Latest status' : 'Status'}: {data ? savedStatus(data.phase, hashes.fund) :
      error ? 'Unavailable' : 'Checking Stellar'}</span>
    <a class="btn secondary compact" href={`#transfer/${plan.transit}`}>Open saved transfer</a>
    {checkFunding ? <span>Check the signed funding transaction before starting another payment.</span> :
      <button type="button" class="link" onClick={repeat}>Use details again</button>}
  </aside>;
}

// A funding signature in another tab invalidates an earlier decision to repeat.
const key = (items: Matches) => items.map(({ plan, hashes }) => `${plan.transit}:${hashes.fund ?? ''}`).join(':');

// A journal match is a reason to ask, never proof of payment. A repeat
// decision applies only to this draft and this exact set of saved transfers.
export function usePreviousTransfer(wallet: string, recipient: string, value: string, memo: DepositMemo) {
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);
  useLayoutEffect(() => watchTransfers(refresh), [refresh]);
  const [allowed, allow] = useState('');
  // Importing even an identical QR starts a fresh review.
  useLayoutEffect(() => allow(''), [wallet, recipient, value, memo]);
  const matches = useMemo(() => {
    if (!recipient || !memo.value || !value) return [];
    let amount: bigint;
    try { amount = amountOf(value); } catch { return []; }
    return previousTransfers(wallet, { amount, recipient, memo });
  }, [wallet, recipient, value, memo, revision]);

  const latest = matches[0];
  const review = latest && key(matches) !== allowed ?
    <Review item={latest} count={matches.length} repeat={() => allow(key(matches))} /> : null;

  // Check again inside the preparation lock in case another tab just saved
  // a transfer and its storage event has not been delivered yet.
  function check(payment: Payment) {
    const current = previousTransfers(wallet, payment);
    if (!current.length || key(current) === allowed) return true;
    refresh();
    return false;
  }
  return { review, check };
}
