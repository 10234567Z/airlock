import assert from 'node:assert/strict';
import { TransactionBuilder } from '@stellar/stellar-sdk';
import { requestCode } from '../../src/core/request.ts';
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

// Pause the signed transaction on its way to RPC. The existing transfer tab,
// its reload and a separate draft must reflect that attempt. Forward it once.
export async function checkedApproval(page, payment, plan) {
  const other = await page.context().newPage();
  const draft = await page.context().newPage();
  const release = Promise.withResolvers();
  const writes = [];
  const record = r => { if (sending(r)) writes.push(r); };
  page.context().on('request', record);
  try {
    await Promise.all([
      other.goto(page.url()),
      draft.goto(new URL(`#pay/${requestCode(payment)}`, page.url()).href),
    ]);
    await heading(other, 'Awaiting approval');
    await other.getByRole('button', { name: 'Approve with passkey' }).waitFor();
    const warning = draft.getByRole('complementary', { name: 'Possible duplicate payment' });
    const repeat = warning.getByRole('button', { name: 'Use details again' });
    const activity = draft.locator(`.activity-row[href="#transfer/${plan.transit}"]`);
    await activity.waitFor();
    if (!process.argv.includes('--expire-funding')) {
      await repeat.click();
      await draft.getByRole('button', { name: 'Prepare transfer' }).waitFor();
    }
    await page.route(rpc, async route => {
      if (sending(route.request())) await release.promise;
      await route.continue();
    });
    await page.bringToFront();
    const signed = page.waitForRequest(sending);
    const funding = approveDraft(page, payment, 'hosted-payment');
    const request = await Promise.race([signed, funding.then(() => assert.fail('Funding was not paused.'))]);
    const attempt = await pending(other, request, plan);
    await Promise.all([
      activity.getByText('Check funding', { exact: true }).waitFor(),
      warning.getByText('Status: Check funding', { exact: true }).waitFor(),
    ]);
    assert.equal(await repeat.count(), 0);
    assert.equal(await draft.getByRole('button', { name: 'Prepare transfer' }).count(), 0);
    await other.reload();
    assert.deepEqual(await pending(other, request, plan), attempt);
    await screenshot(other, 'checking-funding', 320, 660);
    release.resolve();
    const result = await funding;
    await heading(other, 'Ready to deliver');
    assert.equal(writes.length, 1);
    assert.equal(await other.locator('.qr textarea').inputValue(), result.code);
    console.log('One funding approval across three tabs, including after reload:', attempt.hash);
    return result;
  } finally {
    release.resolve();
    await page.unrouteAll({ behavior: 'wait' });
    page.context().off('request', record);
    await Promise.all([other.close(), draft.close()]);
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
