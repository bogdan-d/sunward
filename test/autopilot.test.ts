import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'
import { IMPULSE } from '../src/sim/propulsion.ts'

function launch(day = 9800) {
  const world = new World()
  world.update(day, true)
  const ship = new Ship(world, 'earth')
  ship.drive.level = 100
  return ship
}

test('orbital transfer diverts around Earth, leaves warp once and burns into a lunar orbit', () => {
  const ship = launch()
  const moon = ship.target = ship.world.get('moon')
  ship.command('Enter orbit')
  const phases = new Set<string>()
  let most = 0, jumps = 0, engaged = 0
  for (let i = 0; i < 1000 && ship.autopilot; i++) {
    phases.add(ship.autopilot.phase)
    const warp = ship.drive.active
    ship.step(0.08)
    if (!warp && ship.drive.active) engaged++
    most = Math.max(most, ship.output)
    if (ship.jumpTime) jumps++
  }
  expect(phases.has('Divert')).toBe(true)
  expect(engaged).toBe(1)
  expect(jumps).toBe(0)
  expect(most).toBeCloseTo(IMPULSE)
  expect(ship.assist).toBe('orbit')
  expect(ship.reference).toBe(moon)
  for (let i = 0; i < 60; i++) ship.step(0.08)
  const speed = ship.velocity.distanceTo(ship.world.motion('moon'))
  expect(speed ** 2 * ship.position.distanceTo(moon.position)).toBeCloseTo(moon.body.gm!, 0)
})

test('intercept follows the actual motion of a librating moon and returns control at a safe offset', () => {
  const ship = launch(9855)
  ship.target = ship.world.get('mimas')
  ship.command('Intercept')
  for (let i = 0; i < 2000 && ship.autopilot; i++) ship.step(0.08)
  expect(ship.autopilot).toBeNull()
  expect(ship.assist).toBe('coast')
  expect(ship.reference).toBe(ship.target)
  expect(ship.altitude).toBeGreaterThan(100)
  expect(ship.velocity.distanceTo(ship.world.motion('mimas'))).toBeLessThan(0.05)
})

test('manual input immediately cuts automatic warp, including when rotation assist is off', () => {
  const ship = launch()
  ship.rotationAssist = false
  ship.target = ship.world.get('mars')
  ship.command('Approach')
  for (let i = 0; i < 120 && !ship.drive.active; i++) ship.step(0.08)
  expect(ship.drive.active).toBe(true)
  ship.turn.x = 1
  ship.step(0.016)
  expect(ship.drive.active).toBe(false)
  expect(ship.autopilot).toBeNull()
  ship.stop()
  ship.command('Face target')
  const v = ship.velocity.clone()
  for (let i = 0; i < 100; i++) ship.step(0.08)
  const bow = new Vector3(0, 0, -1).applyQuaternion(ship.attitude)
  expect(bow.angleTo(ship.target.position.clone().sub(ship.position))).toBeLessThan(1e-5)
  expect(ship.velocity.distanceTo(v)).toBeLessThan(0.01)
  ship.steer(0.01, 0)
  expect(ship.autopilot).toBeNull()
})

test('altitude control corrects a radial drift without cancelling lateral flight', () => {
  const ship = launch(), altitude = ship.altitude
  const radial = ship.position.clone().sub(ship.reference.position).normalize()
  ship.velocity.addScaledVector(radial, 1)
  ship.command('Maintain altitude')
  for (let i = 0; i < 160; i++) ship.step(0.1)
  expect(ship.altitude).toBeCloseTo(altitude, 2)
  expect(ship.velocity.distanceTo(ship.world.motion('earth'))).toBeGreaterThan(4)
  ship.command('Match velocity')
  for (let i = 0; i < 40 && ship.autopilot; i++) ship.step(0.1)
  expect(ship.autopilot).toBeNull()
  expect(ship.velocity.distanceTo(ship.world.motion('earth'))).toBeLessThan(0.001)
})
