// Estimate Google 3D Tiles costs for a potential production deployment (monthly views → cost).
// Assumption: each page open makes one root request (maximum session duration: three hours).
// Pricing and free tier are in src/core/pricing.ts (source: Google Maps Platform pricing page). Excludes ion costs.
// Usage: node scripts/cost-estimate.ts [yen per USD]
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
