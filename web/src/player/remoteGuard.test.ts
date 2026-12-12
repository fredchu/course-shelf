import { describe, expect, it } from 'vitest'
import { maskStuckRemote } from './remoteGuard'

function fakeVideo(state: string, wireless: boolean) {
  const remote = { state, prompt: () => Promise.resolve(), watchAvailability() { return this } }
  return { remote, webkitCurrentPlaybackTargetIsWireless: wireless } as unknown as HTMLVideoElement & { remote: typeof remote }
}

describe('maskStuckRemote', () => {
  it('reports a stuck "connecting" as disconnected when nothing is playing wirelessly', () => {
    const v = fakeVideo('connecting', false)
    maskStuckRemote(v)
    expect(v.remote.state).toBe('disconnected')
  })

  it('keeps real states', () => {
    for (const [state, wireless] of [['connecting', true], ['connected', false], ['disconnected', false]] as const) {
      const v = fakeVideo(state, wireless)
      maskStuckRemote(v)
      expect(v.remote.state).toBe(state)
    }
  })

  it('follows later changes and keeps the remote usable', () => {
    const v = fakeVideo('disconnected', false)
    const real = v.remote
    maskStuckRemote(v)
    real.state = 'connecting'
    expect(v.remote.state).toBe('disconnected')
    ;(v as unknown as { webkitCurrentPlaybackTargetIsWireless: boolean }).webkitCurrentPlaybackTargetIsWireless = true
    expect(v.remote.state).toBe('connecting')
    expect('prompt' in v.remote && 'state' in v.remote).toBe(true)
    expect(v.remote.watchAvailability()).toBe(real)
  })

  it('does nothing without remote playback', () => {
    const v = {} as HTMLVideoElement
    maskStuckRemote(v)
    expect('remote' in v).toBe(false)
  })
})
