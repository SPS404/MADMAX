// @ts-nocheck -- ported JavaScript engine; not yet strictly typed
import * as THREE from 'three';
import {createFx} from './fx';
import {createScenery,poolsFor,POOL_R} from './scenery';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {TRACKS} from './config';
import {useGame} from './store';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {Reflector} from 'three/addons/objects/Reflector.js';

/* CONFIG / UTILS */
const V=THREE.Vector3,N=400,LAPS=3,CPS=10,ROAD_HALF=12.5,SHOULDER_OUT=18.5,TRACK_LIMIT=24,WATER_LEVEL=-.35,{sin,cos,min,max,abs,hypot,PI,random}=Math;
const clamp=(x,a,b)=>max(a,min(b,x)),smooth=(a,b,x)=>{x=clamp((x-a)/(b-a),0,1);return x*x*(3-2*x)};
// r: control radii, y: hill height, k: hill count, wall: cliff height (negative = drop), grip: lateral grip
/* NOISE & PROCEDURAL PBR MAPS */
const hash=(x,y)=>{const s=sin(x*127.1+y*311.7)*43758.5453;return s-Math.floor(s)};
function noise(x,y){const i=Math.floor(x),j=Math.floor(y),f=smooth(0,1,x-i),g=smooth(0,1,y-j),a=hash(i,j),b=hash(i+1,j),c=hash(i,j+1),d=hash(i+1,j+1);return a+(b-a)*f+(c-a)*g+(a-b-c+d)*f*g}
const fbm=(x,y)=>noise(x,y)*.55+noise(x*2.1,y*2.1)*.3+noise(x*4.3,y*4.3)*.15;
const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
const maxPixelRatio=min(devicePixelRatio||1,1);
renderer.setPixelRatio(maxPixelRatio);renderer.setSize(innerWidth,innerHeight);
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;document.body.prepend(renderer.domElement);
function canvasTex(size,draw,rep=1){const c=document.createElement('canvas');c.width=c.height=size;draw(c.getContext('2d'),size);const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(rep,rep);t.anisotropy=renderer.capabilities.getMaxAnisotropy();return t}
const pixels=fn=>(g,s)=>{const im=g.createImageData(s,s);for(let y=0;y<s;y++)for(let x=0;x<s;x++){im.data.set([...fn(x,y),255],(y*s+x)*4)}g.putImageData(im,0,0)};
const grain=canvasTex(256,pixels((x,y)=>{const v=165+fbm(x/16,y/16)*70+hash(x,y)*20;return[v,v,v]}));
const crackH=(x,y)=>fbm(x/20,y/20)-(abs(noise(x/14,y/14)-.5)<.04?.5:0);
const normalMap=canvasTex(256,pixels((x,y)=>[128+(crackH(x,y)-crackH(x+1,y))*300,128+(crackH(x,y+1)-crackH(x,y))*300,220]),2);
// one packed map: G = roughness, B = metalness (rust patches rough and dull)
const rustMap=canvasTex(128,pixels((x,y)=>{const r=fbm(x/12,y/12)>.52;return[0,r?245:150,r?30:200]}));

/* SCENE, IBL, LIGHT */
const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(65,innerWidth/innerHeight,.3,1500);
const nightState={value:0},sunDir=new V(-.7,.35,.6).normalize(),moonDir=new V(.12,.58,.81).normalize(),lightDir=sunDir.clone();
let nightMode=false;
const sky=new THREE.Mesh(new THREE.SphereGeometry(900,32,16),new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{s:{value:sunDir},moon:{value:moonDir},night:nightState,t:{value:0}},
vertexShader:'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
fragmentShader:`uniform vec3 s,moon;uniform float night,t;varying vec3 d;
float hash21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){vec3 n=normalize(d);float h=max(n.y,0.),a=max(dot(n,s),0.),day=1.-night;
vec3 daySky=mix(vec3(.9,.42,.16),vec3(.12,.2,.38),pow(h,.5));
vec3 nightSky=mix(vec3(.003,.006,.018),vec3(.012,.024,.055),pow(h,.62));
vec3 c=mix(daySky,nightSky,night)+vec3(1.,.55,.2)*pow(a,12.)*.6*day+vec3(2.2,1.5,.6)*smoothstep(.9993,.9997,a)*day;
vec2 uv=vec2(atan(n.z,n.x)*.15915494+.5,asin(clamp(n.y,-1.,1.))*.31830988+.5),grid=uv*vec2(420.,210.),cell=floor(grid),f=fract(grid)-.5;
float seed=hash21(cell),radius=mix(.035,.16,hash21(cell+vec2(17.,31.))),star=step(.978,seed)*(1.-smoothstep(radius,radius+.025,length(f)));
float twinkle=.74+.26*sin(t*1.7+seed*6.283),above=smoothstep(-.02,.12,n.y);
c+=vec3(.58,.72,1.)*star*twinkle*above*night*(seed>.996?1.8:1.);
float md=dot(n,normalize(moon)),disk=smoothstep(.99935,.99962,md)*night,halo=pow(max(md,0.),92.)*.22*night;
c+=vec3(.76,.86,1.)*disk*.95+vec3(.34,.48,.72)*halo;
gl_FragColor=vec4(c,1.);}`}));
const env=new THREE.Scene(),envSky=sky.clone(),pmrem=new THREE.PMREMGenerator(renderer);env.add(envSky);
let dayEnvironment=pmrem.fromScene(env,0,1,1000);
nightState.value=1;const nightEnvironment=pmrem.fromScene(env,0,1,1000);nightState.value=0;
scene.environment=dayEnvironment.texture;scene.add(sky);
const sun=new THREE.DirectionalLight(0xffb368,3.2);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);sun.shadow.bias=-.0004;sun.shadow.normalBias=.05;
Object.assign(sun.shadow.camera,{left:-40,right:40,top:40,bottom:-40,far:260});
const hemi=new THREE.HemisphereLight(0xffd2a0,0x5a2a18,.7);scene.add(sun,sun.target,hemi);

/* SHADERS */
const time={value:0};
// Fresnel warm rim on car materials
function rim(m){m.onBeforeCompile=s=>{s.uniforms.nightMode=nightState;s.fragmentShader='uniform float nightMode;\n'+s.fragmentShader.replace('#include <opaque_fragment>','outgoingLight+=mix(vec3(1.,.45,.15),vec3(.38,.57,1.),nightMode)*pow(1.-saturate(dot(normal,normalize(vViewPosition))),3.)*.68;\n#include <opaque_fragment>')};return m}
const std=(color,roughness=.7,metalness=.1,extra)=>rim(new THREE.MeshStandardMaterial({color,roughness,metalness,...extra}));
// triplanar grain, height haze and dual-layer caustics below the water line
function terrainMat(T){const m=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.95,normalMap:T.wall?terrN:null,normalScale:new THREE.Vector2(.6,.6)});
m.onBeforeCompile=s=>{Object.assign(s.uniforms,{tri:{value:grain},t:time,wet:{value:T.water?1:0},night:nightState,waterLevel:{value:WATER_LEVEL}});
s.vertexShader='varying vec3 wp,wn;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nwp=(modelMatrix*vec4(position,1.)).xyz;wn=normalize(mat3(modelMatrix)*normal);');
s.fragmentShader='varying vec3 wp,wn;uniform sampler2D tri;uniform float t,wet,night,waterLevel;\n'+s.fragmentShader
.replace('#include <color_fragment>','#include <color_fragment>\nvec3 b=pow(abs(wn),vec3(4.));b/=b.x+b.y+b.z;float g=texture2D(tri,wp.zy*.08).r*b.x+texture2D(tri,wp.xz*.08).r*b.y+texture2D(tri,wp.xy*.08).r*b.z;diffuseColor.rgb*=g*1.5;diffuseColor.rgb*=1.+.08*sin(wp.x*2.+sin(wp.z*.3)*4.)*b.y;')
.replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\nif(wet>.5&&wp.y<waterLevel){float depth=smoothstep(waterLevel-.5,waterLevel,wp.y);float c=pow(1.-abs(sin(wp.x*1.3+sin(wp.z+t))+sin(wp.z*1.7+sin(wp.x*1.2-t*1.3)))*.5,6.);totalEmissiveRadiance+=mix(vec3(.36,.28,.14),vec3(.18,.32,.72),night)*c*depth;}')
.replace('#include <fog_fragment>','#include <fog_fragment>\ngl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,(1.-smoothstep(-28.,0.,wp.y))*.9);')};return m}

/* VEHICLES: beveled extrusions, lathes, tubes and lofted buffers, merged per material */
const box=new THREE.BoxGeometry(1,1,1),cyl=new THREE.CylinderGeometry(1,1,1,16),cone=new THREE.ConeGeometry(1,1,10),tor=new THREE.TorusGeometry(1,.12,8,20),disc=new THREE.CircleGeometry(1,18);
const chrome=std(0xdddddd,.1,1),rust=std(0x8a4a2a,1,1,{roughnessMap:rustMap,metalnessMap:rustMap,normalMap}),rubber=std(0x151312,.95,0),dark=std(0x1c1a1a,.55,.4),cavity=new THREE.MeshBasicMaterial({color:0x030202}),glass=std(0x0b1418,.06,.9),tail=std(0x550000,.25,0,{emissive:0xff1505,emissiveIntensity:1.6}),gateGlow=std(0x4b2016,.68,.22,{emissive:0xa9341a,emissiveIntensity:.42});
const glow=(r,g,b)=>new THREE.MeshBasicMaterial({color:new THREE.Color(r,g,b),transparent:true,opacity:.8,blending:THREE.AdditiveBlending,depthWrite:false}),flameOut=glow(2.4,.7,.1),flameIn=glow(3.6,2.3,.65);
const headlightLensM=new THREE.MeshStandardMaterial({color:0x54483a,roughness:.62,metalness:.2});
const lampPoleG=new THREE.CylinderGeometry(.11,.17,1,8),lampArmG=new THREE.CylinderGeometry(.055,.075,1,6),lampShadeG=new THREE.CylinderGeometry(.16,.3,.24,10),lampBulbG=new THREE.SphereGeometry(.16,8,6);
const lampMetalM=std(0x41382d,.8,.68,{roughnessMap:rustMap}),lampShadeM=std(0x30281f,.72,.56,{roughnessMap:rustMap}),lampBulbM=new THREE.MeshStandardMaterial({color:0x887052,emissive:0xffbc74,emissiveIntensity:0,roughness:.55});
const roadsideFlameTexture=core=>{const t=canvasTex(128,(g,s)=>{g.clearRect(0,0,s,s);const grad=g.createLinearGradient(0,s,0,0);if(core){grad.addColorStop(0,'#fff7c0');grad.addColorStop(.24,'#ffe774');grad.addColorStop(.66,'#ff9b24');grad.addColorStop(1,'#ed3c08')}else{grad.addColorStop(0,'#ffc347');grad.addColorStop(.3,'#ff851b');grad.addColorStop(.72,'#f1430c');grad.addColorStop(1,'#a81c06')}g.beginPath();g.moveTo(s*.15,s);g.bezierCurveTo(s*.04,s*.77,s*.23,s*.66,s*.18,s*.47);g.lineTo(s*.34,s*.62);g.bezierCurveTo(s*.48,s*.42,s*.28,s*.25,s*.5,s*.025);g.bezierCurveTo(s*.47,s*.29,s*.69,s*.31,s*.62,s*.58);g.lineTo(s*.8,s*.4);g.bezierCurveTo(s*.79,s*.7,s*.98,s*.79,s*.86,s);g.closePath();g.fillStyle=grad;g.fill();if(!core){g.globalAlpha=.48;g.beginPath();g.moveTo(s*.27,s);g.quadraticCurveTo(s*.12,s*.63,s*.42,s*.3);g.quadraticCurveTo(s*.36,s*.63,s*.57,s);g.closePath();g.fillStyle='#ffcb48';g.fill();g.globalAlpha=1}g.save();g.beginPath();g.moveTo(s*.15,s);g.bezierCurveTo(s*.04,s*.77,s*.23,s*.66,s*.18,s*.47);g.lineTo(s*.34,s*.62);g.bezierCurveTo(s*.48,s*.42,s*.28,s*.25,s*.5,s*.025);g.bezierCurveTo(s*.47,s*.29,s*.69,s*.31,s*.62,s*.58);g.lineTo(s*.8,s*.4);g.bezierCurveTo(s*.79,s*.7,s*.98,s*.79,s*.86,s);g.closePath();g.clip();g.globalCompositeOperation='screen';g.globalAlpha=core?.5:.34;for(let i=0;i<10;i++){const x=s*(.2+i*.064),lean=Math.sin(i*2.7)*s*.1;g.strokeStyle=i%3?'#fff5b0':'#ff4210';g.lineWidth=1+i%3;g.beginPath();g.moveTo(x,s);g.bezierCurveTo(x+lean,s*.76,x-lean*.55,s*.42,x+lean,s*(.08+(i%4)*.045));g.stroke()}g.restore()});t.colorSpace=THREE.SRGBColorSpace;return t};
const roadsideFlameOuterM=new THREE.MeshBasicMaterial({map:roadsideFlameTexture(false),transparent:true,opacity:.9,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}),roadsideFlameCoreM=new THREE.MeshBasicMaterial({map:roadsideFlameTexture(true),transparent:true,opacity:.95,depthWrite:false,side:THREE.DoubleSide,toneMapped:false});
const fireballTexture=core=>{const t=canvasTex(128,(g,s)=>{g.clearRect(0,0,s,s);g.globalCompositeOperation='lighter';for(let i=0;i<34;i++){const a=hash(i,3)*PI*2,r=hash(i,4)*s*.27,x=s*.5+cos(a)*r,y=s*.5+sin(a)*r*.82,size=s*(.075+hash(i,5)*.19),grad=g.createRadialGradient(x,y,size*.04,x,y,size);if(core){grad.addColorStop(0,'#fffdeaff');grad.addColorStop(.3,'#fff29be8');grad.addColorStop(.62,'#ff9b27c8');grad.addColorStop(1,'#e53a0500')}else{grad.addColorStop(0,'#fff0a8e8');grad.addColorStop(.28,'#ffb82fe0');grad.addColorStop(.58,'#f34d12c8');grad.addColorStop(.82,'#a9211570');grad.addColorStop(1,'#4a100000')}g.fillStyle=grad;g.fillRect(x-size,y-size,size*2,size*2)}g.globalCompositeOperation='source-over'});t.colorSpace=THREE.SRGBColorSpace;return t};
const fireballG=new THREE.SphereGeometry(1,12,10),fireballOuterM=new THREE.MeshBasicMaterial({map:fireballTexture(false),transparent:true,opacity:.9,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}),fireballCoreM=new THREE.MeshBasicMaterial({map:fireballTexture(true),transparent:true,opacity:.92,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide,toneMapped:false});
function part(p,g,m,sx,sy,sz,x,y,z,rx=0,ry=0,rz=0){const o=new THREE.Mesh(g,m);o.scale.set(sx,sy,sz);o.position.set(x,y,z);o.rotation.set(rx,ry,rz);o.castShadow=true;p.add(o);return o}
const vec=a=>new V(a[0],a[1],a[2]),eu=new THREE.Euler(),qt=new THREE.Quaternion();
function builder(){const bins=new Map();
const add=(geo,m,x=0,y=0,z=0,rx=0,ry=0,rz=0,sx=1,sy=1,sz=1)=>{const g=geo.index?geo.toNonIndexed():geo.clone();g.scale(sx,sy,sz);g.applyQuaternion(qt.setFromEuler(eu.set(rx,ry,rz)));g.translate(x,y,z);(bins.get(m)||bins.set(m,[]).get(m)).push(g)};
return{add,flush(p){bins.forEach((l,m)=>{const o=new THREE.Mesh(mergeGeometries(l),m);o.castShadow=o.receiveShadow=true;p.add(o);l.forEach(g=>g.dispose())});bins.clear()},
box:(m,w,h,d,x,y,z,rx,ry,rz)=>add(box,m,x,y,z,rx,ry,rz,w,h,d),
tube:(m,pts,r=.055)=>add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(vec),false,'catmullrom',.08),pts.length*10,r,7),m),
ext(m,shape,w,bev=.08,x=0){if(Array.isArray(shape))shape=new THREE.Shape(shape.map(p=>new THREE.Vector2(...p)));const g=new THREE.ExtrudeGeometry(shape,{depth:w-bev*2,bevelThickness:bev,bevelSize:bev,bevelSegments:3,curveSegments:14});g.rotateY(-PI/2);g.translate(w/2-bev+x,0,0);add(g,m)},
loft(m,sec){const p=[],uv=[],ring=([z,w,a,b])=>[[-w,a,z],[w,a,z],[w,b,z],[-w,b,z]],tri=(...v)=>v.forEach(q=>{p.push(...q);uv.push(q[0]+q[2],q[1]+q[0])});
for(let i=1;i<sec.length;i++){const A=ring(sec[i-1]),B=ring(sec[i]);for(let k=0;k<4;k++){const n=(k+1)%4;tri(A[k],A[n],B[n]);tri(A[k],B[n],B[k])}}
const a=ring(sec[0]),b=ring(sec.at(-1));tri(a[0],a[2],a[1]);tri(a[0],a[3],a[2]);tri(b[0],b[1],b[2]);tri(b[0],b[2],b[3]);
const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.computeVertexNormals();add(g,m)}}}
const scrubM=std(0x66502f,.98,0),scrubG=(()=>{const b=builder(),g=new THREE.Group();for(let i=0;i<5;i++){const a=i*PI/5,h=.55+hash(i,8)*.45;b.add(cone,scrubM,cos(a)*.1,h*.5,sin(a)*.1,sin(a)*.42,a,cos(a)*.42,.075,h,.075)}b.flush(g);return g.children[0].geometry})();
const paint=hex=>{const map=canvasTex(256,(g,n)=>{g.fillStyle=hex;g.fillRect(0,0,n,n);for(let i=0;i<500;i++){const x=hash(i,1)*n,y=hash(i,2)*n;if(noise(x/30,y/30)>.74){g.fillStyle='#5e2c1299';g.beginPath();g.arc(x,y,1+hash(i,3)*2.2,0,7);g.fill()}else{g.fillStyle='#00000018';g.fillRect(x,y,14*hash(i,4),1)}}},.45);map.colorSpace=THREE.SRGBColorSpace;return rim(new THREE.MeshPhysicalMaterial({roughness:.55,metalness:.45,clearcoat:.9,clearcoatRoughness:.12,roughnessMap:rustMap,map}))};
const lathe=(pts,n=24)=>new THREE.LatheGeometry(pts.map(p=>new THREE.Vector2(...p)),n);
const pipeG=lathe([[.065,0],[.1,0],[.105,.06],[.092,.07],[.092,.6],[.065,.6],[.065,0]],18);
// wheel: curved-sidewall knobby tire, open dish rim, lugs
const tireG=(()=>{const b=builder(),g=new THREE.Group(),m=rubber;b.add(lathe([[.34,-.23],[.43,-.27],[.52,-.22],[.55,-.1],[.55,.1],[.52,.22],[.43,.27],[.34,.23]]),m,0,0,0,0,0,PI/2);for(let i=0;i<32;i++){const a=i*PI/16;b.box(m,.22,.09,.14,i%2?.13:-.13,cos(a)*.56,sin(a)*.56,a,0,i%2?.25:-.25)}b.flush(g);return g.children[0].geometry})();
const rimG=(()=>{const b=builder(),g=new THREE.Group();b.add(lathe([[.26,.1],[.3,.2],[.36,.25],[.35,-.2]]),chrome,0,0,0,0,0,-PI/2);b.add(cyl,chrome,.14,0,0,0,0,PI/2,.11,.14,.11);for(let i=0;i<6;i++){const a=i*PI/3;b.box(chrome,.05,.24,.07,.15,cos(a)*.18,sin(a)*.18,a);b.add(cyl,dark,.23,cos(a)*.07,sin(a)*.07,0,0,PI/2,.025,.05,.025)}b.flush(g);return g.children.map(o=>[o.geometry,o.material])})();
const coil=new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({length:49},(_,i)=>new V(cos(i*PI/4)*.11,i/48-.5,sin(i*PI/4)*.11))),96,.025,5);
const flagTex=canvasTex(128,(g,n)=>{g.clearRect(0,0,n,n);g.fillStyle='#81291b';g.fillRect(0,0,n,n);g.fillStyle='#b84826';g.fillRect(0,n*.18,n,n*.09);g.fillStyle='#592016';for(let i=0;i<45;i++){const x=hash(i,1)*n,y=hash(i,2)*n;g.globalAlpha=.22+hash(i,3)*.35;g.fillRect(x,y,2+hash(i,4)*9,1)}g.globalAlpha=1;g.globalCompositeOperation='destination-out';for(let i=0;i<15;i++){const x=hash(i,5)*n,y=hash(i,6)*n;g.beginPath();g.ellipse(x,y,1+hash(i,7)*3,1+hash(i,8)*2,hash(i,9)*PI,0,PI*2);g.fill()}for(let y=12;y<n;y+=24){const x=n-hash(y,10)*13;g.beginPath();g.moveTo(x,y);g.lineTo(n,y+hash(y,11)*8);g.lineTo(n,y+12);g.lineTo(x-3,y+8);g.closePath();g.fill()}g.globalCompositeOperation='source-over'});flagTex.colorSpace=THREE.SRGBColorSpace;
const flagMat=new THREE.MeshStandardMaterial({map:flagTex,color:0xffffff,emissive:0x240600,emissiveIntensity:.35,roughness:.96,alphaTest:.2,transparent:true,depthWrite:false,side:THREE.DoubleSide});
flagMat.onBeforeCompile=s=>{s.uniforms.flagTime=time;s.vertexShader='uniform float flagTime;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ntransformed.z+=sin(uv.x*9.-flagTime*14.)*.16*uv.x;transformed.y+=sin(uv.x*6.-flagTime*9.)*.07*uv.x;')};
// +X is screen-left from the chase camera, so ry=.42 trails the cloth left and back
function flag(p,x,z,k){part(p,cyl,rust,.035,1.7,.035,x,1.9,z);const o=part(p,new THREE.PlaneGeometry(1.6,.85,20,8).translate(.8,0,0),flagMat,k,k,k,x,2.75-.43*k,z,0,.42);o.castShadow=false}
function arches(b,m,x,zf,zr,y,R){for(const sx of[-x,x])for(const z of[zf,zr]){b.add(new THREE.TorusGeometry(R,.085,8,20,PI),m,sx,y,z,0,PI/2);b.add(new THREE.CylinderGeometry(R-.05,R-.05,.3,16,1,true,-PI/2,PI),dark,sx*.82,y,z,0,0,PI/2)}}
function coupeBody(b,m){const h=new THREE.Shape();h.moveTo(-2.25,.55);h.lineTo(-2.17,.5);h.absarc(-1.45,.52,.69,PI,0,true);h.lineTo(.76,.52);h.absarc(1.45,.52,.69,PI,0,true);
for(const p of[[2.36,.55],[2.42,.88],[2.12,1.05],[.75,1.22],[-1.2,1.25],[-2,1.21],[-2.36,1.36],[-2.3,.85]])h.lineTo(...p);b.ext(m,h,1.96,.09);
b.ext(glass,[[.72,1.2],[.08,1.72],[-.75,1.74],[-.8,1.22]],1.58,.05);b.ext(m,[[.14,1.7],[-.04,1.81],[-.72,1.82],[-.85,1.72]],1.66,.05);
for(const x of[-.76,.76]){b.ext(m,[[-.68,1.22],[-.7,1.78],[-2.15,1.24]],.16,.03,x);b.tube(m,[[x,1.2,.76],[x,1.77,.05]],.06);b.box(dark,.03,.65,.03,x*1.37,.95,.55);b.box(dark,.03,.65,.03,x*1.37,.95,-.62);b.box(chrome,.05,.05,.22,x*1.39,1.07,-.4)}
b.box(dark,1.36,.04,1.3,0,1.45,-1.4,-.39);for(let i=0;i<7;i++){const t=i/6;b.box(m,1.38,.045,.15,0,1.76-t*.46,-.85-t*1.1,.12)}
arches(b,m,1.04,1.45,-1.45,.55,.69);b.box(cavity,1.7,.2,4.1,0,.48,0);b.box(dark,1.7,.3,.08,0,.82,2.45);for(let i=-3;i<4;i++)b.box(chrome,.04,.26,.05,i*.2,.82,2.5);for(const x of[-.78,.78])b.add(disc,flameIn,x,.9,2.52,0,0,0,.1,.1,.1)}
function blower(b,z,x=0){b.loft(chrome,[[z-.4,.24,1.15,1.45],[z-.25,.3,1.15,1.55],[z+.3,.3,1.1,1.55],[z+.45,.2,1.1,1.4]].map(q=>[q[0],q[1],q[2],q[3]]));
if(x)return;for(let i=-3;i<4;i++)b.box(dark,.62,.03,.04,0,1.56,z+i*.09);b.ext(chrome,[[z-.22,1.56],[z-.16,1.82],[z+.34,1.86],[z+.3,1.58]],.46,.05);for(const q of[-.13,0,.13]){b.add(disc,cavity,q,1.72,z+.39,0,0,0,.065,.085,1);b.box(chrome,.012,.15,.02,q,1.72,z+.4)}
b.add(cyl,dark,0,1.62,z+.52,PI/2,0,0,.13,.08,.13);b.add(cyl,chrome,0,1.25,z+.52,PI/2,0,0,.18,.08,.18);b.tube(rubber,[[-.14,1.62,z+.54],[.14,1.62,z+.54],[.18,1.25,z+.54],[-.18,1.25,z+.54],[-.14,1.62,z+.54]],.022)}
function rear(b,z){for(const x of[-.68,.68]){b.add(tor,chrome,x,.98,z,0,0,0,.19,.19,.3);b.add(disc,cavity,x,.98,z+.01,0,PI,0,.18,.18,1);b.add(new THREE.SphereGeometry(.13,14,8,0,PI*2,0,PI/2),tail,x,.98,z+.02,-PI/2,0,0,1,.4,1)}}
function spikes(b,z,y,dir){for(let i=-2;i<3;i++)b.add(cone,chrome,i*.45,y,z+dir*.22,dir*PI/2,0,-i*dir*.12,.09,.45,.09);b.tube(rust,[[-1.15,y,z-dir*.25],[-1.05,y,z],[1.05,y,z],[1.15,y,z-dir*.25]],.09)}
const COLORS=['#1f8c87','#6d6a45','#b0641f','#76170f','#4f5d66','#2e2a3a'];
function makeCar(type){const g=new THREE.Group(),b=new THREE.Group(),B=builder(),m=paint(COLORS[type]),spec={wx:1.2,zf:1.45,zr:-1.45,rf:.55,rr:.55};g.add(b);g.rotation.order=b.rotation.order='YXZ';let pipe=-2.3;
if(type==0){coupeBody(B,m);
B.ext(m,[[-2.05,1.24],[-2.62,1.44],[-2.58,1.52],[-2.0,1.36]],2.12,.035);
B.box(dark,1.82,.44,.05,0,.98,-2.425);B.box(tail,.78,.045,.03,0,.98,-2.465);for(const y of[.73,1.23])B.box(chrome,1.86,.03,.05,0,y,-2.455);
for(const x of[-1,1]){B.ext(m,[[-2.38,.9],[-2.3,1.22],[-1.85,1.36],[-1.05,1.34],[-.7,1.14],[-1.45,1.25],[-2.05,1.14]],.22,.07,x*1.02);B.box(dark,.05,.2,.4,x*.99,.6,-2.3)}
for(let i=-3;i<4;i++)B.box(dark,.04,.2,.5,i*.22,.42,-2.3);
{const c=document.createElement('canvas');c.width=256;c.height=64;const g2=c.getContext('2d');g2.fillStyle='#c9b98a';g2.fillRect(0,0,256,64);g2.fillStyle='#2a1a0e';g2.font='bold 40px sans-serif';g2.textAlign='center';g2.fillText('IRONJACK',128,46);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;part(b,new THREE.PlaneGeometry(.62,.16),new THREE.MeshStandardMaterial({map:t,roughness:.6}),1,1,1,0,.85,-2.475,0,PI,0)}
blower(B,1.25);rear(B,-2.46);spikes(B,2.5,.62,1);spikes(B,-2.45,.55,-1);
for(const x of[-1,1]){B.tube(rust,[[x*1.05,.75,.8],[x*.95,1.3,.75],[x*.82,1.9,.05],[x*.82,1.9,-.85],[x*1,1.3,-1.9],[x*1.05,.8,-2.2]],.05);B.box(rust,.06,.34,.7,x*1.08,.86,.05,.02*x);for(let i=0;i<8;i++)B.add(cyl,chrome,x*1.12,.99-(i%2)*.26,-.26+(i>>1)*.2,0,0,PI/2,.025,.03,.025)}
B.tube(rust,[[-.82,1.9,-.85],[.82,1.9,-.85]],.05);flag(b,.92,-2.05,.8)}
if(type==1){spec.rf=spec.rr=.68;spec.zf=1.6;spec.zr=-1.55;B.ext(m,[[.3,.8],[.3,2.35],[1.35,2.35],[1.7,1.75],[2.45,1.6],[2.5,.8]],2.1,.1);B.box(glass,1.8,.45,.06,0,2.02,1.57,-.55);B.box(dark,2,.3,4.7,0,.75,0);B.box(m,2.2,.5,2.5,0,1.15,-1.1);
for(const x of[-1.05,1.05]){for(const z of[-2.3,-1.2,0])B.tube(rust,[[x,1.3,z],[x,2.4,z]]);B.tube(rust,[[x,2.4,-2.3],[x,2.4,.1]]);B.tube(chrome,[[x*.8,1,.2],[x*.95,1.6,.18],[x*.95,3,.18]],.13)}
B.add(tireG,rubber,0,1.6,-2.62,0,PI/2);B.add(rimG[0][0],chrome,0,1.6,-2.62,0,PI/2);for(const x of[-.3,.3])B.box(rust,.1,1.2,.12,x,1.6,-2.4);arches(B,rust,1.1,1.6,-1.55,.68,.82);spikes(B,2.55,.95,1);rear(B,-2.4);pipe=-2.2}
if(type==2){spec.rr=.72;spec.wx=1.3;B.loft(m,[[-2,.75,.6,1.1],[-.6,.85,.5,1.05],[.8,.65,.5,1.15],[2.3,.3,.65,.85]]);B.box(dark,1,.15,1,0,1.12,-.2);
for(const x of[-.78,.78]){B.tube(rust,[[x,.9,1.3],[x*.9,2,.3],[x*.9,2,-.9],[x,1,-2]],.07);B.tube(rust,[[x*.9,.9,-.3],[x*.9,2,-.3]]);B.box(dark,.45,.7,.15,x*.45,1.4,-.6,-.2)}
for(const z of[.3,-.9])B.tube(rust,[[-.7,2,z],[.7,2,z]]);B.add(cyl,dark,0,1.3,-1.5,0,0,PI/2,.35,1.1,.35);flag(b,-.7,-1.9,.5);rear(B,-2.04)}
if(type==3){coupeBody(B,m);blower(B,1.3);for(let i=0;i<6;i++)for(const x of[-.6,.6])B.add(cone,chrome,x,2.02,.05-i*.16,0,0,-x*.5,.07,.42,.07);B.ext(rust,[[2.45,.35],[3.15,.4],[2.75,.95],[2.45,1]],2.5,.05);spikes(B,2.9,.55,1);rear(B,-2.46)}
if(type==4){spec.zr=-1.85;B.ext(m,[[-.5,.7],[-.45,1.75],[.45,1.78],[.95,1.3],[2.35,1.15],[2.4,.65]],1.95,.1);B.box(glass,1.7,.38,.06,0,1.56,.73,-.82);B.box(dark,1.85,.2,3.2,0,.72,-1.4);
for(const x of[-.98,.98]){B.box(m,.14,.55,2.5,x,1.08,-1.8);B.tube(rust,[[x,1.3,-.7],[x*.9,2.1,-.75],[x*.9,2.1,-1.3],[x,1.3,-2.2]],.08)}B.tube(rust,[[-.88,2.1,-.75],[.88,2.1,-.75]],.08);B.box(m,1.95,.55,.14,0,1.08,-3.05);
for(const x of[-.45,.45])B.add(lathe([[0,0],[.32,0],[.36,.08],[.34,.3],[.36,.5],[.34,.72],[.36,.82],[0,.82]]),rust,x,.82,-2.4);arches(B,dark,1.04,1.45,-1.85,.55,.69);rear(B,-3.13);spikes(B,2.45,.65,1);pipe=-3}
if(type==5){spec.wx=1.38;B.loft(m,[[-2.3,1.2,.55,1.3],[-1.3,1.25,.5,1.25],[0,.9,.45,1.1],[1.5,.95,.42,.82],[2.6,.7,.42,.58]]);B.loft(glass,[[-.7,.62,1.1,1.55],[.1,.6,1.1,1.55],[.9,.5,.9,1]]);
for(const x of[-.5,.5]){blower(B,-1.6,x||1);B.box(chrome,.34,.2,.4,x,1.6,-1.55);B.add(cyl,cavity,x,1.71,-1.55,0,0,0,.14,.04,.14);B.box(rust,.1,.5,.2,x*1.8,1.45,-2.2)}B.box(m,2.5,.08,.45,0,1.72,-2.25,-.12);arches(B,m,1.22,1.45,-1.45,.55,.68);rear(B,-2.32)}
const flames=[];for(let i=0;i<4;i++){const x=(i-1.5)*.24;B.add(pipeG,chrome,x,.62,pipe,-PI/2);B.add(disc,cavity,x,.62,pipe-.45,0,PI,0,.066,.066,1);
const f=new THREE.Group();f.position.set(x,.62,pipe-.6);part(f,cone,flameOut,.13,1.6,.13,0,0,-.8,-PI/2).castShadow=false;part(f,cone,flameIn,.065,.9,.065,0,0,-.45,-PI/2).castShadow=false;f.visible=false;b.add(f);flames.push(f)}
B.flush(b);
for(const x of[-.72,.72]){const lens=part(g,new THREE.SphereGeometry(.14,12,8),headlightLensM,.85,.85,.5,x,.94,2.34);lens.castShadow=false;lens.receiveShadow=false}
const wheels=[],links=[];for(let i=0;i<4;i++){const x=i%2?spec.wx:-spec.wx,z=i<2?spec.zf:spec.zr,R=i<2?spec.rf:spec.rr,w=new THREE.Group(),spin=new THREE.Group(),rim=new THREE.Group();w.position.set(x,R,z);w.scale.setScalar(R/.55);w.add(spin);spin.add(rim);if(x<0)rim.rotation.y=PI;
part(spin,tireG,rubber,1,1,1,0,0,0);for(const[gm,mt]of rimG)part(rim,gm,mt,1,1,1,0,0,0);part(w,cyl,rust,.3,.06,.3,x>0?-.06:.06,0,0,0,0,PI/2);part(w,box,dark,.08,.16,.24,0,.24,-.06);g.add(w);wheels.push(w);
links.push([part(g,cyl,dark,.06,1,.06,0,0,0),part(g,coil,chrome,1,1,1,0,0,0)])}
scene.add(g);return{g,b,wheels,flames,links,spec,pos:new V(),vel:new V(),hs:[0,0,0,0],comp:[0,0,0,0]}}
const cars=[0,1,2,3,4,5].map(makeCar),me=cars[0];

/* FLAMETHROWER FIRE: turbulent tapered volume, temperature ramp, soft silhouette */
const fireG=new THREE.CylinderGeometry(.5,.5,1,24,32,true).translate(0,.5,0);
const fireM=(core)=>new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,uniforms:{t:time,core:{value:core}},
vertexShader:`uniform float t,core;varying vec3 q,n,e;varying float h;
float H(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
float N(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(H(i),H(i+vec3(1,0,0)),f.x),mix(H(i+vec3(0,1,0)),H(i+vec3(1,1,0)),f.x),f.y),mix(mix(H(i+vec3(0,0,1)),H(i+vec3(1,0,1)),f.x),mix(H(i+vec3(0,1,1)),H(i+1.),f.x),f.y),f.z);}
void main(){h=position.y;float ph=instanceMatrix[3].x;vec2 d=normalize(position.xz);
float w=N(vec3(d*2.,h*7.-t*11.+ph))*.7+N(vec3(d*4.5,h*15.-t*19.))*.3;
float rad=mix(.05,.95,pow(h,.7))*(1.-smoothstep(.72,1.,h)*.75)*(.55+w*.9)*mix(1.,.55,core);
vec3 p=vec3(d.x*rad,h*(1.+(w-.5)*.25*h),d.y*rad);
p.x+=sin(t*13.+h*9.+ph)*.16*h*h;p.z+=cos(t*11.+h*7.+ph)*.16*h*h;
vec4 wp=modelMatrix*instanceMatrix*vec4(p,1.);wp.y+=h*h*h*1.5;q=vec3(d*2.5,h*5.-t*9.+ph);
n=normalize(mat3(modelMatrix*instanceMatrix)*vec3(d.x,0.,d.y));e=cameraPosition-wp.xyz;gl_Position=projectionMatrix*viewMatrix*wp;}`,
fragmentShader:`uniform float core;varying vec3 q,n,e;varying float h;
float H(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
float N(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(H(i),H(i+vec3(1,0,0)),f.x),mix(H(i+vec3(0,1,0)),H(i+vec3(1,1,0)),f.x),f.y),mix(mix(H(i+vec3(0,0,1)),H(i+vec3(1,0,1)),f.x),mix(H(i+vec3(0,1,1)),H(i+1.),f.x),f.y),f.z);}
void main(){float f=N(q*1.6)*.6+N(q*3.7)*.3+N(q*8.)*.1,heat=clamp(1.15-h*1.1+(f-.5)*1.3+core*.25,0.,1.);
vec3 c=mix(vec3(.25,.02,0.),vec3(1.5,.28,.02),smoothstep(.05,.45,heat));c=mix(c,vec3(2.3,1.05,.12),smoothstep(.45,.75,heat));c=mix(c,vec3(2.6,2.,1.),smoothstep(.8,1.,heat));
c=mix(c,vec3(.25,.45,1.6),(1.-smoothstep(0.,.07,h))*.7);
float a=smoothstep(.22+h*.3,.68,f+(1.-h)*.45)*pow(abs(dot(normalize(n),normalize(e))),mix(1.3,.6,core))*(1.-smoothstep(.78,1.,h))*smoothstep(0.,.03,h);
gl_FragColor=vec4(c,a*.85);}`});
const fireOuter=fireM(0),fireCore=fireM(1);

/* TRACK BUILDER */
let roadMesh,terrM,scenery=null,pools=[],T,S=[],world,water,props=[],ramps=[],crowd=[],crowdSites=[],crowdBodies,crowdHeads,crowdHelmets,crowdArms,crowdForearms,crowdHands,crowdLegs,crowdShins,crowdVests,crowdShoulders,crowdMasks,crowdMaskSlits,crowdPacks,crowdFuelTanks,crowdCapes,crowdContact,crowdScarves,crowdGoggles,crowdDrums,crowdCans,crowdNozzles,crowdFlames,crowdFlameCore,crowdFireballs,crowdFireballCore,crowdSiteDecks,crowdSiteBars,crowdSiteRocks,crowdSiteBarricades,crowdSiteWheels,crowdFireLights=[],lampSites=[],lampPool=[],H=null;
const dayFogColor=new THREE.Color(),nightFogColor=new THREE.Color(0x101a2d),daySunColor=new THREE.Color(0xffb368),nightSunColor=new THREE.Color(0x8da9df),dayHemiColor=new THREE.Color(0xffd2a0),nightHemiColor=new THREE.Color(0x7f9bcf),dayGroundColor=new THREE.Color(0x5a2a18),nightGroundColor=new THREE.Color(0x101522);
function updateNightLighting(){
 const blend=nightState.value;
 if(T){scene.fog.color.copy(dayFogColor).lerp(nightFogColor,blend);scene.fog.density=T.den*(1-.12*blend)}
 lightDir.lerpVectors(sunDir,moonDir,blend).normalize();
 sun.color.copy(daySunColor).lerp(nightSunColor,blend);sun.intensity=3.2-2.55*blend;
 hemi.color.copy(dayHemiColor).lerp(nightHemiColor,blend);hemi.groundColor.copy(dayGroundColor).lerp(nightGroundColor,blend);hemi.intensity=.7-.38*blend;
 lampBulbM.emissiveIntensity=.8*blend;
}
const rockG=new THREE.DodecahedronGeometry(1,2),rockM=new THREE.MeshStandardMaterial({color:0x8d4228,normalMap,roughness:.95,flatShading:true}),terrN=normalMap.clone();
const rockVertices=rockG.attributes.position;for(let i=0;i<rockVertices.count;i++){const x=rockVertices.getX(i),y=rockVertices.getY(i),z=rockVertices.getZ(i),shape=1+.09*sin(x*11+y*13+z*7)+.035*sin(x*27-y*17+z*19);rockVertices.setXYZ(i,x*shape,y*shape,z*shape)}rockG.computeVertexNormals();terrN.repeat.set(130,130);
const GS=300,CELL=1120/GS;
function nearest(x,z,hint=-1){let best=0,bd=1e12;const from=hint<0?0:hint-12,to=hint<0?N:hint+13;for(let k=from;k<to;k++){const i=(k+N)%N,s=S[i],d=(s.x-x)**2+(s.z-z)**2;if(d<bd){bd=d;best=i}}return hint>=0&&bd>900?nearest(x,z):best}
function roadY(x,z,i){const s=S[i],a=(x-s.x)*s.dir.x+(z-s.z)*s.dir.z,q=S[(i+(a>0?1:N-1))%N];return s.y+(q.y-s.y)*clamp(abs(a)/hypot(q.x-s.x,q.z-s.z),0,1)}
function terrainH(x,z,i){const s=S[i],d=hypot(x-s.x,z-s.z);for(const r of ramps){const dx=x-r.x,dz=z-r.z,along=dx*r.fx+dz*r.fz,across=-dx*r.fz+dz*r.fx;if(abs(across)<r.width*.62&&along>=r.length*.5-2&&along<=r.length*.5+r.gap+2)return roadY(x,z,i)-45}
const w=smooth(TRACK_LIMIT+1,TRACK_LIMIT+14,d),strata=Math.floor(fbm(x/32,z/32)*9)/9,ridge=1-abs(noise(x/7,z/7)*2-1);let pit=0;for(const q of pools)pit=max(pit,1-smooth(POOL_R*.8,POOL_R*1.05,hypot(x-q.x,z-q.z)));if(pit>0)return min(roadY(x,z,i)-.12,roadY(x,z,i)-.12+(-1.9-roadY(x,z,i))*pit);
return roadY(x,z,i)-.12+smooth(16,30,d)*(fbm(x/28,z/28)-.45)*T.dune+w*T.wall*(.3+strata*1.2)+w*ridge*ridge*5}
// wheels, props and visuals all sample the same road plane or terrain triangles
const rampTop=(r,along,x,z,i)=>roadY(x,z,i)+.07+r.height*clamp((along+r.length*.5)/r.length,0,1);
function ground(x,z,hint=-1){const i=nearest(x,z,hint),s=S[i];for(const r of ramps){const dx=x-r.x,dz=z-r.z,along=dx*r.fx+dz*r.fz,across=-dx*r.fz+dz*r.fx,h=r.length*.5;if(abs(across)>r.width*.5||along<-h||along>=h+r.gap)continue;return along>=h?roadY(x,z,i)-45:rampTop(r,along,x,z,i)}
if((x-s.x)**2+(z-s.z)**2<(ROAD_HALF-1.5)**2){return roadY(x,z,i)+.07}
const gx=clamp((x+560)/CELL,0,GS-.001),gz=clamp((z+560)/CELL,0,GS-.001),ix=gx|0,iz=gz|0,u=gx-ix,v=gz-iz,n=GS+1,a=iz*n+ix;
return u+v<1?H[a]+(H[a+1]-H[a])*u+(H[a+n]-H[a])*v:H[a+n+1]+(H[a+n]-H[a+n+1])*(1-u)+(H[a+1]-H[a+n+1])*(1-v)}
function mesh(geo,mat,cast){const m=new THREE.Mesh(geo,mat);m.receiveShadow=true;m.castShadow=!!cast;world.add(m);return m}
const RAMP_STATIONS=[[72,272],[70,270],[82,282],[68,268]],cliffFloorM=new THREE.MeshStandardMaterial({color:0x241611,roughness:1});
const crowdBodyG=new THREE.CapsuleGeometry(.29,.6,4,8),crowdLimbG=new THREE.CylinderGeometry(.11,.17,1,8),crowdLegG=new THREE.CylinderGeometry(.14,.21,1,8),crowdHeadG=new THREE.SphereGeometry(.35,10,8),crowdHelmetG=new THREE.DodecahedronGeometry(.4,0),crowdShoulderG=new THREE.SphereGeometry(1,10,8),crowdMaskG=new THREE.SphereGeometry(1,10,8),crowdDrumG=new THREE.CylinderGeometry(1,1,.28,10),crowdCanG=new THREE.LatheGeometry([[0,0],[.16,0],[.22,.04],[.22,.08],[.19,.12],[.19,.54],[.22,.58],[.22,.62],[.16,.66],[0,.66]].map(p=>new THREE.Vector2(...p)),16),crowdGoggleG=new THREE.TorusGeometry(.28,.055,6,12),crowdScarfG=new THREE.TorusGeometry(1,.15,6,12),crowdTankG=new THREE.CylinderGeometry(.18,.22,.62,8),crowdCapeG=new THREE.PlaneGeometry(.8,1.15,1,2),crowdContactG=new THREE.PlaneGeometry(1,1),crowdWeaponG=new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new V(0,0,0),new V(0,0,.26),new V(0,.035,.68),new V(0,.02,1.05)]),16,.075,8,false);
const crowdFlameG=(()=>{const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute([-.5,0,0,.5,0,0,.38,1,.03,-.3,1,-.04,0,0,-.5,0,0,.5,.03,1,.38,-.04,1,-.3],3));g.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,1,0,1,1,0,1,0,0,1,0,1,1,0,1],2));g.setIndex([0,1,2,0,2,3,4,5,6,4,6,7]);g.computeVertexNormals();return g})();
const crowdPbrMap=canvasTex(128,pixels((x,y)=>{const n=fbm(x/13,y/13),wear=hash(x,y);return[0,38+n*70,190+wear*55]})),crowdSiltTex=canvasTex(256,pixels((x,y)=>{const n=fbm(x/18,y/18),g=hash(x,y);return[116+n*72+g*35,92+n*54+g*38,58+n*34+g*24]}),5),crowdCanTex=canvasTex(128,(g,s)=>{g.fillStyle='#aaa99e';g.fillRect(0,0,s,s);g.fillStyle='#a83c20';g.fillRect(0,s*.2,s,s*.22);g.fillStyle='#e2c898';g.fillRect(0,s*.275,s,s*.045);g.fillStyle='#25211b';g.fillRect(0,s*.57,s,s*.075);g.fillStyle='#d5cec0';g.fillRect(s*.12,s*.09,s*.76,s*.045);g.fillRect(s*.12,s*.86,s*.76,s*.045);for(let x=10;x<s;x+=19){g.fillStyle='#766d5d';g.fillRect(x,s*.36,2,s*.18)}});
crowdCanTex.colorSpace=THREE.SRGBColorSpace;
crowdSiltTex.colorSpace=THREE.SRGBColorSpace;
const crowdClothM=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.98,roughnessMap:rustMap}),crowdSkinM=new THREE.MeshStandardMaterial({color:0x986c49,roughness:.9}),crowdHelmetM=new THREE.MeshStandardMaterial({color:0x342820,roughness:.96,roughnessMap:rustMap}),crowdDrumM=new THREE.MeshStandardMaterial({color:0x704027,roughness:.94,roughnessMap:rustMap}),crowdCanM=rim(new THREE.MeshStandardMaterial({color:0xc1bba8,metalness:.88,roughness:.24,roughnessMap:crowdPbrMap,metalnessMap:crowdPbrMap,emissive:0x241709,emissiveIntensity:.3})),crowdArmorM=new THREE.MeshStandardMaterial({color:0x56352a,roughness:.92,roughnessMap:rustMap,metalnessMap:rustMap}),crowdMaskM=rim(new THREE.MeshStandardMaterial({color:0xc3bca8,metalness:.92,roughness:.18,roughnessMap:crowdPbrMap,metalnessMap:crowdPbrMap})),crowdScarfM=new THREE.MeshStandardMaterial({color:0xa6442a,roughness:1}),crowdToolM=rim(new THREE.MeshStandardMaterial({color:0x9a8d75,metalness:.83,roughness:.28,roughnessMap:crowdPbrMap,metalnessMap:crowdPbrMap})),crowdCapeM=new THREE.MeshStandardMaterial({color:0x9b321c,emissive:0x461006,emissiveIntensity:.42,roughness:1,side:THREE.DoubleSide}),crowdContactM=new THREE.MeshBasicMaterial({map:canvasTex(64,(g)=>{const r=g.createRadialGradient(32,32,1,32,32,32);r.addColorStop(0,'#0009');r.addColorStop(1,'#0000');g.fillStyle=r;g.fillRect(0,0,64,64)}),transparent:true,opacity:.38,depthWrite:false}),crowdSiltM=new THREE.MeshStandardMaterial({map:crowdSiltTex,normalMap:normalMap,normalScale:new THREE.Vector2(.42,.42),roughness:.98,roughnessMap:rustMap,metalnessMap:rustMap}),crowdDeckM=new THREE.MeshStandardMaterial({color:0x4c3424,map:crowdSiltTex,normalMap,roughness:.97,roughnessMap:rustMap,metalnessMap:rustMap}),crowdSteelM=new THREE.MeshStandardMaterial({color:0x795032,metalness:.48,roughness:.82,normalMap,roughnessMap:rustMap,metalnessMap:rustMap});
crowdCanM.map=crowdCanTex;crowdCanM.color.set(0xffffff);crowdCanM.metalness=.74;crowdCanM.roughness=.3;
const crowdSkinArmorM=new THREE.MeshStandardMaterial({color:0x514034,roughness:.9,roughnessMap:rustMap,metalnessMap:rustMap}),crowdMaskSlitM=new THREE.MeshBasicMaterial({color:0x17130f}),crowdScarfBackM=new THREE.MeshStandardMaterial({color:0xb44122,emissive:0x6a1609,emissiveIntensity:.52,roughness:1,side:THREE.DoubleSide});
function addRamp(r){
 const half=r.length/2,side=r.width/2,positions=[],colors=[],topColor=new THREE.Color(T.sand).multiplyScalar(.8),sideColor=new THREE.Color(0x633822),stripeColor=new THREE.Color(0xe08742);
 const point=(along,across,lift=0)=>{const x=r.x+r.fx*along-r.fz*across,z=r.z+r.fz*along+r.fx*across;return[x,roadY(x,z,nearest(x,z,r.index))+lift,z]};
 const tri=(a,b,c,color)=>{for(const p of[a,b,c]){positions.push(...p);colors.push(color.r,color.g,color.b)}};
 const top=(al,ac,l=0)=>point(al,ac,.07+r.height*(al+half)/r.length+l);
 for(let k=0;k<16;k++){const a=-half+r.length*k/16,b=a+r.length/16;for(let q=0;q<6;q++){const c=-side+r.width*q/6,d=c+r.width/6;tri(top(a,c),top(a,d),top(b,c),topColor);tri(top(a,d),top(b,d),top(b,c),topColor)}
  for(const e of[-side,side]){tri(point(a,e,-.3),point(b,e,-.3),top(a,e),sideColor);tri(point(b,e,-.3),top(b,e),top(a,e),sideColor)}}
 for(let q=0;q<6;q++){const c=-side+r.width*q/6,d=c+r.width/6;tri(point(half,c,-.3),point(half,d,-.3),top(half,c),sideColor);tri(point(half,d,-.3),top(half,d),top(half,c),sideColor)}
 for(let i=1;i<=4;i++){const a=-half+r.length*i/5,b=a+.24,h1=r.height*(a+half)/r.length+.13,h2=r.height*(b+half)/r.length+.13,l=point(a,-side+.5,h1),rr=point(a,side-.5,h1),ln=point(b,-side+.5,h2),rn=point(b,side-.5,h2);tri(l,rr,ln,stripeColor);tri(rr,rn,ln,stripeColor)}
 const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));geo.computeVertexNormals();
 mesh(geo,new THREE.MeshStandardMaterial({vertexColors:true,roughness:.96,flatShading:true,side:THREE.DoubleSide}),true).userData.own=true;
 const yaw=Math.atan2(r.fx,r.fz),gapStart=point(half,0),gapEnd=point(half+r.gap,0),floor=point(half+r.gap/2,0,-43);
 part(world,box,rockM,r.width,44,.65,gapStart[0],gapStart[1]-22,gapStart[2],0,yaw);
 part(world,box,rockM,r.width,44,.65,gapEnd[0],gapEnd[1]-22,gapEnd[2],0,yaw);
 part(world,box,cliffFloorM,r.width,.4,r.gap,floor[0],floor[1],floor[2],0,yaw)
}
function buildCrowd(){
 crowd=[];crowdSites=[];
 const crowdSpacing=hypot(S[1].x-S[0].x,S[1].z-S[0].z);
 for(let index=18;index<N;index+=20){const s=S[index],yaw=Math.atan2(s.dir.x,s.dir.z);for(const side of[-1,1]){
  const x=s.x-s.dir.z*side*16.5,z=s.z+s.dir.x*side*16.5,type=((index/20|0)+(side>0?1:0))%3,y=ground(x,z,index),rise=[1.42,2.02,1.32][type],site={index,side,x,z,y,yaw,type,rise};crowdSites.push(site);
  for(let member=0;member<4;member++){const along=(member-1.5)*2.65,lateral=member===3?-side*1.15:side*(member%2?1.15:-1.15),px=x+cos(yaw)*lateral+sin(yaw)*along,pz=z-sin(yaw)*lateral+cos(yaw)*along,sample=(index+Math.round(along/max(crowdSpacing,1))+N)%N,trackPoint=S[sample];crowd.push({index:sample,x:px,z:pz,y:y+rise,yaw:Math.atan2(trackPoint.x-px,trackPoint.z-pz),site:site,phase:hash(sample,member+trackNo*5)*PI*2,role:['drummer','thrower','cheer','flamer'][member],nextThrow:time.value+2+hash(sample,member+5)*5,flightStart:0,flightDuration:1.12,target:null,trailAt:0})}
 }}
 const count=crowd.length,sites=crowdSites.length,throwers=crowd.filter(a=>a.role==='thrower').length,flamers=crowd.filter(a=>a.role==='flamer').length;
 crowdBodies=new THREE.InstancedMesh(crowdBodyG,crowdClothM,count);crowdHeads=new THREE.InstancedMesh(crowdHeadG,crowdSkinM,count);crowdHelmets=new THREE.InstancedMesh(crowdHelmetG,crowdHelmetM,count);crowdArms=new THREE.InstancedMesh(crowdLimbG,crowdSkinM,count*2);crowdForearms=new THREE.InstancedMesh(crowdLimbG,crowdSkinArmorM,count*2);crowdHands=new THREE.InstancedMesh(crowdShoulderG,crowdSkinArmorM,count*2);crowdLegs=new THREE.InstancedMesh(crowdLegG,crowdClothM,count*2);crowdShins=new THREE.InstancedMesh(crowdLegG,crowdSkinArmorM,count*2);crowdVests=new THREE.InstancedMesh(box,crowdArmorM,count);crowdShoulders=new THREE.InstancedMesh(crowdShoulderG,crowdSteelM,count*2);crowdMasks=new THREE.InstancedMesh(crowdMaskG,crowdMaskM,count);crowdMaskSlits=new THREE.InstancedMesh(box,crowdMaskSlitM,count);crowdPacks=new THREE.InstancedMesh(box,crowdArmorM,count);crowdFuelTanks=new THREE.InstancedMesh(crowdTankG,crowdToolM,count*2);crowdCapes=new THREE.InstancedMesh(crowdCapeG,crowdScarfBackM,count);crowdContact=new THREE.InstancedMesh(crowdContactG,crowdContactM,count);crowdScarves=new THREE.InstancedMesh(crowdScarfG,crowdScarfM,count);crowdGoggles=new THREE.InstancedMesh(crowdGoggleG,crowdMaskSlitM,count);crowdDrums=new THREE.InstancedMesh(crowdDrumG,crowdDrumM,count);crowdCans=new THREE.InstancedMesh(crowdCanG,crowdCanM,throwers);crowdCans.frustumCulled=false;crowdNozzles=new THREE.InstancedMesh(crowdWeaponG,crowdToolM,flamers);crowdFlames=new THREE.InstancedMesh(fireG,fireOuter,flamers);crowdFlameCore=new THREE.InstancedMesh(fireG,fireCore,flamers);crowdFireballs=new THREE.InstancedMesh(fireballG,fireballOuterM,flamers);crowdFireballCore=new THREE.InstancedMesh(fireballG,fireballCoreM,flamers);crowdFireballs.frustumCulled=crowdFireballCore.frustumCulled=false;
 crowdSiteDecks=new THREE.InstancedMesh(box,crowdDeckM,sites);crowdSiteBars=new THREE.InstancedMesh(cyl,crowdSteelM,sites*8);crowdSiteRocks=new THREE.InstancedMesh(rockG,rockM,sites);crowdSiteBarricades=new THREE.InstancedMesh(box,crowdSteelM,sites*2);crowdSiteWheels=new THREE.InstancedMesh(tor,rubber,sites*2);
 const meshes=[crowdBodies,crowdHeads,crowdHelmets,crowdArms,crowdForearms,crowdHands,crowdLegs,crowdShins,crowdVests,crowdShoulders,crowdMasks,crowdMaskSlits,crowdPacks,crowdFuelTanks,crowdCapes,crowdContact,crowdScarves,crowdGoggles,crowdDrums,crowdCans,crowdNozzles,crowdFlames,crowdFlameCore,crowdFireballs,crowdFireballCore,crowdSiteDecks,crowdSiteBars,crowdSiteRocks,crowdSiteBarricades,crowdSiteWheels];
 for(const m of meshes){m.castShadow=false;m.receiveShadow=false;world.add(m)}
 for(const m of[crowdSiteDecks,crowdSiteRocks,crowdSiteBarricades]){m.castShadow=true;m.receiveShadow=true}
 const put=(m,k,x,y,z,sx,sy,sz,ry=0,rx=0,rz=0)=>{dummy.position.set(x,y,z);dummy.rotation.set(rx,ry,rz);dummy.scale.set(sx,sy,sz);dummy.updateMatrix();m.setMatrixAt(k,dummy.matrix)};
 const bar=(m,k,x1,y1,z1,x2,y2,z2,r=.1)=>{dummy.position.set((x1+x2)/2,(y1+y2)/2,(z1+z2)/2);axis.set(x2-x1,y2-y1,z2-z1);const len=axis.length();dummy.quaternion.setFromUnitVectors(UP,axis.normalize());dummy.scale.set(r,len,r);dummy.updateMatrix();m.setMatrixAt(k,dummy.matrix)};
 const local=(site,lx,lz)=>[site.x+cos(site.yaw)*lx+sin(site.yaw)*lz,site.z-sin(site.yaw)*lx+cos(site.yaw)*lz];
 crowdSites.forEach((site,i)=>{const groundY=site.y;
  if(site.type===0){const deckY=groundY+1.22,p=local(site,0,0);put(crowdSiteDecks,i,p[0],deckY,p[1],5.8,.24,10.2,site.yaw);
   for(let q=0;q<4;q++){const lx=q%2?2.55:-2.55,lz=q<2?-4.6:4.6,base=local(site,lx,lz),top=local(site,lx,lz);bar(crowdSiteBars,i*8+q,base[0],groundY+.04,base[1],top[0],deckY-.08,top[1],.13)}
   const braces=[[-2.55,-4.6,2.55,-4.6],[-2.55,4.6,2.55,4.6],[-2.55,-4.6,-2.55,4.6],[2.55,-4.6,2.55,4.6]];
   braces.forEach((b,q)=>{const a=local(site,b[0],b[1]),z=local(site,b[2],b[3]);bar(crowdSiteBars,i*8+4+q,a[0],groundY+.28,a[1],z[0],deckY+.02,z[1],.09)})
  }else{put(crowdSiteDecks,i,site.x,groundY,site.z,0,0,0,site.yaw);for(let q=0;q<8;q++)put(crowdSiteBars,i*8+q,site.x,groundY,site.z,0,0,0,site.yaw)}
  if(site.type===1)put(crowdSiteRocks,i,site.x,groundY+.03,site.z,5.4,1.98,5.2,site.yaw,.05*site.side,.08);
  else put(crowdSiteRocks,i,site.x,groundY,site.z,0,0,0,site.yaw);
  if(site.type===2){for(let q=0;q<2;q++){const p=local(site,0,q?-.42:.42),scale=q?1:1;put(crowdSiteBarricades,i*2+q,p[0],groundY+(q?.92:.55),p[1],5.4,q?.22:.8,.68,site.yaw,0,q?.06:0)}for(let q=0;q<2;q++){const p=local(site,q?2.65:-2.65,.0);put(crowdSiteWheels,i*2+q,p[0],groundY+.42,p[1],.58,.58,.22,site.yaw,PI/2)}}
  else for(let q=0;q<2;q++){const p=local(site,0,0);put(crowdSiteBarricades,i*2+q,p[0],groundY,p[1],0,0,0,site.yaw);put(crowdSiteWheels,i*2+q,p[0],groundY,p[1],0,0,0,site.yaw)}
 });
 crowdFireLights=[];for(let i=0;i<2;i++){const light=new THREE.PointLight(0xff7629,0,18,2);light.castShadow=false;world.add(light);crowdFireLights.push(light)}
 for(const m of meshes)m.instanceMatrix.needsUpdate=true;
 updateCrowd(true)
}
const crowdBoneAxis=new V(),crowdBoneUp=new V(0,1,0),crowdWeaponAxis=new V(),crowdWeaponLocal=new V(0,0,1),crowdFireballForward=new V(0,0,1);
function crowdBone(mesh,index,ax,ay,az,bx,by,bz,scale=1){dummy.position.set((ax+bx)/2,(ay+by)/2,(az+bz)/2);crowdBoneAxis.set(bx-ax,by-ay,bz-az);const length=crowdBoneAxis.length();dummy.quaternion.setFromUnitVectors(crowdBoneUp,crowdBoneAxis.normalize());dummy.scale.set(scale,length,scale);dummy.updateMatrix();mesh.setMatrixAt(index,dummy.matrix)}
function updateCrowd(initialize=false){
 if(!crowd.length)return;const t=time.value;let canIndex=0,flameIndex=0;
 for(let i=0;i<crowd.length;i++){const a=crowd[i],bob=sin(t*2+a.phase)*.025,sy=sin(a.yaw),cy=cos(a.yaw),sideX=cy,sideZ=-sy;
  const wait=a.nextThrow-t,windup=a.role==='thrower'?1-smooth(0,1.25,wait):0,follow=a.role==='thrower'&&a.target?clamp((t-a.flightStart)*1.5,0,1):0,lean=a.role==='thrower'?.18*windup-.12*follow:a.role==='flamer'?.08:0;
  dummy.position.set(a.x,a.y+1.02+bob,a.z);dummy.rotation.set(lean,a.yaw,0);dummy.scale.set(.92,1.08,.88);dummy.updateMatrix();crowdBodies.setMatrixAt(i,dummy.matrix);
  dummy.position.set(a.x,a.y+1.82+bob,a.z);dummy.rotation.set(0,a.yaw,0);dummy.scale.set(.34,.34,.31);dummy.updateMatrix();crowdHeads.setMatrixAt(i,dummy.matrix);
  if(initialize){
   dummy.position.set(a.x,a.y+2.07+bob,a.z);dummy.scale.set(.38,.23,.35);dummy.updateMatrix();crowdHelmets.setMatrixAt(i,dummy.matrix);
   dummy.position.set(a.x+sy*.29,a.y+1.82+bob,a.z+cy*.29);dummy.rotation.set(0,a.yaw,0);dummy.scale.set(.235,.18,.12);dummy.updateMatrix();crowdMasks.setMatrixAt(i,dummy.matrix);
   dummy.position.set(a.x+sy*.38,a.y+1.86+bob,a.z+cy*.38);dummy.rotation.set(0,a.yaw,0);dummy.scale.set(.22,.035,.025);dummy.updateMatrix();crowdMaskSlits.setMatrixAt(i,dummy.matrix);
   dummy.position.set(a.x+sy*.34,a.y+1.88+bob,a.z+cy*.34);dummy.rotation.set(0,a.yaw,0);dummy.scale.set(.24,.1,.06);dummy.updateMatrix();crowdGoggles.setMatrixAt(i,dummy.matrix);
   dummy.position.set(a.x+sy*.11,a.y+1.08+bob,a.z+cy*.11);dummy.rotation.set(0,a.yaw,0);dummy.scale.set(.48,.55,.28);dummy.updateMatrix();crowdVests.setMatrixAt(i,dummy.matrix);
   dummy.position.set(a.x-sideX*.38,a.y+1.51+bob,a.z-sideZ*.38);dummy.rotation.set(.05,a.yaw,-.08);dummy.scale.set(.38,.23,.34);dummy.updateMatrix();crowdShoulders.setMatrixAt(i*2,dummy.matrix);
   dummy.position.set(a.x+sideX*.38,a.y+1.51+bob,a.z+sideZ*.38);dummy.rotation.set(-.04,a.yaw,.08);dummy.scale.set(.38,.23,.34);dummy.updateMatrix();crowdShoulders.setMatrixAt(i*2+1,dummy.matrix);
   dummy.position.set(a.x-sy*.42,a.y+1.12+bob,a.z-cy*.42);dummy.rotation.set(0,a.yaw,0);dummy.scale.set(.38,.52,.24);dummy.updateMatrix();crowdPacks.setMatrixAt(i,dummy.matrix);
   dummy.position.set(a.x-sideX*.18-sy*.42,a.y+1.22+bob,a.z-sideZ*.18-cy*.42);dummy.rotation.set(0,a.yaw,0);dummy.scale.set(.8,.9,.8);dummy.updateMatrix();crowdFuelTanks.setMatrixAt(i*2,dummy.matrix);
   dummy.position.set(a.x+sideX*.18-sy*.42,a.y+1.22+bob,a.z+sideZ*.18-cy*.42);dummy.rotation.set(0,a.yaw,0);dummy.scale.set(.8,.9,.8);dummy.updateMatrix();crowdFuelTanks.setMatrixAt(i*2+1,dummy.matrix);
  }
  dummy.position.set(a.x-sy*.48,a.y+1.22+bob,a.z-cy*.48);dummy.rotation.set(.04*sin(t*2+a.phase),a.yaw,.12*sin(t*2.6+a.phase));dummy.scale.set(.85,.9,1);dummy.updateMatrix();crowdCapes.setMatrixAt(i,dummy.matrix);
  if(initialize){
   dummy.position.set(a.x,a.y+.025,a.z);dummy.rotation.set(-PI/2,a.yaw,0);dummy.scale.set(.95,.62,1);dummy.updateMatrix();crowdContact.setMatrixAt(i,dummy.matrix);
   dummy.position.set(a.x,a.y+1.55+bob,a.z);dummy.rotation.set(PI/2,a.yaw,0);dummy.scale.set(.3,.24,.21);dummy.updateMatrix();crowdScarves.setMatrixAt(i,dummy.matrix);
  }
  const phase=t*6+a.phase,drum=a.role==='drummer';
  for(let hand=0;hand<2;hand++){const k=i*2+hand,sign=hand?1:-1;let ex=sign*.48,ey=1.2,ez=.18,hx=sign*.52,hy=.98,hz=.34;
   if(drum){const hit=sin(phase+(hand?PI:0));ex=sign*.4;ey=1.18+max(0,hit)*.12;ez=.28;hx=sign*.36;hy=.89-max(0,hit)*.3;hz=.62}
   else if(a.role==='thrower'&&hand===1){ex=.42;ey=1.28+windup*.52-follow*.12;ez=-.05-windup*.52+follow*.72;hx=.48;hy=1.16+windup*.72-follow*.18;hz=-.16-windup*.62+follow*1.05}
   else if(a.role==='flamer'){ex=sign*.36;ey=1.23;ez=.45;hx=sign*.22;hy=1.18;hz=.94}
   else{const wave=sin(t*4+a.phase+(hand?PI:0));ex=sign*.48;ey=1.28+max(0,wave)*.26;ez=.1;hx=sign*.58;hy=1.2+max(0,wave)*.58;hz=.26}
   const sx0=a.x+sideX*sign*.29,sz0=a.z+sideZ*sign*.29,ex0=a.x+sideX*ex+sy*ez,ez0=a.z+sideZ*ex+cy*ez,hx0=a.x+sideX*hx+sy*hz,hz0=a.z+sideZ*hx+cy*hz;
   crowdBone(crowdArms,k,sx0,a.y+1.5+bob,sz0,ex0,a.y+ey+bob,ez0,.94);crowdBone(crowdForearms,k,ex0,a.y+ey+bob,ez0,hx0,a.y+hy+bob,hz0,.83);
   dummy.position.set(hx0,a.y+hy+bob,hz0);dummy.scale.set(.14,.13,.14);dummy.rotation.set(0,a.yaw,0);dummy.updateMatrix();crowdHands.setMatrixAt(k,dummy.matrix);
   const kneeX=a.x+sideX*sign*.17+sy*.04,kneeZ=a.z+sideZ*sign*.17+cy*.04,footX=a.x+sideX*sign*.2+sy*(sin(phase+hand*PI)*.06),footZ=a.z+sideZ*sign*.2+cy*(sin(phase+hand*PI)*.06);
   crowdBone(crowdLegs,k,a.x+sideX*sign*.17,a.y+.72+bob,a.z+sideZ*sign*.17,kneeX,a.y+.38+bob,kneeZ,.9);crowdBone(crowdShins,k,kneeX,a.y+.38+bob,kneeZ,footX,a.y+.12+bob,footZ,.78)
  }
  if(initialize){dummy.position.set(a.x+sy*.58,a.y+.98+bob,a.z+cy*.58);dummy.rotation.set(PI/2,a.yaw,0);dummy.scale.set(.34,.25,.26);dummy.updateMatrix();crowdDrums.setMatrixAt(i,dummy.matrix)}
  if(a.role==='thrower'){
   if(state==='race'&&!a.target&&t>=a.nextThrow){let targetCar=null,best=76*76;for(const car of cars){if(car.done)continue;const dx=car.pos.x-a.x,dz=car.pos.z-a.z,d=dx*dx+dz*dz;if(d<best){best=d;targetCar=car}}
    if(targetCar){const lead=a.flightDuration*.78;a.flightStart=t;a.target={x:targetCar.pos.x+targetCar.vel.x*lead,y:targetCar.pos.y+.7,z:targetCar.pos.z+targetCar.vel.z*lead};a.nextThrow=t+5.5+hash(a.index,i)*4}else a.nextThrow=t+2}
   if(a.target){const p=clamp((t-a.flightStart)/a.flightDuration,0,1),sx=a.x+sy*.45,sz=a.z+cy*.45,y0=a.y+1.66,target=a.target,y=y0+(target.y-y0)*p+5.5*4*p*(1-p);dummy.position.set(sx+(target.x-sx)*p,y,sz+(target.z-sz)*p);dummy.rotation.set(t*13,a.yaw+t*5,t*9,'YXZ');dummy.scale.setScalar(1.18);dummy.updateMatrix();crowdCans.setMatrixAt(canIndex,dummy.matrix);
    if(t>=a.trailAt){puff(dummy.position.x,y,dummy.position.z,.95,.7,.32,.22,.14);a.trailAt=t+.09}
    if(p>=1){a.target=null;a.nextThrow=t+4}
   }else{dummy.position.set(0,-100,0);dummy.scale.setScalar(0);dummy.updateMatrix();crowdCans.setMatrixAt(canIndex,dummy.matrix)}canIndex++
  }
  if(a.role==='flamer'){
   const dx=sin(a.yaw),dz=cos(a.yaw),firing=state==='race'&&(t+a.phase)%7.5<3.6,flicker=clamp(.82+.13*sin(t*39+a.phase)+.07*sin(t*61+a.phase*1.7),.55,1.08),sx=a.x+dx*.53,sz=a.z+dz*.53;
   if(initialize){dummy.position.set(sx,a.y+1.27,sz);crowdWeaponAxis.set(dx,0,dz).normalize();dummy.quaternion.setFromUnitVectors(crowdWeaponLocal,crowdWeaponAxis);dummy.scale.set(1,1,1);dummy.updateMatrix();crowdNozzles.setMatrixAt(flameIndex,dummy.matrix)}
   axis.set(dx,0,dz);dummy.position.set(sx,a.y+1.3,sz);dummy.quaternion.setFromUnitVectors(UP,axis);dummy.scale.set(firing?1.35*flicker:0,firing?8.8*flicker:0,firing?1.35*flicker:0);dummy.updateMatrix();crowdFlames.setMatrixAt(flameIndex,dummy.matrix);
   dummy.scale.set(firing?.72*flicker:0,firing?6.1*flicker:0,firing?.72*flicker:0);dummy.updateMatrix();crowdFlameCore.setMatrixAt(flameIndex,dummy.matrix);
   const burstX=sx+dx*8.3,burstZ=sz+dz*8.3;dummy.position.set(burstX,a.y+1.3+.14*sin(t*16+a.phase),burstZ);dummy.quaternion.setFromUnitVectors(crowdFireballForward,axis);dummy.scale.set(0,0,0);
   if(firing&&!initialize&&dx*dx+dz*dz&&hypot(me.pos.x-sx,me.pos.z-sz)<90){const d=5+random()*4;if(random()<.5)puff(sx+dx*d,a.y+1.4+random(),sz+dz*d,3,1.1,.15,5,5);if(random()<.25)puff(sx+dx*9,a.y+2.4,sz+dz*9,.09,.07,.06,3,2)}dummy.updateMatrix();crowdFireballs.setMatrixAt(flameIndex,dummy.matrix);
   dummy.scale.set(0,0,0);dummy.updateMatrix();crowdFireballCore.setMatrixAt(flameIndex,dummy.matrix);
   const ddx=me.pos.x-sx,ddz=me.pos.z-sz;if(firing&&ddx*ddx+ddz*ddz<48*48&&t>=a.trailAt){puff(burstX,a.y+1.3,burstZ,.95,.4,.1,.55,.3);puff(burstX-dx*1.1,a.y+1.5,burstZ-dz*1.1,.13,.14,.17,1.15,.42);a.trailAt=t+.12}
   flameIndex++
  }
 }
 if(!(frame%6)){for(let slot=0;slot<crowdFireLights.length;slot++){let best=-1,bestD=38*38;for(let i=0;i<crowd.length;i++){const a=crowd[i];if(a.role!=='flamer'||a.lightFrame===frame)continue;const dx=me.pos.x-a.x,dz=me.pos.z-a.z,d=dx*dx+dz*dz;if(d<bestD&&(t+a.phase)%7.5<3.6){bestD=d;best=i}}
   const light=crowdFireLights[slot];if(best<0){light.intensity=0;continue}const a=crowd[best];a.lightFrame=frame;const dx=sin(a.yaw),dz=cos(a.yaw),f=.82+.18*sin(t*41+a.phase);light.position.set(a.x+dx*4,a.y+.25,a.z+dz*4);light.intensity=3.4*f}}
 for(const m of[crowdBodies,crowdHeads,crowdArms,crowdForearms,crowdHands,crowdLegs,crowdShins,crowdCapes,crowdCans,crowdFlames,crowdFlameCore,crowdFireballs,crowdFireballCore])m.instanceMatrix.needsUpdate=true;
 if(initialize)for(const m of[crowdHelmets,crowdVests,crowdShoulders,crowdMasks,crowdMaskSlits,crowdPacks,crowdFuelTanks,crowdContact,crowdScarves,crowdGoggles,crowdDrums,crowdNozzles])m.instanceMatrix.needsUpdate=true
}
function buildStreetLamps(spacing){
 const step=max(1,Math.round(54/spacing)),records=[];
 for(let index=step>>1;index<N;index+=step){const s=S[index];for(const side of[-1,1]){
  const e=side*(ROAD_HALF+3.7),x=s.x-s.dir.z*e,z=s.z+s.dir.x*e,y=ground(x,z,index);
  records.push({index,side,x,z,y,inward:new V(s.dir.z*side,0,-s.dir.x*side)})
 }}
 const poles=new THREE.InstancedMesh(lampPoleG,lampMetalM,records.length),arms=new THREE.InstancedMesh(lampArmG,lampMetalM,records.length),shades=new THREE.InstancedMesh(lampShadeG,lampShadeM,records.length),bulbs=new THREE.InstancedMesh(lampBulbG,lampBulbM,records.length);
 for(const mesh of[poles,arms,shades,bulbs]){mesh.castShadow=false;mesh.receiveShadow=false}
 lampSites=[];
 for(let i=0;i<records.length;i++){const r=records[i],headX=r.x+r.inward.x*3.1,headZ=r.z+r.inward.z*3.1,headY=r.y+5.52;
  dummy.position.set(r.x,r.y+3.1,r.z);dummy.rotation.set(0,0,0);dummy.scale.set(1,6.2,1);dummy.updateMatrix();poles.setMatrixAt(i,dummy.matrix);
  dummy.position.set(r.x+r.inward.x*1.55,r.y+5.3,r.z+r.inward.z*1.55);dummy.quaternion.setFromUnitVectors(UP,r.inward);dummy.scale.set(1,3.1,1);dummy.updateMatrix();arms.setMatrixAt(i,dummy.matrix);
  dummy.position.set(headX,headY+.12,headZ);dummy.quaternion.identity();dummy.scale.set(1,1,1);dummy.updateMatrix();shades.setMatrixAt(i,dummy.matrix);
  dummy.position.set(headX,headY-.12,headZ);dummy.updateMatrix();bulbs.setMatrixAt(i,dummy.matrix);
  lampSites.push(new V(headX,headY-.12,headZ))
 }
 for(const mesh of[poles,arms,shades,bulbs])mesh.instanceMatrix.needsUpdate=true;
 world.add(poles,arms,shades,bulbs);lampPool=Array.from({length:12},()=>{const light=new THREE.PointLight(0xffd0a4,0,78,2);light.castShadow=false;light.userData.target=new V();light.userData.power=0;world.add(light);return light})
}
function updateStreetLampLighting(dt){
 if(!lampPool.length||!lampSites.length)return;
 if(!(frame%6)){
  const closest=lampSites.map(position=>({position,d:position.distanceToSquared(me.pos)})).sort((a,b)=>a.d-b.d).slice(0,lampPool.length);
  for(let i=0;i<lampPool.length;i++){const light=lampPool[i],site=closest[i];if(!site){light.userData.power=0;continue}
   light.userData.target.copy(site.position);const distance=Math.sqrt(site.d),fade=clamp(1-distance/78,0,1);light.userData.power=48*fade*fade*(3-2*fade)
  }
 }
 for(const light of lampPool){light.position.lerp(light.userData.target,min(1,dt*7));const target=light.userData.power*nightState.value;light.intensity+=(target-light.intensity)*min(1,dt*4)}
}
function build(n){T=TRACKS[n];
if(world){scene.remove(world);world.traverse(o=>{if(o.isInstancedMesh)o.dispose();if(o.userData.own){o.geometry.dispose();o.material.map?.dispose();o.material.dispose()}});water?.dispose();water?.geometry.dispose();water=null}
world=new THREE.Group();scene.add(world);scene.fog=new THREE.FogExp2(T.fog,T.den);dayFogColor.set(T.fog);
const curve=new THREE.CatmullRomCurve3(T.r.map((r0,i)=>{const r=r0*1.4,a=i/T.r.length*PI*2;return new V(cos(a)*r,0,sin(a)*r)}),true);
S=curve.getSpacedPoints(N).slice(0,N);S.forEach((s,i)=>{const u=i/N*PI*2;s.y=T.water?sin(u*5)*.7-.15:sin(u*T.k)*T.y;s.dir=S[0]});
S.forEach((s,i)=>s.dir=new V().subVectors(S[(i+1)%N],S[(i+N-1)%N]).setY(0).normalize());
const spacing=curve.getLength()/N;ramps=RAMP_STATIONS[n].map(index=>({index,x:S[index].x,z:S[index].z,fx:S[index].dir.x,fz:S[index].dir.z,spacing,length:22,height:4.2,gap:12,width:ROAD_HALF*2}));
S.spacing=curve.getLength()/N;pools=poolsFor(S,T.water);H=new Float32Array((GS+1)**2);const geo=new THREE.PlaneGeometry(1120,1120,GS,GS).rotateX(-PI/2),P=geo.attributes.position,col=new Float32Array(P.count*3),c=new THREE.Color(),sand=new THREE.Color(T.sand),mud=new THREE.Color(0x4a2a18),red=new THREE.Color(0x9a3a20),ochre=new THREE.Color(0xd08a4a);
for(let k=0;k<P.count;k++){const x=P.getX(k),z=P.getZ(k),i=nearest(x,z),s=S[i],y=terrainH(x,z,i),d=hypot(x-s.x,z-s.z);P.setY(k,y);H[k]=y;
c.copy(sand).multiplyScalar(.8+fbm(x/9,z/9)*.4);if(T.water)c.lerp(mud,smooth(.8,-.3,y));if(d>24)c.lerp(sin(y*.8+noise(x/20,z/20)*3)>0?red:ochre,smooth(24,32,d));if(d>22){const layer=abs(y/2.5-Math.round(y/2.5));c.multiplyScalar(.55+.45*(1-abs(noise(x/7,z/7)*2-1))).multiplyScalar(.84+.3*smooth(.03,.16,layer))}c.toArray(col,k*3)}
const crags=new THREE.InstancedMesh(rockG,rockM,260),rockTint=new THREE.Color();for(let i=0;i<260;i++){const q=S[(i*N/260|0)%N],e=(i%2?1:-1)*(25+hash(i,n)*6),x=q.x-q.dir.z*e,z=q.z+q.dir.x*e,sc=.6+hash(i,5)*1.3;dummy.position.set(x,ground(x,z)-sc*.35,z);dummy.rotation.set(hash(i,1),i,hash(i,2)*.6);dummy.scale.set(sc,sc*(1+hash(i,3)),sc);dummy.updateMatrix();crags.setMatrixAt(i,dummy.matrix);rockTint.setScalar(.78+hash(i,6)*.38);crags.setColorAt(i,rockTint)}dummy.scale.set(1,1,1);dummy.rotation.set(0,0,0);crags.instanceMatrix.needsUpdate=true;crags.instanceColor.needsUpdate=true;crags.castShadow=crags.receiveShadow=true;world.add(crags)
geo.setAttribute('color',new THREE.BufferAttribute(col,3));geo.computeVertexNormals();{const tm=mesh(geo,terrainMat(T));tm.userData.own=true;terrM=tm.material}
// road ribbon: ruts or cracked asphalt, soft sandy edges
const tex=canvasTex(256,(g,s)=>{g.fillStyle=T.road;g.fillRect(0,0,s,s);for(let i=0;i<2500;i++){g.fillStyle=i%2?'#0002':'#fd92';g.fillRect(random()*s,random()*s,3,3)}
if(T.asphalt){g.strokeStyle='#111';for(let i=0;i<14;i++){let x=random()*s,y=random()*s;g.beginPath();g.moveTo(x,y);for(let j=0;j<6;j++)g.lineTo(x+=random()*30-15,y+=random()*30);g.stroke()}g.fillStyle='#d9a441';g.fillRect(s/2-3,0,6,s/2)}
else{g.fillStyle='#2a100866';for(const x of[60,90,166,196])for(let y=0;y<s;y+=4)g.fillRect(x+sin(y*.05)*4,y,10,4)}
g.fillStyle='#f4dfae';g.fillRect(4,0,7,s);g.fillRect(s-11,0,7,s)});tex.colorSpace=THREE.SRGBColorSpace;
const rp=[],uv=[],ix=[];for(let i=0;i<=N;i++){const s=S[i%N];for(const e of[-ROAD_HALF,ROAD_HALF]){rp.push(s.x-s.dir.z*e,s.y+.07,s.z+s.dir.x*e);uv.push(e<0?0:1,i/4)}if(i<N&&!ramps.some(r=>{const along=((i-r.index+N)%N)*r.spacing;return along<r.length*.5+r.gap&&along+r.spacing>r.length*.5})){const a=i*2;ix.push(a,a+1,a+2,a+1,a+3,a+2)}}
const rg=new THREE.BufferGeometry();rg.setAttribute('position',new THREE.Float32BufferAttribute(rp,3));rg.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));rg.setIndex(ix);rg.computeVertexNormals();
roadMesh=mesh(rg,new THREE.MeshStandardMaterial({map:tex,normalMap:T.asphalt?normalMap:null,roughness:T.asphalt?.75:.95,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2})).userData.own=true;
const shoulderP=[],shoulderUv=[],shoulderIx=[];for(let i=0;i<=N;i++){const s=S[i%N];for(const side of[-1,1])for(const offset of[ROAD_HALF,SHOULDER_OUT]){const e=side*offset,x=s.x-s.dir.z*e,z=s.z+s.dir.x*e;shoulderP.push(x,ground(x,z,i%N)+.025,z);shoulderUv.push(offset/8,i/5)}
 if(i<N&&!ramps.some(r=>{const along=((i-r.index+N)%N)*r.spacing;return along<r.length*.5+r.gap&&along+r.spacing>r.length*.5})){for(let side=0;side<2;side++){const a=i*4+side*2,b=a+4;shoulderIx.push(a,a+1,b,a+1,b+1,b)}}}
const shoulderGeo=new THREE.BufferGeometry();shoulderGeo.setAttribute('position',new THREE.Float32BufferAttribute(shoulderP,3));shoulderGeo.setAttribute('uv',new THREE.Float32BufferAttribute(shoulderUv,2));shoulderGeo.setIndex(shoulderIx);shoulderGeo.computeVertexNormals();const shoulderMaterial=crowdSiltM.clone();shoulderMaterial.map=crowdSiltTex.clone();mesh(shoulderGeo,shoulderMaterial).userData.own=true;
ramps.forEach(addRamp);
// checkpoint posts and start gate
for(let i=0;i<CPS;i++){const s=S[i*N/CPS];for(const e of[-(ROAD_HALF+1),ROAD_HALF+1])part(world,box,i?rust:chrome,.4,i?3:8,.4,s.x-s.dir.z*e,s.y+(i?1.5:4),s.z+s.dir.x*e);if(i)part(world,box,rust,ROAD_HALF*2+2,.22,.28,s.x,s.y+3.15,s.z,0,Math.atan2(s.dir.x,s.dir.z))}
part(world,box,gateGlow,ROAD_HALF*2+2,.4,.24,S[0].x,S[0].y+7.6,S[0].z,0,Math.atan2(S[0].dir.x,S[0].dir.z));
props=[];
for(let i=14;i<N;i+=5){const s=S[i],crate=i%3==0,side=hash(i,n)>.5?1:-1,e=side*(crate?2+hash(i,7)*4:ROAD_HALF+3+hash(i,8)*5),x=s.x-s.dir.z*e,z=s.z+s.dir.x*e,y=ground(x,z);
if(crate){const m=mesh(box,rust,true);m.scale.set(1.3,1.3,1.3);m.position.set(x,y+.65,z);props.push({m,x,z,r:1,crate,t:0,index:i})}
else{const r=1+hash(i,9)*1.8,m=mesh(rockG,rockM,true);m.scale.set(r,r*.8,r);m.position.set(x,y+r*.3,z);props.push({m,x,z,r});
if(T.asphalt&&i%2){m.visible=false;const w=new THREE.Group();w.position.set(x,y,z);w.rotation.y=i;part(w,box,rust,2,1.1,4,0,.7,0,0,0,.2);part(w,box,dark,1.7,.9,1.6,0,1.6,-.4);part(w,tor,rubber,.6,.6,2,1.4,.3,1);world.add(w)}}}
const scrubCount=T.water?48:T.asphalt?56:76,scrub=new THREE.InstancedMesh(scrubG,scrubM,scrubCount);scrub.castShadow=false;scrub.receiveShadow=true;
for(let i=0;i<scrubCount;i++){const s=S[Math.floor(i*N/scrubCount)],e=(hash(i,n)>.5?1:-1)*(15+hash(i,7)*9),x=s.x-s.dir.z*e,z=s.z+s.dir.x*e,size=.7+hash(i,4)*.7;dummy.position.set(x,ground(x,z)+.05,z);dummy.rotation.set(0,hash(i,2)*PI*2,0);dummy.scale.setScalar(size);dummy.updateMatrix();scrub.setMatrixAt(i,dummy.matrix)}scrub.instanceMatrix.needsUpdate=true;world.add(scrub);buildCrowd();
if(T.water){// planar reflection with ripple distortion
const sh={uniforms:{color:{value:null},tDiffuse:{value:null},textureMatrix:{value:null},t:{value:0},night:nightState},
vertexShader:'uniform mat4 textureMatrix;varying vec4 v;varying vec3 w;void main(){v=textureMatrix*vec4(position,1.);w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}',
fragmentShader:'uniform sampler2D tDiffuse;uniform float t,night;varying vec4 v;varying vec3 w;void main(){vec4 q=v;q.xy+=vec2(sin(w.z*1.5+t*2.),cos(w.x*1.7+t*2.4))*.006*q.w;vec3 r=texture2DProj(tDiffuse,q).rgb;float f=pow(1.-abs(normalize(cameraPosition-w).y),3.);vec3 deep=mix(vec3(.018,.055,.075),vec3(.006,.014,.036),night);gl_FragColor=vec4(mix(deep,min(r,vec3(.72)),.2+.24*f),.22+.42*f);}'};
water=new Reflector(new THREE.PlaneGeometry(1120,1120),{shader:sh,textureWidth:512,textureHeight:512});water.rotation.x=-PI/2;water.position.y=WATER_LEVEL;water.material.transparent=true;world.add(water)}
crowdFlames&&(crowdFlames.frustumCulled=crowdFlameCore.frustumCulled=false);buildStreetLamps(spacing);scenery?.dispose();scenery=createScenery({world,S,T,pools,sunDir,cars,ground:(x,z)=>ground(x,z),puff});grid();updateNightLighting();
effects.built(world,{isWater:T.water,road:roadMesh.material,rocks:rockM,rockGeo:rockG,terrain:terrM,raiders:[crowdBodies,crowdHelmets,crowdVests,crowdShoulders,crowdMasks,crowdCapes].map(o=>o?.material)})}

/* PARTICLES & SKIDS (pooled) */
const PN=1400,pp=new Float32Array(PN*3),pc=new Float32Array(PN*3),pv=new Float32Array(PN*3),life=new Float32Array(PN),pg=new THREE.BufferGeometry();let pi=0,si=0;
pg.setAttribute('position',new THREE.BufferAttribute(pp,3));pg.setAttribute('color',new THREE.BufferAttribute(pc,3));
const soft=canvasTex(64,(g)=>{const r=g.createRadialGradient(32,32,0,32,32,32);r.addColorStop(0,'#fff');r.addColorStop(1,'#fff0');g.fillStyle=r;g.fillRect(0,0,64,64)});
const pts=new THREE.Points(pg,new THREE.PointsMaterial({size:1.05,map:soft,vertexColors:true,transparent:true,opacity:.42,depthWrite:false}));pts.frustumCulled=false;scene.add(pts);
function puff(x,y,z,r,g,b,up=2,spread=3){const i=pi++%PN,k=i*3;pp[k]=x;pp[k+1]=y;pp[k+2]=z;pc[k]=r;pc[k+1]=g;pc[k+2]=b;pv[k]=(random()-.5)*spread;pv[k+1]=random()*up;pv[k+2]=(random()-.5)*spread;life[i]=1}
const skids=new THREE.InstancedMesh(new THREE.PlaneGeometry(.45,1.4).rotateX(-PI/2),new THREE.MeshBasicMaterial({color:0x1c0c05,transparent:true,opacity:.5,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-4}),600),dummy=new THREE.Object3D();
const debrisBits=Array.from({length:96},()=>({pos:new V(),vel:new V(),rot:new V(),spin:new V(),size:.2,life:0,index:0})),debrisMesh=new THREE.InstancedMesh(box,rust,debrisBits.length);let debrisCursor=0;
debrisMesh.frustumCulled=false;debrisMesh.castShadow=false;debrisMesh.receiveShadow=false;
dummy.position.set(0,-10000,0);dummy.scale.set(0,0,0);dummy.updateMatrix();for(let i=0;i<debrisBits.length;i++)debrisMesh.setMatrixAt(i,dummy.matrix);debrisMesh.instanceMatrix.needsUpdate=true;scene.add(skids,debrisMesh);
function breakCrate(p,nx,nz){
 const y=p.m.position.y;
 for(let i=0;i<8;i++)puff(p.x,y,p.z,.48,.29,.16,2.4,4.2);
 for(let i=0;i<6;i++){const bit=debrisBits[debrisCursor++%debrisBits.length];bit.pos.set(p.x+(random()-.5)*.75,y+(random()-.5)*.45,p.z+(random()-.5)*.75);bit.vel.set((random()-.5)*3.2+nx*1.1,1.5+random()*2.8,(random()-.5)*3.2+nz*1.1);bit.rot.set(random()*PI,random()*PI,random()*PI);bit.spin.set((random()-.5)*9,(random()-.5)*9,(random()-.5)*9);bit.size=.16+random()*.24;bit.life=.75+random()*.55;bit.index=p.index}
}
function updateCrateDebris(dt){
 let active=false;
 for(let i=0;i<debrisBits.length;i++){const bit=debrisBits[i];if(bit.life>0){active=true;bit.life-=dt;bit.vel.y-=G*dt;bit.pos.addScaledVector(bit.vel,dt);bit.rot.addScaledVector(bit.spin,dt);
  const floor=ground(bit.pos.x,bit.pos.z,bit.index),bottom=floor+bit.size*.5;if(bit.pos.y<bottom){bit.pos.y=bottom;bit.vel.y=Math.abs(bit.vel.y)*.22;bit.vel.x*=.72;bit.vel.z*=.72;bit.spin.multiplyScalar(.72);if(bit.vel.y<.75)bit.vel.y=0}
  const fade=clamp(bit.life/.18,0,1);dummy.position.copy(bit.pos);dummy.rotation.set(bit.rot.x,bit.rot.y,bit.rot.z);dummy.scale.set(bit.size*1.4*fade,bit.size*.8*fade,bit.size*1.2*fade)
 }else{dummy.position.set(0,-10000,0);dummy.rotation.set(0,0,0);dummy.scale.set(0,0,0)}dummy.updateMatrix();debrisMesh.setMatrixAt(i,dummy.matrix)}
 if(active)debrisMesh.instanceMatrix.needsUpdate=true
}

/* AUDIO */
let ac,master,eng=[],whine,hiss,roar,muted=false;
function audio(){if(ac){ac.resume();return}ac=new AudioContext();master=ac.createGain();master.gain.value=muted?0:.5;master.connect(ac.destination);
const lp=ac.createBiquadFilter();lp.frequency.value=700;lp.connect(master);
const osc=(type,v,out)=>{const o=ac.createOscillator(),g=ac.createGain();o.type=type;g.gain.value=v;o.connect(g).connect(out);o.start();return{o,g}};
eng=[osc('sawtooth',.22,lp),osc('square',.12,lp),osc('sawtooth',.14,lp)];whine=osc('sine',0,master);
const buf=ac.createBuffer(1,ac.sampleRate,ac.sampleRate),d=buf.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=random()*2-1;
const noiseSrc=f=>{const s=ac.createBufferSource(),bp=ac.createBiquadFilter(),g=ac.createGain();s.buffer=buf;s.loop=true;bp.type='bandpass';bp.frequency.value=f;g.gain.value=0;s.connect(bp).connect(g).connect(master);s.start();return g};hiss=noiseSrc(1800);roar=noiseSrc(350)}
function tone(f,d=.15,v=.4,type='square'){if(!ac)return;const o=ac.createOscillator(),g=ac.createGain(),t=ac.currentTime;o.type=type;o.frequency.setValueAtTime(f,t);if(type=='sawtooth')o.frequency.exponentialRampToValueAtTime(f/4,t+d);g.gain.setValueAtTime(v,t);g.gain.exponentialRampToValueAtTime(.001,t+d);o.connect(g).connect(master);o.start();o.stop(t+d)}

/* PHYSICS (fixed 120 Hz), AI, PROGRESS */
const FIXED=1/120,G=22,WB=2.9,CAR_RADIUS=2.6,TOPS=[13,21,31,42,62],PULL=[17,14.5,12,10,8.5];
let state='menu',clock=0,count=0,shake=0,camMode=0,trackNo=0,gear=1,finishOrder=0,lapStart=0,best=Infinity,note=0,acc=0,camH=0,camY=0,frame=0;
const keys={},lockAt=u=>min(.55,.08+130/(u*u+130)),mid=new V(),tip=new V(),axis=new V(),UP=new V(0,1,0);
const side=c=>{const s=S[((c.cp+1)%CPS)*N/CPS];return(c.pos.x-s.x)*s.dir.x+(c.pos.z-s.z)*s.dir.z};
function safeTrackIndex(index){let best=index,distance=Infinity;for(let offset=-12;offset<=12;offset++){const candidate=(index+offset+N)%N,inRampGap=ramps.some(r=>{const along=((candidate-r.index+N)%N)*r.spacing;return along>=r.length/2-2&&along<=r.length/2+r.gap+2});if(!inRampGap&&abs(offset)<distance){best=candidate;distance=abs(offset)}}return best}
function place(c,i,lane){i=safeTrackIndex(i);const s=S[i];c.pos.set(s.x-s.dir.z*lane,0,s.z+s.dir.x*lane);c.pos.y=ground(c.pos.x,c.pos.z,i);c.vel.set(0,0,0);c.h=c.ph=Math.atan2(s.dir.x,s.dir.z);c.px=c.pos.x;c.py=c.pos.y;c.pz=c.pos.z;c.idx=i;c.comp.fill(.2);c.vy=c.r=c.pitch=c.roll=c.pr=c.rr=c.steer=c.stuck=c.ax=0;c.rg=1;c.g0=0;c.rpm=1000;c.shift=0;c.drift=0;c.driftSign=0;c.hbDrift=false;c.slide=false;c.boost=false;c.air=false;c.airTime=0;c.hitCooldown=0;c.sd=side(c)}
function grid(){cars.forEach((c,i)=>{c.cp=0;place(c,N-4-Math.floor(i/2)*3,i%2?3.5:-3.5);Object.assign(c,{nitro:.6,drift:0,done:0,score:0,wreck:0,hp:2,ramT:0,ramCd:0,ramSide:1,windup:0,stun:0,immune:0,lastByT:0,out:0,ramHit:false,hang:0,drafting:false,boost:false,slide:false,wet:false,lane:(i-3)*1.6,skill:.92+i*.02})});for(let i=1;i<cars.length;i++){cars[i].g.visible=true;cars[i].hp=2;label(cars[i])}bannerT=stop=0;ui({banner:''});skids.count=0;si=0;life.fill(0);for(const bit of debrisBits)bit.life=0;acc=0;for(const c of cars)sync(c,1,1);camH=me.h;camY=me.pos.y}
function drive(c,dt,thr,input,hb,boost){
c.hitCooldown=max(0,c.hitCooldown-dt);
const wasAir=!!c.air;
c.px=c.pos.x;c.py=c.pos.y;c.pz=c.pos.z;c.ph=c.h;
const fx=sin(c.h),fz=cos(c.h),lx=fz,lz=-fx;let u=c.vel.x*fx+c.vel.z*fz,v=c.vel.x*lx+c.vel.z*lz;
const i=c.idx=nearest(c.pos.x,c.pos.z,c.idx),s=S[i],e=(c.pos.x-s.x)*-s.dir.z+(c.pos.z-s.z)*s.dir.x;
// four spring-damper corners
let lift=0,tp=0,tr=0,n=0,avg=0;const sp=c.spec;
for(let k=0;k<4;k++){const x=k%2?sp.wx:-sp.wx,z=k<2?sp.zf:sp.zr,h=c.hs[k]=ground(c.pos.x+x*fz+z*fx,c.pos.z-x*fx+z*fz,i);avg+=h/4;
const q=clamp(.2+h-(c.pos.y-z*c.pitch+x*c.roll),0,.6),F=q>0?max(0,28*q+clamp((q-c.comp[k])/dt,-6,6)*2.8):0;c.comp[k]=q;if(q>0)n++;lift+=F;tp-=z*F;tr+=x*F}
const air=n==0,wet=!!T.water&&avg<WATER_LEVEL,off=abs(e)>ROAD_HALF,road=T.asphalt&&!off;
if(air){c.airTime+=dt;if(!wasAir&&c.vy>1.5&&c==me){shake=max(shake,.08);tone(460,.12,.16,'sine')}}else{if(wasAir&&c.airTime>.12&&c==me){shake=max(shake,.12);tone(270,.16,.18,'sine')}c.airTime=0}
const mu=wet?.85:road?1.5:off?.95:T.grip>5?1.2:1.1,roll=wet?2.2:off?2.6:road?.5:1.3;
// drivetrain: gearbox, torque curve, brakes, reverse
let g=c.g0;c.rpm=1000+5800*clamp(abs(u)/TOPS[g],0,1);if(c.rpm>6500&&g<4){g++;c.shift=.12}else if(g>0&&abs(u)<TOPS[g-1]*.72)g--;c.g0=g;c.shift-=dt;
let Fx=0;if(thr>0)Fx=u<-1?30:c.shift>0?0:PULL[g]*(.75+.25*sin(PI*(c.rpm-1000)/6000))*thr;else if(thr<0)Fx=u>1?-30*-thr:u>-13?-10*-thr:0;
const nit=boost&&c.nitro>0&&u>-1&&u<66;c.boost=nit;if(nit){c.nitro=max(0,c.nitro-dt*.28);Fx+=13}
if(hb&&abs(u)>8)Fx-=Math.sign(u)*4.2;
if(air)Fx=nit?13:0;else Fx-=clamp(u,-1,1)*roll*(thr?1:2)+u*abs(u)*(wet?.006:.0022);
// slip angles and progressive tire curve; handbrake fades rear grip only
const steerRate=input?7:9;c.steer+=clamp(input-c.steer,-dt*steerRate,dt*steerRate);const beta=u>6?Math.atan2(v,u):0,driftInput=!air&&hb&&u>9&&abs(input)>.12;if(driftInput)c.driftSign=Math.sign(input);const driftCarry=(c.hbDrift=!!(driftInput||(c.hbDrift&&u>11&&abs(beta)>.1&&input*c.driftSign>=0)))&&!driftInput,driftAssist=driftInput||driftCarry,driftTarget=-c.driftSign*.34,d=c.steer*lockAt(abs(u))+clamp(beta,-.6,.6)*(hb?.3:driftCarry?.45:.2),a=sp.zf,b=-sp.zr,low=max(abs(u),4);
const rearGrip=driftInput?.24:driftCarry?.48:1;c.rg+=(rearGrip-c.rg)*min(1,dt*(driftInput?10:driftCarry?3:4));
const af=Math.atan2(v+a*c.r,low)-d*clamp(u/3,-1,1),ar=Math.atan2(v-b*c.r,low),tire=x=>sin(1.45*Math.atan(7*x));
const loose=c.ramT>0?.2:c.stun>0?.25:1,load=G*(1+min(.2,u*u/18000)),Nf=clamp(.5-c.ax*.006,.34,.66)*load,Nr=load-Nf,drive_=clamp(Fx/(mu*Nr),-1,1);
const Ff=air?0:loose*-mu*Nf*1.04*tire(af),Fr=air?0:loose*-mu*Nr*c.rg*(1-.18*drive_*drive_)*tire(ar)*1.08;
const du=Fx-Ff*sin(d)+v*c.r,dv=Ff*cos(d)+Fr-u*c.r;const v0=v;u+=du*dt;v+=dv*dt;
if(!air){const yawAssist=driftInput?input*clamp((abs(u)-9)/26,0,.8)*.6:0,slipControl=driftAssist?clamp((beta-driftTarget)*2.8,-1.4,1.4):0;c.r+=(a*Ff*cos(d)-b*Fr)/2.3*dt+(yawAssist+slipControl)*dt;c.r*=Math.exp(-dt*1.1);const lim=driftAssist?.6:.12,over=beta-clamp(beta,-lim,lim);if(over){c.r+=over*22*dt;c.r*=Math.exp(-dt*4)}}else{c.r+=c.steer*clamp(abs(u)*.012,0,.45)*dt;c.r*=Math.exp(-dt*.8)}
if(c.ramT>0&&!air){const o=c.ramAim;v+=(c.ramSide*c.ramV-v)*min(1,dt*22);c.r*=Math.exp(-dt*14);u+=o?clamp(o.vel.x*sin(c.h)+o.vel.z*cos(c.h)-u,-14,14)*min(1,dt*6):6*dt}
// planted tyres: without the handbrake the car goes where the wheels point
if(!air&&!driftAssist&&u>3&&!(c.ramT>0||c.stun>0)){const cap=(wet?26:off?24:T.asphalt?42:35)/u,want=clamp(u*Math.tan(c.steer*lockAt(u))/WB,-cap,cap);c.r+=(want-c.r)*min(1,dt*9);v=v0*Math.exp(-dt*(wet?7:off?9:14))}
if(abs(u)<1&&!thr){u*=.95;v*=.9;c.r*=.9}
c.ax+=(du-v*c.r-c.ax)*min(1,dt*12);
c.h+=c.r*dt;const nx=sin(c.h-c.r*dt),nz=cos(c.h-c.r*dt);c.vel.set(nx*u+nz*v,0,nz*u-nx*v);c.pos.x+=c.vel.x*dt;c.pos.z+=c.vel.z*dt;
if(!wasAir&&abs(u)>14)for(const ramp of ramps){const oldAlong=(c.px-ramp.x)*ramp.fx+(c.pz-ramp.z)*ramp.fz,newAlong=(c.pos.x-ramp.x)*ramp.fx+(c.pos.z-ramp.z)*ramp.fz;if(oldAlong<ramp.length*.5&&newAlong>=ramp.length*.5&&newAlong<ramp.length*.5+3){c.vy=max(c.vy,clamp(u*ramp.height/ramp.length,2.5,8));c.pitch=clamp(c.pitch-.1,-.4,.4);c.pr=min(c.pr,-.45);break}}
// tangential wall slide
if(abs(e)>TRACK_LIMIT){if(c!==me&&c.lastByT>0){sparks(c.pos.x,c.pos.y,c.pos.z,40);demolish(c);me.nitro=min(1,me.nitro+.2)}const k=Math.sign(e),wx=-s.dir.z*k,wz=s.dir.x*k,o=abs(e)-TRACK_LIMIT;c.pos.x-=wx*o;c.pos.z-=wz*o;const vn=c.vel.x*wx+c.vel.z*wz;if(vn>0){c.vel.x-=wx*vn*1.25;c.vel.z-=wz*vn*1.25;c.r*=.9;hit(c,vn)}
const fw=c.vel.x*s.dir.x+c.vel.z*s.dir.z<-3?-1:1;let t=Math.atan2(s.dir.x*fw,s.dir.z*fw)-c.h;t=Math.atan2(sin(t),cos(t));c.h+=t*min(1,dt*2.5)}
// heave, pitch (squat/dive) and roll (load transfer)
c.vy+=(lift-G)*dt;c.pos.y+=c.vy*dt;
if(ramps.some(m=>hypot(c.pos.x-m.x,c.pos.z-m.z)<18)){let floor=ground(c.pos.x,c.pos.z,i)-.15;if(floor-c.pos.y>1.4)floor=-1e9;for(let k=0;k<5;k++){const x=k<4?(k%2?sp.wx:-sp.wx):0,z=k<4?(k<2?sp.zf:sp.zr):2.6,h=k<4?c.hs[k]:ground(c.pos.x+z*fx,c.pos.z+z*fz,i);if(h-c.pos.y<1.4)floor=max(floor,h+z*c.pitch-x*c.roll-(k<4?.1:.4))}
if(c.pos.y<floor){c.pos.y=floor;c.vy=max(c.vy,0)}}
for(const m of ramps){const dx=c.pos.x-m.x,dz=c.pos.z-m.z,al=dx*m.fx+dz*m.fz,ac=-dx*m.fz+dz*m.fx,edge=m.width*.5,out=abs(ac)-edge;
if(al>-m.length*.5+3&&al<m.length*.5&&out>0&&out<1.6&&c.pos.y<rampTop(m,al,c.pos.x,c.pos.z,i)-.8){const k=Math.sign(ac),wx=-m.fz*k,wz=m.fx*k;c.pos.x+=wx*(1.6-out);c.pos.z+=wz*(1.6-out);const vn=c.vel.x*wx+c.vel.z*wz;if(vn<0){c.vel.x-=wx*vn*1.2;c.vel.z-=wz*vn*1.2;hit(c,-vn)}}}
// flight attitude follows the arc; straight landings are rewarded
if(air){c.hang+=dt;c.pitch+=(clamp(-c.vy*.022,-.18,.24)+thr*.08-c.pitch)*min(1,dt*2.5);c.pr*=Math.exp(-dt*4)}else{if(c.hang>.5&&u>15&&abs(v)<4){c.nitro=min(1,c.nitro+.2);if(c==me)say('CLEAN LANDING',760)}c.hang=0}if(c.pos.y<avg-.25){if(c.vy<-9)hit(c,-c.vy);c.pos.y=avg-.25;c.vy=max(c.vy,0)}
c.pr+=(tp/2.3-(air?0:c.ax*.55)-c.pr*(air?1:.6))*dt;c.pitch=clamp(c.pitch+c.pr*dt,-.4,.4);
c.rr+=(tr/1.6+(air?0:u*c.r*.32)-c.rr*(air?1:.6))*dt;c.roll=clamp(c.roll+c.rr*dt,-.3,.3);
const slip=Math.atan2(v,max(abs(u),4)),slide=!air&&u>9&&abs(slip)>.14&&abs(slip)<.9;
if(slide){c.drift+=dt;if(hb||abs(input)>.18){const quality=1-clamp(abs(abs(slip)-.38)/.62,0,1);c.nitro=min(1,c.nitro+dt*(.07+.13*quality)*(hb?1:.7))}}
else{if(c.drift>.55&&abs(v)<3.2&&u>10){c.nitro=min(1,c.nitro+.18);const kick=min(6,c.drift*2.5);c.vel.x+=sin(c.h)*kick;c.vel.z+=cos(c.h)*kick;if(c==me){tone(680,.16,.28,'sine');note=max(note,.45)}}c.drift=0;c.driftSign=0}
c.slide=slide;c.wet=wet;c.air=air}
function sync(c,al,dt){const h=c.ph+(c.h-c.ph)*al;c.g.position.set(c.px+(c.pos.x-c.px)*al,c.py+(c.pos.y-c.py)*al,c.pz+(c.pos.z-c.pz)*al);c.g.rotation.y=h;c.b.rotation.set(c.pitch,0,c.roll);
const sp=c.spec,fwd=c.vel.x*sin(h)+c.vel.z*cos(h),y=c.g.position.y;
for(let k=0;k<4;k++){const w=c.wheels[k],x=k%2?sp.wx:-sp.wx,z=k<2?sp.zf:sp.zr,R=k<2?sp.rf:sp.rr,sx=Math.sign(x);
w.position.y+=(clamp(R+c.hs[k]-y,R-.32,R+.35)-w.position.y)*min(1,dt*30);if(!c.hs[k])w.position.y=R;w.rotation.y=k<2?c.steer*lockAt(abs(fwd)):0;w.children[0].rotation.x+=fwd*dt/R;
const top=.95-z*c.pitch+x*c.roll;for(let q=0;q<2;q++){mid.set(sx*.6,q?top+.2:.6-z*c.pitch+x*c.roll,z);tip.set(x-sx*.3,w.position.y+(q?.1:-.05),z);axis.subVectors(tip,mid);const L=axis.length(),o=c.links[k][q];o.position.addVectors(mid,tip).multiplyScalar(.5);o.quaternion.setFromUnitVectors(UP,axis.normalize());o.scale.y=L}}
for(const f of c.flames){f.visible=c.boost;f.scale.set(1,1,.8+random()*.5)}}
function fx(c){const v=c.vel.length();if(c.air||(v<7&&!c.slide)||random()>(c.slide||c.wet?.9:.35))return;const fz=cos(c.h),fx_=sin(c.h);
for(let k=2;k<4;k++){const lx=k%2?c.spec.wx:-c.spec.wx,x=c.pos.x+lx*fz+c.spec.zr*fx_,z=c.pos.z-lx*fx_+c.spec.zr*fz,y=c.hs[k];
if(c.wet)puff(x,.2,z,.6,.75,.8,6,5);else if(!T.asphalt||c.slide)puff(x,y+.2,z,.7,.4,.2,c.slide?4:2);
if(c.slide&&!c.wet){dummy.position.set(x,y+.05,z);dummy.rotation.y=Math.atan2(c.vel.x,c.vel.z);dummy.updateMatrix();skids.setMatrixAt(si%600,dummy.matrix);skids.count=min(600,++si);skids.instanceMatrix.needsUpdate=true}}}
function hit(c,v){if(v<4||c.hitCooldown>0)return;c.hitCooldown=.11;for(let i=0;i<6;i++)puff(c.pos.x,c.pos.y+.8,c.pos.z,1.6,1,.3,6,10);if(c==me&&shake<.2){shake=min(1,v/18);tone(180+random()*80,.3,min(.5,v/30),'sawtooth')}}
function collide(){for(let i=0;i<cars.length;i++){const a=cars[i];
for(let j=i+1;j<cars.length;j++){const b=cars[j],dx=b.pos.x-a.pos.x,dz=b.pos.z-a.pos.z,d2=dx*dx+dz*dz,minDist=CAR_RADIUS*2,reach=minDist+(a.ramT>0||b.ramT>0?.7:0);if(d2>=reach*reach||a.out>0||b.out>0)continue;
ramPair(a,b,dx,dz);
const d=Math.sqrt(d2),angle=(i*17+j*31)*.17,nx=d>.001?dx/d:cos(angle),nz=d>.001?dz/d:sin(angle),push=max(0,minDist-d-.025)*.5;
a.pos.x-=nx*push;a.pos.z-=nz*push;a.px-=nx*push;a.pz-=nz*push;b.pos.x+=nx*push;b.pos.z+=nz*push;b.px+=nx*push;b.pz+=nz*push;
const impact=(a.vel.x-b.vel.x)*nx+(a.vel.z-b.vel.z)*nz;if(impact>0){const impulse=impact*.56;a.vel.x-=nx*impulse;a.vel.z-=nz*impulse;b.vel.x+=nx*impulse;b.vel.z+=nz*impulse;hit(a,impact);hit(b,impact);
if(impact>9&&(a===me||b===me)){const o=a===me?b:a;if(me.boost&&!(o.wreck>0)){o.wreck=1.5;me.nitro=min(1,me.nitro+.3);say('TAKEDOWN',180)}}}}
for(let j=0;j<props.length;j++){const p=props[j];if(p.t>0)continue;const dx=a.pos.x-p.x,dz=a.pos.z-p.z,R=p.r+CAR_RADIUS,d2=dx*dx+dz*dz;if(d2>=R*R)continue;
const d=Math.sqrt(d2),angle=(i*19+j*23)*.13,nx=d>.001?dx/d:cos(angle),nz=d>.001?dz/d:sin(angle),vn=a.vel.x*nx+a.vel.z*nz;
if(p.crate){p.t=8;p.m.visible=false;a.nitro=min(1,a.nitro+.25);if(vn<0)a.vel.multiplyScalar(.94);breakCrate(p,nx,nz);hit(a,max(4,abs(vn)*.1))}
else{const push=R-d;a.pos.x+=nx*push;a.pos.z+=nz*push;a.px+=nx*push;a.pz+=nz*push;if(vn<0){a.vel.x-=nx*vn*1.22;a.vel.z-=nz*vn*1.22;hit(a,-vn)}}}
if(state==='race'){
 const radius=CAR_RADIUS+.58;let nearest=radius*radius,person=null,personDx=0,personDz=0;
 for(const raider of crowd){if(abs(a.pos.y-raider.y)>3.2)continue;const dx=a.pos.x-raider.x,dz=a.pos.z-raider.z,d2=dx*dx+dz*dz;if(d2<nearest){nearest=d2;person=raider;personDx=dx;personDz=dz}}
 if(person){const d=Math.sqrt(nearest),angle=(i*19+person.phase)*.13,nx=d>.001?personDx/d:cos(angle),nz=d>.001?personDz/d:sin(angle),push=radius-d+.02,vn=a.vel.x*nx+a.vel.z*nz;
  a.pos.x+=nx*push;a.pos.z+=nz*push;a.px+=nx*push;a.pz+=nz*push;
  if(vn<0){a.vel.x-=nx*vn*1.22;a.vel.z-=nz*vn*1.22;hit(a,-vn)}
 }
}}
for(const a of crowd){if(a.role!=='thrower'||!a.target)continue;const p=clamp((time.value-a.flightStart)/a.flightDuration,0,1),sx=a.x+sin(a.yaw)*.45,sz=a.z+cos(a.yaw)*.45,y0=a.y+1.66,x=sx+(a.target.x-sx)*p,z=sz+(a.target.z-sz)*p,y=y0+(a.target.y-y0)*p+5.5*4*p*(1-p);for(const c of cars){const dx=c.pos.x-x,dz=c.pos.z-z;if(dx*dx+dz*dz<(CAR_RADIUS+.35)**2&&abs(c.pos.y+.7-y)<1.4){a.target=null;a.nextThrow=time.value+7;c.vel.x*=.94;c.vel.z*=.94;hit(c,5.5);if(c===me)note=max(note,.25);break}}}
}
let lane=0;
function dodge(c,s,x,z){const dx=x-c.pos.x,dz=z-c.pos.z;if(dx*dx+dz*dz<300&&dx*sin(c.h)+dz*cos(c.h)>0){const e=(x-s.x)*-s.dir.z+(z-s.z)*s.dir.x;if(abs(e-lane)<3.5)lane=clamp(e+(e>0?-4.5:4.5),-9,9)}}
function ai(c,dt){const id=cars.indexOf(c);if(c.out>0||c.stun>0){c.windup=0;drive(c,dt,c.out>0?-.5:.4,0,false,false);return}
if(c.windup>0){if((c.windup-=dt)<=0)startRam(c,c.ramSide)}else if(NERVE[id]>.5&&!c.ramCd&&!c.ramT&&!me.done){const dx=me.pos.x-c.pos.x,dz=me.pos.z-c.pos.z,lat=dx*cos(c.h)-dz*sin(c.h),along=dx*sin(c.h)+dz*cos(c.h);if(abs(along)<3.5&&abs(lat)>2&&abs(lat)<6.5){c.windup=.4;c.ramSide=Math.sign(lat);tone(130,.4,.18,'sawtooth')}}
if(c.wreck>0){drive(c,dt,-.5,sin(c.wreck*11)*.8,false,false);return}
const v=c.vel.length(),look=10+v*.4,s=S[(c.idx+(look/(3.6)|0))%N],n0=S[c.idx].dir,n1=S[(c.idx+18)%N].dir,nerve=[0,.9,.35,1,.5,.7][cars.indexOf(c)];
lane=c.lane*.45+clamp((n0.x*n1.z-n0.z*n1.x)*16,-5.5,5.5);
const mx=c.pos.x-me.pos.x,mz=c.pos.z-me.pos.z,lead=mx*sin(me.h)+mz*cos(me.h);if(nerve>.6&&lead>4&&lead<14)lane=clamp((me.pos.x-s.x)*-s.dir.z+(me.pos.z-s.z)*s.dir.x,-10,10);
for(let j=0;j<props.length;j++){const p=props[j];if(!p.crate)dodge(c,s,p.x,p.z)}for(let j=0;j<6;j++)if(cars[j]!==c)dodge(c,s,cars[j].pos.x,cars[j].pos.z);
let a=Math.atan2(s.x-s.dir.z*lane-c.pos.x,s.z+s.dir.x*lane-c.pos.z)-c.h;a=Math.atan2(sin(a),cos(a));
const turn=max(1-S[c.idx].dir.dot(S[(c.idx+10)%N].dir),1-S[c.idx].dir.dot(S[(c.idx+20)%N].dir)),band=1+clamp((me.score-c.score)*S.spacing/1600,-.06,.08),far=v>34?1-S[c.idx].dir.dot(S[(c.idx+34)%N].dir):0,target=clamp(53-max(turn,far*.7)*(62-nerve*8),18,53)*c.skill*band;
c.stuck=v<3?c.stuck+dt:0;if(c.stuck>2.5){place(c,c.idx,0);return}
drive(c,dt,v<target?1:v>target+4?-.6:0,clamp(Math.atan(2*WB*sin(a)/look)/lockAt(v)*1.2,-1,1),false,turn<.04&&abs(a)<.12&&c.nitro>.55-nerve*.35)}
// signed crossing of each checkpoint plane, forward direction only
function progress(c){if(c.done){c.score=1e7-c.done;return}const t=((c.cp+1)%CPS)*N/CPS,s=S[t],d=side(c);
if(c.sd<0&&d>=0&&d-c.sd<8&&hypot(c.pos.x-s.x,c.pos.z-s.z)<22){c.cp++;c.sd=side(c);if(c==me){tone(880,.12,.3,'sine');note=.8;if(c.cp%CPS==0){best=min(best,clock-lapStart);lapStart=clock}}else if(random()<.3)c.nitro=min(1,c.nitro+.2);
if(c.cp>=LAPS*CPS){c.done=++finishOrder;c.score=1e7-c.done;if(c==me)finish();return}}else c.sd=d;
const nx=((c.cp+1)%CPS)*N/CPS;c.score=c.cp*N/CPS+N/CPS-((nx-c.idx+N*1.5)%N-N*.5)}
const park=(c,dt)=>drive(c,dt,c.vel.length()>2?-.6:0,0,false,false);
function step(dt){if(state=='race')clock+=dt;
for(let i=0;i<6;i++){const c=cars[i];if(c.done)park(c,dt);else if(i)ai(c,dt);else{const throttle=key('KeyW','ArrowUp')-key('KeyS','ArrowDown'),steerRight=key('KeyD','ArrowRight'),steerLeft=key('KeyA','ArrowLeft');drive(c,dt,throttle,steerLeft-steerRight,!!keys.Space,!!(keys.ShiftLeft||keys.ShiftRight))}}
collide();for(let i=0;i<6;i++)progress(cars[i]);if(state=='race'){racecraft(dt);combat(dt)}for(let j=0;j<props.length;j++){const p=props[j];if(p.t>0&&(p.t-=dt)<=0)p.m.visible=true}}

/* COMBAT: Q rams left (+X when facing +Z), E rams right */
const NAMES=['IRONJACK','SCRAPHOUND','RUSTFANG','DUSTVIPER','WARBONE','CHROMEJAW'],DOTS=['#2ee6d6','#ff5533','#ffb020','#d65cff','#8ee04a','#e8e8e8'],NERVE=[0,.9,.35,1,.6,.7];
let stop=0,bannerT=0,flashN=0;
function sprite(w,h,y){const c=document.createElement('canvas');c.width=256;c.height=64;const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;const o=new THREE.Sprite(new THREE.SpriteMaterial({map:t,transparent:true,depthWrite:false}));o.scale.set(w,h,1);o.position.y=y;o.userData.draw=(text,col)=>{const g=c.getContext('2d');g.clearRect(0,0,256,64);g.font='bold 34px sans-serif';g.textAlign='center';g.lineWidth=6;g.strokeStyle='#000';g.strokeText(text,128,44);g.fillStyle=col;g.fillText(text,128,44);t.needsUpdate=true};return o}
for(let i=1;i<cars.length;i++){const c=cars[i];c.tag=sprite(3.4,.85,3.5);c.warn=sprite(5,1.25,4.3);c.warn.userData.draw('▲ RAM ▲','#ff5a1f');c.dent=new THREE.Group();for(const x of[-1.08,1.08]){part(c.dent,box,chrome,.05,.3,1.1,x,1,.4,.3);part(c.dent,box,dark,.07,.18,.7,x,.82,-.5,-.4)}c.b.add(c.dent);c.g.add(c.tag,c.warn)}
const chevron=sprite(2.4,.6,4.4);chevron.userData.draw('▼','#2ee6d6');scene.add(chevron);
const label=c=>c.tag.userData.draw(NAMES[cars.indexOf(c)]+(c.hp>1?' ■■':' ■□'),DOTS[cars.indexOf(c)]);
function sparks(x,y,z,n){for(let i=0;i<n;i++)puff(x,y+.8,z,4,2.2,.4,8,16)}
function crunch(x){tone(90,.35,.6,'sawtooth');tone(1400*x,.08,.3);tone(52,.4,.6,'sine')}
function ramTarget(c,side){let best=null,score=1e9;const fx=sin(c.h),fz=cos(c.h);for(const o of cars){if(o===c||o.out>0)continue;const dx=o.pos.x-c.pos.x,dz=o.pos.z-c.pos.z,lat=(dx*fz-dz*fx)*side,along=dx*fx+dz*fz,n=lat+abs(along)*.6;if(lat>.5&&lat<9&&abs(along)<5.5&&n<score){score=n;best=o}}return best}
function startRam(c,side){const o=ramTarget(c,side);c.ramAim=o;c.ramV=o?clamp(((o.pos.x-c.pos.x)*cos(c.h)-(o.pos.z-c.pos.z)*sin(c.h))*side/.16,9,18):11;c.ramT=.26;c.ramSide=side;c.ramHit=false;c.ramCd=c===me?2.8:4.5+random()*2;if(c===me)tone(220,.2,.3,'sawtooth')}
const calm_=()=>matchMedia('(prefers-reduced-motion: reduce)').matches;
function demolish(b){if(b.out>0)return;if(!calm_()){stop=max(stop,.12);shake=1}b.hp=0;b.out=6;b.stun=1;for(let i=0;i<70;i++)puff(b.pos.x,b.pos.y+1,b.pos.z,i%3?4:.12,i%3?1.6:.1,i%3?.15:.08,9,9);crunch(.6);me.nitro=min(1,me.nitro+.35);bannerT=5;ui({banner:NAMES[cars.indexOf(b)]+' DEMOLISHED!'})}
function damage(b){if(b.out>0)return;if(--b.hp<=0)demolish(b);else{say(NAMES[cars.indexOf(b)]+' DAMAGED!');label(b)}}
function ramPair(a,b,dx,dz){for(const[p,q,k]of[[a,b,1],[b,a,-1]]){if(!(p.ramT>0)||p.ramHit)continue;const fx=sin(p.h),fz=cos(p.h),lat=(dx*fz-dz*fx)*k,along=(dx*fx+dz*fz)*k;if(lat*p.ramSide<=0)continue;p.ramHit=true;
const mx=(a.pos.x+b.pos.x)/2,mz=(a.pos.z+b.pos.z)/2,align=clamp(1.2-abs(along)/3.2,0,1)*abs(cos(p.h-q.h)),mine=p===me||q===me;
if(q.ramT>0&&-lat*q.ramSide*cos(p.h-q.h)>=0){q.ramHit=true;p.vel.x-=fz*p.ramSide*9;p.vel.z+=fx*p.ramSide*9;q.vel.x+=fz*p.ramSide*9;q.vel.z-=fx*p.ramSide*9;p.ramT=q.ramT=0;sparks(mx,p.pos.y,mz,50);if(mine){say('CLASH!',1500);stop=.06;shake=.8;crunch(1.4)}return}
if(align<.3){sparks(mx,p.pos.y,mz,8);continue}
if(q===me&&me.immune>0)continue;const push=(p===me?18:12)*(.55+.45*align),nx=fz*p.ramSide,nz=-fx*p.ramSide,add=max(0,push-(q.vel.x*nx+q.vel.z*nz)),keep=(p.vel.x*nx+p.vel.z*nz)*.85;q.vel.x+=nx*add;q.vel.z+=nz*add;p.vel.x-=nx*keep;p.vel.z-=nz*keep;p.ramT=0;q.rr-=p.ramSide*3.5;q.vy=max(q.vy,2.2*align);p.rr+=p.ramSide*1.5;q.stun=q===me?.4:.7;sparks(mx,p.pos.y,mz,35);for(let i=0;i<10;i++)puff(mx,p.pos.y+.6,mz,.3,.2,.14,3,6);
if(mine){stop=max(stop,calm_()?0:.055);shake=max(shake,calm_()?0:.45+align*.3);crunch(1)}
if(p===me){q.lastByT=.8;damage(q)}else if(q===me){me.immune=1.5;say('RAMMED BY '+NAMES[cars.indexOf(p)]+'!');ui({flash:++flashN})}}}
function combat(dt){if(bannerT>0&&(bannerT-=dt)<=0)ui({banner:''});
for(const c of cars){if(c===me&&c.ramT>0&&c.ramT<=dt&&!c.ramHit)c.ramCd=1.2;
for(const k of['ramT','ramCd','stun','immune','lastByT'])c[k]=max(0,c[k]-dt);
if(c.ramT>0)c.rr-=c.ramSide*7*dt;else if(c.windup>0)c.rr+=c.ramSide*4*dt;
if(c===me)continue;if(c.hp===1&&random()<.12)puff(c.pos.x,c.pos.y+1.5,c.pos.z,.1,.08,.07,3,2);
if(c.out>0){c.out-=dt;if(c.out>5.2){c.h+=12*dt;sparks(c.pos.x,c.pos.y,c.pos.z,1)}else c.g.visible=false;
if(c.out<=0){let last=me;for(const o of cars)if(o!==c&&!(o.out>0)&&o.score<last.score)last=o;place(c,(last.idx-12+N)%N,0);c.hp=2;c.stun=0;c.g.visible=true;label(c)}}}}
function markers(){let ahead=null;for(let i=1;i<cars.length;i++){const c=cars[i],d=c.pos.distanceTo(me.pos);c.tag.visible=d<55;c.warn.visible=c.windup>0;c.dent.visible=c.hp<2;if(!(c.out>0)&&c.score>me.score&&d<90&&(!ahead||c.score<ahead.score))ahead=c}
chevron.visible=!!ahead&&state==='race';if(ahead)chevron.position.copy(ahead.g.position).y+=4.5}

/* RACECRAFT */
let calloutT=0,launchAt=0,lastRank=6,wrongT=0,finalSaid=false,draftSaid=false;
function say(text,f){calloutT=1.8;ui({callout:text});if(f)tone(f,.18,.25,'sine')}
function racecraft(dt){
for(const a of cars){const fx=sin(a.h),fz=cos(a.h);let draft=false;if(a.vel.length()>22&&!a.done)for(const b of cars){const dx=b.pos.x-a.pos.x,dz=b.pos.z-a.pos.z,along=dx*fx+dz*fz;if(b!==a&&along>5&&along<24&&abs(dx*fz-dz*fx)<2.6){draft=true;break}}
if(draft){a.vel.x+=fx*4*dt;a.vel.z+=fz*4*dt;a.nitro=min(1,a.nitro+dt*.07)}a.drafting=draft;a.wreck=max(0,a.wreck-dt)}
if(calloutT>0&&(calloutT-=dt)<=0)ui({callout:''});
if(me.done)return;
if(me.drafting&&!draftSaid&&!calloutT)say('SLIPSTREAM');draftSaid=me.drafting;
const s=S[me.idx];wrongT=me.vel.x*s.dir.x+me.vel.z*s.dir.z<-5?wrongT+dt:0;if(wrongT>.8){say('WRONG WAY',160);wrongT=-1}
const now=rank();if(clock>4&&now!==lastRank&&!calloutT)say(now<lastRank?'OVERTAKE · '+ord(now):'PASSED · '+ord(now),now<lastRank?990:0);if(!calloutT)lastRank=now;
if(!finalSaid&&me.cp>=(LAPS-1)*CPS){finalSaid=true;say('FINAL LAP',740)}}
function gapText(){if(me.done)return'';let ahead=null,behind=null;for(const c of cars){if(c===me)continue;const d=c.score-me.score;if(d>0){if(ahead===null||d<ahead)ahead=d}else if(behind===null||d>behind)behind=d}
const d=ahead??behind;if(d===null||abs(d)>N*LAPS)return'';return(ahead!==null?'Gap ahead ':'Lead ')+(abs(d)*S.spacing/max(15,me.vel.length())).toFixed(1)+' s'}

/* UI BRIDGE */
const fmt=t=>isFinite(t)?`${t/60|0}:${(t%60).toFixed(2).padStart(5,'0')}`:'--';
const rank=()=>1+cars.filter(c=>c.score>me.score).length,ord=n=>n+(['st','nd','rd'][n-1]||'th'),ui=p=>useGame.setState(p);
let resume='race';
function menu(){if(!S.length)build(trackNo);state='menu';ac?.resume();grid();ui({screen:state,msg:''})}
function start(n){audio();ac.resume();if(n!==trackNo){build(n);trackNo=n}else{grid();props.forEach(p=>{p.t=0;if(p.crate)p.m.visible=true})}state='count';count=3.99;launchAt=0;lastRank=6;wrongT=calloutT=0;finalSaid=draftSaid=false;ui({callout:''});clock=lapStart=finishOrder=0;best=Infinity;snap();hud();ui({screen:state,msg:'3',track:n})}
function pause(){if(state=='pause'){state=resume;last=performance.now();acc=0;ac?.resume()}else if(state=='race'||state=='count'){resume=state;state='pause';ac?.suspend()}ui({screen:state})}
function finish(){state='done';[660,880,1100].forEach((f,i)=>setTimeout(()=>tone(f,.4),i*180));ui({screen:state,msg:'',result:{place:ord(me.done),total:fmt(clock),best:fmt(best)}})}
addEventListener('keydown',e=>{if(e.code.startsWith('Arrow')||e.code=='Space')e.preventDefault();keys[e.code]=true;if(e.repeat)return;if(e.code=='KeyP'||e.code=='Escape')pause();if((e.code=='KeyQ'||e.code=='KeyE')&&state=='race'&&!me.ramCd&&!me.done)startRam(me,e.code=='KeyQ'?1:-1);if(e.code=='KeyC')camMode=(camMode+1)%3;if(e.code=='KeyR'&&state=='race')place(me,me.idx,0);if(e.code=='KeyN')toggleNight()});
addEventListener('keyup',e=>keys[e.code]=false);
const lost=()=>{for(const k in keys)keys[k]=false;last=performance.now();acc=0;if(state=='race'||state=='count')pause()};addEventListener('blur',lost);document.addEventListener('visibilitychange',()=>document.hidden&&lost());
function toggleMute(){muted=!muted;if(master)master.gain.value=muted?0:.5;ui({muted})}
function toggleNight(){nightMode=!nightMode;scene.environment=(nightMode?nightEnvironment:dayEnvironment).texture;ui({nightMode})}
const mg=document.getElementById('map').getContext('2d');
function hud(){if(state=='menu')return;gear=me.g0+1;
ui({screen:state,gap:gapText(),hud:{ram:1-me.ramCd/2.8,ramL:!me.ramCd&&!!ramTarget(me,1),ramR:!me.ramCd&&!!ramTarget(me,-1),pos:ord(me.done||rank()),mph:me.vel.length()*2.237|0,gear,nitro:me.nitro,lap:min(LAPS,1+(me.cp/CPS|0)),time:fmt(clock),checkpoint:note>0,drifting:me.slide,boosting:me.boost,airborne:me.air&&me.airTime>.12}});
mg.clearRect(0,0,150,150);mg.strokeStyle='#f3dfb8';mg.lineWidth=3;mg.beginPath();let k=0;for(const s of S)k=max(k,abs(s.x),abs(s.z));k=68/k;for(const s of S)mg.lineTo(75-s.x*k,75-s.z*k);mg.closePath();mg.stroke();
{const f=S[0];mg.save();mg.translate(75-f.x*k,75-f.z*k);mg.rotate(Math.atan2(-f.dir.x,f.dir.z));mg.fillStyle='#ffd04a';mg.fillRect(-10,-5,20,10);for(let i=0;i<6;i++)for(let j=0;j<2;j++){mg.fillStyle=(i+j)%2?'#111':'#fff';mg.fillRect(-9+i*3,-4+j*4,3,4)}mg.restore()}
for(let i=5;i>=0;i--){const c=cars[i],x=75-c.pos.x*k,y=75-c.pos.z*k;if(c.out>0)continue;mg.fillStyle=DOTS[i];mg.save();mg.translate(x,y);mg.beginPath();if(i)mg.arc(0,0,3.5,0,7);else{mg.rotate(-c.h);mg.moveTo(0,-8);mg.lineTo(6,7);mg.lineTo(0,3);mg.lineTo(-6,7)}mg.fill();mg.restore()}}
export const api={start,pause,menu,toggleMute,toggleNight,restart:()=>start(trackNo)};

/* CAMERA, POST, LOOP */
const composer=new EffectComposer(renderer);composer.addPass(new RenderPass(scene,camera));const bloomPass=new UnrealBloomPass(new THREE.Vector2(innerWidth,innerHeight),.35,.32,1.4);composer.addPass(bloomPass);composer.addPass(new OutputPass());
const film=new ShaderPass({uniforms:{tDiffuse:{value:null},t:{value:0}},vertexShader:'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'uniform sampler2D tDiffuse;uniform float t;varying vec2 u;void main(){vec3 c=texture2D(tDiffuse,u).rgb;float l=dot(c,vec3(.3,.6,.1));c*=mix(vec3(.9,.98,1.1),vec3(1.07,1.,.9),smoothstep(.15,.75,l));c=mix(c,c*c*(3.-2.*c),.18);c*=1.-.45*smoothstep(.35,.85,distance(u,vec2(.5)));c+=(fract(sin(dot(u*vec2(917.,533.)+fract(t),vec2(12.9898,78.233)))*43758.5453)-.5)*.035;gl_FragColor=vec4(c,1.);}'});composer.addPass(film);
let renderScale=1,slowFrames=0,fastFrames=0,qualityCooldown=0;
function setRenderScale(scale){renderScale=scale;const ratio=maxPixelRatio*renderScale;renderer.setPixelRatio(ratio);renderer.setSize(innerWidth,innerHeight);composer.setPixelRatio(ratio);composer.setSize(innerWidth,innerHeight)}
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight);composer.setSize(innerWidth,innerHeight)});
const CAM=[6.2,2.5,11,4.8,-.4,2.35],look=new V();let shakeTime=0;
function follow(dt){const p=me.g.position,back=CAM[camMode*2],up=CAM[camMode*2+1],v=me.vel.length();
let t=me.g.rotation.y;if(v>8){let d=Math.atan2(me.vel.x,me.vel.z)-t;d=Math.atan2(sin(d),cos(d));if(abs(d)<1.6)t+=d*.45}
camH+=Math.atan2(sin(t-camH),cos(t-camH))*(camMode==2?1:min(1,dt*6));camY+=(p.y-camY)*min(1,dt*(camMode==2?40:9));
const x=p.x-sin(camH)*back,z=p.z-cos(camH)*back;camera.position.set(x,camMode==2?camY+up:max(camY+up,ground(x,z,me.idx)+1.2),z);
look.set(p.x+sin(camH)*5,camY+1.3,p.z+cos(camH)*5);shakeTime+=dt;const trauma=shake*shake+(me.boost?.025:0);camera.position.x+=(sin(shakeTime*29)+sin(shakeTime*43)*.35)*trauma*.3;camera.position.y+=(sin(shakeTime*37)+sin(shakeTime*53)*.35)*trauma*.25;camera.lookAt(look);
camera.fov+=(62+v*.14+(me.boost?11:0)-camera.fov)*min(1,dt*5);camera.updateProjectionMatrix()}
function snap(){camH=me.h;camY=me.pos.y}
const key=(a,b)=>keys[a]||keys[b]?1:0;
let last=performance.now(),lastHud=last;
function loop(now){requestAnimationFrame(loop);const dt=clamp((now-last)/1000,0,.05);last=now;
const frameMs=dt*1000;if(frameMs>20){slowFrames++;fastFrames=0}else if(frameMs<15){fastFrames++;slowFrames=0}else{slowFrames=max(0,slowFrames-1);fastFrames=0}
qualityCooldown=max(0,qualityCooldown-dt);if(qualityCooldown===0&&slowFrames>=45&&renderScale>.7){setRenderScale(max(.7,renderScale-.1));slowFrames=0;qualityCooldown=2}else if(qualityCooldown===0&&fastFrames>=360&&renderScale<1){setRenderScale(min(1,renderScale+.05));fastFrames=0;qualityCooldown=3}
nightState.value+=(Number(nightMode)-nightState.value)*min(1,dt*1.6);if(abs(Number(nightMode)-nightState.value)<.001)nightState.value=Number(nightMode);updateNightLighting();updateStreetLampLighting(dt);sun.target.position.copy(me.g.position);sun.position.copy(me.g.position).addScaledVector(lightDir,120);
if(state!='pause'){time.value+=dt;sky.material.uniforms.t.value=time.value;if(water)water.material.uniforms.t.value=time.value;
if(state=='count'){const n=Math.ceil(count-1);count-=dt;const m=Math.ceil(count-1);if(m!=n)tone(m>0?440:880,.3);ui({msg:m>0?String(m):'GO!'});const gas=keys.KeyW||keys.ArrowUp;if(!gas)launchAt=0;else if(!launchAt)launchAt=count;
if(count<=1){state='race';note=0;for(const c of cars){const k=c!==me?3+random()*6:launchAt&&launchAt<1.9?11:0;c.vel.set(sin(c.h)*k,0,cos(c.h)*k)}if(launchAt&&launchAt<1.9){me.nitro=min(1,me.nitro+.2);say('PERFECT LAUNCH',1200)}else if(launchAt)say('TOO EARLY')}}
if(state=='race'||state=='done'){if(state=='race'&&clock>1&&useGame.getState().msg)ui({msg:''});
if(stop>0)stop-=dt;else acc+=dt;while(acc>=FIXED){step(FIXED);acc-=FIXED}
for(let i=0;i<6;i++){sync(cars[i],acc/FIXED,dt);fx(cars[i])}}
for(let i=0;i<PN;i++){const k=i*3;if(life[i]<=0){pp[k+1]=-999;continue}life[i]-=dt*1.4;pp[k]+=pv[k]*dt;pp[k+1]+=pv[k+1]*dt;pp[k+2]+=pv[k+2]*dt}updateCrateDebris(dt);
pg.attributes.position.needsUpdate=pg.attributes.color.needsUpdate=true;shake*=Math.exp(-dt*5);note-=dt;
if(state=='menu'){const a=time.value*.25;camera.position.set(me.pos.x+sin(a)*7,me.pos.y+2.8,me.pos.z+cos(a)*7);camera.lookAt(me.pos.x,me.pos.y-1,me.pos.z);}else follow(dt);
sky.position.copy(camera.position);updateCrowd()}
if(ac){const sp=me.vel.length(),g=me.g0+1;if(g!=gear&&state=='race')tone(90,.12,.3,'sawtooth');gear=g;
const rpm=28+me.rpm/52+(me.boost?35:0),t=ac.currentTime,on=state=='menu'||state=='done'?.3:1;
eng.forEach((e,i)=>{e.o.frequency.setTargetAtTime(rpm*[1,.5,1.51][i],t,.05);e.g.gain.setTargetAtTime([.22,.14,.12][i]*on,t,.1)});
whine.o.frequency.setTargetAtTime(rpm*9,t,.05);whine.g.gain.setTargetAtTime(.025*on*min(1,sp/30),t,.1);
hiss.gain.setTargetAtTime(state=='race'&&(me.slide||me.wet&&sp>5)?.25:0,t,.05);roar.gain.setTargetAtTime(state=='race'&&me.boost?.9:0,t,.05)}
markers();scenery?.update(time.value,nightState.value,camera);film.uniforms.t.value=time.value;frame++;if(now-lastHud>=100){lastHud=now;hud()}effects.update(dt,{t:time.value,night:nightState.value,me,cans:crowdCans,flames:crowdFlames,shown:state!=='menu'});composer.render()}
const effects=createFx({renderer,scene,camera,composer,bloom:bloomPass,sun,sunDir,pts,pg,life,cars});
export async function boot(report){let stage='Sculpting canyon track';const step_=async(p,t)=>{stage=t;report(p,t);await new Promise(f=>setTimeout(f,60))};
try{await step_(25,stage);build(0);await step_(55,'Assembling wasteland rigs');snap();await step_(85,'Baking lighting & dust shaders');renderer.compile(scene,camera);requestAnimationFrame(loop);await step_(100,'Ignition — engine hot')}
catch(err){throw new Error(stage+': '+(err?.message??err))}}
