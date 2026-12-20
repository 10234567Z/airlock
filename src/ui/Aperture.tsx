// Decorative cutaway of a token passing through two interlocking gates.
export function Aperture() {
  return <svg class="aperture" viewBox="0 0 480 320" aria-hidden="true" fill="none">
    <defs>
      <linearGradient id="face" x1="0" y1="0" x2="1" y2="1">
        <stop stop-color="#5caa89" /><stop offset=".52" stop-color="#266757" /><stop offset="1" stop-color="#113930" />
      </linearGradient>
      <linearGradient id="rim">
        <stop stop-color="#1c5a45" /><stop offset=".38" stop-color="#103d33" />
        <stop offset=".5" stop-color="#579579" /><stop offset=".62" stop-color="#103d33" /><stop offset="1" stop-color="#0a261f" />
      </linearGradient>
      <linearGradient id="coin" x2="1" y2="1">
        <stop stop-color="#faffdf" /><stop offset=".48" stop-color="#d7fd84" /><stop offset="1" stop-color="#8fdc72" />
      </linearGradient>
      <linearGradient id="edge">
        <stop stop-color="#83bf70" /><stop offset=".2" stop-color="#d1f68f" />
        <stop offset=".52" stop-color="#8fcc69" /><stop offset=".78" stop-color="#4b9858" /><stop offset="1" stop-color="#c4f57c" />
      </linearGradient>
      <radialGradient id="light"><stop stop-color="#a4f680" stop-opacity=".56" /><stop offset="1" stop-color="#6ceb90" stop-opacity="0" /></radialGradient>
      <pattern id="lattice" width="64" height="34" patternUnits="userSpaceOnUse">
        <path d="M0 17 32 0l32 17-32 17z" stroke="#c6ffe7" stroke-width=".6" opacity=".14" />
      </pattern>
      <rect id="plate" x="-98" y="-98" width="196" height="196" rx="38" transform="scale(1 .54) rotate(45)" />
    </defs>
    <path d="M0 0h480v320H0z" fill="url(#lattice)" />
    <ellipse cx="240" cy="180" rx="230" ry="137" fill="url(#light)" opacity=".48" />
    <g stroke="#bcffba" stroke-width="1">
      <path opacity=".42" stroke-dasharray="4 6" d="m0 60 480 255M0 315 480 60" />
      <ellipse cx="240" cy="188" rx="204" ry="108" opacity=".32" stroke-dasharray="2 6" />
      <path d="M77 89v12m-6-6h12m316 0h12m-6-6v12M70 271h12m-6-6v12m325-12v12m-6-6h12" opacity=".8" />
    </g>
    {[235, 185].map(y => <g key={y} transform={`translate(240 ${y})`}>
      {Array.from({ length: 10 }, (_, i) => <use key={i} href="#plate" y={10 - i} fill="url(#rim)" />)}
      <use href="#plate" fill="url(#face)" stroke="#9cdbc2" stroke-width="1" />
      <use href="#plate" transform="scale(.9)" stroke="#ddffe9" opacity=".4" />
      <g transform="scale(1 .54)">
        <circle r="83" stroke="#d5fadf" stroke-width="4" stroke-dasharray="1 6" />
        <circle r="73" fill="#10342e" stroke="#0b2922" stroke-width="6" />
        <circle r="67" stroke="#7cc8a3" stroke-width="5" stroke-dasharray="49 4" />
        <circle r="57" stroke="#cdfa80" stroke-width="3" />
        <circle r="51" fill="url(#light)" />
      </g>
    </g>)}
    <path d="M178 103v82a62 32 0 0 0 124 0v-82" fill="#bdfd77" opacity=".13" />
    <path d="M178 103v82m124 0v-82m-62 46v69" stroke="#cbfc88" stroke-dasharray="3 6" opacity=".85" />
    <g transform="translate(240 95) rotate(-12)">
      <ellipse cy="11" rx="68" ry="52" fill="url(#edge)" stroke="#c2eb89" />
      <path d="M-68 0a68 52 0 0 0 136 0v11a68 52 0 0 1-136 0Z" fill="url(#edge)" />
      <ellipse rx="68" ry="52" fill="url(#coin)" stroke="#f4ffcf" stroke-width="2" />
      <g transform="scale(1 .77)" stroke="#28644a" stroke-width="5.5" stroke-linecap="round">
        <circle r="59" stroke-width="1" opacity=".5" />
        <path d="M-14-40a42 42 0 0 0 0 80m28 0a42 42 0 0 0 0-80M0-29v7m0 44v7M14-12C12-25-15-25-15-11c0 15 30 6 30 22 0 14-28 14-31 1" />
      </g>
    </g>
  </svg>;
}
