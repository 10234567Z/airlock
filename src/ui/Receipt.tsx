import { CircleCheck, CircleX, FileCheck2, LockKeyhole } from 'lucide-preact';
import type { Stored } from '../browser/journal.ts';
import type { Plan } from '../core/code.ts';
import { decimal, hex } from '../core/values.ts';
import type { Event } from '../protocol/history.ts';
import { instructions } from '../protocol/instructions.ts';
import type { Snapshot } from '../protocol/state.ts';
import { Address, CopyButton, HashLink, short } from './common.tsx';

const names: Record<Event['kind'], string> = {
  setup: 'Lock instructions', fund: 'Fund transfer', payment: 'Deliver USDC',
  return: 'Return USDC', close: 'Release reserve',
};

export function Receipt({ events, hashes }: { events: Event[]; hashes: Stored['hashes'] }) {
  const unconfirmed = Object.values(hashes).filter(hash => !events.some(e => e.hash === hash));
  return <section class="panel stack">
    <h2 class="row"><FileCheck2 size={19} />Testnet receipts</h2>
    {!events.length && <p class="small">No matching transactions indexed by Horizon yet.</p>}
    {events.map(event => <div class="record" key={event.hash}>
      <div class="between wrap">
        <strong class="row small">
          {event.failure ? <CircleX color="#b95329" size={17} /> : <CircleCheck color="#168052" size={17} />}
          {names[event.kind]}
        </strong>
        <HashLink id={event.hash} />
      </div>
      {event.failure && <p class="small failure">Failed: {event.failure}</p>}
      <p class="hint">Ledger {event.ledger} · {decimal(BigInt(event.fee))} XLM paid by <code title={event.payer}>{short(event.payer)}</code></p>
    </div>)}
    {unconfirmed.map(id => <div class="between small" key={id}>Unconfirmed hash<HashLink id={id} /></div>)}
  </section>;
}

export function Instructions({ plan, state }: { plan: Plan; state?: Snapshot }) {
  const { memo, wallet, recipient } = plan;
  const bytes = memo.type === 'text' ? new TextEncoder().encode(memo.value) : undefined;
  const txs = instructions(plan);
  return <section class="panel stack">
    <div class="stack tight">
      <div class="eyebrow muted">Payment amount</div>
      <div class="number display">{decimal(plan.amount)} USDC</div>
    </div>
    <div class="stack tight">
      <span class="label">Recipient</span><Address id={recipient} label="recipient" />
    </div>
    <div class="details">
      <div><span>Memo {bytes ? 'text' : 'ID'}</span>
        <div class="row">
          <strong class="memo" dir="auto">{memo.value}</strong>
          <CopyButton value={memo.value} title="Copy memo" />
        </div>
      </div>
      <div><span>Return from ledger</span><strong>#{plan.cutoff}</strong></div>
      {state && !state.closed && <div><span>Locked balance</span><strong>{decimal(state.held)} USDC</strong></div>}
    </div>
    <div class="stack tight">
      <span class="label">Return wallet</span><Address id={wallet} label="return wallet" />
    </div>
    <details class="proof">
      <summary><LockKeyhole size={15} />Inspect on-chain instructions</summary>
      <div class="stack tight small">
        {bytes && <>
          Text memo · {bytes.length} UTF-8 {bytes.length === 1 ? 'byte' : 'bytes'}
          <Address id={hex(bytes)} label="memo bytes" />
          <p>Compare the hexadecimal bytes if characters look alike or your device cannot display them. A space is <code>20</code>.</p>
        </>}
        Transfer account<Address id={plan.transit} label="transfer account" />
        Reserve sponsor<Address id={plan.sponsor} label="sponsor" />
        <p>Stellar checks these inner transaction hashes. A fee payer can change the outer transaction fee only.</p>
        Delivery<Address id={hex(txs.payment.hash())} label="delivery hash" />
        {txs.returns.map((tx, i) => <div key={tx.sequence}>Return attempt {i + 1}
          <Address id={hex(tx.hash())} label={`return hash ${i + 1}`} />
        </div>)}
      </div>
    </details>
  </section>;
}
