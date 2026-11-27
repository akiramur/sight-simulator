import mapboxgl from 'mapbox-gl'

const SIZE = 96 // px (扇形の外接正方形)
const R = 44 // 扇形の半径

/** 視点位置と向きを示すマーカー。FOV を扇形の開き角で表し、heading で回転する */
export function createViewMarker(opts: { onDragEnd: (p: { lat: number; lng: number }) => void }) {
  const el = document.createElement('div')
  el.style.cssText = `width:${SIZE}px;height:${SIZE}px;cursor:grab`
  el.innerHTML = `
    <svg width="${SIZE}" height="${SIZE}" viewBox="${-SIZE / 2} ${-SIZE / 2} ${SIZE} ${SIZE}" style="overflow:visible">
      <path data-wedge fill="rgba(37,99,235,.35)" stroke="#2563eb" stroke-width="1.5" />
      <circle r="6" fill="#2563eb" stroke="#fff" stroke-width="2.5" />
    </svg>`
  const wedge = el.querySelector<SVGPathElement>('[data-wedge]')!

  /** 真上 (北) を向いた扇形。回転は Marker 側 (rotation) に任せる */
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
