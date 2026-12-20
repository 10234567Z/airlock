import { TransactionBuilder, xdr, type Transaction } from '@stellar/stellar-sdk';
import type { Plan } from '../core/code.ts';
import { ensure, hex } from '../core/values.ts';
import { checkResult, resultCode, type Receipt } from '../stellar/confirmation.ts';
import { beforeLedger, horizon, network } from '../stellar/network.ts';
import { transfer } from '../stellar/transfer.ts';
import { instructions, setupWidth } from './instructions.ts';
import { setup } from './lock.ts';

type Record = {
  hash: string;
  successful: boolean;
  ledger: number;
  created_at: string;
  envelope_xdr: string;
  result_xdr: string;
  fee_charged: string;
  fee_account: string;
};

export type Event = Receipt & {
  kind: 'setup' | 'fund' | 'payment' | 'return' | 'close';
  time: string;
  payer: string;
  failure?: string;
  sequence?: string;
  authorization?: string;
};

// A closed account no longer has signers to inspect. Match the complete
// setup and the *inner* transaction, regardless of who sponsored inclusion.
function senderOperation(p: Plan, tx: Transaction): Pick<Event, 'kind' | 'authorization'> | undefined {
  if (tx.source !== p.sponsor) return;
  const envelope = tx.toEnvelope();
  if (envelope.type !== 'envelopeTypeTx') return;
  const ops = envelope.v1.tx.operations;
  if (ops.length === 1 && ops[0]!.body.type === 'invokeHostFunction') {
    const expected = transfer(p.wallet, p.transit, p.amount).body;
    const { hostFunction, auth } = ops[0]!.body.invokeHostFunctionOp;
    if (expected.type === 'invokeHostFunction' &&
      expected.invokeHostFunctionOp.hostFunction.toXDR('hex') === hostFunction.toXDR('hex')) {
      return { kind: 'fund', authorization: auth.length === 1 ? auth[0]!.toXDR('base64') : undefined };
    }
  }
  const expected = setup(p);
  if (ops.length === expected.length &&
    ops.every((op, i) => op.toXDR('base64') === expected[i]!.toXDR('base64'))) return { kind: 'setup' };
}

export async function history(p: Plan): Promise<Event[]> {
  // Read from creation so later activity cannot push a closed transfer out
  // of a recent-history window. Stop at the first matching successful merge.
  const query = `cursor=${beforeLedger(p.born)}&order=asc&include_failed=true&limit=100`;
  const url = `${horizon}/accounts/${p.transit}/transactions?${query}`;
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(12_000) });
  if (response.status === 404) return [];
  ensure(response.ok, 'Could not read transfer history from Stellar Horizon.');
  const rows: Record[] = (await response.json())._embedded.records;
  const { payment, returns, closes } = instructions(p);
  const known = new Map<string, Event['kind']>([[hex(payment.hash()), 'payment']]);
  returns.forEach(tx => known.set(hex(tx.hash()), 'return'));
  closes.forEach(tx => known.set(hex(tx.hash()), 'close'));
  const events: Event[] = [];
  for (const row of rows) {
    const outer = TransactionBuilder.fromXDR(row.envelope_xdr, network);
    ensure(hex(outer.hash()) === row.hash, 'Unexpected Horizon envelope hash.');
    const inner = 'innerTransaction' in outer ? outer.innerTransaction : outer;
    const innerId = hex(inner.hash());
    const kind = known.get(innerId);
    const match = kind ? { kind, sequence: inner.sequence } : senderOperation(p, inner);
    if (!match) continue;
    const payer = 'feeSource' in outer ? outer.feeSource : outer.source;
    const result = xdr.TransactionResult.fromXDR(row.result_xdr, 'base64');
    checkResult(outer, result, row.successful);
    ensure(payer === row.fee_account &&
      String(result.feeCharged) === String(row.fee_charged), 'Inconsistent Horizon transaction result.');
    events.push({
      ...match, hash: row.hash, ledger: row.ledger, time: row.created_at,
      payer, fee: String(result.feeCharged), failure: row.successful ? undefined : resultCode(result),
    });
    if (match.kind === 'close' && row.successful) break;
  }
  return events;
}

// The shared link supplies instructions, never an outcome. Only a successful
// setup, wallet transfer and matching inner envelope can produce a receipt.
export function settlement(p: Plan, events: Event[]) {
  const confirmed = events.filter(row => !row.failure);
  const [lock, fund, result, close] = confirmed;
  ensure(lock?.kind === 'setup' && fund?.kind === 'fund' &&
    (result?.kind === 'payment' || result?.kind === 'return') &&
    (confirmed.length === 3 || (confirmed.length === 4 && close?.kind === 'close')),
  'Could not verify a settled transfer in Testnet history. It may still be pending or no longer indexed.');
  ensure(lock.ledger >= p.born && lock.ledger < p.born + setupWidth &&
    lock.ledger <= fund.ledger && fund.ledger < p.cutoff &&
    fund.ledger <= result.ledger && (result.ledger < p.cutoff) === (result.kind === 'payment') &&
    (!close || close.ledger >= result.ledger), 'The settlement ledgers do not match this transfer.');
  return { fund, result, close };
}
