import assert from 'node:assert/strict';
import { decimal } from '../../src/core/values.ts';
import { click, heading, screenshot } from './devices.mjs';

const warning = page => page.getByRole('complementary', { name: 'Possible duplicate payment' });
const saved = page => warning(page).getByRole('link', { name: 'Open saved transfer' });

function countSubmissions(page) {
  let sent = 0;
  page.on('request', r => {
    if (r.method() === 'POST' && r.postDataJSON()?.method === 'sendTransaction') sent++;
  });
  return () => assert.equal(sent, 0, 'Reviewing a match must not submit a transaction.');
}

// Hold the first tab's real ledger read until the other tab has tried to
// prepare the same request. No setup has reached Stellar at this point.
export async function checkOtherTab(page, prepare) {
  const other = await page.context().newPage();
  const check = countSubmissions(other);
  const paused = Promise.withResolvers();
  const release = Promise.withResolvers();
  let sent = 0;
  const intercept = async route => {
    const { method } = route.request().postDataJSON();
    if (method === 'sendTransaction') sent++;
    if (method === 'getHealth' && !sent) {
      const locked = await page.evaluate(async () => (await navigator.locks.query()).held
        .some(lock => lock.name.startsWith('airlock:testnet:deposit:')));
      if (locked) {
        paused.resolve();
        await release.promise;
      }
    }
    return route.continue();
  };
  await page.route('**/rpc', intercept);
  try {
    await other.goto(page.url());
    await other.getByText(/Request imported/).waitFor();
    const button = other.getByRole('button', { name: 'Prepare transfer' });
    await button.waitFor();
    const first = prepare();
    await Promise.race([paused.promise, first.then(() => assert.fail('Missing setup lock.'))]);
    await button.click();
    const busy = other.getByRole('alert').filter({ hasText: 'Another tab is using this fee account' });
    await busy.waitFor();
    assert.equal(sent, 0);
    check();
    release.resolve();
    await first;
    assert.equal(sent, 1);
    await warning(other).getByText('Status: Awaiting approval').waitFor();
    const target = new URL(page.url()).hash;
    assert.equal(await saved(other).getAttribute('href'), target);
    assert.equal(await busy.count(), 0);
    assert.equal(await button.count(), 0);
    await other.locator(`.activity-row[href="${target}"]`).getByText('Awaiting approval').waitFor();
    await other.getByLabel('Delivery window').selectOption('120');
    await saved(other).click();
    await heading(other, 'Awaiting approval');
    assert.equal(other.url(), page.url());
    check();
    console.log('Two competing tabs prepared exactly one transfer and opened the same approval.');
  } finally {
    release.resolve();
    await page.unroute('**/rpc', intercept);
    await other.close();
  }
}

export async function retryUnfunded(page, transit) {
  await warning(page).getByText('Status: Unfunded').waitFor();
  assert.equal(await saved(page).getAttribute('href'), `#transfer/${transit}`);
  await click(warning(page), 'Use details again');
}

// Reopen a paid link after the independent browser has delivered its QR.
// The empty wallet should offer the matching receipt before another deposit.
export async function checkPaidRequest(context, url, plan, hash) {
  const page = await context.newPage();
  const check = countSubmissions(page);
  const deposit = page.getByRole('button', { name: `Add ${decimal(plan.amount)} USDC to wallet` });
  await page.goto(url);
  await warning(page).getByText('Status: Delivered').waitFor();
  assert.equal(await deposit.count(), 0);
  assert.equal(await saved(page).getAttribute('href'), `#transfer/${plan.transit}`);
  await screenshot(page, 'repeat-payment', 320, 660);
  await saved(page).click();
  await heading(page, 'Delivered');
  await page.locator(`a[href$="${hash}"]`).first().waitFor();
  await page.goBack();
  await click(warning(page), 'Use details again');
  await deposit.waitFor();
  await page.reload();
  await warning(page).getByText('Status: Delivered').waitFor();
  assert.equal(await deposit.count(), 0);
  check();
  console.log('Reopened the paid request and verified the original settlement without another deposit.');
}
