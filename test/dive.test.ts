import { expect, test } from 'bun:test'
import { Quaternion } from 'three'
import { dateToUt } from '../src/sim/clock.ts'
import { Dive, diveBlock, DIVES, DURATION, FINDS } from '../src/sim/dive.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

const DT = 1 / 72
function start(id: (typeof DIVES)[number]['id'], level: 'Cadet' | 'Pilot' | 'Ace' = 'Pilot') {
  const world = new World()
  world.update(dateToUt(Date.UTC(2027, 0, 2, 12)), true)
  const ship = new Ship(world, 'earth'), site = DIVES.find((d) => d.id === id)!, dive = new Dive(site, level)
  ship.arcade.enabled = true
  expect(diveBlock(ship, site)).toBe('')
  ship.enter(dive)
  for (let i = 0; i < 160 && ship.jumpTime; i++) ship.step(DT)
  expect(ship.dive).toBe(dive)
  return { ship, dive, site, world }
}
/** Straight down below zero, straight up above it, at this share of full stick. */
function steer(ship: Ship, dive: Dive, push: number) {
  const up = ship.position.clone().sub(ship.world.get(dive.world).position).normalize()
  ship.thrust.copy(up.multiplyScalar(push).applyQuaternion(new Quaternion().copy(ship.attitude).invert()))
}
const fly = (ship: Ship, dive: Dive, seconds: number, push: () => number) => { for (let i = 0; i < seconds / DT && !dive.over; i++) { steer(ship, dive, push()); ship.step(DT) } }

for (const { id } of DIVES) test('a dive at ' + id + ' starts above the safe line, and the way down and back takes seconds', () => {
  const { ship, dive, site } = start(id)
  expect(dive.time).toBeLessThan(0)
  fly(ship, dive, 3.6, () => 0)
  expect([dive.depth, dive.strain, dive.finds.length]).toEqual([0, 0, FINDS])
  for (const { depth, worth } of dive.finds) { expect(depth).toBeGreaterThan(0); expect(worth).toBeGreaterThanOrEqual(15) }
  const before = dive.time
  while (dive.depth < 0.9 && dive.time < 60) { steer(ship, dive, -1); ship.step(DT) }
  const down = dive.time - before
  if (process.env.SHOW) console.log(id, down.toFixed(1), 's down, strain', dive.strain.toFixed(2))
  expect(down).toBeGreaterThan(5)
  expect(down).toBeLessThan(40)
  expect(ship.impact).toBeNull()
  expect(dive.strain).toBeGreaterThan(0.05)
  expect(dive.strain).toBeLessThan(0.8)
  while (dive.depth > 0 && !dive.over) { steer(ship, dive, 1); ship.step(DT) }
  expect(dive.over, site.title + ' can be left in time').toBe(false)
})

test('finds count only once they are above the safe line, and a chain is worth more', () => {
  const { ship, dive } = start('enceladus')
  fly(ship, dive, 3.6, () => 0)
  fly(ship, dive, 5, () => -1)
  const catchOne = () => { const find = dive.finds[0]!, { worth } = find; dive.place(ship, find.at, ship.position); ship.step(DT); return worth }
  const a = catchOne(), b = catchOne()
  expect([dive.caught, dive.hold, dive.stowed]).toEqual([2, a + 2 * b, 0])
  while (dive.hold && dive.time < 40) { steer(ship, dive, 1); ship.step(DT) }
  expect([dive.hold, dive.stowed]).toEqual([0, a + 2 * b])
  expect(dive.status).toMatch(/^1:\d\d · Hull \d+% · [\d,]+ points safe$/)
})

test('staying down too long costs the finds and brings the ship back up', () => {
  const { ship, dive } = start('venus', 'Ace')
  let score = -1
  dive.onFinish = (points) => { score = points }
  fly(ship, dive, 3.6, () => 0)
  fly(ship, dive, 60, () => -1)
  expect([dive.over, dive.lost, score]).toEqual([true, true, 0])
  expect(ship.jumpTime).toBeGreaterThan(0)
  for (let i = 0; i < 160 && ship.jumpTime; i++) ship.step(DT)
  expect(ship.dive).toBe(dive)
  expect(ship.altitude).toBeGreaterThan(dive.site.top)
  expect(dive.status).toContain('The hull gave way')
  // It can be tried again right away.
  const next = new Dive(dive.site, 'Ace')
  ship.enter(next)
  expect([ship.jumpTime, ship.dive]).toEqual([0, next])
})

test('the clock ends a dive, and what is still aboard below is left there', () => {
  const { ship, dive } = start('jupiter', 'Cadet')
  fly(ship, dive, 3.6, () => 0)
  fly(ship, dive, 4, () => -1)
  expect(dive.depth).toBeGreaterThan(0)
  dive.finds.forEach((find) => find.at.setScalar(0))
  Object.assign(dive, { time: DURATION - 0.2, hold: 50, stowed: 120, chain: 0 })
  dive.onFinish = (points) => expect(points).toBe(120)
  fly(ship, dive, 1, () => 0)
  expect([dive.over, dive.lost, dive.record]).toEqual([true, false, true])
  expect(dive.status).toBe('50 left below · New best · 120 points')
})

test('nobody falls into Jupiter or the Sun, and what was safe before a crash still counts', () => {
  for (const id of ['jupiter', 'sun'] as const) for (const rate of [30, 144]) for (const boost of [false, true]) {
    const { ship, dive, site } = start(id, 'Cadet')
    while (dive.time < 0) ship.step(1 / rate)
    let least = Infinity
    for (let i = 0; i < 16 * rate && !dive.over && dive.strain < .9; i++) { steer(ship, dive, -1); ship.boost = boost; ship.step(1 / rate); least = Math.min(least, ship.altitude) }
    expect(ship.impact).toBeNull()
    expect(least, id + rate).toBeWithin(.4 * site.low, .6 * site.low)
    expect(dive.depth).toBe(1)
  }
  const { ship, dive } = start('jupiter')
  const scores: number[] = []
  dive.onFinish = (points) => scores.push(points)
  fly(ship, dive, 3.6, () => 0)
  dive.hold = 70
  ship.step(DT)
  // Whoever leaves now has these.
  expect(scores).toEqual([70])
})

test('the dive at Io begins in the light of the Sun', () => {
  const { ship, world } = start('io'), io = world.get('io'), up = ship.position.clone().sub(io.position).normalize()
  expect(world.get('sun').position.clone().sub(io.position).normalize().dot(up)).toBeWithin(.15, .6)
})

test('there is no dive into a Sun that is a black hole', () => {
  const world = new World()
  world.update(dateToUt(Date.UTC(2027, 0, 2, 12)), true)
  const ship = new Ship(world, 'earth')
  ship.arcade.enabled = true
  const sun = world.get('sun')
  sun.body = { ...sun.body, template: 'blackhole' }
  expect(diveBlock(ship, DIVES.find((d) => d.id === 'sun')!)).toContain('gone')
})

test('once a dive is over the air is as thick as ever', () => {
  const { ship, dive } = start('venus', 'Cadet')
  fly(ship, dive, 3.6, () => 0)
  fly(ship, dive, 9, () => -1)
  const pace = () => { for (let i = 0; i < 40; i++) { ship.thrust.set(0, 0, -1); ship.step(DT) } return ship.arcade.velocity.length() }
  expect(pace()).toBeGreaterThan(5.5)
  dive.time = DURATION
  ship.step(DT)
  expect([dive.over, ship.dive]).toEqual([true, dive])
  const after = pace()
  ship.dive = undefined
  expect(pace() / after).toBeWithin(.8, 1.25)
})

test('the message fits the dashboard, and the page adds time and hull', () => {
  for (const { id } of DIVES) {
    const { ship, dive } = start(id)
    fly(ship, dive, 4, () => 0)
    expect(dive.news.length, id).toBeLessThan(33)
    expect(dive.status).toBe('1:40 · Hull 100% · ' + dive.news)
  }
})
