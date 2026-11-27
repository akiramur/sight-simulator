const GSI_DEM = 'https://cyberjapandata2.gsi.go.jp/general/dem/scripts/getelevation.php'

/** 国土地理院 DEM の標高 (m)。データが無い場合は null */
export async function fetchGsiElevation(
  lon: number,
  lat: number,
): Promise<{ elevation: number; hsrc: string } | null> {
  const res = await fetch(`${GSI_DEM}?lon=${lon}&lat=${lat}&outtype=JSON`)
  if (!res.ok) return null
  const j = (await res.json()) as { elevation: number | string; hsrc: string }
  const elevation = typeof j.elevation === 'number' ? j.elevation : Number.parseFloat(j.elevation)
  return Number.isFinite(elevation) ? { elevation, hsrc: j.hsrc } : null
}
