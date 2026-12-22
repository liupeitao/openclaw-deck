import { memo } from 'react'

// A stationary, deterministic scroll behind the interactive plane.
function ridge(seed: number, base: number, scale: number) {
  const points: string[] = []
  for (let i = 0; i <= 300; i++) {
    const x = i * 5
    const balance = Math.abs(x / 750 - 1)
    const wave =
      Math.sin(i * 0.074 + seed) * 18 +
      Math.sin(i * 0.17 - seed) * 9 +
      Math.cos(i * 0.44) * 4 +
      Math.sin(i * 17) * 3
    const y = base - (23 + wave + 60 * balance) * scale
    points.push(x + ' ' + y.toFixed(1))
  }
  return 'M' + points.join('L')
}
const distant = [ridge(5, 648, 1.52), ridge(3, 678, 1.42), ridge(2, 695, 1.16), ridge(8, 710, 0.9)]
export const Landscape = memo(function Landscape() {
  return (
    <svg className="inkLandscape" aria-hidden="true" viewBox="0 0 1500 700" preserveAspectRatio="none">
      <defs>
        <linearGradient id="inkWater" x2="0" y2="1">
          <stop offset="0" stopColor="#124153" />
          <stop offset="1" stopColor="#061422" />
        </linearGradient>
        <linearGradient id="inkMist" x2="0" y2="1">
          <stop offset="0" stopColor="#469e9d" />
          <stop offset=".84" stopColor="#164351" />
          <stop offset="1" stopColor="#0d2736" />
        </linearGradient>
        <pattern id="silk" width="38" height="38" patternUnits="userSpaceOnUse">
          <circle cx="19" cy="19" r="1.1" fill="#cfecef" opacity=".19" />
        </pattern>
        <g id="inkPine" fill="#051c28">
          <path d="M-1 0L0 -66 2 0 M0 -70Q-3 -57 -10 -54L-4 -55Q-7 -49 -14 -45L-6 -46Q-12 -37 -18 -34L-7 -36Q-12 -29 -22 -23L-11 -24L-16 -19L-5 -21L-10 -15L0 -17L13 -12L8 -19L21 -17L12 -26L19 -24L7 -34L16 -32L6 -44L12 -42L4 -55L10 -53Z" />
        </g>
      </defs>
      <rect width="1500" height="700" fill="url(#silk)" />
      {Array.from({ length: 94 }, (_, i) => (
        <circle
          key={i}
          cx={(i * 503.2 + i * i * 67) % 1500}
          cy={(i * i * 3.914) % 630}
          r={i % 13 === 1 ? 1.8 : 0.87}
          opacity={0.12 + (i % 6) / 16}
          fill={i % 3 ? '#8fdfdd' : '#ffd489'}
        />
      ))}
      {[-1, 1].map((s) => (
        <g
          key={s}
          transform={'translate(' + (s === 1 ? 0 : 1500) + ' 0) scale(' + s + ' 1)'}
          fill="none"
          stroke="#5dabb4"
          opacity=".18"
        >
          {Array.from({ length: 9 }, (_, i) => (
            <path
              key={i}
              d={'M-15 ' + (i * 11 + 59) + ' Q92 ' + (15 + i * 14) + ' 219 ' + (26 + i * 7) + ' T420 -10'}
            />
          ))}
          <path d="M17 392h124q25 0 25-13t-13-13h-42q-10 0-10-10t9-10h82m-141 28h78m6-36h116m-54 8h19" />
        </g>
      ))}
      {distant.map((path, i) => (
        <g key={i} opacity={0.28 + i * 0.115}>
          <path d={path + 'L1500 730H0Z'} fill={i % 2 ? 'url(#inkWater)' : 'url(#inkMist)'} />
          <path
            d={path}
            fill="none"
            stroke={i === 2 ? '#f4cb82' : '#4ec3bb'}
            strokeWidth={i === 2 ? 1.1 : 0.7}
            opacity=".53"
          />
        </g>
      ))}
      <g opacity=".8">
        {Array.from({ length: 84 }, (_, n) => {
          const x = (n * 31.22) % 428
          return (
            <use
              key={n}
              href="#inkPine"
              transform={
                'translate(' +
                (n % 2 ? x : 1500 - x) +
                ' ' +
                (628 + x * 0.2 + Math.sin(x * 0.021) * 14) +
                ') scale(' +
                (1 - x / 459) * (0.45 + (n % 8) * 0.1) +
                ')'
              }
            />
          )
        })}
      </g>
      <path fill="#041725" d="M0 596Q80 653 175 652T414 706H0ZM1500 599Q1415 638 1367 639T1112 706H1500Z" />
      {Array.from({ length: 43 }, (_, i) => (
        <path
          key={i}
          d={
            'M' + (439 + ((i * i * 13.34) % 540)) + ' ' + (636 + ((i * 5.7) % 64)) + 'h' + ((i % 8) * 7 + 15)
          }
          stroke={i % 5 ? '#5ea599' : '#ffc267'}
          opacity=".34"
        />
      ))}
    </svg>
  )
})

export function Seal() {
  return (
    <svg className="mindSeal" viewBox="-110 -110 220 220" aria-hidden="true">
      <defs>
        <radialGradient id="sealSky" cx=".5" cy=".7" r=".75">
          <stop stopColor="#f5c27b" />
          <stop offset=".42" stopColor="#5ca79b" />
          <stop offset="1" stopColor="#0a2939" />
        </radialGradient>
        <linearGradient id="sealSun" x2="0" y2="1">
          <stop stopColor="#fff5c3" />
          <stop offset="1" stopColor="#f6ad57" />
        </linearGradient>
        <clipPath id="medal">
          <circle r="71" />
        </clipPath>
      </defs>
      <circle r="101" stroke="#ffdda5" strokeDasharray="1 9.6" opacity=".6" fill="none" />
      <circle r="93" stroke="#eec287" strokeDasharray="34 9 2 6" opacity=".7" fill="none" />
      <circle r="85" stroke="#e3b46c" strokeWidth=".8" fill="#082132" />
      <circle r="79" fill="none" stroke="#ffe0a2" strokeWidth="3" strokeDasharray=".9 3.2" opacity=".65" />
      {Array.from({ length: 8 }, (_, n) => (
        <path key={n} transform={'rotate(' + n * 45 + ')'} d="M0 -102L4 -92 0 -81 -4 -92Z" fill="#ffc676" />
      ))}
      <g clipPath="url(#medal)">
        <circle r="72" fill="url(#sealSky)" />
        <circle r="39" cy="-13" fill="url(#sealSun)" />
        <path d="M-80 -26l20 13L-49 -22L-22 8L0 -2L38 7L48 -13L53 -9L70 -27V74H-80" fill="#2b6970" />
        <path d="M-79 -12l16 10L-49 -6L-25 16L20 13L42 9L62 -7L79 -2V80H-79Z" fill="#104256" />
        <path d="M-74 25L-44 17L-19 27L14 17L26 27L46 16L79 17V41H-79" fill="#092736" />
        <path d="M0 -54V27" stroke="#062231" strokeWidth="2" />
        {[0, 1, 2].map((n) => (
          <g key={n} transform={'translate(0 ' + (n * 17 - 38) + ') scale(' + (0.74 + n * 0.18) + ')'}>
            <path
              d="M-17 8H17V25H-17Z M-31 6Q-15 10 0 -5Q15 10 31 6Q19 13 0 12Q-19 13 -31 6Z"
              fill="#072434"
            />
            <path d="M-31 6Q-15 10 0 -5Q15 10 31 6" fill="none" stroke="#ffdd90" strokeWidth="1.4" />
            {[-11, -5, 1, 7].map((x) => (
              <rect key={x} x={x} y="14" width="3" height="5" fill="#ffda86" />
            ))}
          </g>
        ))}
        <path d="M-70 40Q0 24 72 40V75H-70" fill="#063046" />
        {[34, 38, 43, 47, 51, 55, 61, 65].map((y, n) => (
          <path
            key={y}
            d={'M' + (-34 + n * 2) + ' ' + y + 'h' + (65 - n * 4)}
            stroke={n % 2 ? '#ffcf83' : '#49888c'}
          />
        ))}
        <path
          d="M32 -34q5 -2 8 3q2 -6 8 -6M-59 -23q5 -2 9 2q2 -6 7 -5"
          fill="none"
          stroke="#0a3741"
          strokeWidth="1.5"
        />
      </g>
      <circle r="71" stroke="#ffdc99" strokeWidth="1.5" fill="none" />
    </svg>
  )
}
