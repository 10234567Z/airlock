import assert from 'node:assert/strict';
import { Operation } from '@stellar/stellar-sdk';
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

export async function settle(page, { filename, plan }, mode, payer) {
  const deliver = mode === 'delivery';
  if (deliver) {
    await click(page, 'Scan QR');
    await heading(page, 'Ready to deliver');
    await verifyBoundaries(payer, plan);
  } else {
    await page.getByRole('link', { name: 'Relay', exact: true }).click();
    await page.locator('input[type=file]').setInputFiles(filename);
    await page.getByRole('heading', { name: 'Ready to return' }).waitFor({ timeout: 100_000 });
    if (mode === 'timeout') await expectFailure(payer, instructions(plan).payment, 'txTooLate');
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
  const event = state.events.find(row => row.kind === (deliver ? 'payment' : 'return') && !row.failure);
  assert.ok(event);
  assert.notEqual(event.payer, plan.sponsor);
  assert.ok(state.events.some(row => row.kind === 'fund' && !row.failure));
  console.log(mode, JSON.stringify(state.events.map(row => [row.kind, row.hash])));
}

export function sponsored(account) {
  return account.ext.v1.ext.v2.numSponsoring;
}
