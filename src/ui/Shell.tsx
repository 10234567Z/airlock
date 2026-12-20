import { ArrowUpRight, Layers3, LogOut, ShieldCheck } from 'lucide-preact';
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { server } from '../stellar/network.ts';
import { Modal } from './common.tsx';
import { useLive } from './hooks.ts';

declare const AIRLOCK_PEER: string;
export const peer = AIRLOCK_PEER;

function Network() {
  const { data, error } = useLive(() => server.getHealth(), 'network', 10_000);
  return <div class={`network row${data?.status === 'healthy' ? ' online' : ''}`} title={error}>
    <span class="signal" />Stellar Testnet
    <span class="ledger">{data ? `#${data.latestLedger}` : error ? 'Offline' : 'Connecting'}</span>
  </div>;
}

type Props = {
  route: string; relay?: boolean; disconnect?: () => void; children: ComponentChildren;
};

export function Shell({ route, relay, disconnect, children }: Props) {
  const [help, setHelp] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const active = route.split('/')[0] || 'home';
  return <div class="shell">
    <header class="topbar">
      <div class="container between">
        <a href="#" class="brand row"><img src="./mark.svg" alt="" width="37" height="37" />Airlock</a>
        <nav aria-label="Main">
          {(relay || disconnect) && <>
            <a href="#" aria-current={active === 'home' ? 'page' : undefined}>{relay ? 'Relay' : 'Wallet'}</a>
            <a href="#receive" aria-current={active === 'receive' ? 'page' : undefined}>Receive</a>
            <a href="#activity" aria-current={['activity', 'transfer'].includes(active) ? 'page' : undefined}>Activity</a>
          </>}
          {!relay && !disconnect && <button onClick={() => setHelp(true)}>How it works</button>}
          <a class="row" href={peer} target="_blank" rel="noreferrer">{relay ? 'Wallet' : 'Open relay'}<ArrowUpRight size={15} /></a>
        </nav>
        <div class="row">
          <Network />
          {disconnect && <button class="icon-btn" aria-label="Disconnect wallet" title="Disconnect wallet"
            onClick={() => setLeaving(true)}><LogOut size={17} /></button>}
        </div>
      </div>
    </header>
    <main class="container">{children}</main>
    <footer class="between container wrap">
      <span class="row"><Layers3 size={15} />Testnet only. Assets have no monetary value.</span>
      <div class="row">
        <button onClick={() => setHelp(true)}>How it works</button>
        <a href="https://github.com/10234567Z/airlock" class="row" target="_blank" rel="noreferrer">
          Source<ArrowUpRight size={14} />
        </a>
        <a href="./licenses.html" target="_blank" rel="noreferrer">Licenses</a>
      </div>
    </footer>
    {help && <Modal title="How Airlock works" close={() => setHelp(false)}>
      <div class="stack small">
        <p><strong>Get a recipient.</strong> For a first transfer, open{' '}
          <a class="link" href={`${relay ? '' : peer}#receive`} target="_blank" rel="noreferrer">Receive in the relay</a>,
          enable USDC deposits and create a request. Open it in the wallet to review the details and add any missing USDC.</p>
        <p><strong>Prepare.</strong> Enter a classic Testnet address, the required memo type and value, and the USDC amount. Airlock checks the trustline and locks the instructions on Stellar.</p>
        <p><strong>Approve.</strong> Save a private backup QR, then use your passkey to fund the locked account. Share the QR only after funding. Anyone with it can see the details and submit the payment.</p>
        <p><strong>Settle.</strong> Deliver in either app. After expiry, someone must submit the return to the wallet. Once the transfer account is empty, release its XLM reserve.</p>
        <div class="note row"><ShieldCheck size={19} />Check the memo carefully. Stellar cannot undo a completed payment or guarantee a third party credits it.</div>
      </div>
    </Modal>}
    {leaving && <Modal title="Disconnect wallet?" close={() => setLeaving(false)}>
      <div class="stack">
        <p>This disconnects the wallet in other tabs on this site. Use your passkey to reconnect. This browser keeps its Testnet fee account and transfer codes.</p>
        <button class="btn" onClick={() => { setLeaving(false); disconnect?.(); }}>Disconnect</button>
      </div>
    </Modal>}
  </div>;
}
