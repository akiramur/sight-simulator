import { PRICING, type Summary } from '../core/pricing'
import { fetchSummary } from '../core/usage'

const usd = (n: number) => `$${n.toFixed(n < 1 ? 3 : 2)}`

/** Cumulative API usage display (per-session details are kept in logs/CLI, not shown in the UI). */
export function createUsageBox(root: HTMLElement): void {
  const box = document.createElement('div')
  box.className = 'border-t border-white/20 pt-2 text-xs'
  box.innerHTML = `
    <div class="font-bold">API usage totals</div>
    <div id="usage-all" class="space-y-0.5 text-white/80">Loading…</div>`
  root.append(box)

  const all = box.querySelector<HTMLElement>('#usage-all')!

  const render = (s: Summary | null) => {
    if (!s) {
      all.textContent = 'Usage totals are available only on the development server.'
      return
    }
    const month = s.months[s.months.length - 1] // Most recent month.
    const free = PRICING.googleFreeRootPerMonth
    all.innerHTML = `
      <div>Google root requests: <b>${s.totals.googleRoot}</b> / estimated cost <b>${usd(s.totals.usd)}</b></div>
      <div>Google tiles: ${s.totals.googleTile} / ion requests: ${s.totals.ionRequests}</div>
      ${
        month
          ? `<div>${month.month}: ${month.root} root requests (${Math.max(0, free - month.root)} of ${free} free remaining). Monthly estimate: ${usd(month.usd)}</div>`
          : ''
      }
      ${s.dayWarnings.map((w) => `<div class="text-amber-300">${w.day}: ${w.root} root requests (daily limit: ${PRICING.googleRootPerDayLimit})</div>`).join('')}
      <div class="text-white/40">Counts cover this app only. Check Google Cloud for actual charges.</div>`
  }
  const refresh = () => void fetchSummary().then(render)
  refresh()
  if (import.meta.env.DEV) setInterval(refresh, 15_000) // No summary in production (fetchSummary returns null).
}
