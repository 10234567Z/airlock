import { ChevronDown, Plus, RefreshCw } from 'lucide-preact';
import { useEffect, useState } from 'preact/hooks';
import { lastSubmission, watchDeposits } from '../browser/deposits.ts';
import { decimal } from '../core/values.ts';
import { accountXlm } from '../stellar/reserves.ts';
import type { WalletStatus } from '../stellar/storage.ts';
import type { Payer } from '../stellar/submit.ts';
import type { Wallet } from '../stellar/wallet.ts';
import { Address, Alert, Busy } from '../ui/common.tsx';
import { AssetLabel } from '../ui/Fields.tsx';
import type { useLive } from '../ui/hooks.ts';
import { DepositCheck } from './DepositCheck.tsx';
import { StorageReview } from './StorageReview.tsx';
import { TopUp } from './TopUp.tsx';

export type WalletProps = {
  wallet: Wallet; payer: Payer; status?: WalletStatus;
  reserve: ReturnType<typeof useLive<bigint>>;
  setDeposit: (value?: string) => void;
};

type BalanceProps = WalletProps & {
  error?: string; refresh: () => void;
  deposit?: string;
};

export function Balance({ wallet, payer, status, reserve, error, refresh, deposit, setDeposit }: BalanceProps) {
  const [previous, setPrevious] = useState(() => lastSubmission(payer));
  const [extending, setExtending] = useState(false);
  const xlm = status?.payerAccount && reserve.data ? accountXlm(reserve.data, status.payerAccount) : undefined;
  useEffect(() => watchDeposits(payer, () => {
    const pending = lastSubmission(payer);
    setPrevious(pending);
    if (!pending) setDeposit();
    refresh();
  }), [payer, refresh, setDeposit]);
  function update() {
    setPrevious(lastSubmission(payer));
    refresh();
  }
  function close() {
    setDeposit();
    update();
  }
  return <section class="balance stack">
    <div class="between">
      <span class="eyebrow">Available balance</span>
      <button class="icon-btn" title="Refresh balance" aria-label="Refresh balance"
        onClick={() => { refresh(); reserve.refresh(); }}>
        <RefreshCw size={16} />
      </button>
    </div>
    {error ? <Alert text={error} retry={refresh} /> : !status ? <Busy step="Reading USDC balance" /> :
      <div class="row wrap"><strong class="display number" data-balance>{decimal(status.balance)}</strong><AssetLabel /></div>}
    {status?.classicBalance ? <div class="stack tight small">
      <strong>{decimal(status.classicBalance)} USDC in your classic account</strong>
      <span>{previous ? 'Check the previous deposit before moving this balance.' :
        'This is separate from your wallet balance. Add USDC uses it first.'}</span>
    </div> : null}
    <button class="btn bright" disabled={!previous && !status} onClick={() => { setPrevious(lastSubmission(payer)); setDeposit(''); }}>
      {previous ? 'Check previous deposit' : <><Plus size={19} />Add USDC</>}
    </button>
    <details>
      <summary>Wallet details {status && status.days <= 2 && '· Storage expires soon'}<ChevronDown size={16} /></summary>
      <div class="stack tight small">
        Passkey wallet
        <Address id={wallet.id} label="wallet address" />
        Classic fee account
        <Address id={payer.id} label="fee account address" />
        {xlm && <div class="stack tight">
          <div class="between wrap"><span>Available for fees and purchases</span><strong>{decimal(xlm.available)} XLM</strong></div>
          <div class="between wrap"><span>Minimum balance</span><strong>{decimal(xlm.minimum)} XLM</strong></div>
          {xlm.sponsoring > 0n && <span>Includes {decimal(xlm.sponsoring)} XLM in sponsored reserves.</span>}
        </div>}
        {status && !status.payerAccount && <span>Reconnect with your passkey to activate this fee account.</span>}
        {status && <div class="between wrap">
          <div>Testnet storage · {status.days <= 1 ? 'a day or less' : `about ${status.days} days`} left
            <div>Active through ledger #{status.until}</div>
          </div>
          {status.canExtend && !previous && <button class="btn compact secondary" onClick={() => setExtending(true)}>
            Extend storage
          </button>}
        </div>}
      </div>
    </details>
    {extending && <StorageReview wallet={wallet} payer={payer} close={() => { setExtending(false); update(); }} />}
    {deposit !== undefined && (previous
      ? <DepositCheck key={previous.hash} payer={payer} step={previous} close={close} />
      : <TopUp initial={deposit} payer={payer} wallet={wallet} refresh={update} close={close} />)}
  </section>;
}
