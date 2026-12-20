import assert from 'node:assert/strict';
import { decode } from '../../src/core/code.ts';
import { amountOf, decimal } from '../../src/core/values.ts';
import { parseRequest, requestCode } from '../../src/core/request.ts';
import { classic, horizon, issuer, server, walletBalance } from '../../src/stellar/network.ts';
import { maxFee } from '../../src/stellar/submit.ts';
import { click, heading, output, passkeyUses, screenshot } from './devices.mjs';
import { setRequirement } from './requirement.mjs';
import { retryUnfunded } from './repeat.mjs';
import { checkDepositFees, checkFundingFee, checkReserveFallback, checkSetup, quotedXlm, reviewSetup } from './reserves.mjs';

// Compare the displayed maximum with both the signed operation and the
// XLM actually spent. Existing classic USDC must reduce the purchase.
export async function checkExchange(url, total, maximum) {
  assert.ok(url.startsWith(`${horizon}/transactions/`));
  const response = await fetch(`${url}/operations`, { signal: AbortSignal.timeout(15_000) });
  assert.equal(response.status, 200);
  const { records } = (await response.json())._embedded;
  const exchange = records.find(op => op.type === 'path_payment_strict_receive');
  assert.ok(exchange?.transaction_successful);
  assert.equal(exchange.source_asset_type, 'native');
  assert.equal(exchange.asset_code, 'USDC');
  assert.equal(exchange.asset_issuer, issuer);
  assert.equal(exchange.from, exchange.to);
  assert.deepEqual(exchange.path, []);
  assert.equal(amountOf(exchange.amount), total);
  assert.equal(amountOf(exchange.source_max), maximum);
  assert.ok(amountOf(exchange.source_amount) <= maximum);
}

export async function createWallet(page, total) {
  const initial = new URL(page.url());
  await click(page, 'Create passkey wallet');
  await heading(page, 'Passkey wallet');
  await page.locator('[data-balance]').waitFor();
  await screenshot(page, 'wallet');
  await screenshot(page, 'wallet-phone', 390, 844);
  await page.locator('.balance summary').click();
  const id = await page.locator('.balance .identifier code').first().innerText();
  const deployer = await page.locator('.balance .identifier code').last().innerText();
  assert.equal(await walletBalance(id), 0n);
  console.log('Passkey wallet', id);
  const secondTab = await page.context().newPage();
  await secondTab.goto(page.url());
  await heading(secondTab, 'Passkey wallet');
  await click(secondTab, 'Add USDC');
  await secondTab.getByRole('dialog').waitFor();
  await click(page, 'Disconnect wallet');
  await click(page, 'Disconnect');
  await secondTab.getByRole('button', { name: 'Use existing passkey' }).waitFor();
  assert.equal(await secondTab.getByRole('dialog').count(), 0);
  assert.equal(await secondTab.locator('[data-balance]').count(), 0);
  await secondTab.close();
  // Keep the authenticator but remove this test profile's app records and fee
  // key. Recovery must locate the contract without help from the old device.
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise((resolve, reject) => {
      const remove = indexedDB.deleteDatabase('airlock-testnet');
      remove.onsuccess = resolve;
      remove.onerror = remove.onblocked = reject;
    });
  });
  await page.reload();
  await click(page, 'Use existing passkey');
  await heading(page, 'Passkey wallet');
  await page.locator('.balance summary').click();
  assert.equal(await page.locator('.balance .identifier code').first().innerText(), id);
  assert.notEqual(await page.locator('.balance .identifier code').last().innerText(), deployer);
  await page.locator('.balance summary').click();
  const modal = page.getByRole('dialog');
  if (initial.hash.startsWith('#pay/')) {
    await page.goto(initial.href);
    await click(page, `Add ${decimal(total)} USDC to wallet`);
    assert.equal(await modal.getByLabel('Amount').inputValue(), decimal(total));
  } else {
    await click(page, 'Add USDC');
    await modal.getByLabel('Amount').fill(decimal(total));
  }
  await click(modal, 'Review deposit');
  await modal.getByText('Deposit amount').locator('..').getByText(`${decimal(total)} USDC`).waitFor();
  await click(modal, 'Edit amount');
  assert.equal(await modal.getByLabel('Amount').inputValue(), decimal(total));
  await click(modal, 'Review deposit');
  const price = await quotedXlm(modal, 'Quoted cost');
  const maximum = await quotedXlm(modal, 'Maximum cost');
  const limit = await quotedXlm(modal, 'Network fee limit');
  assert.ok(maximum >= price && maximum * 100n <= price * 101n);
  const reserve = await quotedXlm(modal, 'New trustline reserve');
  assert.equal(reserve, BigInt((await server.getLatestLedger()).headerXdr.baseReserve));
  await screenshot(page, 'first-quote', 320, 660);
  await click(modal, 'Confirm deposit');
  await heading(modal, 'USDC added');
  await screenshot(page, 'deposit');
  const receipts = await checkDepositFees(modal, limit);
  console.log('Exchange and deposit:', receipts);
  await click(modal, 'Done');
  await page.locator('[data-balance]').filter({ hasText: decimal(total) }).waitFor();
  assert.equal(await walletBalance(id), total);
  await checkExchange(receipts[0], total, maximum);
  return id;
}

export async function request(receiver, amount, textMemo) {
  await receiver.getByRole('link', { name: 'Receive' }).click();
  await click(receiver, 'Enable USDC deposits');
  const publication = await setRequirement(receiver, true);
  await receiver.getByLabel('Amount').fill(decimal(amount));
  if (textMemo) {
    await click(receiver, 'Text');
    await receiver.getByLabel('Deposit memo').fill(textMemo);
  } else {
    await click(receiver, 'Generate a memo ID');
  }
  await click(receiver, 'Create request');
  const qr = receiver.locator('.qr img');
  await qr.waitFor();
  const text = await receiver.locator('.qr textarea').inputValue();
  await receiver.reload();
  await receiver.getByText('Awaiting a matching deposit').waitFor();
  assert.equal(await receiver.locator('.qr textarea').inputValue(), text);
  const url = await receiver.getByRole('link', { name: 'Open request in wallet' }).evaluate(link => link.href);
  assert.equal(new URL(url).hash, `#pay/${text}`);
  const filename = `${output}/${textMemo ? 'text-request' : 'request'}.png`;
  if (textMemo) {
    const [file] = await Promise.all([receiver.waitForEvent('download'), receiver.getByText('Save QR').click()]);
    await file.saveAs(filename);
  } else {
    await qr.screenshot({ path: filename });
  }
  const payment = parseRequest(text);
  assert.equal(payment.amount, amount);
  if (textMemo) assert.deepEqual(payment.memo, { type: 'text', value: textMemo });
  assert.equal((await classic(payment.recipient)).line.balance, 0n);
  console.log('Classic receiver', payment.recipient);
  return { filename, payment, url, publication };
}

export async function checkRequest(page, url, payment) {
  const balance = amountOf(await page.locator('[data-balance]').innerText());
  const larger = new URL(url);
  larger.hash = `pay/${requestCode({ ...payment, amount: balance + 1n })}`;
  await page.goto(larger.href);
  await click(page, 'Add 0.0000001 USDC to wallet');
  const review = page.getByRole('dialog');
  assert.equal(await review.getByLabel('Amount').inputValue(), '0.0000001');
  await click(review, 'Close');
  await page.goto(url);
  await page.getByText(/Request imported/).waitFor();
  const amount = page.getByLabel('Amount');
  const address = page.getByLabel('Recipient address');
  const memo = page.getByLabel('Deposit memo');
  assert.equal(await memo.inputValue(), payment.memo.value);
  for (const field of [amount, address, memo]) assert.ok(await field.isDisabled());
  await click(page, 'Edit details');
  await page.waitForURL(link => !link.hash);
  assert.equal(await address.inputValue(), payment.recipient);
  assert.equal(await memo.inputValue(), payment.memo.value);
  await address.fill(payment.recipient.slice(1));
  assert.equal(await memo.inputValue(), '');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.bringToFront();
  await page.evaluate(() => navigator.clipboard.writeText('12\n34'));
  for (const field of [amount, memo]) {
    await field.fill('99');
    await field.press('ControlOrMeta+v');
    assert.equal(await field.inputValue(), '');
  }
  const tooPrecise = '922337203685.47758071';
  await amount.fill(tooPrecise);
  assert.equal(await amount.inputValue(), tooPrecise);
  assert.equal(await page.getByRole('alert').filter({ hasText: 'single line' }).count(), 1);
  await page.reload();
  await address.waitFor();
  for (const field of [amount, address, memo]) assert.equal(await field.inputValue(), '');
  await page.goto(url);
  await page.getByText(/Request imported/).waitFor();
  assert.equal(await memo.inputValue(), payment.memo.value);
}

export async function prepareDraft(page, payment, ledgers, name, requestImage, retry) {
  await page.getByRole('link', { name: 'Wallet', exact: true }).click();
  await page.locator('nav a[aria-current="page"][href="#"]').waitFor();
  if (requestImage) {
    await click(page, 'Scan request');
    await page.locator('input[type="file"]').setInputFiles(requestImage);
    await page.waitForFunction(() => document.querySelector('[name=destination]')?.value);
  } else {
    await page.getByLabel('Amount').fill(decimal(payment.amount));
    await page.getByLabel('Recipient address').fill(payment.recipient);
    if (payment.memo.type === 'text') await click(page, 'Text');
    await page.getByLabel('Deposit memo').fill(payment.memo.value);
  }
  assert.equal(amountOf(await page.getByLabel('Amount').inputValue()), payment.amount);
  assert.equal(await page.getByLabel('Recipient address').inputValue(), payment.recipient);
  assert.equal(await page.getByLabel('Deposit memo').inputValue(), payment.memo.value);
  if (retry) await retryUnfunded(page, retry);
  await page.getByLabel('Delivery window').selectOption(String(ledgers));
  if (name === 'unfunded') await checkReserveFallback(page);
  const review = name === 'unfunded' || name === 'hosted-payment' ? await reviewSetup(page) : undefined;
  await click(page, 'Prepare transfer');
  await heading(page, 'Awaiting approval');
  if (review) await checkSetup(page, review);
  if (requestImage) await page.getByText('Recipient requires a memo (SEP-29)', { exact: true }).waitFor();
  await screenshot(page, `${name}-review`);
}

export async function prepare(page, payment, ledgers, name, requestImage, retry) {
  await prepareDraft(page, payment, ledgers, name, requestImage, retry);
  return approveDraft(page, payment, name);
}

export async function approveDraft(page, payment, name) {
  const before = passkeyUses(page);
  await page.getByText(/temporary sender address/).waitFor();
  await page.getByText(`Your classic account pays up to ${decimal(maxFee)} Testnet XLM in funding fees.`).waitFor();
  await click(page, 'Approve with passkey');
  await heading(page, 'Ready to deliver');
  assert.equal(passkeyUses(page), before + 1);
  await checkFundingFee(page);
  await screenshot(page, `${name}-ready`);
  await screenshot(page, `${name}-mobile`, 360, 800);
  const code = await page.locator('.qr textarea').inputValue();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByText('Save QR').click()]);
  const filename = `${output}/${name}.png`;
  await download.saveAs(filename);
  const plan = decode(code);
  assert.equal(plan.amount, payment.amount);
  assert.deepEqual(plan.memo, payment.memo);
  assert.equal(plan.recipient, payment.recipient);
  assert.equal((await classic(plan.transit)).line.balance, plan.amount);
  console.log('Funded', name, plan.transit);
  return { code, plan, filename };
}
