/**
 * Pricing definitions and usage-log aggregation, shared as pure logic by the browser, Vite dev server, and CLI.
 *
 * Sources (checked 2026-11-07):
 *  - Google: https://developers.google.com/maps/billing-and-pricing/pricing
 *    SKU "Map Tiles API: Photorealistic 3D Tiles" (Enterprise). Free tier: 1,000 events/month.
 *    One root tileset request starts a session of up to three hours. Tile fetches are outside the daily quota.
 *    Up to 10,000 root requests per project per day.
 *    Note: "billable event = root request" is inferred from the usage guide; verify billing in Google Cloud reports.
 *  - Cesium ion: https://cesium.com/platform/cesium-ion/pricing/
 *    Community (free): 15GB streaming/month / 1,000 Google 3D Tiles root tiles when routed through ion.
 *    This app uses a direct Google key, so it is not expected to consume ion's Google allowance.
 */
export const PRICING = {
  googleFreeRootPerMonth: 1000,
  googleTiers: [
    { upTo: 100_000, usdPer1000: 6.0 },
    { upTo: 500_000, usdPer1000: 5.1 },
    { upTo: 1_000_000, usdPer1000: 4.2 },
    { upTo: 5_000_000, usdPer1000: 3.3 },
    { upTo: Infinity, usdPer1000: 2.4 },
  ],
  googleRootPerDayLimit: 10_000,
  ionCommunityStreamingGbPerMonth: 15,
}

export interface LogRecord {
  ts: string // ISO (UTC)
  session?: string
  task?: string
  googleRoot: number
  googleTile: number
  ionRequests: number
}

export interface SessionRow {
  session: string
  memo: string
  googleRoot: number
  usd: number
  googleTile: number
  ionRequests: number
  first: string
  last: string
}

export interface MonthRow {
  month: string // YYYY-MM (UTC)
  root: number
  freeUsed: number
  billed: number
  usd: number
}

export interface Summary {
  sessions: SessionRow[]
  months: MonthRow[]
  totals: { googleRoot: number; googleTile: number; ionRequests: number; usd: number }
  dayWarnings: { day: string; root: number }[]
}

/** Unit price (USD) for the nth root request after the free tier is exhausted. */
export function unitUsd(billedIndex: number): number {
  for (const t of PRICING.googleTiers) if (billedIndex <= t.upTo) return t.usdPer1000 / 1000
  return PRICING.googleTiers[PRICING.googleTiers.length - 1].usdPer1000 / 1000
}

/** Process logs chronologically, apply monthly free tiers and tiered pricing, and assign marginal cost to each session. */
export function summarize(input: LogRecord[]): Summary {
  const records = [...input].sort((a, b) => a.ts.localeCompare(b.ts))
  const sessions = new Map<string, SessionRow & { memos: Set<string> }>()
  const months = new Map<string, MonthRow>()
  const days = new Map<string, number>()
  const totals = { googleRoot: 0, googleTile: 0, ionRequests: 0, usd: 0 }

  for (const r of records) {
    const key = r.session ?? r.task ?? 'unknown' // Use task as the key for legacy log entries.
    const s = sessions.get(key) ?? {
      session: key,
      memo: '',
      memos: new Set<string>(),
      googleRoot: 0,
      usd: 0,
      googleTile: 0,
      ionRequests: 0,
      first: r.ts,
      last: r.ts,
    }
    if (r.task && r.task !== 'untitled' && r.task !== key) s.memos.add(r.task)

    const month = r.ts.slice(0, 7)
    const m = months.get(month) ?? { month, root: 0, freeUsed: 0, billed: 0, usd: 0 }
    for (let i = 0; i < r.googleRoot; i++) {
      m.root++
      if (m.root <= PRICING.googleFreeRootPerMonth) m.freeUsed++
      else {
        const u = unitUsd(m.root - PRICING.googleFreeRootPerMonth)
        m.billed++
        m.usd += u
        s.usd += u
        totals.usd += u
      }
    }
    months.set(month, m)

    const day = r.ts.slice(0, 10)
    days.set(day, (days.get(day) ?? 0) + r.googleRoot)

    s.googleRoot += r.googleRoot
    s.googleTile += r.googleTile
    s.ionRequests += r.ionRequests
    s.last = r.ts
    totals.googleRoot += r.googleRoot
    totals.googleTile += r.googleTile
    totals.ionRequests += r.ionRequests
    sessions.set(key, s)
  }

  return {
    sessions: [...sessions.values()].map(({ memos, ...row }) => ({ ...row, memo: [...memos].join(' / ') })),
    months: [...months.values()],
    totals,
    dayWarnings: [...days]
      .filter(([, n]) => n > PRICING.googleRootPerDayLimit * 0.8)
      .map(([day, root]) => ({ day, root })),
  }
}
