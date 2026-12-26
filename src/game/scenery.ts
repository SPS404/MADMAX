import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Track } from './config'
import { createBystanders, type Puff } from './bystanders'

export const WL = -0.35, EDGE = 24, POOL_R = 7.5
type P = { x: number; y: number; z: number; dir: THREE.Vector3 }
export type Pool = { x: number; z: number }
const { sin, cos, PI, max, min } = Math
const V = THREE.Vector3, UP = new V(0, 1, 0)
let seed = 1
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const beside = (s: P, e: number) => ({ x: s.x - s.dir.z * e, z: s.z + s.dir.x * e })
export const poolsFor = (S: P[], water?: number): Pool[] => water ? [30, 90, 150, 215, 280, 345].map((i, k) => beside(S[i], k % 2 ? 22 : -22)) : []

/** Space colonisation: branches grow toward scattered attractors, radii follow the pipe model. */
function colonise(s: number, crown: () => THREE.Vector3, count: number, trunk: number, step: number, bias: THREE.Vector3) {
  seed = s
  const att = Array.from({ length: count }, crown), nodes = [{ p: new V(), parent: -1 }]
  for (let i = 1; i <= trunk; i++) nodes.push({ p: new V((rnd() - .5) * .3, i * step, (rnd() - .5) * .3), parent: i - 1 })
  for (let it = 0; it < 40 && att.length && nodes.length < 260; it++) {
    const pull = new Map<number, THREE.Vector3>()
    for (const a of att) {
      let best = -1, bd = (step * 9) ** 2
      nodes.forEach((n, i) => { const d = n.p.distanceToSquared(a); if (d < bd) { bd = d; best = i } })
      if (best >= 0) pull.set(best, (pull.get(best) ?? new V()).add(a.clone().sub(nodes[best].p).normalize()))
    }
    pull.forEach((d, i) => nodes.push({ p: d.normalize().add(bias).add(new V(rnd() - .5, rnd() - .5, rnd() - .5).multiplyScalar(.5)).normalize().multiplyScalar(step).add(nodes[i].p), parent: i }))
    for (let k = att.length - 1; k >= 0; k--) if (nodes.some(n => n.p.distanceTo(att[k]) < step * 1.8)) att.splice(k, 1)
  }
  const flow = nodes.map(() => 0), rad = nodes.map(() => .025)
  for (let i = nodes.length - 1; i > 0; i--) { rad[i] = max(.025, min(.45, flow[i] ** (1 / 2.3))); flow[nodes[i].parent] += rad[i] ** 2.3 }
  rad[0] = rad[1]
  const parts = nodes.slice(1).map((n, k) => {
    const a = nodes[n.parent].p, d = n.p.clone().sub(a), len = d.length()
    const g = new THREE.CylinderGeometry(rad[k + 1], rad[n.parent], len * 1.08, 3, 1, true)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()))
    return g.translate(a.x + d.x * len / 2, a.y + d.y * len / 2, a.z + d.z * len / 2)
  })
  const geo = mergeGeometries(parts); parts.forEach(g => g.dispose()); return geo
}
/** Bevelled structural box. */
function beam(w: number, h: number, d: number, x = 0, y = 0, z = 0, rz = 0) {
  const b = min(w, h, d) * .18, s = new THREE.Shape()
  s.moveTo(-w / 2 + b, -h / 2 + b); s.lineTo(w / 2 - b, -h / 2 + b); s.lineTo(w / 2 - b, h / 2 - b); s.lineTo(-w / 2 + b, h / 2 - b)
  return new THREE.ExtrudeGeometry(s, { depth: d - b * 2, bevelSize: b, bevelThickness: b, bevelSegments: 1 }).translate(0, 0, -d / 2 + b).rotateZ(rz).translate(x, y, z)
}
function canvas(draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = c.height = 128; draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t
}

export function createScenery(o: { world: THREE.Group; S: P[]; T: Track; pools: Pool[]; sunDir: THREE.Vector3; cars: { g: THREE.Object3D }[]; ground: (x: number, z: number) => number; puff: Puff }) {
  const { world, S, T, pools, ground } = o, N = S.length, owned: { dispose(): void }[] = []
  const own = <X extends { dispose(): void }>(x: X) => (owned.push(x), x)
  const time = { value: 0 }, night = { value: 0 }
  seed = 7
  const grime = own(canvas(g => { g.fillStyle = '#bbb'; g.fillRect(0, 0, 128, 128); for (let i = 0; i < 900; i++) { g.fillStyle = i % 3 ? '#0002' : '#fff3'; g.fillRect(rnd() * 128, rnd() * 128, 2, 2 + rnd() * 14) } }))
  const mat = (color: number, extra: THREE.MeshStandardMaterialParameters = {}) => own(new THREE.MeshStandardMaterial({ color, map: grime, roughnessMap: grime, bumpMap: grime, bumpScale: 1.5, ...extra }))
  const bark = mat(0x6b4a34), green = mat(0x6f7a3a), iron = mat(0x8a4c2c, { metalness: .45 }), cloth = mat(0xb0452a, { side: THREE.DoubleSide }), stone = mat(0x9a5a3c)
  const merge = (list: THREE.BufferGeometry[]) => { const flat = list.map(g => g.index ? g.toNonIndexed() : g), m = own(mergeGeometries(flat)); list.concat(flat).forEach(g => g.dispose()); return m }
  const d = new THREE.Object3D()
  function batch(geo: THREE.BufferGeometry, material: THREE.Material, n: number, set: (i: number) => void, shadow = true) {
    const m = new THREE.InstancedMesh(geo, material, n)
    for (let i = 0; i < n; i++) { d.position.set(0, 0, 0); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1); set(i); d.updateMatrix(); m.setMatrixAt(i, d.matrix) }
    m.castShadow = shadow; m.receiveShadow = true; world.add(m); owned.push(m); return m
  }
  /** Puts the dummy beside the track, on the ground. */
  const roadside = (idx: number, e: number) => { const s = S[idx % N], p = beside(s, e); d.position.set(p.x, ground(p.x, p.z), p.z); d.rotation.y = Math.atan2(s.dir.x, s.dir.z) }
  const side = (i: number) => i % 2 ? 1 : -1

  // soft contact darkening
  const blobTex = own(canvas(g => { const r = g.createRadialGradient(64, 64, 8, 64, 64, 64); r.addColorStop(0, '#000c'); r.addColorStop(1, '#0000'); g.fillStyle = r; g.fillRect(0, 0, 128, 128) }))
  const blobMat = own(new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }))
  const flat = own(new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2))
  const contacts: [number, number, number, number][] = []
  const contact = (r: number) => contacts.push([d.position.x, d.position.y, d.position.z, r])

  // trees, roots and shrubs
  const ball = (r: number, h: number, y: number) => () => { const a = rnd() * 6.28, q = Math.sqrt(rnd()) * r; return new V(cos(a) * q + .8, y + rnd() * h, sin(a) * q) }
  const tips = new THREE.PlaneGeometry(.5, .22)
  // alpha-cut leaf cards that glow when the sun is behind them
  const leafTex = own(canvas(g => { g.fillStyle = '#fff'; for (let i = 0; i < 46; i++) { g.save(); g.translate(14 + rnd() * 100, 14 + rnd() * 100); g.rotate(rnd() * 6); g.beginPath(); g.ellipse(0, 0, 12, 4.5, 0, 0, 7); g.fill(); g.restore() } }))
  const leaf = own(new THREE.MeshStandardMaterial({ color: 0x8a8a34, alphaMap: leafTex, alphaTest: .4, side: THREE.DoubleSide, roughness: .8 }))
  leaf.onBeforeCompile = s => { s.uniforms.sunW = { value: o.sunDir }; s.fragmentShader = 'uniform vec3 sunW;\n' + s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight+=vec3(.9,.62,.1)*(.12+pow(max(dot(-normalize(vViewPosition),normalize((viewMatrix*vec4(sunW,0.)).xyz)),0.),3.)*1.3);\n#include <opaque_fragment>') }
  leaf.customProgramCacheKey = () => 'leaf'
  const cards = (n: number, r: number, h: number, y: number, size: number) => merge(Array.from({ length: n }, () => { const a = rnd() * 6.28, q = Math.sqrt(rnd()) * r; return new THREE.PlaneGeometry(size, size).rotateX(rnd() * 3).rotateY(rnd() * 6).translate(cos(a) * q + (r > 2 ? .8 : 0), y + rnd() * h, sin(a) * q) }))
  const canopy = cards(46, 2.9, 2.6, 3.4, 1.1), scrub = cards(10, .7, .6, .4, .6)
  const leafy = (src: THREE.InstancedMesh, geo: THREE.BufferGeometry) => { const m = new THREE.InstancedMesh(geo, leaf, src.count); m.instanceMatrix.copy(src.instanceMatrix); m.castShadow = true; world.add(m); owned.push(m) }
  for (let v = 0; v < 3; v++) {
    const tree = own(colonise(11 + v * 97, ball(3.2, 3, 3), 80, 5, .5, new V(.18, .08, 0)))
    const trees = batch(tree, bark, 26, i => { const k = i * 13 + v * 5; roadside(k, side(k) * (EDGE + 2 + rnd() * 4)); d.position.y -= .3; d.rotation.y = rnd() * 6.28; d.scale.setScalar(.8 + rnd() * .7); contact(2.2) })
    leafy(trees, canopy)
    const root = own(colonise(31 + v * 53, ball(4, .15, 0), 70, 1, .4, new V(0, -.25, 0)))
    batch(root, bark, 18, i => { const k = i * 19 + v * 7; roadside(k, side(k) * (EDGE + 1 + rnd() * 2)); d.position.y += .08; d.rotation.y = rnd() * 6.28; d.scale.set(1, .45, 1) }, false)
  }
  const bush = own(colonise(5, ball(.9, .8, .2), 20, 1, .26, new V(0, .1, 0)))
  const bushes = batch(bush, T.water ? green : bark, 110, i => { roadside(i * 7 + 3, side(i) * (EDGE + .5 + rnd() * 5)); d.rotation.y = rnd() * 6.28; d.scale.setScalar(.6 + rnd()) }, false)
  if (pools.length) batch(tips, green, 420, i => { const p = pools[i % pools.length], a = rnd() * 6.28, r = POOL_R + rnd() * 2; d.position.set(p.x + cos(a) * r, max(WL, ground(p.x + cos(a) * r, p.z + sin(a) * r)) + .25, p.z + sin(a) * r); d.rotation.set((rnd() - .5) * .5, rnd() * 6, PI / 2 + (rnd() - .5) * .5); d.scale.set(1.5 + rnd() * 1.5, .5, 1) }, false)
  tips.dispose()
  leafy(bushes, scrub)
  if (pools.length) {
    // oasis palms: leaning trunk and drooping fronds
    const trunk = own(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new V(), new V(.3, 2, 0), new V(.9, 4, 0), new V(1.7, 5.6, 0)]), 12, .2, 6))
    const fronds = merge(Array.from({ length: 9 }, (_, i) => { const g = new THREE.PlaneGeometry(3.2, 1, 6, 1).translate(1.6, 0, 0).rotateX(-PI / 2), p = g.attributes.position; for (let k = 0; k < p.count; k++) p.setY(k, -(p.getX(k) ** 2) * .16); g.computeVertexNormals(); return g.rotateY(i * .7).translate(1.7, 5.6, 0) }))
    const palms = batch(trunk, bark, pools.length, i => { const x = pools[i].x + 6, z = pools[i].z + 4; d.position.set(x, ground(x, z), z); d.rotation.y = i * 2 })
    leafy(palms, fronds)
  }
  batch(own(new THREE.DodecahedronGeometry(.22)), stone, 800, i => { roadside(i * 3, side(i >> 1) * (14 + rnd() * 14)); d.position.x += rnd() - .5; d.rotation.set(rnd() * 3, rnd() * 3, 0); d.scale.setScalar(.3 + rnd()) }, false)

  // scaffold towers, market stalls, barriers on tight bends
  const tower = [0, 1, 2, 3].map(k => beam(.28, 7, .28, k & 1 ? 1.6 : -1.6, 3.5, k & 2 ? 1.6 : -1.6))
  for (const y of [2.6, 5, 7]) tower.push(beam(3.9, .24, 3.9, 0, y))
  for (const z of [-1.6, 1.6]) tower.push(beam(4, .14, .14, 0, 1.3, z, .65), beam(4, .14, .14, 0, 3.8, z, -.65))
  batch(merge(tower), iron, 12, i => { roadside(i * 33 + 17, side(i) * (EDGE + 2)); d.position.y -= .9; contact(3.6) })
  const stall = [beam(3.6, 1, 1.2, 0, .5), ...[-1.7, 1.7].map(x => beam(.16, 3, .16, x, 1.5, -.7)), beam(3.7, .12, .12, 0, 3, -.7)]
  batch(merge(stall), iron, 14, i => { roadside(i * 29 + 8, side(i) * (EDGE + 2.6)); d.rotation.y += side(i) * PI / 2; contact(2.8) })
  batch(own(new THREE.PlaneGeometry(4, 2).rotateX(-1.25).translate(0, 2.9, -.1)), cloth, 14, i => { roadside(i * 29 + 8, side(i) * (EDGE + 2.6)); d.rotation.y += side(i) * PI / 2 })
  const bends = S.map((s, i) => ({ i, turn: s.dir.x * S[(i + 8) % N].dir.z - s.dir.z * S[(i + 8) % N].dir.x })).filter(b => Math.abs(b.turn) > .2)
  batch(merge([beam(.7, .9, 3, 0, .45), beam(.9, .25, 3.1, 0, .1)]), iron, bends.length, i => roadside(bends[i].i, -Math.sign(bends[i].turn) * (EDGE + .9)))

  // lanterns: thin shells that glow from within and light up when backlit
  const lamp = own(new THREE.LatheGeometry([[.05, -.45], [.26, -.33], [.36, 0], [.26, .33], [.05, .45]].map(p => new THREE.Vector2(p[0], p[1])), 12))
  const paper = own(new THREE.MeshStandardMaterial({ color: 0xc9682a, emissive: 0xff8a2a, emissiveMap: grime, side: THREE.DoubleSide, roughness: .9 }))
  paper.onBeforeCompile = s => { s.uniforms.sunW = { value: o.sunDir }; s.fragmentShader = 'uniform vec3 sunW;\n' + s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight+=vec3(1.,.38,.08)*pow(max(dot(-normalize(vViewPosition),normalize((viewMatrix*vec4(sunW,0.)).xyz)),0.),3.);\n#include <opaque_fragment>') }
  const hung: THREE.Vector3[] = []
  for (let c = 0; c < 10; c++) {
    const s = S[(c * N / 10 + 2) % N], line: THREE.Vector3[] = []
    for (let k = 0; k <= 8; k++) { const p = beside(s, -13.5 + k * 3.375); line.push(new V(p.x, s.y + 7.4 - sin(k / 8 * PI) * 1.3, p.z)) }
    const rope = own(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 24, .04, 4)); world.add(new THREE.Mesh(rope, bark))
    for (const x of [-13.5, 13.5]) { const p = beside(s, x); world.add(new THREE.Mesh(own(beam(.3, 9, .3, p.x, s.y + 3, p.z)), iron)) }
    line.slice(1, -1).forEach(p => hung.push(p.clone().setY(p.y - .55)))
  }
  batch(merge([beam(.18, 3.4, .18, 0, 1.7), beam(.9, .12, .12, .35, 3.35)]), iron, 30, i => { roadside(i * 12 + 6, side(i) * (EDGE + .8)); contact(.9); const p = new V(.7, 2.8, 0).applyAxisAngle(UP, d.rotation.y).add(d.position); hung.push(p) })
  batch(lamp, paper, hung.length, i => d.position.copy(hung[i]), false)
  batch(flat, blobMat, contacts.length, i => { const c = contacts[i]; d.position.set(c[0], c[1] + .12, c[2]); d.scale.setScalar(c[3] * 2) }, false)

  // volumetric light: fading additive cards and cones
  const fade = own(canvas(g => { const v = g.createLinearGradient(0, 0, 0, 128); v.addColorStop(0, '#fff'); v.addColorStop(1, '#000'); g.fillStyle = v; g.fillRect(0, 0, 128, 128); g.globalCompositeOperation = 'multiply'; const h = g.createLinearGradient(0, 0, 128, 0); h.addColorStop(0, '#000'); h.addColorStop(.5, '#fff'); h.addColorStop(1, '#000'); g.fillStyle = h; g.fillRect(0, 0, 128, 128) }))
  const glow = (color: number) => own(new THREE.MeshBasicMaterial({ color, alphaMap: fade, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }))
  const shaftMat = glow(0xffc070), coneMat = glow(0xffa040), beamMat = glow(0xfff0c8)
  const shaftGeo = own(new THREE.PlaneGeometry(7, 46)), tilt = new THREE.Quaternion().setFromUnitVectors(UP, o.sunDir), spin = new THREE.Quaternion()
  const shafts = T.wall > 20 ? Array.from({ length: 14 }, (_, i) => { const m = new THREE.Mesh(shaftGeo, shaftMat), s = S[(i * 26 + 12) % N], p = beside(s, side(i) * 21); m.position.set(p.x, s.y + 16, p.z); world.add(m); return m }) : []
  const coneGeo = own(new THREE.ConeGeometry(1.6, 3.2, 12, 1, true).translate(0, -1.6, 0))
  batch(coneGeo, coneMat, hung.length, i => d.position.copy(hung[i]), false)
  const carBeam = own(new THREE.ConeGeometry(2.6, 16, 14, 1, true).translate(0, -8, 0).rotateX(-PI / 2 + .05).translate(0, 1, 2.4))
  const rigs = o.cars.map(() => { const g = new THREE.Group(), b = new THREE.Mesh(flat, blobMat), l = new THREE.Mesh(carBeam, beamMat); b.scale.set(3.6, 1, 5.8); b.position.y = .12; g.add(b, l); world.add(g); return { g, l } })

  // sunken gravel, boulders and koi: rippled and caustic-lit below the water line
  const submerged = (m: THREE.MeshStandardMaterial, fish: boolean) => {
    m.onBeforeCompile = s => {
      s.uniforms.t = time; s.uniforms.nt = night
      s.vertexShader = 'uniform float t;varying vec3 vW;\n' + s.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (fish ? 'transformed.x+=sin(position.z*4.+t*7.+instanceMatrix[3].x)*.16*(.6-position.z);' : ''))
        .replace('#include <project_vertex>', `vec4 q=modelMatrix*instanceMatrix*vec4(transformed,1.);float dp=max(0.,${WL}-q.y);vec3 e=normalize(cameraPosition-q.xyz);q.y+=dp*.25*(1.-e.y);q.xz+=dp*.14*vec2(sin(q.z*2.3+t*2.),cos(q.x*2.1+t*1.7));vW=q.xyz;vec4 mvPosition=viewMatrix*q;gl_Position=projectionMatrix*mvPosition;`)
      s.fragmentShader = 'uniform float t,nt;varying vec3 vW;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\nif(vW.y<${WL}){float c=pow(1.-abs(sin(vW.x*2.1+sin(vW.z+t))+sin(vW.z*2.4+sin(vW.x*1.6-t*1.3)))*.5,6.);totalEmissiveRadiance+=vec3(.5,.4,.2)*c*(1.-nt*.6);}`)
    }
    m.customProgramCacheKey = () => 'wet' + fish
    return m
  }
  let koi: THREE.InstancedMesh | null = null
  const KOI = 36
  if (pools.length) {
    batch(own(new THREE.DodecahedronGeometry(.45, 0)), submerged(mat(0x8f7a62), false), 420, i => { const p = pools[i % pools.length], a = rnd() * 6.28, r = Math.sqrt(rnd()) * POOL_R, x = p.x + cos(a) * r, z = p.z + sin(a) * r; d.position.set(x, ground(x, z), z); d.rotation.set(rnd(), rnd() * 6, 0); d.scale.set(.4 + rnd(), .3 + rnd() * .6, .4 + rnd()) }, false)
    const body = new THREE.SphereGeometry(.5, 10, 8).scale(.32, .28, 1.3), tail = new THREE.ConeGeometry(.22, .45, 4).scale(.15, 1, 1).rotateX(PI / 2).translate(0, 0, -.82)
    koi = batch(merge([body, tail]), submerged(own(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x661c00, roughness: .4 })), true), KOI, () => {}, false)
    for (let i = 0; i < KOI; i++) koi.setColorAt(i, new THREE.Color(i % 3 ? 0xff7a1c : 0xfff1e0))
    koi.frustumCulled = false
  }

  const s0 = S[0], gate = new THREE.Group(); gate.position.set(s0.x, s0.y, s0.z); gate.rotation.y = Math.atan2(s0.dir.x, s0.dir.z); world.add(gate)
  const check = own(canvas(g => { for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) { g.fillStyle = (x + y) % 2 ? '#111' : '#f5f0e0'; g.fillRect(x * 8, y * 8, 8, 8) } })); check.repeat.set(1, .25)
  const strip = new THREE.Mesh(own(new THREE.PlaneGeometry(25, 6).rotateX(-PI / 2)), own(new THREE.MeshStandardMaterial({ map: check, roughness: .7, polygonOffset: true, polygonOffsetFactor: -6 }))); strip.position.y = .16; gate.add(strip)
  const frame: THREE.BufferGeometry[] = []
  for (const x of [-14, 14]) { for (const z of [-1.2, 1.2]) frame.push(beam(.5, 12, .5, x, 6, z)); for (const y of [3, 6, 9]) frame.push(beam(.9, .3, 3, x, y, 0)) }
  for (const y of [9.4, 11.6]) frame.push(beam(28.5, .45, .6, 0, y, 0))
  for (let x = -12; x <= 12; x += 3) frame.push(beam(.18, 2.6, .18, x, 10.5, 0, x % 2 ? .8 : -.8))
  const scaffold = new THREE.Mesh(merge(frame), iron); scaffold.castShadow = true; gate.add(scaffold)
  const beacon = own(new THREE.MeshBasicMaterial({ color: 0xff5a10 })), bulb = own(new THREE.SphereGeometry(.45, 10, 8)), flag = own(new THREE.PlaneGeometry(2.2, 3.4))
  for (const x of [-14, -7, 0, 7, 14]) { const b = new THREE.Mesh(bulb, beacon); b.position.set(x, 12.3, 0); gate.add(b) }
  for (const x of [-9, 0, 9]) { const f = new THREE.Mesh(flag, paper); f.position.set(x, 7.6, 0); gate.add(f) }
  const performers = createBystanders(world, S, ground, o.puff)
  return {
    update(t: number, nightAmount: number, camera: THREE.Camera) {
      performers.update(t, camera)
      beacon.color.setRGB(3, sin(t * 7) > 0 ? 1.2 : .15, .05)
      time.value = t; night.value = nightAmount
      paper.emissiveIntensity = .3 + nightAmount * 2.1
      shaftMat.opacity = .11 * (1 - nightAmount); coneMat.opacity = .24 * nightAmount; beamMat.opacity = .2 * nightAmount
      for (const m of shafts) m.quaternion.copy(tilt).premultiply(spin.identity()).multiply(spin.setFromAxisAngle(UP, Math.atan2(camera.position.x - m.position.x, camera.position.z - m.position.z)))
      rigs.forEach((r, i) => { const c = o.cars[i].g; r.g.position.copy(c.position); r.g.quaternion.copy(c.quaternion); r.l.visible = nightAmount > .05 })
      if (koi) {
        for (let i = 0; i < KOI; i++) {
          const p = pools[i % pools.length], a = t * (.35 + (i % 5) * .06) * (i % 2 ? 1 : -1) + i * 1.7, r = 1.4 + (i % 4) * .7
          d.position.set(p.x + cos(a) * r, WL - .45 - (i % 3) * .15, p.z + sin(a) * r * .75); d.scale.setScalar(1.3 + (i % 3) * .25)
          d.rotation.set(0, Math.atan2(-sin(a) * (i % 2 ? 1 : -1), cos(a) * .75 * (i % 2 ? 1 : -1)), 0); d.updateMatrix(); koi.setMatrixAt(i, d.matrix)
        }
        koi.instanceMatrix.needsUpdate = true
      }
    },
    dispose() { performers.dispose(); owned.forEach(x => x.dispose()) },
  }
}
