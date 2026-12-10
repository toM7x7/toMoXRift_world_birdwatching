import * as THREE from 'three'
import type {BirdSource} from '@bird/model'
import {BranchActor,type BranchMode} from '@bird/branch'
import {makeCamellia,makeFruitTree,isLargeTree} from '@bird/tree'
import {makeBottlebrush} from '@bird/bottlebrush'
import {captureDisplayObstacles} from '@bird/display'
import {speciesOf,type BranchActionName,type BranchSpecies} from '@bird/species'
import {shadows,type Area,type Exhibit,type ExhibitDef} from './types'
import {installTwigBend,prepareFeedingPerch,type TwigBend} from './trees-lab'

/*
 * The birds of the trees: one tree and its birds per exhibit, built and driven as bird-kit's lab does
 * (bird-kit/lab/main.ts, the branch birds): the species' tree, the level social twig, the huddle or the pair, the lab's
 * flight ring (2 m round a camellia, 2.5 m round a large tree: the birds never leave it), the fruit's clock, the
 * bottlebrush's bills. Every schedule of the kit is a loop on the clock it is given, so the world clock drives them as
 * it is.
 */
interface TreeBirds{
 key:string
 area:Area
 /** the bird (public/bird-<id>.glb, and its species values) */
 bird:string
 at:[number,number]
 /** the point (world x, z) the tree's good side is turned to: where people come from */
 face:[number,number]
 /** the tree's good side, as an angle about +Y from its own +Z (the side its birds sit and feed on) */
 front:number
 mode:BranchMode
 /** birds: 'huddle' = the species' huddle count, on one twig; 'pair' = two that share the tree; 1 = one alone */
 birds:'huddle'|'pair'|1
 /**
  * The names the birds' own random choices come from (`<bird>-branch-<n>`; the lab's are 0, 1, ...). The kit's pair
  * does not keep its two birds apart: each picks its perches on its own, and with the lab's names they stand in one
  * another for minutes (measured over the 600 s loop). These are the names found not to.
  */
 names?:number[]
 /** the second bird never does these (the macaws' tree has one perch a fruit can be held at: both would stand on it) */
 secondSkips?:BranchActionName[]
 /** saved lick searches (ExhibitDef.bakes): the lorikeets' takes 12 s of a PC's time, too long to run in the park */
 bakes?:string[]
}

function yawOf(c:TreeBirds){
 return Math.atan2(c.face[0]-c.at[0],c.face[1]-c.at[1])-c.front
}

function build(c:TreeBirds,src:BirdSource):Exhibit{
 const species=speciesOf(src.info.id).branch
 const large=isLargeTree(species?.tree?.kind)
 const brush=species?.tree?.kind==='bottlebrush'?
  makeBottlebrush(1,{branchR:species.tree.branchR,spike:species.tree.spike}):null
 const tree=brush??(large?makeFruitTree(1,{branchR:species?.tree?.branchR,fruitR:species?.tree?.fruitR}):
  makeCamellia(1))
 if(!large&&(species?.sap||species?.hammer)){
  prepareFeedingPerch(tree,Math.max(species.sap?0.004:0,species.hammer?.twigR??0))
 }
 const displayObstacles=species?.display?captureDisplayObstacles(tree.object):undefined
 const twig=tree.net.twigs.findIndex(t=>
  (large||t.r<=0.005)&&Math.abs(t.b.y-t.a.y)<0.01*t.a.distanceTo(t.b),
 )
 if(twig<0)throw new Error('trees: no level social twig')
 const object=new THREE.Group()
 object.add(shadows(tree.object))
 // the lab's group on the twig: the species' count (5 without one); a bird alone is its first member
 const group=species?.huddle?.count??5
 const count=c.birds==='huddle'?group:c.birds==='pair'?2:1
 const actors:BranchActor[]=[]
 let second:BranchSpecies|undefined=species
 if(species&&c.secondSkips){
  second={...species,actions:{...species.actions}}
  for(const a of c.secondSkips)second.actions![a]=0
 }
 for(let i=0;i<count;i++){
  const actor=new BranchActor(src,`${c.bird}-branch-${c.names?.[i]??i}`,tree.net,{
   flightRadius:large?2.5:2,
   flightHeight:large?1.2:1.5,
   flightSpeed:large?species?.cruise?.speed??species?.bound?.speed??9:4.5,
   species:i===1?second:species,displayObstacles,
   pair:large?{index:i===0?0:1,seed:1,twig,u:0.5}:undefined,
   huddle:large?undefined:{index:i,count:group,seed:1,twig,u:0.5,spacing:species?.huddle?.spacing},
  })
  actor.object.traverse(o=>{if((o as THREE.Mesh).isMesh)o.castShadow=true})
  actors.push(actor)
  object.add(actor.object)
 }
 const bend:TwigBend|null=!large&&species?.hang?installTwigBend(tree):null
 // The lick search (which spikes each bird can reach, in which posture) runs 2 ms on every update, and each time it
 // finds more the birds' calendar is made again (the birds jump to their new places, and the names above no longer
 // keep them apart). The lab starts its clock when the search is `ready` (the first finds); here the exhibit's own
 // clock stands at 0 until the search is complete, and the search is given more of each frame meanwhile. From then on
 // the clock is the world's, less the wait.
 let t0=0,clock=0,waited=0
 const searching=()=>actors.some(a=>!a.lickSearchStatus.complete)
 const yaw=yawOf(c),cos=Math.cos(yaw),sin=Math.sin(yaw)
 return {
  object,
  bakes:()=>actors.map(a=>a.lickBake).filter(b=>b!==null),
  // done before anyone comes (World.tsx): then the first update finds it complete, and the clock is the world's
  prepare(ms){
   const end=performance.now()+ms
   while(performance.now()<end&&searching())actors[0].update({t:0,mode:c.mode})
   return !searching()
  },
  update(t,dt){
   if(searching()){
    t0=t
    waited+=dt
    const end=performance.now()+SEARCH_MS
    while(performance.now()<end&&searching())actors[0].update({t:0,mode:c.mode})
   }
   clock=t-t0
   for(const a of actors)a.update({t:clock,mode:c.mode})
   tree.net.fruit?.setTime(clock)
   if(brush){
    brush.setBills(actors[0]?.billTip??null,actors[1]?.billTip??null)
    brush.setTime(clock)
   }
   if(bend){
    const b=actors[0].state.twigBend
    bend.drop.value=b?.drop??0
    if(b){
     const w=tree.net.twigs[b.twig]
     bend.a.value.copy(w.a)
     bend.b.value.copy(w.b)
    }
   }
  },
  dispose(){
   for(const a of actors)a.dispose()
   tree.object.traverse(o=>{
    const m=o as THREE.Mesh
    if(!m.isMesh)return
    m.geometry.dispose()
    for(const x of Array.isArray(m.material)?m.material:[m.material])x.dispose()
    m.customDepthMaterial?.dispose()
    m.customDistanceMaterial?.dispose()
   })
  },
  state(){
   const r=(v:number)=>Math.round(v*1000)/1000
   return {
    bird:c.bird,mode:c.mode,clock:r(clock),ready:!searching(),waited:r(waited),searchMs:Math.round(actors[0].lickSearchStatus.milliseconds),
    birds:actors.map(a=>{
     const s=a.state,p=a.position
     return {
      where:a.where,action:s.action,phase:s.phase,stage:s.displayStage,
      // in the tree's own coordinates, and in the world's
      local:[r(p.x),r(p.y),r(p.z)],
      world:[r(c.at[0]+cos*p.x+sin*p.z),r(p.y),r(c.at[1]-sin*p.x+cos*p.z)],
     }
    }),
   }
  },
 }
}

/*
 * `front`: a camellia's social twig (the huddle, the hammering perch) is on its +Z side; the lab looks at its trees
 * from LAB. A large tree's birds fly their laps on a 2.5 m ring that touches their perch and lies on the tree's +X
 * side (branch.ts cruisePoint), 1.2 m above the perch: the turn also keeps that ring off the next tree (the lorikeets'
 * south, the toucans' south-west, the macaws' south; the bird-of-paradise does not fly in 'display').
 */
/** the share of a frame (ms) the lick search gets, on top of its own 2 ms per bird, while the birds wait for it */
const SEARCH_MS=8

/** the lab looks at its trees from here (its camera, about +Y from the tree's +Z) */
const LAB=Math.atan2(2.2,3.0)

const TREES:TreeBirds[]=[
 {key:'camellia-enaga',area:'satoyama',bird:'enaga',at:[-11,-10],face:[-7,-5],front:0,mode:'huddle',birds:'huddle'},
 {key:'camellia-mejiro',area:'satoyama',bird:'mejiro',at:[-9,-13],face:[-7,-5],front:LAB,mode:'branch',birds:1},
 {key:'camellia-shijukara',area:'satoyama',bird:'shijukara',at:[-14,-12.5],face:[-7,-5],front:0,mode:'branch',birds:1},
 {key:'bottlebrush-goshikiseigai',area:'asia',bird:'goshikiseigai',at:[12,-5],face:[5,0],front:0.3,mode:'branch',birds:'pair',names:[3,2],
  bakes:['lick-goshikiseigai.json']},
 {key:'fruit-ofucho',area:'asia',bird:'ofucho',at:[18,-3],face:[5,0],front:LAB,mode:'display',birds:1},
 {key:'fruit-oniohashi',area:'tropics',bird:'oniohashi',at:[12,9],face:[4,11],front:1.0,mode:'branch',birds:'pair',names:[0,2]},
 {key:'fruit-rurikongo',area:'tropics',bird:'rurikongo',at:[18,12],face:[4,11],front:0.2,mode:'branch',birds:'pair',names:[0,8],secondSkips:['hold']},
]

export const DEFS:ExhibitDef[]=TREES.map(c=>({
 key:c.key,area:c.area,files:[c.bird],at:c.at,yaw:yawOf(c),bakes:c.bakes,
 build:src=>build(c,src[c.bird]),
}))
