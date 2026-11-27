import * as Cesium from 'cesium'

/**
 * Toggle real-time shadows (shadow maps).
 * sun.ts sets the sun direction with DirectionalLight (SunLight did not update shadow direction when time changed).
 * Note: Google 3D Tiles include shadows from capture time, so real-time shadows may appear doubled.
 */
export function setShadows(viewer: Cesium.Viewer, tilesets: Cesium.Cesium3DTileset[], on: boolean): void {
  viewer.shadows = on
  const mode = on ? Cesium.ShadowMode.ENABLED : Cesium.ShadowMode.DISABLED
  for (const ts of tilesets) ts.shadows = mode
  // viewer.terrainShadows throws if there is no globe, so set it only when a globe exists.
  // Ground only receives shadows (RECEIVE_ONLY).
  if (viewer.scene.globe) {
    viewer.scene.globe.shadows = on ? Cesium.ShadowMode.RECEIVE_ONLY : Cesium.ShadowMode.DISABLED
  }

  configureShadowMap(viewer)
  viewer.scene.requestRender()
}

/** Configure the shadow map. Reapply whenever the light changes via sun.ts applySun. */
export function configureShadowMap(viewer: Cesium.Viewer): void {
  const map = viewer.shadowMap
  if (!viewer.shadows || !map) return
  map.size = 4096
  map.softShadows = true
  map.maximumDistance = 3000 // Shadow rendering distance (m); farther distances reduce resolution.
  map.darkness = 0.45 // 0 = black, 1 = no shadow.
}
