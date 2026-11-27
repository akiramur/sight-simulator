// Connect the minimap in Sight Mode using the same mapboxgl.Map instance as ExploreMap.
// AppShell handles layout resizing; this module syncs the viewpoint marker with the store and supports click/drag movement.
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
    // Follow the viewpoint if it moves outside the map (for example, after switching a panel preset).
    if (!map.getBounds()?.contains([s.lng, s.lat])) map.easeTo({ center: [s.lng, s.lat], duration: 500 })
  }
  store.subscribe(sync)

  // Click the minimap to move the viewpoint in Sight Mode only; PinLayer handles clicks during Explore.
  map.on('click', (e) => {
    if (store.getState().mode === 'sight') move({ lat: e.lngLat.lat, lng: e.lngLat.lng })
  })

  return {
    /** Call immediately after switching to the minimap to center the viewpoint at a readable top-down zoom. */
    focusView() {
      const s = store.getState()
      map.jumpTo({ center: [s.lng, s.lat], zoom: 16.5, pitch: 0, bearing: 0 })
      sync()
    },
    destroy: () => view.marker.remove(),
  }
}
