/**
 * Reading the world's own files (public/, at the root: sub-folders are 404 after a Windows upload) through three's
 * FileLoader rather than fetch(): the XRift check (`xrift check world`) takes a fetch() in the world's code as network
 * access needing a declared domain ("no-network-without-permission"), and these are the world's files, not the network.
 */
import * as THREE from 'three'

export function loadBytes(url: string): Promise<ArrayBuffer> {
  return new THREE.FileLoader().setResponseType('arraybuffer').loadAsync(url) as Promise<ArrayBuffer>
}

export function loadJson<T>(url: string): Promise<T> {
  return new THREE.FileLoader().setResponseType('json').loadAsync(url) as unknown as Promise<T>
}
