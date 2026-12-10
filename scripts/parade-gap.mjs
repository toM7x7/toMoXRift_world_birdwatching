// The penguins of a parade, the nearest two of them every 0.5 s over a parade (bird-kit making/STANDARD.md 62: 0.25 m or more)
import {chromium} from 'playwright'
import {join} from 'node:path'
const exe=join(process.env.LOCALAPPDATA??'','ms-playwright','chromium-1243','chrome-win64','chrome.exe')
const browser=await chromium.launch({executablePath:exe,args:['--use-angle=d3d11','--mute-audio']})
const page=await browser.newPage({viewport:{width:320,height:180}})
await page.goto('http://127.0.0.1:5366/?only=pool&speed=0&cull=0&cam=47,8,-20,44,0,-28',{waitUntil:'load'})
await page.waitForFunction(()=>window.__birdWatching?.exhibits?.().length>=1,null,{timeout:120000})
await page.waitForTimeout(2000)
const rows=[]
for(let t=560;t<=760;t+=0.5){
 await page.evaluate(t=>window.__birdWatching.time(t),t)
 await page.waitForTimeout(60)
 const b=await page.evaluate(()=>window.__birdWatching.exhibits().find(x=>x.key==='pool').state.birds.map(b=>[b.p,b.action]))
 let m=1e9
 for(let i=0;i<3;i++)for(let j=i+1;j<3;j++)m=Math.min(m,Math.hypot(b[i][0][0]-b[j][0][0],b[i][0][2]-b[j][0][2]))
 rows.push([t,m,b.map(x=>x[1]).join('/')])
}
for(const r of rows)if(r[1]<0.29)console.log(r[0],r[1].toFixed(2),r[2])
console.log('min',Math.min(...rows.map(r=>r[1])).toFixed(2),'samples',rows.length)
await browser.close()
