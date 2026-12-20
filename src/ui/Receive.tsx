import { ArrowDownLeft, ArrowRight, CheckCircle2, Clock3, Plus, QrCode, Shuffle } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import {
  activeRequest, checkRequestHistory, clearRequest, saveRequest, watchRequest, type ActiveRequest,
} from '../browser/journal.ts';
import { withPayerLock } from '../browser/payerLock.ts';
import { parseRequest, requestCode } from '../core/request.ts';
import { amountOf, decimal, type DepositMemo } from '../core/values.ts';
import { inbox, operationNumber, type PaymentRecord } from '../stellar/incoming.ts';
import { checkDestination, classic } from '../stellar/network.ts';
import { activate } from '../stellar/payer.ts';
import type { Payer } from '../stellar/submit.ts';
import { Address, Alert, Busy, CopyButton, HashLink, MemoBytes } from './common.tsx';
import { AmountField, MemoField } from './Fields.tsx';
import { useLive, useTask } from './hooks.ts';
import { QR } from './QR.tsx';

type RequestProps = {
  id: string;
  walletURL?: string;
  active?: ActiveRequest;
  setActive: (value?: ActiveRequest) => void;
  received?: PaymentRecord[];
  unavailable: boolean;
};

function Request({ id, walletURL, active, setActive, received, unavailable }: RequestProps) {
  const [value, setValue] = useState('');
  const [memo, setMemo] = useState<DepositMemo>({ type: 'id', value: '' });
  const job = useTask();
  // A different tab can start the next request. Do not bring back the
  // previous draft unless this tab explicitly chooses Edit request.
  useEffect(() => {
    if (!active) return;
    setValue('');
    setMemo({ type: 'id', value: '' });
    job.clear();
  }, [active?.uri, active?.afterLedger]);
  if (active) {
    const request = parseRequest(active.uri);
    const matched = Boolean(received?.length);
    return <section class="panel stack">
      <h2 class="row"><QrCode size={21} />Payment request</h2>
      <div class="details">
        <div><span>Amount</span><strong>{decimal(request.amount)} USDC</strong></div>
        <div><span>Memo {request.memo.type === 'id' ? 'ID' : 'text'}</span>
          <div class="row">
            <strong><bdi>{request.memo.value}</bdi></strong>
            <CopyButton title="Copy requested memo" value={request.memo.value} />
          </div>
        </div>
      </div>
      <MemoBytes memo={request.memo} />
      {unavailable ? <p class="small">Payment controls are hidden until the deposit history is available.</p> :
        !received && <Busy step="Checking for a matching deposit" />}
      {received && (received.length ? <div class="note stack tight" role="status">
        <strong class="row"><CheckCircle2 size={18} />{received.length === 1 ? 'Matching deposit' : `${received.length} matching deposits`}</strong>
        {received.map(d => <div class="between wrap" key={d.id}>
          <span>Operation {operationNumber(d.id)} · Ledger #{d.transaction.ledger}</span>
          <HashLink id={d.transaction_hash} />
        </div>)}
      </div> : <div class="row small muted"><Clock3 size={16} />Awaiting a matching deposit</div>)}
      {received && !matched && <>
        <QR code={active.uri} name="request" />
        <a class="btn" href={`${walletURL ?? ''}#pay/${active.uri}`}
          target={walletURL ? '_blank' : '_self'} rel="noreferrer">
          Open request in wallet<ArrowRight size={17} />
        </a>
      </>}
      <p class="hint">Checks for this amount and memo after ledger #{active.afterLedger}. Any sender can pay.</p>
      <Alert text={job.error} />
      {received && <button class="btn secondary" disabled={job.busy} onClick={() => job.run(async () => {
        await clearRequest(id, active, matched);
        setValue(matched ? '' : decimal(request.amount));
        setMemo(matched ? { type: 'id', value: '' } : request.memo);
        setActive(activeRequest(id));
      })}>{matched ? 'New request' : 'Edit request'}</button>}
    </section>;
  }
  return <section class="panel stack">
    <h2 class="row"><QrCode size={21} />Payment request</h2>
    <form onSubmit={event => {
      event.preventDefault();
      void job.run(async progress => {
        const amount = amountOf(value);
        const uri = requestCode({ amount, memo, recipient: id });
        progress('Checking available capacity');
        const afterLedger = await checkDestination(id, amount);
        await saveRequest(id, { uri, afterLedger });
        setActive(activeRequest(id));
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
    </form>
  </section>;
}

function Inbox({ data, error, refresh }: { data?: PaymentRecord[]; error?: string; refresh: () => void }) {
  return <section class="panel stack inbox">
    <h2>Recent deposits</h2>
    <Alert text={error} retry={refresh} />
    {!data && !error && <Busy step="Reading Stellar Horizon" />}
    {data?.length === 0 && <p class="small">No classic USDC deposits in the last 30 payment operations.</p>}
    {data?.slice(0, 5).map(payment => <div class="stack tight record" key={payment.id}>
      <div class="between wrap">
        <strong>+{decimal(amountOf(payment.amount))} USDC</strong>
        <HashLink id={payment.transaction_hash} />
      </div>
      <p class="small">Operation {operationNumber(payment.id)} · {payment.transaction.memo_type === 'none' ? 'No memo' :
        <>Memo {payment.transaction.memo_type === 'id' ? 'ID' : payment.transaction.memo_type}: <bdi>{payment.transaction.memo}</bdi></>}</p>
    </div>)}
  </section>;
}

export function Receive({ payer, walletURL, children }: { payer: Payer; walletURL?: string; children?: ComponentChildren }) {
  const job = useTask();
  const [active, setActive] = useState(() => activeRequest(payer.id));
  const { data, error, refresh } = useLive(() => classic(payer.id), payer.id, 9000);
  const key = active ? `${payer.id}:${active.afterLedger}:${active.uri}:${Boolean(active.seen)}` : payer.id;
  const history = useLive(async () => {
    if (!data?.line) return;
    const page = await inbox(payer.id, active && parseRequest(active.uri), active?.afterLedger);
    if (active) await checkRequestHistory(payer.id, active, Boolean(page.received?.length));
    return page;
  }, data?.line ? key : 'inactive', data?.line ? 10_000 : 0);
  const latest = history.data?.deposits[0]?.id;
  useEffect(() => { if (latest) refresh(); }, [latest, refresh]);
  useEffect(() => watchRequest(payer.id, setActive), [payer.id]);
  return <div class="stack loose">
    <div class="stack tight">
      <h1>Receive USDC</h1>
      <p>Accept classic payments and check their deposit memos on Stellar Testnet.</p>
    </div>
    <Alert text={error} retry={refresh} />
    {!data && !error && <Busy step="Reading your receiving account" />}
    {data && <div class="columns receiving">
      <div class="stack">
        <section class="panel stack">
          <h2 class="row"><ArrowDownLeft size={21} />Classic account</h2>
          {data.line && <>
            <div class="number display">{decimal(data.line.balance)} USDC</div>
            <Address id={payer.id} label="receiving address" />
          </>}
          <p class="small">This browser holds the key for this Testnet address. It also pays network fees. Clearing site data removes access to this account.</p>
          {data.line && children}
          {!data.line && <button class="btn" disabled={job.busy} onClick={() => job.run(async progress => {
            await withPayerLock(payer, () => activate(payer, progress, true));
            refresh();
          })}>{job.busy ? <Busy step={job.step} /> : <><Plus size={17} />Enable USDC deposits</>}</button>}
          {!data.line && <Alert text={job.error} />}
        </section>
        {data.line && <Inbox data={history.data?.deposits} error={history.error} refresh={history.refresh} />}
      </div>
      {data.line ? <Request key={payer.id} id={payer.id} walletURL={walletURL} active={active}
        setActive={setActive} received={history.data?.received} unavailable={Boolean(history.error)} /> : <aside class="panel stack">
        <h2>Before you receive</h2>
        <p>Enable a Circle USDC trustline to get a receiving address and create payment requests. Friendbot supplies Testnet XLM if this device needs an account.</p>
      </aside>}
    </div>}
  </div>;
}
