import { describe, expect, it } from 'vitest'
import { normalizeHeading, offsetLonLat } from './geo'

describe('normalizeHeading', () => {
  it('負・360 以上を正規化', () => {
    expect(normalizeHeading(-90)).toBe(270)
    expect(normalizeHeading(360)).toBe(0)
    expect(normalizeHeading(725)).toBe(5)
  })
})

describe('offsetLonLat', () => {
  it('北へ 111.32m で緯度 +0.001°', () => {
    const p = offsetLonLat(139, 35, 0, 111.32)
    expect(p.lat).toBeCloseTo(35.001, 6)
    expect(p.lon).toBeCloseTo(139, 9)
  })
  it('東へ進むと経度のみ増える', () => {
    const p = offsetLonLat(139, 35, 90, 100)
    expect(p.lon).toBeGreaterThan(139)
    expect(p.lat).toBeCloseTo(35, 9)
  })
})
