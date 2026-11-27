export interface SightTarget {
  lat: number
  lng: number
  label?: string
  /** Initial heading (degrees); caller supplies a fallback such as the map heading if omitted. */
  heading?: number
  /** Initial floor (for observatory presets, etc.); defaults to the Sight Mode setting. */
  floor?: number
  /** Marker display height (m); defaults to the building roof at the location, or ground if no building exists. */
  altitude?: number
  source: 'search' | 'click' | 'preset'
}

/** Popup content (DOM). The button only calls onEnter; transition logic lives elsewhere. */
export function createSightPopupContent(t: SightTarget, onEnter: () => void): HTMLElement {
  const el = document.createElement('div')
  el.className = 'min-w-48 text-sm'
  const title = document.createElement('div')
  title.className = 'font-medium'
  title.textContent = t.label ?? '選択した地点'
  const coord = document.createElement('div')
  coord.className = 'mt-0.5 text-xs text-gray-500'
  coord.textContent = `${t.lat.toFixed(5)}, ${t.lng.toFixed(5)}`
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'mt-2 w-full rounded bg-blue-600 px-3 py-1.5 text-white hover:bg-blue-700'
  btn.textContent = 'この地点の眺望を見る（Sight Mode）'
  btn.addEventListener('click', onEnter)
  el.append(title, coord, btn)
  return el
}
