import { ArrowRight, ArrowUpRight, Fingerprint, KeyRound, ShieldCheck } from 'lucide-preact';
import { useState } from 'preact/hooks';
import receipts from '../../docs/receipts.json' with { type: 'json' };
import { clearRegistration, pending, saveRegistration, saveWallet } from '../browser/journal.ts';
import { recover, register } from '../browser/passkey.ts';
import { withPayerLock } from '../browser/payerLock.ts';
import { parseRequest } from '../core/request.ts';
import { decimal } from '../core/values.ts';
import { activate } from '../stellar/payer.ts';
import type { Payer } from '../stellar/submit.ts';
import { deploy, type Wallet } from '../stellar/wallet.ts';
import { Aperture } from '../ui/Aperture.tsx';
import { Alert, Busy } from '../ui/common.tsx';
import { message, useTask } from '../ui/hooks.ts';
import { peer } from '../ui/Shell.tsx';

const example = receipts.find(row => row.approvalOrigin.startsWith('https:') && row.outcome === 'delivered')!;

function RequestPreview({ uri }: { uri: string }) {
  try {
    const { amount, recipient, memo } = parseRequest(uri);
    return <div class="note stack tight">
      <div class="between wrap">
        <strong>Request for {decimal(amount)} USDC</strong>
        <a class="link" href="#">Dismiss</a>
      </div>
      <code>{recipient}</code>
      <div>Memo {memo.type === 'id' ? 'ID' : 'text'}: <bdi>{memo.value}</bdi></div>
      <span>This request is unsigned. Verify the details with the recipient before you approve.</span>
    </div>;
  } catch (error) {
    return <div class="stack tight">
      <Alert text={`Cannot import this request. ${message(error)}`} />
      <a class="link" href="#">Dismiss request</a>
    </div>;
  }
}

export function Connect({ payer, error, connected, request, retry }: {
  payer?: Payer; error?: string; connected: (wallet: Wallet) => void; request?: string; retry: () => void;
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
        wallet = await withPayerLock(payer, async () => {
          progress('Create a passkey on your device');
          const registration = current ?? await register(payer.id);
          saveRegistration(registration);
          setCurrent(registration);
          await activate(payer, progress);
          const { wallet } = await deploy(payer, registration, progress);
          clearRegistration();
          return wallet;
        });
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
        <h2>Save the transfer QR code.</h2>
        <p>Even if the wallet goes offline, another device can deliver the approved payment or return it after expiry.</p>
      </div>
    </div>
    <div class="connect-copy stack loose">
      <div class="stack">
        <span class="eyebrow row"><ShieldCheck size={17} />Stellar passkey wallet</span>
        <h1>Send USDC with <br />an exact memo.</h1>
        {request !== undefined ? <RequestPreview uri={request} /> :
          <p>Choose a classic Stellar account, lock in its deposit memo and approve the transfer with your passkey.</p>}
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
        <Alert text={error || job.error || (!supported ? 'This browser does not support passkeys.' : '')}
          retry={error ? retry : undefined} />
      </div>
      <p class="small">
        <a class="link" href={`${peer}#receipt/${example.code}`} target="_blank" rel="noreferrer">
          View a Testnet payment receipt <ArrowUpRight size={14} />
        </a>
      </p>
    </div>
  </section>;
}
