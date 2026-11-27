import mapboxgl from 'mapbox-gl'
import { SITES } from '../../config'
import { buildingTopAt } from './ExploreMap'
import { createSightPopupContent, type SightTarget } from './SightPopup'

export interface PinLayerOptions {
  onEnterSight: (t: SightTarget) => void
}

function dot(color: string, size: number): HTMLElement {
  const el = document.createElement('div')
  el.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)`
  return el
}

export function createPinLayer(map: mapboxgl.Map, opts: PinLayerOptions) {
  let marker: mapboxgl.Marker | undefined

  /** Place a selection pin and open its popup; shared by search results, map clicks, and suggested locations. */
  const select = (t: SightTarget) => {
    marker?.remove()
    const popup = new mapboxgl.Popup({ offset: 28, closeButton: true, maxWidth: '280px' }).setDOMContent(
      createSightPopupContent(t, () => {
        // Preserve the current map heading if none is provided.
        opts.onEnterSight({ ...t, heading: t.heading ?? Math.round((map.getBearing() + 360) % 360) })
      }),
    )
    // For points on buildings, place the marker at roof height, not ground level (change display height only).
    const altitude = t.altitude ?? buildingTopAt(map, t.lng, t.lat) ?? 0
    popup.setAltitude(altitude)
    marker = new mapboxgl.Marker({ color: '#dc2626', altitude })
      .setLngLat([t.lng, t.lat])
      .setPopup(popup)
      .addTo(map)
    marker.getElement().classList.add('explore-pin')
    marker.togglePopup()
  }

  // Suggested locations (presets); clicking one selects it.
  const presetMarkers = SITES.filter((s) => s.marker !== false).map((s) => {
    const el = dot('#2563eb', 14)
    el.style.cursor = 'pointer'
    el.classList.add('explore-pin')
    el.title = s.name
    el.addEventListener('click', (e) => {
    e.stopPropagation() // Prevent handling this again as an arbitrary map click.
      select({ lat: s.lat, lng: s.lon, label: s.name, heading: s.heading, floor: s.floor, source: 'preset' })
    })
    return new mapboxgl.Marker({ element: el }).setLngLat([s.lon, s.lat]).addTo(map)
  })

  return {
    select,
    clear: () => {
      marker?.remove()
      marker = undefined
    },
    destroy: () => {
      marker?.remove()
      presetMarkers.forEach((m) => m.remove())
    },
  }
}
