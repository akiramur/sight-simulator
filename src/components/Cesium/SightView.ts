import '../../styles/main.css'
import * as Cesium from 'cesium'
import { findPreset, FLOOR_RANGE, FOV_RANGE, SITES } from '../../config'
import { createViewer } from '../../core/viewer'
import { getTerrainHeight, resolveGroundHeight } from '../../core/groundHeight'
import { setEye } from '../../core/eyeCamera'
import { findClearOffset, offsetLonLat } from '../../core/clearance'
import { hideOwnBuilding } from '../../core/ownBuilding'
import { applySun, brightnessFromElevation, sunAzEl } from '../../core/sun'
import { setShadows } from '../../core/shadows'
import { createTilesManager } from '../../core/tiles'
import { floorToHeight } from '../../core/eyeCamera'
import { createSightStore, type SightStore } from '../../state/store'
import { heightToFloor, liftAboveSurface } from '../../utils/elevation'
import { normalizeHeading } from '../../utils/geo'
import { createPanel, type PanelHandle, type PanelState } from '../../ui/panel'
import { createUsageBox } from '../../ui/usage'
import { measureFps } from '../../core/perf'
import { startUsageTracking } from '../../core/usage'

function todayJst(): string {
  const d = new Date(Date.now() + 9 * 3600 * 1000)
  return d.toISOString().slice(0, 10)
}

/** Sight Mode の視点 (Mapbox との受け渡し用) */
export interface SightEntry {
  lat: number
  lng: number
  heading: number
  floor?: number
}

export interface SightHandle {
  /** 指定地点・向きへ視点を移す (プリセットと同じ座標ならそのプリセット扱い) */
  goTo(v: SightEntry, opts?: { aerial?: boolean }): Promise<void>
  /** 俯瞰位置 (aerial 指定の goTo 後) から目線位置へ降下する。終了で Promise が解決 */
  descend(durationSec?: number): Promise<void>
  /** 表示中のタイルが揃うまで待つ (timeoutMs で打ち切り) */
  whenTilesLoaded(timeoutMs?: number): Promise<void>
  /** 現在の視点 (Mapbox へ戻すときに使う) */
  getView(): { lat: number; lng: number; heading: number; floor: number }
  /** 描画ループを止める (探索中。Viewer は破棄せず使い回す) */
  pause(): void
  resume(): void
}

const CUSTOM_ID = 'custom'
const AERIAL_HEIGHT = 200 // 俯瞰位置の目線からの高さ (m)。pitch -45° で対象の真上手前から見下ろす
const EPS = 1e-6
/** カメラがこの距離 (m) 以上動いていたら、ユーザーが Cesium 上で動かしたとみなす */
const MOVED_EPS_M = 0.5
/** 操作が止まってからこの時間 (ms) 待って 1 回だけ同期・内外判定する */
const MOVED_DEBOUNCE_MS = 400

export async function mountSightView(
  app: HTMLElement,
  entry?: SightEntry,
  sight?: SightStore, // 共有 store。単体起動 (sight.html) では内部に自前の store を作る
): Promise<SightHandle> {
  const { store, actions } = sight ?? createSightStore()
  startUsageTracking()
  const cesiumEl = document.createElement('div')
  cesiumEl.className = 'h-full w-full'
  const panelEl = document.createElement('div')
  app.append(cesiumEl, panelEl)

  const { viewer, terrain } = await createViewer(cesiumEl)

  const presetAt = (lng: number, lat: number, floor?: number) => findPreset(lng, lat, floor, EPS)
  const start = entry ? presetAt(entry.lng, entry.lat, entry.floor) : undefined
  // 現在の視点位置。プリセット選択中はそのプリセットの座標、地図から来たときは任意の座標
  let pos = entry ? { lon: entry.lng, lat: entry.lat } : { lon: SITES[0].lon, lat: SITES[0].lat }
  const here = () => ({ id: state.siteId, lon: pos.lon, lat: pos.lat })
  /** 現在の視点を store へ公開 (origin: cesium。自分の更新は購読側で無視される) */
  const publish = () => {
    actions.setPosition(pos.lat, pos.lon, 'cesium')
    actions.setFloor(state.floor, 'cesium')
    actions.setHeading(state.heading, 'cesium')
  }

  const state: PanelState = {
    siteId: entry ? (start?.id ?? CUSTOM_ID) : SITES[0].id,
    floor: entry?.floor ?? start?.floor ?? FLOOR_RANGE.default,
    heading: entry ? entry.heading : SITES[0].heading,
    fov: FOV_RANGE.default,
    autoClear: true,
    date: todayJst(),
    minutes: 12 * 60,
    shadow: false,
    tiles: store.getState().tiles, // 既定は VITE_SIGHT_DEFAULT_TILES (実際の読み込みは起動時に下で行う)
  }
  let groundHeight = 0
  // 描画している地形 (World Terrain) の高さ。PLATEAU は地形 (globe) を描くため、低い階でカメラが地形の下に潜らないよう下限にする
  let surfaceHeight: number | undefined
  const surfaceFloor = () => (state.tiles === 'plateau' ? surfaceHeight : undefined)
  /** 階数 → 実際にカメラを置く楕円体高 (PLATEAU のときは描画地形の上に収める) */
  const eyeHeightOf = (floor: number) => liftAboveSurface(floorToHeight(floor, groundHeight), surfaceFloor())
  const fetchSurface = async (lon: number, lat: number): Promise<number | undefined> => {
    if (!terrain) return undefined
    try {
      return await getTerrainHeight(terrain, lon, lat)
    } catch {
      return undefined // 取得できなければ下限なし (従来どおり)
    }
  }
  const tiles = createTilesManager(viewer, terrain)

  let panel: PanelHandle | undefined
  /** 「地面: …→ 目線 楕円体高」の表示。PLATEAU の地形に合わせて持ち上げているときは、その量も示す */
  const refreshGroundLabel = () => {
    const s = store.getState()
    if (s.eyeHeight === null) return
    const placed = eyeHeightOf(state.floor)
    const lift = placed - s.eyeHeight
    const note = lift > 0.05 ? `（PLATEAU の地形より低いため +${lift.toFixed(1)}m 持ち上げ）` : ''
    panel?.setGround(`${s.groundNote} → 目線 楕円体高 ${placed.toFixed(1)}m${note}`)
  }
  const updateSun = () => {
    const site = here()
    const time = applySun(viewer, state.date, state.minutes)
    const { azimuth, elevation } = sunAzEl(site.lon, site.lat, time)
    panel?.setSun(azimuth, elevation)
    tiles.shader()?.setUniform('u_brightness', brightnessFromElevation(elevation))
    viewer.scene.requestRender()
  }
  // Google の押し出し判定中に保つ「直前の位置」。判定結果で更新する (地点を変えたら破棄)
  let held: { siteId: string; lon: number; lat: number } | undefined
  let token = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let aerialPending = false // true の間は地面高の解決後に目線位置ではなく俯瞰位置へ置く
  // プログラムでカメラを置いた直後の位置。これと違う位置で camera.moveEnd が来たら、ユーザーが Cesium 上で動かしたと判断する
  let placedAt = Cesium.Cartesian3.clone(viewer.camera.positionWC)
  const markPlaced = () => {
    placedAt = Cesium.Cartesian3.clone(viewer.camera.positionWC, placedAt)
  }
  const place = (s: Parameters<typeof setEye>[1]) => {
    setEye(viewer, s)
    markPlaced()
    viewer.scene.requestRender() // requestRenderMode: FOV など camera 以外の変更も反映する
  }
  const apply = () => {
    refreshGroundLabel()
    const site = here()
    const base = { lon: site.lon, lat: site.lat, groundHeight, ...state, surfaceHeight: surfaceFloor() }
    const useHeld = state.tiles === 'google' && state.autoClear && held?.siteId === site.id
    // 判定中は直前の位置のまま向きだけ変える (地点の座標が建物の内側でも、一瞬の空白を出さない)
    place(useHeld ? { ...base, lon: held!.lon, lat: held!.lat } : base)
    clearTimeout(timer)
    const my = ++token
    const plateau = state.tiles === 'plateau' ? tiles.plateau() : undefined
    if (plateau) {
      held = undefined
      // PLATEAU は建物が 1 棟ずつ別の部品なので、カメラのある建物だけを消して元の座標から見る
      panel?.setNote('建物の内外を判定中…')
      timer = setTimeout(async () => {
        const n = await hideOwnBuilding(viewer, plateau, site.lon, site.lat, eyeHeightOf(state.floor))
        viewer.scene.requestRender() // 非表示 (スタイル) の変更を反映
        if (my !== token) return
        panel?.setNote(n === 0 ? '建物の外側（非表示なし）' : `カメラのある建物 ${n} 棟を非表示`)
      }, 300)
      return
    }
    if (!state.autoClear) {
      held = undefined
      panel?.setOffset(0)
      return
    }
    panel?.setOffset(0, true)
    // スライダー操作中の連続判定を避けるためデバウンス。古い結果は破棄する
    timer = setTimeout(async () => {
      const h = floorToHeight(state.floor, groundHeight)
      const off = await findClearOffset(viewer, site.lon, site.lat, h, state.heading)
      if (my !== token) return
      panel?.setOffset(off)
      const p = offsetLonLat(site.lon, site.lat, state.heading, off ?? 0)
      held = off === null ? undefined : { siteId: site.id, ...p }
      if (off) place({ ...base, forwardOffset: off })
      else place(base) // 押し出し不要 (または不能) なら元の座標へ
    }, 300)
  }
  const loadGround = async () => {
    const site = here()
    const at = pos
    const [g, surface] = await Promise.all([
      resolveGroundHeight(terrain, site.lon, site.lat),
      fetchSurface(site.lon, site.lat),
    ])
    if (at !== pos) return // 取得中に別の地点へ切り替わった
    groundHeight = g.height
    surfaceHeight = surface
    actions.setGround(g.height, g.detail) // store が eyeHeight を導出。表示は下の subscribe が更新
    if (aerialPending) placeAerial()
    else apply()
  }
  /** 遷移の見せ場用: 対象の手前上空から見下ろす位置にカメラを置く (apply はしない) */
  const placeAerial = () => {
    const eye = eyeHeightOf(state.floor)
    const back = offsetLonLat(pos.lon, pos.lat, state.heading + 180, AERIAL_HEIGHT)
    viewer.camera.setView({
      destination: Cesium.Cartesian3.fromDegrees(back.lon, back.lat, eye + AERIAL_HEIGHT),
      orientation: { heading: Cesium.Math.toRadians(state.heading), pitch: Cesium.Math.toRadians(-45), roll: 0 },
    })
    const f = viewer.camera.frustum
    if (f instanceof Cesium.PerspectiveFrustum) f.fov = Cesium.Math.toRadians(state.fov)
    markPlaced()
  }

  /**
   * ユーザーが Cesium 上でカメラを動かした (ドラッグ・ホイール等) あとの同期。
   * 動かした先を現在地とし (store → ミニマップが追従)、以降のスライダー操作はその場所を基準にする。
   * カメラ自体は動かさない (動かした位置・高さのまま。階数だけ新しい地面からの高さに更新する)
   */
  let movedTimer: ReturnType<typeof setTimeout> | undefined
  /** 操作中の連続 moveEnd (ホイールなど) をまとめ、止まってから 1 回だけ同期する */
  const onUserMovedDebounced = () => {
    clearTimeout(movedTimer)
    movedTimer = setTimeout(() => void onUserMoved(), MOVED_DEBOUNCE_MS)
  }
  const onUserMoved = async () => {
    const c = viewer.camera.positionCartographic
    markPlaced()
    pos = { lon: Cesium.Math.toDegrees(c.longitude), lat: Cesium.Math.toDegrees(c.latitude) }
    const at = pos
    state.siteId = CUSTOM_ID
    state.floor = heightToFloor(c.height, groundHeight) // 地面高は直前の場所のもの。下で解決し直す
    held = undefined
    panel?.sync({ siteId: state.siteId, floor: state.floor })
    publish()
    updateSun()
    const [g, surface] = await Promise.all([
      resolveGroundHeight(terrain, at.lon, at.lat),
      fetchSurface(at.lon, at.lat),
    ])
    if (at !== pos) return // 解決中にさらに動かした・別の地点へ切り替わった
    groundHeight = g.height
    surfaceHeight = surface
    actions.setGround(g.height, g.detail)
    const h = viewer.camera.positionCartographic.height
    state.floor = heightToFloor(h, groundHeight)
    panel?.sync({ floor: state.floor })
    actions.setFloor(state.floor, 'cesium')
    const plateau = state.tiles === 'plateau' ? tiles.plateau() : undefined
    if (plateau) {
      panel?.setNote('建物の内外を判定中…')
      const n = await hideOwnBuilding(viewer, plateau, at.lon, at.lat, h)
      viewer.scene.requestRender()
      if (at === pos) panel?.setNote(n === 0 ? '建物の外側（非表示なし）' : `カメラのある建物 ${n} 棟を非表示`)
    }
  }

  panel = createPanel(panelEl, state, (s, changed) => {
    Object.assign(state, s)
    // パネルの操作を store へ反映 (origin: ui)
    if (changed === 'floor') actions.setFloor(state.floor, 'ui')
    else if (changed === 'heading') actions.setHeading(state.heading, 'ui')
    else if (changed === 'fov') actions.setFov(state.fov, 'ui')
    else if (changed === 'tiles') actions.patch({ tiles: state.tiles })
    else if (changed === 'autoClear') actions.patch({ autoClear: state.autoClear })
    else if (changed === 'shadow') actions.patch({ shadow: state.shadow })
    else if (changed === 'date') actions.patch({ date: state.date })
    else if (changed === 'minutes') actions.patch({ minutes: state.minutes })
    if (changed === 'shadow') {
      setShadows(viewer, tiles.all(), state.shadow)
      return
    }
    if (changed === 'tiles') {
      panel?.setTilesMessage('読み込み中…')
      void tiles.set(state.tiles).then((err) => {
        if (err) {
          state.tiles = tiles.current() ?? state.tiles // 失敗時は元のデータに戻す
          actions.patch({ tiles: state.tiles })
        }
        if (!err) {
          setShadows(viewer, tiles.all(), state.shadow) // 新しいタイルにも影設定を反映
          updateSun() // 初めて読み込んだ Google タイルにも明るさを反映
        }
        viewer.scene.requestRender() // show の切替を反映
        panel?.setTilesMessage(err ?? '')
        panel?.setTiles(state.tiles)
        apply()
      })
      return
    }
    if (changed === 'date' || changed === 'minutes') {
      updateSun()
      return
    }
    if (changed === 'siteId') {
      const next = SITES.find((x) => x.id === s.siteId)
      if (next) {
        pos = { lon: next.lon, lat: next.lat }
        state.heading = next.heading
        state.floor = next.floor ?? FLOOR_RANGE.default // 地点ごとの初期階数 (未指定は既定)
        panel?.sync({ heading: state.heading, floor: state.floor })
      } // 'custom' を手動で選んだ場合は直近の任意地点のまま
      held = undefined
      publish()
      updateSun()
      void loadGround()
    } else apply()
  })
  createUsageBox(panelEl)
  actions.patch({
    tiles: state.tiles,
    autoClear: state.autoClear,
    date: state.date,
    minutes: state.minutes,
    shadow: state.shadow,
  })
  publish()
  store.subscribe((s, prev) => {
    // 階数・地面高が変わったら、目線の楕円体高を表示に反映
    if (s.eyeHeight !== null && s.eyeHeight !== prev.eyeHeight) refreshGroundLabel()
  })
  updateSun()
  // 選択中のデータを読み込む (Google は使うときに初めて作る)。読み込めなければもう一方で続ける
  // (例: Google が 429 のときは PLATEAU)。両方失敗しても眺望モード自体は開く
  panel?.setTilesMessage('読み込み中…')
  const wanted = state.tiles
  const label = (t: 'google' | 'plateau') => (t === 'plateau' ? 'PLATEAU' : 'Google')
  const err = await tiles.set(wanted)
  let message = ''
  if (err) {
    const other = wanted === 'plateau' ? 'google' : 'plateau'
    const fallbackErr = await tiles.set(other)
    message = fallbackErr
      ? `${err} / ${fallbackErr}`
      : `${label(wanted)} を読み込めなかったため ${label(other)} で表示しています (${err})`
  }
  const shown = tiles.current()
  if (shown) {
    state.tiles = shown
    actions.patch({ tiles: shown })
    setShadows(viewer, tiles.all(), state.shadow)
    updateSun() // 明るさのシェーダーは Google タイルを作った後でないと反映先がない
  }
  panel?.setTilesMessage(message)
  panel?.setTiles(state.tiles)
  await loadGround()

  if (import.meta.env.DEV) {
    viewer.scene.debugShowFramesPerSecond = true
    const w = window as unknown as { __viewer: typeof viewer; __measureFps: typeof measureFps }
    w.__viewer = viewer
    ;(w as unknown as { __Cesium: typeof Cesium }).__Cesium = Cesium
    w.__measureFps = measureFps
    ;(w as unknown as { __ground: (lon: number, lat: number) => Promise<number> }).__ground = (lon, lat) =>
      getTerrainHeight(terrain, lon, lat)
    ;(w as unknown as { __sunAzEl: typeof sunAzEl }).__sunAzEl = sunAzEl
  }

  const handle: SightHandle = {
    goTo(v, opts) {
      aerialPending = opts?.aerial === true
      const preset = presetAt(v.lng, v.lat, v.floor)
      pos = { lon: v.lng, lat: v.lat }
      state.siteId = preset?.id ?? CUSTOM_ID
      state.heading = v.heading
      state.floor = v.floor ?? preset?.floor ?? state.floor
      held = undefined
      panel?.sync({ siteId: state.siteId, heading: state.heading, floor: state.floor })
      publish()
      updateSun()
      return loadGround()
    },
    descend(durationSec = 1.4) {
      aerialPending = false
      clearTimeout(timer)
      return new Promise<void>((resolve) => {
        const done = () => {
          apply() // 降下後に壁の内外判定などの通常処理へ戻す
          resolve()
        }
        viewer.camera.flyTo({
          destination: Cesium.Cartesian3.fromDegrees(pos.lon, pos.lat, eyeHeightOf(state.floor)),
          orientation: { heading: Cesium.Math.toRadians(state.heading), pitch: 0, roll: 0 },
          duration: durationSec,
          easingFunction: Cesium.EasingFunction.QUADRATIC_IN_OUT,
          complete: done,
          cancel: done,
        })
      })
    },
    whenTilesLoaded(timeoutMs = 6000) {
      return new Promise<void>((resolve) => {
        const t0 = performance.now()
        const check = () => {
          const sets = tiles.all()
          const ready = sets.length === 0 || sets.every((t) => t.allTilesLoaded)
          if (ready || performance.now() - t0 > timeoutMs) resolve()
          else setTimeout(check, 200)
        }
        // 位置を変えた直後は直前の「読み込み済み」が残るため、最低 300ms は待ってから判定する
        setTimeout(check, 300)
      })
    },
    getView: () => ({ lat: pos.lat, lng: pos.lon, heading: state.heading, floor: state.floor }),
    pause() {
      viewer.useDefaultRenderLoop = false
    },
    resume() {
      viewer.useDefaultRenderLoop = true
      viewer.resize()
      viewer.scene.requestRender()
    },
  }

  // Mapbox 側 (ミニマップ等) からの更新を反映。自分 (cesium / ui) が書いた更新は無視してループを防ぐ
  store.subscribe((s) => {
    if (s.origin !== 'mapbox' || s.mode !== 'sight') return
    if (s.lat !== pos.lat || s.lng !== pos.lon) {
      void handle.goTo({ lat: s.lat, lng: s.lng, heading: s.heading, floor: s.floor })
    } else if (s.heading !== state.heading || s.floor !== state.floor) {
      state.heading = s.heading
      state.floor = s.floor
      panel?.sync({ heading: state.heading, floor: state.floor })
      apply()
    }
  })
  // Cesium 上のマウス操作で向き・位置が変わったら store とパネルへ反映
  viewer.camera.moveEnd.addEventListener(() => {
    if (store.getState().mode !== 'sight') return
    const h = normalizeHeading(Cesium.Math.toDegrees(viewer.camera.heading))
    const diff = Math.abs(((h - state.heading + 540) % 360) - 180)
    if (diff >= 0.5) {
      state.heading = Math.round(h) % 360
      actions.setHeading(state.heading, 'cesium')
      panel?.sync({ heading: state.heading })
    }
    // 位置・高さ。プログラムで置いた位置 (placedAt) と同じなら、向きだけの変化なので何もしない
    if (Cesium.Cartesian3.distance(viewer.camera.positionWC, placedAt) > MOVED_EPS_M) onUserMovedDebounced()
  })
  return handle
}
