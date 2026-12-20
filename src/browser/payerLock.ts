import { ensure } from '../core/values.ts';
import type { Payer } from '../stellar/submit.ts';

// Keep the original deposit lock name so tabs running the previous version
// also see contention. Fee bumps use the transfer account's own sequence.
export const payerKey = (payer: Payer) => `airlock:testnet:deposit:${payer.id}`;
export const payerBusy = 'Another tab is using this fee account. Wait for it to finish.';

export async function withPayerLock<T>(payer: Payer, task: () => Promise<T>) {
  ensure(navigator.locks, 'Use a browser with Web Locks support to continue.');
  return navigator.locks.request(payerKey(payer), { ifAvailable: true }, lock => {
    ensure(lock, payerBusy);
    return task();
  });
}
