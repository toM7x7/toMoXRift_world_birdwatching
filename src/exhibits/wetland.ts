import * as THREE from 'three'
import type {BirdSource} from '@bird/model'
import {speciesOf} from '@bird/species'
import {WadeActor,WADE_LENGTH} from '@bird/wade'
import {WaterActor} from '@bird/water'
import {timesOf} from '../timetable'
import {shadows,type Area,type Exhibit,type ExhibitDef} from './types'

/**
 * The waders and the ducks. Their ground and water are the world's (src/site, layout-v3.json): each wader stands on
 * the flat pad the terrain makes at its exhibit's y, in water as deep as the kit's lab gives that bird
 * (0.15 m x length / 0.90): the layout put y at the world's water surface less that depth. The dunlins' three lobes of
 * mud are their own (the bar in the wetland), the pheasant's patch of bare earth too. The actors are built and driven
 * as bird-kit/lab/main.ts does: mode 'wade' (the lab's 'life'), which runs each species' own calendar (stir, ambush,
 * filter, probe, peck, with its dances, displays, rests and flights), flights within 3.5 m.
 */

const MUD=0x7b735c,EARTH=0x8f8a58
function scenery(mesh:THREE.Mesh){mesh.castShadow=false;mesh.receiveShadow=true;mesh.userData.scenery=true;return mesh}
function disposeScenery(o:THREE.Object3D){
 o.traverse(c=>{
  const m=c as THREE.Mesh
  if(m.isMesh&&m.userData.scenery){m.geometry.dispose();(m.material as THREE.Material).dispose()}
 })
}

/** nothing of its own: the world's ground and water */
const none=()=>new THREE.Group()

interface WadeBird{
 /** the actor's id: its seed (its own calendar) */
 id:string
 /** the centre of its walks, exhibit x z */
 at?:[number,number]
 /** the radius of its walks (the kit's default: 2.5 m x length / 0.90) */
 radius?:number
}
interface WadeSite{
 key:string;area:Area;at:[number,number];yaw?:number;file:string
 birds:WadeBird[]
 /** the height of the ground the feet stand on (a mud disc, a patch of earth) */
 groundY?:number
 /** bring each flight back to where it began (see Homing): for the birds of the shallows, not for those of a dry track */
 home?:boolean
 /** the park's timetable (timetable.ts): its birds' dances start at these clock times, each led by a unison call */
 danceAt?:number[]
 /** scenery of its own, given the bird's wading depth */
 scene(depth:number,k:number):THREE.Object3D
}

const FLIGHT=new Set(['takeoff','fly','land','settle'])

/**
 * Keeps a wader at its place. The kit's wading calendar keeps where each flight landed: the bird's round (the disc it
 * walks in) is carried to the landing spot and turned by the flight's change of heading, for good. A take-off run and
 * a landing run (the crane's 5 m, the flamingo's 6 m) leave it metres from where it started, flight after flight (the
 * cranes were 24 m away after half an hour). Here every flight is read ahead on the actor's own clock (update() can be
 * asked any time) to see where and how it will land; from that follows where the round's centre goes
 * (centre' = landing - turn(start - centre), as wade.ts speciesTimeline does it), and the actor's holder is slid by
 * that much the other way while the bird is in the air, so that the round stays where the exhibit put it.
 * A jump of the clock (a hidden tab, the development clock, joining late) replays the flights in between. The replay and
 * the read-ahead only look at the bird (WadeActor.peek: where it is and what it does, one evaluation); update() (49
 * evaluations, the skin and legs posed) is called once a frame, at the clock's time.
 */
class Homing{
 readonly holder=new THREE.Group()
 private last=0
 /** where it stood, and its heading, before the flight began */
 private ground:{p:THREE.Vector3;yaw:number}|null=null
 private plan:{ta:number;tb:number;end:number;from:THREE.Vector3;to:THREE.Vector3;centre:THREE.Vector3}|null=null
 /** the centre of its round, as the actor has it now */
 private readonly centre:THREE.Vector3
 private readonly shift=new THREE.Vector3()
 /** the bird as last looked at (peek) or posed (update) */
 private now:{position:THREE.Vector3;yaw:number;action:string;where:string}={position:new THREE.Vector3(),yaw:0,action:'stand',where:'shallow'}
 constructor(readonly actor:WadeActor,private readonly home:THREE.Vector3,private readonly on:boolean){
  this.holder.add(actor.object)
  this.centre=home.clone()
 }
 /** in a flight (not a dance's leap, which is in the air too but comes down where the dance wants it) */
 private flying(){return FLIGHT.has(this.now.action)}
 /** look at the bird at t without moving it */
 private look(t:number){this.now=this.actor.peek(t,'wade')}
 /** the actor stands at t, in a flight that has no plan yet: read the flight to its end */
 private read(t:number){
  const from=this.ground??{p:this.now.position.clone(),yaw:this.now.yaw}
  let ta=Infinity,tb=-Infinity,end=t
  for(let i=0;i<200&&this.flying();i++){
   if(this.now.where==='air'){ta=Math.min(ta,end);tb=end}
   end+=0.5;this.look(end)
  }
  // the moment it is over, to 1/60 s: the walk goes on from there
  let lo=end-0.5,hi=end
  for(let i=0;i<5&&hi>t;i++){
   const mid=(lo+hi)/2
   this.look(mid)
   if(this.flying())lo=mid;else hi=mid
  }
  end=hi;this.look(end)
  if(!(tb>ta)){ta=t;tb=end}
  const a=this.now
  const turn=a.yaw-from.yaw,c=Math.cos(turn),s=Math.sin(turn)
  const x=from.p.x-this.centre.x,z=from.p.z-this.centre.z
  const centre=new THREE.Vector3(a.position.x-(c*x+s*z),0,a.position.z-(-s*x+c*z))
  this.plan={ta,tb,end,from:this.shift.clone(),to:new THREE.Vector3(this.home.x-centre.x,0,this.home.z-centre.z),centre}
 }
 private close(){
  if(!this.plan)return
  this.shift.copy(this.plan.to);this.centre.copy(this.plan.centre);this.plan=null
 }
 /** the bird at t: looked at (a replay), or posed (pose: the frame's own update) */
 private step(t:number,pose=false){
  const a=this.actor
  if(pose){
   a.update({t,mode:'wade'})
   const n=this.now
   this.now={position:n.position.copy(a.position),yaw:a.yaw,action:a.state.action,where:a.where}
  }else this.look(t)
  if(!this.flying()){
   this.close()
   const g=this.ground??={p:new THREE.Vector3(),yaw:0}
   g.p.copy(this.now.position);g.yaw=this.now.yaw
  }else{
   // (a flight still going past its plan's end, which the read-ahead's limit could leave: close it and read on)
   if(this.plan&&t>=this.plan.end)this.close()
   if(!this.plan){
    // (the read-ahead only looks: the bird is still as it is at t)
    const at={...this.now,position:this.now.position.clone()}
    this.read(t)
    this.now=at
   }
  }
 }
 update(t:number){
  const a=this.actor
  if(!this.on){a.update({t,mode:'wade'});return}
  if(t<this.last){this.last=0;this.ground=null;this.plan=null;this.shift.set(0,0,0);this.centre.copy(this.home)}
  if(t>this.last+1){
   // Replay. A flight lasts 8 s or more: every 4 s finds each one, then its first moment is searched for (to 1/16 s),
   // for the bird's place and heading just before it. Only looked at (peek); still, a long replay is cut into pieces of
   // 6 ms of work a bird, one a frame, with the bird hidden meanwhile. Development replays in one go: a capture taken
   // right after moving the clock must show the birds.
   const until=performance.now()+(import.meta.env.DEV?1e9:6)
   while(this.last<t-1){
    if(this.plan){
     if(this.plan.end>=t)break
     this.last=this.plan.end;this.step(this.last)
    }else{
     const next=Math.min(this.last+4,t-1)
     this.look(next)
     if(this.flying()){
      let lo=this.last,hi=next
      for(let i=0;i<6;i++){
       const mid=(lo+hi)/2
       this.look(mid)
       if(this.flying())hi=mid;else lo=mid
      }
      this.step(lo);this.step(hi);this.last=hi
     }else{this.step(next);this.last=next}
    }
    if(performance.now()>until&&this.last<t-1){this.holder.visible=false;return}
   }
  }
  this.holder.visible=true
  this.step(t,true);this.last=t
  const p=this.plan
  if(p)this.shift.lerpVectors(p.from,p.to,THREE.MathUtils.smootherstep(t,p.ta,p.tb))
  this.holder.position.copy(this.shift)
 }
 /** where the bird is, in the exhibit */
 where(out:THREE.Vector3){return out.copy(this.actor.position).add(this.holder.position)}
}

function wadeSite(s:WadeSite):ExhibitDef{
 return {
  key:s.key,area:s.area,files:[s.file],at:s.at,yaw:s.yaw??0,
  build(src){
   const source:BirdSource=src[s.file]
   const k=source.info.length/WADE_LENGTH,depth=0.15*k
   const motion=speciesOf(source.info.id).wade
   const object=new THREE.Group()
   object.add(s.scene(depth,k))
   const birds=s.birds.map(b=>{
    const home=new THREE.Vector3(b.at?.[0]??0,0,b.at?.[1]??0)
    const actor=new WadeActor(source,b.id,{
     center:home,
     groundY:s.groundY??0,wadeDepth:depth,
     radius:b.radius,
     flightRadius:3.5,flightHeight:2.5,flightSpeed:motion?.flySpeed??6,
     danceAt:s.danceAt,
    })
    shadows(actor.object,true,false)
    const homing=new Homing(actor,home,!!s.home)
    object.add(homing.holder)
    return {b,actor,homing}
   })
   const p=new THREE.Vector3()
   const exhibit:Exhibit={
    object,
    update(t){for(const {homing} of birds)homing.update(t)},
    dispose(){
     for(const {actor} of birds)actor.dispose()
     disposeScenery(object)
    },
    state(){
     return {
      length:source.info.length,depth:+depth.toFixed(3),
      birds:birds.map(({b,actor,homing})=>{
       const st=actor.state
       homing.where(p)
       return {
        id:b.id,where:st.where,action:st.action,phase:(st as {phase?:unknown}).phase??undefined,
        x:+p.x.toFixed(2),y:+p.y.toFixed(3),z:+p.z.toFixed(2),
        // how far its round's centre has been brought back so far
        homed:s.home?[+homing.holder.position.x.toFixed(2),+homing.holder.position.z.toFixed(2)]:undefined,
       }
      }),
     }
    },
   }
   return exhibit
  },
 }
}

/** n spots on a ring about the centre, for a small flock whose birds each keep a round of their own */
function ring(n:number,r:number,phase=0):[number,number][]{
 return Array.from({length:n},(_,i)=>{
  const a=phase+2*Math.PI*i/n
  return [r*Math.sin(a),r*Math.cos(a)] as [number,number]
 })
}

// ---- the pond (spot-billed ducks): the deep of the braided channel (layout-v3.json: its bed -0.75, dug by the
// terrain; its water the wetland's, -0.35 = the exhibit's y)

const POND_WATER=0

function pond():ExhibitDef{
 return {
  key:'pond-karugamo',area:'wetland',files:['karugamo'],at:[-11,-23],yaw:0,
  build(src){
   const source=src.karugamo
   const object=new THREE.Group()
   // two ducks, each with its own half of the pond (the actors do not know of each other)
   const ducks=[
    {id:'karugamo-a',x:-1.9},
    {id:'karugamo-b',x:1.9},
   ].map(d=>{
    const actor=new WaterActor(source,d.id,{
     center:new THREE.Vector3(d.x,0,0),radius:1.6,waterY:POND_WATER,groundY:0,flightSpeed:6,
    })
    object.add(shadows(actor.object,true,false))
    return {id:d.id,actor}
   })
   return {
    object,
    update(t){for(const {actor} of ducks)actor.update({t,mode:'swim'})},
    dispose(){for(const {actor} of ducks)actor.dispose();disposeScenery(object)},
    state(){
     return {
      length:source.info.length,waterY:POND_WATER,
      birds:ducks.map(({id,actor})=>({
       id,where:actor.where,action:actor.state.action,
       x:+actor.position.x.toFixed(2),y:+actor.position.y.toFixed(3),z:+actor.position.z.toFixed(2),
      })),
     }
    },
   }
  },
 }
}

// ---- the dunlins' mud

/**
 * Three lobes of mud run together into one flat, one dunlin on the shore line of each (the kit walks an 'edge' bird
 * round a ring just inside its disc's edge, and all birds of one ring go the same way at their own pace: on one disc
 * they walked through each other). The lobes' rings stay 0.5 m apart. The lobes' tops are the bar's crest
 * (y + 0.05 = -0.32), 3 cm above the wetland's water (y + 0.02 = -0.35, the world's).
 */
const MUD_R=2.2,MUD_Y=0.05
const LOBES=ring(3,2.25)

function mudflat(){
 const g=new THREE.Group()
 // opaque, a little proud of the water: a probing bill goes into it (the three lobes share one geometry)
 const mud=new THREE.MeshStandardMaterial({color:MUD,roughness:1})
 const shape=new THREE.CylinderGeometry(MUD_R,MUD_R+0.05,MUD_Y,32)
 for(const [i,[x,z]] of LOBES.entries()){
  const lobe=new THREE.Mesh(shape,mud)
  lobe.castShadow=false;lobe.receiveShadow=true
  if(i===0)lobe.userData.scenery=true
  lobe.position.set(x,MUD_Y/2,z)
  g.add(lobe)
 }
 return g
}

function earth(radius:number,y:number){
 const m=scenery(new THREE.Mesh(
  new THREE.CircleGeometry(radius,64).rotateX(-Math.PI/2),
  new THREE.MeshStandardMaterial({color:EARTH,roughness:1,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}),
 ))
 m.position.y=y
 return m
}

const FLAMINGOS=ring(3,2.3)
const KIJI_Y=0.008

export const DEFS:ExhibitDef[]=[
 wadeSite({
  key:'wade-kosagi',area:'wetland',at:[-6,-14],file:'kosagi',home:true,
  birds:[{id:'kosagi'}],
  scene:none,
 }),
 wadeSite({
  key:'wade-daisagi',area:'wetland',at:[1,-22],file:'daisagi',home:true,
  birds:[{id:'daisagi'}],
  scene:none,
 }),
 wadeSite({
  key:'wade-hamashigi',area:'wetland',at:[9,-13],file:'hamashigi',
  birds:LOBES.map((at,i)=>({id:'hamashigi-'+i,at,radius:MUD_R})),
  groundY:MUD_Y,
  scene:()=>mudflat(),
 }),
 pond(),
 wadeSite({
  key:'wade-tancho',area:'winter',at:[19,-25],file:'tancho',home:true,
  // the crane's call and dance at :14 :34 :54, the pair together
  danceAt:timesOf('crane'),
  // a pair, each with its own round
  birds:[{id:'tancho-a',at:[-2.9,0.3],radius:2.0},{id:'tancho-b',at:[2.9,-0.3],radius:2.0}],
  scene:none,
 }),
 wadeSite({
  key:'wade-hashibiroko',area:'africa',at:[-11,11],file:'hashibiroko',home:true,
  birds:[{id:'hashibiroko'}],
  // (its waits go round a ring a little wider than the kit's radius: 4.0 m in half an hour)
  scene:none,
 }),
 wadeSite({
  key:'wade-himeflamingo',area:'africa',at:[-20,13],file:'himeflamingo',home:true,
  // three, each with its own round
  birds:FLAMINGOS.map((at,i)=>({id:'himeflamingo-'+i,at,radius:1.5})),
  scene:none,
 }),
 wadeSite({
  key:'ground-kiji',area:'satoyama',at:[-17,1],file:'kiji',
  birds:[{id:'kiji',radius:4}],
  groundY:KIJI_Y,
  scene:()=>earth(4,KIJI_Y),
 }),
]
