import { expect, test } from 'bun:test'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function pilot() {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'moon')
  ship.finiteFuel = true
  ship.rate = 100
  return ship
}

test('depletion caps the last impulse, blocks impossible burns and leaves gravity active', () => {
  const ship = pilot(), { tank } = ship.systems
  tank.fuel = 1
  const dv = tank.budget
  ship.planBurn()
  ship.planning!.set('Prograde', 500)
  ship.finishBurn(true)
  expect(ship.planning?.short).toBe(true)
  ship.finishBurn(false)
  ship.boost = true
  ship.thrust.z = -1
  ship.step(0.05)
  expect(ship.output * 5).toBeCloseTo(dv, 10)
  expect(tank.empty).toBe(true)
  expect(ship.stoppingDistance).toBe(Infinity)
  const coasting = ship.velocity.clone()
  ship.step(0.05)
  expect(ship.output).toBe(0)
  expect(coasting.distanceTo(ship.velocity)).toBeGreaterThan(0)
  ship.systems.mode(true)
  ship.finiteFuel = false
  expect(ship.systems.thrust).toBeGreaterThan(0)
  ship.finiteFuel = true
  expect(ship.systems.offline).toBe(true)
})

test('coast is free, a scheduled burn debits its actual delta-v and surface service fills the tanks', () => {
  const ship = pilot(), { tank } = ship.systems
  const budget = tank.budget
  ship.planBurn()
  ship.planning!.set('Delay', 10)
  ship.planning!.set('Prograde', 120)
  ship.finishBurn(true)
  ship.step(0.08)
  expect(tank.budget).toBe(budget)
  for (let i = 0; i < 10; i++) ship.step(0.05)
  expect(tank.budget).toBeCloseTo(budget - 0.12, 9)
  ship.refuel()
  expect(tank.fraction).toBeLessThan(1)
  ship.command('Land')
  for (let i = 0; i < 500 && ship.autopilot; i++) ship.step(0.05)
  expect(ship.landed).toBe(true)
  expect(tank.fraction).toBeLessThan(0.95)
  ship.refuel()
  expect(tank.fraction).toBe(1)
})

test('Kestrel uses its own tank and transfers fuel by mass only once aboard', () => {
  const ship = pilot(), { carrier, shuttle } = ship
  ship.launch()
  ship.dock()
  for (let i = 0; i < 100 && ship.mothership; i++) ship.step(0.05)
  expect(ship.canTransferFuel).toBe(true)
  expect(carrier.tank.fraction).toBe(1)
  const mass = shuttle.tank.fuel + carrier.tank.fuel
  ship.refuelShuttle()
  expect(shuttle.tank.fraction).toBe(1)
  expect(shuttle.tank.fuel + carrier.tank.fuel).toBeCloseTo(mass, 10)
})
