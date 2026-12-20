import type { xdr } from '@stellar/stellar-sdk';
import { ensure } from '../core/values.ts';
import { horizon, server } from './network.ts';

// Horizon's ledger summary is small. RPC also returns every transaction's
// metadata, so only fetch the full ledger if the summary is unavailable.
export async function baseReserve() {
  try {
    const response = await fetch(`${horizon}/ledgers?order=desc&limit=1`, {
      cache: 'no-store', signal: AbortSignal.timeout(8_000),
    });
    if (response.ok) {
      const reserve = (await response.json())._embedded.records[0].base_reserve_in_stroops;
      if (Number.isSafeInteger(reserve) && reserve > 0) return BigInt(reserve);
    }
  } catch {
    // The ledger header can still be available while Horizon is offline.
  }
  const { sequence, headerXdr } = await server.getLatestLedger();
  ensure(headerXdr.ledgerSeq === sequence && headerXdr.baseReserve > 0, 'Could not check the Testnet reserve.');
  return BigInt(headerXdr.baseReserve);
}

type Balance = {
  balance: bigint;
  numSubEntries: number;
  numSponsoring: number;
  numSponsored: number;
  selling: bigint;
};

// Stellar counts the account itself as two units. Sponsored entries move
// the corresponding minimum balance to their sponsor. Open offers commit
// additional XLM without increasing that minimum.
export function xlmBalance(base: bigint, account: Balance) {
  const { balance, numSubEntries, numSponsoring, numSponsored, selling } = account;
  const units = 2 + numSubEntries + numSponsoring - numSponsored;
  ensure(base > 0n && units >= 0 && selling >= 0n, 'Invalid Testnet reserve information.');
  const minimum = BigInt(units) * base;
  const free = balance - minimum - selling;
  return { balance, minimum, sponsoring: BigInt(numSponsoring) * base, available: free > 0n ? free : 0n };
}

export function accountXlm(base: bigint, account: xdr.AccountEntry) {
  const ext = account.ext.type === 'v1' ? account.ext.v1 : undefined;
  const sponsors = ext?.ext.type === 'v2' ? ext.ext.v2 : undefined;
  return xlmBalance(base, {
    balance: account.balance, numSubEntries: account.numSubEntries,
    numSponsoring: sponsors?.numSponsoring ?? 0, numSponsored: sponsors?.numSponsored ?? 0,
    selling: ext?.liabilities.selling ?? 0n,
  });
}
