// Only Mapbox is loaded at startup. Do not reference Cesium here or from modules imported by this file.
import './styles/main.css'
import { findPreset } from './config'
import { missingRequired } from './env'
import { createSightStore } from './state/store'
import { createAppShell } from './components/AppShell'
import { createExploreMap } from './components/Mapbox/ExploreMap'
import { createSearchBox } from './components/Mapbox/SearchBox'
import { createPinLayer } from './components/Mapbox/PinLayer'
import { createMiniMap } from './components/Mapbox/MiniMap'
import type { SightTarget } from './components/Mapbox/SightPopup'
import { createUrlSync, parseSightHash } from './state/urlSync'

const app = document.getElementById('app')!
const missing = missingRequired()
if (missing) {
  app.innerHTML = `<div class="p-6 text-red-700">${missing}</div>`
} else {
  const sight = createSightStore()
  const shell = createAppShell(app, sight)
  const explore = createExploreMap(shell.exploreEl, () => sight.store.getState().mode === 'explore')
  const mini = createMiniMap(explore, sight)
  shell.attachExplore(explore, mini)
  let useObliqueView = false
  const orientExplore = (target?: SightTarget) => {
    if (sight.store.getState().mode !== 'explore') return
    const search = target?.source === 'search'
    const preset = target?.source === 'preset'
    explore.map.easeTo({
      ...(target && (useObliqueView || search) ? { center: [target.lng, target.lat] as [number, number] } : {}),
      ...(search ? { zoom: 17 } : preset ? { zoom: 16 } : {}),
      pitch: useObliqueView ? 60 : 0,
      bearing: 0,
      duration: 450,
    })
  }
  const pins = createPinLayer(explore.map, {
    onSelect: (t, isBuilding) => {
      if (t.source !== 'click') explore.clearBuildingSelection()
      locations.setPreset(t.source === 'preset' ? findPreset(t.lng, t.lat, t.floor)?.id : undefined)
      useObliqueView = isBuilding || t.source === 'preset'
      orientExplore(t)
    },
    onClear: () => {
      explore.clearBuildingSelection()
      locations.setPreset()
      useObliqueView = false
      orientExplore()
    },
    onEnterSight: (t) => void shell.enterSight({ lat: t.lat, lng: t.lng, heading: t.heading ?? 0, floor: t.floor }),
  })
  sight.store.subscribe((state, previous) => {
    if (state.mode !== 'explore' || previous.mode === 'explore') return
    if (previous.mode === 'sight') pins.clear()
    else orientExplore()
  })
  const locations = createSearchBox(shell.exploreEl, {
    proximity: () => explore.map.getCenter(),
    onSelect: (p) => {
      pins.select({ lat: p.lat, lng: p.lng, label: p.name, address: p.detail, source: 'search' })
    },
    onPresetSelect: pins.selectPreset,
  })
  explore.onClick((p) => {
    pins.select({ ...p, source: 'click' })
  })
  createUrlSync(sight)
  // Open directly in Sight Mode when loaded from a share link (#sight=lat,lng,floor,heading).
  const link = parseSightHash(location.hash)
  if (link) {
    explore.map.jumpTo({ center: [link.lng, link.lat], zoom: 17 })
    void shell.enterSight(link)
  }
  if (import.meta.env.DEV) {
    const w = window as unknown as Record<string, unknown>
    w.__map = explore.map
    w.__store = sight.store
  }
}
