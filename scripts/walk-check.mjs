// Walk every path of layout-v3.json in the dev world and compare what the colliders give with the design.
// node scripts/walk-check.mjs [--step 0.5] [--tol 0.06]
//  For each path, every `step` metres along it: the floor under the path's centre line (a ray straight down from
//  1.0 m above the design height, through window.__birdWatching.ray), against the design height (the path's points
//  give y; linear between them). Reports per path: length, the walking time at 4 m/s (the design's pace), the steepest
//  grade between samples, the largest step, and every sample whose floor is off by more than `tol` (missing floor, a
//  hump, a hole). Writes output/walk-check.json. Needs the dev server on 5366.
import {chromium} from 'playwright'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

const args=process.argv.slice(2)
const opt=(k,d)=>{const i=args.indexOf('--'+k);return i>=0?Number(args[i+1]):d}
const STEP=opt('step',0.5),TOL=opt('tol',0.06),PACE=4
const root=join(import.meta.dirname,'..')
const layout=JSON.parse(readFileSync(join(root,'design','layout-v3.json'),'utf8'))

/** the samples along one path: [x, z, design y, distance from its start] */
function samples(points){
 const out=[];let along=0
 for(let i=0;i<points.length-1;i++){
  const [ax,ay,az]=points[i],[bx,by,bz]=points[i+1]
  const L=Math.hypot(bx-ax,bz-az),n=Math.max(1,Math.ceil(L/STEP))
  for(let k=i?1:0;k<=n;k++){
   const t=k/n
   out.push([ax+(bx-ax)*t,az+(bz-az)*t,ay+(by-ay)*t,along+L*t])
  }
  along+=L
 }
 return out
}

const exe=join(process.env.LOCALAPPDATA??'','ms-playwright','chromium-1243','chrome-win64','chrome.exe')
const browser=await chromium.launch({executablePath:exe,args:['--use-angle=d3d11','--ignore-gpu-blocklist','--enable-gpu','--mute-audio']})
const page=await browser.newPage({viewport:{width:640,height:360}})
const errors=[]
page.on('pageerror',e=>errors.push(String(e)))
await page.addInitScript(()=>{
 const Real=window.WebSocket
 window.WebSocket=function(url,proto){
  if(String(url).includes(':5366'))return {readyState:0,addEventListener(){},removeEventListener(){},send(){},close(){}}
  return new Real(url,proto)
 }
})
await page.goto('http://127.0.0.1:5366/?only=none&cam=0,60,0,0,0,-1',{waitUntil:'load'})
await page.waitForFunction(()=>window.__birdWatching?.ray,null,{timeout:60000})
await page.waitForTimeout(4000)

const report=[]
for(const p of layout.paths){
 // the dev page's player stands at the spawn: its own capsule is not part of the park
 const s=samples(p.points).filter(([x,z])=>Math.hypot(x-layout.spawn.at[0],z-layout.spawn.at[1])>0.8)
 const probe=await page.evaluate(list=>list.map(([x,z,y])=>{
  const h=window.__birdWatching.ray(x,z,y+1.0)
  return [h,h==null?null:window.__birdWatching.headroom(x,z,h)]
 }),s)
 const hits=probe.map(p=>p[0])
 const low=[]
 for(let i=0;i<s.length;i++)if(probe[i][1]!=null&&probe[i][1]<2.1)low.push({x:+s[i][0].toFixed(2),z:+s[i][1].toFixed(2),headroom:+probe[i][1].toFixed(2)})
 let maxGrade=0,maxStep=0,stepAt=null
 const steps=[]
 const off=[]
 for(let i=0;i<s.length;i++){
  const [x,z,y,d]=s[i],h=hits[i]
  if(h==null||Math.abs(h-y)>TOL)off.push({x:+x.toFixed(2),z:+z.toFixed(2),design:+y.toFixed(2),floor:h==null?null:+h.toFixed(3),at:+d.toFixed(1)})
  if(i&&h!=null&&hits[i-1]!=null){
   const run=d-s[i-1][3],rise=Math.abs(h-hits[i-1])
   if(rise>maxStep){maxStep=rise;stepAt={x:+x.toFixed(2),z:+z.toFixed(2),at:+d.toFixed(1),from:+hits[i-1].toFixed(3),to:+h.toFixed(3)}}
   // a step, not the slope: steeper than 1:8 between two samples (a 1:10 grade rises 5 cm in 0.5 m)
   if(run>0.01&&rise/run>1/8)steps.push({x:+x.toFixed(1),z:+z.toFixed(1),rise:+rise.toFixed(3)})
   if(run>0.01)maxGrade=Math.max(maxGrade,rise/run)
  }
 }
 const length=s.at(-1)[3]
 report.push({key:p.key,name:p.name,loop:p.loop,length:+length.toFixed(1),seconds:+(length/PACE).toFixed(1),
  steepest:maxGrade?'1:'+(1/maxGrade).toFixed(1):'flat',maxStep:+maxStep.toFixed(3),samples:s.length,off:off.length,offAt:off.slice(0,40),
  lowHeadroom:low.length,lowAt:low.slice(0,4),stepAt,over3cm:steps})
}
const render=await page.evaluate(()=>window.__birdWatching.render?.())
await browser.close()
mkdirSync(join(root,'output'),{recursive:true})
writeFileSync(join(root,'output','walk-check.json'),JSON.stringify(report,null,1))
const loops={}
for(const r of report){loops[r.loop]??={length:0,seconds:0};loops[r.loop].length+=r.length;loops[r.loop].seconds+=r.seconds}
for(const r of report)console.log(`${r.key.padEnd(12)} ${String(r.length).padStart(6)} m ${String(r.seconds).padStart(5)} s  steepest ${r.steepest.padEnd(7)} step ${r.maxStep.toFixed(3)}  off ${r.off}/${r.samples}${r.off?'  e.g. '+JSON.stringify(r.offAt[0]):''}${r.lowHeadroom?'  low headroom '+r.lowHeadroom+' e.g. '+JSON.stringify(r.lowAt[0]):''}${r.over3cm.length?'\n    steeper than 1:8: '+JSON.stringify(r.over3cm):''}`)
console.log('render (overhead view, no birds):',JSON.stringify(render))
for(const [k,v] of Object.entries(loops))console.log(`loop ${k}: ${v.length.toFixed(1)} m, ${v.seconds.toFixed(0)} s at ${PACE} m/s`)
console.log(`errors ${errors.length}${errors.length?'\n'+errors.slice(0,5).join('\n'):''}`)
