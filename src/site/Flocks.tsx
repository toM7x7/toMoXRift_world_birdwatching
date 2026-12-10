/**
 * The timetable's flocks (bird-kit flock.ts: the species' own model and skin, its flying pose taken from the kit's own
 * flying bird (flightBake.ts), all of a flock in one draw for the bodies and one for the legs, drawn only while they fly):
 *  - :02 :22 :42 the dunlins' wheel over the wetland (layout-v3.json events, min 2): they come in from the lake, wheel
 *    four times between the hide and the tower, flashing white and brown as they bank, sweep once low past the hide's
 *    window at eye height, and go back out over the lake
 *  - :56 the egrets going to roost: a loose V of little egrets crossing the dusk sky over the park, 20 m up
 * The places are world coordinates; the clock is the park's (parkTime.ts), as the birds'. The models are the ones the
 * wetland loads (loadBird keeps one per file): no extra download.
 *
 * How many: each bird is the whole model (a dunlin about 8,400 triangles with its legs, a little egret about 16,900;
 * the user, 2026-12-10: no thinned or hand-made birds for lightness). The counts keep a frame near the budget
 * (design/experience-v2.md §7: 500,000 triangles in view) while the flock is in front of the hide's window. Thirty
 * dunlins was the user's choice (2026-12-10), knowing a frame from the tower then comes to some 760,000 triangles.
 */
import {bakeFlight} from '@bird/flightBake'
import {Flock} from '@bird/flock'
import {loadBird} from '@bird/model'
import {useFrame,useThree} from '@react-three/fiber'
import {useXRift} from '@xrift/world-components'
import {useEffect,useState} from 'react'
import * as THREE from 'three'
import {parkSeconds} from '../parkTime'
import {timesOf} from '../timetable'

/** the wetland's water surface at the dunlins' bar (layout-v3.json wade-hamashigi: y + 0.02) */
const WETLAND_WATER_Y=-0.35
/** the flocks' sizes (see the head) */
export const DUNLIN_COUNT=30,EGRET_COUNT=9

/** the flocks, for the dev page (dev.tsx) */
export const flocks:{key:string,flock:Flock}[]=[]

export function Flocks(){
 const {baseUrl}=useXRift()
 const {gl,camera,scene}=useThree()
 const [list,setList]=useState<{key:string,flock:Flock}[]>([])
 // Their shaders are made while loading, not when a flock first flies in (a stall of a frame or more on a Quest at :02):
 // shown for the moment compile() gathers them (synchronously, before any frame is drawn), then hidden again.
 useEffect(()=>{
  for(const f of list){
   const o=f.flock.object,was=o.visible
   o.visible=true
   gl.compileAsync(o,camera,scene).catch(()=>{})
   o.visible=was
  }
 },[list,gl,camera,scene])
 useEffect(()=>{
  let gone=false,made:{key:string,flock:Flock}[]=[]
  Promise.all(['hamashigi','kosagi'].map(f=>loadBird(`${baseUrl}bird-${f}.glb`)))
   .then(([dunlin,egret])=>{
    if(gone)return
    made=[
     {key:'dunlins',flock:new Flock({
      // 1.4 times a dunlin's size (VR wants them readable across the wetland)
      count:DUNLIN_COUNT,seed:1302,bird:bakeFlight(dunlin),scale:1.4,glide:0.25,
      show:{
       kind:'wheel',at:timesOf('dunlin'),duration:60,
       // in front of the hide (its window at z -6.8), low: the wheel's near side and the low pass 4-5 m from the window,
       // its far side 8 m from the tower (-20, -33); five petals a lap, so the flock turns one way and the other and
       // flashes (the petals swell the wheel by a quarter: its near side, with the flock's own half-width of 3 m, stays
       // out of the hide)
       center:new THREE.Vector3(-27.5,WETLAND_WATER_Y,-18),radius:6.5,height:[1.6,4],
       from:new THREE.Vector3(-36,3,-50),
       pass:new THREE.Vector3(-28,0,-11.6),
      },
     })},
     {key:'egrets',flock:new Flock({
      count:EGRET_COUNT,seed:5601,bird:bakeFlight(egret),scale:1,glide:0.1,
      show:{
       kind:'cross',at:timesOf('roost'),duration:42,
       // from over the lake's east end to the forest in the west, passing 10 m from the plaza and over the wetland
       from:new THREE.Vector3(62,0,-62),to:new THREE.Vector3(-72,0,26),height:20,
      },
     })},
    ]
    flocks.splice(0,flocks.length,...made)
    setList(made)
   })
   .catch(e=>console.error('bird-watching: flocks',e))
  return ()=>{
   gone=true
   flocks.length=0
   for(const f of made)f.flock.dispose()
  }
 },[baseUrl])
 useFrame(()=>{
  if(list.length===0)return
  const t=parkSeconds()
  for(const f of list)f.flock.update(t)
 })
 return (
  <group name="flocks">
   {list.map(f=><primitive key={f.key} object={f.flock.object}/>)}
  </group>
 )
}
