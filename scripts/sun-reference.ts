// S4 validation: independent reference implementation of NOAA's Meeus-based solar position algorithm.
// Used to compare with Cesium's Simon1994 calculation (src/core/sun.ts). Does not include atmospheric refraction.
// Usage: node scripts/sun-reference.ts → print expected validation values as JSON.
const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

export function noaaSun(latDeg: number, lonDeg: number, utcMs: number) {
  const jd = utcMs / 86_400_000 + 2440587.5
  const T = (jd - 2451545) / 36525
  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T)
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T)
  const C =
    Math.sin(rad(M)) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(rad(2 * M)) * (0.019993 - 0.000101 * T) +
    Math.sin(rad(3 * M)) * 0.000289
  const trueLong = L0 + C
  const omega = 125.04 - 1934.136 * T
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(rad(omega))
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60
  const eps = eps0 + 0.00256 * Math.cos(rad(omega))
  const decl = Math.asin(Math.sin(rad(eps)) * Math.sin(rad(lambda)))
  const y = Math.tan(rad(eps / 2)) ** 2
  const eqTime =
    4 *
    deg(
      y * Math.sin(2 * rad(L0)) -
        2 * e * Math.sin(rad(M)) +
        4 * e * y * Math.sin(rad(M)) * Math.cos(2 * rad(L0)) -
        0.5 * y * y * Math.sin(4 * rad(L0)) -
        1.25 * e * e * Math.sin(2 * rad(M)),
    )
  const d = new Date(utcMs)
  const minutesUtc = d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60
  const tst = (minutesUtc + eqTime + 4 * lonDeg + 1440 * 2) % 1440
  const ha = tst / 4 - 180
  const lat = rad(latDeg)
  const cosZen = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(rad(ha))
  const zen = Math.acos(Math.min(1, Math.max(-1, cosZen)))
  const azRaw = deg(
    Math.acos((Math.sin(lat) * Math.cos(zen) - Math.sin(decl)) / (Math.cos(lat) * Math.sin(zen))),
  )
  const azimuth = ha > 0 ? (azRaw + 180) % 360 : (540 - azRaw) % 360
  return { azimuth, elevation: 90 - deg(zen) }
}

const SITES = {
  tokyo: { lat: 35.6812, lon: 139.7671 },
}
const CASES: { site: keyof typeof SITES; date: string; hhmm: string }[] = [
  { site: 'tokyo', date: '2026-06-21', hhmm: '05:00' },
  { site: 'tokyo', date: '2026-06-21', hhmm: '12:00' },
  { site: 'tokyo', date: '2026-06-21', hhmm: '18:30' },
  { site: 'tokyo', date: '2026-12-22', hhmm: '07:00' },
  { site: 'tokyo', date: '2026-12-22', hhmm: '12:00' },
  { site: 'tokyo', date: '2026-12-22', hhmm: '16:00' },
  { site: 'tokyo', date: '2026-03-20', hhmm: '12:00' },
  { site: 'tokyo', date: '2026-09-23', hhmm: '15:00' },
]

// Print output only when run directly.
if (process.argv[1]?.endsWith('sun-reference.ts')) {
  const out = CASES.map((c) => {
    const [h, m] = c.hhmm.split(':').map(Number)
    const [yy, mm, dd] = c.date.split('-').map(Number)
    const utcMs = Date.UTC(yy, mm - 1, dd, h - 9, m)
    const s = SITES[c.site]
    return { ...c, ...s, minutes: h * 60 + m, ref: noaaSun(s.lat, s.lon, utcMs) }
  })
  console.log(JSON.stringify(out))
}
