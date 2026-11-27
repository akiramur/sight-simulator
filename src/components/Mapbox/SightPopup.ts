export interface SightTarget {
  lat: number
  lng: number
  label?: string
  /** 初期方位 (度)。未指定なら呼び出し側が地図の向きなどで補う */
  heading?: number
  /** 初期階数 (展望台プリセットなど)。未指定なら Sight 側の既定 */
  floor?: number
  /** 表示するマーカーの高さ (m)。未指定なら、その地点の建物の屋上 (建物がなければ地面) */
  altitude?: number
  source: 'search' | 'click' | 'preset'
}

/** ポップアップ本文 (DOM)。ボタンで onEnter を呼ぶだけで、遷移の実体は持たない */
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
