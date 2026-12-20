import { useEffect, useState } from 'preact/hooks';
import { withIdlePayer } from '../browser/deposits.ts';
import { devicePayer } from '../browser/device.ts';
import { disconnect, remember, walletRecord, watchWallet } from '../browser/journal.ts';
import { signChallenge } from '../browser/passkey.ts';
import { fund } from '../protocol/fund.ts';
import { baseReserve } from '../stellar/reserves.ts';
import { walletStatus } from '../stellar/storage.ts';
import type { Payer } from '../stellar/submit.ts';
import type { Wallet } from '../stellar/wallet.ts';
import { Activity } from '../ui/Activity.tsx';
import { Alert, Busy } from '../ui/common.tsx';
import { useLive, useRoute } from '../ui/hooks.ts';
import { mount } from '../ui/mount.tsx';
import { Receive } from '../ui/Receive.tsx';
import { Shell } from '../ui/Shell.tsx';
import { Transfer } from '../ui/Transfer.tsx';
import { Balance } from './Balance.tsx';
import { Connect } from './Connect.tsx';
import { NewTransfer } from './NewTransfer.tsx';

function Dashboard({ wallet, payer, request }: { wallet: Wallet; payer: Payer; request?: string }) {
  const { data, error, refresh } = useLive(() => walletStatus(wallet, payer.id), `${wallet.id}:${payer.id}`, 12_000);
  const reserve = useLive(baseReserve, 'reserve', 60_000);
  // Both the balance card and an underfunded request open the same review.
  const [deposit, setDeposit] = useState<string>();
  return <div class="stack loose">
    <h1>Passkey wallet</h1>
    <div class="columns wallet-dashboard">
      <div class="stack">
        <Balance wallet={wallet} payer={payer} status={data} reserve={reserve} error={error} refresh={refresh}
          deposit={deposit} setDeposit={setDeposit} />
        <Activity wallet={wallet.id} compact />
      </div>
      <NewTransfer request={request} wallet={wallet} payer={payer} status={data} reserve={reserve} setDeposit={setDeposit} />
    </div>
  </div>;
}

function App() {
  const route = useRoute();
  const request = route.startsWith('pay/') ? route.slice(4) : undefined;
  const [wallet, setWallet] = useState(walletRecord);
  const { data: payer, error, refresh } = useLive(() => devicePayer('wallet'), 'wallet');
  function closeWallet() {
    setWallet(undefined);
    location.hash = '';
  }
  useEffect(() => watchWallet(wallet, next => next ? setWallet(next) : closeWallet()), [wallet]);
  function leave() {
    disconnect();
    closeWallet();
  }
  return <Shell route={route} disconnect={wallet ? leave : undefined}>
    {!wallet ? <Connect connected={setWallet} payer={payer} error={error} request={request} retry={refresh} /> :
      !payer ? error ? <Alert text={error} retry={refresh} /> : <Busy step="Opening your wallet" /> :
        route === 'receive' ? <Receive payer={payer} /> :
          route === 'activity' ? <Activity wallet={wallet.id} /> :
            route.startsWith('transfer/') ?
              <Transfer id={route.slice(9)} key={route} payer={payer} sender={wallet.id}
                approve={(plan, progress) => withIdlePayer(payer, async () => {
                  await fund(payer, wallet, plan, signChallenge, progress, id => remember(plan, { fund: id }));
                })} /> : <Dashboard wallet={wallet} payer={payer} request={request} />}
  </Shell>;
}

mount(<App />);
