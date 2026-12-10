/**
 * Development entry (npm run dev, 5366). Not part of the production build.
 *  (no query)            walk around (the official DevEnvironment), from the entrance
 *  ?cam=x,y,z,tx,ty,tz   a fixed camera, for captures
 *  ?only=key1,key2       only these exhibits (src/exhibits/*.ts DEFS keys)
 *  ?cull=0               every bird moves every frame and is drawn from anywhere (World.tsx: no thinning by distance)
 *  ?lod=on|all           the far birds' light shapes (birdLod.ts), off by default (they made the birds look worse):
 *                        beyond the first distance, or at every distance (to look at them)
 *  ?lodbake=0            make every light shape in the page, not from public/bird-lod.bin (scripts/bake-lod.mjs)
 *  ?budget=0.8           the birds' update budget a frame, ms (World.tsx updateBudget; 0.8 on a PC is about a Quest)
 *  ?at=56.5              start the park's clock at this minute of its hour (parkTime.ts: 0 dawn, 10 the design's morning,
 *                        35 midday, 47 evening, 58 the moonlit night)
 *  ?speed=20             the park's clock runs this many times as fast (to watch the day go by; the birds hurry too)
 * window.__birdWatching: exhibits() (key, area, where, its state()), time() / time(t) (the park's clock, seconds into its
 * hour: read it, or go on from t), flocks() (the timetable's flocks: Flocks.tsx), cam([..6]|null), ray(x,z) (the y where a ray straight down first meets a collider, or null), rayUp(x,z) (the same from under the ground: the ground alone), ground() (the
 * ground's and the water's vertex and triangle counts and build times)
 */
import {useFrame,type RootState} from '@react-three/fiber'
import * as THREE from 'three'
import {useRapier} from '@react-three/rapier'
import {DevEnvironment,XRiftProvider,type CameraConfig,type PhysicsConfig} from '@xrift/world-components'
import {useRef} from 'react'
import {createRoot} from 'react-dom/client'
import xriftConfig from '../xrift.json'
import {SPAWN,World,live,prepared,updateBudget,updateStats} from './World'
import {viewerPin} from './viewer'
import {lodBakeEntries,lodMakeHere,lodState} from './birdLod'
import {parkClock,parkSeconds} from './parkTime'
import {flocks} from './site/Flocks'
import {groundStats} from './site/Terrain'
import {waterStats} from './site/Water'

const rootElement=document.getElementById('root')
if(!rootElement)throw new Error('Root element not found')
const worldConfig=xriftConfig.world as {physics?:PhysicsConfig;camera?:CameraConfig}
const q=new URLSearchParams(location.search)
const pin={pose:q.get('cam')?.split(',').map(Number)??null as number[]|null}
if(pin.pose?.length===6){
 viewerPin.at=new THREE.Vector3(pin.pose[0],pin.pose[1],pin.pose[2])
 viewerPin.look=new THREE.Vector3(pin.pose[3],pin.pose[4],pin.pose[5])
}
const only=q.get('only')?.split(',').filter(Boolean)
const noCull=q.get('cull')==='0'
const lod=(q.get('lod')??'off') as 'on'|'off'|'all'
if(q.get('budget'))updateBudget.ms=Number(q.get('budget'))
const lodBake=q.get('lodbake')!=='0'
lodMakeHere.on=!lodBake
if(q.get('speed'))parkClock.rate=Number(q.get('speed'))
if(q.get('at'))parkClock.offset+=Number(q.get('at'))*60-parkSeconds()

;(window as unknown as {__birdWatching:unknown}).__birdWatching={
 exhibits:()=>[...live.values()].map(({def,exhibit})=>({key:def.key,area:def.area,at:def.at,yaw:def.yaw,state:exhibit.state?.()})),
 time:(t?:number)=>{if(t!==undefined)parkClock.offset+=t-parkSeconds();return parkSeconds()},
 cam:(pose:number[]|null)=>{
  pin.pose=pose
  viewerPin.at=pose?.length===6?new THREE.Vector3(pose[0],pose[1],pose[2]):null
  viewerPin.look=pose?.length===6?new THREE.Vector3(pose[3],pose[4],pose[5]):null
 },
}

/** the walking player would take the camera back: pin it on every drawing instead */
function DevCameraPin(){
 useFrame(s=>{
  const p=pin.pose
  if(!p||p.length!==6)return
  s.camera.position.set(p[0],p[1],p[2])
  s.camera.lookAt(p[3],p[4],p[5])
  s.camera.updateMatrixWorld()
  s.gl.render(s.scene,s.camera)
 },1)
 return null
}

/**
 * ray(x,z[,fromY]): a ray straight down from y=60 (or fromY, to start under a roof) against every collider (Rapier);
 * the hit's y, or null. A ray exactly through a heightfield's vertex can miss: the ray is cast 1 mm off the given point.
 * headroom(x,z,y): from y upward, the distance to the first collider above (null: open sky within 10 m).
 * render(): the last frame's draw calls and triangles (three's renderer.info).
 */
function DevRay(){
 const {world,rapier}=useRapier()
 const hooks=(window as unknown as {__birdWatching:Record<string,unknown>}).__birdWatching
 hooks.ray=(x:number,z:number,fromY?:number)=>{
  const from=fromY??60
  const hit=world.castRay(new rapier.Ray({x:x+0.001,y:from,z:z+0.001},{x:0,y:-1,z:0}),200,true)
  return hit?from-hit.timeOfImpact:null
 }
 hooks.headroom=(x:number,z:number,y:number)=>{
  const hit=world.castRay(new rapier.Ray({x:x+0.001,y:y+0.05,z:z+0.001},{x:0,y:1,z:0}),10,false)
  return hit?hit.timeOfImpact+0.05:null
 }
 // from under the ground upward: the ground alone, whatever is built on it (the lake's bed is -1.9)
 hooks.rayUp=(x:number,z:number)=>{
  const hit=world.castRay(new rapier.Ray({x:x+0.001,y:-2.5,z:z+0.001},{x:0,y:1,z:0}),200,false)
  return hit?-2.5+hit.timeOfImpact:null
 }
 hooks.ground=()=>({ground:{...groundStats},water:{...waterStats}})
hooks.flocks=()=>flocks
 return null
}

/**
 * render(): the last frame's numbers from three's renderer.info (the shadow pass included).
 * costs(): each exhibit's triangles (meshes under it, instances counted), meshes, and the mean time of its update()
 * over 30 calls stepping the clock by 1/60 s (the CPU side of one frame).
 */
function DevRender(){
 const hooks=(window as unknown as {__birdWatching:Record<string,unknown>}).__birdWatching
 const three=useRef<RootState|null>(null)
 /**
  * split(): the main pass alone (the shadow map is not drawn again), part by part: each part drawn alone from the
  * same camera. Exhibits are split into the meshes three may cull (outside the view) and those it never culls.
  * shadow: the last frame's calls and triangles less the main pass's.
  */
 /**
  * cullCheck(): the view drawn twice into a small target, with the birds' bodies culled (World.tsx cullBodies) and with
  * them all drawn; diff: pixels that differ (none, if no body is culled while it is in view); culled: bodies outside.
  */
 hooks.cullCheck=()=>{
  const s=three.current
  if(!s)return null
  const {gl,scene,camera}=s
  const w=480,h=270,rt=new THREE.WebGLRenderTarget(w,h)
  const draw=()=>{
   gl.setRenderTarget(rt)
   gl.render(scene,camera)
   const px=new Uint8Array(w*h*4)
   gl.readRenderTargetPixels(rt,0,0,w,h,px)
   gl.setRenderTarget(null)
   return px
  }
  const auto=gl.shadowMap.autoUpdate
  gl.shadowMap.autoUpdate=false
  const bodies:THREE.Object3D[]=[]
  scene.traverseVisible(o=>{if(o.userData.culledByWorld)bodies.push(o)})
  camera.updateMatrixWorld()
  const f=new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
  const culled=bodies.filter(o=>!f.intersectsObject(o)).length
  const a=draw()
  for(const o of bodies)o.frustumCulled=false
  const b=draw()
  for(const o of bodies)o.frustumCulled=true
  gl.shadowMap.autoUpdate=auto
  rt.dispose()
  let diff=0
  for(let i=0;i<a.length;i+=4)if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>6)diff++
  return {diff,bodies:bodies.length,culled}
 }
 hooks.split=()=>{
  const s=three.current
  if(!s)return null
  const {gl,scene,camera}=s
  const frame={calls:gl.info.render.calls,triangles:gl.info.render.triangles}
  const meshes:THREE.Mesh[]=[]
  scene.traverseVisible(o=>{if((o as THREE.Mesh).isMesh)meshes.push(o as THREE.Mesh)})
  const part=(m:THREE.Mesh)=>{
   for(let o:THREE.Object3D|null=m;o;o=o.parent){
    if(o.name.startsWith('exhibit-'))return m.frustumCulled?'exhibits (culled)':'exhibits (never culled)'
    if(/^(structures|forest|terrain|water|mountains|sky)/.test(o.name))return o.name.replace(/-.*/,'')
   }
   return 'other'
  }
  const parts=new Map<string,THREE.Mesh[]>()
  for(const m of meshes){const p=part(m);if(!parts.has(p))parts.set(p,[]);parts.get(p)!.push(m)}
  const auto=gl.shadowMap.autoUpdate
  gl.shadowMap.autoUpdate=false
  const out:Record<string,{calls:number,triangles:number,meshes?:number}>={}
  gl.render(scene,camera)
  out.main={calls:gl.info.render.calls,triangles:gl.info.render.triangles,meshes:meshes.length}
  out.shadow={calls:frame.calls-out.main.calls,triangles:frame.triangles-out.main.triangles}
  for(const [p,list] of parts){
   for(const m of meshes)m.visible=false
   for(const m of list)m.visible=true
   gl.render(scene,camera)
   out[p]={calls:gl.info.render.calls,triangles:gl.info.render.triangles,meshes:list.length}
  }
  for(const m of meshes)m.visible=true
  gl.shadowMap.autoUpdate=auto
  return out
 }
 /** lickBakes(): every complete lick search of the exhibits built, as one LickBakeFile (scripts/bake-licks.mjs) */
 hooks.lickBakes=()=>{
  const searches:Record<string,unknown>={}
  for(const {exhibit} of live.values())for(const b of exhibit.bakes?.()??[])searches[b.key]=b.search
  return {version:1,searches}
 }
 /** updates(reset): the birds' update() time per frame since the last reset (World.tsx updateStats); outOfSight: how
  *  many near exhibits a frame were out of the view (moved only every OUT_EVERY frames) */
 hooks.updates=(reset?:boolean,top=3)=>{
  const r={msPerFrame:updateStats.frames?updateStats.ms/updateStats.frames:0,updatesPerFrame:updateStats.frames?updateStats.updates/updateStats.frames:0,
   drawn:[...live.values()].filter(l=>l.exhibit.object.parent?.visible!==false).length,
   prepared:{...prepared},
   outOfSight:updateStats.frames?+(updateStats.outOfSight/updateStats.frames).toFixed(1):0,
   deferred:updateStats.frames?+(updateStats.deferred/updateStats.frames).toFixed(1):0,
   top:Object.entries(updateStats.byKey).map(([k,v])=>[k,+(v/Math.max(1,updateStats.frames)).toFixed(2)]).sort((a,b)=>(b[1] as number)-(a[1] as number)).slice(0,top)}
  if(reset)Object.assign(updateStats,{ms:0,frames:0,updates:0,outOfSight:0,deferred:0,byKey:{}})
  return r
 }
 /** meshes(): each exhibit's triangles, split into the birds' bodies (BirdSource shapes), the rest of the kit's moving
  *  parts (never culled: legs, tongues...), and its scenery; with the biggest scenery meshes */
 hooks.meshes=()=>Object.fromEntries([...live.entries()].map(([key,{exhibit}])=>{
  const out={bodies:0,bodyCount:0,moving:0,scenery:0,big:[] as [string,number][]}
  exhibit.object.traverse(o=>{
   const m=o as THREE.Mesh
   if(!m.isMesh)return
   const g=m.geometry,n=Math.round((g.index?g.index.count:g.getAttribute('position').count)/3*((m as unknown as THREE.InstancedMesh).count??1))
   if(m.userData.culledByWorld){out.bodies+=n;out.bodyCount++}
   else if(!m.frustumCulled)out.moving+=n
   else{out.scenery+=n;out.big.push([(m.name||g.type)+((m as unknown as THREE.InstancedMesh).isInstancedMesh?'(x'+(m as unknown as THREE.InstancedMesh).count+')':''),n])}
  })
  out.big=out.big.sort((a,b)=>b[1]-a[1]).slice(0,3)
  return [key,out]
 }))
 /** lod(): the light shapes made so far (triangles before and after, ms to make) */
 hooks.lod=()=>({...lodState,made:[...lodState.made]})
 /** lodBake(): every light shape asked for, to save (scripts/bake-lod.mjs); waiting: how many are still to come */
 hooks.lodBake=()=>lodBakeEntries()
 /** shapes(): the birds' own shapes (World.tsx marks them): their attributes, index, morphs, groups */
 hooks.shapes=()=>{
  const seen=new Map<THREE.BufferGeometry,string>()
  for(const [key,{exhibit}] of live)exhibit.object.traverse(o=>{const m=o as THREE.Mesh;if(m.userData.culledByWorld||m.geometry?.userData?.cullSphere)seen.set(m.geometry,key)})
  return [...seen].map(([g,key])=>({key,indexed:!!g.index,triangles:(g.index?g.index.count:g.getAttribute('position').count)/3,
   vertices:g.getAttribute('position').count,attributes:Object.fromEntries(Object.entries(g.attributes).map(([n,a])=>[n,a.itemSize+(a.normalized?'n':'')+':'+a.array.constructor.name])),
   morphs:Object.keys(g.morphAttributes),groups:g.groups.length}))
 }
 hooks.costs=()=>[...live.entries()].map(([key,{exhibit}])=>{
  let triangles=0,meshes=0,casters=0
  exhibit.object.traverse(o=>{
   const m=o as THREE.Mesh
   if(!m.isMesh||!m.visible)return
   const g=m.geometry,n=(g.index?g.index.count:g.getAttribute('position').count)/3
   triangles+=n*((m as unknown as THREE.InstancedMesh).count??1);meshes++
   if(m.castShadow)casters++
  })
  const t0=performance.now(),base=parkSeconds()
  for(let i=0;i<30;i++)exhibit.update(base+i/60,1/60)
  return {key,triangles:Math.round(triangles),meshes,casters,updateMs:+((performance.now()-t0)/30).toFixed(3)}
 }).sort((a,b)=>b.triangles-a.triangles)
 useFrame((s)=>{
  const gl=s.gl
  three.current=s
  hooks.render=()=>({calls:gl.info.render.calls,triangles:gl.info.render.triangles,geometries:gl.info.memory.geometries,
   textures:gl.info.memory.textures,programs:gl.info.programs?.length})
 })
 return null
}

createRoot(rootElement).render(
 <XRiftProvider baseUrl="/">
  <DevEnvironment physicsConfig={worldConfig.physics} camera={worldConfig.camera} spawnPosition={[SPAWN[0],SPAWN[1]+1.6,SPAWN[2]]}>
   <DevCameraPin/>
   <DevRay/>
   <DevRender/>
   <World noSpawn only={only} noCull={noCull} lod={lod} lodBake={lodBake}/>
  </DevEnvironment>
 </XRiftProvider>,
)
