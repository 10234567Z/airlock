import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { type Progress, SubmissionError } from '../stellar/submit.ts';

export function message(error: unknown) {
  if (error instanceof SubmissionError) {
    const hint = error.included ? 'Check the receipt before trying again.' : 'Refresh the transfer status.';
    return `${error.message} ${hint}`;
  }
  if (error instanceof Error) {
    if (error.name === 'NotAllowedError') return 'The request was cancelled or permission was denied.';
    if (error.name === 'NotFoundError') return 'This device has no available camera.';
    if (error.name === 'TimeoutError' || /failed to fetch|networkerror|load failed/i.test(error.message)) {
      return 'Could not reach Testnet. Check your connection and refresh the status before retrying.';
    }
    return error.message.split('\n')[0]!.slice(0, 320);
  }
  return 'Something went wrong. Refresh the status and try again.';
}

export function useTask() {
  const [step, setStep] = useState('');
  const [error, setError] = useState('');
  const running = useRef(false);
  async function run(task: (progress: Progress) => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setStep('Working');
    setError('');
    try {
      await task(setStep);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setStep('');
      running.current = false;
    }
  }
  return { busy: Boolean(step), step, error, run, clear: () => setError('') };
}

// Run the next read after the previous one finishes. Late responses from a
// different account, tab or route must never replace the current state.
export function useLive<T>(load: () => Promise<T>, key: string, delay = 0, stop?: (value: T) => boolean) {
  const latest = useRef({ load, stop });
  latest.current = { load, stop };
  const [serial, change] = useState(0);
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>({ key });
  const refresh = useCallback(() => change(n => n + 1), []);
  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    async function update() {
      try {
        const data = await latest.current.load();
        if (!active) return;
        setState({ key, data });
        if (latest.current.stop?.(data)) return;
      } catch (cause) {
        if (active) setState({ key, error: message(cause) });
      }
      if (active && delay) timer = window.setTimeout(update, delay);
    }
    void update();
    if (delay) window.addEventListener('focus', refresh);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [key, delay, serial, refresh]);
  return {
    data: state.key === key ? state.data : undefined,
    error: state.key === key ? state.error : undefined, refresh,
  };
}

export function useRoute() {
  const [route, setRoute] = useState(location.hash.slice(1));
  useEffect(() => {
    const update = () => {
      setRoute(location.hash.slice(1));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return route;
}
