import { ArrowRight, ArrowUpRight, Fingerprint, KeyRound, ShieldCheck } from 'lucide-preact';
import { useState } from 'preact/hooks';
import receipts from '../../docs/receipts.json' with { type: 'json' };
import { clearRegistration, pending, saveRegistration, saveWallet } from '../browser/journal.ts';
import { recover, register } from '../browser/passkey.ts';
import { activate } from '../stellar/payer.ts';
import type { Payer } from '../stellar/submit.ts';
import { deploy, type Wallet } from '../stellar/wallet.ts';
import { Aperture } from '../ui/Aperture.tsx';
import { Alert, Busy } from '../ui/common.tsx';
import { useTask } from '../ui/hooks.ts';
import { peer } from '../ui/Shell.tsx';

export function Connect({ payer, error, connected }: {
  payer?: Payer; error?: string; connected: (wallet: Wallet) => void;
}) {
  const [current, setCurrent] = useState(pending);
  const job = useTask();
  const supported = Boolean(window.PublicKeyCredential && navigator.credentials);

  function open(existing: boolean) {
    if (!payer) return;
    void job.run(async progress => {
      let wallet: Wallet;
      if (existing) {
        progress('Choose your Airlock passkey');
        wallet = await recover();
        await activate(payer, progress);
      } else {
        progress('Create a passkey on your device');
        const registration = current ?? await register(payer.id);
        saveRegistration(registration);
        setCurrent(registration);
        await activate(payer, progress);
        wallet = (await deploy(payer, registration, progress)).wallet;
        clearRegistration();
      }
      saveWallet(wallet);
      connected(wallet);
    });
  }

  const disabled = !payer || job.busy || !supported;
  return <section class="connect">
    <div class="art">
      <Aperture />
      <div class="art-copy stack tight">
        <h2>Your backup is a QR code.</h2>
        <p>Even if the wallet goes offline, another device can deliver the approved payment or return it after expiry.</p>
      </div>
    </div>
    <div class="connect-copy stack loose">
      <div class="stack">
        <span class="eyebrow row"><ShieldCheck size={17} />Stellar passkey wallet</span>
        <h1>Send USDC with <br />an exact memo.</h1>
        <p>Choose a classic Stellar account, lock in its deposit memo and approve the transfer with your passkey.</p>
      </div>
      <div class="stack tight">
        <button class="btn" onClick={() => open(false)} disabled={disabled}>
          <Fingerprint size={20} />{current ? 'Finish wallet setup' : 'Create passkey wallet'}<ArrowRight size={17} />
        </button>
        <button class="btn secondary" disabled={disabled} onClick={() => open(true)}>
          <KeyRound size={18} />Use existing passkey
        </button>
        {current && !job.busy && <button class="link" onClick={() => {
          clearRegistration(); setCurrent(undefined); job.clear();
        }}>Discard unfinished setup</button>}
        {job.busy && <Busy step={job.step} />}
        <Alert text={error || job.error || (!supported ? 'This browser does not support passkeys.' : '')} />
      </div>
      <p class="small">
        <a class="link" href={`${peer}#receipt/${receipts[0]!.code}`} target="_blank" rel="noreferrer">
          View a Testnet payment receipt <ArrowUpRight size={14} />
        </a>
      </p>
    </div>
  </section>;
}
