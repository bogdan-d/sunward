import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { Field } from '../src/sim/field.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function flight(home: 'moon' | 'phobos' = 'moon') {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, home)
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

// Cross the pilot's orbit in one 100 ms frame at 100×, centred on the bow.
function crossing(ship: Ship, range: number, speed: number) {
  const swarm = ship.field = new Field(ship.host, ship.position, ship.velocity, ship.world.ut)
  for (const r of swarm.rocks) r.radius = 0
  const moving = swarm.rocks[0]!
  moving.radius = 0.25
  moving.hull = 40
  moving.x.subVectors(ship.position, ship.host.position).add(new Vector3(-5 * speed, 0, -range))
  moving.y.subVectors(ship.velocity, ship.world.motion(ship.host.body.id))
  moving.y.x += speed
  moving.rate = moving.y.length() / moving.x.length()
  moving.y.setLength(moving.x.length())
  ship.rate = 100
  return moving
}

test('a rock crossing a burst between frames intercepts the bolt at 100×', () => {
  const { ship, guns, rock } = field()
  rock.radius = 0
  guns.select('Burst lasers')
  guns.fire(true)
  guns.fire(false)
  ship.step(0.01)
  const moving = crossing(ship, 1.8, 0.13)
  ship.step(0.1)
  expect(moving.at.x + ship.host.position.x - ship.position.x).toBeGreaterThan(0.6)
  expect(moving.hull).toBe(10)
  expect(guns.stats.dealt).toBe(0)
})

test('a fast crossing cannot tunnel through a fighter or carry it out of combat', () => {
  const { ship, guns, rock } = field()
  rock.radius = 0
  guns.toggleDrill('fighter')
  guns.fire(true)
  guns.fire(false)
  ship.step(0.01)
  const fighter = guns.fighter!, moving = crossing(ship, 3.4, 0.2)
  const start = fighter.at.clone().sub(moving.x).sub(ship.host.position).add(ship.position)
  ship.step(0.1)
  const path = fighter.at.clone().sub(moving.at).sub(ship.host.position).add(ship.position).sub(start)
  const closest = Math.max(0, Math.min(1, -start.dot(path) / path.lengthSq()))
  expect(start.addScaledVector(path, closest).length()).toBeGreaterThan(fighter.radius + moving.radius)
  let farthest = 0
  for (let i = 0; i < 50; i++) {
    ship.step(0.1)
    farthest = Math.max(farthest, fighter.at.length())
  }
  expect(farthest).toBeLessThan(12)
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

test('Phobos cuts off a firing solution and intercepts fire in either direction', () => {
  const ship = flight('phobos'), guns = ship.weapons, moon = ship.host
  ship.attitude.identity()
  ship.position.copy(moon.position)
  ship.position.z += moon.body.radius + 9
  guns.fighterCount = 2
  guns.toggleDrill('fighter')
  const fighter = guns.fighters[0]!
  fighter.at.set(0, 0, -2 * (moon.body.radius + 9))
  guns.togglePin()
  ship.step(0.01)
  expect(guns.lock).toBeUndefined()
  expect(guns.status).toBe('Covered')
  expect(guns.obstruction?.name).toBe('Phobos')
  guns.fire(true)
  const farSide = new Vector3(0, 0, -2 * moon.body.radius - 9.01)
  guns.bolts.push({ kind: 'Enemy torpedo', at: farSide, velocity: new Vector3(0, 0, 4), life: 4 })
  ship.step(0.01)
  expect(guns.beam.length()).toBeCloseTo(9, 1)
  expect(guns.bolts).toHaveLength(0)
  expect(guns.stats.dealt).toBe(0)
  expect(guns.threat).toBeUndefined()
  guns.fire(false)
  let gap = Infinity
  const centre = new Vector3()
  for (let i = 0; i < 120 && guns.obstruction; i++) {
    ship.step(0.1)
    centre.subVectors(moon.position, ship.position)
    gap = Math.min(gap, centre.distanceTo(fighter.at) - moon.body.radius - fighter.radius)
  }
  expect(gap).toBePositive()
  expect(guns.obstruction).toBeUndefined()
  expect(guns.pinned).toBe(fighter)
  ship.position.z -= 2
  ship.step(0.01)
  expect(guns.drill).toBe(false)
})

test('a wing clears occupied starting positions and attacks from around the rock', () => {
  const { ship, guns, rock } = field()
  rock.x.z -= 1.9
  rock.radius = 1.5
  rock.hull = 160
  guns.fighterCount = 3
  guns.toggleDrill('fighter')
  ship.step(1 / 72, true)
  const centre = new Vector3()
  let gap = Infinity
  guns.fire(true)
  guns.fire(false)
  for (let i = 0; i < 72 * 6; i++) {
    centre.subVectors(ship.field!.host.position, ship.position).add(rock.at)
    for (const f of guns.fighters) gap = Math.min(gap, f.at.distanceTo(centre) - f.radius - rock.radius)
    ship.step(1 / 72, true)
  }
  expect(gap).toBePositive()
  expect(guns.guard).toBeLessThan(100)
})

test('a wounded Shrike takes cover, recharges behind it and flanks before firing again', () => {
  const { ship, guns, rock } = field()
  rock.x.subVectors(ship.position, ship.field!.host.position).add(new Vector3(1.7, 0.1, -3.3))
  rock.radius = 0.77
  guns.toggleDrill('fighter')
  const fighter = guns.fighter!
  fighter.shield = 5
  guns.fire(true)
  guns.fire(false)
  let hidden = false, flanked = false, fired = false
  const shots = new Set<typeof guns.bolts[number]>()
  for (let i = 0; i < 180; i++) {
    const screened = guns.obstruction?.rock === rock
    ship.step(0.05)
    if (screened && fighter.tactic === 'Recharging') hidden = true
    if (hidden && fighter.tactic === 'Flanking') flanked = true
    for (const b of guns.bolts) if (!shots.has(b)) {
      shots.add(b)
      expect(screened).toBe(false)
      if (flanked) fired = true
    }
  }
  expect(fighter.shield).toBeGreaterThan(50)
  expect(fired).toBe(true)
})

test('fighters share the pilot’s orbit even in the moving Vesta field at 100×', () => {
  const ship = flight(), guns = ship.weapons
  ship.flyField()
  for (let i = 0; i < 150; i++) ship.step(1 / 60)
  ship.rate = 100
  guns.fighterCount = 3
  guns.toggleDrill('fighter')
  guns.fire(true)
  guns.fire(false)
  for (let i = 0; i < 360; i++) ship.step(1 / 72, true)
  expect(guns.fighters).toHaveLength(3)
  expect(guns.fighters.every(f => f.at.length() < 7)).toBe(true)
  expect(guns.guard).toBeLessThan(100)
  expect(ship.rate).toBe(100)
})
