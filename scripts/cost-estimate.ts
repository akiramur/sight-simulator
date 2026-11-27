// 事業化を見据えた Google 3D Tiles のコスト試算 (月間の閲覧回数 → 費用)。
// 前提: 利用者が画面を開くたびに root リクエストが 1 回 (セッション最大3時間)。
// 単価・無料枠は src/core/pricing.ts (出典: Google Maps Platform 料金ページ)。ion の費用は含まない。
// 使い方: node scripts/cost-estimate.ts [為替 円/USD]
import { PRICING, unitUsd } from '../src/core/pricing.ts'

const yen = Number(process.argv[2] ?? 150)

function monthlyUsd(roots: number): number {
  let usd = 0
  for (let i = PRICING.googleFreeRootPerMonth + 1; i <= roots; i++) {
    usd += unitUsd(i - PRICING.googleFreeRootPerMonth)
  }
  return usd
}

console.log(`為替 ${yen} 円/USD`)
for (const n of [1000, 3000, 10_000, 30_000, 100_000, 300_000, 1_000_000]) {
  const c = monthlyUsd(n)
  console.log(
    `${String(n).padStart(9)} 回/月  $${c.toFixed(0).padStart(7)}  約${Math.round(c * yen).toLocaleString().padStart(10)}円  1回あたり $${(c / n).toFixed(4)}`,
  )
}
