// Fetch the grid from the GSI geoid API (GSIGEO2011) and save it to src/data/geoid-kanto.json.
// CORS prevents browser requests, so generate and bundle it with Node in advance. Change the constants below to extend coverage.
import { writeFileSync } from 'node:fs'

const LAT0 = 34.8, LAT1 = 36.4, LON0 = 138.6, LON1 = 140.4, STEP = 0.1
const API = 'https://vldb.gsi.go.jp/sokuchi/surveycalc/geoid/calcgh/cgi/geoidcalc.pl'
const nLat = Math.round((LAT1 - LAT0) / STEP) + 1
const nLon = Math.round((LON1 - LON0) / STEP) + 1
const values = new Array(nLat * nLon)

async function fetchOne(i, j, tries = 10) {
  const lat = +(LAT0 + i * STEP).toFixed(6)
  const lon = +(LON0 + j * STEP).toFixed(6)
  for (let t = 0; t < tries; t++) {
    try {
      const r = await fetch(`${API}?outputType=json&latitude=${lat}&longitude=${lon}`)
      const v = Number.parseFloat((await r.json()).OutputData?.geoidHeight)
      if (Number.isFinite(v)) return v
    } catch {}
    await new Promise((r) => setTimeout(r, 2000 * (t + 1)))
  }
  throw new Error(`geoid fetch failed at ${lat},${lon}`)
}

const jobs = []
for (let i = 0; i < nLat; i++) for (let j = 0; j < nLon; j++) jobs.push([i, j])
let next = 0, done = 0
await Promise.all(
  Array.from({ length: 1 }, async () => {
    while (next < jobs.length) {
      const [i, j] = jobs[next++]
      values[i * nLon + j] = await fetchOne(i, j)
      await new Promise((r) => setTimeout(r, 400))
      if (++done % 200 === 0) console.log(`${done}/${jobs.length}`)
    }
  }),
)
writeFileSync(
  'src/data/geoid-kanto.json',
  JSON.stringify({ source: 'GSIGEO2011 (国土地理院 ジオイド高計算API)', lat0: LAT0, lon0: LON0, step: STEP, nLat, nLon, values }),
)
console.log(`wrote src/data/geoid-kanto.json (${nLat}x${nLon})`)
