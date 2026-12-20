import { ArrowRight, Clock3, ScanQrCode, Send } from 'lucide-preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { withIdlePayer } from '../browser/deposits.ts';
import { remember } from '../browser/journal.ts';
import { payerBusy } from '../browser/payerLock.ts';
import { parseRequest } from '../core/request.ts';
import { amountOf, checkAccount, decimal, ensure, stellarMemo, type DepositMemo } from '../core/values.ts';
import { seal, setupCost } from '../protocol/lock.ts';
import { Alert, Busy, MemoBytes } from '../ui/common.tsx';
import { AmountField, MemoField } from '../ui/Fields.tsx';
import { useTask } from '../ui/hooks.ts';
import { Scan } from '../ui/QR.tsx';
import { peer } from '../ui/Shell.tsx';
import type { WalletProps } from './Balance.tsx';
import { usePreviousTransfer } from './PreviousTransfer.tsx';

type Props = WalletProps & { request?: string };

export function NewTransfer({ wallet, payer, status, reserve, request, setDeposit }: Props) {
  const balance = status?.balance;
  const [recipient, setRecipient] = useState('');
  const [value, setValue] = useState('');
  const [memo, setMemo] = useState<DepositMemo>({ type: 'id', value: '' });
  const [ledgers, setLedgers] = useState(60);
  const [scan, setScan] = useState(false);
  const [imported, setImported] = useState(false);
  const keepDraft = useRef(false);
  const job = useTask();
  const previous = usePreviousTransfer(wallet.id, recipient, value, memo);
  const cost = reserve.data ? setupCost(reserve.data) : undefined;
  const missing = imported && balance !== undefined ? amountOf(value) - balance : 0n;
  useLayoutEffect(() => {
    if (previous.review && job.error === payerBusy) job.clear();
  }, [Boolean(previous.review), job.error]);

  function clearDetails() {
    setImported(false);
    setValue('');
    setRecipient('');
    setMemo({ type: 'id', value: '' });
    job.clear();
  }

  // An edited or superseded link must not restore the old recipient and
  // memo on reload. Keep the current fields only for this deliberate edit.
  function detach() {
    if (request === undefined) return;
    keepDraft.current = true;
    location.replace('#');
  }

  function load(text: string) {
    clearDetails();
    if (text.startsWith('G')) {
      checkAccount(text);
      setRecipient(text);
    } else {
      const request = parseRequest(text);
      setValue(decimal(request.amount));
      setRecipient(request.recipient);
      setMemo(request.memo);
      setImported(true);
    }
    setScan(false);
  }

  // Replace the previous terms before the new request is visible.
  useLayoutEffect(() => {
    if (request !== undefined) void job.run(async () => load(request));
    else if (!keepDraft.current) clearDetails();
    keepDraft.current = false;
  }, [request]);

  function prepare() {
    if (previous.review) return;
    void job.run(async progress => {
      const amount = amountOf(value);
      checkAccount(recipient);
      stellarMemo(memo);
      ensure(balance !== undefined && balance >= amount, 'Add USDC or reduce the amount to fit your balance.');
      ensure(cost, 'Check the Testnet reserve before preparing a transfer.');
      const payment = { amount, recipient, memo };
      await withIdlePayer(payer, async () => {
        if (!previous.check(payment)) return;
        const { plan } = await seal(payer, wallet, payment, ledgers, cost, progress,
          (p, setup) => remember(p, { setup }));
        const route = `#transfer/${plan.transit}`;
        if (request !== undefined) location.replace(route);
        else location.hash = route;
      });
    });
  }

  return <section class="panel stack">
    <div class="between wrap">
      <h2 class="row"><Send size={20} />New transfer</h2>
      <button class="link row" disabled={job.busy} aria-expanded={scan} onClick={() => setScan(!scan)}>
        <ScanQrCode size={17} />{scan ? 'Hide scanner' : 'Scan request'}
      </button>
    </div>
    {scan && !job.busy && <Scan onCode={text => { detach(); load(text); }} />}
    {imported && <div class="note stack tight">
      Request imported. This request is unsigned. Verify the amount, address and memo with the recipient.
      <button type="button" class="link row" disabled={job.busy} onClick={() => {
        detach();
        setImported(false);
      }}>
        Edit details
      </button>
    </div>}
    <form onSubmit={e => { e.preventDefault(); prepare(); }}>
      <fieldset class="stack" disabled={job.busy || imported}>
        <AmountField value={value} set={setValue} max={imported ? undefined : balance} />
        <div class="field">
          <label for="recipient">Recipient address</label>
          <textarea id="recipient" class="mono" rows={2} name="destination" required spellcheck={false}
            autoComplete="off" autoCapitalize="off" value={recipient}
            onInput={e => {
              const next = e.currentTarget.value.trim();
              if (recipient && next !== recipient && memo.value) setMemo({ type: 'id', value: '' });
              setRecipient(next);
            }}
            onPaste={e => {
              const pasted = e.clipboardData?.getData('text').trim();
              if (!pasted?.startsWith('web+stellar:')) return;
              e.preventDefault();
              detach();
              void job.run(async () => load(pasted));
            }} />
          <span class="hint">Paste a G address or payment request.{' '}
            <a class="link" href={`${peer}#receive`} target="_blank" rel="noreferrer">Create a request</a>
          </span>
        </div>
        <MemoField memo={memo} set={setMemo} />
      </fieldset>
      {imported && <MemoBytes memo={memo} />}
      <fieldset class="stack" disabled={job.busy}>
        <div class="field">
          <label for="window" class="row"><Clock3 size={15} />Delivery window</label>
          <select id="window" name="window" value={ledgers} onChange={e => setLedgers(Number(e.currentTarget.value))}>
            {[12, 24, 60, 120, 720].map(n => <option key={n} value={n}>
              {n} ledgers · about {n / 12} {n === 12 ? 'minute' : 'minutes'}
            </option>)}
          </select>
          <span class="hint">Starts at preparation. After expiry, submit a return to recover undelivered funds.</span>
        </div>
      </fieldset>
      <Alert text={job.error} />
      {!job.busy && previous.review ? previous.review : missing > 0n && !job.busy ? <>
        <button type="button" class="btn" onClick={() => setDeposit(decimal(missing))}>
          Add {decimal(missing)} USDC to wallet<ArrowRight size={17} />
        </button>
        <p class="hint">You need {decimal(missing)} more USDC for this request. Review the deposit first, then prepare the transfer.</p>
      </> : <>
        {Boolean(balance) && (cost ? <div class="details">
          <div><span>Temporary reserve</span><strong>{decimal(cost.reserve)} XLM</strong></div>
          <div><span>Maximum setup fee</span><strong>{decimal(cost.fee)} XLM</strong></div>
        </div> : reserve.error ? <Alert text={reserve.error} retry={reserve.refresh} /> :
          <Busy step="Checking the Testnet reserve" />)}
        <button class="btn" disabled={job.busy || !balance || !cost}>
          {job.busy ? <Busy step={job.step} /> : <>Prepare transfer<ArrowRight size={17} /></>}
        </button>
        <p class="hint">{balance === 0n ? 'Add USDC to prepare a transfer.' :
          'Closing the transfer releases the remaining reserve. USDC moves only after passkey approval.'}</p>
      </>}
    </form>
  </section>;
}
