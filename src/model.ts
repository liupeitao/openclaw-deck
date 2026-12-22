import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

type Parent = T.Object3D
export const tau = Math.PI * 2
export function mat(color: number, metalness = 0.48, roughness = 0.29) {
  return new T.MeshStandardMaterial({ color, metalness, roughness })
}
export function lit(color: number) {
  return new T.MeshBasicMaterial({ color })
}
export function mesh<G extends T.BufferGeometry>(
  parent: Parent,
  geo: G,
  material: T.Material,
  x = 0,
  y = 0,
  z = 0,
) {
  const m = new T.Mesh(geo, material)
  parent.add(m)
  m.position.set(x, y, z)
  return m
}
export function group(p: Parent, x = 0, y = 0, z = 0) {
  const g = new T.Group()
  p.add(g)
  g.position.set(x, y, z)
  return g
}
export function box(
  p: Parent,
  m: T.Material,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  r = 0,
) {
  return mesh(
    p,
    r ? new RoundedBoxGeometry(w, h, d, r < 0.06 ? 1 : 2, r) : new T.BoxGeometry(w, h, d),
    m,
    x,
    y,
    z,
  )
}
export function orb(p: Parent, m: T.Material, x: number, y: number, z: number, w: number, h = w, d = w) {
  const o = mesh(p, new T.SphereGeometry(1, 24, 16), m, x, y, z)
  o.scale.set(w, h, d)
  return o
}
export function disk(
  p: Parent,
  m: T.Material,
  r: number,
  h: number,
  x: number,
  y: number,
  z: number,
  n = 40,
) {
  return mesh(p, new T.CylinderGeometry(r, r, h, n), m, x, y, z)
}
export function wire(p: Parent, m: T.Material, points: number[][], radius: number) {
  return mesh(
    p,
    new T.TubeGeometry(
      new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x, y, z))),
      24,
      radius,
      10,
    ),
    m,
  )
}
export function batch(parent: T.Group) {
  const parts = new Map<T.Material, T.BufferGeometry[]>()
  parent.updateWorldMatrix(true, true)
  const inverse = parent.matrixWorld.clone().invert()
  const old: T.Mesh[] = []
  parent.traverse((node) => {
    if (!(node instanceof T.Mesh) || node.material.transparent) return
    const list = parts.get(node.material) || []
    const g = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry.clone()
    const matrix = new T.Matrix4().multiplyMatrices(inverse, node.matrixWorld)
    g.applyMatrix4(matrix)
    if (matrix.determinant() < 0) {
      for (const attr of Object.values(g.attributes) as T.BufferAttribute[]) {
        const arr = attr.array,
          n = attr.itemSize
        for (let i = 0; i < arr.length; i += n * 3)
          for (let k = 0; k < n; k++) {
            const a = i + k,
              b = a + n
            ;[arr[a], arr[b]] = [arr[b], arr[a]]
          }
      }
    }
    list.push(g)
    parts.set(node.material, list)
    old.push(node)
  })
  for (const [m, gs] of parts) {
    const geometry = mergeGeometries(gs)
    if (geometry) mesh(parent, geometry, m)
    gs.forEach((g) => g.dispose())
  }
  for (const item of old) {
    item.geometry.dispose()
    item.removeFromParent()
  }
}
export function canvasMap(w: number, h: number, fn: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  fn(canvas.getContext('2d')!)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  return map
}
export function studio(scene: T.Scene) {
  const tex = canvasMap(1024, 512, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 512)
    ;[
      [0, '#688afe'],
      [0.22, '#1c4780'],
      [0.45, '#3f6192'],
      [0.51, '#0c1827'],
      [0.7, '#16263d'],
      [1, '#5589bc'],
    ].forEach(([n, s]) => g.addColorStop(+n, s + ''))
    c.fillStyle = g
    c.fillRect(0, 0, 1024, 512)
    for (const [x, y, w, h, col] of [
      [325, 165, 65, 112, '#c7fcff'],
      [650, 190, 40, 80, '#ffd3c2'],
      [925, 110, 110, 44, '#ffffff'],
      [550, 66, 300, 85, '#ffffff'],
      [92, 236, 190, 45, '#72bfff'],
      [740, 240, 136, 18, '#c3eeff'],
    ] as const) {
      c.fillStyle = col
      c.fillRect(x, y, w, h)
    }
  })
  tex.mapping = T.EquirectangularReflectionMapping
  scene.environment = tex
  scene.environmentIntensity = 1.1
  scene.add(new T.HemisphereLight(0xfff0f3, 0x829aff, 1.0))
  function direct(color: number, x: number, y: number, z: number, str: number) {
    const light = new T.DirectionalLight(color, str)
    light.position.set(x, y, z)
    scene.add(light)
  }
  direct(0xffeee0, -4, 6, 4, 2.1)
  direct(0x55caff, 2, 4, -3, 3.9)
  direct(0xff5820, 5, 0, 1, 1.18)
  direct(0x0fc4ff, 0, -1, -1, 1.3)
  return tex
}

export function lights() {
  const texture = canvasMap(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, '#fff')
    g.addColorStop(0.08, '#ffffffb0')
    g.addColorStop(0.27, '#ffffff45')
    g.addColorStop(0.52, '#ffffff10')
    g.addColorStop(1, '#ffffff00')
    c.fillStyle = g
    c.fillRect(0, 0, 128, 128)
  })
  return (
    parent: Parent,
    color: number,
    x: number,
    y: number,
    z: number,
    size: number,
    height = size,
    opacity = 0.7,
  ) => {
    const sprite = new T.Sprite(
      new T.SpriteMaterial({
        map: texture,
        color,
        opacity,
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    )
    sprite.position.set(x, y, z)
    sprite.scale.set(size, height, 1)
    parent.add(sprite)
    return sprite
  }
}
export type Flare = ReturnType<typeof lights>
export function lobster(scene: T.Scene, glow: Flare) {
  const actor = group(scene, 0, 2.23)
  const body = group(actor)
  const red = mat(0xf62c08, 0.23, 0.21),
    shell = mat(0xff3110, 0.26, 0.23),
    crimson = mat(0x9c0d0a, 0.41, 0.26)
  const black = mat(0x090d14, 0.56, 0.27),
    silver = mat(0xb9c7d4, 0.82, 0.22),
    carbon = mat(0x212835, 0.68, 0.26)
  const visor = mat(0x020712, 0.35, 0.17)
  visor.envMapIntensity = 0.32
  const cyan = lit(0xa6ffff),
    blue = lit(0x00caff),
    amber = lit(0xffb779),
    white = lit(0xffede1)
  // Rear thruster cluster with an inset pressure gauge.
  for (const [m, r, z] of [
    [crimson, 0.391, -0.534],
    [carbon, 0.326, -0.593],
    [silver, 0.28, -0.626],
    [black, 0.248, -0.654],
    [blue, 0.186, -0.677],
    [cyan, 0.114, -0.695],
  ] as const) {
    disk(body, m, r, 0.066, 0, 0.129, z, 16).rotation.x = Math.PI * 0.5
  }
  for (const side of [-1, 1])
    for (let n = 0; n < 3; n++)
      box(body, n === 1 ? amber : carbon, 0.076, 0.036, 0.12, side * 0.457, 0.24 - n * 0.089, -0.509)
  glow(body, 0x27dbff, 0, 0.129, -0.76, 1.08)
  // Armoured carapace, inset faceplate and temple bearings
  box(body, red, 1.54, 1.2, 1.25, 0, 0.165, -0.015, 0.53)
  box(body, crimson, 1.443, 0.91, 0.94, 0, 0.1, 0.176, 0.43)
  box(body, carbon, 1.415, 0.857, 0.87, 0, 0.122, 0.233, 0.416)
  box(body, black, 1.376, 0.823, 0.835, 0, 0.116, 0.271, 0.402)
  box(body, visor, 1.341, 0.776, 0.79, 0, 0.126, 0.31, 0.376)
  for (const side of [-1, 1]) {
    for (const [m, r, w, x] of [
      [black, 0.267, 0.13, 0.742],
      [red, 0.227, 0.15, 0.777],
      [carbon, 0.13, 0.03, 0.852],
      [amber, 0.069, 0.02, 0.873],
    ] as const) {
      disk(body, m, r, w, x * side, 0.14, -0.066, 32).rotation.z = Math.PI / 2
    }
    const a = group(body)
    a.scale.x = side
    wire(
      a,
      black,
      [
        [0.28, 0.6, -0.14],
        [0.35, 0.86, -0.1],
        [0.548, 1.073, -0.077],
        [0.763, 1.116, -0.024],
      ],
      0.03,
    )
    disk(a, carbon, 0.104, 0.115, 0.314, 0.731, -0.14).rotation.z = -0.37
    disk(a, silver, 0.072, 0.036, 0.34, 0.798, -0.126).rotation.z = -0.37
    orb(a, shell, 0.777, 1.12, -0.023, 0.085)
    orb(a, amber, 0.79, 1.147, 0.022, 0.038)
    glow(a, 0xff3d12, 0.79, 1.14, 0.06, 0.47)
    // Paired gills
    for (let i = 0; i < 3; i++)
      box(a, crimson, 0.025, 0.112, 0.04, 0.47 + 0.048 * i, 0.515 - i * 0.043, 0.434, 0.009).rotation.z = 0.34
  }
  const eyes: T.Group[] = []
  for (const side of [-1, 1]) {
    const e = group(actor, 0.252 * side, 0.135, 0.708)
    e.rotation.y = 0.18 * side
    box(e, blue, 0.129, 0.295, 0.052, 0, 0, 0, 0.026)
    box(e, cyan, 0.099, 0.272, 0.05, 0, 0, 0.01, 0.024)
    glow(e, 0x00eaff, 0, 0, 0.025, 0.43, 0.66, 0.48)
    eyes.push(e)
    for (let i = 0; i < 2; i++)
      box(
        body,
        lit(0xfe5238),
        0.048,
        0.025,
        0.012,
        (0.39 + i * 0.06) * side,
        -0.04,
        0.664 - i * 0.026,
      ).rotation.y = 0.44 * side
  }
  // Thorax and engine
  orb(body, black, 0, -0.458, 0, 0.488, 0.328, 0.429)
  box(body, red, 0.735, 0.32, 0.74, 0, -0.481, 0.04, 0.157)
  box(body, carbon, 0.603, 0.28, 0.535, 0, -0.655, 0.04, 0.13)
  disk(body, silver, 0.222, 0.064, 0, -0.802, 0.02)
  disk(body, cyan, 0.177, 0.056, 0, -0.845, 0.02)
  for (const [m, r, z] of [
    [crimson, 0.18, 0.412],
    [silver, 0.126, 0.454],
    [black, 0.103, 0.477],
    [blue, 0.066, 0.505],
  ] as const)
    disk(body, m, r, 0.052, 0, -0.46, z, 6).rotation.x = Math.PI / 2
  glow(body, 0x13beff, 0, -0.456, 0.559, 0.43)
  const jets = [
    glow(body, 0x17caff, 0, -0.881, 0.02, 0.87, 0.61),
    glow(body, 0x07bcff, 0, -1.093, 0.02, 0.54, 1.03, 0.58),
  ]
  for (const side of [-1, 1]) {
    const a = group(body)
    a.scale.x = side
    for (let i = 0; i < 3; i++) {
      const leg = group(a, 0.36 + i * 0.048, -0.57 + i * 0.051, 0.194 - i * 0.227)
      leg.rotation.z = 0.29 + i * 0.32
      orb(leg, carbon, 0, 0, 0, 0.102)
      box(leg, crimson, 0.172, 0.31, 0.16, 0.069, -0.119, 0, 0.073).rotation.z = 0.42
      orb(leg, shell, 0.132, -0.279, 0, 0.084, 0.162, 0.083).rotation.z = 0.25
      orb(leg, black, 0.16, -0.411, 0.012, 0.048, 0.065, 0.044)
    }
  }
  batch(body)
  const claws: T.Group[] = []
  for (const side of [-1, 1]) {
    const arm = group(actor, side * 0.57, -0.286, 0.016)
    const a = group(arm)
    a.scale.x = side
    orb(a, carbon, 0.066, 0, 0, 0.186)
    wire(
      a,
      black,
      [
        [0, 0, 0],
        [0.28, -0.109, 0.089],
        [0.51, 0.053, 0.209],
      ],
      0.095,
    )
    box(a, red, 0.302, 0.219, 0.254, 0.258, -0.068, 0.106, 0.094).rotation.y = -0.423
    orb(a, silver, 0.463, 0.026, 0.186, 0.134)
    const hand = group(a, 0.582, 0.207, 0.257)
    hand.rotation.z = -0.18
    hand.rotation.y = -0.165
    // Curved opposing pincer blades
    function blade(outside: boolean) {
      const shape = new T.Shape()
      if (outside) {
        shape.moveTo(-0.12, -0.173)
        shape.bezierCurveTo(0.019, -0.344, 0.299, -0.189, 0.303, 0.122)
        shape.bezierCurveTo(0.324, 0.351, 0.206, 0.542, 0.045, 0.597)
        shape.bezierCurveTo(0.105, 0.448, 0.095, 0.27, 0.005, 0.158)
        shape.lineTo(-0.047, 0.204)
        shape.lineTo(-0.122, 0.095)
        shape.quadraticCurveTo(-0.235, 0.002, -0.12, -0.173)
      } else {
        shape.moveTo(-0.091, -0.097)
        shape.bezierCurveTo(-0.239, -0.083, -0.395, 0.153, -0.211, 0.396)
        shape.quadraticCurveTo(-0.207, 0.247, -0.113, 0.202)
        shape.lineTo(-0.13, 0.157)
        shape.quadraticCurveTo(0.071, 0.064, -0.091, -0.097)
      }
      const g = new T.ExtrudeGeometry(shape, {
        depth: 0.19,
        bevelThickness: 0.092,
        bevelSize: 0.046,
        bevelSegments: 6,
        curveSegments: 18,
      })
      mesh(hand, g, outside ? shell : red, 0, 0, outside ? -0.09 : -0.11)
    }
    blade(false)
    blade(true)
    for (const [m, r, z] of [
      [crimson, 0.126, 0.17],
      [carbon, 0.091, 0.2],
      [silver, 0.065, 0.218],
      [black, 0.032, 0.232],
    ] as const)
      disk(hand, m, r, 0.027, -0.04, -0.026, z, 24).rotation.x = Math.PI / 2
    for (let i = 0; i < 2; i++)
      box(hand, white, 0.093, 0.021, 0.012, 0.218, 0.088 + i * 0.051, 0.193).rotation.z = 0.32
    batch(arm)
    claws.push(arm)
  }
  return {
    actor,
    arms: claws,
    jets,
    animate(t: number, focus: number, mx: number, my: number, active: boolean) {
      for (const jet of jets) jet.visible = true
      actor.position.x = actor.position.z = 0
      actor.position.y = 2.208 + Math.sin(t * 1.95) * 0.061 + 0.11 * Math.sin(focus * Math.PI)
      actor.rotation.set(
        0.115 + 0.035 * Math.sin(t * 1.1) + my * 0.105 - 0.12 * Math.sin(focus * Math.PI),
        Math.sin(t * 0.73) * 0.125 + mx * 0.28 + focus * tau,
        Math.sin(t * 1.41) * 0.036,
      )
      const eye = 1 - 0.92 * Math.pow(Math.max(0, Math.cos(t * 1.52)), 260)
      eyes.forEach((e) => (e.scale.y = eye))
      claws.forEach((a, i) => {
        const s = i * 2 - 1
        a.rotation.z =
          s *
          (-0.08 +
            0.108 * Math.sin(t * 2.35 + i) +
            0.35 * Math.sin(focus * Math.PI) +
            (active ? 0.22 * Math.sin(t * 6) : 0))
        a.rotation.x = Math.sin(t * 1.72 + i) * 0.15
      })
    },
  }
}
