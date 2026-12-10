import * as THREE from 'three'
import type {makeCamellia} from '@bird/tree'

/*
 * The two things bird-kit's lab (bird-kit/lab/main.ts) does to a camellia before its birds move in, copied as they
 * are: the 4 mm level feeding perch (for a bird that licks sap or hammers a seed), and the shader patch that lets the
 * drawn twig sag under a hanging bird.
 */
export interface TwigBend{
 a:{value:THREE.Vector3}
 b:{value:THREE.Vector3}
 drop:{value:number}
}

/** The generated tree has no 4 mm horizontal feeding perch. */
export function prepareFeedingPerch(
 tree:ReturnType<typeof makeCamellia>,minimum:number,
){
 const twig=tree.net.twigs[0]
 if(twig.r>=minimum)return
 const radius=Math.max(0.005,minimum)
 if(radius>0.005){
  throw new RangeError('trees: feeding perch exceeds the huddle radius limit')
 }
 const mesh=tree.object.children[0] as THREE.Mesh<THREE.BufferGeometry>
 const previous=mesh.geometry
 const source=previous.index?previous.toNonIndexed():previous.clone()
 const direction=twig.b.clone().sub(twig.a)
 const cylinder=new THREE.CylinderGeometry(radius,radius,direction.length(),12)
 cylinder.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
  new THREE.Vector3(0,1,0),direction.clone().normalize(),
 ))
 cylinder.translate(
  (twig.a.x+twig.b.x)/2,
  (twig.a.y+twig.b.y)/2,
  (twig.a.z+twig.b.z)/2,
 )
 const extra=cylinder.toNonIndexed()
 const colour=new THREE.Color().setRGB(0.39,0.32,0.25,THREE.SRGBColorSpace)
 const colours:number[]=[]
 for(let i=0;i<extra.getAttribute('position').count;i++){
  colours.push(colour.r,colour.g,colour.b)
 }
 extra.setAttribute('color',new THREE.Float32BufferAttribute(colours,3))
 const geometry=new THREE.BufferGeometry()
 for(const name of ['position','normal','color']){
  const a=source.getAttribute(name),b=extra.getAttribute(name)
  const values=new Float32Array((a.count+b.count)*3)
  for(let i=0;i<a.count;i++){
   values[i*3]=a.getX(i)
   values[i*3+1]=a.getY(i)
   values[i*3+2]=a.getZ(i)
  }
  for(let i=0;i<b.count;i++){
   const j=(a.count+i)*3
   values[j]=b.getX(i)
   values[j+1]=b.getY(i)
   values[j+2]=b.getZ(i)
  }
  geometry.setAttribute(name,new THREE.BufferAttribute(values,3))
 }
 geometry.computeBoundingBox()
 geometry.computeBoundingSphere()
 mesh.geometry=geometry
 twig.r=radius
 const stats=tree.object.userData.camellia as {triangles:number}
 stats.triangles+=extra.getAttribute('position').count/3
 source.dispose()
 extra.dispose()
 cylinder.dispose()
 previous.dispose()
}

/** Share the actor's analytic twig deflection with the visible tree and shadow. */
export function installTwigBend(tree:ReturnType<typeof makeCamellia>):TwigBend{
 const uniforms={
  a:{value:new THREE.Vector3()},
  b:{value:new THREE.Vector3(1,0,0)},
  drop:{value:0},
 }
 const patch=(material:THREE.Material)=>{
  material.onBeforeCompile=shader=>{
   shader.uniforms.uBirdTwigA=uniforms.a
   shader.uniforms.uBirdTwigB=uniforms.b
   shader.uniforms.uBirdTwigDrop=uniforms.drop
   shader.vertexShader=shader.vertexShader
    .replace(
     '#include <common>',
     `#include <common>
uniform vec3 uBirdTwigA;
uniform vec3 uBirdTwigB;
uniform float uBirdTwigDrop;`,
    )
    .replace(
     '#include <begin_vertex>',
     `#include <begin_vertex>
vec3 birdTwigAxis = uBirdTwigB - uBirdTwigA;
float birdTwigLength2 = max(dot(birdTwigAxis, birdTwigAxis), 0.00000001);
float birdTwigU = clamp(dot(position - uBirdTwigA, birdTwigAxis) / birdTwigLength2, 0.0, 1.0);
vec3 birdTwigPoint = uBirdTwigA + birdTwigAxis * birdTwigU;
float birdTwigWeight = 1.0 - smoothstep(0.015, 0.06, distance(position, birdTwigPoint));
transformed.y -= uBirdTwigDrop * birdTwigU * birdTwigU * birdTwigWeight;`,
    )
  }
  material.customProgramCacheKey=()=>'bird-watching-twig-bend-1'
  material.needsUpdate=true
 }
 tree.object.traverse(object=>{
  const mesh=object as THREE.Mesh
  if(!mesh.isMesh)return
  const materials=Array.isArray(mesh.material)?mesh.material:[mesh.material]
  for(const material of materials)patch(material)
  const depth=new THREE.MeshDepthMaterial({
   depthPacking:THREE.RGBADepthPacking,side:THREE.DoubleSide,
  })
  const distance=new THREE.MeshDistanceMaterial({side:THREE.DoubleSide})
  patch(depth)
  patch(distance)
  mesh.customDepthMaterial=depth
  mesh.customDistanceMaterial=distance
 })
 return uniforms
}
