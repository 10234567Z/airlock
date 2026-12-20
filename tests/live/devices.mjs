import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';

export const output = resolve('test-results');
export const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
export const heading = (page, name) => page.getByRole('heading', { name, exact: true }).waitFor();
const assertions = new WeakMap();
export const passkeyUses = page => assertions.get(page);

export async function service(role) {
  const child = fork('scripts/start.mjs', [role], {
    execArgv: [],
    env: { ...process.env, AIRLOCK_WALLET_PORT: '5273', AIRLOCK_RELAY_PORT: '5274' },
  });
  const exited = once(child, 'exit');
  const origin = await Promise.race([
    once(child, 'message').then(([message]) => message.origin),
    exited.then(([code]) => { throw new Error(`${role} stopped during startup (${code})`); }),
  ]);
  return {
    origin,
    async stop() {
      if (child.exitCode === null && !child.killed) child.kill();
      await exited;
      await assert.rejects(fetch(origin, { signal: AbortSignal.timeout(3000) }),
        e => e.cause?.code === 'ECONNREFUSED', 'The process must stop serving HTTP.');
    },
  };
}

export async function launch(camera, args = []) {
  await mkdir(output, { recursive: true });
  return chromium.launch({
    executablePath: process.env.CHROME,
    args: camera ? [
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-video-capture=${camera}`,
    ] : args,
  });
}

export async function device(browser, origin, passkey = false, onRequest) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 920 } });
  context.setDefaultTimeout(60_000);
  const page = await context.newPage();
  if (onRequest) page.on('request', onRequest);
  page.on('pageerror', error => console.error('Browser error:', error.message));
  if (passkey) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    assertions.set(page, 0);
    cdp.on('WebAuthn.credentialAsserted', () => assertions.set(page, passkeyUses(page) + 1));
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2', transport: 'internal', hasResidentKey: true,
        hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true,
      },
    });
  }
  await page.goto(origin);
  return page;
}

export async function screenshot(page, name, width = 1366, height = 920) {
  const old = page.viewportSize();
  await page.setViewportSize({ width, height });
  await page.screenshot({ path: `${output}/${name}.png`, fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  assert.equal(overflow, false, `${name} overflows the viewport`);
  await page.setViewportSize(old);
}

export async function checkMemoBytes(page, text, name) {
  const inspect = page.getByText('Inspect memo bytes', { exact: true });
  const expected = Buffer.from(text, 'utf8').toString('hex');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.bringToFront();
  await inspect.click();
  await page.getByText(expected, { exact: true }).waitFor();
  await click(page, 'Copy memo bytes');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), expected);
  await screenshot(page, name, 320, 660);
  await inspect.click();
}

// Chromium reads YUV4MPEG2 as a camera. The pixels are from the QR that
// the running wallet rendered, never injected into the scanner or decoder.
export async function cameraFile(page) {
  const path = `${output}/camera.y4m`;
  const side = 720;
  const luma = await page.locator('.qr img').evaluate((image, n) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, n, n);
    ctx.drawImage(image, n / 8, n / 8, n * .75, n * .75);
    const pixels = ctx.getImageData(0, 0, n, n).data;
    return Array.from({ length: n * n }, (_, i) => pixels[i * 4 + 1]);
  }, side);
  await writeFile(path, Buffer.concat([
    Buffer.from(`YUV4MPEG2 W${side} H${side} F10:1 Ip A1:1 C420\nFRAME\n`),
    Buffer.from(luma), Buffer.alloc(side * side / 2, 128),
  ]));
  return path;
}
