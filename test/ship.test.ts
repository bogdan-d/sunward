import { expect, test } from 'bun:test'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function launch() {
  const world = new World()
  world.update(9800, true)
  return new Ship(world, 'earth')
}

test('walking on the bridge cannot steer, interrupt or accelerate the flight plan', () => {
  const ship = launch(), reference = launch()
  for (const s of [ship, reference]) {
    s.rate = 100
    s.target = s.world.get('moon')
    s.command('Approach')
  }
  ship.changeSeat()
  const visitor = ship.interior!
  const start = visitor.position.clone()
  visitor.move.set(0, 0, -1)
  visitor.turn.y = 0.1
  for (let i = 0; i < 40; i++) {
    ship.step(0.05)
    reference.step(0.05)
  }
  expect(visitor.position.distanceTo(start)).toBeGreaterThan(1)
  expect(visitor.position.x).toBeGreaterThan(0.59)
  expect(ship.view.angleTo(ship.attitude)).toBeGreaterThan(0.2)
  ship.changeSeat()
  expect(ship.autopilot?.command).toBe('Approach')
  expect(ship.position.distanceTo(reference.position)).toBeLessThan(1e-6)
  expect(ship.velocity.distanceTo(reference.velocity)).toBeLessThan(1e-8)
  expect(ship.view.angleTo(reference.attitude)).toBeLessThan(1e-6)
})

test('the lift only changes decks behind a closed gate and lets the visitor walk back', () => {
  const ship = launch()
  ship.changeSeat()
  ship.paused = true
  const v = ship.interior!
  const walk = (direction: number, steps: number) => {
    v.move.z = direction
    for (let i = 0; i < steps; i++) ship.step(0.05)
  }
  v.angles.y = 0
  v.position.x = 0
  v.travel('Observation')
  expect(v.destination).toBeUndefined()
  walk(1, 108)
  expect(v.inLift).toBe(true)
  const at = v.position.clone()
  v.travel('Observation')
  v.travel('Bridge')
  walk(-1, 18)
  expect(v.gate).toBe(0)
  expect(v.deck).toBe('Observation')
  expect(v.position.equals(at)).toBe(true)
  walk(-1, 133)
  expect(v.location).toBe('Observation')
  walk(1, 115)
  v.travel('Bridge')
  walk(-1, 165)
  expect(v.location).toBe('Bridge')
  expect(v.position.z).toBeCloseTo(0.55)
})

test('a coasting ship keeps its Earth orbit as Earth travels around the Sun', () => {
  const ship = launch(), earth = ship.reference
  const start = ship.position.clone().sub(earth.position)
  const period = 2 * Math.PI * Math.sqrt(start.length() ** 3 / earth.body.gm!)
  ship.rate = 100
  const steps = Math.ceil(period / 10)
  for (let i = 0; i < steps; i++) ship.step(period / (steps * ship.rate))
  // The Moon and Sun perturb the ideal two-body course a little over one revolution.
  const end = ship.position.clone().sub(earth.position)
  expect(end.distanceTo(start) / start.length()).toBeLessThan(0.001)
  expect(ship.impact).toBeNull()
})

test('turning leaves momentum alone, thrust follows the nose and braking acts relative to the planet', () => {
  const ship = launch(), reference = launch()
  ship.steer(0.2, Math.PI / 2)
  ship.step(0.1)
  reference.step(0.1)
  expect(ship.velocity.distanceTo(reference.velocity)).toBeLessThan(1e-10)
  ship.thrust.z = -1
  ship.step(0.1)
  reference.step(0.1)
  const change = ship.velocity.clone().sub(reference.velocity)
  expect(change.length()).toBeCloseTo(0.000980665, 8)
  expect(change.applyQuaternion(ship.attitude.clone().invert()).z).toBeCloseTo(-0.000980665, 8)
  ship.stop()
  ship.brake = true
  const speed = () => ship.velocity.distanceTo(ship.world.velocity('earth'))
  const before = speed()
  ship.step(0.1)
  expect(before - speed()).toBeCloseTo(0.2, 4)
})

test('a closer moon does not take over the braking frame while Jupiter dominates', () => {
  const { world } = launch(), jupiter = world.get('jupiter')
  const ship = new Ship(world, 'jupiter')
  const moon = world.get('amalthea')
  ship.position.copy(moon.position).y += 10000
  ship.step(0.01)
  expect(ship.reference.body.id).toBe('jupiter')
  expect(ship.clearance).toBeLessThan(ship.position.distanceTo(jupiter.position) - jupiter.body.radius)
})

test('a pass through a moving moon within one step stops at first contact, then warp restores a safe orbit', () => {
  const ship = launch(), moon = ship.world.get('phobos')
  ship.position.copy(moon.position).x -= 40
  ship.world.velocity('phobos', ship.velocity).x += 1000
  ship.step(0.1)
  expect(ship.impact?.body.id).toBe('phobos')
  expect(ship.position.x).toBeLessThan(moon.position.x)
  expect(ship.altitude).toBeCloseTo(0, 5)
  ship.target = ship.world.get('mars')
  ship.jump()
  for (let i = 0; i < 21; i++) ship.step(0.1)
  expect(ship.impact).toBeNull()
  expect(ship.reference.body.id).toBe('mars')
  expect(ship.altitude).toBeGreaterThan(0)
  const radius = ship.position.distanceTo(ship.reference.position)
  expect(ship.velocity.distanceTo(ship.world.velocity('mars')) ** 2 * radius).toBeCloseTo(ship.reference.body.gm!, 3)
})

test('throttle spans trim to impulse, and free rotation continues until the jets arrest it', () => {
  const ship = launch()
  ship.power = 2
  expect(ship.acceleration).toBeLessThan(0.001)
  ship.power = 100
  expect(ship.acceleration).toBeCloseTo(2)
  ship.rotationAssist = false
  ship.turn.y = 1
  ship.step(0.1)
  ship.turn.y = 0
  const pose = ship.attitude.clone()
  ship.step(0.1)
  expect(ship.attitude.angleTo(pose)).toBeGreaterThan(0.01)
  ship.rotationAssist = true
  for (let i = 0; i < 20; i++) ship.step(0.1)
  pose.copy(ship.attitude)
  ship.step(0.1)
  expect(ship.attitude.angleTo(pose)).toBeLessThan(0.00001)
})

test('jet direction tracks the applied impulse in the ship’s frame, including automatic braking', () => {
  const ship = launch()
  ship.steer(0.7, -1.3, 0.62)
  ship.thrust.set(1, 0, 0)
  ship.step(0.05)
  expect(ship.exhaust.x).toBeCloseTo(-1, 8)
  ship.thrust.setScalar(0)
  ship.brake = true
  const v = ship.navigation.v.clone().normalize()
  ship.step(0.05)
  expect(ship.exhaust.clone().applyQuaternion(ship.attitude).dot(v)).toBeGreaterThan(0.999)
})

test('dampeners bleed speed in the chosen frame and hold resists gravity at accelerated time', () => {
  const ship = launch()
  const earth = ship.reference
  ship.setReference(earth)
  ship.target = ship.world.get('moon')
  const speed = () => ship.velocity.distanceTo(ship.world.velocity('earth'))
  expect(ship.stoppingDistance).toBeCloseTo(speed() ** 2 / 4, 5)
  ship.setAssist('damp')
  const initial = speed()
  ship.step(0.1)
  expect(speed()).toBeCloseTo(initial - 0.025, 4)
  ship.rate = 100
  for (let i = 0; i < 20; i++) ship.step(0.02)
  expect(speed()).toBeLessThan(0.00001)
  const location = ship.position.clone().sub(earth.position)
  ship.setAssist('hold')
  ship.velocity.y += 0.03
  for (let i = 0; i < 200; i++) ship.step(0.1)
  expect(ship.position.clone().sub(earth.position).distanceTo(location)).toBeLessThan(0.001)
  expect(ship.reference.body.id).toBe('earth')
  ship.thrust.x = 1
  ship.step(0.02)
  expect(ship.assist).toBe('coast')
})

test('orbit stabilization from rest applies finite thrust and leaves a circular trajectory', () => {
  const ship = launch(), earth = ship.reference
  const center = ship.world.velocity('earth')
  ship.velocity.copy(center)
  ship.setAssist('orbit')
  ship.step(0.1)
  expect(ship.velocity.distanceTo(center)).toBeLessThan(0.201)
  ship.rate = 10
  for (let i = 0; i < 90; i++) ship.step(0.05)
  const radial = ship.position.clone().sub(earth.position), v = ship.velocity.clone().sub(ship.world.velocity('earth'))
  expect(v.lengthSq() * radial.length() / earth.body.gm!).toBeCloseTo(1, 5)
  expect(v.dot(radial.normalize())).toBeCloseTo(0, 5)
})

test('manual warp traverses open space along the bow without transferring warp speed to the engines', () => {
  const ship = launch()
  ship.steer(0, Math.PI)
  const start = ship.position.clone(), v = ship.velocity.clone()
  const direction = start.clone().set(0, 0, -1).applyQuaternion(ship.attitude)
  ship.toggleWarp()
  for (let i = 0; i < 180; i++) ship.step(0.1)
  expect(ship.position.clone().sub(start).dot(direction)).toBeGreaterThan(149597870)
  expect(ship.drive.speed).toBeGreaterThan(299792)
  ship.toggleWarp()
  const before = ship.drive.speed
  ship.step(0.1)
  expect(ship.drive.speed).toBeGreaterThan(0)
  expect(ship.drive.speed).toBeLessThan(before)
  for (let i = 0; i < 5; i++) ship.step(0.1)
  expect(ship.drive.active).toBe(false)
  expect(ship.velocity.distanceTo(v)).toBeLessThan(0.1)
})

test('warp slows and disengages before striking a planet even at high flight time', () => {
  for (const fps of [10, 72]) {
    const ship = launch()
    ship.rate = 100
    ship.drive.level = 100
    ship.toggleWarp()
    let peak = 0
    for (let i = 0; i < 4 * fps && ship.drive.active; i++) {
      ship.step(1 / fps)
      peak = Math.max(peak, ship.drive.speed)
    }
    expect(peak).toBeGreaterThan(1000)
    expect(ship.drive.droppedAt?.body.id).toBe('earth')
    expect(ship.impact).toBeNull()
    expect(ship.altitude).toBeGreaterThan(3000)
    expect(ship.altitude).toBeLessThan(4000)
  }
})
