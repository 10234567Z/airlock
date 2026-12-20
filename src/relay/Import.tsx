import { ArrowRight, ScanQrCode } from 'lucide-preact';
import { useEffect, useState } from 'preact/hooks';
import { remember } from '../browser/journal.ts';
import { decode } from '../core/code.ts';
import { inspect } from '../protocol/state.ts';
import { Alert, Busy } from '../ui/common.tsx';
import { useTask } from '../ui/hooks.ts';
import { Scan } from '../ui/QR.tsx';

export function Import({ initial }: { initial?: string }) {
  const [text, setText] = useState(initial ?? '');
  const job = useTask();

  function open(input: string) {
    setText(input);
    void job.run(async progress => {
      const plan = decode(input);
      progress('Checking account permissions on Stellar');
      await inspect(plan, false);
      remember(plan);
      const route = `#transfer/${plan.transit}`;
      // Remove the code from browser history once it has been verified.
      if (initial) location.replace(route);
      else location.hash = route;
    });
  }
  useEffect(() => { if (initial) open(initial); }, [initial]);

  return <section class="panel stack loose">
    <div class="stack tight">
      <h2 class="row"><ScanQrCode size={21} />Open a transfer</h2>
      <p class="small">Scan a transfer QR from the wallet, choose a saved image or paste its code.</p>
    </div>
    <Scan onCode={open} disabled={job.busy} />
    <form onSubmit={e => { e.preventDefault(); open(text); }}>
      <div class="field">
        <label for="code">Transfer code</label>
        <textarea id="code" class="mono" name="code" value={text} required spellcheck={false}
          autoComplete="off" autoCapitalize="off" rows={5} disabled={job.busy}
          onInput={e => { setText(e.currentTarget.value); job.clear(); }} />
        <span class="hint">Only Airlock Testnet codes are accepted. Never enter a secret key.</span>
      </div>
      <Alert text={job.error} />
      <button class="btn" disabled={job.busy || !text.trim()}>
        {job.busy ? <Busy step={job.step} /> : <>Verify transfer<ArrowRight size={17} /></>}
      </button>
    </form>
  </section>;
}
