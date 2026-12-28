import { expect, test } from 'bun:test'
import { Quaternion, Vector3 } from 'three'
import { Rover } from '../src/sim/rover.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

// Metre-scale terrain at the pole gives the same test course on every world.
function landed(id: 'earth' | 'moon' | 'enceladus', height = (_x: number, _z: number) => 0) {
  const world = new World()
  world.update(9856.5, true)
  const ship = new Ship(world, id), g = ship.ground!, radius = g.host.body.radius
  g.local.set(0, 1, 0)
  g.radius = p => radius + height(p.x * radius * 1000, p.z * radius * 1000) / 1000
  g.parked = new Quaternion()
  return ship
}

function course(id: 'earth' | 'moon' | 'enceladus', height?: (x: number, z: number) => number) {
  const ground = landed(id, height).ground!
  const start = new Vector3(0, 1, 0.1 / ground.host.body.radius).normalize()
  return new Rover(ground, { at: start, heading: new Vector3(0, 0, 1) })
}

test('driving uses real seconds, parks next to the explorer and stows for takeoff', () => {
  const ship = landed('moon')
  ship.rate = 100
  ship.useRover()
  const rover = ship.ground!.rover!
  const start = rover.centre.clone()
  ship.useRover()
  expect(ship.driving).toBe(rover)
  ship.thrust.z = -1
  for (let i = 0; i < 80; i++) ship.step(0.05)
  expect(rover.centre.distanceTo(start)).toBeGreaterThan(10)
  expect(rover.centre.distanceTo(start)).toBeLessThan(14)
  ship.walk()
  ship.liftOff()
  expect(ship.driving).toBe(rover)
  expect(ship.landed).toBe(true)
  ship.toggleMap()
  const held = rover.centre.clone()
  ship.step(1)
  expect(rover.centre.equals(held)).toBe(true)
  ship.toggleMap()
  ship.brake = true
  for (let i = 0; i < 140; i++) ship.step(0.05)
  expect(rover.speed).toBeCloseTo(0, 5)
  ship.useRover()
  expect(ship.driving).toBeUndefined()
  expect(ship.walker!.up.distanceTo(rover.up) * rover.centre.length()).toBeCloseTo(4.6, 2)
  ship.useRover()
  expect(ship.driving).toBe(rover)
  ship.useRover()
  ship.walk()
  expect(ship.ground!.rover).toBe(rover)
  ship.useRover()
  expect(ship.ground!.rover).toBeUndefined()
  ship.useRover()
  ship.walk()
  ship.liftOff()
  expect(ship.ground!.rover).toBeUndefined()
  expect(ship.rate).toBe(100)
})

test('tyre grip limits acceleration, and the parking brake holds on a grade', () => {
  const speeds = (['earth', 'moon', 'enceladus'] as const).map(id => {
    const rover = course(id)
    rover.step(2, 1, 0, false)
    return rover.speed
  })
  expect(speeds[0]!).toBeGreaterThan(7)
  expect(speeds[1]!).toBeCloseTo(3.2, 0)
  expect(speeds[2]!).toBeLessThan(0.2)
  const grade = course('earth', x => 0.16 * x)
  const start = grade.centre.clone()
  grade.step(5, 0, 0, true)
  expect(grade.centre.distanceTo(start)).toBeLessThan(0.03)
  expect(grade.tilt).toBeCloseTo(9.5, 0)
})

test('a ridge lifts separate wheels before launch, with no tyre forces until touchdown', () => {
  const rover = course('moon', (_, z) => 0.5 * Math.exp(-((z - 110) ** 2) / 3))
  let travel = 0
  for (let i = 0; i < 360 && rover.contacts; i++) {
    rover.step(1 / 60, 1, 0, false)
    const heights = rover.wheels.map(w => w.y)
    travel = Math.max(travel, Math.max(...heights) - Math.min(...heights))
  }
  expect(travel).toBeGreaterThan(0.1)
  expect(rover.contacts).toBe(0)
  const velocity = rover.velocity.clone(), up = rover.up.clone(), gravity = rover.gravity
  rover.step(0.1, -1, 1, true)
  expect(rover.contacts).toBe(0)
  expect(rover.velocity.distanceTo(velocity.addScaledVector(up, -gravity * 0.1))).toBeLessThan(0.001)
  rover.step(3, 0, 0, false)
  expect(rover.contacts).toBe(6)
})

test('an overturned chassis rests on its cage and recovery puts it upright at the same site', () => {
  const rover = course('moon')
  rover.angular.set(0, 0, 4)
  rover.step(12, 0, 0, true)
  expect(rover.tipped).toBe(true)
  expect(rover.centre.length() - rover.ground.radius(rover.up) * 1000).toBeGreaterThan(1.3)
  const site = rover.up.clone()
  rover.recover()
  expect(rover.canExit).toBe(true)
  expect(rover.tilt).toBeLessThan(0.1)
  expect(rover.up.distanceTo(site) * rover.centre.length()).toBeLessThan(0.01)
  expect(rover.angular.length()).toBe(0)
})

test('parked Lynx can be picked on the chart without becoming a permanent waypoint', () => {
  const ship = landed('moon')
  ship.useRover()
  ship.toggleMap()
  const map = ship.walker!.map!, log = map.log
  const { u, v } = map.locate(ship.ground!.rover!.up)
  map.pick(u, v)
  expect(log.target?.kind).toBe('rover')
  log.rename('Test')
  log.remove()
  expect(log.target?.name).toBe('Lynx')
  ship.toggleMap()
  ship.useRover()
  expect(log.target).toBeUndefined()
  ship.useRover()
  const goal = log.target = log.add('waypoint', ship.walker!.up)
  ship.walk()
  ship.useRover()
  ship.walk()
  expect(log.marks.some(m => m.kind === 'rover')).toBe(false)
  expect(log.target).toBe(goal)
})

test('braking returns less energy than driving uses and recovery cannot refill the pack', () => {
  const r = course('earth')
  r.step(2, 1, 0, false)
  const charge = r.charge
  r.step(1, 0, 0, true)
  expect(r.charge).toBeGreaterThan(charge)
  expect(r.charge).toBeLessThan(1)
  r.charge = 0
  r.recover()
  r.step(1, 1, 0, false)
  expect(r.speed).toBeLessThan(0.001)
  expect(r.canExit).toBe(true)
})
