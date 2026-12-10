/**
 * The forest, grey-box (structure-v2.md §2, terrain.py o: tall trees, 8 m, on the terrace south of z 27, the south
 * hill and the west hill). It hides the lake from the entrance: the forest path from the spawn down to the centre runs
 * between trees, and the wetland and the lake open only from the centre's window (experience-v1 §5).
 *
 * Plain evergreen cones (cedar and cypress, the trees of a Japanese forest edge in winter), on a jittered grid:
 * 4 m apart inside the park's box, 6 m beyond it. Kept clear: 2.2 m beyond every ground path's width, the spawn, the
 * greenhouses, water, the exhibit openings. Two instanced meshes (trunks, crowns), so 2 draw calls (+2 in the shadow
 * pass). Trunk colliders only where people can walk (inside the boundary), one fixed body. Nothing per frame.
 */
import {CylinderCollider,RigidBody} from '@react-three/rapier'
import {useEffect,useMemo} from 'react'
import * as THREE from 'three'
import layout from '../../design/layout-v3.json'
import {height,holeAt,isForest,pathDist,waterSurface} from './ground'

/** the walkable box (the boundary walls of structures/build.ts stand just inside it) */
const WALK={x0:-60,x1:80,z0:-46,z1:54}
/** where trees go: the park's box at the fine spacing, out to here at the coarse one */
const PARK={x0:-64,x1:80,z0:-52,z1:64}
const FAR={x0:-150,x1:60,z0:-40,z1:110}
const NEAR_STEP=4,FAR_STEP=6
const PATH_CLEAR=2.2
const TRUNK_R=0.18,TRUNK_H=2.6

/** a number in [0, 1) from two integers and a salt (the same trees every time, on every screen) */
function hash(i:number,j:number,s:number){
 let h=Math.imul(i,374761393)^Math.imul(j,668265263)^Math.imul(s,2147483647)
 h=Math.imul(h^(h>>>13),1274126177)
 return ((h^(h>>>16))>>>0)/4294967296
}

interface Tree{x:number;y:number;z:number;s:number;w:number;turn:number;tint:number}

function plant():Tree[]{
 const gh=layout.structures.filter(s=>s.kind==='greenhouse').map(s=>s.circle as number[])
 const spawn=layout.spawn.at
 const out:Tree[]=[]
 const tryAt=(x:number,z:number)=>{
  if(!isForest(x,z))return
  if(pathDist(x,z)<PATH_CLEAR)return
  if(Math.hypot(x-spawn[0],z-spawn[1])<3.5)return
  if(gh.some(([cx,cz,r])=>Math.hypot(x-cx,z-cz)<r+2.5))return
  if(waterSurface(x,z)!==null||holeAt(x,z)!==null)return
  out.push({x,y:height(x,z),z,s:0,w:0,turn:0,tint:0})
 }
 const grid=(box:typeof FAR,step:number,skip:(x:number,z:number)=>boolean,salt:number)=>{
  for(let j=0;box.z0+j*step<=box.z1;j++)for(let i=0;box.x0+i*step<=box.x1;i++){
   const x=box.x0+(i+0.15+0.7*hash(i,j,salt))*step,z=box.z0+(j+0.15+0.7*hash(i,j,salt+1))*step
   if(!skip(x,z))tryAt(x,z)
  }
 }
 const inPark=(x:number,z:number)=>x>=PARK.x0&&x<=PARK.x1&&z>=PARK.z0&&z<=PARK.z1
 grid(PARK,NEAR_STEP,()=>false,11)
 grid(FAR,FAR_STEP,inPark,23)
 out.forEach((t,k)=>{t.s=0.8+0.45*hash(k,1,31);t.w=0.85+0.3*hash(k,2,31);t.turn=hash(k,3,31)*Math.PI*2;t.tint=hash(k,4,31)})
 return out
}

/**
 * two stacked cones, 7 sides: the bottom tier from 1.4 m (low enough to close the view under the crowns: the lake
 * stays hidden from the entrance), the top at 7.8 m (at scale 1). 2.2 m clear of the paths, so no branch reaches a head.
 */
function crownGeometry(){
 const a=new THREE.ConeGeometry(2.1,4.6,7).translate(0,1.4+2.3,0)
 const b=new THREE.ConeGeometry(1.5,3.6,7).translate(0,4.2+1.8,0)
 const g=new THREE.BufferGeometry()
 const pos:number[]=[],nrm:number[]=[]
 for(const part of [a,b]){
  const p=part.toNonIndexed()
  pos.push(...(p.getAttribute('position').array as Float32Array))
  nrm.push(...(p.getAttribute('normal').array as Float32Array))
  p.dispose();part.dispose()
 }
 g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3))
 g.setAttribute('normal',new THREE.Float32BufferAttribute(nrm,3))
 return g
}

export function Forest(){
 const built=useMemo(()=>{
  const trees=plant()
  const trunkGeo=new THREE.CylinderGeometry(TRUNK_R*0.8,TRUNK_R,TRUNK_H,6).translate(0,TRUNK_H/2-0.3,0)
  const crownGeo=crownGeometry()
  const trunkMat=new THREE.MeshLambertMaterial({color:'#6a5440'})
  const crownMat=new THREE.MeshLambertMaterial({color:'#ffffff'})
  const trunks=new THREE.InstancedMesh(trunkGeo,trunkMat,trees.length)
  const crowns=new THREE.InstancedMesh(crownGeo,crownMat,trees.length)
  const m=new THREE.Matrix4(),q=new THREE.Quaternion(),v=new THREE.Vector3(),sc=new THREE.Vector3(),c=new THREE.Color()
  const up=new THREE.Vector3(0,1,0)
  trees.forEach((t,k)=>{
   q.setFromAxisAngle(up,t.turn)
   m.compose(v.set(t.x,t.y,t.z),q,sc.set(t.w*t.s,t.s,t.w*t.s));crowns.setMatrixAt(k,m)
   m.compose(v.set(t.x,t.y,t.z),q,sc.set(1,t.s,1));trunks.setMatrixAt(k,m)
   // cedar green to cypress blue-green, a little lighter or darker
   c.setHSL(0.30+0.08*t.tint,0.28,0.22+0.07*((k*0.618)%1));crowns.setColorAt(k,c)
  })
  for(const im of [trunks,crowns]){
   im.castShadow=true;im.receiveShadow=true
   im.instanceMatrix.needsUpdate=true
   im.computeBoundingSphere()
  }
  const walkable=trees.filter(t=>t.x>=WALK.x0&&t.x<=WALK.x1&&t.z>=WALK.z0&&t.z<=WALK.z1)
  return {trees,trunks,crowns,walkable,dispose(){
   trunkGeo.dispose();crownGeo.dispose();trunkMat.dispose();crownMat.dispose();trunks.dispose();crowns.dispose()
  }}
 },[])
 useEffect(()=>()=>built.dispose(),[built])
 return (
  <group name="forest">
   <primitive object={built.trunks}/>
   <primitive object={built.crowns}/>
   <RigidBody type="fixed" colliders={false}>
    {built.walkable.map((t,i)=>(
     <CylinderCollider key={i} args={[TRUNK_H*t.s/2,TRUNK_R+0.05]} position={[t.x,t.y+TRUNK_H*t.s/2-0.3,t.z]}/>
    ))}
   </RigidBody>
  </group>
 )
}

/** development: how many trees, and how many of them have a collider */
export function forestStats(){
 const trees=plant()
 return {trees:trees.length,colliders:trees.filter(t=>t.x>=WALK.x0&&t.x<=WALK.x1&&t.z>=WALK.z0&&t.z<=WALK.z1).length}
}
