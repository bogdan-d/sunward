import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Matrix4, Vector3 } from 'three'
import { dateToUt } from '../src/sim/clock.ts'
import { groundRadius, Heights } from '../src/sim/elevation.ts'
import { type Best, clock, type Level, LEVEL_NAMES, PENALTY, Race, raceBlock, type Track, TRACKS } from '../src/sim/race.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

const maps = new Map<string, Heights>()
function heights(track: Track) {
  if (track.id === 'ice') return
  if (!maps.has(track.world)) {
    const data = gunzipSync(readFileSync(new URL(`../public/data/${track.world}-heights.bin`, import.meta.url)))
    maps.set(track.world, new Heights(new Int16Array(data.buffer, data.byteOffset, data.byteLength / 2)))
  }
  return maps.get(track.world)
}
const track = (id: string) => TRACKS.find((t) => t.id === id)!
function pilot() {
  const world = new World()
  world.update(dateToUt(Date.UTC(2027, 0, 1)), true)
  const ship = new Ship(world, 'earth')
  ship.arcade.enabled = true
  return ship
}
function begin(ship: Ship, t: Track, level: Level = 'Pilot', best?: Best) {
  const race = new Race(t, level, heights(t), best, ship.world.get(t.world))
  ship.enter(race)
  return race
}
const up = new Vector3(), at = new Vector3()
/** Head for the next gate, or for a place so many gate radii above it. */
function fly(ship: Ship, race: Race, seconds: number, { boost = true, above = 0 } = {}) {
  for (let i = 0; i < seconds * 72 && !race.over; i++) {
    if (!ship.jumpTime) {
      race.place(ship, race.gates[race.next]!.at, at)
      if (ship.ice) up.set(0, 1, 0).applyQuaternion(ship.ice.attitude)
      else up.subVectors(ship.position, ship.host.position).normalize()
      at.addScaledVector(up, above * race.radius)
      ship.attitude.setFromRotationMatrix(new Matrix4().lookAt(ship.position, at, up))
      ship.thrust.set(0, 0, -1)
      ship.boost = boost
    }
    ship.step(1 / 72)
  }
  ship.thrust.set(0, 0, 0)
  ship.boost = false
}

test('every track can be flown cleanly at every level, and a faster level is faster', () => {
  const ship = pilot()
  for (const t of TRACKS) {
    let before = Infinity
    for (const level of LEVEL_NAMES) {
      expect(raceBlock(ship, t)).toBe('')
      const race = begin(ship, t, level)
      fly(ship, race, 200)
      expect(race.over).toBeTrue()
      expect(race.missed.size).toBe(0)
      expect(race.total).toBeLessThan(before)
      expect(race.total).toBeGreaterThan(20)
      expect(race.splits).toHaveLength(race.gates.length)
      before = race.total
    }
  }
}, 30000)

test('gates stand clear of the ground, in daylight, and the way between them is open', () => {
  const ship = pilot(), sun = new Vector3()
  for (const t of TRACKS.filter(({ id }) => id !== 'ice')) {
    const race = begin(ship, t), { body } = ship.world.get(t.world)
    for (let i = 0; i < 72 * 3; i++) ship.step(1 / 72)
    race.place(ship, race.gates[race.gates.length >> 1]!.at, at).sub(ship.host.position).normalize()
    const height = sun.copy(ship.host.position).negate().normalize().dot(at)
    expect(height).toBeWithin(.15, .55)
    race.gates.forEach((gate, i) => {
      const next = race.gates[i + 1]
      for (let k = 0; next && k < 20; k++) {
        at.copy(gate.at).lerp(next.at, k / 20)
        expect(at.length() - groundRadius(body, up.copy(at).normalize(), heights(t))).toBeGreaterThan(.05)
      }
    })
  }
})

test('nobody moves before the start, and height over the ground does not change the speed', () => {
  const ship = pilot(), race = begin(ship, track('apennines'))
  fly(ship, race, 2 + 3)
  expect(race.time).toBeLessThan(0)
  const from = race.gates[0]!.at.distanceTo(race.place(ship, new Vector3(), at).sub(ship.position).negate().applyQuaternion(ship.host.spin.clone().invert()))
  expect(from).toBeCloseTo(6 * race.track.radius, 1)
  fly(ship, race, 4, { boost: false })
  expect(ship.arcade.velocity.length()).toBeCloseTo(race.track.pace, 1)
})

test('a missed gate costs time, a clean one fills the tank, and the ground slows the ship down', () => {
  const ship = pilot(), race = begin(ship, track('apennines'))
  fly(ship, race, 5)
  while (race.next < 2) fly(ship, race, .1, { above: race.next ? 2.5 : 0 })
  expect(race.tank).toBeLessThan(.5)
  expect([...race.missed]).toEqual([1])
  expect(race.penalty).toBe(PENALTY)
  const tank = race.tank
  while (race.next < 3) fly(ship, race, .1, { boost: false })
  expect(race.tank).toBeCloseTo(Math.min(1, tank + .3), 5)
  ship.attitude.setFromRotationMatrix(new Matrix4().lookAt(new Vector3(), up.subVectors(ship.host.position, ship.position), new Vector3(0, 1, 0)))
  ship.thrust.set(0, 0, -1)
  for (let i = 0; i < 72 * 2; i++) ship.step(1 / 72)
  expect(race.pace).toBeLessThan(.5 * race.track.pace)
})

test('the best run comes back as a ghost that is where that run was', () => {
  const ship = pilot(), t = track('ice'), first = begin(ship, t)
  let best: Best | undefined
  first.onFinish = (run) => { best = run }
  const seen: Vector3[] = []
  fly(ship, first, 2 + 3.5 + 10)
  seen.push(ship.ice!.pilot.clone().multiplyScalar(.001))
  const time = first.time
  fly(ship, first, 200)
  expect(best!.time).toBeCloseTo(first.total, 5)
  const second = begin(ship, t, 'Pilot', JSON.parse(JSON.stringify(best)))
  expect(ship.jumpTime).toBe(0) // another try starts at once
  second.time = time
  expect(second.ghost(at)).toBeTrue()
  expect(at.distanceTo(seen[0]!)).toBeLessThan(.02)
  second.time = -3.5
  let worse: Best | undefined
  second.onFinish = (run) => { worse = run }
  fly(ship, second, 200, { boost: false })
  expect(second.record).toBeFalse()
  expect(worse).toBeUndefined()
  expect(second.gap).toBeGreaterThan(5)
  expect(second.status).toStartWith('Finished · ' + clock(second.total))
}, 20000)

test('a race is as fast on a slow display as on a quick one, also close to the ground', () => {
  const times = [30, 60, 144].map((rate) => {
    const ship = pilot(), race = begin(ship, track('apennines'), 'Ace')
    for (let i = 0; i < rate * 120 && !race.over; i++) {
      if (!ship.jumpTime) {
        up.subVectors(race.place(ship, race.gates[race.next]!.at, at), ship.host.position).normalize()
        at.addScaledVector(up, -.6 * race.radius)
        ship.attitude.setFromRotationMatrix(new Matrix4().lookAt(ship.position, at, up))
        ship.thrust.set(0, 0, -1)
        ship.boost = true
      }
      ship.step(1 / rate)
    }
    expect(race.over).toBeTrue()
    return race.total
  })
  expect(Math.max(...times) - Math.min(...times)).toBeLessThan(1.5)
})

test('another try keeps the view, facing the gate keeps the race, and a finished race makes way', () => {
  const ship = pilot(), t = track('ice')
  begin(ship, t)
  for (let i = 0; i < 72 * 3; i++) ship.step(1 / 72)
  ship.external = true
  const race = begin(ship, t)
  expect(ship.external).toBeTrue()
  fly(ship, race, 6)
  ship.command('Face target')
  for (let i = 0; i < 72; i++) ship.step(1 / 72)
  expect(ship.race).toBe(race)
  fly(ship, race, 200)
  expect(ship.notice).toContain('New best')
  for (let i = 0; i < 72 * 16; i++) ship.step(1 / 72)
  expect(ship.race).toBeUndefined()
  expect(ship.notice).toBe('')
})

test('leaving the track, by a jump or without arcade controls, ends the race', () => {
  for (const leave of [(ship: Ship) => { ship.target = ship.world.get('mars'); ship.jump() }, (ship: Ship) => ship.setArcade(false), (ship: Ship) => ship.command('Enter orbit')]) {
    const ship = pilot(), race = begin(ship, track('apennines'))
    fly(ship, race, 7)
    expect(ship.race).toBe(race)
    leave(ship)
    for (let i = 0; i < 72 * 3; i++) ship.step(1 / 72)
    expect(ship.race).toBeUndefined()
  }
  const ship = pilot()
  ship.setArcade(false)
  expect(raceBlock(ship, track('ice'))).toContain('Arcade')
})
