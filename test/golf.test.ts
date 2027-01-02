import { expect, test } from 'bun:test'
import { Golf, HOLES, LEVELS, Shot, STEP, versus } from '../src/sim/golf.ts'

const fly = (shot: Shot) => { while (shot.outcome === 'flying') shot.step(); return shot }
/** Play until the shot in the air is over and the table is clear. */
const settle = (golf: Golf) => { for (let i = 0; i < 400 && golf.shot; i++) golf.step(0.1) }

test('every hole can be reached with one shot, and not by chance alone', () => {
  for (const hole of HOLES) {
    let good = 0, all = 0
    for (let a = 0; a < 120; a++) for (const power of [0.45, 0.6, 0.75, 0.9, 1]) {
      all++
      if (fly(new Shot(hole, 0, a / 120 * 2 * Math.PI, power)).outcome === 'in') good++
    }
    expect(good, hole.name).toBeGreaterThan(0)
    expect(good / all, hole.name).toBeLessThan(0.12)
  }
})

test('the probe follows the dots that were shown', () => {
  const golf = new Golf()
  golf.level = 'Cadet'
  golf.go(3)
  golf.pull(-1.2, 0.5)
  const dots = golf.preview()
  golf.shoot()
  for (let i = 0; i < 30; i++) golf.shot!.step()
  // A dot is drawn every sixth step, from the first on.
  expect(golf.shot!.age).toBeCloseTo(30 * STEP, 9)
  const near = Math.min(...Array.from({ length: dots.length / 2 }, (_, i) => Math.hypot(dots[2 * i]! - golf.shot!.x, dots[2 * i + 1]! - golf.shot!.z)))
  expect(near).toBeLessThan(0.02)
  expect(dots.length / 2 * 6 * STEP).toBeLessThanOrEqual(LEVELS.Cadet + 0.05)
})

test('a round counts shots against par, keeps the best and starts again after the ninth', () => {
  const golf = new Golf()
  const sink = () => {
    for (let a = 0; a < 720; a++) for (const power of [0.5, 0.6, 0.7, 0.8, 0.9, 1]) {
      const angle = a / 720 * 2 * Math.PI
      if (fly(new Shot(golf.now, golf.time, angle, power)).outcome !== 'in') continue
      golf.aim = { angle, power }
      return golf.shoot()
    }
  }
  // Straight away from everything is a shot, too.
  golf.aim = { angle: Math.PI, power: 1 }
  golf.shoot()
  settle(golf)
  expect(golf.strokes[0]).toBe(1)
  expect(golf.done[0]).toBe(false)
  sink()
  settle(golf)
  expect([golf.strokes[0], golf.done[0], golf.total, golf.best.Pilot[0]]).toEqual([2, true, 0, 2])
  golf.again()
  sink()
  settle(golf)
  expect([golf.best.Pilot[0], golf.total]).toEqual([1, -1])
  // A hole that is done takes no more shots.
  golf.pull(0, 0)
  golf.shoot()
  expect(golf.strokes[0]).toBe(1)
  for (let i = 1; i < HOLES.length; i++) { golf.next(); expect(golf.hole).toBe(i); sink(); settle(golf) }
  expect(golf.finished).toBe(true)
  expect(golf.status).toContain('All nine: 9 shots, ' + versus(9 - HOLES.reduce((sum, { par }) => sum + par, 0)))
  golf.next()
  expect([golf.hole, golf.finished, golf.total]).toEqual([0, false, 0])
  expect(golf.best.Pilot[0]).toBe(1)
})

test('shots made with the help of another level do not count', () => {
  const golf = new Golf()
  golf.nudge(1, 0)
  golf.shoot()
  settle(golf)
  golf.set('Ace')
  expect(golf.strokes[0]).toBe(0)
  golf.nudge(1, 0)
  golf.set('Cadet')
  expect(golf.aim).toBeUndefined()
})

test('the worlds on the table move as fast on every display', () => {
  for (const rate of [30, 72, 90, 144, 500]) {
    const golf = new Golf()
    golf.go(3)
    for (let i = 0; i < 4 * rate; i++) golf.step(1 / rate)
    expect(golf.time, rate + ' Hz').toBeCloseTo(4, 1)
  }
})
