import * as THREE from 'three'

/**
 * Development: a pinned capture camera (dev.tsx ?cam=, __birdWatching.cam) moves only just before the drawing, after
 * every useFrame. What decides by the viewer's place or view in a useFrame (the birds' thinning in World.tsx, the
 * mountains' sectors in Mountains.tsx) reads it from here when it is set. Never set in the park: there the camera is
 * the viewer.
 */
export const viewerPin={at:null as THREE.Vector3|null,look:null as THREE.Vector3|null}

/** the viewer's place in the world: the pinned camera, else the camera (getWorldPosition: in VR it is a child of the rig) */
export function viewerAt(camera:THREE.Camera,out:THREE.Vector3){
 return viewerPin.at?out.copy(viewerPin.at):camera.getWorldPosition(out)
}

const pinned=new THREE.PerspectiveCamera()
const viewProjection=new THREE.Matrix4()
/**
 * What the viewer sees (world space), as of the last drawing: in VR three copies both eyes' pose and their joint
 * projection to the camera before it draws, so this covers both eyes. The pinned camera: its place and target, with
 * the camera's projection.
 */
export function viewerFrustum(camera:THREE.Camera,out:THREE.Frustum){
 let c=camera
 if(viewerPin.at&&viewerPin.look){
  pinned.position.copy(viewerPin.at)
  pinned.lookAt(viewerPin.look)
  pinned.updateMatrixWorld()
  pinned.projectionMatrix.copy(camera.projectionMatrix)
  c=pinned
 }
 viewProjection.copy(c.matrixWorld).invert().premultiply(c.projectionMatrix)
 return out.setFromProjectionMatrix(viewProjection)
}
