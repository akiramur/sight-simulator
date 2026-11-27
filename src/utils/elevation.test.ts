import { describe, expect, it } from 'vitest'
import { FLOOR_RANGE, SITES } from '../config'
import { clampFloor, floorToEllipsoidHeight, heightToFloor, liftAboveSurface, resolveGround } from './elevation'

describe('floorToEllipsoidHeight', () => {
  it('1F は地面 + 目線', () => expect(floorToEllipsoidHeight(1, 100)).toBe(101.5))
  it('10F は地面 + 9階分 + 目線', () => expect(floorToEllipsoidHeight(10, 100)).toBe(128.5))
  it('階高・目線を上書きできる', () =>
    expect(floorToEllipsoidHeight(3, 0, { floorHeight: 2.8, eyeOffset: 1.4 })).toBeCloseTo(7, 10))
  it('範囲外の階はクランプ', () => {
    expect(floorToEllipsoidHeight(0, 100)).toBe(101.5)
    expect(floorToEllipsoidHeight(999, 0)).toBe(floorToEllipsoidHeight(FLOOR_RANGE.max, 0))
  })
})

describe('heightToFloor', () => {
  it('floorToEllipsoidHeight の逆', () => {
    for (const f of [1, 2, 10, 25, 40, 84, 117, 150]) expect(heightToFloor(floorToEllipsoidHeight(f, 37.5), 37.5)).toBe(f)
  })
  it('範囲内に丸める', () => {
    expect(heightToFloor(-50, 0)).toBe(1)
    expect(heightToFloor(9999, 0)).toBe(FLOOR_RANGE.max)
  })
})

describe('clampFloor', () => {
  it('小数は丸める', () => expect(clampFloor(9.6)).toBe(10))
})

describe('resolveGround', () => {
  const ok = { fetchGsi: async () => ({ elevation: 3.2, hsrc: '5m' }), geoidAt: () => 36.7613 }
  it('GSI 標高 + ジオイド', async () => {
    const r = await resolveGround(139.7, 35.6, ok)
    expect(r.source).toBe('gsi+geoid')
    expect(r.height).toBeCloseTo(39.9613, 6)
  })
  it('DEM が無ければ terrain', async () => {
    const r = await resolveGround(139.7, 35.6, { ...ok, fetchGsi: async () => null, terrainHeight: async () => 50 })
    expect(r).toMatchObject({ source: 'terrain', height: 50 })
  })
  it('通信失敗でも terrain にフォールバック', async () => {
    const r = await resolveGround(139.7, 35.6, {
      ...ok,
      fetchGsi: async () => {
        throw new Error('net')
      },
      terrainHeight: async () => 12,
    })
    expect(r.source).toBe('terrain')
  })
  it('ジオイド範囲外は DEM を呼ばず terrain', async () => {
    let called = false
    const r = await resolveGround(0, 0, {
      geoidAt: () => null,
      fetchGsi: async () => ((called = true), null),
      terrainHeight: async () => 7,
    })
    expect(called).toBe(false)
    expect(r.height).toBe(7)
  })
  it('reports elevation unavailable if DEM and terrain both fail', async () => {
    const r = await resolveGround(139.7, 35.6, {
      ...ok,
      fetchGsi: async () => null,
      terrainHeight: async () => { throw new Error('net') },
    })
    expect(r).toMatchObject({ source: 'unavailable', height: null })
  })
  it('accepts a terrain elevation of zero meters', async () => {
    const r = await resolveGround(139.7, 35.6, {
      ...ok,
      fetchGsi: async () => null,
      terrainHeight: async () => 0,
    })
    expect(r).toMatchObject({ source: 'terrain', height: 0 })
  })
})

// Match the standalone floorToHeight (ground + (floor-1)*3.0 + 1.5) exactly for the five existing sites and their floors.
describe('単体版との互換', () => {
  const legacy = (floor: number, ground: number) => ground + (floor - 1) * 3.0 + 1.5
  for (const site of SITES) {
    for (const floor of [1, 10, 30]) {
      it(`${site.id} ${floor}F`, () => {
    const ground = 20 + site.lat // Arbitrary ground height that varies by site.
        expect(floorToEllipsoidHeight(floor, ground)).toBe(legacy(floor, ground))
      })
    }
  }
})

describe('liftAboveSurface', () => {
  it('描画地形より下なら、地形 + 目線高まで持ち上げる', () => {
    // Tokyo Tower 3F measurement: camera at 62.7m / rendered terrain at 67.2m.
    expect(liftAboveSurface(62.7, 67.2)).toBeCloseTo(68.7, 10)
  })
  it('地形より上なら変えない', () => {
    expect(liftAboveSurface(98.7, 67.2)).toBe(98.7)
  })
  it('地形が不明なら変えない', () => {
    expect(liftAboveSurface(62.7, undefined)).toBe(62.7)
  })
  it('目線高を指定できる', () => {
    expect(liftAboveSurface(10, 10, 2)).toBe(12)
  })
})
