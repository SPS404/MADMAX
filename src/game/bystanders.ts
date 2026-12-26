import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

type P = { x: number; y: number; z: number; dir: THREE.Vector3 }
export type Puff = (x: number, y: number, z: number, r: number, g: number, b: number, up?: number, spread?: number) => void
const { sin, cos, PI, abs, random } = Math
type Kind = 'drummer' | 'breather' | 'stilts' | 'pole' | 'poi' | 'welder' | 'cheer' | 'flare' | 'chain'
const KINDS: Kind[] = ['drummer', 'breather', 'stilts', 'pole', 'poi', 'welder', 'cheer', 'flare', 'chain']

/** Seven kinds of roadside performer, built from merged vertex-coloured parts. */
export function createBystanders(world: THREE.Group, S: P[], ground: (x: number, z: number) => number, puff: Puff) {
  const owned: { dispose(): void }[] = []
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 })
  const fire = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.2, .15) })
  owned.push(mat, fire)
  mat.userData.raider = true
  type Part = [THREE.BufferGeometry, number, number, number, number, number?, number?]
  const mesh = (parts: Part[], parent: THREE.Object3D, material: THREE.Material = mat) => {
    const list = parts.map(([g, hex, x, y, z, rx = 0, rz = 0]) => {
      const q = g.index ? g.toNonIndexed() : g.clone(), c = new THREE.Color(hex)
      q.rotateX(rx).rotateZ(rz).translate(x, y, z); g.dispose()
      const n = q.attributes.position.count, col = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) c.toArray(col, i * 3)
      q.setAttribute('color', new THREE.BufferAttribute(col, 3)); return q
    })
    const geo = mergeGeometries(list); list.forEach(g => g.dispose()); owned.push(geo)
    const m = new THREE.Mesh(geo, material); parent.add(m); return m
  }
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d)
  const tube = (a: number, b: number, h: number) => new THREE.CylinderGeometry(a, b, h, 8)
  const orb = (r: number) => new THREE.SphereGeometry(r, 10, 8)
  const cone = (r: number, h: number) => new THREE.ConeGeometry(r, h, 8)
  const CLOTH = [0x8c2f1f, 0x2f5d62, 0xc58a2a, 0x5b4a6e, 0x4f6b34, 0x222222, 0xb9a98a]
  const SKIN = [0xc68a62, 0x8d5a3b, 0xe0ac85, 0x6b4230]

  const people = Array.from({ length: 36 }, (_, i) => {
    const kind = KINDS[i % 9], cloth = CLOTH[(i * 3) % 7], skin = SKIN[i % 4]
    const s = S[(i * 11 + 22) % S.length], e = (i % 2 ? 1 : -1) * (24.7 + (i % 3) * .3)
    const root = new THREE.Group(), body = new THREE.Group()
    const x = s.x - s.dir.z * e, z = s.z + s.dir.x * e
    root.position.set(x, ground(x, z) - .15, z); root.scale.setScalar(1.3); root.rotation.y = Math.atan2(s.x - x, s.z - z); root.add(body); world.add(root)
    const lift = kind === 'stilts' ? 2.2 : kind === 'drummer' ? .9 : kind === 'pole' ? 4.6 : 0
    const parts: Part[] = [
      [tube(.3, .22, .8), cloth, 0, 1.35, 0], [orb(.24), skin, 0, 2.02, 0], [box(.3, .1, .08), 0x111111, 0, 2.05, .22],
      [tube(.11, .09, .95), 0x2b211c, -.17, .48, 0], [tube(.11, .09, .95), 0x2b211c, .17, .48, 0], [box(.7, .14, .3), 0x4a3426, 0, 1.68, 0],
    ]
    if (i % 4 === 0) for (let k = -2; k <= 2; k++) parts.push([cone(.07, .35), 0xd9381e, 0, 2.36 - abs(k) * .04, k * .09])
    else if (i % 4 === 1) parts.push([tube(.2, .34, .22), 0x6b5a45, 0, 2.24, 0], [tube(.5, .5, .04), 0x6b5a45, 0, 2.15, 0])
    else if (i % 4 === 2) parts.push([cone(.13, .55), 0xddd2bd, -.24, 2.26, 0, 0, .7], [cone(.13, .55), 0xddd2bd, .24, 2.26, 0, 0, -.7])
    else parts.push([box(.75, 1.15, .06), cloth, 0, 1.15, -.34, .12])
    mesh(parts, body).position.y = lift
    const arms = [-1, 1].map(side => {
      const arm = new THREE.Group(); arm.position.set(side * .4, 1.66 + lift, 0); body.add(arm)
      const a: Part[] = [[tube(.09, .07, .75), skin, 0, -.36, 0], [orb(.1), 0x241610, 0, -.76, 0]]
      if (kind === 'drummer') a.push([tube(.03, .03, .6), 0xd8c9a4, 0, -.85, .28, PI / 2])
      if (kind === 'cheer') a.push([tube(.04, .04, .4), 0x7a2418, 0, -.95, 0])
      if (kind === 'poi') a.push([tube(.012, .012, .9), 0x333333, 0, -1.2, 0])
      if (side > 0 && (kind === 'flare' || kind === 'chain')) { a.push([tube(.05, .05, .7), 0x5a3420, 0, -1.05, 0]); mesh([[cone(.17, .5), 0xffffff, 0, -1.6, 0, PI]], arm, fire) }
      if (side < 0 && kind === 'chain') for (let k = 0; k < 8; k++) a.push([new THREE.TorusGeometry(.09, .025, 5, 8), 0x8a8a8a, 0, -.9 - k * .14, 0, 0, k % 2 ? PI / 2 : 0])
      if (side < 0 && kind === 'chain') a.push([cone(.14, .3), 0xb0b0b0, 0, -2.1, 0, PI])
      mesh(a, arm); if (kind === 'poi') mesh([[orb(.16), 0xffffff, 0, -1.68, 0]], arm, fire)
      return arm
    })
    if (kind === 'drummer') mesh([[box(2.4, .9, 1.6), 0x5a3420, 0, .45, 0], [tube(.55, .45, .8), 0x8a3a22, -.6, 1.55, .75], [tube(.55, .45, .8), 0x8a3a22, .6, 1.55, .75], [tube(.57, .57, .05), 0xe3d3ae, -.6, 1.97, .75], [tube(.57, .57, .05), 0xe3d3ae, .6, 1.97, .75]], root)
    if (kind === 'stilts') mesh([[tube(.07, .07, 2.3), 0x6b4a2e, -.17, 1.15, 0], [tube(.07, .07, 2.3), 0x6b4a2e, .17, 1.15, 0]], body)
    if (kind === 'welder') mesh([[tube(.45, .45, 1.1), 0x8a4c2c, 0, .55, 1], [box(.8, .15, .5), 0x55504b, 0, 1.18, 1]], root)
    if (kind === 'pole') {
      mesh([[tube(.09, .16, 7), 0x6b4a2e, 0, 3.5, 0], [box(1.6, .5, .06), cloth, .85, 6.6, 0]], body)
    }
    return { kind, root, body, arms, x, z, phase: i * 1.37 }
  })

  return {
    update(t: number, camera: THREE.Camera) {
      for (const p of people) {
        const dist = Math.hypot(camera.position.x - p.x, camera.position.z - p.z)
        p.root.visible = dist < 150
        if (!p.root.visible) continue
        const q = t + p.phase, [l, r] = p.arms, y = p.root.position.y, yaw = p.root.rotation.y
        const ahead = (d: number) => [p.x + sin(yaw) * d, p.z + cos(yaw) * d]
        const near = dist < 70
        if (p.kind === 'drummer') { l.rotation.x = -1.1 + sin(q * 11) * .8; r.rotation.x = -1.1 - sin(q * 11) * .8; p.body.position.y = abs(sin(q * 5.5)) * .12 }
        else if (p.kind === 'breather') {
          const blow = q % 4 < 1.3
          p.body.rotation.x = blow ? -.28 : .08; r.rotation.x = -2.1; l.rotation.z = -.9
          if (blow && near) for (let k = 0; k < 2; k++) { const d = .4 + random() * 2.6, [x, z] = ahead(d); puff(x, y + 2.2 + d * .55, z, 4, 1.4 + random(), .1, 3, 2) }
        } else if (p.kind === 'stilts') { p.body.rotation.z = sin(q * 2.2) * .12; p.body.position.x = sin(q * 1.1) * .7; l.rotation.z = -1.5 + sin(q * 4) * .5; r.rotation.z = 1.5 + sin(q * 4) * .5 }
        else if (p.kind === 'pole') { p.body.rotation.z = sin(q * 1.6) * .38; l.rotation.z = -2.6 + sin(q * 7) * .3; r.rotation.z = 2.6 + sin(q * 7) * .3 }
        else if (p.kind === 'poi') { l.rotation.x = q * 7; r.rotation.x = -q * 7 + PI; l.rotation.z = -.5; r.rotation.z = .5; p.body.rotation.y = sin(q * .9) * 1.2 }
        else if (p.kind === 'welder') {
          l.rotation.x = -1.25; r.rotation.x = -1.1 + sin(q * 23) * .07; p.body.rotation.x = .25
          if (near && q % 3 < 1.8) { const [x, z] = ahead(.9); puff(x, y + 1.3, z, 4, 2.8, 1.2, 5, 7) }
        } else if (p.kind === 'flare') {
          r.rotation.z = 2.6 + sin(q * 3) * .25; l.rotation.z = -1.2
          if (near && random() < .5) { const amber = p.phase % 2 > 1; puff(p.x, y + 4.4, p.z, amber ? 1.2 : .9, amber ? .5 : .06, .04, 4, 2) }
        } else if (p.kind === 'chain') {
          l.rotation.z = -1.9; l.rotation.y = q * 9; r.rotation.z = 2.3 + sin(q * 6) * .6; p.body.position.y = abs(sin(q * 3.2)) * .5; p.body.rotation.z = sin(q * 2) * .25
        } else {
          p.body.position.y = abs(sin(q * 4.5)) * .75; p.body.rotation.y = sin(q * 1.5) * .5
          l.rotation.z = -2.5 + sin(q * 9) * .35; r.rotation.z = 2.5 - sin(q * 9) * .35
          if (near && random() < .35) puff(p.x - .7, y + 3, p.z, 4, .3, .15, 3, 1)
        }
      }
    },
    dispose() { owned.forEach(o => o.dispose()) },
  }
}
