import { p256 } from '@noble/curves/nist.js';
import { StrKey } from '@stellar/stellar-sdk';
import { ensure, hex, unhex } from '../core/values.ts';
import { verifyAssertion } from '../stellar/assertion.ts';
import { readSigner, walletId, type Registration, type Wallet } from '../stellar/wallet.ts';

const random = () => crypto.getRandomValues(new Uint8Array(32));

export async function register(deployer: string): Promise<Registration> {
  const salt = random();
  const userId = new Uint8Array([...StrKey.decodeEd25519PublicKey(deployer), ...salt]);
  const name = `Airlock ${hex(salt).slice(0, 8)}`;
  const credential = await navigator.credentials.create({ publicKey: {
    rp: { name: 'Airlock', id: location.hostname },
    user: { id: userId, name, displayName: name },
    challenge: random(), timeout: 90_000,
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    attestation: 'none',
  } });
  ensure(credential instanceof PublicKeyCredential &&
    credential.response instanceof AuthenticatorAttestationResponse, 'Registration was cancelled.');
  const spki = credential.response.getPublicKey();
  ensure(spki && credential.response.getPublicKeyAlgorithm() === -7, 'An ES256 passkey is required.');
  const key = await crypto.subtle.importKey(
    'spki', spki, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['verify'],
  );
  const publicKey = hex(new Uint8Array(await crypto.subtle.exportKey('raw', key)));
  return { deployer, salt: hex(salt), credentialId: hex(new Uint8Array(credential.rawId)), publicKey };
}

async function request(challenge: Uint8Array, credentialId?: string) {
  const credential = await navigator.credentials.get({ publicKey: {
    rpId: location.hostname, challenge: new Uint8Array(challenge), timeout: 90_000,
    userVerification: 'required',
    allowCredentials: credentialId ? [{ type: 'public-key', id: unhex(credentialId) }] : [],
  } });
  ensure(credential instanceof PublicKeyCredential &&
    credential.response instanceof AuthenticatorAssertionResponse, 'Passkey approval was cancelled.');
  const { response } = credential;
  const authenticator_data = new Uint8Array(response.authenticatorData);
  const client_data_json = new Uint8Array(response.clientDataJSON);
  const der = p256.Signature.fromBytes(new Uint8Array(response.signature), 'der');
  const canonical = der.hasHighS() ? new p256.Signature(der.r, p256.Point.Fn.ORDER - der.s) : der;
  const proof = { authenticator_data, client_data_json, signature: canonical.toBytes('compact') };
  return { proof, user: response.userHandle, id: hex(new Uint8Array(credential.rawId)) };
}

export async function recover(): Promise<Wallet> {
  const challenge = random();
  const { proof, user, id: credentialId } = await request(challenge);
  ensure(user?.byteLength === 64, 'Choose a passkey created by Airlock.');
  const handle = new Uint8Array(user);
  const deployer = StrKey.encodeEd25519PublicKey(handle.slice(0, 32));
  const id = walletId(deployer, hex(handle.slice(32)));
  const publicKey = await readSigner(id);
  ensure(publicKey, 'No active Testnet wallet found for this passkey. Check the network or finish setup.');
  await verifyAssertion(publicKey, challenge, proof, location.origin);
  return { id, publicKey, credentialId };
}

export async function signChallenge(wallet: Wallet, challenge: Uint8Array) {
  const { proof, id } = await request(challenge, wallet.credentialId);
  ensure(id === wallet.credentialId, 'Choose the passkey for this wallet.');
  await verifyAssertion(wallet.publicKey, challenge, proof, location.origin);
  return proof;
}
