import { CircleDollarSign } from 'lucide-preact';
import { useId, useState } from 'preact/hooks';
import { decimal, type DepositMemo } from '../core/values.ts';

export function AssetLabel() {
  return <span class="row asset"><CircleDollarSign size={22} />USDC</span>;
}

type AmountProps = { value: string; set: (amount: string) => void; max?: bigint };

// A single-line input normally turns a paste of "12\n34" into "1234".
// Clear the previous value rather than accidentally submitting either one.
function useSingleLine(set: (value: string) => void) {
  const [blocked, setBlocked] = useState(false);
  return {
    error: blocked && <span class="hint" role="alert">Paste a single line with no line breaks.</span>,
    paste(e: ClipboardEvent) {
      if (!/[\r\n]/.test(e.clipboardData?.getData('text') ?? '')) return;
      e.preventDefault();
      set('');
      setBlocked(true);
    },
    change(value: string) {
      setBlocked(false);
      set(value);
    },
  };
}

export function AmountField({ value, set, max }: AmountProps) {
  const id = useId();
  const input = useSingleLine(set);
  return <div class="field">
    <div class="between">
      <label for={id}>Amount</label>
      {max !== undefined && max > 0n &&
        <button type="button" class="link" onClick={() => input.change(decimal(max))}>Use available</button>}
    </div>
    <div class="control amount">
      <input name="amount" id={id} value={value} onInput={e => input.change(e.currentTarget.value)}
        onPaste={input.paste} autoComplete="off" inputMode="decimal" required />
      <AssetLabel />
    </div>
    {!value && input.error}
  </div>;
}

type MemoProps = { memo: DepositMemo; set: (memo: DepositMemo) => void };

export function MemoField({ memo, set }: MemoProps) {
  const id = useId();
  const numeric = memo.type === 'id';
  const input = useSingleLine(value => set({ ...memo, value }));
  return <div class="field">
    <div class="between">
      <label for={id}>Deposit memo</label>
      <div class="segments" role="group" aria-label="Memo type">
        {(['id', 'text'] as const).map(type => <button key={type} type="button"
          aria-pressed={memo.type === type} onClick={() => set({ ...memo, type })}>
          {type === 'id' ? 'ID' : 'Text'}
        </button>)}
      </div>
    </div>
    <input id={id} name="memo" inputMode={numeric ? 'numeric' : 'text'} required autoComplete="off"
      spellcheck={false} autoCapitalize="off" value={memo.value} aria-describedby={`${id}-help`}
      onPaste={input.paste} onInput={e => input.change(e.currentTarget.value)} />
    {!memo.value && input.error}
    <span class="hint" id={`${id}-help`}>{numeric
      ? 'Numeric ID. Choose Text to keep leading zeros.'
      : `${new TextEncoder().encode(memo.value).length} of 28 UTF-8 bytes. Case and spaces matter.`}</span>
  </div>;
}
