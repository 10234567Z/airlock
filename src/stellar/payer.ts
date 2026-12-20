import { Operation, StrKey } from '@stellar/stellar-sdk';
import { ensure } from '../core/values.ts';
import { checkNetwork, classic, usdc } from './network.ts';
import { type Payer, type Progress, submit, transaction } from './submit.ts';

export async function newKeys() {
  return crypto.subtle.generateKey('Ed25519', false, ['sign', 'verify']) as Promise<CryptoKeyPair>;
}

export async function payerFrom(keys: CryptoKeyPair): Promise<Payer> {
  const raw = await crypto.subtle.exportKey('raw', keys.publicKey);
  const id = StrKey.encodeEd25519PublicKey(new Uint8Array(raw));
  return {
    id,
    async sign(tx) {
      const signature = await crypto.subtle.sign(
        'Ed25519', keys.privateKey, new Uint8Array(tx.hash()),
      );
      tx.addSignature(id, btoa(String.fromCharCode(...new Uint8Array(signature))));
    },
  };
}

export async function activate(payer: Payer, progress: Progress, receive = false) {
  await checkNetwork();
  let state = await classic(payer.id);
  if (!state.account) {
    progress('Requesting Testnet XLM from Friendbot');
    const response = await fetch(`https://friendbot.stellar.org/?addr=${payer.id}`, {
      signal: AbortSignal.timeout(35_000),
    });
    // Friendbot and RPC can be a ledger apart; another tab may also have
    // activated this account while the request was in flight.
    for (let attempt = 0; attempt < 8; attempt++) {
      state = await classic(payer.id);
      if (state.account) break;
      if (!response.ok && response.status !== 400) break;
      await new Promise(resolve => setTimeout(resolve, 1200));
    }
    ensure(state.account, `Friendbot funding is unavailable (${response.status}). Try again shortly.`);
  }
  if (receive && !state.line) {
    progress('Opening your Circle USDC trustline');
    const tx = (await transaction(payer, state.account.seqNum)).addOperation(Operation.changeTrust({ asset: usdc })).build();
    return submit(payer, tx);
  }
}
