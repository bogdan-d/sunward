import { expect, test } from 'bun:test'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function pilot() {
  const world = new World()
  world.update(9800, true)
  return new Ship(world, 'moon')
}

test('Asteria follows its original free orbit while Kestrel manoeuvres, then takes back the helm', () => {
  const ship = pilot(), reference = pilot()
  ship.rate = reference.rate = 100
  ship.systems.mode(true)
  ship.systems.hull = 0.67
  ship.launch()
  const home = ship.mothership!
  ship.thrust.x = 0.1
  for (let i = 0; i < 75; i++) {
    ship.step(0.05)
    reference.step(0.05)
  }
  expect(ship.world.ut).toBe(reference.world.ut)
  expect(home.position.distanceTo(reference.position)).toBeLessThan(1e-6)
  expect(home.velocity.distanceTo(reference.velocity)).toBeLessThan(1e-8)
  expect(home.range(ship)).toBeGreaterThan(15)
  ship.dock()
  expect(ship.docking).toBeUndefined()
  ship.jump(home)
  for (let i = 0; i < 41; i++) ship.step(0.05)
  expect(home.range(ship)).toBeCloseTo(0.22, 3)
  expect(ship.systems.hull).toBe(1)
  ship.dock()
  for (let i = 0; i < 50 && ship.docking; i++) ship.step(0.05)
  expect(ship.mothership).toBeUndefined()
  expect(ship.position.equals(home.position)).toBe(true)
  expect(ship.velocity.equals(home.velocity)).toBe(true)
  expect(ship.systems.hull).toBe(0.67)
  expect(ship.rate).toBe(100)
})

test('a rendezvous from the far side of the Moon skirts the surface and holds short of docking', () => {
  const ship = pilot()
  ship.rate = 100
  ship.launch()
  const home = ship.mothership!, moon = home.host, motion = ship.world.motion('moon')
  ship.position.sub(moon.position).negate().add(moon.position)
  ship.velocity.sub(motion).negate().add(motion)
  ship.rendezvous()
  let clearance = Infinity
  for (let i = 0; i < 400; i++) {
    ship.step(0.05)
    clearance = Math.min(clearance, ship.altitude)
  }
  expect(clearance).toBeGreaterThan(100)
  expect(ship.docking?.phase).toBe('On station')
  expect(home.range(ship)).toBeCloseTo(0.22, 3)
  expect(home.speed(ship)).toBeLessThan(0.0001)
  expect(ship.mothership).toBe(home)
  ship.dock()
  for (let i = 0; i < 40 && ship.docking; i++) ship.step(0.05)
  expect(ship.mothership).toBeUndefined()
})

test('manual docking stops short off axis and captures after a lateral correction at both flight rates', () => {
  for (const rate of [1, 100] as const) {
    const ship = pilot()
    ship.rate = rate
    ship.launch()
    const home = ship.mothership!
    ship.position.add(ship.position.clone().set(0.003, 0, 0).applyQuaternion(home.attitude))
    ship.dock(home, true)
    ship.thrust.z = -1
    for (let i = 0; i < 300; i++) ship.step(0.1)
    expect(ship.docking?.phase).toBe('Centre the port')
    expect(home.offset(ship).z).toBeCloseTo(12, 1)
    ship.thrust.set(-1, 0, 0)
    for (let i = 0; i < 100 && home.offset(ship).x > 0.2; i++) ship.step(0.1)
    ship.thrust.set(0, 0, -1)
    for (let i = 0; i < 200 && ship.docking; i++) ship.step(0.1)
    expect(ship.mothership).toBeUndefined()
    expect(ship.thrust.lengthSq()).toBe(0)
    expect(ship.rate).toBe(rate)
  }
})

test('docking steers around the hull, obeys manual overrides and requires a slow aligned arrival', () => {
  const ship = pilot()
  ship.launch()
  const home = ship.mothership!
  home.place(ship, -0.115)
  ship.steer(0.6, 1.57)
  ship.dock()
  ship.thrust.z = -1
  ship.step(0.03)
  expect(ship.docking).toBeUndefined()
  ship.dock()
  for (let i = 0; i < 1400 && ship.docking; i++) {
    if (home.range(ship) < 0.045) {
      expect(ship.attitude.angleTo(home.attitude)).toBeLessThan(0.053)
      expect(ship.position.clone().sub(home.position).applyQuaternion(home.attitude.clone().invert()).z).toBeGreaterThan(0.025)
    }
    ship.step(0.05)
  }
  expect(ship.mothership).toBeUndefined()
  expect(ship.impact).toBeNull()
})
