import { ArrowDownLeft, ArrowRight, Plus, QrCode, Shuffle } from 'lucide-preact';
import { useState } from 'preact/hooks';
import { requestCode } from '../core/request.ts';
import { amountOf, decimal, type DepositMemo } from '../core/values.ts';
import { incoming } from '../stellar/incoming.ts';
import { checkDestination, classic } from '../stellar/network.ts';
import { activate } from '../stellar/payer.ts';
import type { Payer } from '../stellar/submit.ts';
import { Address, Alert, Busy, HashLink } from './common.tsx';
import { AmountField, MemoField } from './Fields.tsx';
import { useLive, useTask } from './hooks.ts';
import { QR } from './QR.tsx';

function Request({ id }: { id: string }) {
  const [value, setValue] = useState('');
  const [memo, setMemo] = useState<DepositMemo>({ type: 'id', value: '' });
  const [code, setCode] = useState('');
  const job = useTask();
  return <section class="panel stack">
    <h2 class="row"><QrCode size={21} />Payment request</h2>
    {code ? <>
      <p>Share this request for <strong>{value} USDC</strong> with memo {memo.type === 'id' ? 'ID' : 'text'} <bdi>{memo.value}</bdi>.</p>
      <QR code={code} name="request" />
      <button class="btn secondary" onClick={() => setCode('')}>Edit request</button>
    </> : <form onSubmit={event => {
      event.preventDefault();
      void job.run(async progress => {
        const amount = amountOf(value);
        const uri = requestCode({ amount, memo, recipient: id });
        progress('Checking available capacity');
        await checkDestination(id, amount);
        setCode(uri);
      });
    }}>
      <p class="small">Share the address, amount and memo together. The sender can scan this request in the wallet.</p>
      <fieldset class="stack" disabled={job.busy}>
        <AmountField value={value} set={setValue} />
        <div class="stack tight">
          <MemoField memo={memo} set={setMemo} />
          {memo.type === 'id' && <button type="button" class="link row" onClick={() => {
            setMemo({ type: 'id', value: String(crypto.getRandomValues(new BigUint64Array(1))[0]) });
          }}><Shuffle size={14} />Generate a memo ID</button>}
        </div>
      </fieldset>
      <Alert text={job.error} />
      <button class="btn" disabled={job.busy}>{job.busy ? <Busy step={job.step} /> :
        <>Create request<ArrowRight size={17} /></>}</button>
    </form>}
  </section>;
}

function Inbox({ id }: { id: string }) {
  const { data, error, refresh } = useLive(() => incoming(id), id, 10_000);
  return <section class="panel stack">
    <h2>Recent deposits</h2>
    <Alert text={error} retry={refresh} />
    {!data && !error && <Busy step="Reading Stellar Horizon" />}
    {data?.length === 0 && <p class="small">No classic USDC deposits in the last 30 payment operations.</p>}
    {data?.map(payment => <div class="between record" key={payment.id}>
      <div>
        <strong>+{decimal(amountOf(payment.amount))} USDC</strong>
        <p class="small">Memo {payment.transaction.memo_type}: <bdi>{payment.transaction.memo}</bdi></p>
      </div>
      <HashLink id={payment.transaction_hash} />
    </div>)}
  </section>;
}

export function Receive({ payer }: { payer: Payer }) {
  const job = useTask();
  const { data, error, refresh } = useLive(() => classic(payer.id), payer.id, 9000);
  return <div class="stack loose">
    <div class="stack tight">
      <h1>Receive USDC</h1>
      <p>Accept classic payments and check their deposit memos on Stellar Testnet.</p>
    </div>
    <Alert text={error} retry={refresh} />
    {!data && !error && <Busy step="Reading your receiving account" />}
    {data && <div class="columns">
      <div class="stack">
        <section class="panel stack">
          <h2 class="row"><ArrowDownLeft size={21} />Classic account</h2>
          {data.line && <>
            <div class="number display">{decimal(data.line.balance)} USDC</div>
            <Address id={payer.id} label="receiving address" />
          </>}
          <p class="small">This browser holds the key for this Testnet address. It also pays network fees. Clearing site data removes access to this account.</p>
          {!data.line && <button class="btn" disabled={job.busy} onClick={() => job.run(async progress => {
            await activate(payer, progress, true);
            refresh();
          })}>{job.busy ? <Busy step={job.step} /> : <><Plus size={17} />Enable USDC deposits</>}</button>}
          <Alert text={job.error} />
        </section>
        {data.line && <Inbox id={payer.id} />}
      </div>
      {data.line ? <Request id={payer.id} /> : <aside class="panel stack">
        <h2>Before you receive</h2>
        <p>Enable a Circle USDC trustline to get a receiving address and create payment requests. Friendbot supplies Testnet XLM if this device needs an account.</p>
      </aside>}
    </div>}
  </div>;
}
