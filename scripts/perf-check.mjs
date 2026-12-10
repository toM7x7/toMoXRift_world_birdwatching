// The lightness check (design/experience-v2.md §7): from the places people stand, what one frame costs.
// node scripts/perf-check.mjs [--only none] [--settle 8] [--nocull] [--cull-check] [--budget 0.8]
//  Loads the world (all the birds unless --only), then for each view: draw calls and triangles of one frame (three's
//  renderer.info, the shadow pass included), and the mean frame time over 3 s on this PC's GPU (only to compare runs:
//  a Quest is 3-5 times slower). Also the download: the size of every file the page fetched. Needs the dev server on
//  5366. Writes output/perf-check.json.
import {chromium} from 'playwright'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

const args=process.argv.slice(2)
const opt=(k,d)=>{const i=args.indexOf('--'+k);return i>=0?args[i+1]:d}
const only=opt('only'),settle=Number(opt('settle',8))
const VIEWS=[
 ['entrance',[0,6.6,46,0,3,0]],
 ['window',[0,4.6,6.8,0,0,-40]],
 ['tower',[-17.8,5.25,-33,-10,-0.4,-46]],
 ['plaza',[38,1.9,-31,10,-0.4,-46]],
 ['ghA',[20,4.6,15,36,4,12]],
 ['ghB',[50.5,4.6,18,62,1,12]],
]
const exe=join(process.env.LOCALAPPDATA??'','ms-playwright','chromium-1243','chrome-win64','chrome.exe')
const browser=await chromium.launch({executablePath:exe,args:['--use-angle=d3d11','--ignore-gpu-blocklist','--enable-gpu','--mute-audio']})
const page=await browser.newPage({viewport:{width:1280,height:720}})
const errors=[],bytes=new Map()
page.on('pageerror',e=>errors.push(String(e)))
page.on('response',async r=>{
 try{const b=await r.body();bytes.set(r.url(),b.length)}catch{}
})
await page.addInitScript(()=>{
 const Real=window.WebSocket
 window.WebSocket=function(url,proto){
  if(String(url).includes(':5366'))return {readyState:0,addEventListener(){},removeEventListener(){},send(){},close(){}}
  return new Real(url,proto)
 }
})
const budget=opt('budget')
await page.goto(`http://127.0.0.1:5366/?cam=${VIEWS[0][1].join(',')}${only?'&only='+only:''}${args.includes('--nocull')?'&cull=0':''}${budget?'&budget='+budget:''}`,{waitUntil:'load'})
await page.waitForFunction(()=>window.__birdWatching?.render,null,{timeout:60000})
await page.waitForTimeout(settle*1000)
const rows=[]
for(const [name,cam] of VIEWS){
 await page.evaluate(c=>window.__birdWatching.cam(c),cam)
 await page.waitForTimeout(1200)
 const r=await page.evaluate(()=>new Promise(done=>{
  window.__birdWatching.updates(true)
  const t0=performance.now();let n=0
  const step=()=>{n++;if(performance.now()-t0<3000)requestAnimationFrame(step);else done({ms:(performance.now()-t0)/n,...window.__birdWatching.render(),...window.__birdWatching.updates()})}
  requestAnimationFrame(step)
 }))
 const split=await page.evaluate(()=>window.__birdWatching.split())
 if(args.includes('--cull-check')){
  const checks=[]
  for(let k=0;k<8;k++){checks.push(await page.evaluate(()=>window.__birdWatching.cullCheck()));await page.waitForTimeout(400)}
  console.log(`cull check ${name}: diff ${checks.map(c=>c.diff).join(' ')} (bodies ${checks[0].bodies}, culled ${checks.map(c=>c.culled).join(' ')})`)
 }
 rows.push({view:name,split,calls:r.calls,triangles:r.triangles,frameMs:+r.ms.toFixed(2),programs:r.programs,
  updateMs:+r.msPerFrame.toFixed(2),updates:+r.updatesPerFrame.toFixed(1),drawn:r.drawn,outOfSight:r.outOfSight,deferred:r.deferred,top:r.top})
}
const exhibits=await page.evaluate(()=>window.__birdWatching.exhibits().length)
const ready=await page.evaluate(()=>window.__birdWatching.updates().prepared)
const costs=await page.evaluate(()=>window.__birdWatching.costs?.()??[])
await browser.close()
const files=[...bytes.entries()].map(([u,b])=>({file:new URL(u).pathname,bytes:b})).sort((a,b)=>b.bytes-a.bytes)
const total=files.reduce((s,f)=>s+f.bytes,0)
mkdirSync(join(import.meta.dirname,'..','output'),{recursive:true})
writeFileSync(join(import.meta.dirname,'..','output','perf-check.json'),JSON.stringify({rows,exhibits,costs,total,files},null,1))
for(const r of rows)console.log(`${r.view.padEnd(9)} calls ${String(r.calls).padStart(4)}  triangles ${String(r.triangles).padStart(8)}  frame ${r.frameMs} ms  birds' update ${r.updateMs} ms (${r.updates}/frame, ${r.drawn} drawn, ${r.outOfSight} out of sight, ${r.deferred} waited)  programs ${r.programs}  ${JSON.stringify(r.top)}`)
console.log('main pass by part (triangles / calls):')
const parts=[...new Set(rows.flatMap(r=>Object.keys(r.split??{})))]
console.log('  '+'part'.padEnd(24)+rows.map(r=>r.view.padStart(16)).join(''))
for(const p of parts)console.log('  '+p.padEnd(24)+rows.map(r=>{const v=r.split?.[p];return (v?`${(v.triangles/1000).toFixed(0)}k/${v.calls}`:'-').padStart(16)}).join(''))
console.log('per exhibit (triangles, meshes, shadow casters, update ms):')
for(const c of costs)console.log(`  ${c.key.padEnd(26)} ${String(c.triangles).padStart(7)}  ${String(c.meshes).padStart(4)}  ${String(c.casters).padStart(4)}  ${c.updateMs}`)
console.log(`  sum: ${costs.reduce((s,c)=>s+c.triangles,0)} triangles, ${costs.reduce((s,c)=>s+c.updateMs,0).toFixed(2)} ms of update per frame`)
console.log('prepared (s after load):',JSON.stringify(ready))
console.log(`exhibits ${exhibits}; fetched ${(total/1e6).toFixed(1)} MB (dev, unminified); biggest:`)
for(const f of files.slice(0,8))console.log(`  ${(f.bytes/1e6).toFixed(2)} MB  ${f.file}`)
console.log(`errors ${errors.length}${errors.length?'\n'+errors.slice(0,5).join('\n'):''}`)
