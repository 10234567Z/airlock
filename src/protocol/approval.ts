import { Address, buildAuthorizationEntryPreimage, hash, scValToNative, xdr } from '@stellar/stellar-sdk';
import type { Plan } from '../core/code.ts';
import { ensure } from '../core/values.ts';
import { verifyAssertion } from '../stellar/assertion.ts';
import { network } from '../stellar/network.ts';
import { invocation, transfer } from '../stellar/transfer.ts';
import { readSigner } from '../stellar/wallet.ts';
import type { Event } from './history.ts';

// A closed transfer can still be verified against Horizon when the contract
// is archived. Report this additional, current-signer check separately.
export async function verifyApproval(plan: Plan, fund: Event) {
  ensure(fund.kind === 'fund' && !fund.failure && fund.authorization,
    'No matching passkey authorization in this funding transaction.');
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(fund.authorization, 'base64');
  const { credentials, rootInvocation } = entry;
  const expected = invocation(transfer(plan.wallet, plan.transit, plan.amount));
  ensure(credentials.type === 'sorobanCredentialsAddressV2' &&
    Address.fromScAddress(credentials.addressV2.address).toString() === plan.wallet &&
    rootInvocation.toXDR('base64') === expected.rootInvocation.toXDR('base64'),
  'Unexpected wallet or transfer in the authorization.');
  const { signatureExpirationLedger: expires, signature } = credentials.addressV2;
  ensure(expires === plan.cutoff - 2 && fund.ledger < expires, 'Unexpected authorization window.');
  const challenge = hash(buildAuthorizationEntryPreimage(entry, expires, network).toXDR());
  const signer = await readSigner(plan.wallet);
  ensure(signer, 'The wallet signer is unavailable on Testnet.');
  return verifyAssertion(signer, challenge, scValToNative(signature));
}
