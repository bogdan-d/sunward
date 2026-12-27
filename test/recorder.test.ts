import { expect, test } from 'bun:test'
import { MAX_SAMPLES, Recorder } from '../src/view/recorder.ts'

const render = { calls: 17, triangles: 1234 }

test('a report uses the delivered viewport and frame intervals, excluding suspended and paused time', () => {
  const recorder = new Recorder()
  const frame = (t: number, height = 1000, scene = 'Bridge') =>
    recorder.measure(t, 3, 100, scene, 'moon', 2 * height, height, 1000, render)
  frame(0)
  expect(recorder.finish()).toBeUndefined()
  recorder.toggle(false)
  frame(10)
  frame(20)
  frame(40, 600)
  frame(50, 900, 'Hover')
  recorder.interrupt()
  frame(3000)
  frame(3010)
  recorder.toggle(false)
  frame(5010)
  recorder.toggle(false)
  frame(6010)
  frame(6020)
  const report = recorder.finish()!
  expect(report.interruptions).toBe(2)
  expect(report.samples.map(s => [s.scene, s.frames, s.seconds])).toEqual([
    ['Bridge', 2, 0.03], ['Hover', 1, 0.01], ['Bridge', 1, 0.01], ['Bridge', 1, 0.01],
  ])
  expect(report.samples[0]).toMatchObject({ fps: 66.67, late: 1, scale: 80, minScale: 60, eyeWidth: 1200, eyeHeight: 600, workMs: 3, draws: 17 })
  expect(report.p95Ms).toBe(20)
  expect(report.assumedRate).toBe(false)
  expect(recorder.active).toBe(false)
})

test('the percentile counts individual frames across different refresh rates and the next session starts fresh', () => {
  const recorder = new Recorder()
  const frame = (t: number, hz?: number) => recorder.measure(t, 2, hz, 'Overview', '', 900, 900, 900, render)
  recorder.toggle(true)
  for (let i = 0; i <= 99; i++) frame(i * 10, 100)
  frame(1010)
  const report = recorder.finish()!
  expect(report.mode).toBe('Mixed reality')
  expect(report.p95Ms).toBe(10)
  expect(report.assumedRate).toBe(true)
  expect(report.samples.map(s => s.targetHz)).toEqual([100, 72])
  expect(report.samples[1]!.late).toBe(0)
  recorder.toggle(false)
  for (let i = 0; i <= MAX_SAMPLES + 1; i++) frame(1000 * i, 90)
  expect(recorder.active).toBe(false)
  const next = recorder.finish()!
  expect(next.full).toBe(true)
  expect(next.samples.length).toBe(MAX_SAMPLES)
  expect(next.assumedRate).toBe(false)
  expect(next.p95Ms).toBe(1000)
})
