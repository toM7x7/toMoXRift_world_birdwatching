/**
 * The structures of layout v3, grey-box (design/structure-v2.md §4): buildings, decks, the boardwalk, the tower, bridges,
 * the glass corridor and the two greenhouses, reed screens, the lake's edge, benches, and the rails and stone walls the
 * walking rule asks for. One mesh per material (8 draw calls), one fixed body for every collider, nothing per frame.
 * The shapes are made in structures/build.ts; scripts/check-structures.ts prints their numbers.
 */
import {useFrame} from '@react-three/fiber'
import {CuboidCollider,RigidBody,TrimeshCollider} from '@react-three/rapier'
import {useEffect,useMemo} from 'react'
import * as THREE from 'three'
import layoutJson from '../../design/layout-v3.json'
import {daylight} from '../daylight'
import {buildStructures} from './structures/build'
import {COLORS,MATS,type Mat} from './structures/kit'

function material(m:Mat):THREE.Material{
 if(m==='glass'){
  const g=new THREE.MeshStandardMaterial({color:COLORS.glass,transparent:true,opacity:GLASS_OPACITY,depthWrite:false,side:THREE.DoubleSide,roughness:0.3,metalness:0,emissive:LAMP})
  // At night the greenhouses are lanterns: their panes glow and thicken, seen from outside only (the panes' fronts face
  // out), so that from inside the night stays clear. The other glass (the centre's window, the corridors) stays glass.
  g.onBeforeCompile=shader=>{
   shader.uniforms.lanterns=lanterns
   shader.uniforms.glow=glassGlow
   shader.vertexShader=shader.vertexShader
    .replace('#include <common>','#include <common>\nvarying vec2 vGlassXZ;')
    .replace('#include <project_vertex>','#include <project_vertex>\n vGlassXZ=(modelMatrix*vec4(transformed,1.0)).xz;')
   shader.fragmentShader=shader.fragmentShader
    .replace('#include <common>','#include <common>\nuniform vec3 lanterns[2];\nuniform float glow;\nvarying vec2 vGlassXZ;')
    .replace('#include <emissivemap_fragment>',[
     '#include <emissivemap_fragment>',
     ' float lit=0.0;',
     ' for(int i=0;i<2;i++){vec2 d=vGlassXZ-lanterns[i].xy;if(dot(d,d)<lanterns[i].z)lit=1.0;}',
     ' if(!gl_FrontFacing)lit=0.0;',
     ' totalEmissiveRadiance*=glow*lit;',
     ' diffuseColor.a+=0.14*glow*lit;',
    ].join('\n'))
  }
  return g
 }
 return new THREE.MeshStandardMaterial({color:COLORS[m],roughness:m==='metal'?0.6:0.92,metalness:m==='metal'?0.3:0,side:THREE.DoubleSide})
}

/** the greenhouses lit from inside at night (daylight.glow) */
const LAMP=new THREE.Color('#ffc887')
const GLASS_OPACITY=0.18
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const lanterns={value:(layoutJson as any).structures.filter((s:any)=>s.kind==='greenhouse')
 .map((s:any)=>new THREE.Vector3(s.circle[0],s.circle[1],(s.circle[2]+0.6)**2))}
const glassGlow={value:0}

export function Structures(){
 const built=useMemo(()=>{
  const {kit}=buildStructures()
  const meshes=MATS.filter(m=>kit.triangles(m)>0).map(m=>({mat:m,geometry:kit.geometry(m),material:material(m)}))
  const trimeshes=kit.trimeshes.map(t=>({tag:t.tag,args:[new Float32Array(t.verts),new Uint32Array(t.idx)] as [Float32Array,Uint32Array]}))
  return {meshes,cuboids:kit.cuboids,trimeshes}
 },[])
 useEffect(()=>()=>{for(const m of built.meshes){m.geometry.dispose();m.material.dispose()}},[built])
 useFrame(()=>{
  glassGlow.value=daylight.glow*0.9
 })
 return (
  <group name="structures">
   {built.meshes.map(m=>(
    <mesh key={m.mat} name={'structures-'+m.mat} geometry={m.geometry} material={m.material}
     castShadow={m.mat!=='glass'&&m.mat!=='metal'} receiveShadow={m.mat!=='glass'} renderOrder={m.mat==='glass'?2:0}/>
   ))}
   <RigidBody type="fixed" colliders={false}>
    {built.cuboids.map((c,i)=><CuboidCollider key={i} args={c.h} position={c.p} quaternion={c.q}/>)}
    {built.trimeshes.map(t=><TrimeshCollider key={t.tag} args={t.args}/>)}
   </RigidBody>
  </group>
 )
}
