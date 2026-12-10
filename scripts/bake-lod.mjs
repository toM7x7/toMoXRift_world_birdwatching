// Save the far birds' light shapes (src/birdLod.ts): node scripts/bake-lod.mjs [--check]
//  Opens the dev page (5366) with every exhibit near and drawn light (?cull=0&lod=all) and without the saved file
//  (?lodbake=0), so the page makes every light shape itself; waits until all are made and writes public/bird-lod.bin.
//  --check instead opens it with the file and checks that every shape came from it (none made in the page) and that
//  they are the same index, number for number, as a fresh run would make.
//  Run it again whenever a bird's GLB is made again (a stale shape is not used: its key holds the bird, its counts and
//  a hash of its index, and the page then makes that one itself, as before).
import {chromium} from 'playwright'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const FILE=join(import.meta.dirname,'..','public','bird-lod.bin')
const check=process.argv.includes('--check')
const exe=join(process.env.LOCALAPPDATA??'','ms-playwright','chromium-1243','chrome-win64','chrome.exe')
const browser=await chromium.launch({executablePath:exe,args:['--use-angle=d3d11','--ignore-gpu-blocklist','--enable-gpu','--mute-audio']})
const page=await browser.newPage({viewport:{width:640,height:360}})
const errors=[];page.on('pageerror',e=>errors.push(String(e)))

async function shapes(query){
 await page.goto(`http://127.0.0.1:5366/?cull=0&lod=all&cam=0,6.6,46,0,3,0${query}`,{waitUntil:'load'})
 await page.waitForFunction(()=>window.__birdWatching?.exhibits?.().length>=21,null,{timeout:120000})
 const t0=Date.now()
 let last=-1,same=0,r
 for(;;){
  r=await page.evaluate(()=>({...window.__birdWatching.lodBake(),state:window.__birdWatching.lod()}))
  same=r.waiting===0&&r.entries.length===last?same+1:0
  last=r.entries.length
  if(same>=3||Date.now()-t0>180000)break
  await page.waitForTimeout(1000)
 }
 if(same<3)throw new Error('the light shapes did not settle in 180 s')
 return r
}

function write(entries){
 const enc=new TextEncoder(),pad=n=>(n+3)&~3
 const parts=[]
 const head=Buffer.alloc(12);head.write('BLOD',0,'latin1');head.writeUInt32LE(1,4);head.writeUInt32LE(entries.length,8);parts.push(head)
 for(const {key,index} of entries.sort((a,b)=>a.key<b.key?-1:1)){
  const k=enc.encode(key),kb=Buffer.alloc(4+pad(k.length));kb.writeUInt32LE(k.length,0);Buffer.from(k).copy(kb,4);parts.push(kb)
  const bytes=Math.max(...index)<65536?2:4
  const ib=Buffer.alloc(8+pad(index.length*bytes));ib.writeUInt32LE(index.length,0);ib.writeUInt32LE(bytes,4)
  index.forEach((v,i)=>bytes===2?ib.writeUInt16LE(v,8+i*2):ib.writeUInt32LE(v,8+i*4))
  parts.push(ib)
 }
 return Buffer.concat(parts)
}

function read(buf){
 const out=new Map(),pad=n=>(n+3)&~3
 let o=12
 for(let k=0,n=buf.readUInt32LE(8);k<n;k++){
  const kl=buf.readUInt32LE(o),key=buf.subarray(o+4,o+4+kl).toString('utf8');o+=4+pad(kl)
  const len=buf.readUInt32LE(o),bytes=buf.readUInt32LE(o+4);o+=8
  const index=[];for(let i=0;i<len;i++)index.push(bytes===2?buf.readUInt16LE(o+i*2):buf.readUInt32LE(o+i*4))
  o+=pad(len*bytes)
  out.set(key,index)
 }
 return out
}

const fresh=await shapes('&lodbake=0')
if(!check){
 const buf=write(fresh.entries)
 writeFileSync(FILE,buf)
 const triangles=fresh.entries.reduce((s,e)=>s+e.index.length/3,0)
 console.log(`wrote ${FILE}: ${fresh.entries.length} shapes, ${Math.round(triangles)} triangles, ${(buf.length/1024).toFixed(0)} KB; made in the page in ${fresh.state.made.map(m=>m.ms).join(', ')} ms`)
}else{
 const file=read(readFileSync(FILE))
 const loaded=await shapes('')
 let differ=0
 for(const e of fresh.entries){const f=file.get(e.key);if(!f||f.length!==e.index.length||f.some((v,i)=>v!==e.index[i]))differ++}
 console.log(`file ${file.size} shapes; fresh ${fresh.entries.length} (differ from the file: ${differ}); with the file: ${loaded.state.baked} read, ${loaded.state.made.length} made in the page`)
 if(differ||loaded.state.made.length)process.exitCode=1
}
if(errors.length)console.log('page errors',errors.slice(0,5))
await browser.close()
