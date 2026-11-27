import * as Cesium from 'cesium'

/**
 * リアルタイムの影 (シャドウマップ) の ON/OFF。
 * 太陽方向は sun.ts が DirectionalLight で設定する (SunLight だと影の向きが時刻変更に追従しなかった)。
 * 注意: Google 3D Tiles には撮影時の影が焼き込まれているため、実時間の影とは二重になる。
 */
export function setShadows(viewer: Cesium.Viewer, tilesets: Cesium.Cesium3DTileset[], on: boolean): void {
  viewer.shadows = on
  const mode = on ? Cesium.ShadowMode.ENABLED : Cesium.ShadowMode.DISABLED
  for (const ts of tilesets) ts.shadows = mode
  // 注意: viewer.terrainShadows は globe が無いと例外になるため、globe がある場合だけ直接設定する。
  // 地面は影を受けるだけ (RECEIVE_ONLY)
  if (viewer.scene.globe) {
    viewer.scene.globe.shadows = on ? Cesium.ShadowMode.RECEIVE_ONLY : Cesium.ShadowMode.DISABLED
  }

  configureShadowMap(viewer)
  viewer.scene.requestRender()
}

/** シャドウマップの設定。光の更新 (sun.ts の applySun) のたびにも再適用する */
export function configureShadowMap(viewer: Cesium.Viewer): void {
  const map = viewer.shadowMap
  if (!viewer.shadows || !map) return
  map.size = 4096
  map.softShadows = true
  map.maximumDistance = 3000 // 視界内の影を描く距離 (m)。遠いほど解像度が薄まる
  map.darkness = 0.45 // 0=真っ黒、1=影なし
}
