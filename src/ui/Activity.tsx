import { ArrowUpRight, ChevronRight, Clock3, History } from 'lucide-preact';
import { useLayoutEffect, useMemo, useState } from 'preact/hooks';
import { recent, watchTransfers } from '../browser/journal.ts';
import type { Plan } from '../core/code.ts';
import { decimal } from '../core/values.ts';
import { inspect, type Phase } from '../protocol/state.ts';
import { short } from './common.tsx';
import { useLive } from './hooks.ts';

export const status: Record<Phase, string> = {
  prepared: 'Awaiting approval', ready: 'Ready to deliver', waiting: 'Waiting for expiry',
  returnable: 'Ready to return', delivered: 'Delivered', returned: 'Returned', expired: 'Expired',
  unfunded: 'Unfunded',
};

// An empty transfer account can still have a signed funding attempt in
// flight. The transfer page checks its exact result and deadline.
export function savedStatus(phase: Phase, fundingHash?: string) {
  return phase === 'prepared' && fundingHash ? 'Check funding' : status[phase];
}

function ActivityRow({ plan, date, fundingHash }: { plan: Plan; date: number; fundingHash?: string }) {
  // Another tab may see the saved instructions before setup reaches Stellar.
  const interval = Date.now() - date < 60_000 ? 5_000 : 20_000;
  const { data, error } = useLive(() => inspect(plan, false), plan.transit, interval, state => state.closed);
  return <a class="activity-row" href={`#transfer/${plan.transit}`}>
    <span class="round"><ArrowUpRight size={18} /></span>
    <div class="grow">
      <strong>{decimal(plan.amount)} USDC</strong>
      <div class="row small muted"><code>{short(plan.recipient)}</code>
        {date > 0 && <time dateTime={new Date(date).toISOString()}>{new Date(date).toLocaleDateString(undefined,
          { month: 'short', day: 'numeric' })}</time>}
      </div>
      {data && !data.closed && ['delivered', 'returned', 'expired', 'unfunded'].includes(data.phase) &&
        <span class="hint">XLM reserve pending release</span>}
    </div>
    <span class={`tag ${data?.phase ?? ''}`} title={error}>{data ? savedStatus(data.phase, fundingHash) :
      error ? 'Check status' : 'Checking'}</span>
    <ChevronRight size={15} />
  </a>;
}

export function Activity({ wallet, compact = false }: { wallet?: string; compact?: boolean }) {
  const [page, setPage] = useState(0);
  const size = compact ? 3 : 6;
  const [revision, update] = useState(0);
  useLayoutEffect(() => watchTransfers(() => update(n => n + 1)), []);
  const items = useMemo(() => recent(wallet), [revision, wallet]);
  useLayoutEffect(() => {
    if (page && page * size >= items.length) setPage(0);
  }, [page, size, items.length]);
  return <section class="panel stack recent">
    <div class="between">
      {compact ? <h2 class="row"><History size={19} />Recent transfers</h2> : <h1>Transfer activity</h1>}
      {compact && items.length > 0 && <a class="link" href="#activity">View all</a>}
    </div>
    {!items.length ? <div class="empty stack tight">
      <Clock3 size={23} />
      <strong>No transfers on this device</strong>
      <p class="small">Transfers you {wallet ? 'prepare' : 'open'} here will appear with their Testnet status.</p>
    </div> : <>
      <div>
        {items.slice(page * size, (page + 1) * size).map(item =>
          <ActivityRow key={item.plan.transit} plan={item.plan} date={item.savedAt} fundingHash={item.hashes.fund} />)}
      </div>
      {!compact && items.length > size && <div class="between">
        <button class="link" disabled={!page} onClick={() => setPage(page - 1)}>Newer</button>
        <span class="small muted">Page {page + 1} of {Math.ceil(items.length / size)}</span>
        <button class="link" disabled={(page + 1) * size >= items.length} onClick={() => setPage(page + 1)}>Older</button>
      </div>}
    </>}
    {!compact && <p class="small">Activity is saved in this browser. Select a transfer to refresh the status and inspect the on-chain receipts.</p>}
  </section>;
}
