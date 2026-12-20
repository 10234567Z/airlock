import { authorizeInvocation, nativeToScVal, rpc } from '@stellar/stellar-sdk';
import { type Plan, validate } from '../core/code.ts';
import { ensure } from '../core/values.ts';
import { checkDestination, network, server } from '../stellar/network.ts';
import { type Payer, type Progress, submit, transaction } from '../stellar/submit.ts';
import { invocation, transfer } from '../stellar/transfer.ts';
import { readSigner, type Wallet } from '../stellar/wallet.ts';
import { checkEmpty } from './lock.ts';

type Assertion = {
  authenticator_data: Uint8Array;
  client_data_json: Uint8Array;
  signature: Uint8Array;
};

export async function fund(
  payer: Payer, wallet: Wallet, p: Plan,
  sign: (wallet: Wallet, payload: Uint8Array) => Promise<Assertion>,
  progress: Progress, remember: (hash: string) => void,
) {
  validate(p);
  ensure(p.wallet === wallet.id && p.sponsor === payer.id, 'This approval belongs to another wallet or device.');
  const op = transfer(p.wallet, p.transit, p.amount);
  const { rootInvocation, auth } = invocation(op);
  const expires = p.cutoff - 2;
  // Preserve the user gesture for WebAuthn. Keep the assertion on the device
  // until the public state has been checked again after the prompt.
  progress('Approve with your passkey');
  auth.push(await authorizeInvocation({
    invocation: rootInvocation, publicKey: p.wallet,
    validUntilLedgerSeq: expires, networkPassphrase: network,
    authV2: true,
    signer: async (_, payload) => ({
      signatureScVal: nativeToScVal(await sign(wallet, payload), {
        type: {
          authenticator_data: ['symbol', 'bytes'],
          client_data_json: ['symbol', 'bytes'],
          signature: ['symbol', 'bytes'],
        },
      }),
    }),
  }));

  progress('Checking the signed wallet transfer on Testnet');
  const [signer, builder] = await Promise.all([
    readSigner(p.wallet), transaction(payer), checkEmpty(p), checkDestination(p.recipient, p.amount),
  ]);
  ensure(signer === wallet.publicKey, 'The wallet signer has changed.');
  const raw = builder.setLedgerbounds(p.born, expires).addOperation(op).build();
  const simulation = await server.simulateTransaction(raw, undefined, 'enforce');
  if (rpc.Api.isSimulationError(simulation)) {
    throw new Error(`Wallet approval failed: ${simulation.error.split('\n')[0]}`);
  }
  ensure(rpc.Api.isSimulationSuccess(simulation), 'Wallet approval needs a live contract.');
  progress('Waiting for the wallet transfer to settle');
  return submit(payer, rpc.assembleTransaction(raw, simulation).build(), remember);
}
