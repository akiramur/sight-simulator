import type { BuildingCandidate } from '../../utils/buildingPick'

export interface SightTarget {
  lat: number
  lng: number
  label?: string
  address?: string
  footprint?: BuildingCandidate['geometry']
  /** Initial heading (degrees); caller supplies a fallback such as the map heading if omitted. */
  heading?: number
  /** Initial floor (for observatory presets, etc.); defaults to the Sight Mode setting. */
  floor?: number
  /** Marker display height (m); defaults to the building roof at the location, or ground if no building exists. */
  altitude?: number
  source: 'search' | 'click' | 'preset'
}

/** Popup content and its optional location details, which may arrive after opening. */
export function createSightPopupContent(t: SightTarget, onEnter: () => void) {
  const el = document.createElement('div')
  el.className = 'min-w-48 text-sm'
  const title = document.createElement('div')
  title.className = 'min-h-6 pr-8 font-medium'
  const detail = document.createElement('div')
  detail.className = 'mt-0.5 text-xs text-gray-500'
  const setDetails = (label = t.label, address = t.address) => {
    title.textContent = label || address || 'Selected location'
    detail.textContent = address
      ? label && label !== address ? address : ''
      : `${t.lat.toFixed(5)}, ${t.lng.toFixed(5)}`
    detail.hidden = !detail.textContent
  }
  setDetails()
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'mt-2 w-full rounded bg-blue-600 px-3 py-1.5 text-white hover:bg-blue-700'
  btn.textContent = 'Open in Sight Mode'
  btn.addEventListener('click', onEnter)
  el.append(title, detail, btn)
  return { element: el, setDetails }
}
