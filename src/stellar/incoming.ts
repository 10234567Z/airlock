import { checkAccount, ensure } from '../core/values.ts';
import { horizon, issuer } from './network.ts';

type PaymentRecord = {
  id: string;
  type: string;
  to: string;
  from: string;
  asset_code: string;
  asset_issuer: string;
  amount: string;
  transaction_hash: string;
  transaction_successful: boolean;
  transaction: { memo?: string; memo_type: string };
};

export async function incoming(account: string) {
  checkAccount(account);
  const url = `${horizon}/accounts/${account}/payments?order=desc&limit=30&join=transactions`;
  const result = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(12_000) });
  ensure(result.ok, 'Incoming payments are unavailable right now.');
  const rows: PaymentRecord[] = (await result.json())._embedded.records;
  return rows.filter(item => item.transaction_successful && item.type === 'payment' &&
    item.to === account && item.asset_code === 'USDC' && item.asset_issuer === issuer).slice(0, 5);
}
