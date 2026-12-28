import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { SOLAR_GM } from '../src/sim/experiment.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function sky() {
  const world = new World()
  world.update(9856.5, true)
  return world
}

test('interventions leave the ship in place and Reset flight restores even a modified departure', () => {
  const world = sky()
  world.sandbox = new Sandbox(world)
  world.sandbox.change({ kind: 'push', id: 'earth', delta: new Vector3(1, 0, 0) })
  world.update(world.ut, true)
  const ship = new Ship(world, 'moon'), at = ship.position.clone(), speed = ship.velocity.clone()
  ship.rate = 10
  ship.lab.run('Replace Sun')
  expect(ship.target.body.gm).toBe(1000 * SOLAR_GM)
  expect(ship.position).toEqual(at)
  expect(ship.velocity).toEqual(speed)
  ship.step(0.1)
  ship.lab.run('Giant impact')
  for (let i = 0; i < 110; i++) ship.step(0.1)
  expect(world.sandbox.streams.length).toBeGreaterThan(0)
  ship.lab.run('Reset flight')
  expect(world.get('sun').exists).toBeTrue()
  expect(world.sandbox.streams).toHaveLength(0)
  expect(ship.target.body.id).toBe('moon')
  expect(ship.position.distanceTo(at)).toBeLessThan(1e-6)
  expect(ship.velocity.distanceTo(speed)).toBeLessThan(1e-6)
  expect(ship.rate).toBe(10)
})

test('opposite free flybys trade solar speed while conserving speed relative to Earth', () => {
  const ship = new Ship(sky(), 'earth')
  ship.rate = 100
  for (const behind of [true, false]) {
    ship.lab.setup.behind = behind
    ship.lab.run('Gravity assist')
    const pass = ship.lab.pass!
    for (let i = 0; i < 500 && !pass.result; i++) ship.step(0.1)
    expect(pass.powered).toBe(false)
    expect(pass.altitude / ship.target.body.radius).toBeCloseTo(ship.lab.setup.height, 3)
    expect(Math.abs(pass.result!.relative)).toBeLessThan(0.002)
    expect(pass.result!.gain * (behind ? 1 : -1)).toBeGreaterThan(4)
  }
})

test('a saved flight stays in scanner range as the first embryos merge', () => {
  const ship = new Ship(sky(), 'moon')
  ship.rate = 100
  ship.lab.run('Planet formation')
  ship.survey.start()
  for (let i = 0; i < 40; i++) ship.step(0.1)
  const copy = resumeFlight(sky(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  const id = copy.target.body.id, before = copy.survey.log.get(id)!
  const mass = copy.world.sandbox!.growth!.gm
  copy.paused = false
  for (let i = 0; i < 100; i++) copy.step(0.1)
  expect(copy.world.sandbox!.growth!.count).toBe(9)
  expect(copy.world.sandbox!.growth!.gm).toBeCloseTo(mass, 7)
  copy.survey.start()
  for (let i = 0; i < 40; i++) copy.step(0.1)
  const after = copy.survey.log.get(id)!
  expect(after.radius).toBeGreaterThan(before.radius)
  expect(after.gravity!).toBeGreaterThan(before.gravity!)
  expect(copy.impact).toBeNull()
  copy.lab.run('Reset flight')
  expect(copy.target.body.id).toBe('moon')
})

test('the bridge follows the surviving body after a tracked projectile merges', () => {
  const ship = new Ship(sky(), 'earth')
  ship.lab.run('Fire asteroid')
  const asteroid = ship.target
  ship.command('Face target')
  ship.rate = 100
  for (let i = 0; i < 22; i++) ship.step(0.1)
  expect(asteroid.exists).toBeFalse()
  expect(ship.target.body.id).toBe('earth')
  expect(ship.autopilot?.goal).toBe(ship.target)
  expect(ship.lab.message).toContain('Earth')
})

test('capturing the Sun changes the simulation origin without teleporting the observer', () => {
  const ship = new Ship(sky(), 'earth')
  ship.lab.run('Sun disruption')
  const sim = ship.world.sandbox!
  ship.rate = 100
  const p = new Vector3(), v = new Vector3()
  let error = 0
  for (let i = 0; i < 880; i++) {
    v.copy(ship.velocity).add(sim.originVelocity)
    p.copy(ship.position).add(sim.origin).addScaledVector(v, 10)
    ship.step(0.1)
    error = Math.max(error, p.sub(ship.position).sub(sim.origin).length())
  }
  expect(sim.accretion).toHaveLength(1)
  expect(ship.impact).toBeNull()
  expect(error).toBeLessThan(10)
  ship.jump()
  for (let i = 0; i < 35; i++) ship.step(0.1)
  expect(ship.position.distanceTo(ship.target.position)).toBeGreaterThan(sim.accretion[0]!.radius)
})

test('formation flight holds separation in metres with Voyager and clears the limb in a grazing encounter', () => {
  const ship = new Ship(sky(), 'earth')
  ship.lab.run('Follow Voyager 1')
  ship.rate = 100
  for (let i = 0; i < 40; i++) ship.step(0.1)
  expect(ship.position.distanceTo(ship.target.position)).toBeCloseTo(0.048, 3)
  expect(ship.target.body.id).toBe('voyager1')
  ship.lab.run('Ride asteroid')
  ship.rate = 10
  for (let i = 0; i < 247; i++) ship.step(0.1)
  expect(ship.lab.message).toContain('grazed')
  expect(ship.impact).toBeNull()
  expect(ship.autopilot?.command).toBe('Follow object')
})
