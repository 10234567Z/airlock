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

function App() {
  const route = useRoute();
  const { data: payer, error, refresh } = useLive(() => devicePayer('relay'), 'relay');
  function page() {
    if (!payer) return error ? <Alert text={error} retry={refresh} /> : <Busy step="Opening relay" />;
    if (route === 'receive') return <Receive payer={payer} walletURL={peer} />;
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
  return <Shell route={route} relay>{page()}</Shell>;
}

mount(<App />);
