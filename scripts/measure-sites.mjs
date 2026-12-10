// The footprint of each of bird-kit's sites (world metres), read through the world's dev server (5366). Muted.
import {chromium} from 'playwright'
import {join} from 'node:path'
const exe=join(process.env.LOCALAPPDATA??'','ms-playwright','chromium-1243','chrome-win64','chrome.exe')
const browser=await chromium.launch({executablePath:exe,args:['--use-angle=d3d11','--ignore-gpu-blocklist','--enable-gpu','--mute-audio']})
const page=await browser.newPage()
await page.goto('http://127.0.0.1:5366/?cam=0,50,0,0,0,-1',{waitUntil:'load'})
await page.waitForTimeout(3000)
const out=await page.evaluate(async()=>{
 const K='/@fs/D:/personal_dev/XRift/bird-kit/src/bird/'
 const THREE=await import('/node_modules/.vite/deps/three.js').catch(()=>null)
 const m={pool:await import(K+'pool.ts'),lake:await import(K+'lake.ts'),river:await import(K+'riverside.ts'),tree:await import(K+'tree.ts'),bb:await import(K+'bottlebrush.ts')}
 const sites={pool:m.pool.makePool(1),lake:m.lake.makeLake(1),riverside:m.river.makeRiverside(1),camellia:m.tree.makeCamellia(1),fruit:m.tree.makeFruitTree(1,{}),bottlebrush:m.bb.makeBottlebrush(1,{})}
 const r={}
 for(const [k,s] of Object.entries(sites)){
  s.object.updateMatrixWorld(true)
  let mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9]
  s.object.traverse(o=>{if(!o.geometry)return;o.geometry.computeBoundingBox();const b=o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)
   for(let i=0;i<3;i++){mn[i]=Math.min(mn[i],b.min.getComponent(i));mx[i]=Math.max(mx[i],b.max.getComponent(i))}})
  r[k]={min:mn.map(v=>+v.toFixed(2)),max:mx.map(v=>+v.toFixed(2)),siteKeys:Object.keys(s.site??s.net??{}).slice(0,14)}
 }
 return r
})
console.log(JSON.stringify(out,null,1))
await browser.close()
