import * as THREE from 'three'
import type {BirdSource} from '@bird/model'

/** The areas of the concept (design/concept.md, plan C): each exhibit belongs to one. */
export type Area='satoyama'|'wetland'|'winter'|'lake'|'asia'|'tropics'|'africa'|'shore'

/**
 * One bird's place: its scenery (a tree, a stand, a mud bar ...) and the actors that live there, built from
 * bird-kit's runtime (bird-kit/src/bird, imported as @bird/...). Coordinates are the exhibit's own: World puts the
 * object at (def.at x, def.y, def.at z) turned by def.yaw. The ground and the water round it are the world's
 * (src/site): the exhibit brings only what the world does not draw.
 */
export interface Exhibit{
 object:THREE.Object3D
 /** t: seconds on the world clock (it only runs on); dt: seconds since the last call */
 update(t:number,dt:number):void
 /**
  * work to do once before it is seen (the parrots' lick search), a slice of at most about `ms` per call; true when
  * nothing is left. The world calls it on frames the exhibit is not updated (hidden or thinned), one exhibit a frame.
  */
 prepare?(ms:number):boolean
 /** development: its birds' complete lick searches, to save (scripts/bake-licks.mjs) */
 bakes?():{key:string,search:unknown}[]
 dispose?():void
 /** development: what the capture scripts read (where each bird is and what it does) */
 state?():unknown
}

export interface ExhibitDef{
 key:string
 area:Area
 /** the GLBs it needs: bird ids (public/bird-<id>.glb) */
 files:string[]
 /**
  * saved lick searches it starts from (public/<name>, a LickBakeFile: scripts/bake-licks.mjs writes them). A missing
  * or stale file only means the search runs as before.
  */
 bakes?:string[]
 /** where it stands: x, z (metres, world) */
 at:[number,number]
 /** turn about +Y (radians) */
 yaw:number
 /**
  * the height of its base (layout-v3.json exhibits[].y): the ground its birds stand on, or the floor of its water
  * (a wader's water surface is y + its wading depth, which is where the world's water is)
  */
 y?:number
 build(src:Record<string,BirdSource>):Exhibit
}

/** every mesh under it casts and takes shadows */
export function shadows(o:THREE.Object3D,cast=true,receive=true){
 o.traverse(m=>{if((m as THREE.Mesh).isMesh){m.castShadow=cast;m.receiveShadow=receive}})
 return o
}
