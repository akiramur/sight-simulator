import { describe, expect, it } from 'vitest'
import { buildingHeightAt, pickBuildingPoint, pointInBuilding, type BuildingCandidate } from './buildingPick'

// For simplicity, treat lng/lat as Mercator x/y and each unit as 1m.
const unproject = (x: number, y: number): [number, number] => [x, y]
const square = (x0: number, y0: number, x1: number, y1: number): BuildingCandidate['geometry'] => ({
  type: 'Polygon',
  coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]],
})

describe('pointInBuilding', () => {
  it('内側 / 外側 / 穴', () => {
    const g: BuildingCandidate['geometry'] = {
      type: 'Polygon',
      coordinates: [
        [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]],
        [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]],
      ],
    }
    expect(pointInBuilding(1, 1, g)).toBe(true)
    expect(pointInBuilding(11, 1, g)).toBe(false)
    expect(pointInBuilding(5, 5, g)).toBe(false)
  })
})

describe('pickBuildingPoint', () => {
  // Camera at (0,0), height 100m. The ray hits ground at (40,0), advancing 40m for each 100m of descent.
  const camera = { x: 0, y: 0, z: 100 }
  const ground = { x: 40, y: 0 }
  // A 50m-high building at x:15..25; the ray hits its roof at x=20 (the midpoint).
  const building: BuildingCandidate = { geometry: square(15, -5, 25, 5), height: 50, minHeight: 0 }

  it('屋根をタップすると地面ではなく屋根の位置になる', () => {
    const p = pickBuildingPoint(camera, ground, 1, [building], unproject)
    expect(p).toBeDefined()
    expect(p!.lng).toBeCloseTo(20, 0)
    expect(p!.altitude).toBeCloseTo(50, 5)
  })

  it('建物に当たらなければ undefined (地面をそのまま使う)', () => {
    const away = { geometry: square(100, 100, 110, 110), height: 50, minHeight: 0 }
    expect(pickBuildingPoint(camera, ground, 1, [away], unproject)).toBeUndefined()
  })

  it('壁をタップすると壁の位置 (屋根より下) になる', () => {
    // A 50m-high building at x:28..38; the ray passes its roof near x=20, then hits the wall at x=28 (height 100-28*2.5=30m).
    const wall = { geometry: square(28, -5, 38, 5), height: 50, minHeight: 0 }
    const p = pickBuildingPoint(camera, ground, 1, [wall], unproject)
    expect(p!.lng).toBeCloseTo(28, 0)
    expect(p!.altitude).toBeCloseTo(30, 0)
  })

  it('複数の候補ではカメラに近い方を選ぶ', () => {
    const behind = { geometry: square(30, -5, 40, 5), height: 30, minHeight: 0 }
    const p = pickBuildingPoint(camera, ground, 1, [behind, building], unproject)
    expect(p!.lng).toBeCloseTo(20, 0)
  })
})

describe('buildingHeightAt', () => {
  const low: BuildingCandidate = { geometry: square(0, 0, 20, 20), height: 20, minHeight: 0 }
  const tower: BuildingCandidate = { geometry: square(5, 5, 10, 10), height: 150, minHeight: 0 }

  it('点を含む建物のうち最も高いもの', () => {
    expect(buildingHeightAt(7, 7, [low, tower])).toBe(150)
    expect(buildingHeightAt(15, 15, [low, tower])).toBe(20)
  })
  it('どの建物にも含まれなければ undefined', () => {
    expect(buildingHeightAt(100, 100, [low, tower])).toBeUndefined()
  })
})
