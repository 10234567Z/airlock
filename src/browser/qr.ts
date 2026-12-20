import { encode } from 'uqr';
import { ensure } from '../core/values.ts';

export function qrImage(text: string) {
  const { data, size } = encode(text, { ecc: 'M', border: 4 });
  const scale = 12;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#071914';
  data.forEach((row, y) => row.forEach((dark, x) => {
    if (dark) ctx.fillRect(x * scale, y * scale, scale, scale);
  }));
  return canvas.toDataURL('image/png');
}

export async function scanner() {
  const { default: decode } = await import('jsqr');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  return (source: HTMLVideoElement | ImageBitmap) => {
    const [w, h] = 'videoWidth' in source
      ? [source.videoWidth, source.videoHeight] : [source.width, source.height];
    if (!w || !h) return;
    const scale = Math.min(1, 1600 / Math.max(w, h));
    const width = canvas.width = Math.max(1, Math.round(w * scale));
    const height = canvas.height = Math.max(1, Math.round(h * scale));
    ctx.drawImage(source, 0, 0, width, height);
    const { data } = ctx.getImageData(0, 0, width, height);
    return decode(data, width, height, { inversionAttempts: 'dontInvert' })?.data;
  };
}

export async function scanFile(file: File) {
  ensure(file.size <= 12 * 1024 * 1024 && /^image\/(png|jpeg|webp)$/.test(file.type),
    'Choose a PNG, JPEG or WebP image up to 12 MB.');
  ensure(typeof createImageBitmap === 'function', 'This browser cannot read images. Paste the code instead.');
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('Could not read the image. Choose a valid PNG, JPEG or WebP file.');
  });
  try {
    const scan = await scanner();
    const text = scan(image);
    ensure(text, 'No QR code found. Try a closer crop with all four edges visible.');
    return text;
  } finally {
    image.close();
  }
}
