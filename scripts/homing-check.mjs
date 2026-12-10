// The wetland birds after joining at several times of the hour (the homing replay), to compare before/after a change:
//  node scripts/homing-check.mjs output/homing-before.json ... then the same after, and compare sorted by exhibit key
import {chromium} from 'playwright'
import {join} from 'node:path'
import {writeFileSync} from 'node:fs'
const exe=join(process.env.LOCALAPPDATA??'','ms-playwright','chromium-1243','chrome-win64','chrome.exe')
const browser=await chromium.launch({executablePath:exe,args:['--use-angle=d3d11','--mute-audio']})
const out={}
for(const at of [5,15,31.7,58.3]){
 const page=await browser.newPage({viewport:{width:320,height:180}})
 await page.goto(`http://127.0.0.1:5366/?at=${at}&speed=0&cam=0,4.6,6.8,0,0,-40`,{waitUntil:'load'})
 await page.waitForFunction(()=>window.__birdWatching?.exhibits?.().filter(e=>e.key.startsWith('wade-')).length>=6,null,{timeout:180000})
 await page.waitForTimeout(2500)
 const t0=Date.now()
 const read=()=>page.evaluate(()=>window.__birdWatching.exhibits().filter(e=>e.key.startsWith('wade-')).map(e=>[e.key,e.state.birds.map(b=>[b.id,b.action,b.where,b.x,b.y,b.z,b.homed])]))
 out[at]=await read()
 // a step back of 6 s, then forward again by 40 s
 await page.evaluate(()=>window.__birdWatching.time(window.__birdWatching.time()-6))
 await page.waitForTimeout(1500)
 out[at+'-back']=await read()
 await page.evaluate(()=>window.__birdWatching.time(window.__birdWatching.time()+40))
 await page.waitForTimeout(1500)
 out[at+'-fwd']=await read()
 console.log(at,'done',Date.now()-t0,'ms')
 await page.close()
}
writeFileSync(process.argv[2],JSON.stringify(out))
await browser.close()
