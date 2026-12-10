import { Vector3 } from 'three'

/**
 * 設計の太陽（design/structure-v2.md §1、layout-v3.json の sun）。
 * 11 月末の朝 8 時すぎ：方位 125°（北＝-Z から時計回り、東南東）、高さ 18°。見る場所はどれも北か西を向き、日を背にする。
 * 空の明るさと遠くの山の当たり方はこれに合わせる。directionalLight はまだ v2 の位置（高さ 60°）で、灰色の箱を v3 にする段で合わせる。
 */
export const SUN_AZIMUTH_DEG = 125
export const SUN_ELEVATION_DEG = 18

const az = (SUN_AZIMUTH_DEG * Math.PI) / 180
const el = (SUN_ELEVATION_DEG * Math.PI) / 180
/** 太陽へ向かう単位ベクトル（ワールド座標） */
export const SUN_DIR = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el))
