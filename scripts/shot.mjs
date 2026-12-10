// A strip of frames of the world over time, with GPU Chrome (muted), from the dev server on 5366.
// node scripts/shot.mjs <name> --cam x,y,z,tx,ty,tz [--only key1,key2] [--start t] [--n 6] [--dt 1] [--size 960x540] [--load 8]
//  -> output/shots/<name>.png (the frames side by side, 3 to a row, each stamped with its time), <name>-<i>.png, and the
//     exhibits' states at the last frame in <name>.json. Console errors are printed.
// Several of these may run at once against the one server (each opens its own page).
import {chromium} from 'playwright'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'

const args=process.argv.slice(2),name=args[0]
const opt=(k,d)=>{const i=args.indexOf('--'+k);return i>=0?args[i+1]:d}
if(!name||!opt('cam'))throw new Error('usage: node scripts/shot.mjs <name> --cam x,y,z,tx,ty,tz [--only ..] [--query lod=all] [--start t] [--n 6] [--dt 1]')
const [w,h]=opt('size','960x540').split('x').map(Number)
const n=Number(opt('n',6)),dt=Number(opt('dt',1)),start=opt('start'),load=Number(opt('load',8))
const out=join(import.meta.dirname,'..','output','shots');mkdirSync(out,{recursive:true})
const exe=join(process.env.LOCALAPPDATA??'','ms-playwright','chromium-1243','chrome-win64','chrome.exe')
const browser=await chromium.launch({executablePath:exe,args:['--use-angle=d3d11','--ignore-gpu-blocklist','--enable-gpu','--mute-audio']})
const page=await browser.newPage({viewport:{width:w,height:h}})
const errors=[]
page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('404'))errors.push(m.text())})
page.on('pageerror',e=>errors.push(String(e)))
// no hot reload in the captured page: someone else saving a file must not reload it mid-strip (a socket that never opens)
await page.addInitScript(()=>{
 const Real=window.WebSocket
 window.WebSocket=function(url,proto){
  if(String(url).includes(':5366'))return {readyState:0,addEventListener(){},removeEventListener(){},send(){},close(){}}
  return new Real(url,proto)
 }
})
const only=opt('only'),extra=opt('query')
await page.goto(`http://127.0.0.1:5366/?cam=${opt('cam')}${only?'&only='+only:''}${extra?'&'+extra:''}`,{waitUntil:'load'})
await page.waitForFunction(()=>window.__birdWatching,null,{timeout:60000})
await page.addStyleTag({content:'#root *:not(canvas):not(:has(canvas)){visibility:hidden!important}'})
await page.waitForTimeout(load*1000)
if(start!==undefined)await page.evaluate(t=>window.__birdWatching.time(t),Number(start))
const files=[]
for(let i=0;i<n;i++){
 if(i)await page.waitForTimeout(dt*1000)
 const t=await page.evaluate(()=>window.__birdWatching.time())
 const f=join(out,`${name}-${i}.png`);await page.screenshot({path:f});files.push([f,t])
}
const states=await page.evaluate(()=>window.__birdWatching.exhibits())
writeFileSync(join(out,`${name}.json`),JSON.stringify(states,null,1))
await browser.close()
execFileSync('python',['-c',`
import sys,json
from PIL import Image,ImageDraw
fs=json.loads(sys.argv[1]);out=sys.argv[2]
ims=[Image.open(f).convert('RGB') for f,_ in fs];w,h=ims[0].size;cols=min(3,len(ims));rows=(len(ims)+cols-1)//cols
s=Image.new('RGB',(w*cols,h*rows),'white');d=ImageDraw.Draw(s)
for i,(im,(f,t)) in enumerate(zip(ims,fs)):
 s.paste(im,((i%cols)*w,(i//cols)*h));d.rectangle(((i%cols)*w,(i//cols)*h,(i%cols)*w+90,(i//cols)*h+18),fill=(0,0,0));d.text(((i%cols)*w+4,(i//cols)*h+3),'t=%.1f'%t,fill=(255,255,255))
s.save(out)`,JSON.stringify(files),join(out,`${name}.png`)])
console.log(`${join(out,name+'.png')}  errors ${errors.length}${errors.length?'\n'+errors.slice(0,10).join('\n'):''}`)
