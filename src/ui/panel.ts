import { FLOOR_RANGE, FOV_RANGE, SITES } from '../config'
import { SEASON_PRESETS } from '../core/sun'
import type { ImageryStatus } from '../core/tiles'
import { floorToEllipsoidHeight } from '../utils/elevation'

export interface PanelState {
  siteId: string
  floor: number
  heading: number
  fov: number
  autoClear: boolean // Automatically move outside the exterior wall when inside a building.
  date: string // Date in JST, YYYY-MM-DD.
  minutes: number // Time in JST (0–1439 minutes).
  shadow: boolean // Real-time shadows.
  tiles: 'google' | 'plateau' // 3D city dataset to display.
}

export interface PanelHandle {
  /** Reflect values changed externally (floor, heading, etc.) in the panel state and display. */
  sync(next: Partial<PanelState>): void
  setOffset(meters: number | null, checking?: boolean): void
  /** One-line note about the location, building detection, etc. */
  setNote(text: string): void
  setSun(azimuth: number, elevation: number): void
  setTilesMessage(msg: string): void
  setImageryStatus(status: ImageryStatus): void
  setGround(text: string, retry?: boolean): void
  setTiles(source: 'google' | 'plateau'): void
  setTilesBusy(busy: boolean): void
}

export function createPanel(
  root: HTMLElement,
  initial: PanelState,
  onChange: (s: PanelState, changed: keyof PanelState) => void,
  retryGround: () => void,
  onEyeCommit: () => void,
  retryImagery: () => void,
): PanelHandle {
  const state = { ...initial }
  root.className =
    'absolute left-3 top-3 z-10 w-72 space-y-3 rounded-lg bg-black/60 p-3 text-sm text-white backdrop-blur'
  root.innerHTML = `
    <label class="block">Location
      <select id="site" class="mt-1 w-full rounded bg-white/10 p-1">
        ${SITES.map((s) => `<option value="${s.id}" class="text-black">${s.name}</option>`).join('')}
        <option value="custom" class="text-black">Map-selected location</option>
      </select>
    </label>
    <label class="block">3D data
      <select id="tiles" class="mt-1 w-full rounded bg-white/10 p-1">
        <option value="google" class="text-black">Google 3D Tiles (photorealistic)</option>
        <option value="plateau" class="text-black">PLATEAU (buildings and terrain)</option>
      </select>
    </label>
    <div id="tiles-v" class="text-xs text-amber-300"></div>
    <div id="imagery-status" class="hidden space-y-1">
      <div id="imagery-v" role="status" class="text-xs text-amber-300"></div>
      <button id="imagery-retry" type="button" class="hidden rounded bg-white/10 px-2 py-1 text-xs">Retry aerial imagery</button>
    </div>
    <label class="block">Floor: <b id="floor-v"></b>F (<span id="h-v"></span>)
      <input id="floor" type="range" min="${FLOOR_RANGE.min}" max="${FLOOR_RANGE.max}" step="1" class="w-full" />
    </label>
    <label class="block">Heading: <b id="heading-v"></b>°
      <input id="heading" type="range" min="0" max="360" step="1" class="w-full" />
    </label>
    <label class="block">FOV: <b id="fov-v"></b>°
      <input id="fov" type="range" min="${FOV_RANGE.min}" max="${FOV_RANGE.max}" step="1" class="w-full" />
    </label>
    <label class="flex items-center gap-2"><input id="autoClear" type="checkbox" />Move outside buildings automatically</label>
    <div id="ground-v" role="status" class="text-xs text-white/70"></div>
    <button id="ground-retry" type="button" class="hidden rounded bg-white/10 px-2 py-1 text-xs">Retry elevation lookup</button>
    <div id="offset-v" role="status" class="text-xs text-white/70"></div>
    <label class="flex items-center gap-2"><input id="shadow" type="checkbox" />Real-time shadows</label>
    <div class="space-y-1 border-t border-white/20 pt-2">
      <div class="flex items-center justify-between">Date (JST)
        <input id="date" type="date" class="rounded bg-white/10 p-0.5 text-xs" />
      </div>
      <div class="flex gap-1">
        ${SEASON_PRESETS.map((p) => `<button data-date="${p.date}" class="min-w-0 flex-1 rounded bg-white/10 px-1 py-1 text-xs leading-tight hover:bg-white/20">${p.label}</button>`).join('')}
      </div>
      <label class="block">Time: <b id="time-v"></b>
        <input id="minutes" type="range" min="0" max="1439" step="10" class="w-full" />
      </label>
      <div id="sun-v" class="text-xs text-white/70"></div>
    </div>`

  const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>('#' + id)!
  $('ground-retry').addEventListener('click', retryGround)
  $('imagery-retry').addEventListener('click', retryImagery)
  const refresh = () => {
    $<HTMLSelectElement>('site').value = state.siteId
    $<HTMLInputElement>('floor').value = String(state.floor)
    $<HTMLInputElement>('heading').value = String(state.heading)
    $<HTMLInputElement>('fov').value = String(state.fov)
    $('floor-v').textContent = String(state.floor)
    // Eye height above ground. Calculation is centralized in utils/elevation.ts (ground is 0).
    $('h-v').textContent = `${floorToEllipsoidHeight(state.floor, 0).toFixed(1)} m above ground`
    $('heading-v').textContent = String(state.heading)
    $('fov-v').textContent = String(state.fov)
    $<HTMLInputElement>('autoClear').checked = state.autoClear
    $<HTMLInputElement>('shadow').checked = state.shadow
    $<HTMLSelectElement>('tiles').value = state.tiles
    $<HTMLInputElement>('date').value = state.date
    $<HTMLInputElement>('minutes').value = String(state.minutes)
    $('time-v').textContent = `${String(Math.floor(state.minutes / 60)).padStart(2, '0')}:${String(state.minutes % 60).padStart(2, '0')}`
  }
  const bind = (id: string, key: keyof PanelState, num: boolean) =>
    $<HTMLInputElement>(id).addEventListener('input', (e) => {
      const v = (e.target as HTMLInputElement).value
      ;(state as unknown as Record<string, string | number>)[key] = num ? Number(v) : v
      refresh()
      onChange({ ...state }, key)
    })
  bind('site', 'siteId', false)
  bind('floor', 'floor', true)
  bind('heading', 'heading', true)
  bind('fov', 'fov', true)
  for (const id of ['floor', 'heading']) {
    const slider = $(id)
    slider.addEventListener('change', onEyeCommit)
    slider.addEventListener('pointercancel', onEyeCommit)
    slider.addEventListener('blur', onEyeCommit)
  }
  bind('minutes', 'minutes', true)
  bind('tiles', 'tiles', false)
  $<HTMLInputElement>('shadow').addEventListener('change', (e) => {
    state.shadow = (e.target as HTMLInputElement).checked
    onChange({ ...state }, 'shadow')
  })
  $<HTMLInputElement>('date').addEventListener('input', (e) => {
    const v = (e.target as HTMLInputElement).value
    if (!v) return
    state.date = v
    onChange({ ...state }, 'date')
  })
  root.querySelectorAll<HTMLButtonElement>('button[data-date]').forEach((b) =>
    b.addEventListener('click', () => {
      state.date = b.dataset.date!
      refresh()
      onChange({ ...state }, 'date')
    }),
  )
  $<HTMLInputElement>('autoClear').addEventListener('change', (e) => {
    state.autoClear = (e.target as HTMLInputElement).checked
    onChange({ ...state }, 'autoClear')
  })
  refresh()

  return {
    sync(next) {
      Object.assign(state, next)
      refresh()
    },
    setGround(text, retry = false) {
      $('ground-v').textContent = `Ground: ${text}`
      $('ground-retry').classList.toggle('hidden', !retry)
    },
    setTilesMessage(msg) {
      $('tiles-v').textContent = msg
    },
    setImageryStatus(status) {
      $('imagery-v').textContent = status === 'failed'
        ? 'Aerial imagery could not load. Check your connection and access to Bing Maps Aerial (ion asset 2).'
        : status === 'loading' ? 'Loading aerial imagery…' : ''
      $('imagery-status').classList.toggle('hidden', status === 'idle')
      $('imagery-retry').classList.toggle('hidden', status !== 'failed')
    },
    setTiles(source) {
      state.tiles = source
      $<HTMLSelectElement>('tiles').value = source
    },
    setTilesBusy(busy) {
      $<HTMLSelectElement>('tiles').disabled = busy
    },
    setSun(azimuth, elevation) {
      $('sun-v').textContent =
        elevation > 0
          ? `Sun: azimuth ${azimuth.toFixed(1)}° / elevation ${elevation.toFixed(1)}°`
          : `Sun: below the horizon (elevation ${elevation.toFixed(1)}°)`
    },
    setNote(text) {
      $('offset-v').textContent = text
    },
    setOffset(meters, checking = false) {
      $('offset-v').textContent = !state.autoClear
        ? ''
        : checking
          ? 'Checking for a view outside the building…'
          : meters === null
            ? 'No outside viewpoint within 40 m. Move the viewpoint on the map.'
            : meters === 0
              ? 'Outside the building.'
              : `Moved ${meters.toFixed(0)} m forward to clear the building.`
    },
  }
}
