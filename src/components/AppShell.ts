// Manages transitions between Explore (Mapbox) and Sight (Cesium). Never statically import Cesium; load it via cesiumLoader.
import { loadSightView } from '../services/cesiumLoader'
import type { SightHandle, TileReadiness } from './Cesium/SightView' // Type only; removed at runtime.
import type { SightStore } from '../state/store'
import type { ExploreMapHandle } from './Mapbox/ExploreMap'
import { env } from '../env'

// A cold tileset can keep requesting detail after the first buildings are visible.
const COLD_TILE_WAIT_MS = 25000
const EYE_TILE_WAIT_MS = 10000
const RETRY_TILE_WAIT_MS = 90000
const RETRY_TILE_STALL_MS = 15000

export interface Shell {
  /** Explore map container (holds the search box, etc.). */
  exploreEl: HTMLElement
  /** Called after the map is ready. */
  attachExplore(explore: ExploreMapHandle, mini?: { focusView(): void }): void
  enterSight(t: { lat: number; lng: number; heading: number; floor?: number }): Promise<void>
  exitSight(): Promise<void>
}

export function createAppShell(app: HTMLElement, sight: SightStore): Shell {
  const { store, actions } = sight
  // Use clip because overflow-hidden does not prevent programmatic scrolling (focus() or scrollIntoView).
  // This prevents the page from scrolling to an offscreen popup and making the map appear blank.
  app.className = 'relative h-full w-full overflow-clip'
  const exploreEl = document.createElement('div')
  // Preserve Mapbox's mapboxgl-map class by adding/removing classes rather than replacing them (see setMini below).
  exploreEl.className = 'absolute inset-0 overflow-clip'
  const EXPLORE_FULL = ['inset-0']
  const EXPLORE_MINI = ['bottom-4', 'right-4', 'z-30', 'h-52', 'w-72', 'rounded-lg', 'border-2', 'border-white', 'shadow-xl']
  const sightEl = document.createElement('div')
  sightEl.className = 'absolute inset-0 z-20 hidden bg-black opacity-0 transition-opacity duration-500'
  const overlay = document.createElement('div')
  // Transparent blocker that prevents map interaction (such as selecting another point) while loading.
  overlay.className = 'absolute inset-0 z-40 hidden flex-col items-center justify-center gap-3 bg-black/10 text-white'
  app.append(exploreEl, sightEl, overlay)

  const backBtn = document.createElement('button')
  backBtn.type = 'button'
  backBtn.className =
    'absolute right-3 top-3 z-30 hidden rounded-md bg-white/90 px-3 py-1.5 text-sm font-medium text-gray-900 shadow hover:bg-white'
  backBtn.textContent = '← Back to Explore'
  app.append(backBtn)

  // Non-blocking notice shown after descent while tiles around eye level load.
  const hint = document.createElement('div')
  hint.className =
    'pointer-events-none absolute bottom-6 left-1/2 z-30 hidden -translate-x-1/2 items-center gap-2 rounded-lg bg-black/70 px-4 py-2 text-xs text-white shadow'
  const hintText = document.createElement('span')
  hintText.setAttribute('role', 'status')
  const retryBuildings = document.createElement('button')
  retryBuildings.type = 'button'
  retryBuildings.className = 'pointer-events-auto hidden shrink-0 rounded bg-white/20 px-2 py-1 hover:bg-white/30'
  retryBuildings.textContent = 'Retry building tiles'
  hint.append(hintText, retryBuildings)
  app.append(hint)
  const setHint = (message = '', retry = false) => {
    hintText.textContent = message
    hint.classList.toggle('hidden', !message)
    hint.classList.toggle('flex', !!message)
    retryBuildings.classList.toggle('hidden', !retry)
  }

  let explore: ExploreMapHandle | undefined
  let handle: SightHandle | undefined
  let mini: { focusView(): void } | undefined
  let busy = false // Ignore new transitions while an animation is in progress.
  let eyeTiles: AbortController | undefined
  let reloadTilesOnReturn = false

  /** hidden: hidden / ghost: rendered but transparent (preparing in background) / fading: visible but not interactive / live: normal */
  const setSight = (v: 'hidden' | 'ghost' | 'fading' | 'live') => {
    sightEl.classList.toggle('hidden', v === 'hidden')
    sightEl.classList.toggle('opacity-0', v === 'hidden' || v === 'ghost')
    sightEl.classList.toggle('pointer-events-none', v === 'ghost' || v === 'fading')
  }
  /** Shrink the Explore map container into a bottom-right minimap during Sight Mode, reusing the same Map instance. */
  const setMini = (on: boolean) => {
    if (on) {
      if (env.enableMinimap) {
        exploreEl.classList.remove(...EXPLORE_FULL)
        exploreEl.classList.add(...EXPLORE_MINI)
        exploreEl.dataset.mini = '1'
      } else {
        exploreEl.classList.add('hidden') // With VITE_ENABLE_MINIMAP=false, hide Mapbox completely during Sight Mode.
      }
    } else {
      exploreEl.classList.remove(...EXPLORE_MINI, 'hidden')
      exploreEl.classList.add(...EXPLORE_FULL)
      delete exploreEl.dataset.mini
    }
    explore?.map.resize()
    setMapLight(on)
  }
  /** Reduce GPU load in the small top-down minimap by disabling 3D buildings and landmarks in the Standard style. */
  const setMapLight = (light: boolean) => {
    const map = explore?.map
    if (!map) return
    const apply = () => {
      try {
        map.setConfigProperty('basemap', 'show3dObjects', !light)
      } catch {
        // Ignore settings absent from the style; they do not affect rendering.
      }
    }
    if (map.isStyleLoaded()) apply()
    else map.once('style.load', apply)
  }
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

  const showLoading = (text: string) => {
    overlay.replaceChildren()
    const chip = document.createElement('div')
    chip.className = 'flex items-center gap-3 rounded-full bg-black/70 px-5 py-2.5 text-sm shadow-lg'
    const spinner = document.createElement('div')
    spinner.className = 'h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white'
    const label = document.createElement('div')
    label.textContent = text
    chip.append(spinner, label)
    overlay.append(chip)
    overlay.classList.remove('hidden')
    overlay.classList.add('flex')
  }
  const showError = (text: string, onRetry: () => void) => {
    overlay.replaceChildren()
    const msg = document.createElement('div')
    msg.className = 'max-w-md whitespace-pre-line rounded-md bg-black/80 p-4 text-center text-sm'
    msg.textContent = text
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'rounded-md bg-white px-4 py-1.5 text-sm text-gray-900'
    close.textContent = 'Close'
    close.addEventListener('click', hideOverlay)
    const retry = close.cloneNode() as HTMLButtonElement
    retry.textContent = 'Retry'
    retry.addEventListener('click', onRetry)
    const buttons = document.createElement('div')
    buttons.className = 'flex gap-2'
    buttons.append(retry, close)
    overlay.append(msg, buttons)
    overlay.classList.remove('hidden')
    overlay.classList.add('flex')
  }
  const hideOverlay = () => {
    overlay.classList.add('hidden')
    overlay.classList.remove('flex')
  }

  async function watchEyeTiles(live: SightHandle, reload = false) {
    eyeTiles?.abort()
    eyeTiles = new AbortController()
    const { signal } = eyeTiles
    setHint(reload ? 'Retrying nearby buildings…' : 'Loading nearby buildings…')
    let result: TileReadiness
    try {
      if (reload) await live.reloadTiles(signal)
      result = reload
        ? await live.whenTilesLoaded(RETRY_TILE_WAIT_MS, { signal, stallMs: RETRY_TILE_STALL_MS })
        : await live.whenTilesLoaded(EYE_TILE_WAIT_MS, { signal })
    } catch (error) {
      if (signal.aborted) return
      console.warn('Could not reload nearby buildings', error)
      result = 'failed'
    }
    if (signal.aborted) return
    reloadTilesOnReturn = result === 'failed' || result === 'timeout'
    const message = result === 'timeout' ? 'Nearby buildings did not finish loading.'
      : result === 'failed' ? 'Some nearby buildings could not load.' : ''
    setHint(message, reloadTilesOnReturn)
    if (result === 'timeout') {
      // A slow request may still succeed. Watch for completion without polling indefinitely.
      live.onTilesLoaded(signal, () => {
        reloadTilesOnReturn = false
        setHint()
      })
    }
  }

  retryBuildings.addEventListener('click', () => {
    if (!busy && handle && store.getState().mode === 'sight') void watchEyeTiles(handle, true)
  })
  store.subscribe((state, previous) => {
    if (!busy && handle && state.mode === 'sight' && state.tiles !== previous.tiles) void watchEyeTiles(handle)
  })

  const shell: Shell = {
    exploreEl,
    attachExplore(e, m) {
      explore = e
      mini = m
    },

    async enterSight(t) {
      if (busy || store.getState().mode !== 'explore') return // Prevent duplicate launches during a transition or Sight Mode.
      busy = true
      actions.enterSight(t)
      showLoading(handle ? 'Opening Sight Mode…' : 'Loading Sight Mode (3D)…')
      // Move and orient Mapbox toward the target while Cesium prepares, masking its loading time.
      explore?.map.easeTo({ center: [t.lng, t.lat], zoom: 18, pitch: 60, bearing: t.heading, duration: 900 })
      setSight('ghost') // Cesium needs a visible element to measure its size, so show it transparently first.
      try {
        if (!handle) {
          actions.setCesiumStatus('loading')
          const mod = await loadSightView()
          handle = await mod.mountSightView(sightEl, t, sight)
        }
        handle.resume()
        await handle.goTo(t, { aerial: true }) // Start from an aerial position.
        const aerialTiles = await handle.whenTilesLoaded(COLD_TILE_WAIT_MS, { allowPartial: true })
        if (aerialTiles !== 'ready') {
          throw new Error(aerialTiles === 'timeout'
            ? 'The 3D data is taking longer than expected to load.'
            : 'Could not load the 3D data.')
        }
        actions.setCesiumStatus('ready')
        hideOverlay()
        setSight('fading') // Crossfade from Mapbox to Cesium over 400–500ms.
        await sleep(500)
        await handle.descend() // Descend from the aerial position to eye level.
        setSight('live')
        setMini(true)
        actions.setMode('sight')
        mini?.focusView()
        void watchEyeTiles(handle)
        backBtn.classList.remove('hidden')
      } catch (e) {
        console.error('Could not start Sight Mode', e)
        handle?.destroy()
        handle = undefined
        sightEl.replaceChildren()
        setSight('hidden')
        const msg = e instanceof Error ? e.message : String(e)
        actions.setCesiumStatus('error', msg)
        actions.exitSight(undefined, 'ui')
        showError(`Could not start Sight Mode. Check your connection and try again.\n(${msg})`,
          () => void shell.enterSight(t))
      } finally {
        busy = false
      }
    },

    async exitSight() {
      if (busy || store.getState().mode !== 'sight' || !handle) return
      busy = true
      eyeTiles?.abort()
      setHint()
      const v = handle.getView()
      backBtn.classList.add('hidden')
      setSight('fading')
      // Transfer the location and heading changed in Sight Mode back to the map while hidden (restore full map first).
      setMini(false)
      explore?.map.jumpTo({
        center: [v.lng, v.lat],
        bearing: 0,
        pitch: 0,
        zoom: Math.max(explore.map.getZoom(), 17),
      })
      setSight('ghost') // Fade out from opacity 1 to 0.
      await sleep(520)
      if (reloadTilesOnReturn) {
        handle.destroy()
        handle = undefined
        reloadTilesOnReturn = false
      } else handle.pause()
      setSight('hidden')
      actions.exitSight({ lat: v.lat, lng: v.lng, heading: v.heading })
      busy = false
    },
  }
  backBtn.addEventListener('click', () => void shell.exitSight())
  return shell
}
