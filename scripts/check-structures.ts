// The numbers of the structures (src/site/structures/build.ts): triangles and draw calls, colliders, the paths' grades,
// and the rails and stone walls the walking rule (walk.rail_if_drop) puts along the ground paths.
//   npx --no-install tsx scripts/check-structures.ts
import {buildStructures} from '../src/site/structures/build'
import {MATS} from '../src/site/structures/kit'

const {kit,grades,runs}=buildStructures()
let total=0,calls=0
console.log('== triangles per material (one draw call each)')
for(const m of MATS){const n=kit.triangles(m);if(n){calls++;total+=n;console.log(`  ${m.padEnd(6)} ${n}`)}}
console.log(`  total ${total} triangles, ${calls} draw calls`)
const tags=new Map<string,number>()
for(const c of kit.cuboids)tags.set(c.tag,(tags.get(c.tag)??0)+1)
console.log(`== colliders: ${kit.cuboids.length} cuboids, ${kit.trimeshes.length} triangle meshes (${kit.trimeshes.map(t=>`${t.tag} ${t.idx.length/3} tris`).join(', ')})`)
console.log('  '+[...tags].map(([t,n])=>`${t} ${n}`).join(' · '))
console.log('== grades (steepest stretch of each path)')
for(const g of grades)console.log(`  ${g.path.padEnd(12)} ${g.length.toFixed(1).padStart(5)} m  ${g.steepest<0.002?'flat':'1:'+(1/g.steepest).toFixed(1)}${g.steepest>0.1001?'  ** steeper than 1:10 **':''}  ${g.steepest<0.002?'':g.where}`)
console.log('== rails and stone walls by the rule')
for(const r of runs)console.log(`  ${r.path.padEnd(12)} ${r.side.padEnd(5)} ${r.kind}  (${r.from.map(v=>v.toFixed(1))})→(${r.to.map(v=>v.toFixed(1))})  ${r.length.toFixed(1)} m  ${r.kind==='rail'?'fill':'cut'} up to ${r.max.toFixed(2)}`)
