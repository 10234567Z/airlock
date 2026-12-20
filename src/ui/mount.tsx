import { render, type ComponentChildren } from 'preact';
import { useErrorBoundary } from 'preact/hooks';
import { StorageError } from '../browser/journal.ts';
import { Alert } from './common.tsx';
import { message } from './hooks.ts';

function Boundary({ children }: { children: ComponentChildren }) {
  const [error, reset] = useErrorBoundary();
  if (!error) return children;
  if (error instanceof StorageError) return <main class="container stack">
    <h1>Airlock needs site storage</h1>
    <Alert text={error.message} />
    <p>Keep your existing site data. Clearing it removes the fee account and saved transfer codes.</p>
    <button class="btn" onClick={reset}>Try again</button>
  </main>;
  return <main class="container stack">
    <h1>Airlock could not open this view</h1>
    <Alert text={message(error)} />
    <p>Your Testnet transactions are unaffected. Keep your transfer code until settlement.</p>
    <button class="btn" onClick={() => {
      history.replaceState(null, '', location.pathname);
      reset();
    }}>Return home</button>
  </main>;
}

export function mount(app: ComponentChildren) {
  const root = document.getElementById('app')!;
  root.replaceChildren();
  if (window.top !== window.self) {
    render(<main class="container stack">
      <h1>Open Airlock directly</h1>
      <p>For your protection, wallet and relay actions are unavailable inside a frame.</p>
      <a class="btn" href={location.href} target="_blank" rel="noreferrer">Open Airlock</a>
    </main>, root);
    return;
  }
  render(<Boundary>{app}</Boundary>, root);
}
