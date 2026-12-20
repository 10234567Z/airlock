import { Check, Copy, ExternalLink, LoaderCircle, TriangleAlert, X } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { hex, type DepositMemo } from '../core/values.ts';
import { horizon } from '../stellar/network.ts';

export const short = (value: string) => `${value.slice(0, 7)}…${value.slice(-6)}`;

export function Alert({ text, retry }: { text?: string; retry?: () => void }) {
  if (!text) return null;
  return <div class="alert" role="alert"><TriangleAlert size={17} />
    <span>{text}</span>{retry && <button class="link" onClick={retry} type="button">Retry</button>}
  </div>;
}

export function Busy({ step }: { step?: string }) {
  return <span class="row" role="status"><LoaderCircle class="spin" size={18} />{step}</span>;
}

export function CopyButton({ value, label, title }: { value: string; label?: string; title: string }) {
  const [state, setState] = useState<'copied' | 'failed'>();
  useEffect(() => {
    if (!state) return;
    const timeout = setTimeout(() => setState(undefined), 2200);
    return () => clearTimeout(timeout);
  }, [state]);
  return <button type="button" class={label ? 'btn secondary' : 'icon-btn'} title={title}
    aria-label={title} onClick={async () => {
      try { await navigator.clipboard.writeText(value); setState('copied'); }
      catch { setState('failed'); }
    }}>
    {state === 'copied' ? <Check size={16} /> : <Copy size={16} />}
    {state === 'failed' ? 'Copy blocked' : state && label ? 'Copied' : label}
  </button>;
}

export function HashLink({ id, children }: { id: string; children?: ComponentChildren }) {
  return <a class="row link" href={`${horizon}/transactions/${id}`} target="_blank" rel="noreferrer" title={id}>
    {children ?? <code>{short(id)}</code>}<ExternalLink size={14} />
  </a>;
}

export function Address({ id, label }: { id: string; label: string }) {
  return <div class="between identifier"><code>{id}</code><CopyButton value={id} title={`Copy ${label}`} /></div>;
}

// Render the exact request bytes without normalizing spaces or Unicode.
export function MemoBytes({ memo, inline }: { memo: DepositMemo; inline?: boolean }) {
  if (memo.type !== 'text') return null;
  const bytes = new TextEncoder().encode(memo.value);
  const content = <div class="stack tight small">
    Text memo · {bytes.length} UTF-8 {bytes.length === 1 ? 'byte' : 'bytes'}
    <Address id={hex(bytes)} label="memo bytes" />
    <p>Compare the hexadecimal bytes if characters look alike or your device cannot display them. A space is <code>20</code>.</p>
  </div>;
  return inline ? content : <details><summary>Inspect memo bytes</summary>{content}</details>;
}

export function Modal({ title, close, children, busy }: {
  title: string; close: () => void; children: ComponentChildren; busy?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const box = dialog.current!;
    box.showModal();
    return () => box.close();
  }, []);
  return <dialog ref={dialog} aria-label={title} onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <div class="between"><h2>{title}</h2>
      <button type="button" class="icon-btn" disabled={busy} onClick={close} aria-label="Close"><X size={19} /></button>
    </div>{children}
  </dialog>;
}
