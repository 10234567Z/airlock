import {
  Account, TransactionBuilder, type FeeBumpTransaction, type Transaction, type xdr,
} from '@stellar/stellar-sdk';
import { ensure, hex } from '../core/values.ts';
import { confirmation, resultCode, SubmissionError, type Receipt } from './confirmation.ts';
import { network, server } from './network.ts';

export { SubmissionError, type Receipt } from './confirmation.ts';
export type Envelope = Transaction | FeeBumpTransaction;
export type BeforeSend = (hash: string, maxTime: number) => void;
export type Payer = {
  id: string;
  sign: (tx: Envelope) => Promise<void>;
};
export type Progress = (step: string) => void;

export const inclusionFee = '1000'; // Maximum bid per operation in stroops.
export const maxFee = 10_000_000n;

export async function transaction(payer: Payer, sequence?: bigint) {
  const source = sequence === undefined ? await server.getAccount(payer.id) : new Account(payer.id, String(sequence));
  return new TransactionBuilder(source, { fee: inclusionFee, networkPassphrase: network })
    .setTimeout(120);
}

export function bump(payer: Payer, inner: Transaction) {
  return TransactionBuilder.buildFeeBumpTransaction(payer.id, inclusionFee, inner, network);
}

// A dropped HTTP response is ambiguous. Reconcile by hash, never build and
// sign another payment on a transport timeout.
export async function submit(payer: Payer, tx: Envelope, beforeSend?: BeforeSend): Promise<Receipt> {
  const source = 'feeSource' in tx ? tx.feeSource : tx.source;
  ensure(tx.networkPassphrase === network && source === payer.id, 'Unexpected network or fee payer.');
  ensure(BigInt(tx.fee) <= maxFee, 'Network fee exceeds the 1 XLM safety limit.');
  await payer.sign(tx);
  const id = hex(tx.hash());
  const inner = 'innerTransaction' in tx ? tx.innerTransaction : tx;
  beforeSend?.(id, Number(inner.timeBounds?.maxTime ?? 0));
  const result = await server.sendTransaction(tx).catch(() => undefined);
  if (result) {
    ensure(result.hash === id, 'Unexpected transaction hash from Stellar RPC.');
    if (result.status === 'ERROR' || result.status === 'TRY_AGAIN_LATER') {
      throw new SubmissionError(id, result.errorResult ? resultCode(result.errorResult) : result.status, false);
    }
  }

  const { receipt: confirmed } = await confirmation(id, true);
  if (!confirmed) {
    throw new Error(`Confirmation unavailable. Check Testnet before retrying: ${id}`);
  }
  return confirmed;
}

export async function invoke(
  payer: Payer, operation: xdr.Operation, options: { sequence?: bigint; beforeSend?: BeforeSend } = {},
) {
  const tx = (await transaction(payer, options.sequence)).addOperation(operation).build();
  return submit(payer, await server.prepareTransaction(tx), options.beforeSend);
}
