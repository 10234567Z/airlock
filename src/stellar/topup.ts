import { Asset, Operation } from '@stellar/stellar-sdk';
import { amountOf, decimal, ensure } from '../core/values.ts';
import { classic, horizon, issuer, usdc } from './network.ts';
import { type Payer, type Progress, invoke, submit, transaction } from './submit.ts';
import { transfer } from './transfer.ts';

export type Quote = {
  sequence: bigint;
  balance: bigint;
  amount: bigint;
  buy: bigint;
  price: bigint;
  maximum: bigint;
  expires: number;
};

type Path = {
  source_asset_type: string;
  source_amount: string;
  destination_asset_issuer: string;
  destination_asset_code: string;
  destination_amount: string;
  path: unknown[];
};

export function exchangeLimit(price: bigint) {
  // Round the allowance down to whole stroops. Even one extra stroop
  // would exceed 1% for a quote below 0.00001 XLM.
  return price + price / 100n;
}

async function priceOf(buy: bigint) {
  const params = new URLSearchParams({
    source_assets: 'native',
    destination_asset_type: 'credit_alphanum4',
    destination_asset_code: usdc.getCode(),
    destination_asset_issuer: issuer,
    destination_amount: decimal(buy),
  });
  const res = await fetch(`${horizon}/paths/strict-receive?${params}`, {
    signal: AbortSignal.timeout(12_000), cache: 'no-store',
  });
  ensure(res.ok, 'Could not get a price from the Stellar exchange. Try again.');
  const records: Path[] = (await res.json())._embedded.records;
  const direct = records.find(row => row.source_asset_type === 'native' && !row.path.length
    && row.destination_asset_code === 'USDC' && row.destination_asset_issuer === issuer
    && amountOf(row.destination_amount) === buy);
  ensure(direct, 'No direct XLM to USDC liquidity for this amount. Try a smaller amount.');
  return amountOf(direct.source_amount);
}

export async function quote(payer: Payer, amount: bigint): Promise<Quote> {
  const { account, line } = await classic(payer.id);
  ensure(account && amount > 0n, 'Activate your Testnet account first.');
  const balance = line?.balance ?? 0n;
  const buy = amount > balance ? amount - balance : 0n;
  const price = buy ? await priceOf(buy) : 0n;
  const maximum = exchangeLimit(price);
  const sponsored = account.ext.type === 'v1' && account.ext.v1.ext.type === 'v2'
    ? account.ext.v1.ext.v2.numSponsoring : 0;
  // Leave XLM for fees, account reserves, existing sponsorships and one more transfer.
  const reserve = BigInt(2 + account.numSubEntries + sponsored) * 5_000_000n;
  ensure(account.balance >= maximum + reserve + 100_000_000n,
    'Insufficient Testnet XLM for the quote and network reserves. Try a smaller amount.');
  return { sequence: account.seqNum, balance, amount, buy, price, maximum, expires: Date.now() + 60_000 };
}

export type DepositStep = { stage: 'exchange' | 'deposit'; hash: string; maxTime: number };

export async function topUp(
  payer: Payer, wallet: string, offer: Quote, progress: Progress, record: (step: DepositStep) => void,
) {
  const { amount, buy, maximum, expires } = offer;
  const { account, line } = await classic(payer.id);
  ensure(account?.seqNum === offer.sequence && (line?.balance ?? 0n) === offer.balance,
    'Your classic account changed. Check the balances and review a new quote.');
  ensure(Date.now() < expires, 'This quote expired. Get a new price.');
  let exchange;
  if (buy > 0n) {
    progress('Exchanging Testnet XLM for USDC');
    const builder = await transaction(payer);
    if (!line) builder.addOperation(Operation.changeTrust({ asset: usdc }));
    builder.addOperation(Operation.pathPaymentStrictReceive({
      sendAsset: Asset.native(), sendMax: decimal(maximum),
      destination: payer.id, destAsset: usdc, destAmount: decimal(buy), path: [],
    }));
    exchange = await submit(payer, builder.build(), (hash, maxTime) => record({ stage: 'exchange', hash, maxTime }));
  }
  // If this second transaction fails, quote() uses the USDC already on the device.
  progress('Transferring USDC to your passkey wallet');
  const deposit = await invoke(payer, transfer(payer.id, wallet, amount),
    (hash, maxTime) => record({ stage: 'deposit', hash, maxTime }));
  return { exchange, deposit };
}
