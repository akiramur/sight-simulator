import { PRICING, type Summary } from '../core/pricing'
import { fetchSummary } from '../core/usage'

const usd = (n: number) => `$${n.toFixed(n < 1 ? 3 : 2)}`

/** Cumulative API usage display (per-session details are kept in logs/CLI, not shown in the UI). */
export function createUsageBox(root: HTMLElement): void {
  const box = document.createElement('div')
  box.className = 'border-t border-white/20 pt-2 text-xs'
  box.innerHTML = `
    <div class="font-bold">API利用量（積算）</div>
    <div id="usage-all" class="space-y-0.5 text-white/80">読み込み中…</div>`
  root.append(box)

  const all = box.querySelector<HTMLElement>('#usage-all')!

  const render = (s: Summary | null) => {
    if (!s) {
      all.textContent = '集計は dev サーバー実行中のみ表示されます'
      return
    }
    const month = s.months[s.months.length - 1] // Most recent month.
    const free = PRICING.googleFreeRootPerMonth
    all.innerHTML = `
      <div>Google root: <b>${s.totals.googleRoot}</b> / 概算費用 <b>${usd(s.totals.usd)}</b></div>
      <div>Google tiles: ${s.totals.googleTile} / ion req: ${s.totals.ionRequests}</div>
      ${
        month
          ? `<div>${month.month}: root ${month.root} 件（無料枠 ${free} の残り ${Math.max(0, free - month.root)}）月額 ${usd(month.usd)}</div>`
          : ''
      }
      ${s.dayWarnings.map((w) => `<div class="text-amber-300">警告 ${w.day}: root ${w.root} 件（日次上限 ${PRICING.googleRootPerDayLimit}）</div>`).join('')}
      <div class="text-white/40">ログ=このアプリ経由のみ。請求額は Google Cloud で要確認</div>`
  }
  const refresh = () => void fetchSummary().then(render)
  refresh()
  if (import.meta.env.DEV) setInterval(refresh, 15_000) // No summary in production (fetchSummary returns null).
}
