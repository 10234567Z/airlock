import { hash } from '@stellar/stellar-sdk';
import { ensure, hex, unhex } from '../core/values.ts';

export type Assertion = {
  authenticator_data: Uint8Array;
  client_data_json: Uint8Array;
  signature: Uint8Array;
};

// The wallet requires its own origin. A receipt can instead report the origin
// in the signed JSON, which need not be the site where it is being viewed.
export async function verifyAssertion(
  publicKey: string, challenge: Uint8Array, proof: Assertion, expectedOrigin?: string,
) {
  const { authenticator_data: auth, client_data_json: json, signature } = proof;
  ensure(auth instanceof Uint8Array && auth.length >= 37 && json instanceof Uint8Array &&
    signature instanceof Uint8Array && signature.length === 64, 'Incomplete passkey assertion.');
  const client = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  const site = new URL(client.origin);
  const expected = btoa(String.fromCharCode(...challenge))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  ensure(client.type === 'webauthn.get' && client.origin === site.origin &&
    (site.protocol === 'https:' || (site.protocol === 'http:' && site.hostname === 'localhost')) &&
    (!expectedOrigin || client.origin === expectedOrigin) && client.challenge === expected &&
    !client.crossOrigin, 'Unexpected passkey challenge or origin.');
  ensure(hex(auth.slice(0, 32)) === hex(hash(site.hostname)) && (auth[32]! & 5) === 5,
    'The passkey did not verify user presence and identity.');
  const key = await crypto.subtle.importKey(
    'raw', unhex(publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'],
  );
  const message = new Uint8Array([...auth, ...hash(json)]);
  ensure(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, new Uint8Array(signature), message),
    'Passkey signature did not match the wallet.');
  return site.origin;
}
