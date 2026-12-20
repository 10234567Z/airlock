import { Address, Asset, Keypair, Networks, nativeToScVal, rpc, xdr } from '@stellar/stellar-sdk';
import { checkAccount, ensure } from '../core/values.ts';

// https://developers.circle.com/stablecoins/usdc-contract-addresses
export const network = Networks.TESTNET;
export const issuer = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
export const usdc = new Asset('USDC', issuer);
export const token = usdc.contractId(network);
export const horizon = 'https://horizon-testnet.stellar.org';

// Horizon transaction and operation IDs store the ledger in their high 32
// bits. An ascending query starts strictly after the supplied cursor.
export function beforeLedger(ledger: number) {
  ensure(Number.isSafeInteger(ledger) && ledger > 0 && ledger <= 2 ** 31, 'Invalid history ledger.');
  return (BigInt(ledger) << 32n) - 1n;
}

declare const AIRLOCK_GATEWAY: boolean;
const local = typeof AIRLOCK_GATEWAY !== 'undefined' && AIRLOCK_GATEWAY;
export const server = new rpc.Server(
  local ? `${location.origin}/rpc` : 'https://soroban-testnet.stellar.org',
  { allowHttp: local, timeout: 20_000 },
);

export async function checkNetwork() {
  const { passphrase, protocolVersion } = await server.getNetwork();
  ensure(passphrase === network && Number(protocolVersion) >= 30,
    'Airlock requires Stellar Testnet running Protocol 30 or later.');
}

export const address = (id: string) => new Address(id).toScVal();
const publicKey = (id: string) => Keypair.fromPublicKey(id).xdrAccountId();

export const accountKey = (id: string) => xdr.LedgerKey.account(
  new xdr.LedgerKeyAccount({ accountId: publicKey(id) }),
);

export const trustKey = (id: string) => xdr.LedgerKey.trustline(
  new xdr.LedgerKeyTrustLine({ accountId: publicKey(id), asset: usdc.toTrustLineXDRObject() }),
);

function dataKey(id: string, key: xdr.ScVal) {
  return xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(id).toScAddress(), key,
    durability: xdr.ContractDataDurability.persistent,
  }));
}

export const instanceKey = (id: string) => dataKey(id, xdr.ScVal.scvLedgerKeyContractInstance());
export const balanceKey = (id: string) => dataKey(token, xdr.ScVal.scvVec([
  nativeToScVal('Balance', { type: 'symbol' }), address(id),
]));

export async function classic(id: string) {
  checkAccount(id);
  const { entries, latestLedger } = await server.getLedgerEntries(accountKey(id), trustKey(id));
  const values = entries.map(entry => entry.val);
  const account = values.find(value => value.type === 'account')?.account;
  const line = values.find(value => value.type === 'trustline')?.trustLine;
  return { ledger: latestLedger, account, line };
}

export async function checkDestination(id: string, amount: bigint) {
  ensure(id !== issuer, 'Choose a receiving account. Sending to the issuer would redeem USDC.');
  const { account, line, ledger } = await classic(id);
  ensure(account, 'This address has no account on Stellar Testnet.');
  ensure(line, 'This account needs a Circle USDC trustline on Stellar Testnet.');
  ensure(line.flags & 1, 'The receiving account is not authorized for USDC.');
  const buying = line.ext.type === 'v1' ? line.ext.v1.liabilities.buying : 0n;
  ensure(line.limit - line.balance - buying >= amount, 'The receiving trustline has insufficient capacity.');
  return ledger;
}

export async function walletBalance(id: string) {
  const { balanceEntry } = await server.getAssetBalance(id, usdc, network);
  if (!balanceEntry) return 0n;
  ensure(balanceEntry.authorized, 'The wallet is not authorized to hold USDC.');
  return BigInt(balanceEntry.amount);
}
