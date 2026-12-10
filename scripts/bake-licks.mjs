// Save the lorikeets' lick search (bird-kit branch.ts LickBakeFile): node scripts/bake-licks.mjs [--check]
//  Opens the dev page (5366) with the bottlebrush alone, without public/lick-goshikiseigai.json (the request is
//  refused, so the search runs), waits until it is complete, and writes the file. --check instead opens it with the
//  file and compares what the birds start from with the file (the same JSON, number for number), and that no search ran.
//  Run it again whenever the bottlebrush, the lorikeet or the kit's lick search changes (a stale file is not used:
//  its key holds the tree's shape and the bird's variant, and the search then runs in the park as before).
import {chromium} from 'playwright'
import {readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const FILE=join(import.meta.dirname,'..','public','lick-goshikiseigai.json')
const check=process.argv.includes('--check')
const exe=join(process.env.LOCALAPPDATA??'','ms-playwright','chromium-1243','chrome-win64','chrome.exe')
const browser=await chromium.launch({executablePath:exe,args:['--use-angle=d3d11','--ignore-gpu-blocklist','--enable-gpu','--mute-audio']})
const page=await browser.newPage({viewport:{width:640,height:360}})
const errors=[];page.on('pageerror',e=>errors.push(String(e)))
if(!check)await page.route('**/lick-*.json',r=>r.fulfill({status:404,body:''}))
await page.goto('http://127.0.0.1:5366/?only=bottlebrush-goshikiseigai&cam=24,4.6,15,28,4,19',{waitUntil:'load'})
await page.waitForFunction(()=>window.__birdWatching?.exhibits?.().length>0,null,{timeout:60000})
const t0=Date.now()
let s
for(;;){
 s=await page.evaluate(()=>window.__birdWatching.exhibits()[0].state)
 if(s.ready||Date.now()-t0>180000)break
 await page.waitForTimeout(1000)
}
const bake=await page.evaluate(()=>window.__birdWatching.lickBakes())
await browser.close()
if(!s.ready)throw new Error('the search did not finish in 180 s')
const text=JSON.stringify(bake)
const keys=Object.keys(bake.searches)
if(!keys.length)throw new Error('no complete search to save')
if(check){
 const same=readFileSync(FILE,'utf8')===text
 console.log(`check: ${same?'same as the file':'DIFFERENT from the file'}; search ran ${s.searchMs} ms (0 = started from the file); waited ${s.waited} s`)
}else{
 writeFileSync(FILE,text)
 console.log(`wrote ${FILE}: ${(text.length/1024).toFixed(0)} KB, ${keys.length} search(es); the search took ${s.searchMs} ms`)
}
for(const k of keys)console.log('  '+k+'  '+JSON.stringify(bake.searches[k].counts))
console.log(`errors ${errors.length}${errors.length?'\n'+errors.slice(0,3).join('\n'):''}`)
