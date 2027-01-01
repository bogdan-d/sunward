import { expect, test } from 'bun:test'
import { elapsed, front, galacticType, HOME, LENGTH, settle, settled, SHIPS, spread, turning } from '../src/sim/settlement.ts'

const galaxy = settle(4096), { stars, kinds, arrivals, spans } = galaxy
const fast = 0, slow = 2
/** kpc from home before anything has moved */
const away = (i: number) => Math.hypot(stars[3 * i]! * Math.cos(stars[3 * i + 1]!) - HOME, stars[3 * i]! * Math.sin(stars[3 * i + 1]!))

test('fast ships spread in a circle at the speed of ships and stops together', () => {
  // A light-year takes ten years, and every tenth one a stop of five hundred.
  expect(front(.1) / 306.6).toBeCloseTo(10 / 600, 4)
  let checked = 0
  for (let i = 0; i < kinds.length; i++) {
    const distance = away(i)
    if (distance < 3 || stars[3 * i]! > 11) continue
    const time = arrivals[3 * i + fast]! * spans[fast]!
    // Never faster than the front, and hardly slower for having to go from star to star.
    expect(time).toBeGreaterThan(distance / front(.1) * .97)
    expect(time).toBeLessThan(distance / front(.1) * 1.18)
    checked++
  }
  expect(checked).toBeGreaterThan(2000)
})

test('the turning galaxy carries slow settlers round, and halves the time they need', () => {
  const speed = front(SHIPS[slow]), still = 23.2 / speed
  expect(spans[slow]).toBeLessThan(.55 * still)
  // No faster than that either, as it would be if only home or only the other stars moved.
  expect(spans[slow]).toBeGreaterThan(.44 * still)
  expect(spans[slow]! * turning(HOME) / (2 * Math.PI)).toBeWithin(2, 3.5)
  // On the far side at home's distance, long before anyone could have crossed over.
  let far = 0, count = 0
  for (let i = 0; i < kinds.length; i++) {
    if (Math.abs(stars[3 * i]! - HOME) > 1 || Math.cos(stars[3 * i + 1]!) > -.8) continue
    far += arrivals[3 * i + slow]! * spans[slow]!
    count++
  }
  expect(far / count).toBeLessThan(.4 * 2 * HOME / speed)
})

test('the count of settled stars climbs from one Sun to the whole galaxy', () => {
  const share = settled(galaxy)
  for (const ship of [0, 1, 2]) {
    let last = 0
    for (let t = 0; t <= LENGTH; t += .25) {
      const { all, core } = share(ship, t)
      expect(all).toBeGreaterThanOrEqual(last)
      expect(core).toBeWithin(0, 1.0001)
      last = all
    }
    expect(galacticType(share(ship, 0).all)).toBeCloseTo(2, 6)
    expect(share(ship, LENGTH).all).toBe(1)
  }
  expect(galacticType(1)).toBe(3)
  expect([elapsed(0), elapsed(LENGTH)]).toEqual([0, 1])
})

test('stars out of everyone’s reach do not hold up the end', () => {
  // A few hundred patches around home, and one alone at the far rim, further than any ship goes.
  const near = Array.from({ length: 400 }, (_, i) => [HOME + .5 * Math.sin(i), .06 * Math.cos(1.7 * i), 0]).flat()
  const { arrival, span } = spread(new Float32Array([...near, 14.9, Math.PI, 0]), 5)
  expect(span).toBeWithin(.05, .5)
  expect(arrival.at(-1)).toBe(1)
  expect(arrival.every((a) => a >= 0 && a <= 1)).toBeTrue()
})
