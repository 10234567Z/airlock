import { CircleCheck } from 'lucide-preact';
import { acknowledge, depositing, type lastSubmission } from '../browser/deposits.ts';
import { decimal } from '../core/values.ts';
import { confirmation, SubmissionError } from '../stellar/confirmation.ts';
import type { Payer } from '../stellar/submit.ts';
import { Alert, Busy, HashLink, Modal } from '../ui/common.tsx';
import { useLive, useTask } from '../ui/hooks.ts';

type Props = {
  payer: Payer;
  step: NonNullable<ReturnType<typeof lastSubmission>>;
  close: () => void;
};

export function DepositCheck({ payer, step, close }: Props) {
  const job = useTask();
  const { data, error, refresh } = useLive(async () => {
    if (await depositing(payer)) return { busy: true };
    if (step.stage === 'unavailable') return { warning: 'The saved transaction record is damaged.' };
    try {
      const { receipt, closedThrough } = await confirmation(step.hash);
      if (receipt) return { receipt };
      if (!closedThrough) throw new Error('Cannot reach Stellar. Reconnect to check this transaction.');
      // Use a closed ledger, not the browser clock, to decide when it is
      // impossible for this transaction to be included in the future.
      if (closedThrough > step.maxTime) {
        return { warning: 'The submission window closed. We could not confirm whether the transaction was included.' };
      }
    } catch (error) {
      if (error instanceof SubmissionError) return { warning: error.message };
      throw error;
    }
    return undefined;
  }, step.hash, 5000, result => Boolean(result && !result.busy));

  return <Modal title="Check previous deposit" close={close} busy={job.busy}>
    <div class="stack">
      {step.hash && <div class="between wrap">
        <strong>{step.stage === 'exchange' ? 'Stellar exchange' : 'Wallet deposit'}</strong>
        <HashLink id={step.hash} />
      </div>}
      <Alert text={error} retry={refresh} />
      {data?.busy && <Busy step="A deposit is in progress in another tab" />}
      {!data && !error && <Busy step="Waiting for Stellar confirmation" />}
      {data?.receipt && <div class="note row" role="status">
        <CircleCheck size={18} />
        <div>Transaction confirmed in ledger #{data.receipt.ledger}
          <div>Network fee paid: {decimal(BigInt(data.receipt.fee))} XLM</div>
        </div>
      </div>}
      <Alert text={data?.warning} />
      {step.stage === 'exchange' && data?.receipt ?
        <p class="small">The exchange bought USDC for your classic account. To move it to your passkey wallet,
          select <strong>Add USDC</strong> and then <strong>Use available</strong>. Review the amount before confirming.</p> :
        <p class="small">Check your balances before adding more USDC. The exchange and wallet deposit are separate transactions.
          Any USDC still in the classic account is available for your next deposit.</p>}
      <Alert text={job.error} />
      {data && !data.busy && <button class="btn" disabled={job.busy} onClick={() => job.run(async () => {
        await acknowledge(payer, step.hash);
        close();
      })}>
        Review balances
      </button>}
    </div>
  </Modal>;
}
