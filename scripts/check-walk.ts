// Walks every path of layout v3 through the structures' colliders (src/site/structures/build.ts) and the ground's
// heightfield, in Node: a standing capsule (0.8 wide, 1.6 tall) must fit at every 0.25 m without touching a structure,
// and the surface under the feet must be the path's height. Also a few routes that are not paths (the hide's door, the
// tower's top, the overlook, the flamingo deck) and the park's bound (no path may come within 1 m of it).
//   npx --no-install tsx scripts/check-walk.ts
import RAPIER from '@dimforge/rapier3d-compat'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import layout from '../design/layout-v3.json'
import {FINE,FINE_NX,FINE_NZ,heightfieldOf,readGround} from '../src/site/ground'
import {BOUNDARY,buildStructures,spiralLine} from '../src/site/structures/build'

await RAPIER.init()
const world=new RAPIER.World({x:0,y:-9.81,z:0})
const bin=readFileSync(join(import.meta.dirname,'..','public','ground.bin'))
const g=readGround(bin.buffer.slice(bin.byteOffset,bin.byteOffset+bin.byteLength) as ArrayBuffer)!
const f=heightfieldOf(g.h,FINE_NX,FINE_NZ,FINE)
const ground=world.createCollider(RAPIER.ColliderDesc.heightfield(f.rows,f.cols,f.heights,f.scale).setTranslation(...f.position))
const {kit}=buildStructures()
const tagOf=new Map<number,string>()
for(const c of kit.cuboids){
 const col=world.createCollider(RAPIER.ColliderDesc.cuboid(c.h[0],c.h[1],c.h[2]).setTranslation(c.p[0],c.p[1],c.p[2]).setRotation({x:c.q[0],y:c.q[1],z:c.q[2],w:c.q[3]}))
 tagOf.set(col.handle,c.tag)
}
for(const t of kit.trimeshes){
 const col=world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(t.verts),new Uint32Array(t.idx)))
 tagOf.set(col.handle,t.tag)
}
world.step()

type V3=number[]
const routes:{key:string;points:V3[]}[]=[
 ...(layout.paths as {key:string;points:V3[]}[]).map(p=>p.key==='spiral'?{key:'spiral (as built)',points:spiralLine() as V3[]}:p),
 {key:'(hide door)',points:[[-28,0,-1.8],[-28,0.02,-3.2],[-28,0.02,-4.4]]},
 {key:'(hide aisle)',points:[[-31.3,0.02,-4.3],[-24.7,0.02,-4.3]]},
 {key:'(tower top)',points:[[-16.9,3.65,-29.9],[-18.7,3.65,-29.9],[-18.7,3.65,-31.5],[-20,3.65,-33]]},
 {key:'(overlook)',points:[[6,0.6,-30.5],[6,0.6,-33.6]]},
 {key:'(flamingo deck)',points:[[60.3,0,-16.6],[62,0.02,-16],[63.6,0.02,-16]]},
 {key:'(spur end)',points:[[-39,0,-10],[-39.4,0,-11]]},
]
const R=0.4,HALF=0.4,CLEAR=0.06
const shape=new RAPIER.Capsule(HALF,R)
let bad=0
for(const r of routes){
 let blocked=0,first='',maxStep=0,stepAt='',n=0,near=1e9
 const tags=new Set<string>()
 for(let i=0;i<r.points.length-1;i++){
  const a=r.points[i],b=r.points[i+1],len=Math.hypot(b[0]-a[0],b[2]-a[2]),m=Math.max(1,Math.ceil(len/0.25))
  for(let q=0;q<=m;q++){
   const t=q/m,x=a[0]+(b[0]-a[0])*t,y=a[1]+(b[1]-a[1])*t,z=a[2]+(b[2]-a[2])*t
   n++
   world.intersectionsWithShape({x,y:y+CLEAR+R+HALF,z},{x:0,y:0,z:0,w:1},shape,c=>{
    if(c.handle===ground.handle)return true
    blocked++;tags.add(tagOf.get(c.handle)??'?')
    if(!first)first=`(${x.toFixed(1)},${y.toFixed(2)},${z.toFixed(1)})`
    return true
   })
   const hit=world.castRay(new RAPIER.Ray({x:x+0.013,y:y+1.0,z:z+0.007},{x:0,y:-1,z:0}),6,true)
   const d=hit?Math.abs(y+1.0-hit.timeOfImpact-y):9
   if(d>maxStep){maxStep=d;stepAt=`(${x.toFixed(1)},${z.toFixed(1)}) path ${y.toFixed(2)} surface ${(hit?y+1.0-hit.timeOfImpact:NaN).toFixed(2)}`}
   for(const line of BOUNDARY)for(let j=0;j<line.length-1;j++){
    const p=line[j],s=line[j+1],dx=s[0]-p[0],dz=s[1]-p[1],u=Math.max(0,Math.min(1,((x-p[0])*dx+(z-p[1])*dz)/(dx*dx+dz*dz)))
    near=Math.min(near,Math.hypot(x-p[0]-dx*u,z-p[1]-dz*u))
   }
  }
 }
 const flag=blocked||maxStep>0.08
 if(flag)bad++
 console.log(`${flag?'**':'  '} ${r.key.padEnd(16)} ${String(n).padStart(4)} samples · blocked ${blocked}${blocked?` first ${first} by ${[...tags].join(',')}`:''} · surface off by up to ${maxStep.toFixed(3)}${maxStep>0.03?' at '+stepAt:''} · bound ${near.toFixed(1)} m`)
}
console.log(bad?`${bad} routes to look at`:'every route is clear')

// ---- what must hide what (structure-v2.md §6): rays against the colliders (the reed wall's peepholes are not holes here)
const target=[-28,-0.25,-13.5]            // the sandpipers' bar
const eyes:[string,number[][],boolean][]=[
 ['centre window (eye 4.6) -> sandpipers',[[-6,4.6,5.85],[-3,4.6,5.85],[0,4.6,5.85],[3,4.6,5.85],[6,4.6,5.85]],true],
 ['boardwalk (eye deck+1.6) -> sandpipers',[-4,-6,-8,-10,-12,-14,-16,-18,-20].map(z=>[-17,1.9+(z===-16||z===-14?0.25:0),z]),true],
 ['path behind the hide (eye 1.6) -> sandpipers',[-34,-32,-30,-28,-26,-24,-22].map(x=>[x,1.6,-1.8]),true],
 ['valley path and spur (eye +1.6) -> sandpipers',[[-37.5,1.75,-6.5],[-39,1.6,-10],[-36,1.9,-2]],true],
 ['hide window (eye 1.55) -> sandpipers',[[-30,1.57,-6.3],[-28,1.57,-6.3],[-26,1.57,-6.3]],false],
 ['tower floor (eye 5.25) -> sandpipers',[[-20,5.25,-33]],false],
]
console.log('== sightlines (hidden = a structure or the ground is in the way)')
for(const [name,from,hide] of eyes){
 const res=from.map(e=>{
  const d=[target[0]-e[0],target[1]-e[1],target[2]-e[2]],l=Math.hypot(d[0],d[1],d[2])
  const hit=world.castRay(new RAPIER.Ray({x:e[0],y:e[1],z:e[2]},{x:d[0]/l,y:d[1]/l,z:d[2]/l}),l-0.3,true)
  const tag=hit?(hit.collider.handle===ground.handle?'ground':tagOf.get(hit.collider.handle)??'?'):'SEEN'
  // the hide's window slit and the tower's open rail are solid only as colliders: the eye passes
  return !hide&&(tag==='hide'||tag==='tower-rail')?'SEEN':tag
 })
 const ok=res.every(r=>(r!=='SEEN')===hide)
 console.log(`${ok?'  ':'**'} ${name} (${hide?'must be hidden':'must be seen'}): ${res.join(' · ')}`)
}
