import { CircleCheck } from 'lucide-preact';
import { useState } from 'preact/hooks';
import { withPayerLock } from '../browser/payerLock.ts';
import { decimal, ensure } from '../core/values.ts';
import { changeRequirement, memoField, memoRequirement, reviewRequirement } from '../stellar/memo.ts';
import type { Payer, Receipt } from '../stellar/submit.ts';
import { Alert, Busy, HashLink, Modal } from '../ui/common.tsx';
import { useLive, useTask } from '../ui/hooks.ts';

type Props = { payer: Payer; publish: boolean };

function Confirmation({ payer, publish, receipt }: Props & { receipt: Receipt }) {
  const { data, error, refresh } = useLive(async () => {
    const current = await memoRequirement(payer.id);
    ensure(current.ledger >= receipt.ledger && current.rule === (publish ? 'required' : 'absent'),
      'The transaction settled but the current memo setting could not be confirmed.');
    return current;
  }, receipt.hash);
  return <>
    <div class="between wrap">Fee · {decimal(BigInt(receipt.fee))} XLM<HashLink id={receipt.hash} /></div>
    {error ? <Alert text={error} retry={refresh} /> : !data ? <Busy step="Checking account data" /> :
      <div class="note row" role="status"><CircleCheck size={18} />
        Memo requirement {publish ? 'published' : 'removed'}. Verified at ledger #{data.ledger}.
      </div>}
  </>;
}

function Review({ payer, publish, close }: Props & { close: () => void }) {
  const { data, error, refresh } = useLive(() => reviewRequirement(payer.id, publish), payer.id);
  const [hash, setHash] = useState<string>();
  const [receipt, setReceipt] = useState<Receipt>();
  const job = useTask();
  return <Modal title={publish ? 'Publish memo requirement' : 'Remove memo requirement'} close={close} busy={job.busy}>
    <div class="stack">
      {receipt ? <>
        <Confirmation payer={payer} publish={publish} receipt={receipt} />
        <button class="btn" onClick={close}>Done</button>
      </> : error ? <Alert text={error} retry={refresh} /> : !data ? <Busy step="Checking the account and reserve" /> : <>
        <p class="small">{publish
          ? 'Ask compatible wallets to include a memo when paying this address. This public setting applies to all assets.'
          : 'Compatible wallets will no longer see a memo requirement for this address. Existing payment requests still include their memos.'}</p>
        <div class="details">
          <div><span>Receiving account</span><code>{payer.id}</code></div>
          <div><span>SEP-29 account data</span><code>{publish ? `${memoField} = 1` : `Remove ${memoField}`}</code></div>
          <div><span>{publish ? 'Reserve held' : 'Reserve released'}</span><strong>{decimal(data.reserve)} XLM</strong></div>
          <div><span>Maximum fee</span><strong>{decimal(data.fee)} XLM</strong></div>
        </div>
        <p class="hint">Stellar still accepts payments without a memo. This setting cannot validate a memo’s type or value.
          The relay account pays in Testnet XLM. No USDC moves.</p>
        {job.error ? <>
          <Alert text={job.error} />
          {hash && <div class="between wrap small">Transaction hash<HashLink id={hash} /></div>}
        </> : <button class="btn" disabled={job.busy} onClick={() => job.run(async progress => {
          progress('Updating the memo requirement');
          setReceipt(await withPayerLock(payer, () => changeRequirement(payer, data, setHash)));
        })}>
          {job.busy ? <Busy step={job.step} /> : publish ? 'Confirm publication' : 'Confirm removal'}
        </button>}
      </>}
    </div>
  </Modal>;
}

export function MemoRequirement({ payer }: { payer: Payer }) {
  const { data, error, refresh } = useLive(() => memoRequirement(payer.id), payer.id, 30_000);
  const [publish, setPublish] = useState<boolean>();
  const active = data?.rule === 'required';
  return <div class="stack tight">
    {error ? <Alert text={error} retry={refresh} /> : !data ? <Busy step="Reading the memo setting" /> :
      data.rule === 'unknown' ? <p class="small">This address has a custom memo setting. Airlock leaves it unchanged.</p> : <>
        <div class="between wrap">
          <strong class="small">Memo requirement · {active ? 'Published' : 'Off'}</strong>
          <button class="link" onClick={() => setPublish(!active)}>
            {active ? 'Remove requirement' : 'Publish requirement'}
          </button>
        </div>
        <p class="hint">SEP-29 asks compatible wallets to include a memo. Stellar does not enforce it.</p>
      </>}
    {publish !== undefined && <Review payer={payer} publish={publish} close={() => { setPublish(undefined); refresh(); }} />}
  </div>;
}
