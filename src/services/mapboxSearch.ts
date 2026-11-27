import { env } from '../env'
import { pointInBuilding, type BuildingCandidate } from '../utils/buildingPick'

// Mapbox Search Box API (suggest → retrieve). Multiple suggest calls plus one retrieve count as one billable session.
const BASE = 'https://api.mapbox.com/search/searchbox/v1'
const TYPES = 'poi,address,street,neighborhood,locality,place,district'
const BUILDING_CATEGORIES = new Set([
  'building', 'office_building', 'commercial_building', 'apartment_building', 'shopping_mall',
  '建物', '建築物', 'ビル', 'オフィスビル', '商業ビル', 'ショッピングモール',
])

interface ReverseFeature {
  geometry: { type: 'Point'; coordinates: [number, number] }
  properties: {
    feature_type: string
    name?: string
    full_address?: string
    address?: string
    poi_category_ids?: string[]
  }
}

/** Look up a pin without changing its coordinates or inferring a building name from a tenant. */
export async function lookupClickedPlace(
  point: { lat: number; lng: number; label?: string; footprint?: BuildingCandidate['geometry'] },
  signal: AbortSignal,
): Promise<{ label?: string; address?: string }> {
  const { lat, lng, footprint } = point
  const checkBuildingName = footprint !== undefined && !point.label
  const request = async (base: string, types: string, limit: string): Promise<ReverseFeature[]> => {
    const params = new URLSearchParams({
      access_token: env.mapboxToken, latitude: String(lat), longitude: String(lng),
      language: 'en', country: 'jp', types, limit,
    })
    try {
      const response = await fetch(`${base}/reverse?${params}`, { signal })
      if (!response.ok) return []
      const result = await response.json() as { features?: ReverseFeature[] }
      return result.features ?? []
    } catch {
      signal.throwIfAborted()
      return []
    }
  }
  const sameLocation = ({ geometry }: ReverseFeature) => {
    const [x, y] = geometry.coordinates
    if (footprint) return pointInBuilding(x, y, footprint)
    const east = (x - lng) * Math.cos(lat * Math.PI / 180)
    return Math.hypot(east, y - lat) * 111_320 <= 30
  }
  const features = await request(BASE, checkBuildingName ? 'poi,address' : 'address', checkBuildingName ? '10' : '1')
  const addressFrom = (results: ReverseFeature[]) => {
    const match = results.find((f) => f.properties.feature_type === 'address' && sameLocation(f))
    return match?.properties.full_address ?? match?.properties.name
  }
  const building = checkBuildingName ? features.find((f) =>
    f.properties.feature_type === 'poi' && sameLocation(f) &&
    f.properties.poi_category_ids?.some((category) => BUILDING_CATEGORIES.has(category.split('>').at(-1)?.trim() ?? '')),
  ) : undefined
  const address = addressFrom(features) ?? building?.properties.full_address ?? building?.properties.address
    ?? addressFrom(await request('https://api.mapbox.com/search/geocode/v6', 'address', '1'))
  return { label: point.label ?? building?.properties.name, address }
}

export interface Suggestion {
  id: string
  name: string
    /** Additional context (address, municipality, etc.). */
  detail: string
  kind: string
}

export interface Place {
  lat: number
  lng: number
  name: string
  detail: string
}

interface RawSuggestion {
  mapbox_id: string
  name: string
  feature_type: string
  full_address?: string
  address?: string
  place_formatted?: string
}

export function createSearchSession() {
  let token = crypto.randomUUID()
  let ctrl: AbortController | undefined

  const common = () => new URLSearchParams({ access_token: env.mapboxToken, session_token: token })

  return {
    /** Suggestions for the input. A new call aborts the previous request; returns null when aborted. */
    async suggest(q: string, proximity?: { lng: number; lat: number }): Promise<Suggestion[] | null> {
      ctrl?.abort()
      ctrl = new AbortController()
      const p = common()
      p.set('q', q)
      // Search Box uses the language for matching as well as display.
      p.set('language', /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(q) ? 'ja' : 'en')
      p.set('country', 'jp')
      p.set('types', TYPES)
      p.set('limit', '8')
      if (proximity) p.set('proximity', `${proximity.lng},${proximity.lat}`)
      try {
        const res = await fetch(`${BASE}/suggest?${p}`, { signal: ctrl.signal })
        if (!res.ok) throw new Error(`Search Box suggest: HTTP ${res.status}`)
        const j = (await res.json()) as { suggestions: RawSuggestion[] }
        return j.suggestions.map((s) => ({
          id: s.mapbox_id,
          name: s.name,
          detail: s.full_address ?? s.place_formatted ?? s.address ?? '',
          kind: s.feature_type,
        }))
      } catch (e) {
        if ((e as Error).name === 'AbortError') return null
        throw e
      }
    },
    /** Resolve a suggestion, close the session, and refresh the token for the next search. */
    async retrieve(s: Suggestion): Promise<Place> {
      const res = await fetch(`${BASE}/retrieve/${encodeURIComponent(s.id)}?${common()}`)
      token = crypto.randomUUID()
      if (!res.ok) throw new Error(`Search Box retrieve: HTTP ${res.status}`)
      const j = (await res.json()) as {
        features: { geometry: { coordinates: [number, number] } }[]
      }
      const [lng, lat] = j.features[0].geometry.coordinates
      return { lat, lng, name: s.name, detail: s.detail }
    },
  }
}
