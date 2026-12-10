import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BackSide, Color, ShaderMaterial, SphereGeometry, Vector3 } from 'three'
import { daylight } from './daylight'
import { Mountains } from './Mountains'

/**
 * 空（スカイドーム）と遠くの山並み。画像は使わず、色のグラデーションを内側から描く球。
 * 天井が無いので、これが無いと VR で現実の部屋が透けて見える（AR のようになる）。
 * 上は澄んだ青、地平は明るい白っぽい青。太陽の側だけ、地平が暖かく明るい。色と太陽は園の時刻で変わる（daylight.ts）：
 * 夜明けは東が桃色、夕方は西が橙、月夜は濃い青に月（円盤は大きめ：VR で見つけやすく）。
 * 球はカメラに付いて動く（無限に遠い物）。園のどこに立っても地平の高さが変わらず、山並みの裾と合う。
 */
export function Sky() {
  const material = useMemo(
    () =>
      new ShaderMaterial({
        side: BackSide,
        depthWrite: false,
        uniforms: {
          top: { value: new Color('#4f86c6') },
          mid: { value: new Color('#9ec3e6') },
          horizon: { value: new Color('#e4eef5') },
          warm: { value: new Color('#fbe9cf') },
          warmAmount: { value: 1 },
          sunDir: { value: new Vector3(0, 1, 0) },
          moonDir: { value: new Vector3(0, 1, 0) },
          moon: { value: 0 },
        },
        vertexShader: /* glsl */ `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 top;
          uniform vec3 mid;
          uniform vec3 horizon;
          uniform vec3 warm;
          uniform float warmAmount;
          uniform vec3 sunDir;
          uniform vec3 moonDir;
          uniform float moon;
          varying vec3 vDir;
          void main() {
            vec3 d = normalize(vDir);
            float h = clamp(d.y, -0.2, 1.0);
            vec3 c = mix(horizon, mid, smoothstep(0.0, 0.3, h));
            c = mix(c, top, smoothstep(0.3, 0.95, h));
            // 日の側の地平は暖かく
            vec3 dh = normalize(vec3(d.x, 0.0, d.z) + 1e-5);
            vec3 sh = normalize(vec3(sunDir.x, 0.0, sunDir.z));
            float side = max(dot(dh, sh), 0.0);
            c = mix(c, warm, min(1.0, (1.0 - smoothstep(-0.05, 0.4, h)) * pow(side, 3.0) * 0.5 * warmAmount));
            // 太陽のまわりの明るみ（円盤は描かない）
            float sd = max(dot(d, sunDir), 0.0);
            c += warm * (pow(sd, 10.0) * 0.22 + pow(sd, 120.0) * 0.45) * warmAmount;
            // 月：青白い明るみと、半径約 1.6° の円盤
            float md = max(dot(d, moonDir), 0.0);
            c += vec3(0.42, 0.5, 0.7) * moon * pow(md, 60.0) * 0.3;
            c = mix(c, vec3(0.9, 0.93, 1.0), moon * smoothstep(0.99955, 0.99968, md));
            gl_FragColor = vec4(c, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    [],
  )
  useEffect(() => () => material.dispose(), [material])
  useFrame(() => {
    const u = material.uniforms
    const s = daylight.sky
    u.top.value.copy(s.top)
    u.mid.value.copy(s.mid)
    u.horizon.value.copy(s.horizon)
    u.warm.value.copy(s.warm)
    u.warmAmount.value = s.warmAmount
    u.moon.value = s.moon
    u.sunDir.value.copy(daylight.sunDir)
    u.moonDir.value.copy(daylight.moonDir)
  })
  // カメラの far（300）より内側に収める
  const geometry = useMemo(() => new SphereGeometry(150, 48, 24), [])
  return (
    <>
      <mesh name="sky" geometry={geometry} material={material} renderOrder={-10} frustumCulled={false} />
      <Mountains />
    </>
  )
}
