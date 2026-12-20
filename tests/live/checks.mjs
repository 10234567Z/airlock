import assert from 'node:assert/strict';
import { Operation } from '@stellar/stellar-sdk';
import { decode } from '../../src/core/code.ts';
import { verifyApproval } from '../../src/protocol/approval.ts';
import { settlement } from '../../src/protocol/history.ts';
import { instructions } from '../../src/protocol/instructions.ts';
import { inspect } from '../../src/protocol/state.ts';
import { classic, usdc } from '../../src/stellar/network.ts';
import { activate, newKeys, payerFrom } from '../../src/stellar/payer.ts';
import { SubmissionError, bump, submit, transaction } from '../../src/stellar/submit.ts';
import { click, heading, screenshot } from './devices.mjs';

export async function restrictedReceiver() {
  const payer = await payerFrom(await newKeys());
  await activate(payer, console.log, true);
  return payer;
}

export async function expectFailure(payer, inner, code, included = false) {
  await assert.rejects(submit(payer, bump(payer, inner)), error => {
    assert.ok(error instanceof SubmissionError, error.message);
    assert.equal(error.code, code);
    assert.equal(error.included, included);
    console.log('Stellar:', error.code, included ? error.hash : '(rejected before inclusion)');
    return true;
  });
}

// An interrupted sender may have saved the code without approving funding.
// Read only that public record from this fresh test profile.
export async function submitEmpty(page, payer) {
  const code = await page.evaluate(() => {
    const id = location.hash.slice('#transfer/'.length);
    return JSON.parse(localStorage.getItem(`airlock:testnet:transfer:${id}`)).code;
  });
  const plan = decode(code);
  assert.equal((await classic(plan.transit)).line.balance, 0n);
  await expectFailure(payer, instructions(plan).payment, 'paymentUnderfunded', true);
  await heading(page, 'Unfunded');
  assert.equal(await page.getByRole('button', { name: 'Approve with passkey' }).count(), 0);
  return code;
}

export async function releaseEmpty(page, code, payer) {
  const plan = decode(code);
  const { returns } = instructions(plan);
  const source = await classic(plan.transit);
  assert.ok(source.ledger >= plan.cutoff);
  assert.equal(source.line.balance, 0n);
  // Only on the deliberately unfunded account, bypass the UI preflight to
  // exercise Stellar's inclusion and sequence rules for all three slots.
  for (const [index, current] of returns.entries()) {
    if (returns[index + 1]) await expectFailure(payer, returns[index + 1], 'txBadSeq');
    await expectFailure(payer, current, 'invokeHostFunctionTrapped', true);
    const { account, line } = await classic(plan.transit);
    assert.equal(account.seqNum, BigInt(current.sequence));
    assert.equal(line.balance, 0n);
  }
  await page.getByRole('link', { name: 'Relay', exact: true }).click();
  await page.getByLabel('Transfer code').fill(code);
  await click(page, 'Verify transfer');
  await heading(page, 'Unfunded');
  await click(page, 'Release reserve');
  await page.getByText('Transfer account closed. Reserve released.', { exact: true }).waitFor();
  const state = await inspect(plan);
  assert.equal(state.closed, true);
  assert.equal(state.phase, 'unfunded');
  assert.ok(!state.events.some(e => e.kind === 'fund'));
  assert.equal(state.events.filter(e => e.kind === 'return' && e.failure).length, 3);
  assert.throws(() => settlement(plan, state.events), /Could not verify/);
  console.log('Unfunded transfer closed', state.events.at(-1).hash);
}

// Change the test's own receiving account after approval. Send the exact
// authorized payment directly to exercise an included operation failure.
export async function fillLine(payer, plan) {
  assert.equal(plan.recipient, payer.id);
  const lower = (await transaction(payer)).addOperation(
    Operation.changeTrust({ asset: usdc, limit: '0.0000001' }),
  ).build();
  await submit(payer, lower);
  await expectFailure(payer, instructions(plan).payment, 'paymentLineFull', true);
  const state = await inspect(plan);
  assert.equal(state.held, plan.amount);
  assert.equal(state.phase, 'waiting');
}

export async function verifyBoundaries(payer, plan) {
  const altered = { ...plan, memo: { type: 'text', value: plan.memo.value } };
  await assert.rejects(inspect(altered), /does not match/);
  await expectFailure(payer, instructions(altered).payment, 'txBadAuth');
  await expectFailure(payer, instructions(plan).returns[0], 'txTooEarly');
  assert.equal((await classic(plan.transit)).line.balance, plan.amount);
}

export async function settle(page, { filename, plan, hash }, mode, payer, expected, camera = false) {
  const deliver = mode === 'delivery';
  if (!deliver) await page.getByRole('link', { name: 'Relay', exact: true }).click();
  if (camera) await click(page, 'Scan QR');
  else await page.getByLabel('Load QR image').setInputFiles(filename);
  if (deliver) {
    await heading(page, 'Ready to deliver');
    await verifyBoundaries(payer, plan);
  } else {
    await page.getByRole('heading', { name: 'Ready to return' }).waitFor({ timeout: 100_000 });
    if (mode === 'timeout') await expectFailure(payer, instructions(plan).payment, 'txTooLate');
    if (mode === 'failed') {
      // A real failed payment advances the source sequence. Attempting to
      // merge with the USDC still present must leave the first return intact.
      await expectFailure(payer, instructions(plan).closes[0], 'changeTrustInvalidLimit', true);
      const before = await inspect(plan);
      assert.equal(before.held, plan.amount);
      assert.equal(before.action, 'return');
      assert.equal(before.attempt, 0);
    }
  }
  await click(page, deliver ? 'Deliver payment' : 'Return to wallet');
  await heading(page, deliver ? 'Delivered' : 'Returned');
  if (deliver) await expectFailure(payer, instructions(plan).payment, 'txBadSeq');
  await click(page, 'Release reserve');
  await page.getByText('Transfer account closed. Reserve released.', { exact: true }).waitFor();
  await screenshot(page, `${mode}-settled`);
  const state = await inspect(plan);
  assert.equal(state.phase, deliver ? 'delivered' : 'returned');
  assert.equal(state.closed, true);
  const { fund, result, close } = settlement(plan, state.events);
  if (hash) assert.equal(fund.hash, hash);
  assert.equal(result.kind, deliver ? 'payment' : 'return');
  assert.equal(fund.payer, plan.sponsor);
  assert.equal(await verifyApproval(plan, fund), expected.origin);
  assert.notEqual(expected.feeAccount, plan.sponsor);
  assert.equal(result.payer, expected.feeAccount);
  assert.equal(close.payer, expected.feeAccount);
  console.log(mode, JSON.stringify(state.events.map(row => [row.kind, row.hash])));
}

export function sponsored(account) {
  return account.ext.v1.ext.v2.numSponsoring;
}
