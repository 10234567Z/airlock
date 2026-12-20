import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { verifyApproval } from '../../src/protocol/approval.ts';
import { settlement } from '../../src/protocol/history.ts';
import { inspect } from '../../src/protocol/state.ts';
import { inbox, matches } from '../../src/stellar/incoming.ts';
import { classic, walletBalance } from '../../src/stellar/network.ts';
import { verifyRequirement } from '../requirement.mjs';
import { lostConnection, saveBackup, watchBackup } from './backup.mjs';
import { cameraFile, checkMemoBytes, click, device, heading, launch, output, screenshot } from './devices.mjs';
import { checkedApproval, expireFunding } from './funding.mjs';
import { checkPaidRequest } from './repeat.mjs';
import { createWallet, prepareDraft, request } from './wallet.mjs';

// Opt-in: this test creates disposable wallets and broadcasts on Testnet.
assert.ok(process.argv[2], 'Pass the URL of your Airlock deployment, including its final slash.');
const site = new URL(process.argv[2]);
assert.ok(site.pathname.endsWith('/') && !site.hash && !site.search && !site.username && !site.password);
assert.ok(site.protocol === 'https:' || (site.protocol === 'http:' && site.hostname === 'localhost'));
const relay = new URL('relay/', site);
const amount = process.argv.includes('--minimum') ? 1n : BigInt(randomInt(100_000, 1_000_000));
const memo = `00-${randomUUID().slice(0, 7)} / café+%`;
const browsers = [];
const errors = [];
const walletRequests = [];

async function open(browser, url, passkey = false, listener) {
  const page = await device(browser, url, passkey, listener);
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => {
    if (r.status() >= 400 && r.url().startsWith(site.href)) errors.push(r.url());
  });
  return page;
}

try {
  const first = await launch();
  browsers.push(first);
  const receiver = await open(first, relay.href);
  const { payment, url, filename, publication } = await request(receiver, amount, memo);
  assert.equal(new URL(url).origin, site.origin);
  assert.equal(new URL(url).pathname, site.pathname);
  const wallet = await open(first, url, true);
  await wallet.getByText(payment.recipient, { exact: true }).waitFor();
  await wallet.getByText(memo, { exact: true }).waitFor();
  const id = await createWallet(wallet, amount);
  await checkMemoBytes(wallet, memo, 'imported-memo-bytes');
  await prepareDraft(wallet, payment, 60, 'hosted-payment', filename);
  const backup = await saveBackup(wallet, payment, `${output}/backup.png`);
  await screenshot(wallet, 'backup-before-approval', 320, 660);
  const confirmFunding = await watchBackup(await open(first, relay.href), backup);
  if (process.argv.includes('--expire-funding')) await expireFunding(wallet, backup.plan);
  const { plan, code, filename: funded } = await checkedApproval(wallet, payment, backup.plan);
  await Promise.all([confirmFunding(), lostConnection(wallet, backup)]);
  assert.equal(backup.code, code);
  const [before, after] = await Promise.all([readFile(backup.filename), readFile(funded)]);
  assert.ok(before.equals(after), 'Funding must not change the saved QR.');
  assert.equal(await wallet.getByRole('link', { name: 'Save backup QR' }).count(), 0);
  console.log('Verified the same private backup before approval, after funding and during an RPC outage.');
  assert.equal(await walletBalance(id), 0n);
  const camera = await cameraFile(wallet);
  const senderProfile = wallet.context();
  await wallet.close();
  assert.equal(senderProfile.pages().length, 0);

  const second = await launch(camera);
  browsers.push(second);
  const courier = await open(second, relay.href, false, r => {
    if (r.url().startsWith(site.href) && !r.url().startsWith(relay.href)) walletRequests.push(r.url());
  });
  await courier.context().grantPermissions(['clipboard-read', 'clipboard-write', 'camera']);
  await click(courier, 'Scan QR');
  await heading(courier, 'Ready to deliver');
  assert.equal(await courier.locator('.memo').innerText(), memo);
  await click(courier, 'Deliver payment');
  await heading(courier, 'Delivered');
  await click(courier, 'Release reserve');
  await courier.getByText('Transfer account closed. Reserve released.', { exact: true }).waitFor();
  await click(courier, 'Copy receipt link');
  await courier.getByRole('button', { name: 'Copy receipt link' }).filter({ hasText: 'Copied' }).waitFor();
  const link = await courier.evaluate(() => navigator.clipboard.readText());
  assert.equal(link, `${relay.href}#receipt/${code}`);

  const state = await inspect(plan);
  assert.ok(state.closed);
  const { fund, result, close } = settlement(plan, state.events);
  assert.equal(result.kind, 'payment');
  assert.notEqual(result.payer, plan.sponsor);
  assert.equal(await verifyApproval(plan, fund), site.origin);
  await verifyRequirement(plan, publication);
  const actual = (await inbox(payment.recipient)).deposits.find(row => row.transaction_hash === result.hash);
  assert.ok(actual && matches(actual, payment, plan.born));
  assert.equal(actual.transaction.memo_bytes, Buffer.from(memo).toString('base64'));
  assert.equal((await classic(payment.recipient)).line.balance, amount);
  await receiver.getByText('Matching deposit', { exact: true }).waitFor();
  assert.equal(await receiver.locator(`a[href$="${result.hash}"]`).count(), 2);
  await screenshot(receiver, 'hosted-received');
  await screenshot(courier, 'hosted-settled');

  const proof = await open(second, link);
  await heading(proof, 'Payment delivered');
  await proof.getByText('Passkey signature verified', { exact: true }).waitFor();
  await proof.getByText(site.origin, { exact: true }).waitFor();
  assert.equal(await proof.locator('.memo').innerText(), memo);
  await screenshot(proof, 'hosted-receipt');
  await screenshot(proof, 'hosted-receipt-mobile', 375, 812);
  assert.equal(await proof.evaluate(() => localStorage.length), 0);
  assert.deepEqual(await proof.evaluate(() => indexedDB.databases()), []);
  await checkPaidRequest(senderProfile, url, plan, result.hash);
  assert.deepEqual(errors, []);
  assert.deepEqual(walletRequests, []);
  console.log('Verified hosted transfer:', { link, approval: fund.hash, payment: result.hash, release: close.hash });
} finally {
  await Promise.allSettled(browsers.map(browser => browser.close()));
}
