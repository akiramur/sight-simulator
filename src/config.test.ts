import { describe, expect, it } from 'vitest'
import { deckFloor, findPreset, FLOOR_RANGE, SITES } from './config'
import { floorToEllipsoidHeight } from './utils/elevation'

describe('展望台プリセット', () => {
  it('deckFloor: 展望台の高さ + 目線 1.5m に最も近い階 (誤差 1.5m 以内)', () => {
    for (const m of [150, 250, 350, 445]) {
      const above = floorToEllipsoidHeight(deckFloor(m), 0) // With ground at 0, this is height above ground.
      expect(Math.abs(above - (m + 1.5))).toBeLessThanOrEqual(1.5)
    }
  })

  it('すべての地点の階数は FLOOR_RANGE に収まり、id は一意', () => {
    const ids = SITES.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const s of SITES) {
      if (s.floor !== undefined) {
        expect(s.floor).toBeGreaterThanOrEqual(FLOOR_RANGE.min)
        expect(s.floor).toBeLessThanOrEqual(FLOOR_RANGE.max)
      }
    }
  })

  it('同じ座標の展望台は階数で区別する (findPreset)', () => {
    const main = SITES.find((s) => s.id === 'skytree-deck')!
    const gal = SITES.find((s) => s.id === 'skytree-galleria')!
    expect(findPreset(main.lon, main.lat, main.floor)?.id).toBe('skytree-deck')
    expect(findPreset(gal.lon, gal.lat, gal.floor)?.id).toBe('skytree-galleria')
    // If the floor differs (changed with the slider), use the first preset with matching coordinates.
    expect(findPreset(main.lon, main.lat, 3)?.id).toBe('skytree-deck')
    expect(findPreset(0, 0)).toBeUndefined()
  })

  it('同じ座標の 2 件目以降は地図に点を出さない', () => {
    const marked = SITES.filter((s) => s.marker !== false)
    const keys = marked.map((s) => `${s.lon},${s.lat}`)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
