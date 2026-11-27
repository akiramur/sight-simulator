export const FLOOR_HEIGHT = 3.0 // Floor-to-floor height (m).
export const EYE_OFFSET = 1.5 // Eye height above the floor (m).
export const FOV_RANGE = { min: 50, max: 60, default: 55 } // Degrees.
// The 150F limit is about 448.5m above ground, reaching the Tokyo Skytree Tembo Galleria (450m; Tokyo Tower's top deck at 250m is about 84F).
export const FLOOR_RANGE = { min: 1, max: 150, default: 15 }

export interface Site {
  id: string
  name: string
  lon: number
  lat: number
  heading: number // Initial heading (degrees).
  /** Initial floor for this location (defaults to FLOOR_RANGE.default). */
  floor?: number
  /** Distance (m) from the tower's map pin to the outside of the window, along the preset heading. */
  windowOffset?: number
  /** Set to false to hide its blue map marker when multiple observatories share coordinates; it remains available in the panel. */
  marker?: boolean
}

/** Find the floor whose eye height ((floor - 1) × 3m + 1.5m) is closest to an observatory deck height; error is at most 1.5m. */
export const deckFloor = (deckMeters: number) => Math.round(deckMeters / FLOOR_HEIGHT + 1)

export const SITES: Site[] = [
  { id: 'tokyo', name: 'Tokyo Station area', lon: 139.7671, lat: 35.6812, heading: 270 },
  // An open-ground point (tile surface is approximately ground level), rather than inside a skyscraper footprint, in Nishi-Shinjuku.
  { id: 'shinjuku', name: 'Nishi-Shinjuku skyline', lon: 139.692477, lat: 35.68852, heading: 270 },
  { id: 'minatomirai', name: 'Yokohama Minato Mirai', lon: 139.638, lat: 35.455, heading: 270 },
  // Observatory decks (approximate height above ground). For many towers, the view toward Mt. Fuji (west-southwest, about 250°) is a highlight.
  // Multiple floors share coordinates, so hide the blue map marker for the second and later entries (marker: false).
  { id: 'tokyotower-main', name: 'Tokyo Tower Main Deck (~150 m)', lon: 139.745411, lat: 35.658631, heading: 250, floor: deckFloor(150), windowOffset: 8 },
  { id: 'tokyotower-top', name: 'Tokyo Tower Top Deck (~250 m)', lon: 139.745411, lat: 35.658631, heading: 250, floor: deckFloor(250), windowOffset: 5, marker: false },
  { id: 'skytree-deck', name: 'Tokyo Skytree Tembo Deck (~350 m)', lon: 139.8107, lat: 35.71006, heading: 250, floor: deckFloor(350), windowOffset: 20 },
  { id: 'skytree-galleria', name: 'Tokyo Skytree Tembo Galleria (~450 m)', lon: 139.8107, lat: 35.71006, heading: 250, floor: deckFloor(445), windowOffset: 22, marker: false },
]

/** Find a preset matching the coordinates and floor; when several share coordinates (observatories), prefer a floor match. */
export function findPreset(lng: number, lat: number, floor?: number, eps = 1e-6): Site | undefined {
  const here = SITES.filter((x) => Math.abs(x.lon - lng) < eps && Math.abs(x.lat - lat) < eps)
  return here.find((x) => floor !== undefined && x.floor === floor) ?? here[0]
}
