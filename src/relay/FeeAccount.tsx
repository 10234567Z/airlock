import { ChevronDown, Fuel } from 'lucide-preact';
import { decimal } from '../core/values.ts';
import { classic } from '../stellar/network.ts';
import { activate } from '../stellar/payer.ts';
import type { Payer } from '../stellar/submit.ts';
import { Address, Alert, Busy } from '../ui/common.tsx';
import { useLive, useTask } from '../ui/hooks.ts';

export function FeeAccount({ payer }: { payer: Payer }) {
  const { data, error, refresh } = useLive(() => classic(payer.id), payer.id, 12_000);
  const job = useTask();
  return <section class="balance stack">
    <span class="eyebrow row"><Fuel size={18} />Relay fee account</span>
    {error ? <Alert text={error} retry={refresh} /> : !data ? <Busy step="Reading fee account" /> :
      data.account ? <div class="display number">{decimal(data.account.balance)} XLM</div> :
        <button class="btn bright" disabled={job.busy} onClick={() => job.run(async progress => {
          await activate(payer, progress);
          refresh();
        })}>{job.busy ? <Busy step={job.step} /> : 'Get Testnet XLM'}</button>}
    <span class="small">The relay signs only the network fee. Friendbot funds this device automatically on first submission.</span>
    <Alert text={job.error} />
    <details>
      <summary>Fee address <ChevronDown size={16} /></summary>
      <Address id={payer.id} label="fee address" />
    </details>
  </section>;
}
