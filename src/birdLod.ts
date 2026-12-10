/**
 * A light shape for far birds (design/experience-v2.md §7: "遠い鳥は軽い形に").
 *
 * The same vertices, fewer triangles: meshoptimizer's simplifier picks a new index over the bird's own vertex arrays,
 * so every attribute the kit's shader reads (the neck and wing weights _w0/_w1, _turn, _flank, the plume's, uv) stays
 * as it is and the bird moves the same. The weights count in the simplifier's error, so it does not join parts that
 * move apart (a wing to the body). The light shape shares the full one's arrays: never dispose it alone (three would
 * free the shared buffers too); both live as long as the page.
 *
 * Making one takes 8-24 ms on a PC (3-5 times that on a Quest: a visible stop), so they are saved:
 * public/bird-lod.bin (scripts/bake-lod.mjs), read once at the start (loadLodBake). A shape not in it (a GLB made
 * again since: the key has the bird, its vertex and index counts and a hash of its index) is drawn whole at every
 * distance, with a warning. Only development makes them in the page (lodMakeHere: dev.tsx ?lodbake=0, which the bake
 * script uses), one a frame, the simplifier loaded only then.
 */
import * as THREE from 'three'

/** about this share of the triangles, unless the shape would move more than LOD_ERROR of its size */
const LOD_RATIO=0.25
const LOD_ERROR=0.02
/** attributes that count in the error, with their weight (positions count as 1) */
const WEIGHTS:[string,number][]=[['_w0',1],['_w1',1],['_turn',1],['normal',0.25]]

const light=new WeakMap<THREE.BufferGeometry,THREE.BufferGeometry|null>()
const queue:THREE.BufferGeometry[]=[]
/** every full shape asked for (development: what bake-lod.mjs saves) */
const asked=new Set<THREE.BufferGeometry>()
/** goes up each time a light shape is ready (or the saved ones are read): the exhibits put them on at their next frame */
export const lodState={version:0,baked:0,made:[] as {triangles:number,light:number,ms:number}[]}

const saved=new Map<string,Uint16Array|Uint32Array>()
/** development: make the light shapes in the page (not only read them) */
export const lodMakeHere={on:false}
let savedState:'none'|'loading'|'done'='none'
/** read the saved light shapes once; until it has answered, lightShape waits rather than making them here */
export function loadLodBake(url:string){
 if(savedState!=='none')return
 savedState='loading'
 fetch(url).then(r=>r.ok?r.arrayBuffer():null).then(b=>{if(b)readSaved(b)})
  .catch(e=>console.warn('bird-watching: '+url,e))
  .finally(()=>{savedState='done';lodState.version++})
}

/** the light shape of a bird's shape, or null while it is being made (asks for it the first time) */
export function lightShape(full:THREE.BufferGeometry):THREE.BufferGeometry|null{
 if(light.has(full))return light.get(full)??null
 if(savedState==='loading')return null
 asked.add(full)
 const index=saved.get(shapeKey(full))
 if(index){
  const g=withIndex(full,index)
  light.set(full,g)
  lodState.baked++
  return g
 }
 light.set(full,null)
 if(!lodMakeHere.on){
  console.warn(`bird-watching: no light shape for ${shapeKey(full)} in bird-lod.bin (scripts/bake-lod.mjs): drawn whole`)
  return null
 }
 queue.push(full)
 if(queue.length===1)void work()
 return null
}

/** the bird (World.tsx puts info.id in userData.birdId), its counts and a hash of its index: a GLB made again differs */
export function shapeKey(full:THREE.BufferGeometry){
 if(full.userData.lodKey)return full.userData.lodKey as string
 const index=full.index?.array??[]
 let h=2166136261
 for(let i=0;i<index.length;i++){h^=index[i];h=Math.imul(h,16777619)}
 return full.userData.lodKey=`${full.userData.birdId??'?'}|${full.getAttribute('position').count}|${index.length}|${(h>>>0).toString(16)}`
}

function withIndex(full:THREE.BufferGeometry,index:Uint16Array|Uint32Array){
 const g=new THREE.BufferGeometry()
 for(const [name,a] of Object.entries(full.attributes))g.setAttribute(name,a)
 g.setIndex(new THREE.BufferAttribute(index,1))
 g.boundingBox=full.boundingBox?.clone()??null
 g.boundingSphere=full.boundingSphere?.clone()??null
 g.userData={...full.userData,lightOf:full}
 return g
}

// bird-lod.bin: 'BLOD', version 1, count; then per shape: key length, key (utf-8), index length, bytes per index
// (2 or 4), the index; each part padded to 4 bytes. Little-endian.
function readSaved(b:ArrayBuffer){
 const v=new DataView(b),text=new TextDecoder()
 if(b.byteLength<12||v.getUint32(0,true)!==0x444f4c42||v.getUint32(4,true)!==1)return
 let o=12
 const pad=(n:number)=>(n+3)&~3
 for(let k=0,n=v.getUint32(8,true);k<n;k++){
  const keyLength=v.getUint32(o,true)
  const key=text.decode(new Uint8Array(b,o+4,keyLength))
  o+=4+pad(keyLength)
  const length=v.getUint32(o,true),bytes=v.getUint32(o+4,true)
  o+=8
  saved.set(key,bytes===2?new Uint16Array(b.slice(o,o+length*2)):new Uint32Array(b.slice(o,o+length*4)))
  o+=pad(length*bytes)
 }
}

/** development: the light shapes of every shape asked for so far, to save (scripts/bake-lod.mjs) */
export function lodBakeEntries(){
 const out:{key:string,index:number[]}[]=[]
 for(const full of asked){
  const g=light.get(full)
  if(g?.index)out.push({key:shapeKey(full),index:Array.from(g.index.array as ArrayLike<number>)})
 }
 return {entries:out,waiting:queue.length+(savedState==='loading'?1:0)}
}

type Simplifier=typeof import('meshoptimizer').MeshoptSimplifier
async function work(){
 const {MeshoptSimplifier}=await import('meshoptimizer')
 await MeshoptSimplifier.ready
 while(queue.length){
  await new Promise(r=>requestAnimationFrame(()=>r(null)))
  const full=queue[0]
  try{
   light.set(full,simplify(MeshoptSimplifier,full))
   lodState.version++
  }catch(e){
   console.error('bird-watching: light shape',e)
  }
  queue.shift()
 }
}

function simplify(MeshoptSimplifier:Simplifier,full:THREE.BufferGeometry):THREE.BufferGeometry|null{
 const t0=performance.now()
 const index=full.index
 if(!index)return null
 const position=full.getAttribute('position'),count=position.count
 const positions=new Float32Array(count*3)
 for(let i=0;i<count;i++){positions[i*3]=position.getX(i);positions[i*3+1]=position.getY(i);positions[i*3+2]=position.getZ(i)}
 const used=WEIGHTS.filter(([name])=>full.getAttribute(name))
 const stride=used.reduce((s,[name])=>s+full.getAttribute(name).itemSize,0)
 const attributes=new Float32Array(count*stride),weights:number[]=[]
 let o=0
 for(const [name,w] of used){
  const a=full.getAttribute(name)
  for(let c=0;c<a.itemSize;c++){
   weights.push(w)
   for(let i=0;i<count;i++)attributes[i*stride+o+c]=a.getComponent(i,c)
  }
  o+=a.itemSize
 }
 const source=Uint32Array.from(index.array as ArrayLike<number>)
 const target=Math.floor(source.length*LOD_RATIO/3)*3
 const [out]=MeshoptSimplifier.simplifyWithAttributes(source,positions,3,attributes,stride,weights,null,target,LOD_ERROR)
 if(out.length>=source.length*0.9)return null
 const g=withIndex(full,full.getAttribute('position').count<65536?Uint16Array.from(out):out)
 lodState.made.push({triangles:source.length/3,light:out.length/3,ms:+(performance.now()-t0).toFixed(1)})
 return g
}
