import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { dateToUt } from '../src/sim/clock.ts'
import { SHOEMAKER, SHOEMAKER_FRAGMENTS, SHOEMAKER_VIEW, shoemakerAt, shoemakerObserver } from '../src/sim/shoemaker.ts'
import { SECONDS_PER_DAY, World } from '../src/sim/world.ts'

const deg = Math.PI / 180
const july = (t: string) => dateToUt(Date.parse(`1994-07-${t}Z`))

test('the 21 entries use event time at Jupiter and rewind across the G and Q impacts', () => {
  const { start, first, peak, last, end } = SHOEMAKER
  expect(shoemakerAt(start).count).toBe(0)
  expect(first).toBe(july('16T19:28:00'))
  expect(peak).toBe(july('18T06:50:42'))
  expect(last).toBe(july('22T07:22:54'))
  expect(shoemakerAt(end).count).toBe(21)
  expect(shoemakerAt(end).next).toBeUndefined()
  const pair = shoemakerAt(july('20T19:15:00'))
  expect(pair.last?.name).toBe('Q2')
  expect(pair.next?.name).toBe('Q1')
  const hit = shoemakerAt(peak)
  expect(hit.last?.name).toBe('G')
  expect(hit.last?.received).toBe(july('18T07:33:33'))
  expect(shoemakerAt(peak - 1 / SECONDS_PER_DAY).next).toBe(hit.last)
})

test('the entire train approaches from the south and meets the rotating oblate cloud deck', () => {
  const world = new World(), jupiter = world.get('jupiter')
  const polar = 1 - jupiter.body.flattening!
  let distance = 0
  for (const f of SHOEMAKER_FRAGMENTS) {
    const start = f.orbit.position(SHOEMAKER.start)
    expect(start.length()).toBeGreaterThan(distance)
    distance = start.length()
    world.update(f.ut, true)
    const site = f.orbit.position(f.ut).applyQuaternion(jupiter.spin.clone().invert())
    expect(site.distanceTo(f.site)).toBeLessThan(0.01)
    expect(Math.hypot(site.x, site.y / polar, site.z)).toBeCloseTo(jupiter.body.radius, 4)
    const velocity = f.orbit.velocity(f.ut).divideScalar(SECONDS_PER_DAY)
    expect(velocity.y).toBeGreaterThan(59)
    expect(velocity.length()).toBeCloseTo(60.5, 0)
  }
})

test('G is behind the limb for Earth, visible from the chosen station and sunlit near disc centre 105 minutes later', () => {
  const world = new World(), jupiter = world.get('jupiter')
  const { pitch, yaw, radii } = SHOEMAKER_VIEW
  const eye = new Vector3().setFromSphericalCoords(radii * jupiter.body.radius, Math.PI / 2 - pitch, yaw)
  const g = shoemakerAt(SHOEMAKER.peak).last!
  const normal = g.site.clone().setY(g.site.y / (1 - jupiter.body.flattening!) ** 2).normalize()
  for (const ut of [SHOEMAKER.approach, SHOEMAKER.peak, SHOEMAKER.scars]) {
    world.update(ut, true)
    const p = ut < g.ut ? g.orbit.position(ut) : g.site.clone().applyQuaternion(jupiter.spin)
    const up = normal.clone().applyQuaternion(jupiter.spin)
    const { at, face } = shoemakerObserver(world)
    expect(p.clone().add(jupiter.position).sub(at).angleTo(face.sub(at))).toBeLessThan(21 * deg)
    expect(p.clone().sub(eye).angleTo(eye.clone().negate())).toBeLessThan(17 * deg)
    if (ut === g.ut) {
      const earth = world.get('earth').position.clone().sub(jupiter.position).sub(p)
      expect(Math.abs(up.angleTo(earth) / deg - 96.4)).toBeLessThan(0.5)
      expect(up.dot(eye.clone().sub(p))).toBeGreaterThan(0)
      expect(up.dot(jupiter.position)).toBeGreaterThan(0)
    } else if (ut === SHOEMAKER.scars) {
      expect(up.dot(jupiter.position)).toBeLessThan(0)
      expect(p.angleTo(eye)).toBeLessThan(1 * deg)
    }
  }
})
