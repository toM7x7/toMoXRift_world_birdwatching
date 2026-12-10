// Where the main thread's time goes, from one place (design/experience-v2.md §7, the birds' update budget).
// node scripts/cpu-profile.mjs [--view ghA | --cam x,y,z,tx,ty,tz] [--only key,key] [--ms 6000] [--top 25] [--settle 8] [--time t]
//  Loads the world (dev page, the camera pinned there), waits, then records Chrome's sampling profiler for --ms and
//  prints the self time per source file and the functions with the most self time (file:line), as a share of the
//  recording and as ms per frame. Same views as perf-check.mjs. Needs the dev server on 5366.
import {chromium} from 'playwright'
import {join} from 'node:path'

const args=process.argv.slice(2)
const opt=(k,d)=>{const i=args.indexOf('--'+k);return i>=0?args[i+1]:d}
const VIEWS={
 entrance:[0,6.6,46,0,3,0],
 window:[0,4.6,6.8,0,0,-40],
 tower:[-17.8,5.25,-33,-10,-0.4,-46],
 plaza:[38,1.9,-31,10,-0.4,-46],
 ghA:[20,4.6,15,36,4,12],
 ghB:[50.5,4.6,18,62,1,12],
}
const cam=opt('cam')??VIEWS[opt('view','ghA')].join(',')
const only=opt('only'),ms=Number(opt('ms',6000)),top=Number(opt('top',25)),settle=Number(opt('settle',8)),time=opt('time')
const exe=join(process.env.LOCALAPPDATA??'','ms-playwright','chromium-1243','chrome-win64','chrome.exe')
const browser=await chromium.launch({executablePath:exe,args:['--use-angle=d3d11','--ignore-gpu-blocklist','--enable-gpu','--mute-audio']})
const page=await browser.newPage({viewport:{width:1280,height:720}})
await page.addInitScript(()=>{
 const Real=window.WebSocket
 window.WebSocket=function(url,proto){
  if(String(url).includes(':5366'))return {readyState:0,addEventListener(){},removeEventListener(){},send(){},close(){}}
  return new Real(url,proto)
 }
})
await page.goto(`http://127.0.0.1:5366/?cam=${cam}${only?'&only='+only:''}`,{waitUntil:'load'})
await page.waitForFunction(()=>window.__birdWatching?.render,null,{timeout:60000})
await page.waitForTimeout(settle*1000)
// --time t: move the world clock there first (a late clock costs the kit more), and let the jump settle
if(time){await page.evaluate(t=>window.__birdWatching.time(Number(t)),time);await page.waitForTimeout(3000)}
const cdp=await page.context().newCDPSession(page)
await cdp.send('Profiler.enable')
await cdp.send('Profiler.setSamplingInterval',{interval:100})
const f0=await page.evaluate(()=>window.__birdWatching.updates(true)&&0)
await cdp.send('Profiler.start')
await page.waitForTimeout(ms)
const {profile}=await cdp.send('Profiler.stop')
const u=await page.evaluate(()=>window.__birdWatching.updates())
await browser.close()

// self time of each node: its samples; a sample's time is the gap to the next one
const self=new Map(profile.nodes.map(n=>[n.id,0]))
for(let i=0;i<profile.samples.length;i++)self.set(profile.samples[i],self.get(profile.samples[i])+(profile.timeDeltas[i+1]??0)/1000)
const total=[...self.values()].reduce((a,b)=>a+b,0)
const frames=Math.max(1,Math.round(ms/16.67))
const byFile=new Map(),byFn=new Map()
for(const n of profile.nodes){
 const t=self.get(n.id)
 if(!t)continue
 const c=n.callFrame
 const file=(c.url.split('/').pop()||'('+c.functionName+')').replace(/\?.*$/,'')
 const fn=(c.functionName||'(anonymous)')+' '+file+(c.url?':'+(c.lineNumber+1):'')
 byFile.set(file,(byFile.get(file)??0)+t)
 byFn.set(fn,(byFn.get(fn)??0)+t)
}
const line=(k,t)=>`  ${(t/total*100).toFixed(1).padStart(5)}%  ${(t/frames).toFixed(3).padStart(6)} ms/frame  ${k}`
console.log(`view ${cam}${only?' only '+only:''}: ${ms} ms recorded, ${total.toFixed(0)} ms sampled; birds' update ${u.msPerFrame.toFixed(2)} ms/frame (${u.drawn} drawn)`)
console.log('self time by file:')
for(const [k,t] of [...byFile].sort((a,b)=>b[1]-a[1]).slice(0,15))console.log(line(k,t))
console.log('functions with the most self time:')
for(const [k,t] of [...byFn].sort((a,b)=>b[1]-a[1]).slice(0,top))console.log(line(k,t))
void f0
