import * as T from 'three'
import { tau, mat, lit, mesh, group, box, orb, disk, wire, batch, canvasMap, type Flare } from './model'
let seed = 71
function rnd() {
  seed = (seed * 16807) % 2147483647
  return seed / 2147483647
}
export function sky(scene: T.Scene) {
  const tex = new T.TextureLoader().load('/horizon.webp')
  tex.wrapS = T.MirroredRepeatWrapping
  tex.colorSpace = T.SRGBColorSpace
  const skyMat = new T.ShaderMaterial({
    uniforms: { tex: { value: tex } },
    side: T.BackSide,
    depthWrite: false,
    vertexShader: `varying vec3 dir;
      void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec3 dir;uniform sampler2D tex;
    void main(){
      vec3 v=normalize(dir);float x=atan(v.x,-v.z);float y=asin(v.y);
      vec2 uv=vec2(.5+x*0.63661977,.574+y*1.98);
      vec3 col=texture2D(tex,uv).rgb;
      col=mix(vec3(.001,.003,.014),col,smoothstep(.0,.22,uv.y)*(1.-smoothstep(.84,1.,uv.y)));
      gl_FragColor=vec4(col*vec3(.71,.73,.85),1.);
      #include <colorspace_fragment>
    }`,
  })
  const bg = mesh(scene, new T.SphereGeometry(130, 64, 32), skyMat)
  bg.renderOrder = -5
  return bg
}
function floorPaint() {
  const tex = canvasMap(1024, 1024, (c) => {
    c.fillStyle = '#212c3e'
    c.fillRect(0, 0, 1024, 1024)
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        c.save()
        c.translate(i * 256, j * 256)
        c.fillStyle = ['#354053', '#253042', '#323b4c'][Math.floor(rnd() * 3)]
        c.strokeStyle = '#0a111f'
        c.lineWidth = 7
        c.beginPath()
        c.roundRect(2, 2, 252, 252, 12)
        c.fill()
        c.stroke()
        c.strokeStyle = '#5e7185'
        c.lineWidth = 1
        c.strokeRect(7, 7, 242, 242)
        for (const x of [18, 238])
          for (const y of [18, 238]) {
            c.fillStyle = '#0e151f'
            c.fillRect(x - 4, y - 4, 9, 9)
          }
        if (i === 1 || j === 3) {
          c.fillStyle = '#081320'
          for (let l = 0; l < 12; l++) c.fillRect(54 + 12 * l, 24, 7, 35)
          c.fillStyle = '#889aae'
          c.fillRect(66, 219, 28, 5)
          for (let l = 0; l < 4; l++) c.fillRect(152 + 10 * l, 215, 5, 11)
        }
        c.restore()
      }
    for (let i = 0; i < 30000; i++) {
      c.fillStyle = i % 2 ? '#ffffff0d' : '#0000001e'
      c.fillRect(rnd() * 1024, rnd() * 1024, rnd() * 3, 1)
    }
  })
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.repeat.set(6, 6)
  tex.anisotropy = 8
  return tex
}
export function deck(scene: T.Scene, glow: Flare) {
  const base = group(scene)
  const slate = mat(0x142444, 0.47, 0.54),
    dark = mat(0x080f1c, 0.76, 0.35),
    steel = mat(0x2d4062, 0.51, 0.51)
  const white = lit(0xa6faff),
    cyan = lit(0x00c9ff),
    cobalt = lit(0x1265ab),
    red = lit(0xff3d1a),
    orange = lit(0xff9960),
    stencil = lit(0x8195a8)
  for (const m of [slate, dark, steel]) {
    m.envMapIntensity = 0.27
  }
  const floor = new T.MeshStandardMaterial({
    map: floorPaint(),
    metalness: 0.2,
    roughness: 0.65,
    envMapIntensity: 0.12,
    color: 0x566082,
  })
  disk(base, dark, 14, 0.32, 0, -0.54, 0, 40)
  mesh(base, new T.CircleGeometry(14, 80), floor, 0, -0.37).rotation.x = -Math.PI * 0.5
  function arc(p: T.Group, m: T.Material, r: number, w: number, y: number, n = 1, span = 1, start = 0) {
    for (let i = 0; i < n; i++) {
      const g = new T.RingGeometry(
        r - w,
        r,
        Math.max(3, Math.floor(160 / n)),
        1,
        ((i + start) * tau) / n,
        (span * tau) / n,
      )
      mesh(p, g, m, 0, y, 0).rotation.x = -Math.PI / 2
    }
  }
  function round(p: T.Group, n: number, r: number, fn: (it: T.Group, i: number) => void) {
    for (let i = 0; i < n; i++) {
      const f = group(p)
      f.rotation.y = (i * tau) / n
      const it = group(f, 0, 0, r)
      fn(it, i)
    }
  }
  // Armoured concentric landing bay
  disk(base, dark, 3.37, 0.17, 0, -0.296, 0, 32)
  disk(base, steel, 3.13, 0.19, 0, -0.18, 0, 40)
  disk(base, dark, 2.994, 0.23, 0, -0.079, 0, 64)
  disk(base, slate, 2.87, 0.125, 0, 0.026, 0)
  disk(base, steel, 2.46, 0.08, 0, 0.083, 0)
  disk(base, dark, 2.31, 0.1, 0, 0.102, 0)
  disk(base, slate, 2.16, 0.045, 0, 0.148, 0)
  disk(base, dark, 1.9, 0.03, 0, 0.176, 0)
  arc(base, cyan, 2.98, 0.04, 0.04)
  arc(base, steel, 2.83, 0.24, 0.091, 24, 0.92, 0.043)
  arc(base, white, 2.535, 0.039, 0.096, 6, 0.83, 0.08)
  arc(base, cyan, 2.478, 0.018, 0.102)
  arc(base, slate, 2.418, 0.085, 0.13, 48, 0.85)
  arc(base, cobalt, 2.272, 0.045, 0.155)
  arc(base, white, 2.215, 0.034, 0.163, 12, 0.77)
  arc(base, dark, 2.09, 0.077, 0.179)
  arc(base, steel, 1.915, 0.107, 0.194, 16, 0.91)
  arc(base, cyan, 1.76, 0.013, 0.199)
  arc(base, cobalt, 1.58, 0.009, 0.202)
  arc(base, slate, 1.52, 0.62, 0.203, 12, 0.984)
  arc(base, cyan, 1.0, 0.019, 0.213)
  arc(base, white, 0.937, 0.016, 0.214, 9, 0.89)
  arc(base, cobalt, 0.885, 0.11, 0.211, 48, 0.8)
  arc(base, cyan, 0.67, 0.015, 0.21)
  const spinning = group(scene)
  arc(spinning, cyan, 1.703, 0.036, 0.204, 3, 0.43)
  arc(spinning, white, 1.4, 0.021, 0.212, 4, 0.09)
  arc(spinning, cobalt, 1.28, 0.026, 0.214, 32, 0.39)
  round(base, 120, 2.025, (it, i) =>
    box(it, i % 5 ? stencil : white, 0.014, 0.006, i % 5 ? 0.046 : 0.085, 0, 0.185, 0),
  )
  round(base, 32, 2.987, (it, i) => {
    box(it, slate, 0.513, 0.253, 0.335, 0, -0.088, 0, 0.026)
    box(it, dark, 0.433, 0.12, 0.028, 0, -0.075, 0.166)
    box(it, i % 4 ? cyan : orange, 0.363, 0.04, 0.035, 0, -0.064, 0.166)
    box(it, i % 4 ? slate : red, 0.359, 0.018, 0.076, 0, 0.041, 0)
    if (i % 4 === 0) glow(it, 0xff540f, 0, -0.058, 0.214, 0.79, 0.23)
  })
  round(base, 12, 2.695, (it, i) => {
    box(it, dark, 0.25, 0.04, 0.19, 0, 0.099, 0)
    box(it, i % 3 ? cyan : orange, 0.165, 0.045, 0.039, 0, 0.102, 0)
    for (let j = 0; j < 4; j++)
      box(it, stencil, 0.022, 0.005, 0.111, 0.251 + j * 0.044, 0.102, 0).rotation.y = -0.23
  })
  // Light strips reflected on the metal deck.
  const pools = canvasMap(512, 512, (c) => {
    let g = c.createRadialGradient(256, 256, 39, 256, 256, 256)
    g.addColorStop(0, '#00000000')
    g.addColorStop(0.58, '#000d2600')
    g.addColorStop(0.65, '#031e6240')
    g.addColorStop(0.69, '#00aaff75')
    g.addColorStop(0.72, '#048aff33')
    g.addColorStop(1, '#042cff00')
    c.fillStyle = g
    c.fillRect(0, 0, 512, 512)
  })
  mesh(
    base,
    new T.PlaneGeometry(10.3, 10.3),
    new T.MeshBasicMaterial({
      map: pools,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
    0,
    -0.309,
    0,
  ).rotation.x = -Math.PI * 0.5
  const strip = canvasMap(256, 256, (c) => {
    for (let i = 0; i < 490; i++) {
      const x = rnd() ** 2 * 64,
        y = rnd() * 238
      c.fillStyle = 'rgba(20,132,255,' + 0.34 * (1 - x / 64) * (1 - y / 256) + ')'
      c.fillRect(128 - x, y, x * 2, 2 + rnd() * 3)
    }
  })
  const reflections = new T.MeshBasicMaterial({
    map: strip,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
  })
  round(base, 24, 11.31, (it, i) => {
    const refl = mesh(it, new T.PlaneGeometry(3, 3.8), reflections, 0, -0.315, 0)
    refl.rotation.x = -Math.PI * 0.5
    refl.rotation.z = Math.PI
    glow(it, i % 3 === 0 ? 0xff4928 : 0x00caff, 0, -0.001, 1.417, 2.72, 0.53, 0.74)
  })
  // Flush deck service tracks
  for (const [radius, color] of [
    [3.48, steel],
    [3.77, cobalt],
    [4.61, dark],
    [6.71, steel],
    [8.95, cyan],
    [12.32, cobalt],
  ] as const)
    arc(base, color, radius, 0.038, -0.362, 16, 0.95)
  round(base, 16, 8, (it, i) => {
    box(it, dark, 0.424, 0.04, 8, 0, -0.355, 0)
    box(it, steel, 0.033, 0.05, 8, 0.21, -0.343, 0)
    box(it, i % 2 ? cobalt : cyan, 0.034, 0.046, 8, -0.165, -0.342, 0)
    for (let j = 0; j < 18; j++) box(it, steel, 0.21, 0.036, 0.32, 0.021, -0.327, j * 0.443 - 3.78)
    for (let j = 0; j < 5; j++) box(it, stencil, 0.059, 0.02, 0.28, 0.451, -0.366, j * 0.44 - 2.85)
    if (i % 2) box(it, red, 0.062, 0.03, 1.65, -0.31, -0.34, -2.671)
  })
  // Perimeter lights and safety rail
  round(base, 48, 13.13, (it, i) => {
    box(it, slate, 1.8, 0.43, 0.65, 0, -0.209, 0)
    box(it, dark, 0.14, 1.22, 0.16, 0, 0.435, 0)
    box(it, steel, 1.804, 0.073, 0.12, 0, 1.019, -0.044)
    box(it, slate, 1.79, 0.047, 0.086, 0, 0.581, -0.04)
    box(it, i % 4 ? cyan : orange, 1.13, 0.046, 0.734, 0, -0.094, 0)
    if (i % 4 === 0) {
      box(it, steel, 0.223, 1.45, 0.284, 0, 0.44, 0)
      box(it, red, 0.161, 0.123, 0.307, 0, 1.09, 0)
      glow(it, 0xff3611, 0, 1.136, -0.17, 0.85)
    }
  })
  round(base, 8, 10.26, (it, i) => {
    if (i % 2 === 0) return
    box(it, dark, 2.3, 0.64, 1.48, 0, 0, 0, 0.066)
    box(it, steel, 2.06, 0.186, 1.29, 0, 0.36, 0, 0.032)
    box(it, slate, 1.73, 1.25, 1.04, 0, 1.01, 0, 0.052)
    for (let j = 0; j < 7; j++)
      box(it, j === 1 ? cyan : dark, 1.48, 0.058, 0.068, 0, 0.65 + 0.116 * j, -0.526)
    box(it, red, 0.64, 0.141, 0.46, 0.412, 1.638, 0)
    for (let j = 0; j < 3; j++)
      wire(
        it,
        dark,
        [
          [j * 0.1, 1.13, 0.42],
          [0.6, 1.33, 0.75],
          [0.79 + j * 0.12, 0.52, 1.17],
          [0.4, 0.21, 1.87],
        ],
        0.049,
      )
  })
  for (const r of [2.51, 2.2, 1.65]) {
    round(base, 10, r, (it) => glow(it, 0x039dff, 0, 0.188, 0, 1.59, 0.396, 0.32))
  }
  const pad = canvasMap(256, 256, (c) => {
    const g = c.createRadialGradient(128, 128, 0, 128, 128, 128)
    g.addColorStop(0, '#e0ffff')
    g.addColorStop(0.16, '#00cbff')
    g.addColorStop(0.56, '#006bff57')
    g.addColorStop(1, '#00bfff00')
    c.fillStyle = g
    c.fillRect(0, 0, 256, 256)
  })
  mesh(
    base,
    new T.PlaneGeometry(5, 5),
    new T.MeshBasicMaterial({
      map: pad,
      blending: T.AdditiveBlending,
      transparent: true,
      opacity: 0.83,
      depthWrite: false,
    }),
    0,
    0.229,
  ).rotation.x = -Math.PI / 2
  glow(base, 0x00dfff, 0, 0.32, 0, 4.2, 0.83, 0.97)
  glow(base, 0x23dbff, 0, 0.65, 0, 1.07, 1.67, 0.51)
  const cone = mesh(
    base,
    new T.CylinderGeometry(1.48, 0.51, 1.51, 64, 1, true),
    new T.ShaderMaterial({
      vertexShader:
        'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:
        'varying vec2 v;void main(){gl_FragColor=vec4(.015,.64,1.,(.135+.06*cos(v.x*942.))*(1.-v.y)*(1.-v.y));}',
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
    0,
    0.986,
  )
  cone.renderOrder = 1
  base.scale.set(0.86, 1, 0.86)
  spinning.scale.set(0.86, 1, 0.86)
  batch(base)
  batch(spinning)
  return (t: number) => {
    spinning.rotation.y = t * 0.21
  }
}

export function traffic(scene: T.Scene, glow: Flare) {
  const things = group(scene)
  const building = mat(0x0c1932, 0.58, 0.51),
    glass = lit(0x102e5c),
    sign = lit(0x22bdef),
    white = lit(0xcbefff),
    red = lit(0xff421e)
  const facade = canvasMap(1024, 1024, (c) => {
    c.fillStyle = '#061127'
    c.fillRect(0, 0, 1024, 1024)
    for (let i = 0; i < 8; i++) {
      const left = i * 128
      for (let f = 0; f < 90; f++) {
        const y = f * 12
        c.fillStyle = rnd() > 0.2 ? '#0c1a34' : '#11213f'
        c.fillRect(left, y, 127, 11)
        const b = rnd()
        for (let j = 0; j < 20; j++) {
          c.fillStyle = b > 0.8 ? '#133e6b' : '#071225'
          if (rnd() > (b > 0.75 ? 0.6 : 0.9))
            c.fillStyle = ['#316a9e', '#64bbee', '#3c88ad', '#1c3761', '#ff7555'][Math.floor(rnd() * 4.1)]
          c.fillRect(left + j * 6 + 5, y + 2, 4, 4)
        }
      }
      for (let k = 0; k < 4; k++) {
        const x = left + k * 32
        c.fillStyle = '#142949'
        c.fillRect(x, 0, 4, 1024)
        c.fillStyle = '#061029'
        c.fillRect(x + 4, 0, 2, 1024)
      }
      c.fillStyle = '#36c8ff'
      c.fillRect(left + 121, 4, 2, 60 + rnd() * 175)
      c.fillStyle = '#050f1e'
      c.fillRect(left + 10, 52, 5, 170)
      for (let j = 0; j < 4; j++) {
        const y = Math.floor(rnd() * 21) * 36
        c.fillStyle = '#070e21'
        c.fillRect(left, y, 128, 24)
        c.fillStyle = ['#1786ed', '#ff422f', '#ab68fe', '#74d5ff'][Math.floor(rnd() * 4)]
        c.fillRect(left, y + 6, 127, 2)
        c.fillRect(left + 6, y + 11, 92, 1)
      }
      c.fillStyle = '#0e1b31'
      c.fillRect(left, 0, 128, 16)
    }
  })
  facade.anisotropy = 4
  const windows = new T.MeshBasicMaterial({ map: facade, color: 0xbbc5e0 })
  const cars: T.Group[] = []
  for (let i = 0; i < 64; i++) {
    const a = group(things)
    a.rotation.y = (i * tau) / 64
    const radius = 27 + rnd() * 40,
      h = rnd() * 16 - 5
    const it = group(a, 0, 0, -radius)
    if (i <= 7 || i >= 57) continue
    const tower = box(it, windows, 4, 36, 4, 0, h - 18, 0)
    const uv = tower.geometry.getAttribute('uv')
    for (let p = 0; p < uv.count; p++) uv.setX(p, (uv.getX(p) + (i % 8)) * 0.125)
    for (let n = 0; n < 3; n++)
      box(it, building, 0.2, 0.3 + rnd() * 0.6, 0.22, 1.48 - n * 0.53, h + 0.19, 1.59)
    for (const x of [-1.97, 1.97]) {
      box(it, glass, 0.16, 5, 0.2, x, h - 2.1, 1.99)
      box(it, sign, 0.031, 3.8, 0.22, x, h - 1.6, 2.01)
      glow(it, 0x098ae8, x, h - 1.4, 2.17, 1.55, 7, 0.38)
    }
    box(it, glass, 3.812, 1.45, 3.6, 0, h + 0.16, 0)
    box(it, building, 2.91, 2.64, 2.35, 0.351, h, 0)
    box(it, building, 0.101, 4, 0.101, 0.71, h + 2.01, 0)
    for (let j = 0; j < 4; j++) {
      box(it, rnd() < 0.42 ? glass : sign, rnd() * 2.9, 0.05, 0.058, 0, h - j * 0.611, 2)
      if (j % 4 === 1) box(it, sign, 0.031, 3, 0.1, 1.813, h - j * 0.611, 1.99)
    }
    orb(it, red, 0.71, h + 4.1, 0, 0.085)
    glow(it, 0xff3f11, 0.71, h + 4.1, 0.08, 1.56)
  }
  batch(things)
  for (let i = 0; i < 20; i++) {
    const a = group(scene)
    const car = group(a, 0, 0, -(18 + rnd() * 35))
    const direction = i % 2 === 0 ? 1 : -1
    car.rotation.y = direction < 0 ? Math.PI : 0
    car.position.y = -1 + rnd() * 7
    a.userData.speed = (rnd() * 0.102 + 0.025) * direction
    box(car, building, 0.66, 0.145, 0.35, 0, 0, 0)
    box(car, i % 3 ? white : red, 0.235, 0.093, 0.37, -0.27, 0, 0)
    box(car, red, 0.086, 0.091, 0.368, 0.34, 0, 0)
    glow(car, 0x17aaff, -0.32, 0, 0, 2.5, 0.36)
    glow(car, 0xff3411, 0.38, 0, 0, 1.16, 0.33)
    cars.push(a)
  }
  const count = 380,
    coords = new Float32Array(count * 3),
    size = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const a = rnd() * tau,
      r = i < 150 ? rnd() * 1.62 + 0.23 : rnd() * 11 + 2.6
    coords.set([Math.sin(a) * r, rnd() * 4, Math.cos(a) * r], i * 3)
    size[i] = rnd() * 0.022 + 0.006
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(coords, 3))
  geo.setAttribute('radius', new T.BufferAttribute(size, 1))
  const motes = meshPoints()
  function meshPoints() {
    const m = new T.ShaderMaterial({
      uniforms: { time: { value: 0 } },
      vertexShader: `attribute float radius;uniform float time;varying float alpha;
      void main(){vec3 p=position;p.y=mod(p.y+time*(.21+radius*8.),4.);alpha=(1.-p.y*.235)*.85;
      vec4 view=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*view;gl_PointSize=clamp(radius*1510./(-view.z),1.,5.);}`,
      fragmentShader:
        'varying float alpha;void main(){gl_FragColor=vec4(.21,.88,1.,alpha*smoothstep(0.,.44,.5-distance(gl_PointCoord,vec2(.5))));}',
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    })
    const points = new T.Points(geo, m)
    scene.add(points)
    return points
  }
  return (t: number) => {
    cars.forEach((car, i) => {
      car.rotation.y = i * 2.39 + t * car.userData.speed
    })
    motes.material.uniforms.time.value = t
    motes.rotation.y = t * 0.11
  }
}
