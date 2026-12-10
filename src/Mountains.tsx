import { useFrame } from '@react-three/fiber'
import { useXRift } from '@xrift/world-components'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { SNOW_LINE_KM, mountainGeometry } from './mountainsTerrain'
import { daylight } from './daylight'
import { viewerAt } from './viewer'

/**
 * 湖の奥の山並み（遠景）。structure-v2.md §9 の決定 1（2026-12-10、山並みを足す）。
 *
 * 園のまわり 0.2〜45 km の本物の大きさの地形を、高さの関数（km）で作る。見る人を中心にした極座標の網
 * （方位 0.4°ごと・距離は遠いほど粗く）にし、頂点は「その方向」へ半径 140 m の球の上に置く。
 * 深度は使わず、遠い輪から近い輪へ順に描く（画家の順）。見る人はいつも中心にいるので、この順はどの向きでも正しい。
 * 頂点はカメラの位置に足すので、歩いても塔に登っても動かない（数 km 先の山は 100 m 歩いても見かけが変わらない）。
 * 当たり判定なし、シーンの霧の影響なし。空のすぐ後に描き、園の地面・湖・建物がその上に重なる。
 *
 * 地形（km、x 東・y 北）
 *  - 湖：園の湖の先から北へ 7.5 km、北へ広がる（7.5 km で幅 7 km）。向こう岸の丘は 8〜12 km（約 1〜1.5°）
 *  - 主稜：北西から北を回って北東へ弧を描く尾根。いちばん高い山塊は北北西 23 km で 3.3 km（峰は約 6〜9°）、東へ下がる。2 km より上の、急すぎない所に雪
 *  - 丘：全周、園から 3 km より外、0.5〜1°の林の丘。手前 3 km までは平らな冬の田畑
 *  - 南東は太陽の側。そちらの丘は逆光になる
 * 方位 -122°〜102° の外（南）は 8 km までしか作らない（森と温室の向こうで、見えても低い丘）。
 *
 * 地形は mountainsTerrain.ts、焼いた値は public/far-mountains.bin（読み終わるまでは空だけ）。
 *
 * 軽さ（experience-v2 §7）：方位で 16 の扇に分け、見ていない向きの扇は描かない（three の視野の切り捨て）。
 * 扇の群れはいつもカメラの位置に置く（描く位置はシェーダーが決めるので、この位置は切り捨ての判定のためだけ）。
 * VR ではカメラが台の子なので、位置は getWorldPosition で読む（viewer.ts。開発の固定カメラはそこに場所を置く）。
 */
const SECTORS = 16
const camAt = new THREE.Vector3()

const vertexShader = /* glsl */ `
  attribute vec4 nrm;
  attribute vec4 geo;
  attribute float cov;
  varying vec4 vN;
  varying vec4 vGeo;
  varying float vCov;
  void main() {
    vN = nrm;
    vGeo = geo;
    vCov = cov;
    // 無限に遠い物：カメラの位置に足す（群れの位置・大きさは使わない）
    gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.0);
  }`

const fragmentShader = /* glsl */ `
  precision highp float;
  uniform vec3 sunDir;
  uniform vec3 sunCol;
  uniform vec3 skyCol;
  uniform vec3 hazeCool;
  uniform vec3 hazeWarm;
  uniform vec3 mistCol;
  uniform float mistAmount;
  uniform vec3 water;
  uniform vec3 field;
  uniform vec3 bare;
  uniform vec3 conifer;
  uniform vec3 rock;
  uniform vec3 snow;
  uniform float snowLine;
  varying vec4 vN;
  varying vec4 vGeo;
  varying float vCov;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    return vnoise(p) * 0.55 + vnoise(p * 2.1 + 13.0) * 0.3 + vnoise(p * 4.3 + 29.0) * 0.15;
  }

  void main() {
    vec3 n = normalize(vN.xyz);
    float lake = vN.w;
    vec2 xy = vGeo.xy;
    float h = vGeo.z;
    float d = vGeo.w;
    float slope = 1.0 - n.y;
    float nz = fbm(xy * 1.7);
    float nz2 = fbm(xy * 4.0 + 7.0);

    // 地面の色：林の外は冬の田畑。林は低い所ほど葉の落ちた雑木、高いほど針葉樹。森林限界より上と急な所は岩
    float con = clamp(smoothstep(0.25, 0.7, h) + (nz2 - 0.5) * 0.7, 0.0, 1.0);
    vec3 woods = mix(bare, conifer, con);
    vec3 g = mix(field * (0.9 + 0.2 * nz2), woods, smoothstep(0.2, 0.8, vCov));
    g = mix(g, rock, max(smoothstep(1.25, 1.55, h + (nz2 - 0.5) * 0.3), smoothstep(0.5, 0.72, slope) * smoothstep(0.4, 0.9, h)));

    // 日と空の光。面のむら（1 km ほど）で明暗を少しつける
    // （下り向きに伸ばした筋も試したが、遠目には引っかき傷のような線になったのでやめた）
    float bumps = fbm(xy * 1.2 + 11.0);
    float lambert = max(dot(n, sunDir), 0.0) * (0.8 + 0.4 * bumps);
    vec3 light = skyCol * (0.55 + 0.45 * n.y) + sunCol * lambert;
    vec3 col = g * light;

    // 雪：雪線より上の、急すぎない所。日陰の雪は青い。日なたの雪も白く飛ばさない（陰影を残す）
    float sn = smoothstep(snowLine - 0.12, snowLine + 0.12, h + (nz2 - 0.5) * 0.45);
    sn *= 1.0 - smoothstep(0.28, 0.42, slope + (nz - 0.5) * 0.15);
    col = mix(col, snow * light * 0.74, sn);

    // 湖は空を映す
    col = mix(col, water, smoothstep(0.5, 0.9, lake));

    // 空気の層：遠いほど、低いほど白く。日の側ほど暖かい
    vec3 dir = normalize(vec3(xy.x, 0.0, -xy.y));
    vec3 sunH = normalize(vec3(sunDir.x, 0.0, sunDir.z));
    float sunSide = pow(max(dot(dir, sunH), 0.0), 2.0);
    vec3 hazeCol = mix(hazeCool, hazeWarm, sunSide * 0.8);
    float hs = 1.3;
    float avg = h > 0.01 ? hs / h * (1.0 - exp(-h / hs)) : 1.0;
    // 高い空気は澄み、地面近くの朝の空気は霞む
    float tau = (d / 30.0 * avg + d / 8.0 * exp(-h / 0.3)) * (1.0 + sunSide * 0.6);
    col = mix(hazeCol, col, exp(-tau));

    // 谷の朝霧：低い所に、数 km 先から
    float patchy = smoothstep(0.3, 0.7, fbm(xy * 0.35 + 3.0));
    float mist = smoothstep(0.16, 0.02, h + (nz - 0.5) * 0.08) * smoothstep(3.0, 8.0, d) * (1.0 - lake * 0.5) * patchy;
    col = mix(col, mistCol, min(1.0, mist * 0.55 * mistAmount));

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }`

export function Mountains() {
  const { baseUrl } = useXRift()
  const [geometry, setGeometry] = useState<THREE.BufferGeometry[] | null>(null)
  const group = useRef<THREE.Group>(null)
  useFrame(({ camera }) => {
    const g = group.current
    if (!g?.parent) return
    g.position.copy(g.parent.worldToLocal(viewerAt(camera, camAt)))
    // the park's time (daylight.ts): lit by the sun by day, by the moon at night; the far lake shows the sky
    const u = material.uniforms
    const h = daylight.hills
    u.sunDir.value.copy(daylight.litDir)
    u.sunCol.value.copy(h.sun)
    u.skyCol.value.copy(h.sky)
    u.hazeCool.value.copy(h.hazeCool)
    u.hazeWarm.value.copy(h.hazeWarm)
    u.mistCol.value.copy(h.mist)
    u.mistAmount.value = h.mistAmount
    u.water.value.copy(daylight.water.far)
  })
  useEffect(() => {
    let gone = false
    let built: THREE.BufferGeometry[] | null = null
    fetch(`${baseUrl}far-mountains.bin`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return r.arrayBuffer()
      })
      .then((data) => {
        if (gone) return
        built = mountainGeometry(data, SECTORS)
        if (!built) throw new Error('far-mountains.bin does not match the grid: npx tsx scripts/bake-mountains.ts')
        setGeometry(built)
      })
      .catch((e) => console.error('bird-watching: mountains', e))
    return () => {
      gone = true
      // 頂点の配列は扇で共有：どれか 1 つを捨てれば GPU からも消えるが、全部の index を捨てる
      for (const g of built ?? []) g.dispose()
    }
  }, [baseUrl])
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        depthWrite: false,
        depthTest: false,
        // 斜面の裏（見る人から向こうへ下る面）は手前の尾根に必ず隠れるので描かない（重なり描きを減らす）。
        // 網の巻きは「見える面」が時計回りなので BackSide
        side: THREE.BackSide,
        uniforms: {
          sunDir: { value: new THREE.Vector3(0, 1, 0) },
          sunCol: { value: new THREE.Color('#fff0dc').multiplyScalar(1.3) },
          skyCol: { value: new THREE.Color('#b8c9dc').multiplyScalar(0.42) },
          hazeCool: { value: new THREE.Color('#d6e1ea') },
          hazeWarm: { value: new THREE.Color('#f2e4cf') },
          mistCol: { value: new THREE.Color('#e6ecf1') },
          mistAmount: { value: 1 },
          water: { value: new THREE.Color('#c9d8e4') },
          field: { value: new THREE.Color('#8b8f6a') },
          bare: { value: new THREE.Color('#7b726c') },
          conifer: { value: new THREE.Color('#3b4c45') },
          rock: { value: new THREE.Color('#7a746d') },
          snow: { value: new THREE.Color('#f6f8fb') },
          snowLine: { value: SNOW_LINE_KM },
        },
        vertexShader,
        fragmentShader,
      }),
    [],
  )
  useEffect(() => () => material.dispose(), [material])
  if (!geometry) return null
  return (
    <group ref={group} name="mountains">
      {geometry.map((g, i) => (
        // culledByWorld: __birdWatching.cullCheck() compares the view with and without this culling
        <mesh key={i} name={'mountains-' + i} geometry={g} material={material} renderOrder={-9} userData={{ culledByWorld: true }} />
      ))}
    </group>
  )
}
