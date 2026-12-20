import assert from 'node:assert/strict';
import { TransactionBuilder } from '@stellar/stellar-sdk';
import { decode, samePayment } from '../../src/core/code.ts';
import { classic, network } from '../../src/stellar/network.ts';
import { maxFee } from '../../src/stellar/submit.ts';
import { click, heading, output, passkeyUses, screenshot } from './devices.mjs';

export async function saveBackup(page, payment, filename) {
  const assertions = passkeyUses(page);
  const code = await page.evaluate(() => {
    const id = location.hash.slice('#transfer/'.length);
    return JSON.parse(localStorage.getItem(`airlock:testnet:transfer:${id}`)).code;
  });
  const plan = decode(code);
  assert.ok(samePayment(plan, payment));
  assert.equal(await page.locator('.qr img').count(), 0);
  await page.getByText(/Keep it private until funding is confirmed/).waitFor();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Save backup QR' }).click(),
  ]);
  assert.equal(file.suggestedFilename(), `airlock-${plan.transit}.png`);
  await file.saveAs(filename);
  assert.equal((await classic(plan.transit)).line.balance, 0n);
  assert.equal(passkeyUses(page), assertions);
  return { plan, code, filename };
}

// A private relay can monitor a backup, but loading the image must never
// try to activate a fee account, gather a signature or spend a signer.
export async function watchBackup(relay, backup) {
  const writes = [];
  relay.on('request', request => {
    if (new URL(request.url()).hostname === 'friendbot.stellar.org' ||
      (request.method() === 'POST' && request.postDataJSON()?.method === 'sendTransaction')) {
      writes.push(request.url());
    }
  });
  await relay.getByLabel('Load QR image').setInputFiles(backup.filename);
  await heading(relay, 'Awaiting approval');
  assert.equal(new URL(relay.url()).hash, `#transfer/${backup.plan.transit}`);
  await relay.getByText(/Only the original wallet and fee account/).waitFor();
  assert.equal(await relay.locator('.actions .btn, .actions a[download], .qr img').count(), 0);
  assert.deepEqual(writes, []);
  await screenshot(relay, 'relay-before-funding', 320, 660);
  return async () => {
    await heading(relay, 'Ready to deliver');
    assert.equal(await relay.locator('.qr textarea').inputValue(), backup.code);
    assert.deepEqual(writes, []);
    await relay.close();
  };
}

// A submission hash in the journal is not evidence of a funded balance.
export async function lostConnection(wallet, backup) {
  const tab = await wallet.context().newPage();
  try {
    await tab.route('https://soroban-testnet.stellar.org/**', route => route.abort('connectionclosed'));
    await tab.goto(wallet.url());
    await tab.getByRole('alert').waitFor();
    await tab.getByText('Unconfirmed hash').first().waitFor();
    assert.equal(await tab.locator('.qr img, .actions .btn').count(), 0);
    const link = tab.getByRole('link', { name: 'Save backup QR' });
    assert.equal(await link.getAttribute('download'), `airlock-${backup.plan.transit}.png`);
    assert.equal(await link.getAttribute('href'), await wallet.locator('.qr img').getAttribute('src'));
    await screenshot(tab, 'backup-during-outage', 320, 660);
  } finally {
    await tab.close();
  }
}

// Forward the actual funding request through the local gateway. Leave its
// response paused until the caller stops the server and closes the sender.
// Only the PNG saved before the WebAuthn prompt goes to the new browser.
export async function interruptedApproval(page, payment) {
  const backup = await saveBackup(page, payment, `${output}/delivery.png`);
  const assertions = passkeyUses(page);
  const accepted = Promise.withResolvers();
  const sending = request => request.url().endsWith('/rpc') && request.postDataJSON().method === 'sendTransaction';
  let forwarded = false;
  let answered = false;
  page.on('response', response => { if (sending(response.request())) answered = true; });
  await page.route('**/rpc', async route => {
    if (forwarded) return route.abort('connectionclosed');
    if (!sending(route.request())) return route.continue();
    forwarded = true;
    try {
      const response = await route.fetch({ maxRetries: 0 });
      const { result } = await response.json();
      assert.equal(result.status, 'PENDING');
      accepted.resolve(result.hash);
    } catch (cause) {
      accepted.reject(cause);
    }
  });
  const [request] = await Promise.all([page.waitForRequest(sending), click(page, 'Approve with passkey')]);
  const hash = await accepted.promise;
  const tx = TransactionBuilder.fromXDR(request.postDataJSON().params.transaction, network);
  assert.equal(hash, Buffer.from(tx.hash()).toString('hex'));
  assert.equal(tx.source, backup.plan.sponsor);
  assert.ok(BigInt(tx.fee) <= maxFee);
  assert.equal(passkeyUses(page), assertions + 1);
  assert.equal(answered, false);
  console.log('Funding submitted. Wallet has no response. Using the backup saved before approval:', hash);
  return { ...backup, hash };
}
