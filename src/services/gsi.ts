const GSI_DEM = 'https://cyberjapandata2.gsi.go.jp/general/dem/scripts/getelevation.php'

/** Elevation (m) from the Geospatial Information Authority of Japan DEM, or null if unavailable. */
export async function fetchGsiElevation(
  lon: number,
  lat: number,
): Promise<{ elevation: number; hsrc: string } | null> {
  const res = await fetch(`${GSI_DEM}?lon=${lon}&lat=${lat}&outtype=JSON`, {
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) return null
  const j = (await res.json()) as { elevation: number | string; hsrc: string }
  const elevation = typeof j.elevation === 'number' ? j.elevation : Number.parseFloat(j.elevation)
  return Number.isFinite(elevation) ? { elevation, hsrc: j.hsrc } : null
}
