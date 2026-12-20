import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decode } from '../src/core/code.ts';
import { amountOf, decimal } from '../src/core/values.ts';
import { verifyApproval } from '../src/protocol/approval.ts';
import { settlement as confirm } from '../src/protocol/history.ts';
import { instructions } from '../src/protocol/instructions.ts';
import { inspect } from '../src/protocol/state.ts';
import { confirmation, SubmissionError } from '../src/stellar/confirmation.ts';
import { requestedPayments } from '../src/stellar/incoming.ts';
import { checkNetwork, horizon, issuer } from '../src/stellar/network.ts';
import { verifyRequirement } from './requirement.mjs';
import { verifySponsorship } from './sponsorship.mjs';

async function read(path) {
  const res = await fetch(`${horizon}/${path}`, { signal: AbortSignal.timeout(15_000) });
  assert.ok(res.ok, `Horizon ${res.status}: ${path}`);
  return res.json();
}

// Compare the signed instructions with Horizon's record of the USDC that
// actually moved. A contract call's transaction source can differ from the
// debited wallet, and a fee bump can have a separate fee payer.
async function verifyMovement(plan, { kind, hash }) {
  const { records } = (await read(`transactions/${hash}/operations`))._embedded;
  assert.equal(records.length, 1);
  const [op] = records;
  const funding = kind === 'fund';
  const payment = kind === 'payment';
  assert.ok(funding || payment || kind === 'return');
  assert.equal(op.transaction_hash, hash);
  assert.equal(op.transaction_successful, true);
  assert.equal(op.source_account, funding ? plan.sponsor : plan.transit);
  assert.equal(op.type, payment ? 'payment' : 'invoke_host_function');
  const changes = payment ? [op] : op.asset_balance_changes;
  assert.equal(changes.length, 1);
  const [change] = changes;
  assert.equal(change.type, payment ? 'payment' : 'transfer');
  assert.equal(change.from, funding ? plan.wallet : plan.transit);
  assert.equal(change.to, payment ? plan.recipient : funding ? plan.transit : plan.wallet);
  assert.equal(change.asset_issuer, issuer);
  assert.equal(change.asset_code, 'USDC');
  assert.equal(amountOf(change.amount), plan.amount);
  return op.id;
}

await checkNetwork();
const records = JSON.parse(await readFile(new URL('../docs/receipts.json', import.meta.url), 'utf8'));
for (const { code, outcome, settlement, failures = [], approvalOrigin, relayPayer, memoPublication } of records) {
  const plan = decode(code);
  const state = await inspect(plan);
  assert.ok(state.closed);
  assert.equal(state.phase, outcome);
  assert.equal(confirm(plan, state.events).result.hash, settlement);
  const delivered = outcome === 'delivered';
  const success = state.events.filter(e => !e.failure);
  assert.deepEqual(success.map(e => e.kind), ['setup', 'fund', delivered ? 'payment' : 'return', 'close']);
  const [setup, fund, result, close] = success;
  assert.equal(await verifyApproval(plan, fund), approvalOrigin);
  await assert.rejects(verifyApproval({ ...plan, amount: plan.amount + 1n }, fund), /wallet or transfer/);
  await assert.rejects(verifyApproval({ ...plan, cutoff: plan.cutoff + 1 }, fund), /window/);
  assert.ok(setup.ledger <= fund.ledger && fund.ledger <= result.ledger && result.ledger <= close.ledger);
  assert.equal(result.hash, settlement);
  assert.deepEqual((await confirmation(settlement)).receipt, {
    hash: settlement, fee: result.fee, ledger: result.ledger,
  });
  assert.notEqual(result.payer, plan.sponsor);
  if (relayPayer) {
    assert.equal(result.payer, relayPayer);
    assert.equal(close.payer, relayPayer);
    assert.equal(fund.payer, plan.sponsor);
  }
  assert.equal(result.ledger < plan.cutoff, delivered);
  const failed = state.events.filter(e => e.failure);
  assert.deepEqual(failed.map(e => ({ kind: e.kind, code: e.failure })), failures);
  for (const event of failed) {
    await assert.rejects(confirmation(event.hash),
      error => error instanceof SubmissionError && error.included && error.code === event.failure);
  }
  const [, operationId] = await Promise.all([verifyMovement(plan, fund), verifyMovement(plan, result)]);
  if (delivered) {
    if (memoPublication) await verifyRequirement(plan, memoPublication);
    const tx = await read(`transactions/${settlement}`);
    assert.equal(tx.memo_type, plan.memo.type);
    assert.equal(tx.memo, plan.memo.value);
    if (tx.memo_type === 'text') assert.equal(tx.memo_bytes, Buffer.from(plan.memo.value).toString('base64'));
    assert.ok((await requestedPayments(plan, result.ledger - 1)).some(item => item.id === operationId));
    assert.ok(!(await requestedPayments(plan, result.ledger)).some(item => item.id === operationId));
  }
  console.log(outcome, decimal(plan.amount), 'USDC', `${horizon}/transactions/${settlement}`,
    `\n  Verified passkey approval from ${approvalOrigin}`);
  await verifySponsorship(plan, state.events, read);
}

// This separate account had no wallet funding. Its real included failures
// demonstrate sequence advancement, and must never produce a payment receipt.
const empty = decode('AIRLOCK:T1:GC5EI6XZYAPSJIOYVRV5XNM6XJEEJJOEK6JXB7K5ZGQ23YGIAVZZCJWS:CBDXARHNETF7XHBTG6VNEM2B5TV6POUJARMGLOP2TM6YZ4BVCW6LNNHF:GAUX7M3G3FLHWB4W3K2KZOAMR7QWUZO6FQCRQ4B3KAC7XOALBC2BBC3R:GBPRZXDHOVPVPHTD676YD6KL3PCVYZHVWAUYBXQHLRAN6A2IX2GUTKIG:0.0831093:6346842:6346854:I:353734303632353634343134303034373232');
const { events, phase, closed } = await inspect(empty);
const { payment, returns, closes } = instructions(empty);
assert.equal(phase, 'unfunded');
assert.ok(closed);
assert.throws(() => confirm(empty, events), /Could not verify/);
assert.deepEqual(events.map(e => [e.kind, e.sequence, e.failure]), [
  ['setup', undefined, undefined],
  ['payment', payment.sequence, 'paymentUnderfunded'],
  ...returns.map(tx => ['return', tx.sequence, 'invokeHostFunctionTrapped']),
  ['close', closes.at(-1).sequence, undefined],
]);
console.log('Unfunded account: checked all three return slots and final cleanup.', events.at(-1).hash);
await verifySponsorship(empty, events, read);
