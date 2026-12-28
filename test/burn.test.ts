import { expect, test } from 'bun:test'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function pilot() {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'earth')
  ship.rate = 100
  return ship
}

test('planning is reversible, with impact and escape visible before ignition', () => {
  const ship = pilot(), at = ship.position.clone(), speed = ship.velocity.clone()
  ship.command('Face target')
  ship.planBurn()
  const plan = ship.planning!
  plan.set('Prograde', -3000)
  expect(plan.impact).toBe(true)
  plan.set('Prograde', 3000)
  expect(plan.impact).toBe(false)
  expect(plan.far).toBe(Infinity)
  ship.step(1)
  ship.finishBurn(false)
  expect(ship.world.ut).toBe(9800)
  expect(ship.position.equals(at)).toBe(true)
  expect(ship.velocity.equals(speed)).toBe(true)
  expect(ship.autopilot?.command).toBe('Face target')
  expect(ship.burn).toBeUndefined()
})

test('a finite burn delayed past a partial frame tracks the predicted orbit and stops at the requested delta-v', () => {
  const ship = pilot()
  ship.planBurn()
  const plan = ship.planning!
  plan.set('Delay', 75.68)
  plan.set('Prograde', 100)
  ship.finishBurn(true)
  for (let i = 0; i < 15; i++) ship.step(0.05)
  expect(ship.burn!.remaining.length()).toBeCloseTo(0.1, 10)
  ship.step(0.05)
  expect(ship.burn!.remaining.length()).toBeCloseTo(0.1 - 4.32 * ship.acceleration, 10)
  for (let i = 0; i < 3; i++) ship.step(0.05)
  expect(ship.burn).toBeUndefined()
  expect(ship.output).toBe(0)
  expect(ship.rate).toBe(100)
  expect(Math.abs(ship.navigation.course!.far - plan.radius - plan.far)).toBeLessThan(0.1)
})

test('circularizing at a future point cancels radial drift and control inputs abort a pending burn', () => {
  const ship = pilot()
  ship.velocity.addScaledVector(ship.position.clone().sub(ship.reference.position).normalize(), 0.6)
  ship.planBurn()
  const plan = ship.planning!
  plan.set('Delay', 1200)
  plan.circularize()
  expect(plan.far - plan.near).toBeLessThan(1e-6)
  expect(plan.velocity.clone().add(plan.delta).dot(plan.node)).toBeCloseTo(0, 6)
  ship.finishBurn(true)
  ship.turn.x = 0.1
  ship.step(0.05)
  expect(ship.burn).toBeUndefined()
})
