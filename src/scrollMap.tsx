import { memo, type CSSProperties } from 'react'
import { Navigation, MoveUpRight } from 'lucide-react'
import { districts, locationOf, suit, type Flight } from './atlas'
import { realms, type Realm } from './realms'
import type { Agent } from './api'
import './scrollMap.css'

const shores = [
  'M-536 -310 Q-511 -382 -420 -401 L-388 -442 -264 -425 -223 -447 -153 -427 -120 -383 -141 -326 -100 -269 -156 -222 -191 -231 -243 -193 -313 -214 -356 -192 -411 -204 -483 -165 -506 -218 -464 -250Z',
  'M-459 -146 L-358 -168 -256 -160 -213 -183 -145 -190 -86 -156 -118 -100 -65 -56 -119 12 -111 85 -176 134 -240 132 -278 98 -369 119 -437 73 -423 9 -503 -61Z',
  'M-54 -394 L15 -421 66 -375 57 -291 113 -258 70 -193 16 -164 -62 -209 -89 -299 -46 -343Z',
  'M109 -401 L208 -445 290 -420 319 -442 384 -378 467 -398 514 -344 473 -264 494 -220 435 -171 375 -185 318 -209 230 -187 170 -241 121 -235 96 -302Z',
  'M151 -203 L200 -151 304 -178 351 -145 437 -141 503 -68 447 -29 475 29 361 76 307 58 253 100 174 53 187 -24 125 -68Z',
  'M-71 -124 L-8 -101 64 -131 99 -70 142 -35 130 23 164 83 92 128 35 94 -14 134 -62 93 -41 44 -91 -17 -53 -80Z',
  'M-501 188 L-379 140 -294 156 -260 134 -181 172 -140 160 -74 213 -125 291 -168 300 -200 355 -304 338 -361 379 -448 358 -415 296 -483 257Z',
  'M-155 415 L-96 335 -72 276 -15 235 47 268 88 246 141 306 182 401 116 446 51 441 -24 467 -87 432Z',
  'M102 187 L202 119 257 145 315 114 405 146 463 138 502 225 452 273 478 367 396 393 294 349 271 369 219 301 161 292Z',
]
const paths = [
  'M-258 -329 Q-224 -165 0 0 T269 -319',
  'M-285 -121 Q-155 -75 0 0 T274 -125',
  'M0 -256 Q79 -138 0 0 Q-86 146 38 354',
  'M-205 229 Q-230 40 0 0 Q184 -24 212 225',
  'M-258 -329 Q-126 -382 0 -256 Q139 -377 269 -319',
  'M-205 229 Q38 504 212 225',
]
function Pagoda({ x, y, n = 3 }: { x: number; y: number; n?: number }) {
  return (
    <g transform={'translate(' + x + ' ' + y + ')'}>
      {Array.from({ length: n }, (_, i) => (
        <g key={i} transform={'translate(0 ' + -i * 19 + ') scale(' + (1 - i * 0.11) + ' 1)'}>
          <path d="M-21 0V-16H21V0Z" fill="#132f3d" />
          <path d="M-16 -12h32v8h-32Z" fill="#ffb05e" stroke="none" />
          <path d="M-12 -14v12m7 -12v12m10 -12v12m7 -12v12" stroke="#262839" strokeWidth="3" />
          <path d="M-32 -19Q-20 -13 0 -30Q20 -13 32 -19L25 -13H-25Z" fill="#144556" />
        </g>
      ))}
      <path d={'M0 ' + (-n * 19 - 7) + 'v-10'} />
    </g>
  )
}
const Terrain = memo(function Terrain() {
  return (
    <svg className="province" viewBox="-560 -500 1120 1000" aria-hidden="true">
      <defs>
        <pattern id="tides" width="48" height="22" patternUnits="userSpaceOnUse">
          <path
            d="M0 11q12 -10 24 0t24 0 M0 16q12 -10 24 0t24 0"
            fill="none"
            stroke="#49989e"
            strokeWidth="1.25"
            opacity=".19"
          />
        </pattern>
        <pattern id="survey" width="100" height="100" patternUnits="userSpaceOnUse">
          <path d="M0 100V0H100" stroke="#96d5ca" strokeWidth="1" opacity=".21" fill="none" />
        </pattern>
        <linearGradient id="stone" x2=".28" y2="1">
          <stop stopColor="#508583" />
          <stop offset=".45" stopColor="#23616b" />
          <stop offset="1" stopColor="#0d3648" />
        </linearGradient>
        <linearGradient id="peak" x2="0" y2="1">
          <stop stopColor="#72ada2" />
          <stop offset="1" stopColor="#194955" stopOpacity=".14" />
        </linearGradient>
        <filter id="etched" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency=".043" numOctaves="3" seed="23" result="wave" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="wave"
            scale="47"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
        <g id="rangePeak">
          <path
            d="M-43 0L-27 -12 -18 -29 -10 -32 0 -55 14 -33 19 -31 35 -9 45 0"
            fill="url(#peak)"
            stroke="#a1c2a4"
            strokeWidth="1.35"
          />
          <path d="M0 -54L-5 -27 -22 -12 -5 -21 -12 -4 17 -8 19 -27 13 -32Z" fill="#0c374a" opacity=".7" />
          <path d="M-9 -34L0 -55 11 -37 1 -42 -2 -32 -3 -42Z" fill="#f3e7be" />
        </g>
        <g id="cloud" stroke="#c0d8c8" strokeWidth="2" fill="none">
          <path d="M-66 1H5q20 0 18 -13t-18 -9q-5 -22 -26 -7q-14 -5 -17 12H-55M-41 -8h50q8 0 3 -5M-31 10h70m-40 8h56" />
        </g>
      </defs>
      <rect x="-560" y="-500" width="1120" height="1000" fill="url(#tides)" />
      <g filter="url(#etched)">
        {shores.map((d, i) => (
          <g key={i}>
            <path d={d} stroke="#5aaea7" strokeWidth="36" opacity=".18" />
            <path d={d} stroke="#82b8a1" strokeWidth="17" opacity=".32" />
            <path d={d} stroke="#b3d2ae" strokeWidth="3" fill="url(#stone)" />
            <path d={d} fill="none" stroke="#72b9a2" strokeWidth="14" opacity=".2" />
          </g>
        ))}
      </g>
      <rect x="-560" y="-500" width="1120" height="1000" fill="url(#survey)" />
      <g>
        {[
          [-458, -300, 6],
          [-371, -361, 6],
          [-412, -46, 6],
          [-328, 65, 6],
          [-235, -100, 4],
          [-44, -289, 3],
          [136, -326, 4],
          [283, -362, 5],
          [316, -13, 4],
          [392, 0, 2],
          [-413, 239, 5],
          [-286, 202, 4],
          [239, 227, 6],
          [350, 321, 4],
          [-68, 364, 4],
          [-18, 414, 5],
        ].map(([x, y, n], j) => (
          <g key={j} transform={'translate(' + x + ' ' + y + ')'}>
            {Array.from({ length: n }, (_, i) => (
              <use
                href="#rangePeak"
                key={i}
                transform={
                  'translate(' +
                  i * 23 +
                  ' ' +
                  Math.sin(i * 17 + j) * 16 +
                  ') scale(' +
                  (1 + Math.cos(i * 13 + j) * 0.5) +
                  ')'
                }
              />
            ))}
          </g>
        ))}
      </g>
      {paths.map((d) => (
        <path
          key={d}
          d={d}
          fill="none"
          stroke="#ffe0a2"
          strokeWidth="1.8"
          opacity=".76"
          strokeDasharray="5 7"
        />
      ))}
      {[
        [-422, -213],
        [36, -385],
        [439, -91],
        [33, 176],
        [-328, 294],
        [330, 36],
        [282, 400],
        [-136, 21],
      ].map(([x, y]) => (
        <use key={x} href="#cloud" x={x} y={y} opacity=".53" />
      ))}
      <g fill="#102535" stroke="#ffd28b" strokeWidth="1.9" strokeLinejoin="round">
        <Pagoda x={-305} y={-330} n={2} />
        <Pagoda x={-211} y={-330} n={2} />
        <Pagoda x={-258} y={-333} n={4} />
        <path d="M191 -317v-22h156v22h-64q-15 -32 -29 0Z" />
        <Pagoda x={218} y={-339} n={1} />
        <Pagoda x={320} y={-339} n={1} />
        <Pagoda x={269} y={-338} n={2} />
        <g transform="translate(38 309)" stroke="#8ffaea">
          {[42, 31, 20, 7].map((r) => (
            <circle key={r} r={r} />
          ))}
          <circle r="8" fill="#ff9967" />
          <path
            d="M-63 25L9 -4l-11 13m11 -13l-17 -2M-22 34l-41 6 13 -23 -25 -3"
            fill="none"
            stroke="#ffc180"
            strokeWidth="5"
          />
        </g>
      </g>
      <g transform="translate(-429 384)" stroke="#eed39d" strokeWidth="1.6" fill="none">
        <circle r="53" />
        <circle r="45" strokeDasharray="2 5" />
        {[0, 90, 180, 270].map((a) => (
          <path
            key={a}
            transform={'rotate(' + a + ')'}
            d="M0 0L-10 -10 0 -62 10 -10Z"
            fill={a ? '#30525b' : '#ffb068'}
          />
        ))}
        <text y="-72" textAnchor="middle" fill="#ffe1a0" fontSize="21">
          北
        </text>
      </g>
      <g fontSize="18" letterSpacing="12" fill="#badccd" opacity=".67" fontFamily="serif">
        <text x="-468" y="25">
          苍梧岭
        </text>
        <text x="322" y="212">
          镜湖
        </text>
        <text x="-148" y="-399">
          云津
        </text>
      </g>
    </svg>
  )
})
const position = (x: number, z: number, color: string): CSSProperties => ({
  left: 50 + x / 11.2 + '%',
  top: 50 + z / 10 + '%',
  color,
})
export function ScrollMap({
  where,
  agents,
  go,
  enter,
  focus,
}: {
  where: Flight | null
  agents: Agent[]
  go: (n: number) => void
  enter: (id: Realm) => void
  focus: string
}) {
  const x = where?.x || 0,
    z = where?.z || 0
  const active = [...realms, ...districts].find((d) => d.code === focus)
  return (
    <div className="scrollMap">
      <Terrain />
      {active && (
        <svg className="province routeInk" viewBox="-560 -500 1120 1000">
          <path
            d={
              'M' +
              x +
              ' ' +
              z +
              ' Q' +
              ((active.x + x) / 2 + 45) +
              ' ' +
              ((active.z + z) / 2 - 52) +
              ' ' +
              active.x +
              ' ' +
              active.z
            }
          />
        </svg>
      )}
      {agents.map((a, i) => {
        const d = locationOf(i, a.id)
        return <i key={a.id} style={position(d.x, d.z, suit(a.id, i))} />
      })}
      {districts.map((d, i) => (
        <button
          key={d.code}
          className="cityMark"
          data-lit={focus === d.code}
          onClick={() => go(i)}
          style={position(d.x, d.z, d.color)}
        >
          {d.name}
        </button>
      ))}
      {realms.map((d) => (
        <button
          key={d.code}
          data-lit={focus === d.code}
          className="cityMark capital"
          style={position(d.x, d.z, d.color)}
          onClick={() => enter(d.id)}
        >
          {d.name}
          <MoveUpRight size={13} />
        </button>
      ))}
      <span style={position(0, 0, '#fff2ce')} className="originMark">
        指挥甲板
      </span>
      <Navigation
        className="mapSelf"
        size={23}
        style={{
          ...position(x, z, '#fff'),
          transform:
            'translate(-50%,-50%) rotate(' + (-45 - ((where?.heading || 0) * 180) / Math.PI) + 'deg)',
        }}
        fill="#e67644"
      />
    </div>
  )
}
