import { describe, expect, it } from 'vitest'
import { formatSightHash, parseSightHash } from './urlSync'

describe('sight hash', () => {
  it('format → parse で往復できる', () => {
    const v = { lat: 35.68852, lng: 139.692477, floor: 15, heading: 270 }
    expect(parseSightHash(formatSightHash(v))).toEqual(v)
  })
  it('heading は 0〜359 に丸める', () => {
    expect(formatSightHash({ lat: 35, lng: 139, floor: 1, heading: 360 })).toBe('#sight=35.000000,139.000000,1,0')
    expect(parseSightHash('#sight=35,139,5,-90')?.heading).toBe(270)
  })
  it('接頭辞が違う・要素数が違う・数値でないものは null', () => {
    expect(parseSightHash('')).toBeNull()
    expect(parseSightHash('#other=1,2,3,4')).toBeNull()
    expect(parseSightHash('#sight=35,139,5')).toBeNull()
    expect(parseSightHash('#sight=35,139,5,90,1')).toBeNull()
    expect(parseSightHash('#sight=a,139,5,90')).toBeNull()
    expect(parseSightHash('#sight=35,,5,90')).toBeNull()
  })
  it('範囲外の緯度経度・階数は null', () => {
    expect(parseSightHash('#sight=91,139,5,90')).toBeNull()
    expect(parseSightHash('#sight=35,181,5,90')).toBeNull()
    expect(parseSightHash('#sight=35,139,0,90')).toBeNull()
    expect(parseSightHash('#sight=35,139,151,90')).toBeNull()
    expect(parseSightHash('#sight=35,139,5.5,90')).toBeNull()
  })
  it('150F (スカイツリー天望回廊) まで受け付ける', () => {
    expect(parseSightHash('#sight=35.710063,139.8107,150,0')).toMatchObject({ floor: 150 })
  })
})
