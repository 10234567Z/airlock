import { Camera, Download, ImageUp } from 'lucide-preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { qrImage, scanFile, scanner } from '../browser/qr.ts';
import { Alert, Busy, CopyButton, Modal } from './common.tsx';
import { message, useTask } from './hooks.ts';

// Save the same instructions as the funded transfer without displaying a
// scannable code to other people before the wallet has funded the account.
export function BackupQR({ code, id }: { code: string; id: string }) {
  const image = useMemo(() => qrImage(code), [code]);
  return <div class="backup stack tight">
    <a class="link row" download={`airlock-${id}.png`} href={image}>
      <Download size={16} />Save backup QR
    </a>
    <p class="small">If the wallet goes offline, load this file in the relay to check the transfer.
      Keep it private until funding is confirmed. An early payment attempt can prevent delivery.</p>
  </div>;
}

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
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: number;
    const stop = () => {
      stopped = true;
      stream?.getTracks().forEach(track => track.stop());
      clearTimeout(timer);
    };
    function fail(cause: unknown) {
      if (!stopped) setError(`${message(cause)} You can load a QR image or paste the code instead.`);
      stop();
    }
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is unavailable.');
      const scan = await scanner();
      if (stopped) return;
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
      });
      if (stopped) return stop();
      for (const track of stream.getVideoTracks()) {
        track.onended = () => fail(new Error('The camera disconnected.'));
      }
      const player = video.current!;
      player.srcObject = stream;
      await player.play();
      if (stopped) return;
      setReady(true);
      function capture() {
        if (stopped) return;
        try {
          const text = scan(player);
          if (text) {
            stop();
            return finish(text);
          }
          timer = window.setTimeout(capture, 200);
        } catch (cause) { fail(cause); }
      }
      capture();
    }
    start().catch(fail);
    return stop;
  }, []);

  return <Modal title="Scan a QR code" close={() => finish()}>
    {error ? <Alert text={error} /> : <div class="stack">
      {!ready && <Busy step="Opening the camera" />}
      <video ref={video} muted playsInline class="wide" />
      <p class="small">Allow camera access and keep the full QR in view. Frames stay on this device.</p>
    </div>}
  </Modal>;
}

export function Scan({ onCode, disabled }: { onCode: (text: string) => void; disabled?: boolean }) {
  const [scanning, setScanning] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const task = useTask();
  return <div class="stack tight">
    <div class="row wrap">
      <button type="button" class="btn secondary compact" disabled={disabled || task.busy}
        onClick={() => { task.clear(); setScanning(true); }}>
        <Camera size={16} />Scan QR
      </button>
      <button type="button" class="btn secondary compact" disabled={disabled || task.busy} onClick={() => file.current?.click()}>
        {task.busy ? <Busy step="Reading QR" /> : <><ImageUp size={16} />Load image</>}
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
