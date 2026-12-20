import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { access } from 'node:fs/promises';
import { firefox } from 'playwright-core';
import { classic, walletBalance } from '../../src/stellar/network.ts';
import { inbox } from '../../src/stellar/incoming.ts';
import { cameraFile, device, launch, output, screenshot, service } from './devices.mjs';
import { interruptedDeposit } from './interruption.mjs';
import { checkRequest, createWallet, prepare, prepareDraft, request } from './wallet.mjs';
import { fillLine, releaseEmpty, restrictedReceiver, settle, sponsored, submitEmpty } from './checks.mjs';

// Opt-in only. Every balance and outcome comes from public Testnet.
const firefoxRelay = process.argv.includes('--firefox-relay');
if (firefoxRelay) await access(firefox.executablePath());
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
  const relay = await service('relay');
  services.push(relay);
  const browser = await launch();
  browsers.push(browser);
  let gatewayUsed = false;
  const sender = await device(browser, wallet.origin, true, request => {
    if (request.method() === 'POST' && request.url() === `${wallet.origin}/rpc`) gatewayUsed = true;
  });
  const receiver = await device(browser, relay.origin);
  pages.push(sender, receiver);
  const [id, { payment, filename, url }, limited] = await Promise.all([
    createWallet(sender, amount + failed), request(receiver, amount), restrictedReceiver(),
  ]);
  await interruptedDeposit(sender, id, expired);
  assert.equal(new URL(url).origin, wallet.origin);
  await checkRequest(sender, url, payment);

  await prepareDraft(sender, payment, 12, 'unfunded');
  const empty = await submitEmpty(sender, limited);
  assert.equal(await walletBalance(id), total);
  const decline = await prepare(sender, {
    amount: failed, recipient: limited.id, memo: { type: 'text', value: crypto.randomUUID().slice(0, 20) },
  }, 12, 'failed');
  await fillLine(limited, decline.plan);
  const timeout = await prepare(sender, {
    amount: expired, recipient: payment.recipient, memo: { type: 'text', value: crypto.randomUUID().slice(0, 24) },
  }, 12, 'timeout');
  const delivery = await prepare(sender, payment, 60, 'delivery', filename);
  const camera = firefoxRelay ? undefined : await cameraFile(sender);
  assert.equal(await walletBalance(id), 0n);
  assert.ok(sponsored((await classic(delivery.plan.sponsor)).account) > 0);

  assert.ok(gatewayUsed, 'The wallet must use its own RPC gateway.');
  await wallet.stop();
  await sender.close();
  console.log('Wallet server stopped and HTTP connection refused. Starting a new browser.');
  const independent = firefoxRelay ? await firefox.launch() : await launch(camera);
  browsers.push(independent);
  console.log('Independent relay:', independent.browserType().name(), independent.version());
  const walletCalls = [];
  const courier = await device(independent, relay.origin, false, request => {
    if (new URL(request.url()).origin === wallet.origin) walletCalls.push(request.url());
  });
  pages.push(courier);
  await settle(courier, delivery, 'delivery', limited, Boolean(camera));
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
  await settle(courier, decline, 'failed', limited);
  await settle(courier, timeout, 'timeout', limited);
  await releaseEmpty(courier, empty, limited);
  assert.equal(await walletBalance(id), total - amount);
  assert.equal(sponsored((await classic(delivery.plan.sponsor)).account), 0);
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
