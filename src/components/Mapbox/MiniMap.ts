// Sight Mode 中のミニマップ連動。ExploreMap と同じ mapboxgl.Map インスタンスを使う
// (レイアウトの縮小は AppShell。ここは視点マーカーと store の同期、クリック/ドラッグでの視点移動)。
import type { SightStore } from '../../state/store'
import type { ExploreMapHandle } from './ExploreMap'
import { createViewMarker } from './ViewMarker'

export function createMiniMap(explore: ExploreMapHandle, { store, actions }: SightStore) {
  const { map } = explore
  const move = (p: { lat: number; lng: number }) => actions.setPosition(p.lat, p.lng, 'mapbox')
  const view = createViewMarker({ onDragEnd: move })
  view.setVisible(false)
  view.marker.setLngLat([store.getState().lng, store.getState().lat]).addTo(map)

  const sync = () => {
    const s = store.getState()
    const sight = s.mode === 'sight'
    view.setVisible(sight)
    if (!sight) return
    view.set(s.lat, s.lng, s.heading)
    view.setFov(s.fov)
    // 視点が地図の外へ出た (パネルのプリセット切替など) ときは追従する
    if (!map.getBounds()?.contains([s.lng, s.lat])) map.easeTo({ center: [s.lng, s.lat], duration: 500 })
  }
  store.subscribe(sync)

  // ミニマップ上のクリックで視点位置を移動 (Sight 中のみ。探索中のクリックは PinLayer が扱う)
  map.on('click', (e) => {
    if (store.getState().mode === 'sight') move({ lat: e.lngLat.lat, lng: e.lngLat.lng })
  })

  return {
    /** ミニマップ表示へ切り替えた直後に呼ぶ: 視点を中心に、真上から見た見やすい縮尺へ */
    focusView() {
      const s = store.getState()
      map.jumpTo({ center: [s.lng, s.lat], zoom: 16.5, pitch: 0, bearing: 0 })
      sync()
    },
    destroy: () => view.marker.remove(),
  }
}
