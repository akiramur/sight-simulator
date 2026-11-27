import { describe, expect, it } from 'vitest'
import { interpolateGeoid, type GeoidGrid } from './geoid'

// 2x2 grid (lat 35→35.1, lon 139→139.1).
const g: GeoidGrid = { lat0: 35, lon0: 139, step: 0.1, nLat: 2, nLon: 2, values: [10, 20, 30, 40] }

describe('interpolateGeoid', () => {
  it('格子点は値そのもの', () => {
    expect(interpolateGeoid(g, 139, 35)).toBeCloseTo(10, 9)
    expect(interpolateGeoid(g, 139.1, 35.1)).toBeCloseTo(40, 9)
  })
  it('中心は 4 点の平均', () => expect(interpolateGeoid(g, 139.05, 35.05)).toBeCloseTo(25, 10))
  it('辺上は線形', () => expect(interpolateGeoid(g, 139.05, 35)).toBeCloseTo(15, 10))
  it('範囲外は null', () => {
    expect(interpolateGeoid(g, 138.9, 35.05)).toBeNull()
    expect(interpolateGeoid(g, 139.05, 35.2)).toBeNull()
  })
})
