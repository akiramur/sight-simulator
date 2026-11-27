// 探索 (Mapbox) ↔ 眺望 (Cesium) のモード遷移を司る。cesium は静的 import しない (動的 import は cesiumLoader 経由)。
import { loadSightView } from '../services/cesiumLoader'
import type { SightHandle } from './Cesium/SightView' // 型のみ (実行時には消える)
import type { SightStore } from '../state/store'
import type { ExploreMapHandle } from './Mapbox/ExploreMap'
import { env } from '../env'

export interface Shell {
  /** 探索側の地図コンテナ (検索ボックスなどを載せる) */
  exploreEl: HTMLElement
  /** 地図の準備後に呼ぶ */
  attachExplore(explore: ExploreMapHandle, mini?: { focusView(): void }): void
  enterSight(t: { lat: number; lng: number; heading: number; floor?: number }): Promise<void>
  exitSight(): Promise<void>
}

export function createAppShell(app: HTMLElement, sight: SightStore): Shell {
  const { store, actions } = sight
  // overflow-hidden はコードからのスクロール (focus() や scrollIntoView) を止めないため、clip を使う。
  // 画面外のポップアップへフォーカスが当たったときに内容ごとスクロールされて、地図が白く見える不具合を防ぐ
  app.className = 'relative h-full w-full overflow-clip'
  const exploreEl = document.createElement('div')
  // Mapbox が付ける mapboxgl-map クラスを消さないよう、クラスは上書きせず出し入れする (下の setMini)
  exploreEl.className = 'absolute inset-0 overflow-clip'
  const EXPLORE_FULL = ['inset-0']
  const EXPLORE_MINI = ['bottom-4', 'right-4', 'z-30', 'h-52', 'w-72', 'rounded-lg', 'border-2', 'border-white', 'shadow-xl']
  const sightEl = document.createElement('div')
  sightEl.className = 'absolute inset-0 z-20 hidden bg-black opacity-0 transition-opacity duration-500'
  const overlay = document.createElement('div')
  // 読み込み中は地図の操作 (クリックで別の地点を選ぶ等) を止める透明なブロッカー
  overlay.className = 'absolute inset-0 z-40 hidden flex-col items-center justify-center gap-3 bg-black/10 text-white'
  app.append(exploreEl, sightEl, overlay)

  const backBtn = document.createElement('button')
  backBtn.type = 'button'
  backBtn.className =
    'absolute right-3 top-3 z-30 hidden rounded-md bg-white/90 px-3 py-1.5 text-sm font-medium text-gray-900 shadow hover:bg-white'
  backBtn.textContent = '← 探索に戻る'
  app.append(backBtn)

  // 降下後、目線位置の周辺タイルが揃うまでの案内 (操作は妨げない)
  const hint = document.createElement('div')
  hint.className =
    'pointer-events-none absolute bottom-6 left-1/2 z-30 hidden -translate-x-1/2 rounded-full bg-black/70 px-4 py-2 text-xs text-white shadow'
  hint.textContent = '周辺の建物を読み込み中…'
  app.append(hint)
  const setHint = (on: boolean) => hint.classList.toggle('hidden', !on)

  let explore: ExploreMapHandle | undefined
  let handle: SightHandle | undefined
  let mini: { focusView(): void } | undefined
  let busy = false // 遷移アニメーション中は新しい遷移を受け付けない

  /** hidden: 非表示 / ghost: 描画はするが透明 (裏で準備) / fading: 見えているが操作不可 / live: 通常 */
  const setSight = (v: 'hidden' | 'ghost' | 'fading' | 'live') => {
    sightEl.classList.toggle('hidden', v === 'hidden')
    sightEl.classList.toggle('opacity-0', v === 'hidden' || v === 'ghost')
    sightEl.classList.toggle('pointer-events-none', v === 'ghost' || v === 'fading')
  }
  /** 探索用の地図コンテナを、眺望中は右下のミニマップへ縮小する (同じ Map インスタンスを resize するだけ) */
  const setMini = (on: boolean) => {
    if (on) {
      if (env.enableMinimap) {
        exploreEl.classList.remove(...EXPLORE_FULL)
        exploreEl.classList.add(...EXPLORE_MINI)
        exploreEl.dataset.mini = '1'
      } else {
        exploreEl.classList.add('hidden') // VITE_ENABLE_MINIMAP=false: Sight 中は Mapbox を完全に隠す
      }
    } else {
      exploreEl.classList.remove(...EXPLORE_MINI, 'hidden')
      exploreEl.classList.add(...EXPLORE_FULL)
      delete exploreEl.dataset.mini
    }
    explore?.map.resize()
    setMapLight(on)
  }
  /** ミニマップ中は真上からの小さな表示なので、Standard スタイルの 3D 建物・ランドマークを切って GPU 負荷を下げる */
  const setMapLight = (light: boolean) => {
    const map = explore?.map
    if (!map) return
    const apply = () => {
      try {
        map.setConfigProperty('basemap', 'show3dObjects', !light)
      } catch {
        // スタイルに無い設定は無視 (描画には影響しない)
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
  const showError = (text: string) => {
    overlay.replaceChildren()
    const msg = document.createElement('div')
    msg.className = 'max-w-md whitespace-pre-line rounded-md bg-black/80 p-4 text-center text-sm'
    msg.textContent = text
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'rounded-md bg-white px-4 py-1.5 text-sm text-gray-900'
    close.textContent = '閉じる'
    close.addEventListener('click', hideOverlay)
    overlay.append(msg, close)
    overlay.classList.remove('hidden')
    overlay.classList.add('flex')
  }
  const hideOverlay = () => {
    overlay.classList.add('hidden')
    overlay.classList.remove('flex')
  }

  const shell: Shell = {
    exploreEl,
    attachExplore(e, m) {
      explore = e
      mini = m
    },

    async enterSight(t) {
      if (busy || store.getState().mode !== 'explore') return // 遷移中・眺望中の二重起動を防ぐ
      busy = true
      actions.enterSight(t)
      showLoading(handle ? '眺望モードを開いています…' : '眺望モード (3D) を読み込み中…')
      // Mapbox 側は対象へ寄って向きを合わせる (Cesium の準備中の見せ場。読み込みの待ちを隠す)
      explore?.map.easeTo({ center: [t.lng, t.lat], zoom: 18, pitch: 60, bearing: t.heading, duration: 900 })
      setSight('ghost') // Cesium は表示状態でサイズを測るため、透明のまま先に表示する
      try {
        if (!handle) {
          actions.setCesiumStatus('loading')
          const mod = await loadSightView()
          handle = await mod.mountSightView(sightEl, t, sight)
        }
        handle.resume()
        await handle.goTo(t, { aerial: true }) // 俯瞰位置に置く
        await handle.whenTilesLoaded()
        actions.setCesiumStatus('ready')
        hideOverlay()
        setSight('fading') // 400〜500ms かけて Mapbox から Cesium へクロスフェード
        await sleep(500)
        await handle.descend() // 俯瞰 → 目線位置へ降下
        setSight('live')
        setMini(true)
        actions.setMode('sight')
        mini?.focusView()
        // 降下前のタイル待ちは俯瞰位置の分だけ。目線位置のタイルは降下後に届くので、揃うまで案内を出す
        setHint(true)
        void handle.whenTilesLoaded(10000).then(() => setHint(false))
        backBtn.classList.remove('hidden')
      } catch (e) {
        console.error('Sight Mode の起動に失敗', e)
        if (!handle) sightEl.replaceChildren() // 途中まで作った DOM を残さない (再試行で二重にならないように)
        setSight('hidden')
        const msg = e instanceof Error ? e.message : String(e)
        actions.setCesiumStatus(handle ? 'ready' : 'error', msg)
        actions.exitSight(undefined, 'ui')
        showError(`眺望モードを開始できませんでした。通信状況を確認して、もう一度お試しください。\n(${msg})`)
      } finally {
        busy = false
      }
    },

    async exitSight() {
      if (busy || store.getState().mode !== 'sight' || !handle) return
      busy = true
      setHint(false)
      const v = handle.getView()
      backBtn.classList.add('hidden')
      setSight('fading')
      // 眺望で変えた位置・向きを、隠れている間に地図へ引き継ぐ (先にミニマップを全画面へ戻す)
      setMini(false)
      explore?.map.jumpTo({
        center: [v.lng, v.lat],
        bearing: v.heading,
        pitch: 60,
        zoom: Math.max(explore.map.getZoom(), 17),
      })
      setSight('ghost') // opacity 1 → 0 のフェードアウト
      await sleep(520)
      handle.pause() // Viewer は破棄せず描画だけ止める
      setSight('hidden')
      actions.exitSight({ lat: v.lat, lng: v.lng, heading: v.heading })
      busy = false
    },
  }
  backBtn.addEventListener('click', () => void shell.exitSight())
  return shell
}
