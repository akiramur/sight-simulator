import mapboxgl, { type TargetFeature } from 'mapbox-gl'
import { env } from '../../env'
import { SITES } from '../../config'
import { buildingHeightAt, pickBuildingPoint, pointInBuilding, type BuildingCandidate } from '../../utils/buildingPick'
import type { SightTarget } from './SightPopup'

export interface ExploreMapHandle {
  map: mapboxgl.Map
  /** altitude: Height (m) of the tapped point on a roof or wall; undefined for ground. */
  onClick(cb: (p: MapPoint) => void): void
  clearBuildingSelection(): void
  destroy(): void
}

/** Hidden source used only for building detection. Separate because Standard's internal building data is unavailable via querySourceFeatures. */
const PICK_SOURCE = 'pick-buildings'

type MapPoint = Pick<SightTarget, 'lat' | 'lng' | 'altitude' | 'label' | 'footprint'>
const BUILDINGS = { featuresetId: 'buildings', importId: 'basemap' }

function buildingAt(map: mapboxgl.Map, point: mapboxgl.Point): TargetFeature | undefined {
  // Mapbox returns rendered features in front-to-back order.
  return map.queryRenderedFeatures(point, { target: BUILDINGS })[0]
}

function sameBuilding(a: TargetFeature | undefined, b: TargetFeature | undefined) {
  return a === b || (a?.id != null && a.id === b?.id && a.namespace === b.namespace)
}

/** Use only the highlighted building's geometry to determine the pin position. */
function pointOnBuilding(map: mapboxgl.Map, e: mapboxgl.MapMouseEvent, feature: TargetFeature): MapPoint | undefined {
  const [building] = toCandidates([feature])
  if (!building) return undefined
  const roof = map.unproject(e.point, building.height)
  if (pointInBuilding(roof.lng, roof.lat, building.geometry)) {
    return { lng: roof.lng, lat: roof.lat, altitude: building.height, footprint: building.geometry }
  }

  const hit = pickBuildingAlongRay(map, e.lngLat, [building])
  if (hit) return hit

  // The footprint and the rendered shape may differ. Keep the pin on this
  // building by using its nearest roof outline point.
  const polygons = building.geometry.type === 'Polygon' ? [building.geometry.coordinates] : building.geometry.coordinates
  let closest: MapPoint | undefined
  let distance = Infinity
  for (const [outline] of polygons) {
    for (const [lng, lat] of outline ?? []) {
      const d = map.project([lng, lat], building.height).dist(e.point)
      if (d >= distance) continue
      closest = { lng, lat, altitude: building.height, footprint: building.geometry }
      distance = d
    }
  }
  return closest
}

function pickBuildingAlongRay(map: mapboxgl.Map, lngLat: mapboxgl.LngLat, candidates: BuildingCandidate[]) {
  const camera = map.getFreeCameraOptions().position
  if (!camera || !candidates.length) return undefined
  const ground = mapboxgl.MercatorCoordinate.fromLngLat(lngLat)
  return pickBuildingPoint(camera, ground, 1 / ground.meterInMercatorCoordinateUnits(), candidates, (x, y) => {
    const ll = new mapboxgl.MercatorCoordinate(x, y).toLngLat()
    return [ll.lng, ll.lat]
  })
}

function pickUnhighlightedPoint(map: mapboxgl.Map, e: mapboxgl.MapMouseEvent): MapPoint {
  const poi = map
    .queryRenderedFeatures(e.point, { target: { featuresetId: 'poi', importId: 'basemap' } })
    .find((f) => f.geometry.type === 'Point')
  if (poi?.geometry.type === 'Point') {
    const [lng, lat] = poi.geometry.coordinates
    return { lng, lat, label: typeof poi.properties?.name === 'string' ? poi.properties.name : undefined }
  }
  const candidates = toCandidates([
    ...map.queryRenderedFeatures(e.point, { target: BUILDINGS }),
    ...sourceBuildings(map),
  ])
  return pickBuildingAlongRay(map, e.lngLat, candidates) ?? e.lngLat
}

function withLandmarkName(map: mapboxgl.Map, point: MapPoint): MapPoint {
  const footprint = point.footprint
  if (point.label || !footprint) return point
  const landmark = map.queryRenderedFeatures({ target: { featuresetId: 'landmark-icons', importId: 'basemap' } })
    .find((feature) => {
      if (feature.geometry.type !== 'Point' || typeof (feature.properties?.name_en || feature.properties?.name) !== 'string') return false
      const [lng, lat] = feature.geometry.coordinates
      return pointInBuilding(lng, lat, footprint)
    })
  const name = landmark?.properties?.name_en || landmark?.properties?.name
  return typeof name === 'string' ? { ...point, label: name } : point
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

export function createExploreMap(container: HTMLElement, canPick: () => boolean): ExploreMapHandle {
  mapboxgl.accessToken = env.mapboxToken
  const start = SITES[0]
  const map = new mapboxgl.Map({
    container,
    style: 'mapbox://styles/mapbox/standard',
    center: [start.lon, start.lat],
    zoom: 15.5,
    pitch: 0,
    bearing: 0,
    language: 'en',
    config: {
      basemap: {
        colorBuildingHighlight: '#7dd3fc',
        colorBuildingSelect: '#2563eb',
        show3dLandmarks: true,
      },
    },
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

  let hovered: TargetFeature | undefined
  let hoverPoint: mapboxgl.Point | undefined
  let selected: TargetFeature | undefined
  let hoverFrame: number | undefined
  const setHovered = (feature?: TargetFeature) => {
    if (sameBuilding(hovered, feature)) return
    if (hovered) map.setFeatureState(hovered, { highlight: false })
    hovered = feature
    if (feature) map.setFeatureState(feature, { highlight: true })
    map.getCanvas().style.cursor = feature ? 'pointer' : ''
  }
  const clearHover = () => {
    if (hoverFrame !== undefined) cancelAnimationFrame(hoverFrame)
    hoverFrame = undefined
    hoverPoint = undefined
    setHovered()
  }
  const setSelected = (feature?: TargetFeature) => {
    if (sameBuilding(selected, feature)) return
    if (selected) map.setFeatureState(selected, { select: false })
    selected = feature
    if (feature) map.setFeatureState(feature, { select: true })
  }

  map.on('mousemove', ({ point }) => {
    if (hoverFrame !== undefined) cancelAnimationFrame(hoverFrame)
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = undefined
      if (!canPick() || map.isMoving()) {
        clearHover()
        return
      }
      hoverPoint = point
      const feature = buildingAt(map, point)
      setHovered(feature?.id != null && toCandidates([feature]).length ? feature : undefined)
    })
  })
  map.on('mouseout', clearHover)
  map.on('movestart', clearHover)

  let clickCb: ((p: MapPoint) => void) | undefined
  map.on('click', (e) => {
    if (!canPick()) return
    if (hovered && hoverPoint?.equals(e.point)) {
      const point = pointOnBuilding(map, e, hovered)
      if (point) {
        setSelected(hovered)
        clickCb?.(withLandmarkName(map, point))
        return
      }
    }
    setSelected()
    clickCb?.(withLandmarkName(map, pickUnhighlightedPoint(map, e)))
  })

  return {
    map,
    onClick: (cb) => (clickCb = cb),
    clearBuildingSelection: () => setSelected(),
    destroy: () => {
      clearHover()
      map.remove()
    },
  }
}
