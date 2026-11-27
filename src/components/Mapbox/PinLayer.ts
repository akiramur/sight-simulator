import mapboxgl from 'mapbox-gl'
import { FLOOR_RANGE, SITES, type Site } from '../../config'
import { lookupClickedPlace } from '../../services/mapboxSearch'
import { buildingTopAt } from './ExploreMap'
import { createSightPopupContent, type SightTarget } from './SightPopup'

export interface PinLayerOptions {
  onSelect?: (t: SightTarget, isBuilding: boolean) => void
  onClear?: () => void
  onEnterSight: (t: SightTarget) => void
}

function dot(color: string, size: number): HTMLElement {
  const el = document.createElement('div')
  el.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)`
  return el
}

export function createPinLayer(map: mapboxgl.Map, opts: PinLayerOptions) {
  let marker: mapboxgl.Marker | undefined
  const removeMarker = () => {
    const previous = marker
    marker = undefined
    previous?.remove()
  }
  const clear = () => {
    removeMarker()
    opts.onClear?.()
  }

  /** Place a selection pin and open its popup; shared by search results, map clicks, and suggested locations. */
  const select = (t: SightTarget, isObservatory = false) => {
    removeMarker()
    const content = createSightPopupContent(t, () => {
      // Preserve the current map heading if none is provided.
      opts.onEnterSight({ ...t, heading: t.heading ?? Math.round((map.getBearing() + 360) % 360) })
    })
    const popup = new mapboxgl.Popup({ className: 'sight-popup', offset: 28, closeButton: true, maxWidth: '280px' })
      .setDOMContent(content.element)
    if (t.source === 'click') {
      let lookup: AbortController | undefined
      let resolved = false
      popup.on('close', () => lookup?.abort())
      popup.on('open', () => {
        if (resolved) return
        lookup = new AbortController()
        const signal = AbortSignal.any([lookup.signal, AbortSignal.timeout(6000)])
        void lookupClickedPlace(t, signal).then(({ label, address }) => {
          if (signal.aborted) return
          content.setDetails(label, address)
          resolved = true
        }).catch(() => {
          // Keep the popup usable with its original label and coordinates.
        })
      })
    }
    // For points on buildings, place the marker at roof height, not ground level (change display height only).
    const altitude = t.altitude ?? buildingTopAt(map, t.lng, t.lat) ?? 0
    popup.setAltitude(altitude)
    const current = new mapboxgl.Marker({ color: '#dc2626', altitude })
      .setLngLat([t.lng, t.lat])
      .setPopup(popup)
      .addTo(map)
    marker = current
    current.getElement().classList.add('explore-pin')
    popup.on('close', () => {
      // On a map click the old popup closes before the new selection is dispatched.
      queueMicrotask(() => {
        if (marker === current && !popup.isOpen()) clear()
      })
    })
    opts.onSelect?.(t, isObservatory || Boolean(t.footprint) || altitude > 0)
    current.togglePopup()
  }

  const selectPreset = (site: Site) => {
    select({
      lat: site.lat, lng: site.lon, label: site.name, heading: site.heading,
      floor: site.floor ?? FLOOR_RANGE.default, source: 'preset',
      // Anchor the popup to the tower's map pin. Its roof can be above the viewport.
      altitude: site.windowOffset === undefined ? undefined : 0,
    }, site.windowOffset !== undefined)
  }

  // Suggested locations (presets); clicking one selects it.
  const presetMarkers = SITES.filter((s) => s.marker !== false).map((s) => {
    const el = dot('#2563eb', 14)
    el.style.cursor = 'pointer'
    el.classList.add('explore-pin')
    el.title = s.name
    el.addEventListener('click', (e) => {
      e.stopPropagation() // Prevent handling this again as an arbitrary map click.
      selectPreset(s)
    })
    return new mapboxgl.Marker({ element: el }).setLngLat([s.lon, s.lat]).addTo(map)
  })

  return {
    select,
    selectPreset,
    clear,
    destroy: () => {
      removeMarker()
      presetMarkers.forEach((m) => m.remove())
    },
  }
}
