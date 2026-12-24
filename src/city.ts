import { realms } from './realms'
import { buildIslands } from './islands'
import { skyline } from './deck'
import * as T from 'three'
import { tau, mat, lit, mesh, group, box, disk, orb, batch, canvasMap, type Flare } from './model'
import { districts, gates } from './atlas'
const V = T.Vector3
function seedGen() {
  let state = 84352
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
}
// The facade is shaded in world units. The grid doesn't stretch on the tall towers.
function facade(tex: T.Texture, daylight: T.Vector4) {
  return new T.ShaderMaterial({
    uniforms: { tex: { value: tex }, daylight: { value: daylight } },
    vertexShader: `
    varying vec3 p;varying vec3 scale;varying vec3 norm;varying vec3 tint;varying float seed;varying float dist;varying vec3 direction;
    void main(){
      scale=vec3(instanceMatrix[0].x,instanceMatrix[1].y,instanceMatrix[2].z);
      p=(position+0.5)*scale;norm=normal;tint=instanceColor;
      vec4 world=instanceMatrix*vec4(position,1.);seed=instanceMatrix[3].x*0.537+instanceMatrix[3].z;
      direction=world.xyz-cameraPosition;dist=length(direction);
      gl_Position=projectionMatrix*viewMatrix*world;
    }`,
    fragmentShader: `
    varying vec3 p;varying vec3 scale;varying vec3 norm;varying vec3 tint;varying float seed;varying float dist;varying vec3 direction;
    ${skyline}
    float hash(vec2 p){vec3 a=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);}
    void main(){
      float x=abs(norm.x)>.5?p.z:p.x;float w=abs(norm.x)>.5?scale.z:scale.x;
      float y=p.y;float top=scale.y-y;
      float u=min(x,w-x);
      vec2 cell=vec2(x/1.26,y/1.8);
      vec2 f=fract(cell);float room=hash(floor(cell)+seed);
      float floorLit=hash(vec2(floor(cell.y),seed));
      vec3 dark=vec3(.0018,.005,.014)*(.8+room*.44+max(0.,norm.z)*.46);
      vec3 col=dark;
      if(abs(norm.y)>.5){
        vec2 rim=min(p.xz,scale.xz-p.xz);
        float b=min(rim.x,rim.y);
        col=vec3(.006,.013,.028)*(1.+.4*hash(floor(p.xz*1.6)));
        col+=tint*.45*(1.-smoothstep(.0,.13,abs(b-.54)));
      }else{
        float glass=step(.16,f.x)*step(f.x,.88)*step(.32,f.y)*step(f.y,.88)*step(1.,u);
        vec3 hue=mix(vec3(.085,.18,.36),vec3(.9,.55,.31),step(.94,room));
        float intensity=step(.89-floorLit*.13,room)*(.15+.65*floorLit)*smoothstep(0.,.26,1.-top/scale.y);
        float band=mod(top,14.);
        col+=glass*hue*(.014+intensity)*step(.88,band);
        col*=.55+.45*step(.22,mod(x,4.));
        float strip=(1.-smoothstep(.045,.15,abs(u-.48)))*step(top,scale.y*.71);
        strip+=1.-smoothstep(.06,.17,abs(top-.39));
        strip+=step(.65,floorLit)*(1.-smoothstep(.04,.12,abs(band-.4)));
        col+=tint*(strip*.86+.16*exp(-abs(u-.5)*2.)+.16*exp(-top*1.2));
        if(fract(seed)>.56&&top>3.&&top<22.&&x>1.3&&x<3.7){
          vec2 b=fract(vec2((x-1.3)/2.4,(top-3.)/2.5));
          float pixel=hash(floor(b*7.)+floor(top/2.5));
          col=tint*(.13+.92*step(.58,pixel)*step(.13,b.x)*step(.13,b.y)*step(b.x,.87)*step(b.y,.87));
        }
      }
      float sideLight=max(dot(norm,normalize(vec3(daylight.w,.56,-1.))),0.);
      col+=daylight.x*(vec3(.028,.062,.105)+vec3(.14,.20,.23)*sideLight);
      col+=daylight.y*(vec3(.023,.016,.06)+vec3(.23,.075,.04)*sideLight);
      col+=daylight.z*vec3(.035,.0,.08)*sideLight;
      col=mix(col,haze(),smoothstep(35.,440.,dist)*.92);
      if(dist>355.)col=mix(col,horizon(direction),smoothstep(355.,670.,dist));
      gl_FragColor=vec4(col,1.);
      #include <colorspace_fragment>
    }`,
  })
}
export function metropolis(scene: T.Scene, glow: Flare, tex: T.Texture, daylight: T.Vector4) {
  const rnd = seedGen(),
    steel = mat(0x243650, 0.78, 0.34),
    coal = mat(0x0b1629, 0.64, 0.39),
    light = lit(0x86eeff)
  const staticParts = group(scene),
    landmarks: T.Group[] = [],
    trains: T.Group[] = []
  const blocks: { x: number; y: number; z: number; w: number; h: number; d: number; color: string }[] = []
  const add = (x: number, y: number, z: number, w: number, h: number, d: number, color: string) =>
    blocks.push({ x, y, z, w, h, d, color })
  const river = -36
  for (let ix = -22; ix <= 22; ix++)
    for (let iz = -22; iz <= 22; iz++) {
      if (ix === 0 || iz === 0 || ix % 6 === 0 || iz % 6 === 0) continue
      const x = ix * 23 + (rnd() - 0.5) * 6,
        z = iz * 23 + (rnd() - 0.5) * 6
      if (
        [74, 179, 340].some((r) => Math.abs(Math.hypot(x, z) - r) < 11) ||
        Math.hypot(x, z) < 44 ||
        realms.some((q) => Math.hypot(q.x - x, q.z - z) < q.radius + 12) ||
        districts.some((q) => Math.hypot(q.x - x, q.z - z) < 64)
      )
        continue
      const closest = districts.reduce((p, q) =>
        Math.hypot(q.x - x, q.z - z) < Math.hypot(p.x - x, p.z - z) ? q : p,
      )
      const color = rnd() > 0.58 ? closest.color : rnd() < 0.6 ? '#2386e7' : '#665bd8'
      const w = 10 + rnd() * 8,
        d = 9 + rnd() * 9
      let y = -25 + rnd() ** 2 * 68 + rnd() * 15
      if (Math.abs(x) < 85 && z < 0) y = Math.min(y, Math.abs(x) * 0.25 - 9)
      if (Math.hypot(x, z) < 128) y = Math.min(y * 0.46, Math.abs(x) * 0.37 - 15)
      add(x, river - 2, z, w, y - river + 2, d, color)
      if (rnd() < 0.83) {
        const n = 1 + rnd() * 9
        add(x, y, z, w * 0.64, n, d * 0.68, color)
        if (rnd() < 0.45) add(x, y + n, z, 0.55, rnd() * 12 + 3, 0.55, color)
      }
    }
  for (let i = blocks.length - 1; i >= 0; i--) {
    const { x, z } = blocks[i]
    if (x > 23 && x < 121 && Math.abs(z) < 54) blocks.splice(i, 1)
  }
  // Buffer the visible horizon beyond the flight boundary with more distant towers.
  for (let i = 0; i < 1260; i++) {
    const a = tau * rnd(),
      r = 535 + 290 * rnd()
    const x = r * Math.sin(a),
      z = r * Math.cos(a)
    if (Math.max(Math.abs(x), Math.abs(z)) < 531) continue
    const h = 12 + rnd() ** 2 * 76
    add(x, river - 1, z, 12 + rnd() * 14, h, 11 + rnd() * 14, rnd() > 0.5 ? '#435ec1' : '#189ad4')
  }
  const towers = new T.InstancedMesh(new T.BoxGeometry(), facade(tex, daylight), blocks.length)
  const tmp = new T.Matrix4(),
    color = new T.Color()
  blocks.forEach(({ x, y, z, w, h, d, color: c }, i) => {
    towers.setMatrixAt(i, tmp.makeScale(w, h, d).setPosition(x, y + h / 2, z))
    towers.setColorAt(i, color.set(c))
  })
  scene.add(towers)
  // A navigable water grid between the skyscrapers.
  const water = new T.ShaderMaterial({
    uniforms: { clock: { value: 0 }, tex: { value: tex }, daylight: { value: daylight } },
    vertexShader: `varying vec3 v;void main(){v=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(v,1.);}`,
    fragmentShader: `varying vec3 v;uniform float clock;
    ${skyline}

    void main(){
      vec2 p=v.xz;
      float d=distance(v,cameraPosition);
      float q=sin(p.x*.62+sin(p.y*4.+clock))*.65+cos(p.y*6.4+p.x*2.7+clock*2.);
      float stripe=pow(abs(sin(p.x*.22+q*.17)),13.)*(.25+q*.2);
      vec3 col=vec3(.002,.011,.036)+mix(vec3(.025,.25,.6),vec3(.25,.05,.38),sin(p.y*.025)*.5+.5)*stripe;
      col+=daylight.x*vec3(.035,.16,.29)+daylight.y*vec3(.18,.046,.082);
      col+=daylight.z*vec3(.02,.0,.11);
      col=mix(col,haze(),smoothstep(20.,490.,d));
      col=mix(col,horizon(v-cameraPosition),smoothstep(355.,655.,d));
      gl_FragColor=vec4(col,1.);
      #include <colorspace_fragment>
    }`,
  })
  mesh(scene, new T.PlaneGeometry(2300, 2300), water, 0, river, 0).rotation.x = -Math.PI * 0.5

  // Air taxis keep to the channels between blocks. Each lane shares a draw call.
  const lanes = Array.from({ length: 290 }, (_, i) => {
    const cross = !!(i % 2),
      side = i % 4 < 2 ? 1 : -1,
      lane = (1 + Math.floor(rnd() * 3)) * (i % 8 >= 4 ? 1 : -1)
    return {
      cross,
      side,
      offset: lane * 138 + side * 2.7,
      y: 6 + rnd() * 23,
      progress: rnd() * 1000,
      speed: 14 + rnd() * 19,
    }
  })
  const traffic = new T.InstancedMesh(new T.BoxGeometry(), lit(0xffffff), lanes.length)
  const trails = new T.InstancedMesh(
    new T.BoxGeometry(),
    new T.MeshBasicMaterial({
      transparent: true,
      opacity: 0.27,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
    lanes.length,
  )
  for (const inst of [traffic, trails]) {
    inst.instanceMatrix.setUsage(T.DynamicDrawUsage)
    inst.frustumCulled = false
    scene.add(inst)
    inst.setColorAt(0, color)
    inst.instanceColor!.setUsage(T.DynamicDrawUsage)
  }
  const view = new T.Frustum(),
    projection = new T.Matrix4(),
    vehicle = new T.Sphere(new V(), 5)
  const carColors = [new T.Color(0xffae6f), new T.Color(0xcffaff)]
  const tailColors = [new T.Color(0xff4a18), new T.Color(0x1ac6ff)]
  const beacons = new T.BufferGeometry()
  const positions = blocks.filter((b) => b.w < 1).flatMap((b) => [b.x, b.y + b.h + 0.25, b.z])
  beacons.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  const pins = new T.Points(
    beacons,
    new T.PointsMaterial({
      color: 0xff4c25,
      transparent: true,
      size: 1.55,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  scene.add(pins)
  // Lit transit lines and moving convoys following concentric rails.
  const trainWindows = lit(0xff9f6b)
  for (const [i, r] of [74, 179, 340].entries()) {
    const y = [-14, -8, 3][i]
    for (const [m, rad, dy] of [
      [coal, 1.9, 0],
      [lit(i === 1 ? 0xff512d : 0x39cffd), 1.96, 0.21],
      [steel, 1.97, 0.41],
    ] as const) {
      mesh(staticParts, new T.TorusGeometry(r, rad, 6, 180), m, 0, y + dy).rotation.x = Math.PI / 2
    }
    for (let j = 0; j < 24; j++)
      disk(
        staticParts,
        coal,
        1.42,
        y - river,
        r * Math.cos((j * tau) / 24),
        (y + river) * 0.5,
        r * Math.sin((j * tau) / 24),
        8,
      )
    for (let t = 0; t < 4; t++) {
      const train = group(scene)
      train.userData = { angle: (t * tau) / 4, speed: (i === 0 ? -0.22 : 0.085) * (1 + t * 0.03) }
      for (let q = 0; q < 5; q++) {
        const car = group(train)
        car.rotation.y = (q * 4.3) / r
        box(car, steel, 4.12, 1.48, 1.42, 0, y + 2.94, r)
        for (const side of [-1, 1])
          box(car, i === 1 ? trainWindows : light, 3.54, 0.48, 0.056, 0, y + 3, r + 0.74 * side)
        if (!q || q === 4) glow(car, q ? 0x00dfff : 0xff511e, q ? 2.16 : -2.16, y + 3, r, 5, 2)
      }
      batch(train)
      trains.push(train)
    }
  }
  function hoop(p: T.Group, m: T.Material, r: number, thick: number, y: number, flat = false) {
    const ring = mesh(p, new T.TorusGeometry(r, thick, 6, 64), m, 0, y)
    if (flat) ring.rotation.x = Math.PI / 2
    return ring
  }
  // The central launch terminal and the flight gates.
  disk(staticParts, coal, 8, 35, 0, -18, 0, 12)
  const rims: T.MeshBasicMaterial[] = []
  for (const { x, y, z } of gates) {
    const gate = group(staticParts, x, y, z)
    const rim = lit(0x2cdfff)
    rims.push(rim)
    hoop(gate, steel, 10, 0.5, 0)
    hoop(gate, rim, 9.52, 0.11, 0)
    for (const sign of [-1, 1]) {
      box(gate, coal, 1.25, 4, 1.81, 10 * sign, 0, 0)
      box(gate, light, 0.36, 2, 1.85, 10 * sign, 0, 0)
      glow(gate, 0x1dccff, 10 * sign, 0, 1.1, 5, 4)
    }
  }
  const plates: T.Mesh[] = []
  for (const [i, d] of districts.entries()) {
    const pad = group(staticParts, d.x, d.y, d.z)
    const hue = lit(parseInt(d.color.slice(1), 16))
    disk(pad, coal, 37, 4, 0, -2, 0, 32)
    disk(pad, steel, 30, d.y + river * -1, 0, (river - d.y) * 0.5, 0, 10)
    for (let j = 0; j < 20; j++) {
      const edge = group(pad)
      edge.rotation.y = (j * tau) / 20
      box(edge, steel, 4.2, d.y + 34, 1.43, 0, (-d.y - 36) / 2, 30.23)
      box(edge, hue, 0.21, d.y + 24, 1.5, 0, (-d.y - 36) / 2, 30.3)
    }
    for (const y of [-3.6, -5.7, -9.6]) {
      hoop(pad, steel, 33, 0.52, y, true)
      hoop(pad, hue, 33, 0.19, y - 0.6, true)
    }
    hoop(pad, hue, 36, 0.19, 0.035, true)
    hoop(pad, hue, 30, 0.09, 0.04, true)
    for (let j = 0; j < 24; j++) {
      const branch = group(pad)
      branch.rotation.y = (j * tau) / 24
      box(branch, steel, 1.9, 0.26, 6, 0, 0.06, 33)
      box(branch, hue, 0.45, 0.28, 4, 0, 0.1, 33)
      if (j % 3 === 0) glow(branch, hue.color.getHex(), 0, 0.9, 35, 6, 2)
    }
    for (let k = 0; k < 32; k++) {
      const block = group(pad)
      block.rotation.y = (k * tau) / 32
      box(block, coal, 3.54, 0.135, 4.35, 0, 0.084, 25.9)
      for (let n = 0; n < 4; n++) box(block, n === 2 ? hue : steel, 2.83, 0.045, 0.18, 0, 0.16, 25 + 0.37 * n)
      box(block, hue, 0.077, 0.11, 11, 0, 0.056, 18)
    }
    for (const r of [12, 16, 24, 29, 33]) hoop(pad, r === 12 ? hue : coal, r, 0.11, 0.08, true)
    const spindle = group(scene, d.x, d.y + 10, d.z)
    landmarks.push(spindle)
    if (i === 0) {
      for (let j = 0; j < 3; j++) {
        const ring = hoop(spindle, j === 0 ? light : hue, 8 + j * 1.2, 0.23, 5)
        ring.rotation.y = (j * Math.PI) / 3
      }
      orb(spindle, hue, 0, 5, 0, 3.9)
    } else if (i === 1) {
      for (let n = 0; n < 12; n++) {
        const a = group(spindle)
        a.rotation.y = (n * tau) / 12
        box(a, steel, 2.4, 18, 3, 0, 4, 9).rotation.x = -0.25
        box(a, hue, 1, 16, 3.25, 0, 4, 9).rotation.x = -0.25
      }
      disk(spindle, hue, 4.8, 24, 0, 4, 0)
      for (let n = 0; n < 3; n++) hoop(spindle, light, 9 + n, 0.26, 13 + n * 2, true)
    } else if (i === 2) {
      const leaf = new T.IcosahedronGeometry(1, 1)
      for (let n = 0; n < 19; n++) {
        const a = group(pad)
        a.rotation.y = n * 2.399
        const r = 4 + rnd() * 14,
          h = 9 + rnd() * 13
        disk(a, coal, 0.37, h, 0, h / 2, r, 7)
        for (let j = 0; j < 8; j++) {
          const crown = mesh(
            a,
            leaf.clone(),
            j % 3 ? hue : lit(0x999cff),
            rnd() * 5 - 2.5,
            h + rnd() * 4,
            r + rnd() * 5 - 2.5,
          )
          crown.scale.set(2 + rnd() * 3, 1.6, 3)
        }
      }
      hoop(spindle, light, 22, 0.14, 18, true)
    } else if (i === 3) {
      const dome = mesh(
        spindle,
        new T.SphereGeometry(14, 32, 14, 0, tau, 0, Math.PI * 0.5),
        new T.MeshBasicMaterial({ wireframe: true, color: 0x4effd1 }),
        0,
        -9,
        0,
      )
      dome.rotation.y = 0.3
      for (let j = 0; j < 4; j++) hoop(spindle, hue, 15 - j * 2, 0.24, -8 + 3 * j, true)
    } else {
      disk(pad, steel, 5.6, 73, 0, 36, 0, 8)
      disk(pad, hue, 1.7, 99, 0, 49, 0, 8)
      for (let n = 0; n < 8; n++)
        hoop(spindle, n % 2 ? hue : steel, 8 + n, n % 2 ? 0.26 : 0.87, 10 + n * 4, true).rotation.y = n * 0.1
      hoop(spindle, light, 15, 0.29, 35).rotation.z = 0.34
    }
    glow(spindle, hue.color.getHex(), 0, 6, 0, 51, 51, 0.7)
    const label = canvasMap(1024, 176, (c) => {
      c.textAlign = 'center'
      c.font = 'bold 95px sans-serif'
      c.fillStyle = d.color
      c.shadowColor = d.color
      c.shadowBlur = 22
      c.fillText(d.code, 512, 110)
      c.fillRect(190, 145, 644, 3)
    })
    const plate = mesh(
      scene,
      new T.PlaneGeometry(27, 4.65),
      new T.MeshBasicMaterial({
        map: label,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
      d.x,
      d.y + (i === 4 ? 86 : 37),
      d.z,
    )
    plates.push(plate)
    batch(spindle)
  }
  const islands = buildIslands(scene)
  batch(staticParts)
  function collide(p: T.Vector3) {
    if ((p.x >= 52 && p.x <= 113 && Math.abs(p.z) < 41) || (p.x >= 11 && p.x <= 55 && Math.abs(p.z) < 5))
      p.y = Math.max(p.y, 0)
    for (const [x, z, height] of [
      [91, 0, 71],
      [87, -24, 44],
      [87, 24, 57],
    ]) {
      const dx = p.x - x,
        dz = p.z - z
      if (p.y < height && Math.abs(dx) < 11 && Math.abs(dz) < 11.6) {
        if (11 - Math.abs(dx) < 11.6 - Math.abs(dz)) p.x = x + 11 * Math.sign(dx || 1)
        else p.z = z + 11.6 * Math.sign(dz || 1)
      }
    }
    p.x = T.MathUtils.clamp(p.x, -480, 480)
    p.z = T.MathUtils.clamp(p.z, -480, 480)
    p.y = T.MathUtils.clamp(p.y, river + 2, 180)
    districts.forEach((d, i) => {
      const x = p.x - d.x,
        z = p.z - d.z,
        range = Math.hypot(x, z)
      if (range < 38) p.y = Math.max(p.y, d.y + 1.6)
      const core = [5, 11, 0, 14.4, 6.6][i]
      if (range < core && p.y < d.y + [23, 34, 0, 16, 101][i]) {
        p.x = d.x + (range ? x / range : 0) * core
        p.z = d.z + (range ? z / range : 1) * core
      }
    })
    islands.collide(p)
    const r = Math.hypot(p.x, p.z)
    if (r < 14) p.y = Math.max(p.y, 1.7)
    for (const [i, dist] of [74, 179, 340].entries()) {
      const y = [-14, -8, 3][i]
      if (Math.abs(r - dist) < 3 && Math.abs(p.y - y) < 4) p.y = y + 4.4
    }
    for (const b of blocks) {
      if (Math.abs(b.x - p.x) > 20 || Math.abs(b.z - p.z) > 20) continue
      if (p.y > b.y + b.h + 1 || p.y < b.y - 1) continue
      const dx = p.x - b.x,
        dz = p.z - b.z,
        ox = b.w / 2 + 1.3 - Math.abs(dx),
        oz = b.d / 2 + 1.3 - Math.abs(dz)
      if (ox > 0 && oz > 0) {
        if (ox < oz) p.x += Math.sign(dx || 1) * ox
        else p.z += Math.sign(dz || 1) * oz
      }
    }
  }
  function cameraClearance(origin: T.Vector3, desired: T.Vector3) {
    const delta = desired.clone().sub(origin)
    let limit = 1
    for (const b of blocks) {
      if (Math.abs(b.x - origin.x) > 38 || Math.abs(b.z - origin.z) > 38) continue
      const bounds = new T.Box3(
        new V(b.x - b.w * 0.5 - 0.24, b.y, b.z - b.d * 0.5 - 0.24),
        new V(b.x + b.w * 0.5 + 0.24, b.y + b.h + 0.24, b.z + b.d * 0.5 + 0.24),
      )
      const out = new T.Ray(origin, delta.clone().normalize()).intersectBox(bounds, new V())
      if (out) limit = Math.min(limit, Math.max(0.15, (out.distanceTo(origin) - 0.23) / delta.length()))
    }
    desired.copy(origin).addScaledVector(delta, limit)
  }
  return {
    collide,
    cameraClearance,
    animate(t: number, camera: T.Camera, nextGate = -1) {
      rims.forEach((rim, i) => rim.color.set(i < nextGate ? 0x37ff9e : i === nextGate ? 0xff9930 : 0x2cdfff))
      // Cull lanes outside the view. Fade distant trails into the fog while
      // preserving the vehicle lights and the absolute-time flight paths.
      view.setFromProjectionMatrix(
        projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      )
      traffic.count = trails.count = 0
      for (const { cross, side, offset, y, progress, speed } of lanes) {
        const x = side * (((progress + t * speed) % 1000) - 500)
        const center = vehicle.center.set(cross ? x : offset, y, cross ? offset : x)
        if (!view.intersectsSphere(vehicle)) continue
        const hue = side > 0 ? 1 : 0
        traffic.setColorAt(traffic.count, carColors[hue])
        traffic.setMatrixAt(
          traffic.count++,
          tmp.makeScale(cross ? 1.64 : 0.73, 0.48, cross ? 0.73 : 1.64).setPosition(center),
        )
        const dist = center.distanceToSquared(camera.position)
        if (dist >= 400 * 400) continue
        const tail = x - side * 2.27
        trails.setColorAt(
          trails.count,
          color.copy(tailColors[hue]).multiplyScalar(1 - T.MathUtils.smoothstep(dist, 300 * 300, 400 * 400)),
        )
        trails.setMatrixAt(
          trails.count++,
          tmp
            .makeScale(cross ? 3.1 : 0.32, 0.22, cross ? 0.32 : 3.1)
            .setPosition(cross ? tail : offset, y, cross ? offset : tail),
        )
      }
      for (const inst of [traffic, trails]) {
        inst.visible = inst.count > 0
        if (!inst.visible) continue
        for (const attr of [inst.instanceMatrix, inst.instanceColor!]) {
          attr.clearUpdateRanges()
          attr.addUpdateRange(0, inst.count * attr.itemSize)
          attr.needsUpdate = true
        }
      }
      pins.material.opacity = 0.62 + 0.36 * Math.sin(t * 2.73)
      for (const train of trains) train.rotation.y = train.userData.angle + t * train.userData.speed
      for (const obj of landmarks) obj.rotation.y = t * 0.27
      water.uniforms.clock.value = t
      islands.update(camera, t)
      plates.forEach((p) => p.quaternion.copy(camera.quaternion))
    },
  }
}
