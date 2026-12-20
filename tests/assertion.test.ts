import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyAssertion } from '../src/stellar/assertion.ts';

// Public WebAuthn fields from funding transaction
// 24d62c4f39128e38f2ce80a90136349205bd7e39f2bde50ca1ffc702c48ea83d.
const signer = '04aad47f8efa09a2cbb3b113f052a4572ab49f6b22c3f9f0ea62bdd7842652c3d6' +
  '1281ed97aae6fb4cd052c4157b14035ee5812d2bd21bd991b50ae52a0a1a2c0d';
const origin = 'https://10234567z.github.io';
const challenge = 'VJD9Hq_PgLNs95o4RNOFxS5KWLE7_tCcvY48HOU-IeY';
const payload = Buffer.from(challenge, 'base64url');
const proof = {
  authenticator_data: Buffer.from('gKS8v/yGLUTCsNo2QBoPdplx1NSFdOZdyxoLWJJOUgUFAAAAAw==', 'base64'),
  client_data_json: Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false })),
  signature: Buffer.from('r5G0VlX0KDBCpCHQ4BeecaC35JmhZ8wXAqEOiK69nQdJtfNwTrghdDHwgGtHFZ9oIJKT2yFexBR9I/+uigrgDg==', 'base64'),
};

test('the public funding assertion verifies only for its signed challenge, origin and data', async () => {
  assert.equal(await verifyAssertion(signer, payload, proof, origin), origin);
  await assert.rejects(verifyAssertion(signer, payload, proof, 'https://example.org'), /origin/);
  await assert.rejects(verifyAssertion(signer, payload.subarray(1), proof), /challenge/);
  const auth = new Uint8Array(proof.authenticator_data);
  auth[32] = 1;
  await assert.rejects(verifyAssertion(signer, payload, { ...proof, authenticator_data: auth }), /presence/);
  await assert.rejects(verifyAssertion(signer, payload, { ...proof, signature: new Uint8Array(64) }), /signature/);
});
