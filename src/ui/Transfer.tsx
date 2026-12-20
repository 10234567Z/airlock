import { ArrowLeft, ArrowUpRight, CircleCheck, Fingerprint, RefreshCw } from 'lucide-preact';
import { useEffect } from 'preact/hooks';
import { depositReview, lastSubmission, watchDeposits } from '../browser/deposits.ts';
import { fundingReview } from '../browser/funding.ts';
import { findTransfer, remember, watchTransfers } from '../browser/journal.ts';
import { payerBusy } from '../browser/payerLock.ts';
import type { Plan } from '../core/code.ts';
import { decimal } from '../core/values.ts';
import { settlement } from '../protocol/history.ts';
import { setupWidth } from '../protocol/instructions.ts';
import { relay } from '../protocol/relay.ts';
import { inspect, nextInstruction, type Phase, type Snapshot } from '../protocol/state.ts';
import { memoRequirement } from '../stellar/memo.ts';
import { bump, maxFee, type Payer, type Progress } from '../stellar/submit.ts';
import { status } from './Activity.tsx';
import { Alert, Busy, CopyButton } from './common.tsx';
import { useLive, useTask } from './hooks.ts';
import { BackupQR, QR } from './QR.tsx';
import { Instructions, Receipt } from './Receipt.tsx';
import { peer } from './Shell.tsx';

const guidance: Record<Phase, string> = {
  prepared: 'Check the address, amount and exact memo type and value. Approval moves your USDC into the locked account.',
  ready: 'Deliver here or give the QR to another device. Anyone with the code can see the details and submit this exact payment.',
  waiting: 'Delivery is no longer available. The USDC stays locked until the return ledger.',
  returnable: 'The delivery window closed. Submit a return to send the USDC back to the original passkey wallet.',
  delivered: 'Stellar confirmed the classic payment. A third party may take longer to credit its own records.',
  returned: 'Stellar confirmed the return to the original passkey wallet.',
  expired: 'The approval window closed without a funded transfer. No USDC was sent.',
  unfunded: 'Delivery was attempted before funding. No USDC was sent. Prepare a new transfer to continue.',
};

type Props = {
  id: string;
  payer: Payer;
  sender?: string;
  approve?: (plan: Plan, progress: Progress, reviewed?: string) => Promise<void>;
};

function Ledger({ state, plan }: { state: Snapshot; plan: Plan }) {
  const left = Math.max(0, plan.cutoff - state.ledger);
  return <div class="ledger-info stack tight">
    <div class="between small">
      <span>Ledger #{state.ledger}</span>
      <strong>{left ? `${left} ${left === 1 ? 'ledger' : 'ledgers'} left` : 'Window closed'}</strong>
    </div>
    <progress max={plan.cutoff - plan.born} value={left} aria-label="Ledgers until return" />
  </div>;
}

function hasReceipt(plan: Plan, state: Snapshot) {
  if (state.phase !== 'delivered' && state.phase !== 'returned') return false;
  try {
    settlement(plan, state.events);
    return true;
  } catch {
    // An unsolicited deposit can settle without a matching wallet approval.
    return false;
  }
}

// SEP-29 is an advisory signal. Every Airlock payment includes a validated
// memo, even if the recipient has never published this account data.
function RecipientNotice({ id }: { id: string }) {
  const { data } = useLive(() => memoRequirement(id), id, 30_000);
  if (data?.rule !== 'required') return null;
  return <div class="note stack tight">
    <strong>Recipient requires a memo (SEP-29)</strong>
    The setting leaves the type and value unspecified. Confirm both with the recipient.
  </div>;
}

export function Transfer({ id, payer, sender, approve }: Props) {
  const { plan, code, hashes, fundingDeadline } = findTransfer(id);
  const job = useTask();
  const { data, error, refresh } = useLive(() => inspect(plan), id, 5000, state => state.closed);
  const { phase, action } = data ?? {};
  const original = approve && sender === plan.wallet && payer.id === plan.sponsor;
  const prior = original && phase === 'prepared' ? hashes.fund : undefined;
  const lookup = !job.busy && prior;
  const review = useLive(async () => lookup ? fundingReview(lookup, fundingDeadline) : undefined,
    lookup || '', lookup ? 5000 : 0, result => result !== 'pending');
  const waiting = prior && review.data !== 'failed' && review.data !== 'expired';
  const canSign = phase === 'prepared' && original && !waiting && (data?.ledger ?? 0) + 3 < plan.cutoff;
  // A saved hash only means the wallet tried to submit. Offer a private
  // download during an outage and wait for the ledger before sharing.
  const backup = original && (phase === 'prepared' || Boolean(error));
  const share = data && data.held > 0n;
  const button = action === 'deliver' ? 'Deliver payment' : action === 'return' ?
    'Return to wallet' : 'Release reserve';

  useEffect(() => original ? watchTransfers(refresh) : undefined, [original, refresh]);

  // Dismiss only the fee-account notice when another tab resolves it.
  // A fresh click is still required to start WebAuthn.
  useEffect(() => {
    if (job.error !== payerBusy && job.error !== depositReview) return;
    if (!canSign) return job.clear();
    return watchDeposits(payer, () => {
      if (!lastSubmission(payer)) job.clear();
    });
  }, [job.error, payer, canSign]);

  function execute(reviewed: Snapshot) {
    void job.run(async progress => {
      try {
        if (reviewed.phase === 'prepared') {
          await approve?.(plan, progress, hashes.fund);
        } else if (reviewed.action) {
          const kind = reviewed.action;
          await relay(payer, plan, reviewed, progress, hash => remember(plan, { [kind]: hash }));
        }
      } finally {
        refresh();
      }
    });
  }

  return <div class="stack transfer">
    <div class="between wrap">
      <a href="#" class="row link"><ArrowLeft size={17} />Back to {sender ? 'wallet' : 'relay'}</a>
      <button class="row link" disabled={job.busy} onClick={refresh}><RefreshCw size={15} />Refresh status</button>
    </div>
    <h1 aria-live="polite">{waiting ? 'Checking funding' : phase ? status[phase] : 'Transfer details'}</h1>
    <div class="columns">
      <div class="stack">
        <Instructions plan={plan} state={data} />
        <Receipt events={data?.events ?? []} hashes={hashes} />
      </div>
      <div class="panel stack actions">
        <Alert text={error} retry={refresh} />
        {!data && !error && <Busy step="Verifying on Stellar Testnet" />}
        {data && phase && <>
          {waiting ? <>
            <p>A funding transaction was signed. Wait for the locked balance before sharing the QR or starting another payment.</p>
            {review.error ? <Alert text={review.error} retry={review.refresh} /> :
              <Busy step={job.busy ? job.step : review.data === 'confirmed'
                ? 'Funding confirmed. Refreshing the balance' : 'Checking the previous transaction'} />}
          </> : data.closed || ['delivered', 'returned'].includes(phase) ?
            <div class="note row"><CircleCheck size={21} />{guidance[phase]}</div> :
            <p>{guidance[phase]}</p>}
          {sender && phase === 'prepared' && <RecipientNotice id={plan.recipient} />}
          {canSign && <p class="small">The recipient sees a temporary sender address.
            Avoid services that send refunds back to that address.</p>}
          {!data.closed && !['delivered', 'returned', 'unfunded'].includes(phase) && <Ledger state={data} plan={plan} />}
          {['unfunded', 'delivered', 'returned', 'expired'].includes(phase) && !data.closed && !action &&
            <p class="small">{data.ledger < plan.born + setupWidth
              ? `Release the XLM reserve from ledger #${plan.born + setupWidth}. You can return here from Activity.`
              : 'The account is empty. No reserve release is currently authorized.'}</p>}
          {phase === 'prepared' && !waiting && !canSign && <div class="note">
            {original ? 'Too close to expiry to approve. Check the final status before preparing another transfer.' :
              'Only the original wallet and fee account can approve this transfer. If approval is in progress, this page will update when Stellar confirms funding.'}
          </div>}
          {canSign && prior && <div class="note">{review.data === 'failed'
            ? 'The previous funding transaction failed.'
            : 'The previous submission window closed without confirmed funding.'} Check the details before approving again.</div>}
          {phase === 'returnable' && <span class="hint">Return attempt {(data.attempt ?? 0) + 1} of 3</span>}
          {action === 'close' && <p class="small">Close the empty transfer account to release its XLM reserve to the sponsor.</p>}
          {data.closed && <p class="small">Transfer account closed. Reserve released.</p>}
          {(action || canSign) && <button class="btn" disabled={job.busy} onClick={() => execute(data)}>
            {job.busy ? <Busy step={job.step} /> : canSign ?
              <><Fingerprint size={19} />Approve with passkey</> : <>{button}<ArrowUpRight size={17} /></>}
          </button>}
          {canSign && <p class="hint">Your classic account pays up to {decimal(maxFee)} Testnet XLM in funding fees.</p>}
          {action && <p class="hint">This device pays up to {decimal(BigInt(bump(payer, nextInstruction(plan, data)).fee))} Testnet XLM in fees.</p>}
          {hasReceipt(plan, data) && <div class="stack tight">
            <CopyButton title="Copy receipt link" label="Copy receipt link"
              value={new URL(`${sender ? peer : ''}#receipt/${code}`, location.href).href} />
            <p class="hint">Shares the amount, memo, addresses and public transactions.</p>
          </div>}
        </>}
        <Alert text={job.error} />
        {backup && <BackupQR id={id} code={code} />}
        {share && <>
          <QR code={code} name={id} />
          {sender && <a class="btn secondary" target="_blank" rel="noreferrer" href={`${peer}#open/${code}`}>
            Open in relay<ArrowUpRight size={17} />
          </a>}
        </>}
      </div>
    </div>
  </div>;
}
