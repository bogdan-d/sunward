import { expect, test } from 'bun:test'
import { Playback } from '../src/sim/encounter.ts'

test('a finite encounter holds the last frame in either direction and resumes from a scrubbed time', () => {
  const view = new Playback(40)
  view.tick(41)
  expect([view.seconds, view.paused]).toEqual([40, true])
  view.rate = -2
  view.play()
  view.tick(.25)
  expect(view.seconds).toBe(39.5)
  view.seek(8)
  view.tick(1)
  expect([view.seconds, view.paused]).toEqual([8, true])
  view.play()
  view.tick(5)
  expect([view.seconds, view.paused]).toEqual([0, true])
  view.play()
  expect(view.seconds).toBe(40)
})

test('a repeating beam wraps in either direction without losing overshoot', () => {
  const beam = new Playback(24, true)
  beam.tick(48.5)
  expect(beam.seconds).toBeCloseTo(.5)
  beam.rate = -.5
  beam.tick(2)
  expect(beam.seconds).toBeCloseTo(23.5)
  expect(beam.paused).toBe(false)
})
