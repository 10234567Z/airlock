import { CircleCheck } from 'lucide-preact';
import { useState } from 'preact/hooks';
import { withIdlePayer } from '../browser/deposits.ts';
import { decimal } from '../core/values.ts';
import { duration, extendStorage, reviewExtension, verifyExtension } from '../stellar/storage.ts';
import type { Payer, Receipt } from '../stellar/submit.ts';
import type { Wallet } from '../stellar/wallet.ts';
import { Alert, Busy, HashLink, Modal } from '../ui/common.tsx';
import { useLive, useTask } from '../ui/hooks.ts';

function Confirmation({ wallet, receipt, withBalance }: {
  wallet: Wallet; receipt: Receipt; withBalance: boolean;
}) {
  const { data, error, refresh } = useLive(() => verifyExtension(wallet, receipt, withBalance), receipt.hash);
  return <>
    <div class="between wrap">Storage fee · {decimal(BigInt(receipt.fee))} XLM<HashLink id={receipt.hash} /></div>
    {error ? <Alert text={error} retry={refresh} /> : !data ? <Busy step="Checking the new storage lifetime" /> :
      <div class="note row" role="status"><CircleCheck size={19} />
        {withBalance ? 'Wallet and balance' : 'Wallet'} storage verified through ledger #{withBalance ? data.until : data.instanceUntil}.
      </div>}
  </>;
}

export function StorageReview({ wallet, payer, close }: {
  wallet: Wallet; payer: Payer; close: () => void;
}) {
  const { data, error, refresh } = useLive(() => reviewExtension(payer, wallet), wallet.id);
  const [receipt, setReceipt] = useState<Receipt>();
  const job = useTask();
  const withBalance = data?.state.balanceUntil !== undefined;
  return <Modal title={receipt ? 'Storage transaction confirmed' : 'Extend wallet storage'} close={close} busy={job.busy}>
    <div class="stack">
      {receipt ? <>
        <Confirmation wallet={wallet} receipt={receipt} withBalance={withBalance} />
        <button class="btn" onClick={close}>Done</button>
      </> : error ? <Alert text={error} retry={refresh} /> : !data ? <Busy step="Checking the Testnet storage fee" /> : <>
        <p class="small">Stellar archives expired records. Keep {withBalance ? 'your wallet and its USDC balance entry' : 'your wallet entry'} active
          for {duration.toLocaleString('en-US')} ledgers from confirmation, about 90 days.</p>
        <div class="details">
          <div><span>Passkey wallet</span><code>{wallet.id}</code></div>
          <div><span>Current wallet expiry</span><strong>#{data.state.instanceUntil}</strong></div>
          {withBalance && <div><span>Current balance expiry</span><strong>#{data.state.balanceUntil}</strong></div>}
          <div><span>Maximum fee</span><strong>{decimal(BigInt(data.tx.fee))} XLM</strong></div>
        </div>
        <p class="hint">Your classic account pays in Testnet XLM. No USDC moves. This leaves payment deadlines unchanged.
          A Testnet reset can still remove the wallet.</p>
        {job.error ? <Alert text={job.error} /> :
          <button class="btn" disabled={job.busy} onClick={() => job.run(async progress => {
            progress('Extending wallet storage');
            setReceipt(await withIdlePayer(payer, () => extendStorage(payer, wallet, data)));
          })}>
            {job.busy ? <Busy step={job.step} /> : 'Confirm extension'}
          </button>}
      </>}
    </div>
  </Modal>;
}
