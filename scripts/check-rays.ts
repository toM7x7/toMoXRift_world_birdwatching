// The ground's collider in the running world (dev server on 5366) against height(): Rapier rays at random points of the park.
//   npx --no-install tsx scripts/check-rays.ts [count]
// ray = straight down from the sky (meets roofs and decks first where something is built), rayUp = from under the ground.
import { chromium } from 'playwright'
import { join } from 'node:path'
import { FINE, height } from '../src/site/ground'

const N = Number(process.argv[2] ?? 200)
let seed = 5
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
const pts: [number, number][] = []
for (let n = 0; n < N; n++) pts.push([FINE.x0 + 5 + rnd() * (FINE.x1 - FINE.x0 - 10), FINE.z0 + 5 + rnd() * (FINE.z1 - FINE.z0 - 10)])
const exe = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium-1243', 'chrome-win64', 'chrome.exe')
const browser = await chromium.launch({ executablePath: exe, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu', '--mute-audio'] })
const page = await browser.newPage({ viewport: { width: 640, height: 360 } })
const errors: string[] = []
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()) })
page.on('pageerror', (e) => errors.push(String(e)))
await page.goto('http://127.0.0.1:5366/?cam=0,6.6,46,0,3,0&only=none', { waitUntil: 'load' })
await page.waitForFunction(() => (window as any).__birdWatching?.ground?.().ground.triangles > 0, null, { timeout: 60000 })
await page.waitForTimeout(1500)
const got = await page.evaluate((pts) => {
  const b = (window as any).__birdWatching
  return { stats: b.ground(), down: pts.map(([x, z]: number[]) => b.ray(x, z)), up: pts.map(([x, z]: number[]) => b.rayUp(x, z)) }
}, pts)
await browser.close()
console.log(JSON.stringify(got.stats))
for (const [name, ys] of [['ray (down)', got.down], ['rayUp', got.up]] as [string, (number | null)[]][]) {
  const errs = ys.map((y, i) => (y === null ? NaN : Math.abs(y - height(pts[i][0], pts[i][1]))))
  const ok = errs.filter((e) => !Number.isNaN(e)).sort((a, b) => a - b)
  const worst = errs.map((e, i) => [e, i] as [number, number]).filter(([e]) => e > 0.05).sort((a, b) => b[0] - a[0]).slice(0, 6)
  console.log(`${name}: ${N} points, misses ${errs.length - ok.length}, median ${ok[ok.length >> 1].toFixed(4)}, 95% ${ok[Math.floor(ok.length * 0.95)].toFixed(3)}, max ${ok[ok.length - 1].toFixed(3)} m, over 5 cm: ${ok.filter((e) => e > 0.05).length}`)
  for (const [e, i] of worst) console.log(`   (${pts[i][0].toFixed(2)}, ${pts[i][1].toFixed(2)}) ray ${ys[i]!.toFixed(3)} height ${height(pts[i][0], pts[i][1]).toFixed(3)}  d ${e.toFixed(3)}`)
}
if (errors.length) console.log('console errors:\n' + errors.slice(0, 5).join('\n'))
