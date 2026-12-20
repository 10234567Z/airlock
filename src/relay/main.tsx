import { devicePayer } from '../browser/device.ts';
import { Activity } from '../ui/Activity.tsx';
import { Alert, Busy } from '../ui/common.tsx';
import { useLive, useRoute } from '../ui/hooks.ts';
import { mount } from '../ui/mount.tsx';
import { Receive } from '../ui/Receive.tsx';
import { peer, Shell } from '../ui/Shell.tsx';
import { Transfer } from '../ui/Transfer.tsx';
import { FeeAccount } from './FeeAccount.tsx';
import { Import } from './Import.tsx';
import { MemoRequirement } from './MemoRequirement.tsx';
import { PublicReceipt } from './PublicReceipt.tsx';

function Relay({ route }: { route: string }) {
  const { data: payer, error, refresh } = useLive(() => devicePayer('relay'), 'relay');
  if (!payer) return error ? <Alert text={error} retry={refresh} /> : <Busy step="Opening relay" />;
  if (route === 'receive') return <Receive payer={payer} walletURL={peer}>
    <MemoRequirement payer={payer} />
  </Receive>;
  if (route === 'activity') return <Activity />;
  if (route.startsWith('transfer/')) return <Transfer id={route.slice(9)} key={route} payer={payer} />;
  return <div class="stack loose">
    <div class="stack tight">
      <h1>Transfer relay</h1>
      <p>Deliver an approved payment or return it after expiry. The sender’s wallet can be offline.</p>
    </div>
    <div class="columns wallet-dashboard">
      <div class="stack">
        <FeeAccount payer={payer} />
        <Activity compact />
      </div>
      <Import key={route} initial={route.startsWith('open/') ? route.slice(5) : undefined} />
    </div>
  </div>;
}

function App() {
  const route = useRoute();
  return <Shell route={route} relay>
    {route.startsWith('receipt/') ? <PublicReceipt code={route.slice(8)} /> : <Relay route={route} />}
  </Shell>;
}

mount(<App />);
