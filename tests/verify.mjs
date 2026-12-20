import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decode } from '../src/core/code.ts';
import { amountOf, decimal } from '../src/core/values.ts';
import { verifyApproval } from '../src/protocol/approval.ts';
import { settlement as confirm } from '../src/protocol/history.ts';
import { inspect } from '../src/protocol/state.ts';
import { confirmation, SubmissionError } from '../src/stellar/confirmation.ts';
import { requestedPayments } from '../src/stellar/incoming.ts';
import { checkNetwork, horizon, issuer } from '../src/stellar/network.ts';

async function read(path) {
  const res = await fetch(`${horizon}/${path}`, { signal: AbortSignal.timeout(15_000) });
  assert.ok(res.ok, `Horizon ${res.status}: ${path}`);
  return res.json();
}

await checkNetwork();
const records = JSON.parse(await readFile(new URL('../docs/receipts.json', import.meta.url), 'utf8'));
for (const { code, outcome, settlement, failure, approvalOrigin } of records) {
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
  assert.equal(result.ledger < plan.cutoff, delivered);
  const failures = state.events.filter(e => e.failure);
  assert.deepEqual(failures.map(e => e.failure), failure ? [failure] : []);
  if (failure) {
    assert.equal(failures[0].kind, 'payment');
    await assert.rejects(confirmation(failures[0].hash),
      error => error instanceof SubmissionError && error.included && error.code === failure);
  }
  if (delivered) {
    const tx = await read(`transactions/${settlement}`);
    assert.equal(tx.memo_type, plan.memo.type);
    assert.equal(tx.memo, plan.memo.value);
    if (tx.memo_type === 'text') assert.equal(tx.memo_bytes, Buffer.from(plan.memo.value).toString('base64'));
    const { records: operations } = (await read(`transactions/${settlement}/operations`))._embedded;
    assert.equal(operations.length, 1);
    const [op] = operations;
    assert.equal(op.type, 'payment');
    assert.equal(op.from, plan.transit);
    assert.equal(op.to, plan.recipient);
    assert.equal(op.asset_issuer, issuer);
    assert.equal(op.asset_code, 'USDC');
    assert.equal(amountOf(op.amount), plan.amount);
    assert.ok((await requestedPayments(plan, result.ledger - 1)).some(item => item.id === op.id));
    assert.ok(!(await requestedPayments(plan, result.ledger)).some(item => item.id === op.id));
  }
  console.log(outcome, decimal(plan.amount), 'USDC', `${horizon}/transactions/${settlement}`,
    `\n  Verified passkey approval from ${approvalOrigin}`);
}
