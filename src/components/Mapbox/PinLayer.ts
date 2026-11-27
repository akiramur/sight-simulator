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

  /** 選択ピンを置いてポップアップを開く (検索結果・クリック・おすすめ地点で共通) */
  const select = (t: SightTarget) => {
    marker?.remove()
    const popup = new mapboxgl.Popup({ offset: 28, closeButton: true, maxWidth: '280px' }).setDOMContent(
      createSightPopupContent(t, () => {
        // heading 未指定なら今の地図の向きを引き継ぐ
        opts.onEnterSight({ ...t, heading: t.heading ?? Math.round((map.getBearing() + 360) % 360) })
      }),
    )
    // 建物の上の地点は、根元ではなく屋上にマーカーを出す (座標は変えず、表示の高さだけ)
    const altitude = t.altitude ?? buildingTopAt(map, t.lng, t.lat) ?? 0
    popup.setAltitude(altitude)
    marker = new mapboxgl.Marker({ color: '#dc2626', altitude })
      .setLngLat([t.lng, t.lat])
      .setPopup(popup)
      .addTo(map)
    marker.getElement().classList.add('explore-pin')
    marker.togglePopup()
  }

  // おすすめ地点 (プリセット)。クリックで選択扱い
  const presetMarkers = SITES.filter((s) => s.marker !== false).map((s) => {
    const el = dot('#2563eb', 14)
    el.style.cursor = 'pointer'
    el.classList.add('explore-pin')
    el.title = s.name
    el.addEventListener('click', (e) => {
      e.stopPropagation() // 地図クリック(任意地点)として二重に処理しない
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
