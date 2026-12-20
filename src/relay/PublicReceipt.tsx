import { CircleCheck, FileCheck2, Fingerprint } from 'lucide-preact';
import { decode, type Plan } from '../core/code.ts';
import { verifyApproval } from '../protocol/approval.ts';
import { history, settlement, type Event } from '../protocol/history.ts';
import { Address, Alert, Busy, CopyButton, HashLink } from '../ui/common.tsx';
import { useLive } from '../ui/hooks.ts';
import { Instructions, Receipt } from '../ui/Receipt.tsx';

function Approval({ plan, fund }: { plan: Plan; fund: Event }) {
  const { data: origin, error, refresh } = useLive(() => verifyApproval(plan, fund), fund.hash);
  if (error) return <Alert text={`Passkey check unavailable. ${error}`} retry={refresh} />;
  if (!origin) return <Busy step="Checking the passkey signature" />;
  return <div class="stack tight">
    <strong class="row"><Fingerprint size={18} />Passkey signature verified</strong>
    <p class="small">The current wallet signer matches the approval for this amount and transfer account.</p>
    <span class="small">Signed origin: <code>{origin}</code></span>
  </div>;
}

export function PublicReceipt({ code }: { code: string }) {
  const { data, error, refresh } = useLive(async () => {
    const plan = decode(code);
    const events = await history(plan);
    return { plan, events, ...settlement(plan, events) };
  }, code);

  if (!data) return <div class="stack">
    <h1>Transfer receipt</h1>
    {error ? <Alert text={error} retry={refresh} /> : <Busy step="Verifying the transactions on Stellar Testnet" />}
  </div>;

  const { plan, events, fund, result, close } = data;
  const paid = result.kind === 'payment';
  return <div class="stack transfer">
    <div class="between wrap">
      <span class="eyebrow muted row"><FileCheck2 size={17} />Stellar Testnet receipt</span>
      <CopyButton title="Copy receipt link" label="Copy receipt link" value={location.href} />
    </div>
    <div class="stack tight">
      <h1>{paid ? 'Payment delivered' : 'USDC returned'}</h1>
      <p><time dateTime={result.time}>{new Date(result.time).toUTCString()}</time> · Ledger #{result.ledger}</p>
    </div>
    <div class="columns">
      <Instructions plan={plan} />
      <div class="stack">
        <section class="panel stack">
          <div class="note row"><CircleCheck size={21} />{paid
            ? 'The classic payment matches the amount, recipient and memo locked on Stellar.'
            : 'The payment was not delivered. Stellar confirmed the return to the original wallet.'}</div>
          <div class="between wrap">
            <strong>{paid ? 'Payment' : 'Return'} transaction</strong>
            <HashLink id={result.hash} />
          </div>
          <Approval plan={plan} fund={fund} />
          <div class="stack tight">
            <span class="label">Settlement fee payer</span>
            <Address id={result.payer} label="fee payer" />
            <p class="small">{result.payer === plan.sponsor
              ? 'The reserve sponsor also paid the settlement fee.'
              : 'A separate account paid the settlement fee.'}{close && ' The reserve was released.'}</p>
          </div>
        </section>
        <Receipt events={events} hashes={{}} />
      </div>
    </div>
    <p class="small">Read-only receipt from Stellar Horizon and RPC. It confirms the on-chain result only. Testnet history can expire.</p>
  </div>;
}
