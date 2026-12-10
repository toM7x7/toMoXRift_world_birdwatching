// One view at several minutes of the park's hour (src/daylight.ts), side by side: to look at the day's light.
// node scripts/day-strip.mjs <name> --cam x,y,z,tx,ty,tz [--minutes 0.8,3,10,35,48,54,56.8,58.2] [--size 640x360] [--query ..]
//  -> output/shots/<name>.png (4 to a row, each stamped with its minute) and <name>-<minute>.png. Console errors are printed.
import {chromium} from 'playwright'
import {execFileSync} from 'node:child_process'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'

const args=process.argv.slice(2),name=args[0]
const opt=(k,d)=>{const i=args.indexOf('--'+k);return i>=0?args[i+1]:d}
if(!name||!opt('cam'))throw new Error('usage: node scripts/day-strip.mjs <name> --cam x,y,z,tx,ty,tz [--minutes ..] [--size 640x360]')
const [w,h]=opt('size','640x360').split('x').map(Number)
const minutes=opt('minutes','0.8,3,10,35,48,54,56.8,58.2').split(',').map(Number)
const out=join(import.meta.dirname,'..','output','shots');mkdirSync(out,{recursive:true})
const exe=join(process.env.LOCALAPPDATA??'','ms-playwright','chromium-1243','chrome-win64','chrome.exe')
const browser=await chromium.launch({executablePath:exe,args:['--use-angle=d3d11','--ignore-gpu-blocklist','--enable-gpu','--mute-audio']})
const page=await browser.newPage({viewport:{width:w,height:h}})
const errors=[]
page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('404'))errors.push(m.text())})
page.on('pageerror',e=>errors.push(String(e)))
await page.addInitScript(()=>{
 const Real=window.WebSocket
 window.WebSocket=function(url,proto){
  if(String(url).includes(':5366'))return {readyState:0,addEventListener(){},removeEventListener(){},send(){},close(){}}
  return new Real(url,proto)
 }
})
const extra=opt('query')
await page.goto(`http://127.0.0.1:5366/?cam=${opt('cam')}&at=${minutes[0]}${extra?'&'+extra:''}`,{waitUntil:'load'})
await page.waitForFunction(()=>window.__birdWatching,null,{timeout:60000})
await page.addStyleTag({content:'#root *:not(canvas):not(:has(canvas)){visibility:hidden!important}'})
await page.waitForTimeout(10000)
const files=[]
for(const m of minutes){
 await page.evaluate(t=>window.__birdWatching.time(t),m*60)
 await page.waitForTimeout(1500)
 const f=join(out,`${name}-${m}.png`);await page.screenshot({path:f});files.push([f,m])
}
await browser.close()
execFileSync('python',['-c',`
import sys,json
from PIL import Image,ImageDraw
fs=json.loads(sys.argv[1]);out=sys.argv[2]
ims=[Image.open(f).convert('RGB') for f,_ in fs];w,h=ims[0].size;cols=min(4,len(ims));rows=(len(ims)+cols-1)//cols
s=Image.new('RGB',(w*cols,h*rows),'white');d=ImageDraw.Draw(s)
for i,(im,(f,m)) in enumerate(zip(ims,fs)):
 x,y=(i%cols)*w,(i//cols)*h
 s.paste(im,(x,y));d.rectangle((x,y,x+70,y+18),fill=(0,0,0));d.text((x+4,y+3),':%05.2f'%m,fill=(255,255,255))
s.save(out)`,JSON.stringify(files),join(out,`${name}.png`)])
console.log(`${join(out,name+'.png')}  errors ${errors.length}${errors.length?'\n'+errors.slice(0,10).join('\n'):''}`)
