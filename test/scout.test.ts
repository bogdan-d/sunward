import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Vector3 } from 'three'
import type { BodyId } from '../src/data/bodies.ts'
import { Heights } from '../src/sim/elevation.ts'
import { trips } from '../src/sim/expeditions.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { LINK, Scouting } from '../src/sim/scout.ts'
import { Ship } from '../src/sim/ship.ts'
import { arc, LocalFrame } from '../src/sim/surface-nav.ts'
import { World } from '../src/sim/world.ts'

const maps = new Map<BodyId, Heights>()
function map(id: BodyId) {
  const file = readFileSync(new URL('../public/data/' + id + '-heights.bin', import.meta.url))
  return maps.get(id) ?? maps.set(id, new Heights(new Int16Array(gunzipSync(file).buffer))).get(id)!
}

function trip(title: string) {
  const world = new World()
  world.update(9810, true)
  const ship = new Ship(world, 'earth'), route = trips.find(t => t.title === title)!
  ship.flyPass(route, map(route.id))
  for (let i = 0; i < 42; i++) ship.step(.05)
  const walker = ship.walker!, scouting = ship.scouting
  ship.step(.05)
  return { ship, walker, scouting, radius: walker.ground.host.body.radius }
}

function run(ship: Ship, seconds: number) { for (let i = 0; i < seconds * 20; i++) ship.step(.05) }

for (const title of ['Apollo 12', 'Jezero tracks']) test(title + ': the drone keeps clear of the terrain and its link, and recall is exact', () => {
  const { ship, walker, radius } = trip(title)
  walker.look(-.2, .3)
  const up = walker.up.clone(), forward = walker.forward.clone()
  const view = walker.attitude.clone().premultiply(walker.ground.host.spin.clone().invert())
  walker.launchScout()
  expect(walker.flying).toBeTrue()
  expect(walker.grounded).toBeFalse()
  ship.boost = true
  ship.thrust.z = -1
  ship.turn.y = .1
  let lowest = Infinity, highest = 0, range = 0, error = 0
  for (let i = 0; i < 1600; i++) {
    ship.thrust.y = Math.sin(i / 50)
    ship.step(.05)
    const { ground } = walker
    const height = walker.position.distanceTo(ground.host.position) - ground.radius(walker.up)
    lowest = Math.min(lowest, height)
    highest = Math.max(highest, height)
    range = Math.max(range, arc(walker.up, up, radius))
    error = Math.max(error, Math.abs(walker.height - height))
  }
  expect(lowest).toBeGreaterThan(.00119)
  expect(highest).toBeLessThan(.12)
  expect(range).toBeLessThan(LINK + .005)
  expect(error).toBeLessThan(5e-7)
  ship.stop()
  expect(ship.roverAction).toBeUndefined()
  walker.plant()
  walker.jump(false)
  expect(walker.log.editable).toBeFalse()
  walker.recallScout()
  expect(walker.up).toEqual(up)
  expect(walker.forward).toEqual(forward)
  expect(walker.attitude.clone().premultiply(walker.ground.host.spin.clone().invert()).angleTo(view)).toBeLessThan(1e-7)
  run(ship, 1)
  expect(walker.up).toEqual(up)
  expect(walker.grounded).toBeTrue()
})

test('the drone slides around the parked hull, passes over it, and lifts off only from open ground', () => {
  const { ship, walker, radius } = trip('Apollo 12'), { ground } = walker
  const gap = () => arc(walker.up, ground.local, radius)
  walker.face(ground.local)
  walker.launchScout()
  const start = walker.scout!.radius
  ship.step(.05)
  expect(Math.abs(walker.scout!.radius - start)).toBeLessThan(1e-5)
  ship.thrust.z = -1
  let nearest = Infinity
  // Approach until the beam ends under the hull.
  for (let i = 0; i < 100 && !walker.scout!.obstructed; i++) ship.step(.05)
  ship.interact()
  expect(walker.note).toContain('blocked')
  expect(ship.scouting.readings(ship.world)).toBeEmpty()
  for (let i = 0; i < 300; i++) { ship.step(.05); nearest = Math.min(nearest, gap()) }
  expect(nearest).toBeGreaterThan(.0248)
  walker.recallScout()

  walker.launchScout()
  ship.thrust.set(0, 1, 0)
  run(ship, 7)
  ship.thrust.set(0, 0, -1)
  let crossed = false
  for (let i = 0; i < 300; i++) {
    ship.step(.05)
    if (gap() > .01) continue
    crossed = true
    ship.thrust.y = -1
    expect(walker.scout!.radius).toBeGreaterThan(ground.radius(ground.local) + ground.stand)
  }
  expect(crossed).toBeTrue()
  ship.stop()
  walker.recallScout()

  walker.up.copy(ground.local)
  walker.launchScout()
  expect(walker.scout).toBeUndefined()
  expect(walker.note).toContain('open')
})

test('a downward beam hitting Lynx below its roof cannot create a waypoint', () => {
  const { ship, walker, radius } = trip('Jezero tracks')
  ship.useRover()
  walker.launchScout()
  walker.look(-1.5, 0)
  ship.thrust.z = -1
  run(ship, .85)
  expect(arc(walker.scout!.spot, ship.ground!.rover!.up, radius)).toBeLessThan(.001)
  ship.interact()
  expect(walker.note).toContain('blocked')
  expect(ship.scouting.readings(ship.world)).toBeEmpty()
})

test('instruments leave identically named personal waypoints and kept scans alone across a save', () => {
  const { ship, walker, radius } = trip('Jezero tracks')
  const home = new LocalFrame(walker.up, radius)
  const personal = ['Field station', 'Scan site'].map((name, i) => {
    const local = home.point(.1, i / 10)
    walker.log.add('waypoint', local).name = name
    return local
  })
  walker.instrument()
  walker.launchScout()
  ship.interact()
  const pin = walker.log.target!
  expect(pin.source).toBe('scan')
  ship.walk()
  ship.walk()
  const copy = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))), maps)
  copy.walk()
  const w = copy.walker!, log = w.log
  expect(log.target?.source).toBe('scan')
  log.keepScan()
  w.instrument()
  expect(copy.scouting.equipment()).toBeEmpty()
  w.launchScout()
  w.look(0, 1)
  run(copy, .15)
  copy.interact()
  expect(log.target?.source).toBe('scan')
  const markers = log.marks.filter(m => m.kind === 'waypoint' && !m.source)
  expect(markers.map(m => m.local)).toEqual([...personal, pin.local])
  copy.lab.run('Reset flight')
  expect(log.marks.filter(m => m.kind === 'waypoint')).toEqual(markers)
})

test('a scan marks walkable ground on the compass and moves one waypoint to each new site', () => {
  const { ship, walker, scouting, radius } = trip('Apollo 12')
  walker.launchScout()
  const seen = new Set<string>()
  ship.thrust.z = -1
  ship.turn.y = .12
  for (let i = 0; i < 40; i++) {
    run(ship, 1)
    const { spot, reach } = walker.scout!
    expect(reach).toBeGreaterThan(.001)
    expect(reach).toBeLessThan(.13)
    // The beam ends on the ground, in front of the camera.
    expect(spot.clone().sub(walker.up).dot(walker.forward)).toBeGreaterThan(0)
    expect(walker.action).toBe('Scan ground')
    ship.interact()
    if (walker.scout!.obstructed) {
      expect(walker.note).toContain('blocked')
      continue
    }
    expect(walker.note).toContain('from your suit')
    if (walker.note.includes('Compass set')) expect(walker.log.target!.local.equals(spot)).toBeTrue()
    seen.add(walker.note.split(' · ')[0]!)
  }
  expect(seen.size).toBeGreaterThan(1)
  expect(walker.log.marks.filter(m => m.kind === 'waypoint')).toHaveLength(1)
  const entries = scouting.readings(ship.world)
  expect(entries.length).toBeLessThanOrEqual(24)
  for (const { detail, local, world } of entries) {
    expect(detail.length).toBeLessThanOrEqual(145)
    expect(world).toBe('moon')
    expect(arc(local, walker.scout!.home, radius)).toBeLessThan(LINK + .13)
  }
})

test('a station waits through a save, can be found on return and leaves its record behind', () => {
  const { ship, walker, scouting, radius } = trip('Jezero tracks')
  expect(walker.instrumentAction).toBe('Deploy station')
  walker.instrument()
  const placed = scouting.stations.get('mars')!
  expect(placed.first.gravity).toBeCloseTo(3.7, 1)
  expect(placed.first.pressure).toBeGreaterThan(0)
  expect(walker.instrumentAction).toBe('Retrieve station')
  expect(scouting.equipment()[0]!.detail.length).toBeLessThanOrEqual(145)

  const copy = new Scouting()
  expect(copy.load(JSON.parse(JSON.stringify(scouting.snapshot())))).toBeTrue()
  expect(copy.snapshot()).toEqual(scouting.snapshot())
  ship.scouting = copy
  const home = walker.up.clone()
  walker.up.copy(new LocalFrame(home, radius).point(.05, 0))
  expect(walker.instrumentAction).toBe('Find station')
  walker.instrument()
  expect(walker.log.target!.local).toEqual(placed.local)
  expect(walker.instrumentAction).toBe('')

  // Half a sol later the Sun has moved and gravity hasn't.
  ship.world.update(ship.world.ut + .5, true)
  walker.up.copy(home)
  ship.samples.deploy()
  run(ship, 9)
  expect(walker.action).toBe('Collect sample')
  expect(walker.note).toContain('→')
  walker.instrument()
  expect(walker.instrumentAction).toBe('Deploy station')
  expect(walker.log.marks.some(m => m.kind === 'waypoint')).toBeFalse()
  expect(copy.equipment()).toBeEmpty()
  const [record] = copy.readings(ship.world)
  expect(record!.detail).toContain('12 h')
  expect(record!.detail.length).toBeLessThanOrEqual(145)
})

test('an invalid save leaves the field records untouched', () => {
  const { walker, scouting } = trip('Apollo 12')
  walker.launchScout()
  walker.inspect()
  walker.recallScout()
  walker.instrument()
  const good = scouting.snapshot(), text = JSON.stringify(good)
  const breaks: ((s: typeof good) => void)[] = [
    s => { s.stations[0]!.local = [0, 0, 0] },
    s => { s.stations.push(s.stations[0]!) },
    s => { s.stations[0]!.last = { ...s.stations[0]!.last, gravity: NaN } },
    s => { s.stations[0]!.world = 'nowhere' as BodyId },
    s => { s.scans[0]!.ground = 'cheese' as 'level' },
  ]
  for (const spoil of breaks) {
    const bad = JSON.parse(text) as typeof good
    spoil(bad)
    expect(scouting.load(bad)).toBeFalse()
    expect(JSON.stringify(scouting.snapshot())).toBe(text)
  }
})

test('the drone works on worlds without a height map', () => {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'enceladus')
  ship.rate = 100
  ship.command('Land')
  for (let i = 0; i < 2000 && !ship.landed; i++) ship.step(.05)
  ship.walk()
  ship.step(.05)
  const walker = ship.walker!
  walker.look(0, Math.PI)
  walker.launchScout()
  ship.thrust.z = -1
  run(ship, 5)
  walker.inspect()
  expect(walker.note).toContain('from your suit')
  expect(new Vector3().subVectors(walker.position, walker.ground.host.position).length()).toBeGreaterThan(walker.ground.radius(walker.up) + .001)
  walker.recallScout()
  expect(walker.grounded).toBeTrue()
})
