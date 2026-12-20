import { render, type ComponentChildren } from 'preact';
import { useErrorBoundary } from 'preact/hooks';
import { Alert } from './common.tsx';
import { message } from './hooks.ts';

function Boundary({ children }: { children: ComponentChildren }) {
  const [error] = useErrorBoundary();
  if (!error) return children;
  return <main class="container stack">
    <h1>Airlock could not open this view</h1>
    <Alert text={message(error)} />
    <p>Your Testnet transactions are unaffected. Keep your transfer code until settlement.</p>
    <button class="btn" onClick={() => location.replace(location.pathname)}>Return home</button>
  </main>;
}

export function mount(app: ComponentChildren) {
  render(<Boundary>{app}</Boundary>, document.getElementById('app')!);
}
