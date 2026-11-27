import mapboxgl from 'mapbox-gl'
import { env } from '../../env'
import { SITES } from '../../config'
import { buildingHeightAt, pickBuildingPoint, type BuildingCandidate } from '../../utils/buildingPick'

export interface ExploreMapHandle {
  map: mapboxgl.Map
  /** altitude: Height (m) of the tapped point on a roof or wall; undefined for ground. */
  onClick(cb: (p: { lat: number; lng: number; altitude?: number }) => void): void
  destroy(): void
}

/** Hidden source used only for building detection. Separate because Standard's internal building data is unavailable via querySourceFeatures. */
const PICK_SOURCE = 'pick-buildings'

/**
 * e.lngLat is where the line of sight intersects the ground (height 0), so tapping a roof at an angle returns ground behind the building.
 * If a 3D building is at the tapped location, return where the line of sight hits it (such as the roof); otherwise return undefined.
 */
function pickOnBuilding(
  map: mapboxgl.Map,
  e: mapboxgl.MapMouseEvent,
): { lat: number; lng: number; altitude?: number } | undefined {
  // Shop and facility icons float above buildings, so the ray misses the building and reaches the ground beyond it.
  // A POI has its own coordinates; use them when one is tapped.
  const poi = map
    .queryRenderedFeatures(e.point, { target: { featuresetId: 'poi', importId: 'basemap' } })
    .find((f) => f.geometry.type === 'Point')
  if (poi && poi.geometry.type === 'Point') {
    const [lng, lat] = poi.geometry.coordinates
    return { lng, lat }
  }

  // Check the source building data as well as rendered 3D buildings.
  // Detailed 3D models (such as Tokyo skyscrapers) may not be returned by point queries.
  const candidates = toCandidates([
    ...(map.queryRenderedFeatures(e.point, {
      target: { featuresetId: 'buildings', importId: 'basemap' },
    }) as Feat[]),
    ...sourceBuildings(map),
  ])
  if (!candidates.length) return undefined

  const camera = map.getFreeCameraOptions().position
  if (!camera) return undefined
  const ground = mapboxgl.MercatorCoordinate.fromLngLat(e.lngLat)
  const metersPerUnit = 1 / ground.meterInMercatorCoordinateUnits()
  return pickBuildingPoint(camera, ground, metersPerUnit, candidates, (x, y) => {
    const ll = new mapboxgl.MercatorCoordinate(x, y).toLngLat()
    return [ll.lng, ll.lat]
  })
}

type Feat = { geometry: { type: string }; properties?: Record<string, unknown> | null }

/** Source building data (excluding underground). Ignore extrude: detailed 3D buildings may have extrude=false but still have height and footprint. */
function sourceBuildings(map: mapboxgl.Map): Feat[] {
  if (!map.getSource(PICK_SOURCE)) return []
  // GeoJSONFeature's type omits geometry, but the runtime object is a GeoJSON Feature.
  return map.querySourceFeatures(PICK_SOURCE, {
    sourceLayer: 'building',
    filter: ['==', ['get', 'underground'], 'false'],
  }) as unknown as Feat[]
}

function toCandidates(features: Feat[]): BuildingCandidate[] {
  const candidates: BuildingCandidate[] = []
  for (const f of features) {
    if (f.geometry.type !== 'Polygon' && f.geometry.type !== 'MultiPolygon') continue
    const props = f.properties ?? {}
    const height = Number(props.height)
    if (!Number.isFinite(height)) continue
    candidates.push({
      geometry: f.geometry as BuildingCandidate['geometry'],
      height,
      minHeight: Number(props.min_height) || 0,
    })
  }
  return candidates
}

/** Roof height (m) of a building at the point, or undefined if none or data has not loaded (used to place markers on roofs). */
export function buildingTopAt(map: mapboxgl.Map, lng: number, lat: number): number | undefined {
  return buildingHeightAt(lng, lat, toCandidates(sourceBuildings(map)))
}

export function createExploreMap(container: HTMLElement): ExploreMapHandle {
  mapboxgl.accessToken = env.mapboxToken
  const start = SITES[0]
  const map = new mapboxgl.Map({
    container,
    // Standard includes 3D models for buildings and major landmarks such as Tokyo Tower and Tokyo Skytree.
    style: 'mapbox://styles/mapbox/standard',
    center: [start.lon, start.lat],
    zoom: 15.5,
    pitch: 60,
    bearing: 0,
    language: 'ja',
  })
  map.addControl(new mapboxgl.NavigationControl({ visualizePitch: true }), 'bottom-right')

  map.on('load', () => {
    map.addSource(PICK_SOURCE, { type: 'vector', url: 'mapbox://mapbox.mapbox-streets-v8' })
    // Layer used to load tiles; renders nothing.
    map.addLayer({
      id: PICK_SOURCE,
      type: 'fill',
      source: PICK_SOURCE,
      'source-layer': 'building',
      minzoom: 15,
      paint: { 'fill-opacity': 0 },
    })
  })

  let clickCb: ((p: { lat: number; lng: number; altitude?: number }) => void) | undefined
  map.on('click', (e) => {
    const p = pickOnBuilding(map, e) ?? e.lngLat
    clickCb?.({ lat: p.lat, lng: p.lng, altitude: 'altitude' in p ? p.altitude : undefined })
  })

  return {
    map,
    onClick: (cb) => (clickCb = cb),
    destroy: () => map.remove(),
  }
}
