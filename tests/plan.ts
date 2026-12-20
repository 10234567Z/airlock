import { Keypair, StrKey } from '@stellar/stellar-sdk';
import type { Plan } from '../src/core/code.ts';

const account = () => Keypair.random().publicKey();

export function plan(): Plan {
  return {
    transit: account(), sponsor: account(), recipient: account(),
    wallet: StrKey.encodeContract(crypto.getRandomValues(new Uint8Array(32))),
    amount: 7n, memo: { type: 'id', value: '9007199254740993' },
    born: 1000, cutoff: 1024,
  };
}
