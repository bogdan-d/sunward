import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { Ship } from '../src/sim/ship.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { collapsedSun, SOLAR_GM } from '../src/sim/experiment.ts'
import { blastForecast, surfaceMotion } from '../src/sim/hazards.ts'
import { SECONDS_PER_DAY, World } from '../src/sim/world.ts'

function launch(id: 'earth' | 'jupiter' | 'sun' | 'saturn' = 'earth') {
  const world = new World()
  world.update(9856.5, true)
  const ship = new Ship(world, id)
  ship.systems.mode(true)
  return ship
}

test('air co-rotates with Earth, slows and heats a fast pass, and never reverses it in a long step', () => {
  const ship = launch(), earth = ship.reference
  const p = new Vector3(earth.body.radius + 5, 0, 0)
  ship.position.copy(earth.position).add(p)
  const wind = surfaceMotion(ship.world, earth, p, ship.velocity).clone()
  ship.systems.space.sample(ship, 1)
  expect(ship.systems.space.airspeed).toBeLessThan(0.001)
  ship.velocity.z += 3
  const change = ship.systems.space
  change.sample(ship, 10)
  expect(change.drag.z).toBeGreaterThan(-3)
  ship.step(0.1)
  expect(ship.velocity.distanceTo(wind)).toBeLessThan(2.99)
  expect(ship.systems.kelvin).toBeGreaterThan(300)
  expect(ship.impact).toBeNull()
})

test('Arcade measures entry against travel, ignores orbital momentum at rest and leaves Exploration protected', () => {
  const ship = launch(), earth = ship.reference, { space } = ship.systems
  ship.systems.mode(false)
  ship.setArcade(true)
  ship.position.set(earth.body.radius + 70, 0, 0).applyQuaternion(earth.spin).add(earth.position)
  ship.arcade.hold()
  ship.arcade.velocity.set(0, 0, -4)
  space.sample(ship, 1)
  const { pressure, heating } = space
  ship.arcade.velocity.z = -8
  space.sample(ship, 1)
  expect(space.flow.z).toBe(8)
  expect(space.pressure / pressure).toBeCloseTo(4)
  expect(space.heating / heating).toBeCloseTo(8)
  expect(space.plasma).toBeGreaterThan(0.9)
  ship.systems.update(10, 0, false)
  expect(ship.systems.kelvin).toBe(295)
  ship.arcade.hold()
  space.sample(ship, 1)
  expect(space.pressure).toBe(0)
  expect(space.heating).toBe(0)
  expect(space.plasma).toBe(0)
})

test('entry over a gas giant follows its polar radius and stops in warp', () => {
  const ship = launch('jupiter'), j = ship.reference, { space } = ship.systems
  const pole = j.body.radius * (1 - j.body.flattening!)
  const at = (height: number) => {
    const offset = new Vector3(0, pole + height, 0).applyQuaternion(j.spin)
    ship.position.copy(j.position).add(offset)
    surfaceMotion(ship.world, j, offset, ship.velocity).z += 20
    space.sample(ship, 1)
  }
  at(200)
  const { heating } = space
  at(100)
  expect(space.heating / heating).toBeCloseTo(Math.sqrt(Math.exp(100 / 27)))
  expect(space.plasma).toBe(1)
  ship.toggleWarp()
  at(100)
  expect(space.heating).toBe(0)
  expect(space.plasma).toBe(0)
})

test('the Sun and Jupiter drain shields, exploration is protected, and a jump recovers the ship', () => {
  const j = launch('jupiter')
  j.step(1)
  expect(j.systems.shield).toBeLessThan(1)
  expect(j.systems.hull).toBe(1)
  j.systems.shields = false
  j.step(1)
  expect(j.systems.hull).toBeLessThan(1)
  const s = launch('sun')
  s.rate = 100
  s.systems.mode(false)
  for (let i = 0; i < 10; i++) s.step(0.1)
  expect(s.systems.hull).toBe(1)
  expect(s.systems.energy).toBe(1)
  s.systems.mode(true)
  for (let i = 0; i < 10; i++) s.step(0.1)
  expect(s.systems.lost).toBeTrue()
  expect(s.systems.kelvin).toBeGreaterThan(1000)
  s.target = s.world.get('earth')
  s.jump()
  for (let i = 0; i < 22; i++) s.step(0.1)
  expect(s.systems.hull).toBe(1)
  expect(s.systems.offline).toBeFalse()
})

test('depleted drives cut warp and stay offline until the reactor replenishes its reserve', () => {
  const ship = launch()
  ship.steer(0, Math.PI)
  ship.toggleWarp()
  ship.systems.energy = 0.026
  ship.step(0.1)
  expect(ship.drive.active).toBeFalse()
  ship.toggleWarp()
  expect(ship.drive.active).toBeFalse()
  expect(ship.acceleration).toBe(0)
  ship.rate = 100
  for (let i = 0; i < 5; i++) ship.step(0.1)
  expect(ship.acceleration).toBeGreaterThan(0)
  expect(ship.systems.energy).toBeGreaterThan(0.2)
})

test('a fast crossing of the tilted ring plane pays for the column once and misses outside the bands', () => {
  function cross(r: number, steps: number) {
    const ship = launch('saturn'), s = ship.reference
    ship.position.copy(new Vector3(r, 1, 0).applyQuaternion(s.spin)).add(s.position)
    ship.world.motion('saturn', ship.velocity).add(new Vector3(0, -20, 0).applyQuaternion(s.spin))
    for (let i = 0; i < steps; i++) ship.step(0.1 / steps)
    return ship.systems.shield
  }
  expect(cross(100000, 1)).toBeLessThan(0.6)
  expect(cross(100000, 40)).toBeCloseTo(cross(100000, 1), 2)
  expect(cross(170000, 1)).toBe(1)
})

test('black hole tidal stress grows eightfold at half the radius', () => {
  const ship = launch(), { world, systems: { space } } = ship
  const sim = world.sandbox = new Sandbox(world)
  const hole = collapsedSun(world)!
  sim.change({ kind: 'collapse', id: 'sun', object: hole })
  world.update(world.ut, true)
  ship.position.set(1e4, 0, 0)
  space.sample(ship, 0.1)
  const stress = space.tides
  ship.position.multiplyScalar(0.5)
  space.sample(ship, 0.1)
  expect(space.tides / stress).toBeCloseTo(8, 4)
})

test('the supernova flash reaches the ship before the shell of gas', () => {
  const other = launch(), w = other.world, space = other.systems.space
  const sky = w.sandbox = new Sandbox(w)
  sky.change({ kind: 'edit', id: 'sun', values: { gm: 12 * SOLAR_GM, radius: 5.2e6 } })
  sky.change({ kind: 'supernova', id: 'sun' })
  w.update(w.ut, true)
  const star = w.get(sky.centreId), blast = star.body.blast!
  other.position.set(blast.radius + blast.speed * 100, 0, 0)
  other.velocity.set(blast.speed / 2, 0, 0)
  expect(blastForecast(other)!.shock).toBeCloseTo(200)
  other.velocity.set(blast.speed * 2, 0, 0)
  expect(blastForecast(other)!.shock).toBe(Infinity)
  other.velocity.setScalar(0)
  expect(blastForecast(other)!.flash).toBeCloseTo(blast.speed * 100 / 299792.458)
  space.sample(other, 1)
  const dark = space.flux
  w.update(blast.ut + 10 / SECONDS_PER_DAY, true)
  expect(blastForecast(other)!.flash).toBe(0)
  expect(blastForecast(other)!.shock).toBeCloseTo(90)
  space.sample(other, 1)
  expect(space.flux).toBeGreaterThan(1000 * dark)
  space.sweep(w, star, other.position, other.position, 1)
  expect(space.ejecta).toBe(0)
  w.update(blast.ut + 101 / SECONDS_PER_DAY, true)
  space.sweep(w, star, other.position, other.position, 2)
  expect(space.ejecta).toBeGreaterThan(0)
})

test('a recoiling remnant and the shock pass the ship on separate trajectories', () => {
  const ship = launch()
  ship.systems.mode(false)
  ship.rate = 100
  ship.lab.run('Binary recoil')
  const { world } = ship
  let crossings = 0
  for (let i = 0; i < 1200; i++) {
    const before = blastForecast(ship)!
    ship.step(0.1)
    if (!ship.systems.space.ejecta) continue
    crossings++
    expect(before.shock).toBeGreaterThan(0)
    expect(before.shock).toBeLessThan(10)
    const after = blastForecast(ship)!
    expect(after.shock).toBe(0)
    expect(Math.abs(after.range - ship.position.distanceTo(ship.target.position))).toBeGreaterThan(1e5)
  }
  expect(crossings).toBe(1)
  expect(world.sandbox!.blasts).toHaveLength(1)
})

test('a ship docked with a moving station registers a shock once', () => {
  const ship = launch(), { world, systems } = ship
  ship.lab.run('Supernova')
  const port = ship.moored = ship.traffic[0]!
  port.place(ship, port.captureRange(ship))
  const { range, blast } = blastForecast(ship)!
  blast.ut = world.ut - ((range - blast.radius) / blast.speed - 0.05) / SECONDS_PER_DAY
  const eta = blastForecast(ship)!.shock
  expect(eta).toBeGreaterThan(0.04)
  expect(eta).toBeLessThan(0.06)
  systems.mode(false)
  ship.step(0.1)
  expect(systems.space.ejecta).toBeGreaterThan(0)
  expect(blastForecast(ship)!.shock).toBe(0)
  ship.step(0.1)
  expect(systems.space.ejecta).toBe(0)
})

test('the visible practice rocks can be struck even if a single step traverses the whole rock', () => {
  const ship = launch()
  ship.flyField()
  for (let i = 0; i < 21; i++) ship.step(0.1)
  const { host, rocks } = ship.field!, rock = rocks[0]!
  ship.position.copy(host.position).add(rock.at).x -= 5
  ship.world.motion(host.body.id, ship.velocity).x += 100
  ship.step(0.1)
  expect(rock.radius).toBe(0)
  expect(ship.systems.lost).toBeTrue()
})
