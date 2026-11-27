import { describe, expect, it, vi } from 'vitest'
import { FLOOR_RANGE } from '../config'
import { createSightStore } from './store'

describe('sight store', () => {
  it('地面高が解決されると eyeHeight を導出', () => {
    const { store, actions } = createSightStore()
    expect(store.getState().eyeHeight).toBeNull()
    actions.setGround(100, 'test')
    actions.setFloor(10)
    expect(store.getState().eyeHeight).toBe(128.5)
  })
  it('位置変更で地面高は未解決に戻り eyeHeight も null', () => {
    const { store, actions } = createSightStore()
    actions.setGround(100, 'test')
    actions.setPosition(35.7, 139.7, 'mapbox')
    expect(store.getState()).toMatchObject({ groundHeight: null, eyeHeight: null, lat: 35.7, origin: 'mapbox' })
  })
  it('heading は正規化、floor/fov はクランプ', () => {
    const { store, actions } = createSightStore()
    actions.setHeading(-90)
    actions.setFloor(999)
    actions.setFov(10)
    expect(store.getState()).toMatchObject({ heading: 270, floor: FLOOR_RANGE.max, fov: 50 })
  })
  it('enterSight で transitioning、exitSight で explore に戻り位置を引き継ぐ', () => {
    const { store, actions } = createSightStore()
    actions.enterSight({ lat: 35.1, lng: 139.1, heading: 450, floor: 6 })
    expect(store.getState()).toMatchObject({ mode: 'transitioning', heading: 90, floor: 6 })
    actions.setMode('sight')
    actions.exitSight({ lat: 35.2, lng: 139.2, heading: 10 })
    expect(store.getState()).toMatchObject({ mode: 'explore', lat: 35.2, heading: 10, origin: 'cesium' })
  })
  it('origin で購読側が自分の更新を無視できる', () => {
    const { store, actions } = createSightStore()
    const fromOthers = vi.fn()
    store.subscribe((s) => {
      if (s.origin !== 'mapbox') fromOthers()
    })
    actions.setPosition(35.5, 139.5, 'mapbox')
    expect(fromOthers).not.toHaveBeenCalled()
    actions.setHeading(10, 'cesium')
    expect(fromOthers).toHaveBeenCalledOnce()
  })
})
