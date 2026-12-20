import { ChevronDown, Plus, RefreshCw } from 'lucide-preact';
import { useEffect, useState } from 'preact/hooks';
import { lastSubmission, watchDeposits } from '../browser/deposits.ts';
import { decimal } from '../core/values.ts';
import type { Payer } from '../stellar/submit.ts';
import type { Wallet } from '../stellar/wallet.ts';
import { Address, Alert, Busy } from '../ui/common.tsx';
import { AssetLabel } from '../ui/Fields.tsx';
import { DepositCheck } from './DepositCheck.tsx';
import { TopUp } from './TopUp.tsx';

export type BalanceProps = {
  wallet: Wallet; payer: Payer; balance?: bigint; error?: string; refresh: () => void;
  deposit?: string;
  setDeposit: (value?: string) => void;
};

export function Balance({ wallet, payer, balance, error, refresh, deposit, setDeposit }: BalanceProps) {
  const [previous, setPrevious] = useState(() => lastSubmission(payer));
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
      <button class="icon-btn" title="Refresh balance" aria-label="Refresh balance" onClick={refresh}>
        <RefreshCw size={16} />
      </button>
    </div>
    {error ? <Alert text={error} retry={refresh} /> : balance === undefined ? <Busy step="Reading USDC balance" /> :
      <div class="row wrap"><strong class="display number" data-balance>{decimal(balance)}</strong><AssetLabel /></div>}
    <button class="btn bright" onClick={() => { setPrevious(lastSubmission(payer)); setDeposit(''); }}>
      {previous ? 'Check previous deposit' : <><Plus size={19} />Add USDC</>}
    </button>
    <details>
      <summary>Wallet addresses <ChevronDown size={16} /></summary>
      <div class="stack tight small">
        Passkey wallet
        <Address id={wallet.id} label="wallet address" />
        Classic fee account
        <Address id={payer.id} label="fee account address" />
      </div>
    </details>
    {deposit !== undefined && (previous
      ? <DepositCheck key={previous.hash} payer={payer} step={previous} close={close} />
      : <TopUp initial={deposit} payer={payer} wallet={wallet} refresh={update} close={close} />)}
  </section>;
}
