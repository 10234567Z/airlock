import { rpc, type Transaction, type xdr } from '@stellar/stellar-sdk';
import type { Plan } from '../core/code.ts';
import { ensure, hex } from '../core/values.ts';
import { checkDestination, server } from '../stellar/network.ts';
import { activate } from '../stellar/payer.ts';
import { bump, type Payer, type Progress, submit } from '../stellar/submit.ts';
import { inspect, nextInstruction, type Snapshot } from './state.ts';

async function preflightReturn(tx: Transaction) {
  const simulation = await server.simulateTransaction(tx, undefined, 'enforce');
  if (rpc.Api.isSimulationError(simulation)) {
    throw new Error(`Return could not be verified. No attempt used. ${simulation.error.split('\n')[0]}`);
  }
  ensure(rpc.Api.isSimulationSuccess(simulation), 'Could not validate the return on Testnet.');
  checkReturnBudget(tx, simulation.transactionData.build());
}

export function checkReturnBudget(tx: Transaction, required: xdr.SorobanTransactionData) {
  const envelope = tx.toEnvelope();
  ensure(envelope.type === 'envelopeTypeTx' && envelope.v1.tx.ext.type === 'sorobanData',
    'Invalid return envelope.');
  const fixed = envelope.v1.tx.ext.sorobanData;
  // A sealed return cannot add a restoration, key or write permission.
  ensure(required.ext.type === 'v0' || !required.ext.resourceExt.archivedSorobanEntries.length,
    'A ledger entry needs restoration before returning USDC. No attempt used.');
  const { readOnly, readWrite } = fixed.resources.footprint;
  const needed = required.resources.footprint;
  const id = (key: xdr.LedgerKey) => key.toXDR('base64');
  const writable = new Set(readWrite.map(id));
  const readable = new Set([...writable, ...readOnly.map(id)]);
  ensure(needed.readOnly.every(key => readable.has(id(key))) &&
    needed.readWrite.every(key => writable.has(id(key))),
  'The network requires different ledger permissions for this return. No attempt used.');
  ensure(required.resources.instructions <= fixed.resources.instructions &&
    required.resources.diskReadBytes <= fixed.resources.diskReadBytes &&
    required.resources.writeBytes <= fixed.resources.writeBytes &&
    required.resourceFee <= fixed.resourceFee,
  'Network resource requirements exceed this return. No attempt used.');
}

export async function relay(
  payer: Payer, p: Plan, reviewed: Snapshot, progress: Progress, remember?: (hash: string) => void,
) {
  const action = reviewed.action;
  ensure(action, 'No transaction is currently available.');
  await activate(payer, progress);
  progress('Checking the current ledger and instructions');
  const now = await inspect(p, false);
  ensure(action === now.action && now.attempt === reviewed.attempt,
    'This transfer changed. Review its current status before signing.');
  const inner = nextInstruction(p, now);
  if (action === 'deliver') await checkDestination(p.recipient, p.amount);
  if (action === 'return') await preflightReturn(inner);
  const tx = bump(payer, inner);
  ensure(hex(tx.innerTransaction.hash()) === hex(inner.hash()), 'Unexpected inner transaction.');
  progress(action === 'close' ? 'Releasing the sponsored reserve' : 'Waiting for Stellar confirmation');
  return submit(payer, tx, remember);
}
