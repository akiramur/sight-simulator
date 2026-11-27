// Aggregate and display logs/usage-log.jsonl using the same logic as the UI totals (src/core/pricing.ts).
// Node 24 can run TypeScript directly.
import { existsSync, readFileSync } from 'node:fs'
import { PRICING, summarize, type LogRecord } from '../src/core/pricing.ts'

const FILE = 'logs/usage-log.jsonl'
if (!existsSync(FILE)) {
  console.log('ログがありません: ' + FILE)
  process.exit(0)
}

const records = readFileSync(FILE, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l) as LogRecord)
const s = summarize(records)

console.table(
  s.sessions.map((r) => ({
    session: r.session,
    memo: r.memo,
    googleRoot: r.googleRoot,
    'cost_usd(google)': +r.usd.toFixed(4),
    googleTile: r.googleTile,
    ionRequests: r.ionRequests,
    first: r.first.slice(0, 16),
    last: r.last.slice(0, 16),
  })),
)
for (const m of s.months) {
  console.log(
    `${m.month}: root ${m.root} 件 (無料枠 ${PRICING.googleFreeRootPerMonth} 件のうち ${m.freeUsed} 消費、課金対象 ${m.billed} 件、$${m.usd.toFixed(4)})`,
  )
}
for (const w of s.dayWarnings) console.log(`警告 ${w.day}: root ${w.root} 件 (日次上限 ${PRICING.googleRootPerDayLimit})`)
console.log(
  `合計: root ${s.totals.googleRoot} / tiles ${s.totals.googleTile} / ion ${s.totals.ionRequests} / 概算 $${s.totals.usd.toFixed(4)}`,
)
console.log('注: このログはこのアプリ経由の分のみ。実際の請求は Google Cloud の「レポート」で確認すること。')
