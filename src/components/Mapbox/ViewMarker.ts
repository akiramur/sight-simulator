import mapboxgl from 'mapbox-gl'

const SIZE = 96 // px (bounding square of the sector).
const R = 44 // Sector radius.

/** Marker for viewpoint and heading. FOV is shown as a sector angle, rotated by heading. */
export function createViewMarker(opts: { onDragEnd: (p: { lat: number; lng: number }) => void }) {
  const el = document.createElement('div')
  el.style.cssText = `width:${SIZE}px;height:${SIZE}px;cursor:grab`
  el.innerHTML = `
    <svg width="${SIZE}" height="${SIZE}" viewBox="${-SIZE / 2} ${-SIZE / 2} ${SIZE} ${SIZE}" style="overflow:visible">
      <path data-wedge fill="rgba(37,99,235,.35)" stroke="#2563eb" stroke-width="1.5" />
      <circle r="6" fill="#2563eb" stroke="#fff" stroke-width="2.5" />
    </svg>`
  const wedge = el.querySelector<SVGPathElement>('[data-wedge]')!

  /** Sector points north by default; rotation is handled by the Marker. */
  const setFov = (fovDeg: number) => {
    const a = (fovDeg / 2) * (Math.PI / 180)
    const x = Math.sin(a) * R
    const y = -Math.cos(a) * R
    wedge.setAttribute('d', `M0 0 L${-x} ${y} A${R} ${R} 0 0 1 ${x} ${y} Z`)
  }
  setFov(55)

  const marker = new mapboxgl.Marker({ element: el, draggable: true, rotationAlignment: 'map', pitchAlignment: 'map' })
  marker.on('dragend', () => {
    const p = marker.getLngLat()
    opts.onDragEnd({ lat: p.lat, lng: p.lng })
  })

  return {
    marker,
    setFov,
    set(lat: number, lng: number, heading: number) {
      marker.setLngLat([lng, lat]).setRotation(heading)
    },
    setVisible(v: boolean) {
      el.style.display = v ? '' : 'none'
    },
  }
}
