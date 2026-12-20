import assert from 'node:assert/strict';
import { TransactionBuilder } from '@stellar/stellar-sdk';
import { hex } from '../../src/core/values.ts';
import { classic, network, server } from '../../src/stellar/network.ts';
import { click, heading, passkeyUses, screenshot } from './devices.mjs';
import { approveDraft } from './wallet.mjs';

const rpc = 'https://soroban-testnet.stellar.org/**';
const sending = r => r.method() === 'POST' && r.postDataJSON().method === 'sendTransaction';

async function pending(page, request, plan) {
  const tx = TransactionBuilder.fromXDR(request.postDataJSON().params.transaction, network);
  const hash = hex(tx.hash());
  const saved = await page.evaluate(id =>
    JSON.parse(localStorage.getItem(`airlock:testnet:transfer:${id}`)), plan.transit);
  assert.equal(saved.hashes.fund, hash);
  assert.equal(saved.fundingDeadline, Number(tx.timeBounds.maxTime));
  assert.equal(tx.source, plan.sponsor);
  await heading(page, 'Checking funding');
  await page.locator(`a[href$="${hash}"]`).waitFor();
  await page.getByRole('link', { name: 'Save backup QR' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Approve with passkey' }).count(), 0);
  assert.equal(await page.locator('.qr img, .actions .btn').count(), 0);
  assert.equal((await classic(plan.transit)).line.balance, 0n);
  return { hash, deadline: saved.fundingDeadline };
}

// Pause the signed transaction on its way to RPC. An already-open tab and a
// reloaded tab should both show the same pending attempt. Forward it once.
export async function checkedApproval(page, payment, plan) {
  const other = await page.context().newPage();
  const release = Promise.withResolvers();
  const writes = [];
  const record = r => { if (sending(r)) writes.push(r); };
  page.context().on('request', record);
  try {
    await other.goto(page.url());
    await heading(other, 'Awaiting approval');
    await other.getByRole('button', { name: 'Approve with passkey' }).waitFor();
    await page.route(rpc, async route => {
      if (sending(route.request())) await release.promise;
      await route.continue();
    });
    await page.bringToFront();
    const signed = page.waitForRequest(sending);
    const funding = approveDraft(page, payment, 'hosted-payment');
    const request = await Promise.race([signed, funding.then(() => assert.fail('Funding was not paused.'))]);
    const attempt = await pending(other, request, plan);
    await other.reload();
    assert.deepEqual(await pending(other, request, plan), attempt);
    await screenshot(other, 'checking-funding', 320, 660);
    release.resolve();
    const result = await funding;
    await heading(other, 'Ready to deliver');
    assert.equal(writes.length, 1);
    assert.equal(await other.locator('.qr textarea').inputValue(), result.code);
    console.log('One funding approval across both tabs, including after reload:', attempt.hash);
    return result;
  } finally {
    release.resolve();
    await page.unrouteAll({ behavior: 'wait' });
    page.context().off('request', record);
    await other.close();
  }
}

// Optional longer test. Drop the signed request before it reaches RPC. Wait
// for a real closed ledger past its time bound before the next approval.
export async function expireFunding(page, plan) {
  const before = passkeyUses(page);
  await page.route(rpc, route => sending(route.request()) ?
    route.abort('connectionclosed') : route.continue());
  await page.bringToFront();
  const [request] = await Promise.all([
    page.waitForEvent('requestfailed', sending), click(page, 'Approve with passkey'),
  ]);
  await page.reload();
  await page.unrouteAll({ behavior: 'wait' });
  const { hash, deadline } = await pending(page, request, plan);
  assert.equal(passkeyUses(page), before + 1);
  const approval = page.getByRole('button', { name: 'Approve with passkey' });
  await approval.waitFor({ timeout: 165_000 });
  await page.getByText(/previous submission window closed/).waitFor();
  const status = await server.getTransaction(hash);
  assert.equal(status.status, 'NOT_FOUND');
  assert.ok(Number(status.latestLedgerCloseTime) > deadline);
  assert.equal((await classic(plan.transit)).line.balance, 0n);
  assert.equal(passkeyUses(page), before + 1);
  console.log('The unsubmitted approval expired before a second prompt was offered:', hash);
}
