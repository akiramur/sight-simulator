const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

export const env = {
  mapboxToken: str(import.meta.env.VITE_MAPBOX_ACCESS_TOKEN),
  googleKey: str(import.meta.env.VITE_GOOGLE_MAPS_API_KEY),
  ionToken: str(import.meta.env.VITE_CESIUM_ION_TOKEN),
  sightDefaultTiles: (str(import.meta.env.VITE_SIGHT_DEFAULT_TILES) === 'plateau' ? 'plateau' : 'google') as
    | 'google'
    | 'plateau',
  enableMinimap: str(import.meta.env.VITE_ENABLE_MINIMAP) !== 'false',
}

/** Return a message if a required setting for Explore is missing. */
export function missingRequired(): string | null {
  if (!env.mapboxToken) return 'VITE_MAPBOX_ACCESS_TOKEN が未設定です。.env.local に Mapbox の public トークン (pk.…) を設定してください。'
  return null
}
