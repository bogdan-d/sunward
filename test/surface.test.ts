import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Quaternion, Vector3 } from 'three'
import { Heights, landable } from '../src/sim/elevation.ts'
import { surfaceMotion } from '../src/sim/hazards.ts'
import { Ship } from '../src/sim/ship.ts'
import { KEEL, STAND } from '../src/sim/surface.ts'
import { LocalFrame } from '../src/sim/surface-nav.ts'
import { World } from '../src/sim/world.ts'

function map(id: string) {
  const grid = gunzipSync(readFileSync(new URL('../public/data/' + id + '-heights.bin', import.meta.url)))
  return new Heights(new Int16Array(grid.buffer, grid.byteOffset, grid.byteLength / 2))
}

function at(lat: number, lon: number) {
  const a = lat * Math.PI / 180, b = lon * Math.PI / 180
  return new Vector3(Math.cos(a) * Math.cos(b), Math.sin(a), -Math.cos(a) * Math.sin(b))
}

function launch(from: 'moon' | 'earth' | 'enceladus') {
  const world = new World()
  world.update(9856.5, true)
  const ship = new Ship(world, from)
  ship.systems.mode(true)
  return ship
}

test('the packed grids place Olympus Mons, Hellas and the Pacific in the correct hemispheres', () => {
  const mars = map('mars'), earth = map('earth')
  expect(mars.at(at(18.65, -133.8))).toBeGreaterThan(18)
  expect(mars.at(at(-42.4, 70.5))).toBeLessThan(-5)
  expect(mars.at(at(0, -180))).toBeCloseTo(mars.at(at(0, 180)), 6)
  expect(earth.at(at(0, -160))).toBe(0)
  expect(earth.at(at(37, -109))).toBeGreaterThan(1)
})

test('a boosted arcade strafe climbs the rising ground on Olympus Mons', () => {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'mars'), g = ship.ground!
  g.heights = map('mars')
  const site = at(17, -132), up = site.clone().applyQuaternion(g.host.spin)
  ship.position.copy(g.host.position).addScaledVector(up, g.radius(site) + KEEL + 0.011)
  ship.attitude.setFromUnitVectors(new Vector3(0, 0, -1), up.negate())
  g.sample(ship)
  ship.setArcade(true)
  ship.arcade.speed = 4
  ship.thrust.x = 1
  ship.boost = true
  for (let i = 0; i < 120; i++) ship.step(0.05)
  expect(ship.impact).toBeNull()
  expect(g.radius(g.local) - g.radius(site)).toBeGreaterThan(0.05)
  expect(g.height).toBeGreaterThan(0.0099)
})

test('the gear can settle on a rotating world only within touchdown limits', () => {
  const attempt = (gear: boolean, down: number, drift: number, tilt: number) => {
    const ship = launch('earth'), g = ship.ground!, earth = g.host
    const site = at(37, -109), up = site.clone().applyQuaternion(earth.spin)
    const offset = up.clone().multiplyScalar(g.radius(site) + (gear ? STAND : KEEL) + 0.00004)
    ship.gear = gear
    ship.position.copy(earth.position).add(offset)
    ship.attitude.setFromUnitVectors(new Vector3(0, 1, 0), up)
    ship.steer(tilt, 0)
    surfaceMotion(ship.world, earth, offset, ship.velocity)
    ship.velocity.addScaledVector(up, -down).addScaledVector(new Vector3(1, 0, 0).cross(up).normalize(), drift)
    g.sample(ship)
    ship.step(0.05)
    return ship
  }
  expect(attempt(true, 0.0014, 0, 0).landed).toBe(true)
  expect(attempt(false, 0.0014, 0, 0).systems.lost).toBe(true)
  expect(attempt(true, 0.006, 0, 0).systems.lost).toBe(true)
  expect(attempt(true, 0.0014, 0.004, 0).systems.lost).toBe(true)
  expect(attempt(true, 0.0014, 0, 0.4).systems.lost).toBe(true)
})

test('a lunar landing stays fixed to the terrain while walking, lifting off and settling manually at 100×', () => {
  const ship = launch('moon'), g = ship.ground!
  g.heights = map('moon')
  ship.rate = 100
  ship.command('Land')
  for (let i = 0; i < 1000 && ship.autopilot; i++) ship.step(0.05)
  expect(ship.landed).toBe(true)
  expect(ship.gear).toBe(true)
  const start = ship.position.clone(), local = g.local.clone()
  ship.walk()
  const distance = ship.walker!.distance
  ship.thrust.z = -1
  for (let i = 0; i < 40; i++) ship.step(0.05)
  const walked = distance - ship.walker!.distance
  expect(walked).toBeGreaterThan(0.001)
  expect(walked).toBeLessThan(0.0025)
  ship.thrust.z = 0
  ship.step(0.05)
  expect(distance - ship.walker!.distance).toBeGreaterThan(walked)
  for (let i = 0; i < 30; i++) ship.step(0.05)
  expect(ship.walker!.velocity.length()).toBeCloseTo(0, 8)
  expect(ship.position.distanceTo(start)).toBeGreaterThan(1000)
  const station = ship.position.clone().sub(g.host.position).applyQuaternion(g.host.spin.clone().invert())
  expect(station.length() - g.radius(local)).toBeCloseTo(STAND, 6)
  expect(station.normalize().distanceTo(local)).toBeLessThan(1e-8)
  ship.walk()
  ship.liftOff()
  for (let i = 0; i < 100; i++) ship.step(0.05)
  expect(ship.hovering).toBe(true)
  expect(ship.lift).toBeCloseTo(g.host.body.gm! / g.host.body.radius ** 2, 4)
  expect(g.height).toBeCloseTo(0.06, 2)
  ship.thrust.y = -1
  for (let i = 0; i < 20 && !ship.landed; i++) ship.step(0.05)
  expect(ship.landed).toBe(true)
  expect(ship.lift).toBe(0)
  expect(ship.rate).toBe(100)
  expect(ship.impact).toBeNull()
})

// A uniform slope lets us isolate traction and jump dynamics from individual craters.
function onFoot(id: 'moon' | 'earth' | 'enceladus', grade = 0) {
  const ship = launch(id), g = ship.ground!
  g.local.set(0, 1, 0)
  g.radius = p => g.host.body.radius * (1 + grade * p.x)
  g.parked = new Quaternion()
  ship.walk()
  return ship
}

test('one push-off follows the local ballistic arc even if jump is pressed again in flight', () => {
  for (const id of ['earth', 'moon', 'enceladus'] as const) {
    const ship = onFoot(id), walker = ship.walker!
    ship.hop()
    const launch = walker.velocity.length(), g = walker.gravity
    ship.hop()
    ship.thrust.z = -1
    let peak = 0, time = 0
    while (!walker.grounded && time < 45) {
      walker.walk(ship, 0.01)
      time += 0.01
      peak = Math.max(peak, walker.height)
    }
    expect(launch).toBeGreaterThan(0)
    expect(walker.grounded).toBe(true)
    expect(Math.abs(time - 2 * launch / g)).toBeLessThan(0.02)
    expect(peak).toBeCloseTo(launch ** 2 / (2 * g), 5)
    expect(walker.velocity.length()).toBeCloseTo(0, 8)
  }
})

test('ice loses grip on an incline that rock can hold, and steady footing arrests the slide', () => {
  const rock = onFoot('moon', 0.6), ice = onFoot('enceladus', 0.6)
  for (const ship of [ice, rock]) ship.walker!.walk(ship, 1)
  expect(rock.walker!.velocity.length()).toBeCloseTo(0, 8)
  expect(ice.walker!.sliding).toBe(true)
  expect(ice.walker!.velocity.x).toBeLessThan(0)
  ice.suit.steady = true
  ice.walker!.walk(ice, 0.1)
  expect(ice.walker!.velocity.length()).toBeCloseTo(0, 8)
  expect(ice.walker!.sliding).toBe(false)
  ice.hop()
  ice.walker!.walk(ice, 1.3)
  expect(ice.walker!.grounded).toBe(true)
})

test('the surface compass and map agree on east across the date line and round-trip near the poles', () => {
  const earth = new LocalFrame(at(0, 179), 6371)
  expect(earth.bearing(at(0, -179))).toBeCloseTo(90, 8)
  expect(earth.range(at(0, -179))).toBeCloseTo(222.39, 2)
  expect(earth.bearing(at(1, 179))).toBeCloseTo(0, 8)
  for (const lat of [-90, -89.999, 89.999, 90]) {
    const map = new LocalFrame(at(lat, 179.99), 252)
    const p = map.point(-1.3, 0.09)
    expect(p.length()).toBeCloseTo(1, 10)
    const { x, y } = map.project(p)
    expect(x).toBeCloseTo(-1.3, 9)
    expect(y).toBeCloseTo(0.09, 9)
  }
})

test('a surface map holds a flight and keeps beacons and waypoint guidance with the right world', () => {
  const ship = onFoot('moon'), walker = ship.walker!, { log } = walker
  ship.rate = 100
  const time = ship.world.ut
  walker.plant()
  const beacon = log.target!
  expect(beacon.kind).toBe('beacon')
  ship.toggleMap()
  ship.hop()
  ship.step(1)
  expect(ship.world.ut).toBe(time)
  expect(walker.grounded).toBe(true)
  const map = walker.map!
  map.pick(0.75, 0.5)
  map.save()
  const pin = log.target!
  expect(map.frame.range(pin.local)).toBeCloseTo(0.1, 8)
  expect(map.frame.bearing(pin.local)).toBeCloseTo(90, 8)
  map.zoom(1)
  expect(map.frame.range(pin.local)).toBeCloseTo(0.1, 8)
  const home = map.locate(map.home)
  expect(home.outside).toBe(true)
  map.pick(home.u, home.v)
  expect(log.target).toBeUndefined()
  expect(map.cursor).toBeUndefined()
  map.select(pin)
  ship.toggleMap()
  ship.walk()
  ship.step(1)
  expect(ship.world.ut).toBeGreaterThan(time)
  expect(ship.rate).toBe(100)
  ship.walk()
  expect(ship.walker!.log.target).toBe(pin)
  ship.walk()
  ship.arrive(ship.world.get('mars'))
  expect(ship.surfaceLog).toBeUndefined()
  ship.arrive(ship.world.get('moon'))
  expect(ship.surfaceLog!.marks).toContain(beacon)
  ship.surfaceLog!.remove()
  expect(log.marks).not.toContain(pin)
  map.select(log.marks.find(m => m.name === 'Tycho'))
  expect(log.target!.local.distanceTo(at(-43.3, -11.22))).toBeLessThan(1e-10)
  log.remove()
  expect(log.target?.name).toBe('Tycho')
})

test('autoland transfers to a solid destination and waits above the terrain during a survey', () => {
  const ship = launch('earth')
  for (const id of ['sun', 'jupiter', 'phobos', 'voyager1'] as const) expect(landable(ship.world.get(id))).toBe(false)
  ship.target = ship.world.get('mars')
  ship.command('Land')
  ship.rate = 100
  for (let i = 0; i < 3000 && ship.ground?.host !== ship.target; i++) ship.step(0.05)
  const g = ship.ground!
  expect(g.host).toBe(ship.target)
  g.surveying = true
  for (let i = 0; i < 500; i++) ship.step(0.05)
  expect(g.height).toBeGreaterThan(35)
  g.heights = map('mars')
  g.surveying = false
  for (let i = 0; i < 1000 && ship.autopilot; i++) ship.step(0.05)
  expect(ship.landed).toBe(true)
  expect(ship.reference.body.id).toBe('mars')
  expect(ship.systems.lost).toBe(false)
})

test('a fast transfer to a small moon leaves room and power for the final burn', () => {
  const ship = launch('earth')
  ship.target = ship.world.get('miranda')
  ship.command('Land')
  ship.rate = 100
  for (let i = 0; i < 2400 && ship.autopilot; i++) ship.step(0.05)
  expect(ship.landed).toBe(true)
  expect(ship.reference.body.id).toBe('miranda')
  expect(ship.systems.offline).toBe(false)
})

test('a pinned landing site survives rotation and a transfer, without altering flight time', () => {
  const ship = launch('earth')
  ship.rate = 100
  ship.target = ship.world.get('moon')
  ship.planLanding()
  const site = ship.planner!, ut = ship.world.ut
  ship.step(1)
  expect(ship.world.ut).toBe(ut)
  const [name, lat, lon] = site.places.find(p => p[0] === 'Apollo 11')!
  site.locate(lat, lon, name)
  ship.finishPlan('Land')
  expect(ship.autopilot).toBeNull() // elevation request is still in flight
  site.mapped(map('moon'))
  expect(site.local.distanceTo(at(0.67416, 23.47314))).toBeLessThan(1e-8)
  expect(site.hazard).toBe('Occupied site')
  site.nearby()
  expect(site.alternative!.distance).toBeGreaterThanOrEqual(.035)
  expect(site.alternative!.distance).toBeLessThan(.1)
  ship.finishPlan('Land')
  for (let i = 0; i < 2500 && ship.autopilot; i++) ship.step(0.05)
  const ground = ship.ground!
  expect(ship.landed).toBe(true)
  expect(ground.host.body.id).toBe('moon')
  expect(ground.heights).toBe(site.ground.heights)
  expect(site.range(ground)).toBeLessThan(0.001)
  expect(ship.rate).toBe(100)
  ship.liftOff()
  for (let i = 0; i < 100; i++) ship.step(0.05)
  ship.planLanding()
  ship.planner!.locate(-10, -120)
  ship.finishPlan('Guide')
  expect(ship.hovering).toBe(true)
  const target = ship.site!
  const aim = target.aim(ground, ship.position, new Vector3())
  expect(aim.dot(ground.up)).toBeCloseTo(0, 6)
  const { ahead, right } = target.offsets(ground, ship.attitude)
  expect(Math.hypot(ahead, right)).toBeCloseTo(target.range(ground), 5)
  ship.command('Land')
  for (let i = 0; i < 1200 && ship.autopilot; i++) ship.step(0.05)
  expect(ship.landed).toBe(true)
  expect(target.range(ground)).toBeLessThan(0.001)
})

test('a real-time approach settles beside Apollo 12 despite centimetres of drift', () => {
  const ship = launch('moon')
  ship.ground!.heights = map('moon')
  ship.planLanding()
  const site = ship.planner!
  const [name, lat, lon] = site.places.find(p => p[0] === 'Apollo 12')!
  site.locate(lat, lon, name)
  site.nearby()
  ship.finishPlan('Land')
  for (let i = 0; i < 9000 && ship.autopilot; i++) ship.step(.05)
  expect(ship.landed).toBe(true)
  expect(site.range(ship.ground!)).toBeLessThan(.001)
})

test('a polar survey and touchdown agree even with ten seconds of flight per frame', () => {
  const world = new World()
  world.update(9873.5, true)
  const ship = new Ship(world, 'moon')
  ship.systems.mode(true)
  ship.rate = 100
  ship.planLanding()
  const site = ship.planner!
  site.mapped(map('moon'))
  site.locate(-90, -180)
  const elevation = site.elevation
  site.locate(-90, 0)
  expect(site.elevation).toBeCloseTo(elevation, 6)
  expect(site.hazard).toBeNull()
  ship.finishPlan('Land')
  for (let i = 0; i < 300 && ship.autopilot; i++) ship.step(0.1)
  expect(ship.landed).toBe(true)
  expect(site.range(ship.ground!)).toBeLessThan(0.001)
  expect(ship.ground!.slope).toBeCloseTo(site.slope, 0)
})

test('the planner flags water, never silently relocates a pin, and leaves radar and earlier guidance intact on cancel', () => {
  const ship = launch('earth'), ground = ship.ground!
  ground.heights = map('earth')
  const normal = ground.normal.clone()
  ship.planLanding()
  const site = ship.planner!
  site.locate(0, -160)
  expect(site.ground.water).toBe(true)
  site.nearby()
  expect(site.noMatch).toBe(true)
  expect(site.longitude).toBeCloseTo(-160)
  expect(ground.normal).toEqual(normal)
  ship.finishPlan('Land')
  expect(ship.autopilot).toBeNull()
  ship.finishPlan('Guide')
  expect(ship.available('Land')).toBe(false)
  ship.planLanding()
  ship.planner!.locate(37, -109)
  ship.finishPlan('Cancel')
  expect(ship.site).toBe(site)
  ship.target = ship.world.get('mars')
  expect(ship.site).toBeNull()
  expect(ship.available('Land')).toBe(true)
})
