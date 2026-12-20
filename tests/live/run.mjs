import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { firefox, webkit } from 'playwright-core';
import { decode } from '../../src/core/code.ts';
import { confirmation } from '../../src/stellar/confirmation.ts';
import { classic, walletBalance } from '../../src/stellar/network.ts';
import { inbox } from '../../src/stellar/incoming.ts';
import { verifyRequirement } from '../requirement.mjs';
import { setRequirement } from './requirement.mjs';
import { interruptedApproval } from './backup.mjs';
import { cameraFile, device, launch, output, screenshot, service } from './devices.mjs';
import { interruptedDeposit } from './interruption.mjs';
import { retainedBalance } from './retained.mjs';
import { checkOtherTab } from './repeat.mjs';
import { checkStorage } from './storage.mjs';
import { approveDraft, checkRequest, createWallet, prepare, prepareDraft, request } from './wallet.mjs';
import { fillLine, releaseEmpty, restrictedReceiver, settle, sponsored, submitEmpty } from './checks.mjs';

// Opt-in only. Every balance and outcome comes from public Testnet.
const choices = [firefox, webkit].filter(engine => process.argv.includes(`--${engine.name()}-relay`));
assert.ok(choices.length <= 1, 'Choose one relay browser.');
const [otherBrowser] = choices;
const backup = process.argv.includes('--backup');
const hosted = process.argv.includes('--public-relay');
const deployed = new URL('https://10234567z.github.io/airlock/');
const publicRelay = new URL('relay/', deployed);
// Fail before creating accounts if the optional browser or its OS libraries
// are missing. Settlement still requires a fresh process after shutdown.
if (otherBrowser) await (await otherBrowser.launch()).close();
const units = () => BigInt(randomInt(100_000, 1_000_000));
const amount = units();
const expired = units();
const failed = units();
const total = amount + expired + failed;
const services = [];
const browsers = [];
const pages = [];
try {
  const wallet = await service('wallet');
  services.push(wallet);
  const relay = hosted ? undefined : await service('relay');
  if (relay) services.push(relay);
  const relayURL = relay?.origin ?? publicRelay.href;
  const browser = await launch();
  browsers.push(browser);
  let gatewayUsed = false;
  const sender = await device(browser, wallet.origin, true, request => {
    if (request.method() === 'POST' && request.url() === `${wallet.origin}/rpc`) gatewayUsed = true;
  });
  const receiver = await device(browser, relayURL);
  pages.push(sender, receiver);
  const [id, { payment, filename, url, publication }, limited] = await Promise.all([
    createWallet(sender, amount + failed), request(receiver, amount), restrictedReceiver(),
  ]);
  const { remaining, retained } = await retainedBalance(sender, id, expired);
  await checkStorage(sender, id);
  // The HTTPS receiver links to its own wallet. Only carry the unsigned
  // request fragment to the local wallet whose gateway we can stop.
  const requestURL = new URL(url);
  assert.equal(requestURL.origin, hosted ? deployed.origin : wallet.origin);
  await checkRequest(sender, new URL(requestURL.hash, wallet.origin).href, payment);

  await checkOtherTab(sender, () => prepareDraft(sender, payment, 12, 'unfunded'));
  const empty = await submitEmpty(sender, limited);
  assert.equal(await walletBalance(id), total - remaining);
  const blocked = {
    amount: failed, recipient: limited.id, memo: { type: 'text', value: crypto.randomUUID().slice(0, 20) },
  };
  await prepareDraft(sender, blocked, 24, 'failed');
  await interruptedDeposit(sender, id, remaining, retained);
  assert.equal(await walletBalance(id), total);
  const decline = await approveDraft(sender, blocked, 'failed');
  await fillLine(limited, decline.plan);
  const timeout = await prepare(sender, {
    amount: expired, recipient: payment.recipient, memo: { type: 'text', value: crypto.randomUUID().slice(0, 24) },
  }, 12, 'timeout');
  await prepareDraft(sender, payment, 60, 'delivery', filename, decode(empty).transit);
  const delivery = backup ? await interruptedApproval(sender, payment) :
    await approveDraft(sender, payment, 'delivery');
  const camera = otherBrowser || backup ? undefined : await cameraFile(sender);

  assert.ok(gatewayUsed, 'The wallet must use its own RPC gateway.');
  await wallet.stop();
  await sender.close();
  console.log('Wallet server stopped and HTTP connection refused. Starting a new browser.');
  if (backup) assert.ok((await confirmation(delivery.hash, true)).receipt);
  assert.equal(await walletBalance(id), 0n);
  assert.ok(sponsored((await classic(delivery.plan.sponsor)).account) > 0);
  const independent = otherBrowser ? await otherBrowser.launch() : await launch(camera);
  browsers.push(independent);
  console.log('Independent relay:', relayURL, independent.browserType().name(), independent.version());
  const walletCalls = [];
  const courier = await device(independent, relayURL, false, request => {
    const url = new URL(request.url());
    const outsideRelay = url.origin === deployed.origin && !url.href.startsWith(publicRelay.href);
    if (url.origin === wallet.origin || (hosted && (url.protocol === 'http:' || outsideRelay))) {
      walletCalls.push(url.href);
    }
  });
  pages.push(courier);
  await courier.locator('.balance summary').click();
  const feeAccount = await courier.locator('.balance .identifier code').innerText();
  const expected = { origin: wallet.origin, feeAccount };
  console.log('Relay fee account', feeAccount);
  await settle(courier, delivery, 'delivery', limited, expected, Boolean(camera));
  const received = (await inbox(payment.recipient)).deposits.find(row => row.from === delivery.plan.transit);
  assert.equal(received.transaction.memo_type, payment.memo.type);
  assert.equal(received.transaction.memo, payment.memo.value);
  assert.equal((await classic(payment.recipient)).line.balance, payment.amount);
  const match = receiver.getByRole('status').filter({ hasText: 'Matching deposit' });
  await match.getByRole('link').waitFor();
  assert.ok((await match.getByRole('link').getAttribute('href')).endsWith(received.transaction_hash));
  assert.equal(await receiver.locator('.qr img').count(), 0);
  await receiver.reload();
  await match.locator(`a[href$="${received.transaction_hash}"]`).waitFor();
  assert.equal(await receiver.getByRole('link', { name: 'Open request in wallet' }).count(), 0);
  await screenshot(receiver, 'matched-request');
  await settle(courier, decline, 'failed', limited, expected);
  await settle(courier, timeout, 'timeout', limited, expected);
  await releaseEmpty(courier, empty, limited);
  assert.equal(await walletBalance(id), total - amount);
  assert.equal(sponsored((await classic(delivery.plan.sponsor)).account), 0);
  await verifyRequirement(delivery.plan, publication);
  await setRequirement(receiver, false);
  await match.locator(`a[href$="${received.transaction_hash}"]`).waitFor();
  assert.deepEqual(walletCalls, []);
  console.log('Verified payment memo, balances, both returns, independent fees and full reserve release.');
} catch (error) {
  for (const [i, page] of pages.entries()) {
    if (page.isClosed()) continue;
    console.error(await page.getByRole('alert').allTextContents());
    await page.screenshot({ path: `${output}/error-${i}.png`, fullPage: true }).catch(() => {});
  }
  throw error;
} finally {
  await Promise.allSettled(browsers.map(browser => browser.close()));
  await Promise.allSettled(services.map(server => server.stop()));
}
