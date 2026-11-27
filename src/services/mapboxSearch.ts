import { env } from '../env'

// Mapbox Search Box API (suggest → retrieve). Multiple suggest calls plus one retrieve count as one billable session.
const BASE = 'https://api.mapbox.com/search/searchbox/v1'
const TYPES = 'poi,address,street,neighborhood,locality,place,district'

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
      p.set('language', 'ja')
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
