import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function flight() {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'earth')
  ship.setArcade(true)
  return ship
}

function fly(ship: Ship, frames: number, vr = false) {
  for (let i = 0; i < frames; i++) ship.step(1 / 60, vr)
}

test('looking around preserves the initial orbit, clamps pitch and stops turning immediately', () => {
  const ship = flight(), orbital = flight()
  orbital.setArcade(false)
  const up = new Vector3(0, 1, 0).applyQuaternion(ship.attitude)
  ship.steer(3, 0)
  ship.turn.y = 2
  fly(ship, 10)
  ship.turn.y = 0
  const turned = ship.attitude.clone()
  fly(ship, 4)
  fly(orbital, 14)
  expect(turned.equals(ship.attitude)).toBe(true)
  expect(up.dot(new Vector3(1, 0, 0).applyQuaternion(turned))).toBeCloseTo(0, 8)
  expect(up.dot(new Vector3(0, 1, 0).applyQuaternion(turned))).toBeGreaterThan(0)
  expect(ship.position.distanceTo(orbital.position)).toBeLessThan(1e-6)
  ship.faceTarget()
  fly(ship, 90)
  expect(new Vector3(0, 0, -1).applyQuaternion(ship.attitude).angleTo(ship.target.position.clone().sub(ship.position))).toBeLessThan(0.005)
  expect(up.dot(new Vector3(1, 0, 0).applyQuaternion(ship.attitude))).toBeCloseTo(0, 8)
})

test('returning from orbital steering aligns to the guide pin without carrying over the old pitch', () => {
  const ship = flight()
  ship.steer(1.3, 0)
  ship.finiteFuel = true
  ship.steer(-1.3, 0)
  fly(ship, 1)
  ship.finiteFuel = false
  ship.planLanding()
  ship.planner!.locate(-10, -120)
  ship.planner!.mapped(undefined)
  ship.finishPlan('Guide')
  ship.faceTarget()
  fly(ship, 120)
  const mark = ship.waypoint!.aim(ship.ground!, ship.position, new Vector3())
  expect(new Vector3(0, 0, -1).applyQuaternion(ship.attitude).angleTo(mark)).toBeLessThan(0.005)
})

test('leveling from nose-down restores a horizon that survives pitch, a save and a turn', () => {
  const ship = flight()
  ship.brake = true
  ship.faceTarget()
  ship.steer(0.0019, 0)
  fly(ship, 90)
  expect(ship.navigation.pitch).toBeLessThan(-89)
  ship.levelFlight()
  fly(ship, 240, true)
  expect(Math.abs(ship.navigation.pitch)).toBeLessThan(0.1)
  ship.steer(1, 0)
  ship.takeControl()
  const copy = resumeFlight(new World(), readFlight(saveFlight(ship)))
  copy.paused = false
  copy.steer(0, Math.PI / 2)
  fly(copy, 10)
  expect(Math.abs(copy.navigation.roll)).toBeLessThan(0.1)
  expect(copy.navigation.pitch).toBeCloseTo(180 / Math.PI, 1)
})

test('arcade speed follows clearance and the selected multiplier independently of flight time', () => {
  function speed(height: number, pace: number, rate: 1 | 100) {
    const ship = flight()
    ship.position.sub(ship.host.position).setLength(ship.host.body.radius + height).add(ship.host.position)
    ship.ground!.sample(ship)
    ship.arcade.speed = pace
    ship.rate = rate
    ship.thrust.x = 1
    fly(ship, 1)
    expect(ship.navigation.danger).toBeNull()
    return ship.arcade.velocity.length()
  }
  const near = speed(100, 1, 1)
  expect(speed(1000, 1, 1)).toBeGreaterThan(near * 8)
  expect(speed(100, 2, 100)).toBeCloseTo(near * 2, 4)
})

test('desktop dodges sideways and eases to a stop, VR ramps up without a kick and can brake immediately', () => {
  const desktop = flight(), vr = flight()
  for (const ship of [desktop, vr]) {
    ship.thrust.x = 1
    ship.boost = true
    ship.step(1 / 60, ship === vr)
    expect(ship.arcade.velocity.angleTo(new Vector3(1, 0, 0).applyQuaternion(ship.attitude))).toBeLessThan(1e-6)
  }
  const peak = desktop.arcade.velocity.length(), first = vr.arcade.velocity.length()
  expect(peak).toBeGreaterThan(first * 5)
  fly(vr, 12, true)
  expect(vr.arcade.velocity.length()).toBeGreaterThan(first * 2)
  vr.brake = true
  fly(vr, 1, true)
  expect(vr.arcade.velocity.length()).toBe(0)
  desktop.thrust.x = 0
  desktop.boost = false
  fly(desktop, 30)
  expect(desktop.arcade.velocity.length()).toBeLessThan(peak / 2)
  expect(desktop.arcade.velocity.length()).toBeGreaterThan(0)
  fly(desktop, 100)
  expect(desktop.arcade.velocity.length()).toBe(0)
})

test('even a boosted approach slows near terrain, then permits backing away and engaging hover', () => {
  const ship = flight()
  ship.faceTarget()
  fly(ship, 45)
  ship.arcade.speed = 4
  ship.boost = true
  fly(ship, 230)
  expect(ship.impact).toBeNull()
  expect(ship.ground!.height).toBeGreaterThan(0.009)
  expect(ship.ground!.height).toBeLessThan(0.025)
  const before = ship.ground!.height
  ship.brake = true
  ship.boost = false
  fly(ship, 1)
  ship.brake = false
  ship.setReference(ship.world.get('moon'))
  fly(ship, 120)
  expect(ship.ground!.height).toBeCloseTo(before, 4)
  ship.setReference(null)
  ship.boost = true
  ship.thrust.z = 1
  fly(ship, 30)
  expect(ship.ground!.height).toBeGreaterThan(before * 3)
  ship.stop()
  ship.hover()
  expect(ship.hovering).toBe(true)
  expect(ship.arcade.active).toBe(false)
  for (const exit of [() => ship.hover(), () => ship.toggleGear(), () => ship.setAssist('coast')]) {
    if (!ship.hovering) ship.hover()
    fly(ship, 10)
    exit()
    expect(ship.manualArcade).toBe(true)
    ship.command('Face target')
    fly(ship, 10)
    ship.takeControl()
    const height = ship.ground!.height
    fly(ship, 120)
    expect(ship.ground!.height).toBeCloseTo(height, 4)
    expect(ship.impact).toBeNull()
  }
})

test('releasing boost while flying out of a gravity well never speeds the ship up', () => {
  const ship = flight()
  ship.arcade.speed = 4
  ship.thrust.z = 1
  ship.boost = true
  fly(ship, 12)
  let speed = ship.arcade.velocity.length()
  ship.boost = false
  ship.thrust.z = 0
  for (let i = 0; i < 10; i++) {
    fly(ship, 1)
    expect(ship.arcade.velocity.length()).toBeLessThan(speed)
    speed = ship.arcade.velocity.length()
  }
})

test('braking beside a moving carrier matches its frame without feeding arcade speed into docking', () => {
  const ship = flight()
  ship.launch()
  const carrier = ship.mothership!
  const gap = carrier.range(ship)
  ship.brake = true
  fly(ship, 20)
  expect(carrier.range(ship)).toBeCloseTo(gap, 5)
  expect(carrier.speed(ship)).toBeCloseTo(0, 6)
  ship.brake = false
  ship.thrust.x = 1
  fly(ship, 15)
  expect(carrier.speed(ship)).toBeGreaterThan(0.01)
  ship.rendezvous()
  expect(ship.docking?.meet).toBe(true)
  expect(ship.arcade.active).toBe(false)
  expect(carrier.speed(ship)).toBeLessThan(0.001)
})

test('a boosted approach stops outside the station and leaves manual docking available', () => {
  const ship = flight(), port = ship.traffic[0]!
  port.place(ship, port.standoff)
  ship.ground!.sample(ship)
  ship.boost = true
  fly(ship, 180)
  ship.boost = false
  ship.brake = true
  fly(ship, 1)
  expect(port.range(ship)).toBeGreaterThan(port.clearance)
  expect(port.range(ship)).toBeLessThan(port.standoff)
  expect(ship.canHandFly(port)).toBe(true)
})

test('a passing station cannot tow a ship parked over Earth', () => {
  const ship = flight(), port = ship.traffic[0]!
  ship.brake = true
  fly(ship, 1)
  ship.brake = false
  const offset = ship.position.clone().sub(ship.host.position)
  port.position.copy(ship.position).addScalar(10)
  port.velocity.copy(ship.velocity)
  port.velocity.x += 5
  fly(ship, 120)
  expect(ship.position.clone().sub(ship.host.position).distanceTo(offset)).toBeLessThan(0.001)
})

test('arcade hold masks the impact warning but still checks the carrier before launch', () => {
  const ship = flight()
  const host = ship.world.get('jupiter')
  ship.arrive(host)
  // Place the carrier 33 km over the actual deck at this latitude.
  ship.position.addScaledVector(ship.position.clone().sub(host.position).normalize(), 33 - ship.altitude)
  ship.brake = true
  fly(ship, 2)
  ship.brake = false
  expect(ship.alert).not.toBe('collision')
  ship.launch()
  expect(ship.mothership).toBeUndefined()
  expect(ship.launchBlock).toBe('Unsafe trajectory')
  ship.setReference(ship.world.get('moon'))
  expect(ship.launchBlock).toBe('Jump into orbit before launch')
  ship.jump()
  fly(ship, 200)
  ship.launch()
  expect(ship.mothership?.name).toBe('Asteria')
})

test('facing Mars for manual warp brings the ship to rest there even at 100×', () => {
  const ship = flight()
  ship.target = ship.world.get('mars')
  ship.faceTarget()
  fly(ship, 120)
  ship.drive.level = 100
  ship.toggleWarp()
  for (let i = 0; i < 800 && ship.drive.active; i++) ship.step(0.05)
  expect(ship.drive.droppedAt).toBe(ship.target)
  const height = ship.altitude
  ship.rate = 100
  fly(ship, 120)
  expect(ship.altitude).toBeCloseTo(height, 4)
  expect(ship.velocity.distanceTo(ship.world.motion('mars'))).toBeLessThan(0.001)
})

test('manual flight can leave a black hole encounter from inside the warp exclusion zone', () => {
  const ship = flight()
  ship.lab.run('Relativistic pass')
  const start = ship.position.distanceTo(ship.host.position)
  const outward = ship.position.clone().sub(ship.host.position).normalize()
  ship.attitude.setFromUnitVectors(new Vector3(0, 0, -1), outward)
  ship.boost = true
  fly(ship, 20)
  expect(ship.position.distanceTo(ship.host.position)).toBeGreaterThan(start * 1.5)
  expect(ship.impact).toBeNull()
})

test('a boost takes manual control, but guidance, warp and limited propulsion stay orbital', () => {
  const ship = flight()
  ship.command('Face target')
  ship.boost = true
  fly(ship, 1)
  expect(ship.autopilot).toBeNull()
  expect(ship.arcade.active).toBe(true)
  expect(ship.velocity.distanceTo(ship.world.motion('earth'))).toBeLessThan(0.01)
  ship.boost = false
  ship.command('Enter orbit')
  fly(ship, 1)
  expect(ship.arcade.active).toBe(false)
  ship.toggleWarp()
  expect(ship.manualArcade).toBe(false)
  ship.drive.cut()
  ship.finiteFuel = true
  ship.thrust.z = -1
  fly(ship, 1)
  expect(ship.output).toBeGreaterThan(0)
  expect(ship.arcade.active).toBe(false)
  ship.finiteFuel = false
  ship.systems.mode(true)
  expect(ship.manualArcade).toBe(false)
})

test('saved flights resume at local rest, reject invalid speeds and keep old slots orbital', () => {
  const ship = flight()
  ship.arcade.speed = 2
  ship.boost = true
  fly(ship, 5)
  const raw = JSON.parse(JSON.stringify(saveFlight(ship)))
  const copy = resumeFlight(new World(), readFlight(raw))
  const gap = copy.altitude
  copy.paused = false
  fly(copy, 5)
  expect(copy.arcade.speed).toBe(2)
  expect(copy.arcade.active).toBe(true)
  expect(copy.altitude).toBeCloseTo(gap, 4)
  raw.arcade.speed = -1
  expect(() => readFlight(raw)).toThrow()
  delete raw.arcade
  expect(resumeFlight(new World(), readFlight(raw)).arcadeMode).toBe(false)
})
