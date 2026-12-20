import { Operation, SorobanDataBuilder, scValToNative, type Transaction, type xdr } from '@stellar/stellar-sdk';
import { ensure } from '../core/values.ts';
import { accountKey, balanceKey, instanceKey, network, server, trustKey } from './network.ts';
import { maxFee, type Payer, type Receipt, submit, transaction } from './submit.ts';
import { type Wallet, walletSigner } from './wallet.ts';

const day = 17_280; // Approximate at five seconds per closed ledger.
export const duration = 90 * day;
export type WalletStatus = Awaited<ReturnType<typeof walletStatus>>;

// Read both balances at one ledger so a deposit cannot appear in both
// accounts while it settles. Only the contract records have a storage TTL.
export async function walletStatus(wallet: Wallet, feeAccount?: string) {
  const instance = instanceKey(wallet.id);
  const funds = balanceKey(wallet.id);
  const trust = feeAccount ? trustKey(feeAccount) : undefined;
  const payer = feeAccount ? accountKey(feeAccount) : undefined;
  const keys = trust && payer ? [instance, funds, trust, payer] : [instance, funds];
  const { entries, latestLedger: ledger } = await server.getLedgerEntries(...keys);
  const entry = (key: xdr.LedgerKey) => entries.find(e => e.key.toXDR('hex') === key.toXDR('hex'));
  const contract = entry(instance);
  const asset = entry(funds);
  const line = trust && entry(trust)?.val;
  const source = payer && entry(payer)?.val;
  ensure(!source || source.type === 'account', 'Could not verify the fee account.');
  ensure(!line || line.type === 'trustline', 'Could not verify the classic USDC balance.');
  const classicBalance = trust ? line?.trustLine.balance ?? 0n : undefined;
  ensure(contract?.liveUntilLedgerSeq && contract.liveUntilLedgerSeq >= ledger,
    'This wallet is unavailable. Its storage may be archived or Testnet may have reset.');
  ensure(walletSigner(wallet.id, contract.val) === wallet.publicKey, 'Wallet signer changed. Reconnect your passkey.');
  let balance = 0n;
  if (asset) {
    ensure(asset.liveUntilLedgerSeq && asset.liveUntilLedgerSeq >= ledger && asset.val.type === 'contractData',
      'The wallet USDC balance is unavailable on Testnet.');
    const value = scValToNative(asset.val.contractData.val);
    ensure(value?.authorized === true && typeof value.amount === 'bigint' && value.amount >= 0n,
      'Could not verify the wallet USDC balance.');
    balance = value.amount;
  }
  const instanceUntil = contract.liveUntilLedgerSeq;
  const balanceUntil = asset?.liveUntilLedgerSeq;
  const until = Math.min(instanceUntil, balanceUntil ?? instanceUntil);
  return {
    balance, classicBalance, payerAccount: source?.account, instanceUntil, balanceUntil, until, ledger,
    days: Math.ceil((until - ledger) / day), canExtend: until - ledger < duration - day,
  };
}

const keysFor = (id: string, withBalance: boolean) =>
  withBalance ? [instanceKey(id), balanceKey(id)] : [instanceKey(id)];

export function checkExtension(tx: Transaction, payer: string, wallet: string, withBalance: boolean) {
  const envelope = tx.toEnvelope();
  const [op] = tx.operations;
  ensure(tx.source === payer && tx.networkPassphrase === network && BigInt(tx.fee) <= maxFee &&
    tx.operations.length === 1 &&
    op?.type === 'extendFootprintTtl' && !op.source && op.extendTo === duration &&
    envelope.type === 'envelopeTypeTx' && envelope.v1.tx.ext.type === 'sorobanData',
  'Unexpected wallet storage operation.');
  const { readOnly, readWrite } = envelope.v1.tx.ext.sorobanData.resources.footprint;
  // RPC simulation can reorder the keys. Only the exact reviewed set may be
  // extended. No writable entries are needed to pay storage rent.
  const keys = (items: readonly xdr.LedgerKey[]) => items.map(item => item.toXDR('hex')).sort().join(':');
  ensure(!readWrite.length && keys(readOnly) === keys(keysFor(wallet, withBalance)),
    'Unexpected wallet storage entries.');
}

export async function reviewExtension(payer: Payer, wallet: Wallet) {
  const state = await walletStatus(wallet, payer.id);
  ensure(state.canExtend, 'Storage was already extended. Refresh your wallet.');
  ensure(state.payerAccount, 'Reconnect your passkey to activate the fee account.');
  const withBalance = state.balanceUntil !== undefined;
  const data = new SorobanDataBuilder().setReadOnly(keysFor(wallet.id, withBalance)).build();
  const draft = (await transaction(payer, state.payerAccount.seqNum)).setSorobanData(data)
    .addOperation(Operation.extendFootprintTtl({ extendTo: duration })).build();
  const tx = await server.prepareTransaction(draft);
  checkExtension(tx, payer.id, wallet.id, withBalance);
  return { tx, state };
}

export async function extendStorage(
  payer: Payer, wallet: Wallet, review: Awaited<ReturnType<typeof reviewExtension>>,
) {
  const { tx, state } = review;
  const withBalance = state.balanceUntil !== undefined;
  checkExtension(tx, payer.id, wallet.id, withBalance);
  const now = await walletStatus(wallet, payer.id);
  ensure(now.canExtend && state.instanceUntil === now.instanceUntil && state.balanceUntil === now.balanceUntil,
    'Wallet storage changed. Close this review and check the new dates.');
  ensure(now.payerAccount && BigInt(tx.sequence) === now.payerAccount.seqNum + 1n,
    'Your fee account changed. Close this review and check the storage fee again.');
  ensure(Number(tx.timeBounds?.maxTime) * 1000 > Date.now(),
    'This storage review expired. Close it and check the storage fee again.');
  return submit(payer, tx);
}

// Stellar skips missing or archived entries even if the transaction succeeds.
// Confirm the actual lifetime of each entry before reporting an extension.
export async function verifyExtension(wallet: Wallet, receipt: Receipt, withBalance: boolean) {
  const current = await walletStatus(wallet);
  const minimum = receipt.ledger + duration;
  ensure(current.instanceUntil >= minimum && (!withBalance || (current.balanceUntil ?? 0) >= minimum),
    'The fee transaction settled, but the new storage lifetime could not be confirmed.');
  return current;
}
