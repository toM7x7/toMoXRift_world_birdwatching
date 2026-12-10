import * as THREE from 'three'
import {BirdActor,PERCH_R,type Foothold} from '@bird/actor'
import {hash} from '@bird/brain'
import {DiveActor} from '@bird/dive'
import {makeLake,type LakeSite} from '@bird/lake'
import type {BirdSource} from '@bird/model'
import {PenguinActor} from '@bird/penguin'
import {makePool} from '@bird/pool'
import {RaptorActor,RAPTOR_SPECIES} from '@bird/raptor'
import {makeRiverside} from '@bird/riverside'
import {speciesOf} from '@bird/species'
import {DAY_S} from '../parkTime'
import {timesOf} from '../timetable'
import {shadows,type Exhibit,type ExhibitDef} from './types'

/*
 * The places bird-kit already has as scenery (lake, pool, riverside), and the small stands of the kit's lab (a bird
 * table for the 'ground' birds, the two-bar stand for the 'bow' bird). Each is driven as bird-kit/lab/main.ts drives it.
 * Everything added here is a plain shape (grey-box).
 */

const r2=(v:number)=>Math.round(v*100)/100
const at=(p:THREE.Vector3)=>[r2(p.x),r2(p.y),r2(p.z)]
const plain=(color:number)=>new THREE.MeshStandardMaterial({color,roughness:1})

/** release what a group of plain meshes holds */
function release(o:THREE.Object3D){
 o.traverse(m=>{
  const mesh=m as THREE.Mesh
  if(!mesh.isMesh)return
  mesh.geometry.dispose()
  for(const mat of Array.isArray(mesh.material)?mesh.material:[mesh.material])mat.dispose()
 })
}

/**
 * The kit's waters are open boxes (a bottom and a sheet of water, no sides): seen through the water, the cut edge of
 * the world's ground would show the sky under it. A wall just outside each open side, from the bottom up to the ground.
 * sides: [x0, x1, z0, z1] of each wall's footprint.
 */
function walls(sides:[number,number,number,number][],bottomY:number,topY:number,color:number){
 const g=new THREE.Group(),m=plain(color)
 for(const [x0,x1,z0,z1] of sides){
  const wall=new THREE.Mesh(new THREE.BoxGeometry(x1-x0,topY-bottomY,z1-z0),m)
  wall.position.set((x0+x1)/2,(topY+bottomY)/2,(z0+z1)/2)
  wall.receiveShadow=true
  g.add(wall)
 }
 return g
}

// ---- lake: the osprey and the Steller's sea eagle ----

/**
 * What of the kit's lake the world draws itself (layout-v3.json terrain compose 5): its bed, its sand bank and the grass
 * on it, the stones along the bank's foot and its sheet of water. The world's lake (src/site) is one sheet at the same
 * height (the exhibit's y), the shore is the world's. Left: the post, the dead tree, the rock and the ice floes.
 */
const LAKE_DRAWN_BY_WORLD=new Set([0x384d45,0x968568,0x56674b])
function keepPerchesOnly(lake:THREE.Object3D){
 for(const o of [...lake.children]){
  const m=o as THREE.Mesh
  if(!m.isMesh)continue
  const mat=m.material as THREE.MeshStandardMaterial
  const stone=m.geometry.type==='IcosahedronGeometry'
  if(mat.transparent||stone||LAKE_DRAWN_BY_WORLD.has(mat.color.getHex()))lake.remove(m)
 }
}

/** the lake's place (layout-v3.json lake: at [0, -100], y -0.4, yaw pi/2): world to its own frame */
const LAKE_PLACE={at:[0,-100] as [number,number],y:-0.4,yaw:Math.PI/2}
function lakeLocal(x:number,y:number,z:number){
 const dx=x-LAKE_PLACE.at[0],dz=z-LAKE_PLACE.at[1],c=Math.cos(LAKE_PLACE.yaw),s=Math.sin(LAKE_PLACE.yaw)
 return new THREE.Vector3(c*dx-s*dz,y-LAKE_PLACE.y,s*dx+c*dz)
}
/** the eagle's flyover (world x, y, z): far and high to the north-east, down over the lake, over the plaza's middle
 *  (its deck at 0.3: 4.5 m above it), along the shore, to the floes at z -46 */
const EAGLE_ROUTE:[number,number,number][]=[
 [140,32,-90],[80,16,-62],[56,9,-42],[38,4.8,-32.5],[24,4.2,-36.5],[10,3,-42],[5,2.2,-45],
]

function buildLake(src:Record<string,BirdSource>):Exhibit{
 const object=new THREE.Group()
 const lake=makeLake(1)
 // The eagle's floes are made first, so that each bird can be given its own perches: the osprey the post, the tree and
 // the rock (as when it is alone on the lake), the eagle the floes only, its home floe the one farthest from the
 // osprey's post. (Built the other way round, the osprey would also land and eat on the eagle's floes.)
 const eagle=RAPTOR_SPECIES.owashi
 if(eagle.ice)lake.site.ensureIce?.(eagle.ice.floes)
 const all=lake.site.perches
 const post=all.find(p=>p.kind==='post')??all[0]
 const floes=all.filter(p=>p.kind==='ice').sort((a,b)=>b.p.distanceTo(post.p)-a.p.distanceTo(post.p))
 const siteOf=(perches:LakeSite['perches']):LakeSite=>({...lake.site,perches,ensureIce:undefined})
 // The osprey's plunges at the timetable's :06 :26 :46 (timetable.ts), each after a hover of 6 s and more (the omen).
 // It searches far out over the lake, but fishes near the shore, 9-12 m out (in front of the tower and of the
 // overlook), and hovers at 7 m, not 12 (exaggerated, as VR wants: from the tower an osprey hovering 12 m up over the
 // lake's middle, 60-80 m away where the kit's fish zones are, was a speck).
 // (The lake's frame: world x = local z, world z = -100 - local x.)
 const nearShore=[{c:new THREE.Vector3(-49,0,-11),r:2.5},{c:new THREE.Vector3(-50,0,1),r:2.5}]
 const osprey=RAPTOR_SPECIES.misago
 const misago=new RaptorActor(src.misago,'misago',{...siteOf(all.filter(p=>p.kind!=='ice')),fishZones:nearShore},{
  species:{...osprey,hover:{...osprey.hover,height:7,stepHeight:4}},
  plungeAt:timesOf('osprey'),cycle:DAY_S,
 })
 // The eagle's flyovers at the timetable's :18 :38: gone from its floe beforehand, it comes in from far over the lake
 // to the north-east, down over the water (seen from the plaza some 10 s before), 4.5 m over the plaza's deck at the
 // time itself, on along the shore to the west and down onto a floe.
 const owashi=new RaptorActor(src.owashi,'owashi',siteOf(floes),{
  species:eagle,
  flyover:{at:timesOf('eagle'),route:EAGLE_ROUTE.map(([x,y,z])=>lakeLocal(x,y,z)),over:3,cycle:DAY_S},
 })
 const birds=[misago,owashi]
 for(const b of birds){
  lake.object.add(b.splashes.object)
  shadows(b.object,true,false)
  object.add(b.object)
 }
 keepPerchesOnly(lake.object)
 object.add(lake.object)
 return {
  object,
  update(t){for(const b of birds)b.update({t,mode:'life'})},
  dispose(){for(const b of birds)b.dispose();lake.dispose()},
  state(){
   return {
    birds:birds.map((b,i)=>({id:i?'owashi':'misago',...b.state,p:at(b.position)})),
    apart:r2(misago.position.distanceTo(owashi.position)),
    perches:all.map(p=>({kind:p.kind,p:at(p.p),r:r2(p.radius)})),
   }
  },
 }
}

// ---- pool: three Humboldt penguins ----

/**
 * The penguins' walk (the timetable's :10 :30 :50, penguin.ts parade): out of the pool past its west end, along the
 * rocks path to the plaza's deck (it rises 0.3 m there, as a ramp: no hop), round by the clock and back, in single file.
 * The route in world coordinates (x, ground y, z; the y measured with the dev page's ray), turned into the pool's own
 * frame from its place in layout-v3.json (at [55, -22], yaw pi, y 0).
 */
// (it starts 2 m off the pool's box: the file queues behind its first point, on the ground, not in the box)
const PARADE_ROUTE:[number,number,number][]=[
 [47.8,0,-22.5],[47.0,0,-23.0],[45.6,0.02,-24.0],[44.9,0.08,-25.6],
 [44.7,0.17,-27.5],[44.5,0.26,-29.2],[43.6,0.3,-30.2],[42.2,0.3,-31.0],
]
const POOL_PLACE={at:[55,-22] as [number,number],y:0,yaw:Math.PI}
const PARADE={
 at:timesOf('penguin'),
 path:PARADE_ROUTE.map(([x,y,z])=>{
  const dx=x-POOL_PLACE.at[0],dz=z-POOL_PLACE.at[1],c=Math.cos(POOL_PLACE.yaw),s=Math.sin(POOL_PLACE.yaw)
  // world = at + R(yaw) local  ->  local = R(-yaw) (world - at)
  return new THREE.Vector3(c*dx-s*dz,y-POOL_PLACE.y,s*dx+c*dz)
 }),
 gap:0.7,stay:12,
}

function buildPool(src:Record<string,BirdSource>):Exhibit{
 const object=new THREE.Group()
 const pool=makePool(1)
 // The kit moves every member of a colony alike: on the bank each stands at a place that comes from its id alone
 // (penguin.ts home(): z = -0.65..0.65 by hash(seed, site seed, 910)) and steps 0.45 m toward the middle and back at
 // the same moment; in the water all take one route at one time (one swimming loop, one place to float at its start,
 // one ring of porpoising leaps: makeWaterTour). Three ids taken as they come stood and swam inside one another.
 // Here, without touching the kit:
 //  - ids whose places are on one side of the middle, 0.3 m apart (so the steps go the same way, side by side)
 //  - each swims its own copy of the loop, started a third of the way round from the last (a copy of the site with the
 //    loop's points turned; the roster memberSeeds stays the one shared array, for the chorus)
 // Which ids and which turn: searched over humboldt-0..399 for the three that keep farthest apart through a whole life
 // plan (1600 s, every 0.25 s). The porpoising ring is the same for all in the kit, so they still come within 0.1-0.2 m
 // of one another for a moment there (twice in the plan); everywhere else they keep 0.3 m and more.
 const COLONY:[string,number][]=[['humboldt-229',2],['humboldt-155',1],['humboldt-199',0]]
 const ids=COLONY.map(c=>c[0])
 const birds=COLONY.map(([id,third])=>{
  const turn=-2*Math.PI*third/3,c=Math.cos(turn),sn=Math.sin(turn)
  // (the loop is an ellipse 1.4 x 1.15: turn it on the circle it is stretched from)
  const swimPoints=pool.site.swimPoints.map(q=>{
   const x=q.x/1.4,z=q.z/1.15
   return new THREE.Vector3(1.4*(c*x-sn*z),q.y,1.15*(sn*x+c*z))
  })
  return new PenguinActor(src.humboldt,id,{...pool.site,swimPoints},{parade:PARADE})
 })
 for(const b of birds){
  pool.object.add(b.splashes.object)
  shadows(b.object,true,false)
  object.add(b.object)
 }
 // open sides: the two long ones, and the two corners beside the beach ramp
 const T=0.3,B=pool.site.bottomY
 const skirt=walls([
  [-3,3,-2-T,-2],[-3,3,2,2+T],[-3-T,-3,-2,-1.5],[-3-T,-3,1.5,2],
 ],B,-0.01,0x163b3c)
 object.add(pool.object,skirt)
 return {
  object,
  update(t){for(const b of birds)b.update({t,mode:'life'})},
  dispose(){for(const b of birds)b.dispose();pool.dispose();release(skirt)},
  state(){
   const ps=birds.map(b=>b.position)
   return {
    ids,apart:r2(Math.min(ps[0].distanceTo(ps[1]),ps[1].distanceTo(ps[2]),ps[0].distanceTo(ps[2]))),
    birds:birds.map(b=>({...b.state,p:at(b.position)})),
   }
  },
 }
}

// ---- riverside: the kingfisher ----

function buildRiverside(src:Record<string,BirdSource>):Exhibit{
 const object=new THREE.Group()
 const river=makeRiverside(1)
 // (no lab:true: the world's own waits, 20-60 s between dives)
 const bird=new DiveActor(src.kawasemi,'kawasemi',river.site)
 river.object.add(bird.splashes.object)
 shadows(bird.object,true,false)
 // open sides: the far bank (east) and both ends
 const T=0.3
 const skirt=walls([[3,3+T,-5-T,5+T],[-3.85,3,-5-T,-5],[-3.85,3,5,5+T]],-0.6,-0.01,0x303a32)
 object.add(river.object,skirt,bird.object)
 return {
  object,
  update(t){bird.update({t,mode:'dive'})},
  dispose(){bird.dispose();release(river.object);release(skirt)},
  state(){return {...bird.state,p:at(bird.position),perches:river.site.perches.map(p=>({kind:p.kind,p:at(p.p)}))}},
 }
}

// ---- a bird table: the lab's 'ground' mode, one flat foothold for each bird ----

const TRAY_Y=0.9,TRAY=0.9,TRAY_T=0.025,RIM=0.03

function makeTable(){
 const g=new THREE.Group()
 const wood=plain(0x8b8478),dark=plain(0x6f6a60)
 const post=new THREE.Mesh(new THREE.CylinderGeometry(0.035,0.04,TRAY_Y-TRAY_T,12),dark)
 post.position.y=(TRAY_Y-TRAY_T)/2
 const foot=new THREE.Mesh(new THREE.CylinderGeometry(0.16,0.18,0.04,16),dark)
 foot.position.y=0.02
 const tray=new THREE.Mesh(new THREE.BoxGeometry(TRAY,TRAY_T,TRAY),wood)
 tray.position.y=TRAY_Y-TRAY_T/2
 g.add(post,foot,tray)
 const h=TRAY/2-0.01
 for(const [x,z,w,d] of [[0,-h,TRAY,0.02],[0,h,TRAY,0.02],[-h,0,0.02,TRAY-0.04],[h,0,0.02,TRAY-0.04]]){
  const rim=new THREE.Mesh(new THREE.BoxGeometry(w,RIM,d),dark)
  rim.position.set(x,TRAY_Y+RIM/2,z)
  g.add(rim)
 }
 return shadows(g)
}

/**
 * Birds on one table. Each has a home on a ring about the middle and, as in the lab's 'ground' mode, a new spot every
 * 2.5 s, but drawn about its own home (and a clock of its own), so that no two stand in the same place:
 * homes are 2 * ring * sin(pi / n) apart and a spot is at most `reach` from its home.
 */
function buildTable(source:BirdSource,name:string,n:number,ring:number,reach:number):Exhibit{
 const object=new THREE.Group()
 const table=makeTable()
 object.add(table)
 const species=speciesOf(source.info.id).perch
 const birds=Array.from({length:n},(_,i)=>{
  const actor=new BirdActor(source,`${name}-${i}`,{},species)
  shadows(actor.object,true,false)
  object.add(actor.object)
  const a=2*Math.PI*(i+0.25)/n
  const foot:Foothold={key:'floor',kind:'flat',p:new THREE.Vector3(),yaw:0,rides:false,facing:null}
  return {actor,foot,home:new THREE.Vector2(ring*Math.cos(a),ring*Math.sin(a)),phase:2.5*i/n}
 })
 const people:THREE.Vector3[]=[]
 return {
  object,
  update(t){
   for(const [i,b] of birds.entries()){
    const k=Math.floor((t+b.phase)/2.5)
    const a=2*Math.PI*hash(k,i,4101),r=reach*Math.sqrt(hash(k,i,4102))
    b.foot.p.set(b.home.x+r*Math.cos(a),TRAY_Y,b.home.y+r*Math.sin(a))
    b.actor.update({t,foot:b.foot,people})
   }
  },
  dispose(){for(const b of birds)b.actor.dispose();release(table)},
  state(){
   const ps=birds.map(b=>b.actor.position)
   let apart=Infinity
   for(let i=0;i<ps.length;i++)for(let j=i+1;j<ps.length;j++)apart=Math.min(apart,ps[i].distanceTo(ps[j]))
   return {
    apart:r2(apart),
    birds:birds.map(b=>({where:b.actor.where,hopping:b.actor.state.hopping,p:at(b.actor.position),foot:at(b.foot.p)})),
   }
  },
 }
}

// ---- a post with the lab's two-bar stand: the 'bow' mode ----

const POST_H=1.0,BAR_H=0.3,BAR_X=0.45

function buildBowPerch(src:Record<string,BirdSource>):Exhibit{
 const object=new THREE.Group()
 const stand=new THREE.Group()
 const wood=plain(0x6b4a2e),dark=plain(0x6f6a60)
 const post=new THREE.Mesh(new THREE.CylinderGeometry(0.03,0.035,POST_H,12),dark)
 post.position.y=POST_H/2
 const base=new THREE.Mesh(new THREE.CylinderGeometry(0.14,0.16,0.04,16),dark)
 base.position.y=0.02
 // (the board the lab's stand would stand on)
 const board=new THREE.Mesh(new THREE.BoxGeometry(1.36,0.02,0.1),dark)
 board.position.y=POST_H-0.01
 stand.add(post,base,board)
 // the lab's stand (bird-kit/lab/main.ts): two bars 0.3 m long, 0.9 m apart, 0.3 m up, each on a thin post
 const bars=[new THREE.Vector3(-BAR_X,POST_H+BAR_H,0),new THREE.Vector3(BAR_X,POST_H+BAR_H,0)]
 for(const b of bars){
  const bar=new THREE.Mesh(new THREE.CylinderGeometry(PERCH_R,PERCH_R,0.3,24).rotateX(Math.PI/2).rotateY(Math.PI/2),wood)
  bar.position.copy(b)
  bar.position.y-=PERCH_R
  const leg=new THREE.Mesh(new THREE.CylinderGeometry(0.008,0.008,BAR_H),wood)
  leg.position.set(b.x+0.14,POST_H+BAR_H/2,0)
  stand.add(bar,leg)
 }
 shadows(stand)
 const bird=new BirdActor(src.jobitaki,'jobitaki',{},speciesOf(src.jobitaki.info.id).perch)
 bird.bowTest=true
 shadows(bird.object,true,false)
 object.add(stand,bird.object)
 const foot:Foothold={key:'bar0',kind:'bar',p:bars[0].clone(),yaw:0,rides:false,facing:null}
 const people:THREE.Vector3[]=[]
 /** which bar: it changes once in every 20 s, 7.5-12.5 s into it (so 15-25 s apart) */
 const barAt=(t:number)=>{
  const n=Math.floor(t/20)
  const moved=t>=n*20+7.5+5*hash(n,77,4201)
  return (((n+(moved?1:0))%2)+2)%2
 }
 return {
  object,
  update(t){
   const i=barAt(t)
   foot.key='bar'+i
   foot.p.copy(bars[i])
   bird.update({t,foot,people})
  },
  dispose(){bird.dispose();release(stand)},
  state(){
   const s=bird.state as {bowing?:boolean;bowCount?:number;place:string}
   return {where:bird.where,place:s.place,bar:foot.key,bowing:s.bowing,bowCount:s.bowCount,p:at(bird.position),bars:bars.map(at)}
  },
 }
}

/*
 * at, y, yaw: World takes them from layout-v3.json (the values here are the old grey box's). The pool and the riverside
 * bring their own ground: the world leaves an opening for each (layout-v3.json exhibits[].box + 0.3 m, src/site).
 */
export const DEFS:ExhibitDef[]=[
 {
  key:'lake',area:'lake',files:['misago','owashi'],at:[0,-95],yaw:0,
  build:buildLake,
 },
 {
  key:'pool',area:'shore',files:['humboldt'],at:[0,26],yaw:Math.PI,
  build:buildPool,
 },
 {
  key:'riverside',area:'satoyama',files:['kawasemi'],at:[-23,-6],yaw:0,
  build:buildRiverside,
 },
 {
  key:'feeder-suzume',area:'satoyama',files:['suzume'],at:[-9,-3],yaw:0,
  build:src=>buildTable(src.suzume,'suzume',3,0.24,0.11),
 },
 {
  key:'perch-jobitaki',area:'satoyama',files:['jobitaki'],at:[-12,-4],yaw:0,
  build:buildBowPerch,
 },
 {
  key:'feeder-buncho',area:'asia',files:['buncho'],at:[13,1],yaw:0,
  build:src=>buildTable(src.buncho,'buncho',2,0.2,0.13),
 },
]
