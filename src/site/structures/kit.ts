/**
 * The grey-box builder of the structures: every solid goes into one triangle soup per material (one draw call each),
 * every collider into one list of cuboids (plus a few triangle meshes for the ramps). Pure: no React, runs in Node too
 * (scripts/check-structures.ts).
 */
import * as THREE from 'three'

export type Mat='wood'|'dark'|'stone'|'rock'|'reed'|'metal'|'roof'|'glass'
export const MATS:Mat[]=['wood','dark','stone','rock','reed','metal','roof','glass']
export const COLORS:Record<Mat,string>={
 wood:'#9a7b55',dark:'#6b5238',stone:'#8c877f',rock:'#7d766c',reed:'#b9a26a',metal:'#5d6366',roof:'#5b5f63',glass:'#bfe3f2',
}
export type V3=[number,number,number]
export interface Cuboid{p:V3;q:[number,number,number,number];h:V3;tag:string}
export interface TriMesh{verts:number[];idx:number[];tag:string}

const _m=new THREE.Matrix4(),_q=new THREE.Quaternion(),_x=new THREE.Vector3(),_y=new THREE.Vector3(),_z=new THREE.Vector3()
const UP=new THREE.Vector3(0,1,0)
const CORNERS:V3[]=[[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]]
const FACES=[[0,2,1,0,3,2],[4,5,6,4,6,7],[0,1,5,0,5,4],[3,6,2,3,7,6],[0,4,7,0,7,3],[1,2,6,1,6,5]]

/** the quaternion of a box whose long (x) axis runs from a to b and whose y axis stays as upright as it can */
export function alongQuat(a:V3,b:V3):THREE.Quaternion{
 _x.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]).normalize()
 _z.crossVectors(_x,UP)
 if(_z.lengthSq()<1e-8)_z.set(0,0,1);else _z.normalize()
 _y.crossVectors(_z,_x)
 _m.makeBasis(_x,_y,_z)
 return new THREE.Quaternion().setFromRotationMatrix(_m)
}

export class Kit{
 soup:Record<Mat,number[]>={wood:[],dark:[],stone:[],rock:[],reed:[],metal:[],roof:[],glass:[]}
 cuboids:Cuboid[]=[]
 trimeshes:TriMesh[]=[]

 tri(mat:Mat,a:V3,b:V3,c:V3){this.soup[mat].push(a[0],a[1],a[2],b[0],b[1],b[2],c[0],c[1],c[2])}
 quad(mat:Mat,a:V3,b:V3,c:V3,d:V3){this.tri(mat,a,b,c);this.tri(mat,a,c,d)}

 /** a cuboid collider: centre, full size, orientation */
 col(tag:string,c:V3,size:V3,q?:THREE.Quaternion){
  this.cuboids.push({p:c,q:q?[q.x,q.y,q.z,q.w]:[0,0,0,1],h:[size[0]/2,size[1]/2,size[2]/2],tag})
 }
 private solid(mat:Mat,c:V3,size:V3,q:THREE.Quaternion|null){
  const v=CORNERS.map(k=>{
   _x.set(k[0]*size[0]/2,k[1]*size[1]/2,k[2]*size[2]/2)
   if(q)_x.applyQuaternion(q)
   return [_x.x+c[0],_x.y+c[1],_x.z+c[2]] as V3
  })
  for(const f of FACES){this.tri(mat,v[f[0]],v[f[1]],v[f[2]]);this.tri(mat,v[f[3]],v[f[4]],v[f[5]])}
 }
 /** an upright box: centre, full size, yaw about y (rad). collide: a tag makes it a collider too */
 box(mat:Mat|null,c:V3,size:V3,yaw=0,collide?:string){
  const q=yaw?_q.setFromAxisAngle(UP,yaw).clone():null
  if(mat)this.solid(mat,c,size,q)
  if(collide)this.col(collide,c,size,q??undefined)
 }
 /** a box given by its x and z ranges and its bottom and top */
 slab(mat:Mat|null,x0:number,x1:number,z0:number,z1:number,y0:number,y1:number,collide?:string){
  this.box(mat,[(x0+x1)/2,(y0+y1)/2,(z0+z1)/2],[Math.abs(x1-x0),Math.abs(y1-y0),Math.abs(z1-z0)],0,collide)
 }
 /** a box from a to b (the line through its middle), w across and h up. lift moves it up (so a and b can be feet) */
 beam(mat:Mat|null,a:V3,b:V3,w:number,h:number,lift=0,collide?:string){
  const len=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])
  if(len<1e-4)return
  const q=alongQuat(a,b),c:V3=[(a[0]+b[0])/2,(a[1]+b[1])/2+lift,(a[2]+b[2])/2]
  if(mat)this.solid(mat,c,[len,h,w],q)
  if(collide)this.col(collide,c,[len,h,w],q)
 }
 /** an upright post with a square section */
 post(mat:Mat,x:number,z:number,y0:number,y1:number,s:number){
  if(y1-y0>0.02)this.box(mat,[x,(y0+y1)/2,z],[s,y1-y0,s])
 }
 /** an upright cylinder with few sides (no caps below) */
 cyl(mat:Mat,x:number,z:number,y0:number,y1:number,r:number,sides=6){
  for(let i=0;i<sides;i++){
   const a0=i/sides*Math.PI*2,a1=(i+1)/sides*Math.PI*2
   const p0:V3=[x+Math.cos(a0)*r,y0,z+Math.sin(a0)*r],p1:V3=[x+Math.cos(a1)*r,y0,z+Math.sin(a1)*r]
   this.quad(mat,p0,p1,[p1[0],y1,p1[2]],[p0[0],y1,p0[2]])
   this.tri(mat,[x,y1,z],[p0[0],y1,p0[2]],[p1[0],y1,p1[2]])
  }
 }
 /**
  * A deck along a line (mitred corners): the top is at the points' heights, thick below.
  * collide 'tri' = one triangle mesh (for ramps), 'box' = one cuboid per segment (flat decks only).
  */
 ribbon(mat:Mat,pts:V3[],width:number,thick:number,collide?:{kind:'tri'|'box';tag:string},opts:{sub?:number;edit?:(l:V3[],r:V3[])=>void}={}){
  const L0=offsetLine(pts,-width/2),R0=offsetLine(pts,width/2)
  opts.edit?.(L0,R0)
  // sub: cross lines every so many metres between the points (a ramp that turns is a warped surface: with them the
  // middle line keeps an even grade instead of following one diagonal)
  const L:V3[]=[],R:V3[]=[]
  for(let i=0;i<pts.length;i++){
   L.push(L0[i]);R.push(R0[i])
   if(opts.sub&&i<pts.length-1){
    const n=Math.max(1,Math.round(Math.hypot(pts[i+1][0]-pts[i][0],pts[i+1][2]-pts[i][2])/opts.sub))
    for(let k=1;k<n;k++){
     const t=k/n,mix=(a:V3,b:V3):V3=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]
     L.push(mix(L0[i],L0[i+1]));R.push(mix(R0[i],R0[i+1]))
    }
   }
  }
  const verts:number[]=[],idx:number[]=[]
  for(let i=0;i<L.length;i++){
   verts.push(L[i][0],L[i][1],L[i][2],R[i][0],R[i][1],R[i][2],L[i][0],L[i][1]-thick,L[i][2],R[i][0],R[i][1]-thick,R[i][2])
  }
  const q=(a:number,b:number,c:number,d:number)=>idx.push(a,b,c,a,c,d)
  for(let i=0;i<L.length-1;i++){
   const o=i*4,n=o+4
   q(o,o+1,n+1,n);q(o+2,n+2,n+3,o+3);q(o,n,n+2,o+2);q(o+1,o+3,n+3,n+1)
  }
  const e=(L.length-1)*4
  q(0,2,3,1);q(e,e+1,e+3,e+2)
  const s=this.soup[mat]
  for(const k of idx)s.push(verts[k*3],verts[k*3+1],verts[k*3+2])
  if(collide?.kind==='tri')this.trimeshes.push({verts,idx,tag:collide.tag})
  if(collide?.kind==='box'){
   for(let i=0;i<pts.length-1;i++){
    const a=pts[i],b=pts[i+1],len=Math.hypot(b[0]-a[0],b[2]-a[2]),ux=(b[0]-a[0])/len,uz=(b[2]-a[2])/len
    const ext=i<pts.length-2?width/2:0,ext0=i>0?width/2:0
    this.beam(null,[a[0]-ux*ext0,a[1],a[2]-uz*ext0],[b[0]+ux*ext,b[1],b[2]+uz*ext],width,thick,-thick/2,collide.tag)
   }
  }
 }
 /**
  * A rail along feet points (on the walking surface), h high: posts, a top bar and lower bars; one cuboid per straight
  * piece. style 'open' = the tower's see-through rail (3 bars, thin posts).
  */
 rail(pts:V3[],h:number,tag:string,style:'plain'|'open'='plain',collide=true){
  const bars=style==='open'?[h-0.04,h*0.66,h*0.33]:[h-0.04,h*0.5]
  const ps=style==='open'?0.05:0.09,gap=style==='open'?1.55:2.2
  for(let i=0;i<pts.length-1;i++){
   const a=pts[i],b=pts[i+1],len=Math.hypot(b[0]-a[0],b[2]-a[2])
   if(len<0.05)continue
   bars.forEach((y,k)=>this.beam(k===0?'wood':'dark',[a[0],a[1]+y,a[2]],[b[0],b[1]+y,b[2]],k===0?0.09:0.05,k===0?0.08:0.05))
   const n=Math.max(1,Math.ceil(len/gap))
   for(let k=i===0?0:1;k<=n;k++){
    const t=k/n,x=a[0]+(b[0]-a[0])*t,y=a[1]+(b[1]-a[1])*t,z=a[2]+(b[2]-a[2])*t
    this.post('dark',x,z,y-0.12,y+h-0.02,ps)
   }
   if(collide)this.beam(null,a,b,0.1,h,h/2,tag)
  }
 }
 triangles(mat:Mat){return this.soup[mat].length/9}
 geometry(mat:Mat):THREE.BufferGeometry{
  const g=new THREE.BufferGeometry()
  g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(this.soup[mat]),3))
  g.computeVertexNormals()
  g.computeBoundingSphere()
  return g
 }
}

/** a line moved sideways in plan (d > 0: to the right of the walking direction; x east, z south), mitred */
export function offsetLine(pts:V3[],d:number):V3[]{
 const n=pts.length,out:V3[]=[]
 const dir=(i:number)=>{
  const a=pts[i],b=pts[i+1],l=Math.hypot(b[0]-a[0],b[2]-a[2])||1
  return [(b[0]-a[0])/l,(b[2]-a[2])/l]
 }
 for(let i=0;i<n;i++){
  const u0=dir(Math.max(0,i-1)),u1=dir(Math.min(n-2,i))
  const n0=[-u0[1],u0[0]],n1=[-u1[1],u1[0]]
  let mx=n0[0]+n1[0],mz=n0[1]+n1[1]
  const ml=Math.hypot(mx,mz)||1
  mx/=ml;mz/=ml
  const k=d/Math.max(0.35,mx*n0[0]+mz*n0[1])
  out.push([pts[i][0]+mx*k,pts[i][1],pts[i][2]+mz*k])
 }
 return out
}

/** the piece of a line between two distances along it (in plan), heights interpolated */
export function cutLine(pts:V3[],s0:number,s1:number):V3[]{
 const out:V3[]=[]
 let s=0
 for(let i=0;i<pts.length-1;i++){
  const a=pts[i],b=pts[i+1],l=Math.hypot(b[0]-a[0],b[2]-a[2]),e=s+l
  const at=(t:number):V3=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]
  if(e>s0&&s<s1&&l>0){
   if(!out.length)out.push(at(Math.max(0,(s0-s)/l)))
   out.push(at(Math.min(1,(s1-s)/l)))
  }
  s=e
 }
 return out
}
export function lineLength(pts:V3[]){
 let s=0
 for(let i=0;i<pts.length-1;i++)s+=Math.hypot(pts[i+1][0]-pts[i][0],pts[i+1][2]-pts[i][2])
 return s
}
