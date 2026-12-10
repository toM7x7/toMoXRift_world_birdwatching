/**
 * The structures of layout v3 as grey boxes (design/structure-v2.md §4, design/layout-v3.json "structures" and "paths").
 * buildStructures() returns the merged triangles per material, the colliders and a report (grades, rails by the rule).
 * Heights of the ground come from ground.ts. Metres; x east, z south (north is -z), y up.
 */
import layoutJson from '../../../design/layout-v3.json'
import {height,heightBase} from '../ground'
import {Kit,cutLine,lineLength,offsetLine,type V3} from './kit'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const L=layoutJson as any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const S:Record<string,any>=Object.fromEntries(L.structures.map((s:any)=>[s.key,s]))
interface Path{key:string;width:number;points:V3[]}
const PATHS:Path[]=L.paths
const P:Record<string,Path>=Object.fromEntries(PATHS.map(p=>[p.key,p]))
const RAISED=['boardwalk','tower-ramp','canopy','spiral']
const INDOOR=['corridor','ghA','airlock','ghB-floor']
const WALK=L.walk as {rail_if_drop:number;rail_h:number}

const DECK_T=0.12       // deck thickness
const LIP=0.02          // planks over a terrain floor
const WALL_T=0.2
const DOOR_W=1.6,DOOR_H=2.2
const TOWER_CORE=4.4,TOWER_RAIL=1.2
const CLIFF_FRONT=0.7    // greenhouse B's rock face stands this far in front of the cliff line (see ghBInside)

export interface RailRun{path:string;side:string;kind:'rail'|'wall';from:[number,number];to:[number,number];length:number;max:number}
export interface Grade{path:string;length:number;steepest:number;where:string}
export interface Built{kit:Kit;grades:Grade[];runs:RailRun[];notes:string[]}

const gmin=(pts:[number,number][])=>Math.min(...pts.map(p=>height(p[0],p[1])))
const gmax=(pts:[number,number][])=>Math.max(...pts.map(p=>height(p[0],p[1])))
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t

export function buildStructures():Built{
 const k=new Kit(),notes:string[]=[]
 center(k)
 hide(k)
 decks(k)
 boardwalk(k)
 tower(k)
 bridges(k)
 corridors(k)
 greenhouse(k,'ghA')
 greenhouse(k,'ghB')
 ghBInside(k)
 causeway(k)
 screens(k)
 lakeEdge(k)
 benches(k)
 const runs=pathRails(k)
 boundary(k)
 return {kit:k,grades:grades(),runs,notes}
}

// ---------- walls with openings ----------
/**
 * A straight wall from a to b (plan), from y0 to y1, with openings [from, to, sill, head] along it (m from a; sill and
 * head above y0). Colliders: the solid stretches (full height); an opening with pass=true is left open below its head.
 */
function wall(k:Kit,mat:'wood'|'dark'|'reed'|'stone',a:[number,number],b:[number,number],y0:number,y1:number,t:number,tag:string,
 open:{from:number;to:number;sill:number;head:number;pass:boolean}[]=[]){
 const len=Math.hypot(b[0]-a[0],b[1]-a[1]),ux=(b[0]-a[0])/len,uz=(b[1]-a[1])/len
 const at=(s:number,y:number):V3=>[a[0]+ux*s,y,a[1]+uz*s]
 const piece=(s0:number,s1:number,ya:number,yb:number,collide:boolean)=>{
  if(s1-s0<0.01||yb-ya<0.01)return
  k.beam(mat,at(s0,(ya+yb)/2),at(s1,(ya+yb)/2),t,yb-ya,0,collide?tag:undefined)
 }
 const os=[...open].sort((p,q)=>p.from-q.from)
 let s=0
 for(const o of os){
  if(o.pass){
   piece(s,o.from,y0,y1,true)
   piece(o.from,o.to,y0+o.head,y1,false)
   if(o.sill>0)piece(o.from,o.to,y0,y0+o.sill,true)
   s=o.to
  }else{
   piece(o.from,o.to,y0+o.head,y1,false)
   piece(o.from,o.to,y0,y0+o.sill,false)
  }
 }
 if(os.some(o=>!o.pass)){
  // a window: the solid parts either side are drawn, one collider spans the whole wall
  let c=0
  for(const o of os.filter(o=>!o.pass)){piece(c,o.from,y0,y1,false);c=o.to}
  piece(c,len,y0,y1,false)
  k.beam(null,at(0,(y0+y1)/2),at(len,(y0+y1)/2),t,y1-y0,0,tag)
 }else piece(s,len,y0,y1,true)
}

// ---------- nature centre ----------
function center(k:Kit){
 const s=S.center,[x0,x1,z0,z1]=s.rect as number[],f=s.floor as number,eaves=f+s.eaves,ridge=f+s.ridge
 const zi0=z0+WALL_T/2,zi1=z1-WALL_T/2,xi0=x0+WALL_T/2,xi1=x1-WALL_T/2
 k.slab('wood',x0,x1,z0,z1,f-0.1,f+LIP)
 const door=(c:number,o:number)=>[{from:c-o-DOOR_W/2,to:c-o+DOOR_W/2,sill:0,head:DOOR_H,pass:true}]
 wall(k,'wood',[x0,zi1],[x1,zi1],f,eaves,WALL_T,'center',door(s.doors.south[0],x0))
 wall(k,'wood',[xi0,z0],[xi0,z1],f,eaves,WALL_T,'center',door(s.doors.west[1],z0))
 wall(k,'wood',[xi1,z0],[xi1,z1],f,eaves,WALL_T,'center',door(s.doors.east[1],z0))
 const w=s.window
 wall(k,'wood',[x0,zi0],[x1,zi0],f,eaves,WALL_T,'center-window',[{from:w.from[0]-x0,to:w.to[0]-x0,sill:w.sill,head:w.head,pass:false}])
 // the long window: one pane, mullions every 2 m
 const ws=f+w.sill,wh=f+w.head
 k.quad('glass',[w.from[0],ws,zi0],[w.to[0],ws,zi0],[w.to[0],wh,zi0],[w.from[0],wh,zi0])
 for(let x=w.from[0];x<=w.to[0]+0.01;x+=2)k.post('dark',x,zi0,ws,wh,0.1)
 // gable roof, ridge east-west
 const zm=(z0+z1)/2,ov=0.5,drop=(ridge-eaves)/(zm-z0)*ov
 const ra:V3=[x0-ov,ridge,zm],rb:V3=[x1+ov,ridge,zm]
 k.quad('roof',ra,rb,[x1+ov,eaves-drop,z0-ov],[x0-ov,eaves-drop,z0-ov])
 k.quad('roof',ra,rb,[x1+ov,eaves-drop,z1+ov],[x0-ov,eaves-drop,z1+ov])
 for(const x of [xi0,xi1])k.tri('wood',[x,eaves,z0],[x,eaves,z1],[x,ridge,zm])
 k.beam('dark',[x0-ov,ridge,zm],[x1+ov,ridge,zm],0.25,0.18)
 for(const sg of [-1,1])k.beam(null,[(x0+x1)/2,ridge,zm],[(x0+x1)/2,eaves,zm+sg*(zm-z0)],x1-x0,0.15,0,'center-roof')
}

// ---------- the hide on the wetland ----------
function hide(k:Kit){
 const s=S.hide,[x0,x1,z0,z1]=s.rect as number[],f=(s.floor as number)+LIP,hS=f+s.height,hN=hS-0.4
 const w=s.window,dx=s.doors.south[0] as number
 k.slab('wood',x0,x1,z0,z1,f-DECK_T,f,'hide-floor')
 k.slab('wood',dx-1.2,dx+1.2,z1,z1+0.9,f-DECK_T,f,'hide-floor')                 // the step-free porch to the path
 for(const x of [x0+0.3,(x0+x1)/2,x1-0.3])for(const z of [z0+0.3,z1-0.3])k.post('dark',x,z,height(x,z)-0.6,f-DECK_T,0.2)
 wall(k,'dark',[x0,z1-0.08],[x1,z1-0.08],f,hS,0.16,'hide',[{from:dx-x0-0.7,to:dx-x0+0.7,sill:0,head:2.1,pass:true}])
 wall(k,'dark',[x0,z0+0.08],[x1,z0+0.08],f,hN,0.16,'hide',[{from:w.from[0]-x0,to:w.to[0]-x0,sill:w.sill,head:w.head,pass:false}])
 for(const x of [x0+0.08,x1-0.08]){
  wall(k,'dark',[x,z0],[x,z1],f,hN,0.16,'hide')
  k.tri('dark',[x,hN,z0],[x,hN,z1],[x,hS,z1])
 }
 // mono-pitch roof: high over the door, low over the window, 0.8 m of eaves outside the window
 const out=w.eaves_out as number
 k.beam('roof',[(x0+x1)/2,hS+0.08,z1+0.3],[(x0+x1)/2,hN-0.02,z0-out],x1-x0+0.6,0.1)
 // the elbow shelf under the window and the long bench before it
 k.slab('wood',w.from[0],w.to[0],z0+0.16,z0+0.46,f+w.sill-0.12,f+w.sill-0.07)
 const b=L.structures.find((q:{key:string})=>q.key==='benches').items[3].at as number[]
 k.slab('wood',b[0]-3,b[0]+3,b[1]-0.2,b[1]+0.2,f+0.4,f+0.46,'bench')
 for(const x of [b[0]-2.8,b[0],b[0]+2.8])k.slab('dark',x-0.05,x+0.05,b[1]-0.18,b[1]+0.18,f,f+0.4)
}

// ---------- decks ----------
function railLoop(k:Kit,pts:[number,number][],y:number,h:number,tag:string){
 k.rail(pts.map(p=>[p[0],y,p[1]] as V3),h,tag)
}
function piles(k:Kit,x0:number,x1:number,z0:number,z1:number,top:number,nx:number,nz:number){
 for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
  const x=lerp(x0,x1,nx>1?i/(nx-1):0.5),z=lerp(z0,z1,nz>1?j/(nz-1):0.5)
  k.post('dark',x,z,height(x,z)-0.6,top,0.18)
 }
}
function decks(k:Kit){
 const e=0.06
 {// forecourt: planks over the terrace floor; three ways meet here, no rails
  const [x0,x1,z0,z1]=S.forecourt.rect as number[],y=S.forecourt.deck as number
  k.slab('wood',x0,x1,z0,z1,y-0.1,y+LIP)
 }
 {// landing: planks on the cut scarp; rail on the valley (north) side, stone wall on the hill (south) side
  const s=S.landing,[x0,x1,z0,z1]=s.rect as number[],y=s.deck as number
  k.slab('wood',x0,x1,z0,z1,y-0.1,y+LIP)
  railLoop(k,[[x0+e,z0+e],[x1-e,z0+e]],y,s.rail,'landing-rail')
  const top=Math.max(y+0.5,gmax([[x0+1.5,z1+1.2],[(x0+x1)/2,z1+1.2],[x1,z1+1.2]]))
  k.slab('stone',x0+1.2,x1,z1,z1+0.35,y-0.3,top)
 }
 {// plaza: planks on the cape; rails on the north and west edges, with the gap where the shore path arrives
  const s=S.plaza,[x0,x1,z0,z1]=s.rect as number[],y=s.deck as number
  k.slab('wood',x0,x1,z0,z1,y-0.1,y+LIP)
  const sz=P.shore.points[P.shore.points.length-1][2],g=P.shore.width/2+0.3
  railLoop(k,[[x0+e,sz-g],[x0+e,z0+e],[x1-e,z0+e]],y,s.rail,'plaza-rail')
  railLoop(k,[[x0+e,z1-e],[x0+e,sz+g]],y,s.rail,'plaza-rail')
 }
 {// overlook: on piles over the lake's edge, open to the shore path on the south
  const s=S.overlook,[x0,x1,z0,z1]=s.rect as number[],y=s.deck as number
  k.slab('wood',x0,x1,z0,z1,y-DECK_T,y,'overlook')
  piles(k,x0+0.3,x1-0.3,z0+0.3,z1-0.6,y-DECK_T,3,2)
  railLoop(k,[[x0+e,z1],[x0+e,z0+e],[x1-e,z0+e],[x1-e,z1]],y,s.rail,'overlook-rail')
 }
 {// flamingo bay: a deck at the ground's height, open to the rocks path on the west
  const s=S['flamingo-bay'],[x0,x1,z0,z1]=s.rect as number[],y=(s.deck as number)+LIP
  k.slab('wood',x0,x1,z0,z1,y-0.1,y)
  railLoop(k,[[x0,z0+e],[x1-e,z0+e],[x1-e,z1-e],[x0,z1-e]],y,s.rail,'flamingo-rail')
 }
}

// ---------- the boardwalk over the mud ----------
function boardwalk(k:Kit){
 const s=S.boardwalk,pts=s.line3d as V3[],w=s.width as number
 k.ribbon('wood',pts,w,DECK_T,{kind:'tri',tag:'boardwalk'})
 const len=lineLength(pts)
 for(const sg of [-1,1]){
  const line=offsetLine(pts,sg*(w/2-0.06))
  k.rail(cutLine(line,1.2,lineLength(line)-0.6),s.rail,'boardwalk-rail')
 }
 for(let d=1.5;d<len-1;d+=2.6){
  const c=cutLine(pts,d,d+0.01)[0],n=cutLine(pts,d,d+0.3)
  const ux=n[1][0]-n[0][0],uz=n[1][2]-n[0][2],l=Math.hypot(ux,uz)||1
  for(const sg of [-1,1]){
   const x=c[0]-uz/l*sg*(w/2-0.15),z=c[2]+ux/l*sg*(w/2-0.15)
   k.post('dark',x,z,height(x,z)-0.6,c[1]-DECK_T,0.16)
  }
 }
}

// ---------- the lookout tower ----------
function tower(k:Kit){
 const s=S.tower,[x0,x1,z0,z1]=s.rect as number[],top=s.deck as number
 const cx=(x0+x1)/2,cz=(z0+z1)/2,hc=TOWER_CORE/2,pts=P['tower-ramp'].points,w=P['tower-ramp'].width,hw=w/2
 const [ex,,ez]=pts[pts.length-1]                               // the top of the ramp, above its foot (the south-east corner)
 // the foot meets the ground of the corner where the two paths arrive (no lip), and the flights are warped evenly
 const foot=(p:V3)=>{p[1]=Math.min(p[1],height(p[0],p[2])+0.005)}
 k.ribbon('wood',pts,w,DECK_T,{kind:'tri',tag:'tower-ramp'},{sub:1.03,edit:(l,r)=>{foot(l[0]);foot(r[0])}})
 // the top floor on the 4-post core, and the landing that joins the ramp's top to it (level, over the ramp's first metres)
 k.slab('wood',cx-hc,cx+hc,cz-hc,cz+hc,top-DECK_T,top,'tower-floor')
 const lx0=ex-hw-w                                              // the landing's west edge
 k.slab('wood',lx0,ex+hw,ez,ez+hw,top-DECK_T,top,'tower-floor')
 k.slab('wood',lx0,ex-hw,cz+hc,ez,top-DECK_T,top,'tower-floor')
 const e=0.06,R=TOWER_RAIL
 // the ramp's outer rail (left of the way up), from 0.6 m in: the way on is the foot's edge, where there is no lip
 const outer=offsetLine(pts,-(hw-e))
 k.rail([...cutLine(outer,0.6,1e9),[ex+hw-e,top,ez+hw-e],[lx0+e,top,ez+hw-e],[lx0+e,top,cz+hc]],R,'tower-rail','open')
 // the inner rail, along the core
 const inner=offsetLine(pts,hw-e)
 k.rail(cutLine(inner,hw,lineLength(inner)-hw),R,'tower-rail','open')
 // at the foot: no way in under the last flight
 k.rail([[ex-hw,pts[0][1],ez-hw+e],[ex+hw,pts[0][1],ez-hw+e]],R,'tower-rail','open')
 // the top floor's rail: west, north, east; the south edge is open where the landing meets it
 k.rail([[lx0,top,cz+hc-e],[cx-hc+e,top,cz+hc-e],[cx-hc+e,top,cz-hc+e],[cx+hc-e,top,cz-hc+e],[cx+hc-e,top,cz+hc]],R,'tower-rail','open')
 // posts: the core's 4, and 4 at the outer corners
 for(const sx of [-1,1])for(const sz of [-1,1]){
  let x=cx+sx*(hc-0.15),z=cz+sz*(hc-0.15)
  k.post('dark',x,z,height(x,z)-0.5,top+R,0.3)
  x=cx+sx*(hc+w-0.12);z=cz+sz*(hc+w-0.12)
  const yTop=sx>0&&sz>0?top:sx<0&&sz>0?pts[1][1]:sx<0?pts[2][1]:pts[3][1]
  k.post('dark',x,z,height(x,z)-0.5,yTop-DECK_T,0.22)
 }
 // braces of the core under the top floor (reads as a tower from afar)
 for(const y of [top-0.35,(top+height(cx,cz))/2]){
  k.beam('dark',[cx-hc,y,cz-hc+0.15],[cx+hc,y,cz-hc+0.15],0.12,0.16)
  k.beam('dark',[cx-hc,y,cz+hc-0.15],[cx+hc,y,cz+hc-0.15],0.12,0.16)
  k.beam('dark',[cx-hc+0.15,y,cz-hc],[cx-hc+0.15,y,cz+hc],0.12,0.16)
  k.beam('dark',[cx+hc-0.15,y,cz-hc],[cx+hc-0.15,y,cz+hc],0.12,0.16)
 }
}

// ---------- bridges ----------
function bridges(k:Kit){
 for(const key of ['outlet-bridge','log-bridge']){
  const s=S[key],[a,b]=s.line as number[][],y=s.deck as number,w=s.width as number,z=a[1]
  const dark=key==='log-bridge'
  k.slab(dark?'dark':'wood',a[0]-0.5,b[0]+0.5,z-w/2,z+w/2,y-0.2,y+LIP,key)
  if(dark)for(let x=a[0]-0.3;x<b[0]+0.4;x+=0.4)k.slab('wood',x,x+0.3,z-w/2+0.1,z+w/2-0.1,y+LIP,y+LIP+0.01)
  for(const x of [a[0]-0.45,b[0]+0.45]){
   const g=gmin([[x,z],[x,z-w/2],[x,z+w/2],[a[0]+0.3,z],[b[0]-0.3,z]])
   k.slab('stone',x-0.45,x+0.45,z-w/2-0.25,z+w/2+0.25,g-0.6,y-0.2)
  }
  for(const sg of [-1,1])railLoop(k,[[a[0]-1.4,z+sg*(w/2-0.06)],[b[0]+1.4,z+sg*(w/2-0.06)]],y,WALK.rail_h,key+'-rail')
 }
}

// ---------- glass corridor and airlock ----------
function tube(k:Kit,a:[number,number],b:[number,number],f:number,w:number,h:number,tag:string){
 const pts:V3[]=[[a[0],f,a[1]],[b[0],f,b[1]]]
 for(const sg of [-1,1]){
  const [p,q]=offsetLine(pts,sg*w/2)
  k.quad('glass',p,q,[q[0],f+h,q[2]],[p[0],f+h,p[2]])
  k.beam(null,p,q,0.16,h,h/2,tag)
  k.beam('metal',p,q,0.1,0.1,h)
  k.beam('metal',p,q,0.1,0.12,0.06)
  const n=Math.max(1,Math.round(lineLength(pts)/2.2))
  for(let i=0;i<=n;i++)k.post('metal',lerp(p[0],q[0],i/n),lerp(p[2],q[2],i/n),f,f+h,0.1)
 }
 k.beam('roof',[a[0],f+h+0.05,a[1]],[b[0],f+h+0.05,b[1]],w+0.3,0.1)
 k.beam('wood',[a[0],f,a[1]],[b[0],f,b[1]],w,0.1,LIP-0.05)
}
function corridors(k:Kit){
 const c=S.corridor,[a,b]=c.line as [number,number][]
 // the tube begins where the line has left the forecourt's planks
 const fx=(S.forecourt.rect as number[])[1],len=Math.hypot(b[0]-a[0],b[1]-a[1])
 const t0=Math.min(0.6,((fx-a[0])/(b[0]-a[0]))+0.9/len),t1=1-0.45/len
 tube(k,[lerp(a[0],b[0],t0),lerp(a[1],b[1],t0)],[lerp(a[0],b[0],t1),lerp(a[1],b[1],t1)],c.floor,c.width,c.height,'corridor')
 const l=S.airlock,[p,q]=l.line as [number,number][]
 tube(k,[p[0]+0.25,p[1]],[q[0]-0.3,q[1]],l.floor,l.width,l.height,'airlock')
}

// ---------- greenhouses: a 16-sided glass drum and a shallow dome ----------
const GH_N=16
function greenhouse(k:Kit,key:'ghA'|'ghB'){
 const s=S[key],[cx,cz,R]=s.circle as number[],f=s.floor as number,wallTop=f+s.wall,domeTop=f+s.top
 const Rv=R/Math.cos(Math.PI/GH_N)
 const vert=(i:number,r=Rv):[number,number]=>{const a=(i+0.5)*Math.PI*2/GH_N;return [cx+Math.cos(a)*r,cz+Math.sin(a)*r]}
 // doors: the facet whose middle is the door's point; the sill is the ground inside there
 const doors=new Map<number,number>()
 for(const d of Object.values(s.doors) as number[][]){
  const a=Math.atan2(d[1]-cz,d[0]-cx),j=((Math.round(a/(Math.PI*2/GH_N))-1)%GH_N+GH_N)%GH_N
  doors.set(j,height(cx+(d[0]-cx)*0.97,cz+(d[1]-cz)*0.97))
 }
 for(let j=0;j<GH_N;j++){
  const A=vert(j),B=vert(j+1),Ai=vert(j,Rv-0.4),Bi=vert(j+1,Rv-0.4)
  const g0=Math.min(height(Ai[0],Ai[1]),height(Bi[0],Bi[1]),height((Ai[0]+Bi[0])/2,(Ai[1]+Bi[1])/2),height(A[0],A[1]),height(B[0],B[1]))-0.3
  const len=Math.hypot(B[0]-A[0],B[1]-A[1])
  const at=(t:number,y:number):V3=>[lerp(A[0],B[0],t),y,lerp(A[1],B[1],t)]
  const pane=(t0:number,t1:number,y0:number,y1:number,collide:boolean)=>{
   if(y1-y0<0.02)return
   k.quad('glass',at(t0,y0),at(t1,y0),at(t1,y1),at(t0,y1))
   if(collide)k.beam(null,at(t0,(y0+y1)/2),at(t1,(y0+y1)/2),0.2,y1-y0,0,key+'-wall')
  }
  const sill=doors.get(j)
  if(sill===undefined)pane(0,1,g0,wallTop,true)
  else{
   const t0=0.5-DOOR_W/2/len,t1=0.5+DOOR_W/2/len,head=Math.min(sill+DOOR_H,wallTop-0.12)
   pane(0,t0,g0,wallTop,true);pane(t1,1,g0,wallTop,true);pane(t0,t1,head,wallTop,false)
   if(sill-g0>0.35)pane(t0,t1,g0,sill-0.02,false)
   for(const t of [t0,t1])k.post('metal',at(t,0)[0],at(t,0)[2],sill,head,0.1)
   k.beam('metal',at(t0,head),at(t1,head),0.1,0.1)
  }
  k.post('metal',A[0],A[1],g0,wallTop,0.18)
  k.beam('metal',[A[0],wallTop,A[1]],[B[0],wallTop,B[1]],0.16,0.16)
 }
 // the dome: 16 around, 4 up (y = wall + (top - wall) * sqrt(1 - (d/R)^2), as plan-map.py draws it)
 const F=[1,0.8,0.55,0.28,0]
 const ring=(i:number,m:number):V3=>{const [x,z]=vert(i,Rv*F[m]);return [x,wallTop+(domeTop-wallTop)*Math.sqrt(1-F[m]*F[m]),z]}
 for(let j=0;j<GH_N;j++){
  for(let m=0;m<4;m++){
   if(m<3)k.quad('glass',ring(j,m),ring(j+1,m),ring(j+1,m+1),ring(j,m+1))
   else k.tri('glass',ring(j,m),ring(j+1,m),ring(j,4))
   if(j%2===0)k.beam('metal',ring(j,m),ring(j,m+1),0.1,0.1)
  }
 }
}

/** greenhouse B: the rock cliff of the shelf, the canopy walkway and the ramp down along the wall */
function ghBInside(k:Kit){
 const s=S.ghB,[cx,cz,R]=s.circle as number[],f=s.floor as number,cliff=s.cliff as number[][]
 const shelf=height(cx-R+2,cz)                                   // the rock shelf's top (the ground there)
 // The ground's mesh cannot hold a 3 m step (its cells are 0.5 m: the step becomes a slope that reaches into the floor).
 // The rock face therefore stands CLIFF_FRONT in front of the written line and hides that slope; its top is the shelf's.
 const TH=CLIFF_FRONT+0.25
 const face=(a:number[],b:number[])=>{
  const y0=f-0.4,y1=shelf+0.01
  k.beam('rock',[a[0],(y0+y1)/2,a[1]],[b[0],(y0+y1)/2,b[1]],TH,y1-y0,0,'ghB-cliff')
 }
 const back=(p:number[],d:number)=>{const l=Math.hypot(p[0]-cx,p[1]-cz);return [cx+(p[0]-cx)*(l+d)/l,cz+(p[1]-cz)*(l+d)/l]}
 const line=cliff.map(p=>back(p,0.25-TH/2))
 for(let i=0;i<line.length-1;i++)face(line[i],line[i+1])
 // the two ends of the shelf run straight out to the glass
 for(const end of [cliff[0],cliff[cliff.length-1]]){
  const l=Math.hypot(end[0]-cx,end[1]-cz),ux=(end[0]-cx)/l,uz=(end[1]-cz)/l
  // sgn: towards the shelf's side of the edge (the west)
  const sgn=-uz>0?-1:1,o=[-uz*sgn*(0.25-TH/2),ux*sgn*(0.25-TH/2)]
  face([cx+ux*(l-CLIFF_FRONT)+o[0],cz+uz*(l-CLIFF_FRONT)+o[1]],[cx+ux*(R+0.2)+o[0],cz+uz*(R+0.2)+o[1]])
 }
 // canopy walkway: level with the shelf, 2 cm of planks over the rock, sticking out past the cliff on brackets
 const c=S.canopy,cy=(c.deck as number)+LIP,cw=c.width as number
 const cpts=(c.line as number[][]).map(p=>[p[0],cy,p[1]] as V3)
 cpts[0]=[cpts[0][0]+0.35,cy,cpts[0][2]]
 k.ribbon('wood',cpts,cw,0.14,{kind:'box',tag:'canopy'})
 const sp=S.spiral,sw=sp.width as number,sdir=(sp.line3d as V3[])[1]
 for(const sg of [-1,1]){
  // the canopy's rail runs on along the ramp's (one line, mitred where they meet)
  const cl=offsetLine([...cpts,sdir],sg*(cw/2-0.06)).slice(0,cpts.length)
  k.rail(cutLine(cl,0.6,1e9),c.rail,'canopy-rail')
 }
 for(const p of [cpts[1],cpts[2]]){
  const l=Math.hypot(p[0]-cx,p[2]-cz),x=cx+(p[0]-cx)*(l-1.0)/l,z=cz+(p[2]-cz)*(l-1.0)/l
  k.post('dark',x,z,height(x,z)-0.3,cy-0.14,0.22)
 }
 // the ramp down: a deck on posts, 1 m inside the glass
 const spts=spiralLine()
 k.ribbon('wood',spts,sw,DECK_T,{kind:'tri',tag:'spiral'},{sub:1.6})
 // rails while the deck is more than 0.25 m above the floor (the last stretch is open: the floor path turns back there)
 const railed=spts.filter(p=>p[1]-f>0.25)
 for(const sg of [-1,1]){
  const line=offsetLine([cpts[cpts.length-2],...spts],sg*(sw/2-0.06)).slice(1,railed.length+1)
  k.rail(line,sp.rail,'spiral-rail')
 }
 for(let i=1;i<spts.length-1;i++){
  const p=spts[i]
  for(const sg of [-1,1]){
   const l=Math.hypot(p[0]-cx,p[2]-cz),x=cx+(p[0]-cx)*(l+sg*(sw/2-0.15))/l,z=cz+(p[2]-cz)*(l+sg*(sw/2-0.15))/l
   if(p[1]-DECK_T-height(x,z)>0.3)k.post('dark',x,z,height(x,z)-0.3,p[1]-DECK_T,0.16)
  }
 }
}
/**
 * The ramp's line. As written its first stretch already descends while it is still over the rock shelf (the shelf's
 * south edge is 2.7 m on, where the line would be 0.18 m under the rock): here it stays level with the shelf to just
 * past the edge and the rock face, and then runs straight down to the line's 6th point, from where it is as written.
 */
export function spiralLine():V3[]{
 const src=S.spiral.line3d as V3[],[cx,cz]=S.ghB.circle as number[],total=lineLength(src)
 const at=(d:number)=>cutLine(src,d,d+0.01)[0]
 let edge=-1
 for(let d=0;d<8;d+=0.05){
  const [x,,z]=at(d)
  if(height(x+(x-cx)*0.08,z+(z-cz)*0.08)<src[0][1]-0.5&&height(x-(x-cx)*0.08,z-(z-cz)*0.08)<src[0][1]-0.5){edge=d;break}
 }
 if(edge<0)return src
 const level=edge+CLIFF_FRONT+0.15,top=src[0][1]+LIP,JOIN=5       // level to here, then straight to the line's 6th point
 const dist=[0]
 for(let i=1;i<src.length;i++)dist.push(dist[i-1]+Math.hypot(src[i][0]-src[i-1][0],src[i][2]-src[i-1][2]))
 const out:V3[]=[[src[0][0],top,src[0][2]]]
 let placed=false
 for(let i=1;i<src.length;i++){
  if(!placed&&dist[i]>level){const p=at(level);out.push([p[0],top,p[2]]);placed=true}
  if(Math.abs(dist[i]-level)<0.3)continue
  const y=dist[i]<level?top:i<JOIN?lerp(top,src[JOIN][1],(dist[i]-level)/(dist[JOIN]-level)):src[i][1]
  out.push([src[i][0],y,src[i][2]])
 }
 void total
 return out
}

// ---------- the causeway between the two African waters ----------
function causeway(k:Kit){
 const s=S.causeway,[a,b]=s.line as number[][],hw=(s.width as number)/2,x=a[0],h=s.rail as number
 const zS=a[1]-0.5,zN=b[1]+0.9,[wz0,wz1]=s.widen.z as number[],xe=x+hw+s.widen.east_by,y=(z:number,xx:number)=>height(xx,z)
 const line=(pts:[number,number][])=>k.rail(pts.map(p=>[p[0],y(p[1],x),p[1]] as V3),h,'causeway-rail')
 line([[x-hw,zS],[x-hw,zN]])
 line([[x+hw,zS],[x+hw,wz1],[xe,wz1],[xe,wz0],[x+hw,wz0],[x+hw,zN]])
 // the culvert under the bank: a stone headwall on each side and the pipe's mouth
 const [qx,qz]=s.culvert as number[]
 for(const sg of [-1,1]){
  const hx=qx+sg*(hw+0.75)
  k.slab('stone',hx-0.15,hx+0.15,qz-0.9,qz+0.9,-0.9,-0.02)
  k.slab('dark',hx-0.17,hx+0.17,qz-0.35,qz+0.35,-0.75,-0.2)
 }
}

// ---------- reed screens ----------
function screens(k:Kit){
 for(const key of ['reed-approach','reed-boardwalk','reed-west']){
  const s=S[key],H=s.height as number,holes=(s.peepholes??[]) as number[][]
  for(const line of s.lines as number[][][]){
   for(let i=0;i<line.length-1;i++){
    const a=line[i],b=line[i+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]),n=Math.max(1,Math.round(len/3))
    const at=(t:number):[number,number]=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t)]
    const samples=Array.from({length:n*2+1},(_,q)=>at(q/(n*2)))
    const g0=gmin(samples),g1=gmax(samples)
    // one level top per stretch: the height above the ground (or mud) at its middle
    const top=height(...at(0.5))+H
    const open=holes.filter(h=>Math.abs((h[0]-a[0])*(b[1]-a[1])-(h[1]-a[1])*(b[0]-a[0]))/len<0.3)
     .map(h=>{
      const d=((h[0]-a[0])*(b[0]-a[0])+(h[1]-a[1])*(b[1]-a[1]))/len
      const deck=nearestY(S.boardwalk.line3d as V3[],h[0],h[1])
      return {from:d-0.2,to:d+0.2,sill:deck+1.3-(g0-0.4),head:deck+1.6-(g0-0.4),pass:false}
     })
    wall(k,'reed',a as [number,number],b as [number,number],g0-0.4,Math.max(top,g1+H-0.3),0.12,key,open)
    for(let q=0;q<=n;q++){const p=at(q/n);k.post('dark',p[0],p[1],g0-0.4,top+0.08,0.1)}
   }
  }
 }
}
function nearestY(pts:V3[],x:number,z:number){
 let best=1e9,y=0
 for(let i=0;i<pts.length-1;i++){
  const a=pts[i],b=pts[i+1],dx=b[0]-a[0],dz=b[2]-a[2],l2=dx*dx+dz*dz
  const t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[2])*dz)/l2)),d=Math.hypot(x-a[0]-dx*t,z-a[2]-dz*t)
  if(d<best){best=d;y=a[1]+(b[1]-a[1])*t}
 }
 return y
}

// ---------- the lake's edge: low rocks and posts, 1 m off the shore ----------
function lakeEdge(k:Kit){
 const s=S['lake-edge'],H=s.height as number
 let n=0
 for(const line of s.lines as number[][][]){
  for(let i=0;i<line.length-1;i++){
   const a=line[i],b=line[i+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]),m=Math.max(1,Math.round(len/1.3))
   const pts:[number,number][]=Array.from({length:m+1},(_,q)=>[lerp(a[0],b[0],q/m),lerp(a[1],b[1],q/m)])
   const g0=gmin(pts),g1=gmax(pts)
   k.beam(null,[a[0],(g0-0.5+g1+H)/2,a[1]],[b[0],(g0-0.5+g1+H)/2,b[1]],0.4,g1+H-g0+0.5,0,'lake-edge')
   for(let q=i===0?0:1;q<=m;q++){
    const [x,z]=pts[q],g=height(x,z)
    if(n++%2===0)k.cyl('dark',x,z,g-0.3,g+H,0.09,6)
    else{
     const r=0.35+0.2*Math.abs(Math.sin(n*12.9898)),hh=0.45+0.3*Math.abs(Math.sin(n*78.233))
     k.box('rock',[x,g+hh/2-0.15,z],[r*2,hh+0.3,r*1.5],n*1.7)
    }
   }
  }
 }
}

// ---------- benches ----------
function benches(k:Kit){
 const yawOf:Record<string,number>={north:0,west:Math.PI/2,'west-northwest':Math.PI/2-Math.PI/8,south:Math.PI,east:-Math.PI/2}
 const items=S.benches.items as {at:number[];faces:string}[]
 items.slice(0,3).forEach(b=>{
  // yaw turns the sitter's front from north (-z) towards west; the back board is behind
  const yaw=yawOf[b.faces]??0,[x,z]=b.at,g=height(x,z),c=Math.cos(yaw),s=Math.sin(yaw)
  const loc=(lx:number,lz:number):[number,number]=>[x+c*lx+s*lz,z-s*lx+c*lz]
  k.box('wood',[x,g+0.42,z],[1.7,0.07,0.42],yaw,'bench')
  const bk=loc(0,0.24)
  k.box('wood',[bk[0],g+0.72,bk[1]],[1.7,0.3,0.06],yaw)
  for(const lx of [-0.7,0.7]){const p=loc(lx,0.05);k.box('dark',[p[0],g+0.2,p[1]],[0.08,0.42,0.4],yaw)}
 })
}

// ---------- rails and stone walls by the rule (walk.rail_if_drop) ----------
function segDist(x:number,z:number,a:V3,b:V3){
 const dx=b[0]-a[0],dz=b[2]-a[2],l2=dx*dx+dz*dz
 const t=l2?Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[2])*dz)/l2)):0
 return Math.hypot(x-a[0]-dx*t,z-a[2]-dz*t)
}
function inRect(x:number,z:number,r:number[],m:number){return x>r[0]-m&&x<r[1]+m&&z>r[2]-m&&z<r[3]+m}
/** places with their own rails or walls, where the rule does not apply */
function builtOver(x:number,z:number){
 for(const key of ['center','forecourt','landing','plaza','overlook','tower','hide','flamingo-bay'])if(inRect(x,z,S[key].rect,0.3))return true
 for(const key of ['ghA','ghB']){const [cx,cz,R]=S[key].circle as number[];if(Math.hypot(x-cx,z-cz)<R+0.6)return true}
 for(const key of ['outlet-bridge','log-bridge']){
  const [a,b]=S[key].line as number[][]
  if(x>a[0]-1.4&&x<b[0]+1.4&&Math.abs(z-a[1])<S[key].width/2+1)return true
 }
 return false
}
const SIDE=(ux:number,uz:number,sg:number)=>{
 const nx=-uz*sg,nz=ux*sg
 return Math.abs(nx)>Math.abs(nz)?(nx>0?'east':'west'):(nz>0?'south':'north')
}
function pathRails(k:Kit):RailRun[]{
 const runs:RailRun[]=[],drop=WALK.rail_if_drop,STEP=0.5,SH=0.5
 for(const p of PATHS){
  if(RAISED.includes(p.key)||INDOOR.includes(p.key)||p.key==='africa')continue
  const hw=p.width/2
  for(let i=0;i<p.points.length-1;i++){
   const a=p.points[i],b=p.points[i+1],len=Math.hypot(b[0]-a[0],b[2]-a[2]),ux=(b[0]-a[0])/len,uz=(b[2]-a[2])/len
   for(const sg of [-1,1]){
    const nx=-uz*sg,nz=ux*sg,n=Math.max(1,Math.round(len/STEP))
    // the difference at each sample: the ground before the path was levelled, at the shoulder's edge; the ground
    // as built 1.5 m further out must agree (so another path, a floor or a pad next to this one does not count)
    const diff:number[]=[]
    for(let q=0;q<=n;q++){
     const t=q/n,x=a[0]+(b[0]-a[0])*t,z=a[2]+(b[2]-a[2])*t,y=a[1]+(b[1]-a[1])*t
     const ex=x+nx*(hw+SH),ez=z+nz*(hw+SH),fx=x+nx*(hw+SH+1.5),fz=z+nz*(hw+SH+1.5)
     let d=0
     const d0=heightBase(ex,ez)-y,d1=height(fx,fz)-y
     if(d0<-drop&&d1<-drop)d=Math.max(d0,d1)
     if(d0>drop&&d1>drop)d=Math.min(d0,d1)
     if(d&&(builtOver(ex,ez)||builtOver(x,z)))d=0
     if(d)for(const o of PATHS){
      if(o===p)continue
      for(let j=0;j<o.points.length-1;j++)if(segDist(x+nx*(hw+0.2),z+nz*(hw+0.2),o.points[j],o.points[j+1])<o.width/2+0.3)d=0
     }
     diff.push(d)
    }
    let q=0
    while(q<=n){
     if(!diff[q]){q++;continue}
     const sign=Math.sign(diff[q])
     let e=q,max=0
     while(e<=n&&Math.sign(diff[e])===sign){max=Math.max(max,Math.abs(diff[e]));e++}
     const t0=Math.max(0,(q-0.5)/n),t1=Math.min(1,(e-0.5)/n)
     q=e
     if((t1-t0)*len<0.9)continue
     const at=(t:number,off:number,lift=0):V3=>[a[0]+(b[0]-a[0])*t+nx*off,a[1]+(b[1]-a[1])*t+lift,a[2]+(b[2]-a[2])*t+nz*off]
     const kind=sign<0?'rail':'wall'
     if(kind==='rail')k.rail([at(t0,hw+0.15),at(t1,hw+0.15)],WALK.rail_h,'path-rail')
     else{
      const hgt=Math.min(1.6,Math.max(0.5,max*0.8))+0.25
      k.beam('stone',at(t0,hw+SH+0.2),at(t1,hw+SH+0.2),0.35,hgt,hgt/2-0.25)
     }
     const f=at(t0,hw),g=at(t1,hw)
     runs.push({path:p.key,side:SIDE(ux,uz,sg),kind,from:[f[0],f[2]],to:[g[0],g[2]],length:(t1-t0)*len,max})
    }
   }
  }
 }
 // the standing place at the end of the kingfisher spur (3 x 2 m): rails towards the water (west) and at its north end
 const e=P['river-spur'].points[1]
 k.rail([[e[0]-1,e[1],e[2]+1.5],[e[0]-1,e[1],e[2]-1.5],[e[0]+1,e[1],e[2]-1.5]].map(p=>[p[0],height(p[0],p[2]),p[2]] as V3),WALK.rail_h,'spur-rail')
 return runs
}

// ---------- the park's outer bound: unseen walls 3 m above the ground, closing what the lake's edge leaves open ----------
export const BOUNDARY:[number,number][][]=(()=>{
 const le=S['lake-edge'].lines as [number,number][][],pl=S.plaza.rect as number[]
 return [
  // west, south, east, and back along the north-east shore to the plaza's north-east corner
  [le[0][0],[-30,-36.5],[-40,-34.5],[-58,-33.5],[-58,52],[78,52],[78,-44],[63.5,-44],[63.5,-36],[60.2,-27.4],[54,-26.9],[47.6,-30.6],[45.4,-37.2],[pl[1],pl[2]]],
  // the river's mouth, between the two rows of rocks
  [le[0][le[0].length-1],le[1][0]],
  // from the east row's end to the plaza's north-west corner
  [le[1][le[1].length-1],[pl[0],pl[2]]],
 ]
})()
function boundary(k:Kit){
 for(const line of BOUNDARY)for(let i=0;i<line.length-1;i++){
  const a=line[i],b=line[i+1],len=Math.hypot(b[0]-a[0],b[1]-a[1]),n=Math.max(1,Math.ceil(len/2))
  const g=Array.from({length:n+1},(_,q)=>[lerp(a[0],b[0],q/n),lerp(a[1],b[1],q/n)] as [number,number])
  const y0=gmin(g)-1,y1=gmax(g)+3
  k.beam(null,[a[0],(y0+y1)/2,a[1]],[b[0],(y0+y1)/2,b[1]],0.3,y1-y0,0,'boundary')
 }
}

// ---------- grades ----------
function grades():Grade[]{
 return [...PATHS,{key:'spiral(built)',width:2,points:spiralLine()}].map(p=>{
  let len=0,steep=0,where=''
  for(let i=0;i<p.points.length-1;i++){
   const a=p.points[i],b=p.points[i+1],l=Math.hypot(b[0]-a[0],b[2]-a[2]),g=Math.abs(b[1]-a[1])/l
   len+=l
   if(g>steep){steep=g;where=`(${a[0].toFixed(1)},${a[2].toFixed(1)})→(${b[0].toFixed(1)},${b[2].toFixed(1)})`}
  }
  return {path:p.key,length:len,steepest:steep,where}
 })
}
