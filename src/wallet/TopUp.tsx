import { ArrowRight, CheckCircle2 } from 'lucide-preact';
import { useState } from 'preact/hooks';
import { deposit } from '../browser/deposits.ts';
import { amountOf, decimal, ensure } from '../core/values.ts';
import { classic } from '../stellar/network.ts';
import type { Payer, Receipt } from '../stellar/submit.ts';
import { depositFeeLimit, quote, type Quote } from '../stellar/topup.ts';
import { readSigner, type Wallet } from '../stellar/wallet.ts';
import { Alert, Busy, HashLink, Modal, short } from '../ui/common.tsx';
import { AmountField } from '../ui/Fields.tsx';
import { useLive, useTask } from '../ui/hooks.ts';

type Props = { wallet: Wallet; payer: Payer; initial: string; close: () => void; refresh: () => void };

export function TopUp({ wallet, payer, initial, close, refresh }: Props) {
  const [value, setValue] = useState(initial);
  const [offer, setOffer] = useState<Quote>();
  const [receipts, setReceipts] = useState<{ deposit: Receipt; exchange?: Receipt }>();
  const job = useTask();
  const balance = useLive(() => classic(payer.id), payer.id);
  const available = balance.data?.line?.balance;

  function proceed() {
    void job.run(async progress => {
      if (!offer) {
        progress('Reading the Stellar exchange');
        setOffer(await quote(payer, amountOf(value)));
        return;
      }
      try {
        progress('Verifying the receiving wallet');
        ensure(await readSigner(wallet.id) === wallet.publicKey, 'Reconnect your wallet to continue.');
        setReceipts(await deposit(payer, wallet.id, offer, progress));
      } finally {
        setOffer(undefined);
        balance.refresh();
        refresh();
      }
    });
  }

  return <Modal title={receipts ? 'USDC added' : offer ? 'Review deposit' : 'Add USDC'} close={close} busy={job.busy}>
    {receipts ? <div class="stack">
      <div class="row note"><CheckCircle2 size={18} />{value} USDC deposited to {short(wallet.id)}</div>
      {receipts.exchange && <div class="between">Stellar exchange<HashLink id={receipts.exchange.hash} /></div>}
      <div class="between">Wallet deposit<HashLink id={receipts.deposit.hash} /></div>
      <div class="between wrap small"><span>Network fees paid</span>
        <strong>{decimal(BigInt(receipts.deposit.fee) + BigInt(receipts.exchange?.fee ?? 0))} XLM</strong>
      </div>
      <button class="btn" onClick={close}>Done</button>
    </div> : <form onSubmit={e => { e.preventDefault(); proceed(); }}>
      {offer ? <div class="details">
        <div><span>To passkey wallet</span><code>{wallet.id}</code></div>
        <div><span>Deposit amount</span><strong>{decimal(offer.amount)} USDC</strong></div>
        <div><span>From classic account</span><strong>{decimal(offer.amount - offer.buy)} USDC</strong></div>
        {offer.buy > 0n && <>
          <div><span>Buy on Stellar</span><strong>{decimal(offer.buy)} USDC</strong></div>
          <div><span>Quoted cost</span><strong>{decimal(offer.price)} XLM</strong></div>
          <div><span>Maximum cost</span><strong>{decimal(offer.maximum)} XLM</strong></div>
          {offer.trustReserve > 0n && <>
            <div><span>New trustline reserve</span><strong>{decimal(offer.trustReserve)} XLM</strong></div>
            <p class="hint">Stellar holds this XLM in your classic account while the USDC trustline is open.</p>
          </>}
        </>}
        <div><span>Network fee limit</span><strong>{decimal(depositFeeLimit(offer))} XLM</strong></div>
        <p class="hint">{offer.buy > 0n
          ? 'Quote valid for 60 seconds with up to 1% price movement. The separate fee limit covers both transactions.'
          : 'Review valid for 60 seconds. This deposit uses your classic USDC balance without an exchange.'}</p>
      </div> : <>
        <p class="small">Use USDC already in your classic account first. Exchange Testnet XLM from Friendbot for the rest.</p>
        <fieldset disabled={job.busy}>
          <AmountField value={value} set={setValue} max={available} />
        </fieldset>
        {balance.data?.account && <div class="details">
          <div><span>Classic balance</span><strong>{decimal(available ?? 0n)} USDC</strong></div>
          <div><span>Testnet balance</span><strong>{decimal(balance.data.account.balance)} XLM</strong></div>
        </div>}
      </>}
      <Alert text={job.error || (offer ? undefined : balance.error)} />
      <button class="btn" disabled={job.busy}>
        {job.busy ? <Busy step={job.step} /> : <>{offer ? 'Confirm deposit' : 'Review deposit'}<ArrowRight size={17} /></>}
      </button>
      {offer && !job.busy && <button class="link" type="button" onClick={() => setOffer(undefined)}>Edit amount</button>}
    </form>}
  </Modal>;
}
