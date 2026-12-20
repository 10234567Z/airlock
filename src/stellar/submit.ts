import {
  TransactionBuilder, type FeeBumpTransaction, type Transaction, type xdr,
} from '@stellar/stellar-sdk';
import { ensure, hex } from '../core/values.ts';
import { network, server } from './network.ts';

export type Envelope = Transaction | FeeBumpTransaction;
export type Receipt = { hash: string; ledger: number; fee: string };
export type Payer = {
  id: string;
  sign: (tx: Envelope) => Promise<void>;
};
export type Progress = (step: string) => void;

const inclusionFee = '1000'; // Maximum bid per operation in stroops.
const maxFee = 10_000_000n;

export async function transaction(payer: Payer) {
  const source = await server.getAccount(payer.id);
  return new TransactionBuilder(source, { fee: inclusionFee, networkPassphrase: network })
    .setTimeout(120);
}

export function bump(payer: Payer, inner: Transaction) {
  return TransactionBuilder.buildFeeBumpTransaction(payer.id, inclusionFee, inner, network);
}

export function resultCode({ result }: xdr.TransactionResult) {
  const inner = result.type === 'txFeeBumpInnerFailed'
    ? result.innerResultPair.result.result : result;
  if (inner.type !== 'txFailed') return inner.type;
  const codes = inner.results.map(op => op.type === 'opInner' ? op.tr.value.type : op.type);
  return codes.find(code => !code.endsWith('Success')) ?? inner.type;
}

export class SubmissionError extends Error {
  readonly hash: string;
  readonly code: string;
  readonly included: boolean;

  constructor(hash: string, code: string, included: boolean) {
    super(`Stellar ${included ? 'included a failed transaction' : 'rejected the transaction'}: ${code}.`);
    this.hash = hash;
    this.code = code;
    this.included = included;
  }
}

// A dropped HTTP response is ambiguous. Reconcile by hash, never build and
// sign another payment on a transport timeout.
export async function submit(payer: Payer, tx: Envelope, beforeSend?: (id: string) => void): Promise<Receipt> {
  const source = 'feeSource' in tx ? tx.feeSource : tx.source;
  ensure(tx.networkPassphrase === network && source === payer.id, 'Unexpected network or fee payer.');
  ensure(BigInt(tx.fee) <= maxFee, 'Network fee exceeds the 1 XLM safety limit.');
  await payer.sign(tx);
  const id = hex(tx.hash());
  beforeSend?.(id);
  const result = await server.sendTransaction(tx).catch(() => undefined);
  if (result) {
    ensure(result.hash === id, 'Unexpected transaction hash from Stellar RPC.');
    if (result.status === 'ERROR' || result.status === 'TRY_AGAIN_LATER') {
      throw new SubmissionError(id, result.errorResult ? resultCode(result.errorResult) : result.status, false);
    }
  }

  const confirmed = await server.pollTransaction(id, {
    attempts: 20, sleepStrategy: () => 1500,
  }).catch(() => undefined);
  if (!confirmed || confirmed.status === 'NOT_FOUND') {
    throw new Error(`Confirmation unavailable. Check Testnet before retrying: ${id}`);
  }
  if (confirmed.status === 'FAILED') throw new SubmissionError(id, resultCode(confirmed.resultXdr), true);
  ensure(confirmed.txHash === id, 'Unexpected confirmation hash from Stellar RPC.');
  return { hash: id, ledger: confirmed.ledger, fee: String(confirmed.resultXdr.feeCharged) };
}

export async function invoke(payer: Payer, operation: xdr.Operation) {
  const tx = (await transaction(payer)).addOperation(operation).build();
  return submit(payer, await server.prepareTransaction(tx));
}
