import { TransactionBuilder, type rpc, xdr } from '@stellar/stellar-sdk';
import { ensure, hex } from '../core/values.ts';
import { horizon, network, server } from './network.ts';

export type Receipt = { hash: string; ledger: number; fee: string };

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

export function checkResult(
  actual: ReturnType<typeof TransactionBuilder.fromXDR>, result: xdr.TransactionResult, ok: boolean,
) {
  const status = result.result;
  if (status.type === 'txFeeBumpInnerSuccess' || status.type === 'txFeeBumpInnerFailed') {
    ensure('innerTransaction' in actual &&
      hex(status.innerResultPair.transactionHash.value) === hex(actual.innerTransaction.hash()),
    'Unexpected fee bump confirmation.');
  }
  ensure(ok === (status.type === 'txSuccess' || status.type === 'txFeeBumpInnerSuccess'),
    'Stellar returned an inconsistent confirmation.');
  if (ok) ensure(('innerTransaction' in actual) === (status.type === 'txFeeBumpInnerSuccess'),
    'The transaction and result types do not match.');
}

// Recompute the hash: getTransaction's txHash can be the original query
// echoed by the client. Only the returned envelope identifies what landed.
function receipt(id: string, envelope: string, result: xdr.TransactionResult, ledger: number, ok: boolean): Receipt {
  const actual = TransactionBuilder.fromXDR(envelope, network);
  ensure(hex(actual.hash()) === id, 'Stellar returned a different transaction. Check the hash before retrying.');
  checkResult(actual, result, ok);
  if (!ok) throw new SubmissionError(id, resultCode(result), true);
  return { hash: id, ledger, fee: String(result.feeCharged) };
}

export async function confirmation(id: string, poll = false): Promise<{ receipt?: Receipt; closedThrough?: number }> {
  ensure(/^[a-f0-9]{64}$/.test(id), 'Invalid Stellar transaction hash.');
  const lookup: Promise<rpc.Api.GetTransactionResponse> = poll
    ? server.pollTransaction(id, { attempts: 20, sleepStrategy: () => 1500 })
    : server.getTransaction(id);
  const found = await lookup.catch(() => undefined);
  if (found && found.status !== 'NOT_FOUND') {
    return { receipt: receipt(id, found.envelopeXdr.toXDR('base64'), found.resultXdr, found.ledger, found.status === 'SUCCESS') };
  }

  // Horizon retains transactions beyond RPC's history window. A 404 can
  // also mean the index is behind; it alone never proves a failed payment.
  const response = await fetch(`${horizon}/transactions/${id}`, {
    cache: 'no-store', signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
  if (!response?.ok) return { closedThrough: found ? Number(found.latestLedgerCloseTime) : undefined };
  const row = await response.json();
  const result = xdr.TransactionResult.fromXDR(row.result_xdr, 'base64');
  return { receipt: receipt(id, row.envelope_xdr, result, row.ledger, row.successful) };
}
