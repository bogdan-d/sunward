import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { Field } from '../src/sim/field.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function flight() {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'moon')
  ship.setArcade(true)
  return ship
}

// Keep one rock on the bow, between the pilot and a practice target.
function field() {
  const ship = flight(), guns = ship.weapons
  ship.flyField()
  for (let i = 0; i < 150; i++) ship.step(1 / 60)
  ship.attitude.identity()
  const field = ship.field!, rock = field.rocks[0]!
  for (const other of field.rocks) other.radius = 0
  rock.radius = 0.4
  rock.hull = 46
  rock.rate = 0
  rock.x.subVectors(ship.position, field.host.position).z -= 1.5
  rock.at.copy(rock.x)
  guns.toggleDrill()
  guns.togglePin()
  ship.step(1 / 60)
  return { ship, guns, rock }
}

test('a rock near Vesta screens a pinned drone until the beam cuts through it', () => {
  const { ship, guns, rock } = field()
  const drone = guns.drones[0]!
  expect(ship.clearance).toBeLessThan(2)
  expect(guns.drillBlock).toBe('')
  expect(guns.pinned).toBe(drone)
  expect(guns.lock).toBeUndefined()
  expect(guns.status).toBe('Covered')
  guns.fire(true)
  ship.step(0.05)
  expect(guns.beam.length()).toBeCloseTo(1.1, 1)
  expect(drone.shield).toBe(60)
  expect(guns.stats.dealt).toBe(0)
  for (let i = 0; i < 60 && rock.radius; i++) ship.step(1 / 60)
  expect(rock.radius).toBe(0)
  ship.step(1 / 60)
  expect(guns.pinned).toBe(drone)
  expect(guns.lock).toBe(drone)
  expect(drone.shield).toBeLessThan(60)
})

test('a covered pilot gets neither a false warning nor a hit from drone or fighter fire', () => {
  for (const kind of ['Return fire', 'Enemy torpedo'] as const) {
    const { ship, guns, rock } = field()
    guns.bolts.push({ kind, at: new Vector3(0, 0, -3), velocity: new Vector3(0, 0, 4), life: 3 })
    ship.step(0.1)
    expect(guns.warningSource).toBeUndefined()
    for (let i = 0; i < 11; i++) ship.step(0.1)
    expect(guns.guard).toBe(100)
    expect(guns.bolts).toHaveLength(0)
    expect(rock.hull).toBeLessThan(46)
    expect(guns.stats.dealt).toBe(0)
  }
})

test('a rock crossing a burst between frames intercepts the bolt at 100×', () => {
  const { ship, guns, rock } = field()
  rock.radius = 0
  guns.select('Burst lasers')
  guns.fire(true)
  guns.fire(false)
  ship.step(0.01)
  const swarm = ship.field = new Field(ship.host, ship.position, ship.velocity, ship.world.ut)
  for (const r of swarm.rocks) r.radius = 0
  const moving = swarm.rocks[0]!
  moving.radius = 0.25
  moving.hull = 40
  moving.x.subVectors(ship.position, ship.host.position).add(new Vector3(-0.65, 0, -1.8))
  const range = moving.x.length()
  moving.y.set(range, 0, 0)
  moving.rate = 0.13 / range
  ship.rate = 100
  ship.step(0.1)
  expect(moving.at.x - moving.before.x).toBeGreaterThan(1.2)
  expect(moving.hull).toBe(10)
  expect(guns.stats.dealt).toBe(0)
})

test('an unguided torpedo hits cover and its blast cannot hit the drone behind it', () => {
  const { ship, guns, rock } = field()
  const drone = guns.drones[0]!
  rock.radius = 0.23
  drone.at.z = -2.05
  guns.select('Photon torpedoes')
  guns.fire(true)
  guns.fire(false)
  ship.step(0.01)
  expect(guns.bolts[0]!.guide).toBeUndefined()
  for (let i = 0; i < 15; i++) ship.step(1 / 60)
  expect(rock.radius).toBe(0)
  expect(drone.shield).toBe(60)
  expect(guns.stats.weapons['Photon torpedoes']).toEqual({ fired: 1, hits: 0 })
})

test('the Moon cuts off a firing solution and intercepts fire in either direction', () => {
  const ship = flight(), guns = ship.weapons, moon = ship.host
  ship.attitude.identity()
  ship.position.copy(moon.position)
  ship.position.z += moon.body.radius + 9
  guns.fighterCount = 2
  guns.toggleDrill('fighter')
  const fighter = guns.fighters[0]!
  fighter.at.set(0, 0, -12)
  guns.togglePin()
  ship.step(0.01)
  expect(guns.lock).toBeUndefined()
  expect(guns.status).toBe('Covered')
  guns.fire(true)
  guns.bolts.push({ kind: 'Enemy torpedo', at: fighter.at.clone(), velocity: new Vector3(0, 0, 4), life: 4 })
  ship.step(0.01)
  expect(guns.beam.length()).toBeCloseTo(9, 1)
  expect(guns.bolts).toHaveLength(0)
  expect(guns.stats.dealt).toBe(0)
  expect(guns.threat).toBeUndefined()
  ship.position.z -= 2
  ship.step(0.01)
  expect(guns.drill).toBe(false)
})
