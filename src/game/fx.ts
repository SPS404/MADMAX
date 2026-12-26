// @ts-nocheck -- shader plumbing; loosely typed like engine.ts
import * as THREE from 'three'
import { CSM } from 'three/addons/csm/CSM.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const { max, min, sin, cos } = Math, V = THREE.Vector3
/** Chains a shader edit onto whatever the material already does, with its own program key. */
export function patch(m, key, edit) {
  const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey()
  m.onBeforeCompile = function (s, r) { prev.call(this, s, r); edit(s) }
  m.customProgramCacheKey = () => prevKey + key
  m.needsUpdate = true
}
const HEAD = 'varying vec3 fxW;\n'
const worldPos = s => { s.vertexShader = HEAD + s.vertexShader.replace('#include <project_vertex>', 'vec4 fxp=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nfxp=instanceMatrix*fxp;\n#endif\nfxW=(modelMatrix*fxp).xyz;\n#include <project_vertex>'); s.fragmentShader = HEAD + s.fragmentShader }
// parallax occlusion: ray-march a procedural crack height field on the ground plane
const pom = m => patch(m, 'pom', s => { worldPos(s)
  s.fragmentShader = s.fragmentShader.replace('void main() {', `
vec2 h2(vec2 p){return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5453);}
float crack(vec2 p){p*=.55;vec2 i=floor(p),f=fract(p);float a=8.,b=8.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y),d=g+h2(i+g)-f;float l=dot(d,d);if(l<a){b=a;a=l;}else if(l<b)b=l;}return smoothstep(0.,.09,sqrt(b)-sqrt(a));}
void main() {`).replace('#include <color_fragment>', `#include <color_fragment>
{vec3 v=normalize(cameraPosition-fxW);float fade=1.-smoothstep(25.,55.,distance(cameraPosition,fxW));if(fade>0.){
vec2 p=fxW.xz,stp=-v.xz/max(v.y,.25)*.035;float d=0.;for(int i=0;i<8;i++){if(d>=1.-crack(p))break;d+=.125;p+=stp;}
float h=crack(p);diffuseColor.rgb*=mix(1.,mix(.4,1.,h)*(1.+.25*(crack(p+vec2(.08))-h)),fade);}}`) })
// raider rim light plus light bleeding through cloth from behind
const raider = (m, sunDir) => patch(m, 'rdr', s => { s.uniforms.fxSun = { value: sunDir }
  s.fragmentShader = 'uniform vec3 fxSun;\n' + s.fragmentShader.replace('#include <opaque_fragment>', `{vec3 v=normalize(vViewPosition),l=normalize((viewMatrix*vec4(fxSun,0.)).xyz);outgoingLight+=vec3(1.,.5,.18)*pow(1.-abs(dot(normal,v)),3.)*.7+diffuseColor.rgb*pow(max(dot(-v,l),0.),3.)*1.4;}
#include <opaque_fragment>`) })

export function createFx({ renderer, scene, camera, composer, bloom, sun, sunDir, pts, pg, life, cars, level }) {
  const time = { value: 0 }, done = new WeakSet()
  // --- cascaded shadows (add ?csm=0 to the address to switch them off) ---
  const csm = new URLSearchParams(location.search).get('csm') === '0' ? null :
    new CSM({ camera, parent: scene, cascades: 3, maxFar: 220, mode: 'practical', shadowMapSize: 1024, lightDirection: sunDir.clone().negate(), lightIntensity: 1, shadowBias: -.0002 })
  if (csm) { csm.fade = true; csm.lights.forEach(l => (l.shadow.normalBias = .06)); sun.castShadow = false }
  // --- lit smoke: noisy sprites that glow on the sun side ---
  pg.setAttribute('life', new THREE.BufferAttribute(life, 1))
  const smoke = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: time, sunV: { value: new V() }, night: { value: 0 }, px: { value: 600 } },
    vertexShader: `attribute float life;attribute vec3 color;uniform float px;varying vec3 c;varying float l,seed;
void main(){c=color;l=clamp(life,0.,1.);seed=float(gl_VertexID);vec4 m=modelViewMatrix*vec4(position,1.);gl_PointSize=min(160.,px*(c.r>1.5?.35:1.1+(1.-l)*2.4)/-m.z);gl_Position=projectionMatrix*m;}`,
    fragmentShader: `uniform float t,night;uniform vec3 sunV;varying vec3 c;varying float l,seed;
void main(){vec2 p=gl_PointCoord*2.-1.;float n=sin(p.x*5.+seed+t)*sin(p.y*6.-seed*1.7-t*1.3);float a=smoothstep(1.,.15,length(p)+n*.22)*l;if(a<.01)discard;
if(c.r>1.5){gl_FragColor=vec4(c,a);return;}
vec3 nr=normalize(vec3(p.x,-p.y,sqrt(max(0.,1.-dot(p,p)))));float lit=max(dot(nr,sunV),0.);
vec3 col=c*(.35+.75*lit*(1.-night*.7))+vec3(.5,.24,.05)*pow(lit,3.)*(1.-night);gl_FragColor=vec4(col,a*.5);}` })
  pts.material = smoke
  // --- water ripples: ring buffer of expanding waves ---
  const rings = Array.from({ length: 40 }, () => new THREE.Vector4(0, 0, -9, 0)); let ri = 0, emit = 0
  const splash = (x, z, s) => rings[ri++ % 40].set(x, z, time.value, s)
  const ripple = new THREE.Mesh(new THREE.PlaneGeometry(1120, 1120).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: time, r: { value: rings } },
    vertexShader: 'varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}',
    fragmentShader: `uniform float t;uniform vec4 r[40];varying vec3 w;void main(){float h=0.;for(int i=0;i<40;i++){float age=t-r[i].z;if(age<0.||age>1.6)continue;float d=distance(w.xz,r[i].xy)-age*4.5;if(abs(d)>1.)continue;h+=sin(d*9.)*(1.-abs(d))*(1.-age/1.6)*r[i].w;}
if(abs(h)<.02)discard;gl_FragColor=vec4(vec3(.55,.62,.6)*max(h,0.)+vec3(.12,.1,.07)*abs(h),.8);}` }))
  ripple.position.y = -.33; scene.add(ripple)
  // --- wheel spin blur discs and hot scrape plates on damaged rivals ---
  const disc = new THREE.RingGeometry(.18, .56, 24, 1).rotateY(Math.PI / 2)
  const blurs = cars.flatMap(c => c.wheels.map((w, i) => { const m = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ color: 0x6a5e52, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })); m.position.x = i % 2 ? .3 : -.3; w.add(m); return { c, m } }))
  const scrape = new THREE.MeshStandardMaterial({ color: 0xd8dde0, metalness: 1, roughness: .18, emissive: 0xff5a10 })
  for (const c of cars.slice(1)) for (const x of [-1.13, 1.13]) for (let k = 0; k < 3; k++) { const m = new THREE.Mesh(new THREE.BoxGeometry(.02, .04, .9 - k * .2), scrape); m.position.set(x, 1.12 - k * .14, .5 - k * .35); m.rotation.x = .25; c.dent.add(m) }
  // --- post: heat haze, god rays, per-object motion blur ---
  const post = new ShaderPass({ uniforms: { tDiffuse: { value: null }, t: time, sun: { value: new THREE.Vector2() }, rays: { value: 0 }, horizon: { value: .5 }, aspect: { value: 1 },
    hot: { value: Array.from({ length: 6 }, () => new V()) }, mov: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, rad: { value: new Array(6).fill(0) } },
    vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform sampler2D tDiffuse;uniform float t,rays,horizon,aspect,rad[6];uniform vec2 sun;uniform vec3 hot[6];uniform vec4 mov[6];varying vec2 u;
void main(){vec2 p=u;float heat=.25*exp(-pow((u.y-horizon)*28.,2.));vec2 as=vec2(aspect,1.);
for(int i=0;i<6;i++){vec2 d=(u-hot[i].xy)*as;d.y=d.y*.6-hot[i].z*.4;heat+=smoothstep(hot[i].z,0.,length(d))*step(.001,hot[i].z);}
p+=vec2(sin(u.y*140.-t*9.+u.x*40.),cos(u.y*90.-t*7.))*.0022*min(heat,1.2);
vec4 c=texture2D(tDiffuse,p);
for(int i=0;i<6;i++){float w=smoothstep(rad[i],rad[i]*.3,length((u-mov[i].xy)*as));if(w>0.&&rad[i]>0.){vec4 a=vec4(0.);for(int k=0;k<6;k++)a+=texture2D(tDiffuse,p-mov[i].zw*(float(k)/5.-.5));c=mix(c,a/6.,w);}}
if(rays>0.){vec2 d=(sun-u)/24.,q=u;vec3 g=vec3(0.);float k=1.;for(int i=0;i<24;i++){q+=d;vec3 s=texture2D(tDiffuse,q).rgb;g+=s*smoothstep(.55,1.3,dot(s,vec3(.3,.6,.1)))*smoothstep(.5,0.,length((q-sun)*as))*k;k*=.94;}c.rgb+=min(g*rays/14.,vec3(.45));}
gl_FragColor=c;}` })
  composer.insertPass(post, composer.passes.indexOf(bloom) + 1)
  // --- optional photoscanned boulder: drop public/models/boulder.glb in; procedural rock otherwise ---
  let scan = null
  new GLTFLoader().load('models/boulder.glb', g => g.scene.traverse(o => { if (o.isMesh && !scan) { scan = o.geometry.clone(); scan.computeBoundingSphere(); const s = 1 / scan.boundingSphere.radius; scan.scale(s, s, s) } }), undefined, () => {})

  const a = new V(), b = new V(), prevCans = [], mat = new THREE.Matrix4()
  const toScreen = (v, out) => { a.copy(v).project(camera); out.set(a.x * .5 + .5, a.y * .5 + .5); return a.z < 1 && Math.abs(a.x) < 1.3 && Math.abs(a.y) < 1.3 }
  const s0 = new THREE.Vector2(), s1 = new THREE.Vector2()
  let water = false, lastFov = 0
  return {
    splash,
    /** Call after every track build: patches the new materials once. */
    built(world, { isWater, road, rocks, rockGeo, terrain, raiders }) {
      water = isWater; ripple.visible = !!isWater
      for (const m of [road, rocks, ...(isWater ? [terrain] : [])]) if (m && !done.has(m)) { pom(m); done.add(m) }
      scene.traverse(o => {
        if (!o.material) return
        for (const m of [o.material].flat()) {
                    if (raiders.includes(m) && !done.has(m)) { raider(m, sunDir); done.add(m) }
          if (csm && (m.isMeshStandardMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial) && !m.userData.csm) {
            const prev = m.onBeforeCompile, key = m.customProgramCacheKey()
            csm.setupMaterial(m); const cascade = m.onBeforeCompile
            m.onBeforeCompile = function (sh, r) { prev.call(this, sh, r); cascade.call(this, sh, r) }
            m.customProgramCacheKey = () => key + 'csm'; m.userData.csm = true; m.needsUpdate = true
          }
        }
      })
      if (scan) world.traverse(o => { if (o.geometry === rockGeo) o.geometry = scan })
    },
    update(dt, { t, night, me, cans, flames, shown }) {
      time.value = t; emit -= dt
      if (csm) {
        sun.visible = false
        for (const l of csm.lights) { l.color.copy(sun.color); l.intensity = sun.intensity }
        if (Math.abs(camera.fov - lastFov) > 3) { lastFov = camera.fov; csm.updateFrustums() }
        csm.update()
      }
      smoke.uniforms.sunV.value.copy(sunDir).transformDirection(camera.matrixWorldInverse)
      smoke.uniforms.night.value = night; smoke.uniforms.px.value = renderer.domElement.height * .7
      pg.attributes.life.needsUpdate = true
      scrape.emissiveIntensity = .5 + sin(t * 9) * .35
      for (const { c, m } of blurs) m.material.opacity = min(.45, max(0, c.vel.length() - 14) / 60)
      if (water && emit <= 0) { emit = .08; for (const c of cars) if (c.wet && c.vel.length() > 4) { const fx = sin(c.h), fz = cos(c.h); for (const k of [-1.1, 1.1]) splash(c.pos.x - fx * 1.4 + fz * k, c.pos.z - fz * 1.4 - fx * k, .55) } }

      const u = post.uniforms; u.aspect.value = camera.aspect
      camera.updateMatrixWorld()
      let h = 0, n = 0
      const hot = (v, r) => { if (h < 6 && toScreen(v, s0)) u.hot.value[h++].set(s0.x, s0.y, min(.25, r * 1.6 / max(3, camera.position.distanceTo(v)))) }
      const move = (v, vel, r) => { if (n < 6 && toScreen(v, s0) && toScreen(b.copy(v).addScaledVector(vel, .03), s1)) { s1.sub(s0).clampLength(0, .06); u.mov.value[n].set(s0.x, s0.y, s1.x, s1.y); u.rad.value[n++] = min(.22, r / max(4, camera.position.distanceTo(v))) } }
      const fx = sin(me.h), fz = cos(me.h)
      if (me.boost) hot(b.set(me.pos.x - fx * 3.4, me.pos.y + .7, me.pos.z - fz * 3.4).clone(), 1)
      hot(new V(me.pos.x + fx * 1.3, me.pos.y + 1.7, me.pos.z + fz * 1.3), .35)
      if (flames) for (let i = 0; i < flames.count; i++) { flames.getMatrixAt(i, mat); const e = mat.elements; if (Math.hypot(e[4], e[5], e[6]) > .5) { const v = new V(e[12] + e[4] * .5, e[13] + e[5] * .5 + .8, e[14] + e[6] * .5); if (v.distanceTo(camera.position) < 80) hot(v, 3) } }
      for (const c of cars) if (c !== me && c.g.visible && c.boost) move(c.g.position, c.vel, 3.5)
      if (cans) for (let i = 0; i < cans.count; i++) {
        cans.getMatrixAt(i, mat); const e = mat.elements
        if (!Math.hypot(e[0], e[1], e[2])) continue
        const v = new V(e[12], e[13], e[14]), last = prevCans[i]
        if (last && dt > 0) { const vel = v.clone().sub(last).divideScalar(dt); if (vel.lengthSq() > 25 && vel.lengthSq() < 10000) { move(v, vel, 1.2); if (water && last.y > -.33 && v.y <= -.33) splash(v.x, v.z, 1.3) } }
        prevCans[i] = v
      }
      for (let i = h; i < 6; i++) u.hot.value[i].set(0, 0, 0)
      for (let i = n; i < 6; i++) u.rad.value[i] = 0
      const ahead = camera.getWorldDirection(new V()).setY(0).normalize().multiplyScalar(400).add(camera.position)
      toScreen(ahead, s0); u.horizon.value = shown ? s0.y : -1
      const vis = toScreen(b.copy(camera.position).addScaledVector(sunDir, 500), s0)
      u.sun.value.copy(s0); u.rays.value = shown && vis ? 1 - night * .7 : 0
    },
  }
}
