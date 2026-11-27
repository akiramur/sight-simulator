// 起動時は Mapbox のみ。cesium はここ(およびこのファイルが import するもの)から参照しない。
import './styles/main.css'
import { missingRequired } from './env'
import { createSightStore } from './state/store'
import { createAppShell } from './components/AppShell'
import { createExploreMap } from './components/Mapbox/ExploreMap'
import { createSearchBox } from './components/Mapbox/SearchBox'
import { createPinLayer } from './components/Mapbox/PinLayer'
import { createMiniMap } from './components/Mapbox/MiniMap'
import { createUrlSync, parseSightHash } from './state/urlSync'

const app = document.getElementById('app')!
const missing = missingRequired()
if (missing) {
  app.innerHTML = `<div class="p-6 text-red-700">${missing}</div>`
} else {
  const sight = createSightStore()
  const shell = createAppShell(app, sight)
  const explore = createExploreMap(shell.exploreEl)
  const mini = createMiniMap(explore, sight)
  shell.attachExplore(explore, mini)
  const pins = createPinLayer(explore.map, {
    onEnterSight: (t) => void shell.enterSight({ lat: t.lat, lng: t.lng, heading: t.heading ?? 0, floor: t.floor }),
  })
  createSearchBox(shell.exploreEl, {
    proximity: () => explore.map.getCenter(),
    onSelect: (p) => {
      explore.map.flyTo({ center: [p.lng, p.lat], zoom: 17, duration: 1200 })
      pins.select({ lat: p.lat, lng: p.lng, label: p.name, source: 'search' })
    },
  })
  explore.onClick((p) => {
    if (sight.store.getState().mode === 'sight') return // 眺望中のクリックは MiniMap が視点移動として扱う
    pins.select({ ...p, source: 'click' })
  })
  createUrlSync(sight)
  // 共有リンク (#sight=lat,lng,floor,heading) で開いたら、そのまま Sight Mode へ入る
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
