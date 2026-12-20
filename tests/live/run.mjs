import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { classic, walletBalance } from '../../src/stellar/network.ts';
import { incoming } from '../../src/stellar/incoming.ts';
import { cameraFile, device, launch, output, service } from './devices.mjs';
import { createWallet, prepare, request } from './wallet.mjs';
import { fillLine, restrictedReceiver, settle, sponsored } from './checks.mjs';

// Opt-in only. Every balance and outcome comes from public Testnet.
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
  const sender = await device(browser, wallet.origin, true);
  const receiver = await device(browser, relay.origin);
  pages.push(sender, receiver);
  const [id, { payment, filename }, limited] = await Promise.all([
    createWallet(sender, total), request(receiver, amount), restrictedReceiver(),
  ]);

  const decline = await prepare(sender, {
    amount: failed, recipient: limited.id, memo: { type: 'text', value: crypto.randomUUID().slice(0, 20) },
  }, 12, 'failed');
  await fillLine(limited, decline.plan);
  const timeout = await prepare(sender, {
    amount: expired, recipient: payment.recipient, memo: { type: 'text', value: crypto.randomUUID().slice(0, 24) },
  }, 12, 'timeout');
  const delivery = await prepare(sender, payment, 60, 'delivery', filename);
  const camera = await cameraFile(sender);
  assert.equal(await walletBalance(id), 0n);
  assert.ok(sponsored((await classic(delivery.plan.sponsor)).account) > 0);

  await wallet.stop();
  await sender.close();
  console.log('Wallet server stopped and HTTP connection refused. Starting a new browser.');
  const independent = await launch(camera);
  browsers.push(independent);
  const courier = await device(independent, relay.origin);
  pages.push(courier);
  const walletCalls = [];
  courier.on('request', request => {
    if (request.url().startsWith(wallet.origin)) walletCalls.push(request.url());
  });
  await settle(courier, delivery, 'delivery', limited);
  const received = (await incoming(payment.recipient)).find(row => row.from === delivery.plan.transit);
  assert.equal(received.transaction.memo_type, payment.memo.type);
  assert.equal(received.transaction.memo, payment.memo.value);
  assert.equal((await classic(payment.recipient)).line.balance, payment.amount);
  await settle(courier, decline, 'failed', limited);
  await settle(courier, timeout, 'timeout', limited);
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
