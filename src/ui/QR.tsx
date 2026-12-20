import { Camera, Download, ImageUp } from 'lucide-preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { qrImage, scanFile, scanner } from '../browser/qr.ts';
import { Alert, CopyButton, Modal } from './common.tsx';
import { message, useTask } from './hooks.ts';

export function QR({ code, name }: { code: string; name: string }) {
  const image = useMemo(() => qrImage(code), [code]);
  const request = name === 'request';
  return <div class="qr stack">
    <img src={image} alt={request ? 'Payment request QR' : 'Airlock transfer QR'} />
    <div class="row">
      <CopyButton value={code} label="Copy code" title="Copy code" />
      <a class="btn secondary" download={`airlock-${name}.png`} href={image}>
        <Download size={16} />Save QR
      </a>
    </div>
    <details><summary>View code</summary>
      <textarea readOnly aria-label={request ? 'Payment request URI' : 'Transfer code'} value={code}
        onFocus={e => e.currentTarget.select()} />
    </details>
  </div>;
}

function CameraView({ finish }: { finish: (text?: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: number;
    const stop = () => {
      stopped = true;
      stream?.getTracks().forEach(track => track.stop());
      clearTimeout(timer);
    };
    async function start() {
      const scan = await scanner();
      if (stopped) return;
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
      });
      if (stopped) return stop();
      const player = video.current!;
      player.srcObject = stream;
      await player.play();
      function capture() {
        if (stopped) return;
        const text = scan(player);
        if (text) return finish(text);
        timer = window.setTimeout(capture, 200);
      }
      capture();
    }
    start().catch(e => { if (!stopped) setError(message(e)); stop(); });
    return stop;
  }, []);

  return <Modal title="Scan a QR code" close={() => finish()}>
    {error ? <Alert text={error} /> : <div class="stack">
      <video ref={video} muted playsInline class="wide" />
      <p class="small">Keep the full QR in view. Camera frames stay on this device.</p>
    </div>}
  </Modal>;
}

export function Scan({ onCode }: { onCode: (text: string) => void }) {
  const [scanning, setScanning] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const task = useTask();
  return <div class="stack tight">
    <div class="row wrap">
      <button type="button" class="btn secondary compact" onClick={() => setScanning(true)}>
        <Camera size={16} />Scan QR
      </button>
      <button type="button" class="btn secondary compact" onClick={() => file.current?.click()}>
        <ImageUp size={16} />Load image
      </button>
    </div>
    <input ref={file} hidden type="file" accept="image/png,image/jpeg,image/webp" aria-label="Load QR image"
      onChange={e => {
        const image = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        if (image) void task.run(async () => onCode(await scanFile(image)));
      }} />
    {scanning && <CameraView finish={text => {
      setScanning(false);
      if (text) void task.run(async () => onCode(text));
    }} />}
    <Alert text={task.error} />
  </div>;
}
