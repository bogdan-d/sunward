import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { dateToUt } from '../src/sim/clock.ts'
import { Course, earthSpeed } from '../src/sim/course.ts'
import { craterOf, massOf, ROCK, SLUG, WARNINGS, yieldOf } from '../src/sim/defense.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

const DAY = 86400
function warned(warning: number) {
  const world = new World()
  world.update(dateToUt(Date.UTC(2027, 0, 1)), true)
  const ship = new Ship(world, 'earth'), { defense } = ship
  ship.arcade.enabled = true
  defense.warning = warning
  defense.start(ship)
  return { world, ship, defense }
}
const fly = (ship: Ship, seconds: number) => { for (let i = 0; i < seconds * 72; i++) ship.step(1 / 72) }
const page = (ship: Ship) => ship.defense.page(ship)
const press = (ship: Ship, text: string) => {
  const { entries, actions } = page(ship), found = [...entries, ...actions].find((control) => control.text.startsWith(text))
  if (!found) throw new Error(text + ' not among ' + [...entries, ...actions].map((control) => control.text).join(', '))
  found.press()
}
const reload = (ship: Ship) => resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
const now = (ship: Ship) => page(ship).stats![1]![1]

test('a course comes back to where it started, and what flies beside it does so smoothly', () => {
  const { defense } = warned(0), { start, hit, end } = defense.untouched!
  // The last step ends just under the ground.
  expect((end - hit!) * DAY).toBeWithin(0, 60)
  // From ten years before to the ground and all the way back.
  const p = new Vector3(), v = new Vector3()
  defense.untouched!.at(hit! - 1, p, v)
  const back = new Course({ ut: hit! - 1, p, v }, start.ut)
  expect(back.start.p.distanceTo(start.p)).toBeLessThan(2)
  // The speed it gives is the speed at which the place it gives moves.
  const q = new Vector3(), w = new Vector3()
  for (let i = 0; i < 60; i++) {
    const ut = start.ut + 61.3 * i
    defense.untouched!.at(ut, p, v)
    defense.untouched!.at(ut + 10 / DAY, q, w)
    expect(q.sub(p).sub(v.add(w).multiplyScalar(5)).length()).toBeLessThan(1e-4)
  }
})

test('every warning leads to the place and about the day it names, at a speed from space', () => {
  for (const [i, { days, lat, lon }] of WARNINGS.entries()) {
    const { world, defense } = warned(i), hit = defense.untouched!.hit!, there = new World()
    expect(hit - world.ut).toBeWithin(days - 0.1, days + 3.1)
    there.update(hit, true)
    const earth = there.get('earth'), v = new Vector3(), p = defense.untouched!.at(hit, new Vector3(), v).sub(earth.position).applyQuaternion(earth.spin.clone().invert()).normalize()
    expect(Math.asin(p.y) * 180 / Math.PI).toBeCloseTo(lat, 0)
    expect(Math.atan2(-p.z, p.x) * 180 / Math.PI).toBeCloseTo(lon, 0)
    expect(v.sub(earthSpeed(hit, new Vector3())).length()).toBeWithin(17, 18.5)
    expect(defense.untouched!.start.ut).toBeCloseTo(world.ut, 9)
  }
})

test('ten years ahead a few impactors save Earth, and as late as twenty days they do nothing', () => {
  const early = warned(0), late = warned(2)
  for (const { ship } of [early, late]) {
    press(ship, 'Jump to')
    fly(ship, 3)
    expect(ship.defense.body!.range(ship)).toBeCloseTo(0.7, 3)
    for (let i = 0; i < SLUG.count; i++) { press(ship, 'Send impactor'); fly(ship, 6) }
    expect(page(ship).entries.some(({ text }) => text.startsWith('Send'))).toBeFalse()
    expect(ship.defense.body!.range(ship)).toBeCloseTo(0.7, 3)
  }
  expect(now(early.ship)).toStartWith('Misses by')
  expect(now(late.ship)).toBe(page(late.ship).stats![0]![1])
  // About three times the change in speed times the time, which is what a longer or shorter year adds up to.
  const change = SLUG.count * SLUG.push * SLUG.tonnes * SLUG.speed / (massOf(ROCK.metres) / 1000), marks = early.defense.plot(early.world).marks
  const moved = Math.hypot(marks.at(-1)!.x - marks.at(-2)!.x, marks.at(-1)!.y - marks.at(-2)!.y) * 6378
  expect(moved / (3 * change * 3652 * DAY)).toBeWithin(0.3, 1.5)
})

test('the gravity tug passes the months it promises, moves the rock and can be left at any time', () => {
  const { world, ship, defense } = warned(0), from = world.ut, aurora = ship.traffic[0]!, before = aurora.range(ship) && aurora.position.distanceTo(world.get('earth').position)
  press(ship, 'Jump to')
  fly(ship, 3)
  press(ship, 'Tug for 180')
  fly(ship, 20)
  expect(defense.tow).toBeUndefined()
  expect(world.ut - from).toBeCloseTo(180, 2)
  expect(defense.body!.range(ship)).toBeCloseTo(0.25, 3)
  expect(now(ship)).toStartWith('Misses by')
  // Everyone else is still in orbit.
  expect(aurora.lost).toBeFalse()
  expect(Math.abs(aurora.position.distanceTo(world.get('earth').position) - before)).toBeLessThan(5)
  press(ship, 'Tug for 180')
  fly(ship, 7)
  ship.thrust.set(0, 0, 1)
  ship.step(1 / 72)
  ship.thrust.set(0, 0, 0)
  expect(defense.tow).toBeUndefined()
  expect(world.ut - from).toBeWithin(190, 350)
  fly(ship, 1)
  expect(defense.body!.range(ship)).toBeLessThan(0.5)
})

test('the lance breaks it up, and how many pieces still hit depends on the time they have to spread', () => {
  const hits = [0, 2].map((warning) => {
    const { ship, defense } = warned(warning)
    press(ship, 'Jump to')
    fly(ship, 3)
    ship.weapons.select('Ship lance')
    ship.forge.trigger()
    expect(defense.burning).toBeTrue()
    fly(ship, 16)
    expect(defense.broken).toBeDefined()
    fly(ship, 1)
    expect(defense.pieces).toHaveLength(40)
    const mass = defense.pieces.reduce((sum, { metres }) => sum + massOf(metres), 0)
    expect(mass / massOf(ROCK.metres)).toBeCloseTo(0.8, 5)
    const drift = defense.shards.reduce((sum, { metres, kick }) => sum.addScaledVector(kick, massOf(metres)), new Vector3())
    expect(drift.length() / mass).toBeLessThan(1e-12)
    return defense.hits.length
  })
  expect(hits[0]).toBeLessThan(3)
  expect(hits[1]).toBeGreaterThan(20)
})

test('the encounter shows a strike from above and a miss from beside the rock, whoever flies', () => {
  for (const arcade of [true, false]) {
    const { world, ship, defense } = warned(0), earth = world.get('earth'), up = () => ship.position.distanceTo(earth.position) - 6378
    ship.setArcade(arcade)
    press(ship, 'Skip to the encounter')
    fly(ship, 3)
    expect((defense.due - world.ut) * DAY).toBeWithin(60, 75)
    expect(up()).toBeWithin(100, 150)
    fly(ship, 140)
    expect(up()).toBeWithin(100, 150)
    expect(page(ship).tip).toContain('crater')
    press(ship, 'New warning')
    expect(defense.active).toBeFalse()
  }
  for (const arcade of [true, false]) {
    const { ship, defense } = warned(0)
    press(ship, 'Jump to')
    fly(ship, 3)
    for (let i = 0; i < 4; i++) { press(ship, 'Send impactor'); fly(ship, 6) }
    ship.setArcade(arcade)
    press(ship, 'Skip to the encounter')
    fly(ship, 90)
    expect(defense.body!.range(ship)).toBeWithin(0.6, 0.8)
    expect(page(ship).tip).toStartWith('Earth is safe')
    press(ship, 'Watch it untouched')
    fly(ship, 3)
    expect((defense.due - ship.world.ut) * DAY).toBeWithin(60, 75)
  }
})

test('a mission comes back from a saved flight with its course, its pieces and its tools', () => {
  const { world, ship, defense } = warned(1)
  press(ship, 'Jump to')
  fly(ship, 3)
  press(ship, 'Push')
  press(ship, 'Send impactor')
  expect(() => saveFlight(ship)).toThrow()
  fly(ship, 6)
  const copy = () => resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  let other = copy()
  expect(other.defense.slugs).toBe(3)
  expect(other.defense.way).toBe(defense.way)
  expect(now(other)).toBe(now(ship))
  expect(other.defense.pieces[0]!.near.range).toBeCloseTo(defense.pieces[0]!.near.range, 0)
  ship.forge.trigger()
  fly(ship, 17)
  other = copy()
  while (other.defense.busy) other.defense.step(other, 0)
  expect(other.defense.pieces).toHaveLength(40)
  expect(other.defense.hits.length).toBe(defense.hits.length)
  expect(other.defense.body!.position.distanceTo(defense.body!.position)).toBeLessThan(1e-3)
  const raw = JSON.parse(JSON.stringify(saveFlight(ship)))
  raw.defense.from.p[0] = 'far'
  expect(() => resumeFlight(new World(), readFlight(raw))).toThrow()
  // A different law of gravity ends it as well, even if the flight is saved before it goes on.
  other.paused = true
  other.lab.cycleGravity()
  expect(reload(other).defense.active).toBeFalse()
  // Breaking up a world sends everything else off its true path, which ends the mission.
  ship.shatter(world.get('mars'))
  fly(ship, 0.1)
  expect(ship.defense.active).toBeFalse()
})

test('the harm follows from the size', () => {
  // Meteor Crater in Arizona: some 50 m of iron at 12.8 km/s dug 1.2 km. Stone digs less.
  expect(craterOf(50, 12.8)).toBeWithin(0.6, 1.3)
  expect(yieldOf(ROCK.metres, 17.6)).toBeWithin(1500, 1800)
})

test('a finished tug and a station kept without arcade controls survive a save', () => {
  for (const arcade of [true, false]) {
    const { ship, defense } = warned(0)
    ship.setArcade(arcade)
    press(ship, 'Jump to')
    fly(ship, 3)
    expect(reload(ship).defense.body!.range(ship)).toBeLessThan(1)
    press(ship, 'Tug for 180')
    fly(ship, 20)
    const other = reload(ship)
    expect(now(other)).toBe(now(ship))
    expect(other.defense.body!.range(other)).toBeCloseTo(defense.body!.range(ship), 3)
  }
})

test('the chart agrees with what the pieces do', () => {
  for (const year of [1960, 2027, 2150]) {
    const world = new World()
    world.update(dateToUt(Date.UTC(year, 5, 1)), true)
    const ship = new Ship(world, 'earth'), { defense } = ship
    defense.warning = 2
    defense.start(ship)
    press(ship, 'Jump to')
    ship.arcade.enabled = true
    fly(ship, 3)
    ship.forge.trigger()
    fly(ship, 17)
    const { reach, marks } = defense.plot(world), pieces = defense.pieces.slice(1)
    marks.filter(({ kind }) => kind === 'piece').forEach(({ x, y }, i) => expect(Math.hypot(x, y) < reach).toBe(!!pieces[i]!.course.hit))
  }
})

test('leaving in the middle of the work ends it cleanly', () => {
  const { world, ship, defense } = warned(0)
  press(ship, 'Jump to')
  fly(ship, 3)
  press(ship, 'Tug for 180')
  fly(ship, 8)
  expect(ship.launchBlock).not.toBe('')
  ship.target = world.get('mars')
  ship.jump()
  fly(ship, 4)
  expect(defense.tow).toBeUndefined()
  expect(ship.position.distanceTo(world.get('mars').position)).toBeLessThan(50_000)
  press(ship, 'Jump to')
  fly(ship, 3)
  // The rock is gone for good once the pilot gives up, also for an autopilot that keeps station with it.
  ship.setArcade(false)
  ship.rendezvous(defense.body!)
  fly(ship, 1)
  press(ship, 'Give up')
  const speed = ship.velocity.length()
  fly(ship, 60)
  expect(ship.docking).toBeUndefined()
  expect(Math.abs(ship.velocity.length() - speed)).toBeLessThan(0.01)
})

test('watching the untouched day tells what it shows, and can be saved after a scan', () => {
  const { world, ship, defense } = warned(0)
  press(ship, 'Jump to')
  fly(ship, 3)
  for (let i = 0; i < 4; i++) { press(ship, 'Send impactor'); fly(ship, 6) }
  expect(page(ship).tip).toStartWith('No impactors left')
  press(ship, 'Skip to the encounter')
  fly(ship, 90)
  ship.survey.log.set('earth', { ...({ id: 'earth', name: 'Earth', ut: world.ut, latitude: 0, longitude: 0, radius: 6371, flux: 1361, bar: 1, kelvin: 288, gravity: 9.8, escape: 11.2 }) } as never)
  press(ship, 'Watch it untouched')
  fly(ship, 3)
  expect(defense.replay).toBeTrue()
  expect(page(ship).readout).toContain('Impact')
  expect(page(ship).tip).toContain('without you')
  expect(reload(ship).defense.replay).toBeTrue()
  fly(ship, 140)
  expect(page(ship).tip).toContain('crater')
  expect(now(ship)).toStartWith('Misses by')
})
