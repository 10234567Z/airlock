import { ChevronDown, Plus, RefreshCw } from 'lucide-preact';
import { useState } from 'preact/hooks';
import { lastSubmission } from '../browser/deposits.ts';
import { decimal } from '../core/values.ts';
import type { Payer } from '../stellar/submit.ts';
import type { Wallet } from '../stellar/wallet.ts';
import { Address, Alert, Busy } from '../ui/common.tsx';
import { AssetLabel } from '../ui/Fields.tsx';
import { TopUp } from './TopUp.tsx';

export type BalanceProps = {
  wallet: Wallet; payer: Payer; balance?: bigint; error?: string; refresh: () => void;
};

export function Balance({ wallet, payer, balance, error, refresh }: BalanceProps) {
  const [deposit, setDeposit] = useState(false);
  return <section class="balance stack">
    <div class="between">
      <span class="eyebrow">Available balance</span>
      <button class="icon-btn" title="Refresh balance" aria-label="Refresh balance" onClick={refresh}>
        <RefreshCw size={16} />
      </button>
    </div>
    {error ? <Alert text={error} retry={refresh} /> : balance === undefined ? <Busy step="Reading USDC balance" /> :
      <div class="row wrap"><strong class="display number" data-balance>{decimal(balance)}</strong><AssetLabel /></div>}
    <button class="btn bright" onClick={() => setDeposit(true)}>
      {lastSubmission(payer) ? 'Check previous deposit' : <><Plus size={19} />Add USDC</>}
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
    {deposit && <TopUp payer={payer} wallet={wallet} refresh={refresh} close={() => {
      setDeposit(false); refresh();
    }} />}
  </section>;
}
