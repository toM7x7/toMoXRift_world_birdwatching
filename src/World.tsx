import {useFrame,useThree} from '@react-three/fiber'
import {SpawnPoint,useXRift} from '@xrift/world-components'
import {useEffect,useMemo,useRef} from 'react'
import * as THREE from 'three'
import {addLickBakes,type LickBakeFile} from '@bird/branch'
import {loadJson} from './loadFile'
import {lightShape,loadLodBake,lodState} from './birdLod'
import {viewerAt,viewerFrustum} from './viewer'
import {loadBird,type BirdSource} from '@bird/model'
import {DEFS as SITE_DEFS} from './exhibits/sites'
import {DEFS as TREE_DEFS} from './exhibits/trees'
import {DEFS as WETLAND_DEFS} from './exhibits/wetland'
import type {Exhibit,ExhibitDef} from './exhibits/types'
import layout from '../design/layout-v3.json'
import {Forest} from './site/Forest'
import {Structures} from './site/Structures'
import {Terrain} from './site/Terrain'
import {Water} from './site/Water'
import {Sky} from './Sky'
import {daylight,updateDaylight} from './daylight'
import {parkSeconds} from './parkTime'
import {Clocks} from './site/Clocks'
import {Flocks} from './site/Flocks'

export interface WorldProps{
 position?:[number,number,number]
 scale?:number
 /** development: no spawn point (its green marker would stand in the captures) */
 noSpawn?:boolean
 /** development: only these exhibits (keys); the ground, the patches and the light stay */
 only?:string[]
 /** development: every bird moves every frame and is drawn from anywhere (no thinning by distance) */
 noCull?:boolean
 /** development: the far birds' light shapes: 'off' never, 'all' at every distance (to look at them) */
 lod?:'on'|'off'|'all'
 /** development: false: make every light shape here, not from public/bird-lod.bin (scripts/bake-lod.mjs) */
 lodBake?:boolean
}

/**
 * The entrance (layout-v3.json spawn): the top of the forest path on the south hill, +5.0, facing north (-Z).
 * The path goes down through the woods to the centre (+3.0); the wetland and the lake open from its window.
 */
export const SPAWN:[number,number,number]=[0,5.0,46]

/** where each exhibit stands, by key: layout-v3.json (at, y, yaw), the one place they are written */
const PLACES=new Map(layout.exhibits.map(e=>[e.key,{at:e.at as [number,number],y:e.y,yaw:e.yaw}]))

export const DEFS:ExhibitDef[]=[...SITE_DEFS,...TREE_DEFS,...WETLAND_DEFS].map(d=>{
 const p=PLACES.get(d.key)
 if(!p)throw new Error('bird-watching: no place in layout-v3.json for '+d.key)
 return {...d,...p}
})

/** development: the exhibits built so far, by key */
export const live=new Map<string,{def:ExhibitDef;exhibit:Exhibit}>()

/**
 * The lightness rules for the birds (design/experience-v2.md §7), from where the viewer's camera is:
 *  - a bird moves every frame within 20 m, every 2nd frame within 40 m, every 4th beyond (each exhibit on its own
 *    phase, so the thinned ones spread over the frames); the time it missed comes with its next update;
 *  - beyond 60 m it is not drawn and does not move (the lake, seen across the water: 150 m);
 *  - a greenhouse's birds are drawn only for someone inside it (2.5 m beyond its glass, to walk in through the door);
 *  - only birds within 40 m cast a shadow;
 *  - the updates due in a frame share a budget (updateBudget, ms of this device's own time): the most overdue first,
 *    then the nearest in view; what does not fit waits for the next frame (more overdue, so first then). On a slow
 *    device (a Quest is 3-5 times slower than a PC) the birds move in coarser steps instead of the frames dropping.
 * The distances are in the world's own metres (its position and scale do not matter). The camera is read with
 * getWorldPosition: in VR it is a child of the player's rig (xrift-world-dev-gotchas).
 */
const NEAR=20,MID=40,DRAW_FAR=60,LAKE_FAR=150,GH_MARGIN=2.5
const GREENHOUSES=layout.structures.filter(s=>s.kind==='greenhouse').map(s=>s.circle as number[])
function greenhouseAt(x:number,z:number,margin=0){
 return GREENHOUSES.findIndex(([cx,cz,r])=>Math.hypot(x-cx,z-cz)<r+margin)
}
/** development: the time the birds' update() took, summed since the last reset, and how many frames that was */
export const updateStats={ms:0,frames:0,updates:0,outOfSight:0,deferred:0,byKey:{} as Record<string,number>}
/**
 * The birds' share of a frame (design/experience-v2.md §7: 4 ms of work a frame on a Quest, the birds most of it).
 * The first update due always runs, however long it takes. Development: ?budget=ms (a PC at 0.8 ms is like a Quest).
 */
export const updateBudget={ms:3}
/**
 * an exhibit's update, waiting for the frame's budget: late = frames past when it was due; rank = 0 near ... 3 out
 * of sight; cost = what its updates have taken lately (ms), to leave one that would overrun the budget for later
 */
interface Job{key:string;late:number;rank:number;cost:number;run(t:number):void}
const due:Job[]=[]
/** one exhibit a frame may do its prepare() work, for this long (ms); prepared: when each finished (s after load) */
const PREPARE_MS=2
const prepareToken={frame:-1}
export const prepared:Record<string,number>={}
const camWorld=new THREE.Vector3()
/**
 * Out of sight: an exhibit whose sphere is outside the view moves only every OUT_EVERY frames, like a far one (the
 * time it skipped is carried, so its birds do the same things, in coarser steps). What decides drawing and shadows
 * stays the distance: a bird behind the viewer still casts its shadow into the view. The sphere is the exhibit's
 * scenery and birds as built, at least OUT_MIN_R, widened by OUT_MARGIN: a turn of the head reaches it a few frames
 * before it shows. The view is worked out once a frame.
 */
const OUT_EVERY=4,OUT_MIN_R=6,OUT_MARGIN=4
const view={time:-1,frustum:new THREE.Frustum()}
const sphereWorld=new THREE.Sphere()

/**
 * The birds' bodies are posed by their shader (neck, wings and tail turn there), so the kit leaves them out of three's
 * view culling (frustumCulled false): every bird drawn from behind the camera too. Here each species' shape gets a
 * sphere wide enough for any pose (1.5 times its longest side, from its middle: wings spread, neck stretched), and the
 * bodies are culled like everything else. Only the meshes that draw a bird's own shape (BirdSource.geometry): the legs
 * and the rest the kit makes again each frame keep their own setting. Development: __birdWatching.cullCheck() draws the
 * view with and without this, and no pixel may change (scripts/perf-check.mjs --cull-check).
 */
function cullBodies(object:THREE.Object3D,sources:BirdSource[]){
 for(const s of sources)s.geometry.userData.birdId=s.info.id
 const shapes=new Set(sources.map(s=>s.geometry))
 for(const g of shapes){
  if(g.userData.cullSphere)continue
  g.computeBoundingBox()
  const box=g.boundingBox!,size=box.getSize(new THREE.Vector3())
  g.boundingSphere=new THREE.Sphere(box.getCenter(new THREE.Vector3()),1.5*Math.max(size.x,size.y,size.z))
  g.userData.cullSphere=true
 }
 object.traverse(o=>{
  const m=o as THREE.Mesh
  if(!m.isMesh||!shapes.has(m.geometry))return
  m.userData.fullShape=m.geometry
  if(!m.frustumCulled){m.frustumCulled=true;m.userData.culledByWorld=true}
 })
}

/** far birds (MID and beyond) draw the light shape of birdLod.ts; near ones their own */
function putShapes(object:THREE.Object3D,far:boolean){
 let waiting=false
 object.traverse(o=>{
  const full=o.userData.fullShape as THREE.BufferGeometry|undefined
  if(!full)return
  const lod=far?lightShape(full):null
  if(far&&!lod)waiting=true
  ;(o as THREE.Mesh).geometry=lod??full
 })
 return waiting
}

/** the middle of the park (x, z), where the sun's shadow camera looks */
const PARK_CENTRE:[number,number]=[8,3]
/** the sun's distance from the park centre (m), along its direction (daylight.lightDir) */
const SUN_DIST=130

/**
 * The bird-watching world, grey-box: every species of bird-kit in a place of its own kind (concept plan C's areas),
 * moving as the kit's lab moves it. The GLBs are public/bird-<id>.glb (not in a sub-folder: an upload from Windows
 * names those with a backslash and serves them as 404), the runtime is bird-kit/src/bird. No names on anything.
 */
// lod 'off' by default (user, 2026-12-10: the light shapes made the birds look worse; the birds' own shapes come first)
export const World:React.FC<WorldProps>=({position=[0,0,0],scale=1,noSpawn=false,only,noCull=false,lod='off',lodBake=true})=>{
 const defs=useMemo(()=>only?DEFS.filter(d=>only.includes(d.key)):DEFS,[only])
 const {baseUrl}=useXRift()
 useEffect(()=>{if(lodBake&&lod!=='off')loadLodBake(`${baseUrl}bird-lod.bin`)},[baseUrl,lodBake,lod])
 // after every ExhibitSlot (they queue at priority -1): the updates due, within the budget
 useFrame(s=>{
  updateStats.frames++
  if(!due.length)return
  due.sort((a,b)=>b.late-a.late||a.rank-b.rank)
  // the birds' clock: seconds into the park's day (parkTime.ts), the same for everyone
  const t=parkSeconds()
  let spent=0
  for(let i=0;i<due.length;i++){
   const j=due[i]
   if(i>0&&spent+j.cost>updateBudget.ms){updateStats.deferred++;continue}
   const t0=performance.now()
   j.run(t)
   const ms=performance.now()-t0
   j.cost+=(ms-j.cost)*0.2
   spent+=ms
   updateStats.ms+=ms
   updateStats.byKey[j.key]=(updateStats.byKey[j.key]??0)+ms
   updateStats.updates++
  }
  due.length=0
 })
 return (
  <group position={position} scale={scale}>
   <Daylight/>
   <Sky/>
   <Sun/>
   <Terrain/>
   <Water/>
   <Structures/>
   <Forest/>
   <Clocks/>
   <Flocks/>
   {defs.map(d=><ExhibitSlot key={d.key} def={d} noCull={noCull} lod={lod}/>)}
   {!noSpawn&&<SpawnPoint position={SPAWN} yaw={0}/>}
  </group>
 )
}

/**
 * The park's day (daylight.ts), worked out once a frame before anything reads it (priority -2), and the sky light and
 * the air it sets. 霧はふだんごく薄く（遠くの山 Mountains.tsx の霞と合わせる。地面の端は遠景の地形が続きを描く）、
 * 夜明けは濃い。Inside a greenhouse at night the sky light is the greenhouse's lamps (warm, brighter) and the air past the glass is dark: only this
 * viewer's, as the lights are each viewer's own, and no light is added.
 */
function Daylight(){
 const hemi=useRef<THREE.HemisphereLight>(null)
 const fog=useMemo(()=>new THREE.Fog('#d6e1ea',150,3000),[])
 // the scene's air (a fog attached to a group is not the scene's: three reads scene.fog only)
 const scene=useThree(s=>s.scene)
 useEffect(()=>{
  const before=scene.fog
  scene.fog=fog
  return ()=>{if(scene.fog===fog)scene.fog=before}
 },[scene,fog])
 const indoor=useRef(0)
 useFrame((s,dt)=>{
  updateDaylight(parkSeconds())
  viewerAt(s.camera,camWorld)
  const inside=greenhouseAt(camWorld.x,camWorld.z)>=0?1:0
  indoor.current+=(inside-indoor.current)*Math.min(1,dt*1.5)
  const lamp=indoor.current*daylight.glow
  const h=hemi.current
  if(h){
   h.color.copy(daylight.hemi.sky).lerp(LAMP,lamp*0.55)
   h.groundColor.copy(daylight.hemi.ground).lerp(LAMP_FLOOR,lamp*0.6)
   h.intensity=daylight.hemi.intensity+lamp*0.2
  }
  // in the lamplight the night outside the glass sinks into the dark (the sky and the far hills take no fog)
  fog.color.copy(daylight.fog.color).lerp(NIGHT_OUTSIDE,lamp)
  fog.near=daylight.fog.near+(9-daylight.fog.near)*lamp
  fog.far=daylight.fog.far+(28-daylight.fog.far)*lamp
 },-2)
 return <hemisphereLight ref={hemi} args={['#eef4fb','#7d7356',0.95]}/>
}
const LAMP=new THREE.Color('#ffd7a3')
const LAMP_FLOOR=new THREE.Color('#8a6a48')
const NIGHT_OUTSIDE=new THREE.Color('#141d30')

/**
 * The sun (by night the moon), from daylight.ts: at the design's morning low from the east-south-east, behind the
 * viewers; at midday from the south, 33 deg up; in the evening from the west-south-west. Never below 12 deg for the
 * shadows, whose camera spans the whole park: 170 m across the light, 80 m along it (4096 texels: about 4 cm and 2 cm;
 * 2048 on phones and headsets: 8 cm and 4 cm). That box holds the park from every direction the day takes.
 */
/**
 * Phones and stand-alone headsets (experience-v2 §7: shadow map 2048 there, 4096 on a PC). Read once from the browser's
 * name: a Quest's browser and every phone's say so; a PC with a headset on a cable keeps the PC's map.
 */
const LITE=typeof navigator!=='undefined'&&/Android|iPhone|iPad|iPod|Mobile|OculusBrowser|Quest|Pico/i.test(navigator.userAgent)
const SHADOW_MAP=LITE?2048:4096

function Sun(){
 const target=useMemo(()=>new THREE.Object3D(),[])
 const light=useRef<THREE.DirectionalLight>(null)
 const step=useRef(-1)
 const [cx,cz]=PARK_CENTRE
 useFrame(()=>{
  const l=light.current
  if(!l)return
  l.color.copy(daylight.light.color)
  l.intensity=daylight.light.intensity
  if(step.current!==daylight.lightStep){
   step.current=daylight.lightStep
   const d=daylight.lightDir
   l.position.set(cx+d.x*SUN_DIST,d.y*SUN_DIST,cz+d.z*SUN_DIST)
  }
 })
 return (
  <>
   <primitive object={target} position={[cx,0,cz]}/>
   <directionalLight
    ref={light} target={target}
    position={[cx,SUN_DIST,cz]} intensity={1.9} color="#fff1de" castShadow
    shadow-mapSize-width={SHADOW_MAP} shadow-mapSize-height={SHADOW_MAP}
    shadow-camera-left={-85} shadow-camera-right={85} shadow-camera-top={40} shadow-camera-bottom={-40}
    shadow-camera-near={10} shadow-camera-far={260} shadow-bias={-0.0004} shadow-normalBias={0.04}
   />
  </>
 )
}

function ExhibitSlot({def,noCull,lod}:{def:ExhibitDef;noCull:boolean;lod:'on'|'off'|'all'}){
 const {baseUrl}=useXRift()
 const holder=useRef<THREE.Group>(null)
 const built=useRef<Exhibit|null>(null)
 const reach=useRef(new THREE.Sphere())
 // next: the frame it is due (the first ones spread over 4 frames by the key)
 const pace=useRef({frame:0,owed:0,tier:-1,ready:false,far:false,lodVersion:-1,out:false,next:[...def.key].reduce((h,c)=>h*31+c.charCodeAt(0)|0,7)&3})
 const job=useRef<Job|null>(null)
 const gh=useMemo(()=>greenhouseAt(def.at[0],def.at[1]),[def])
 useEffect(()=>{
  let gone=false
  const bakes=Promise.all((def.bakes??[]).map(name=>loadJson<LickBakeFile>(`${baseUrl}${name}`)
   .then(addLickBakes).catch(()=>{})))
  Promise.all([...def.files.map(f=>loadBird(`${baseUrl}bird-${f}.glb`).then(s=>[f,s] as [string,BirdSource])),bakes])
   .then(all=>{
    const list=all.slice(0,def.files.length) as [string,BirdSource][]
    if(gone||!holder.current)return
    const exhibit=def.build(Object.fromEntries(list))
    cullBodies(exhibit.object,list.map(l=>l[1]))
    // its reach in the holder's space (the object is placed at the holder's origin)
    const box=new THREE.Box3().setFromObject(exhibit.object)
    if(box.isEmpty())box.setFromCenterAndSize(new THREE.Vector3(),new THREE.Vector3(1,1,1))
    box.getBoundingSphere(reach.current)
    reach.current.radius=Math.max(reach.current.radius,OUT_MIN_R)+OUT_MARGIN
    built.current=exhibit
    holder.current.add(exhibit.object)
    live.set(def.key,{def,exhibit})
   })
   .catch(e=>console.error('bird-watching: '+def.key,e))
  return ()=>{
   gone=true
   const e=built.current
   if(e){e.object.removeFromParent();e.dispose?.()}
   built.current=null
   live.delete(def.key)
  }
 },[baseUrl,def])
 useFrame((s,dt)=>{
  const e=built.current,h=holder.current
  if(!e||!h?.parent)return
  const p=pace.current
  p.owed+=dt
  p.frame++
  let tier=0
  if(!noCull){
   viewerAt(s.camera,camWorld)
   h.parent.worldToLocal(camWorld)
   const d=Math.hypot(camWorld.x-def.at[0],camWorld.z-def.at[1])
   const hidden=d>(def.key==='lake'?LAKE_FAR:DRAW_FAR)||(gh>=0&&greenhouseAt(camWorld.x,camWorld.z,GH_MARGIN)!==gh)
   tier=hidden?3:d<NEAR?0:d<MID?1:2
   if(tier<2){
    if(view.time!==s.clock.elapsedTime){view.time=s.clock.elapsedTime;viewerFrustum(s.camera,view.frustum)}
    p.out=!view.frustum.intersectsSphere(sphereWorld.copy(reach.current).applyMatrix4(h.matrixWorld))
   }else p.out=false
  }
  if(tier!==p.tier){
   h.visible=tier<3
   if((tier<2)!==(p.tier<2)||p.tier<0)e.object.traverse(o=>{
    if(!(o as THREE.Mesh).isMesh)return
    o.userData.castShadow0??=o.castShadow
    o.castShadow=tier<2&&o.userData.castShadow0
   })
   p.tier=tier
  }
  // the light shapes: on a change of distance, and when one it waited for is made
  const far=lod==='all'||(lod==='on'&&tier>=1)
  if(tier<3&&(far!==p.far||(p.lodVersion>=0&&p.lodVersion!==lodState.version))){
   p.far=far
   p.lodVersion=putShapes(e.object,far)?lodState.version:-1
  }
  if(p.out)updateStats.outOfSight++
  if(tier===3||p.frame<p.next){
   if(!p.ready&&e.prepare&&prepareToken.frame!==updateStats.frames){
    prepareToken.frame=updateStats.frames
    p.ready=e.prepare(PREPARE_MS)
    if(p.ready)prepared[def.key]=+s.clock.elapsedTime.toFixed(1)
   }
   return
  }
  const j=job.current??={key:def.key,late:0,rank:0,cost:0,run(t){
   const e=built.current
   if(!e)return
   e.update(t,Math.min(p.owed,0.25))
   p.owed=0
   p.next=p.frame+(p.out?OUT_EVERY:p.tier===0?1:p.tier===1?2:4)
  }}
  j.late=p.frame-p.next
  j.rank=p.out?3:tier
  due.push(j)
 },-1)
 return <group ref={holder} name={'exhibit-'+def.key} position={[def.at[0],def.y??0,def.at[1]]} rotation-y={def.yaw}/>
}
