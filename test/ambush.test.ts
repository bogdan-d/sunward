import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { contact } from '../src/sim/cover.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function flight() {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'moon')
  ship.setArcade(true)
  return ship
}

function fly(ship: Ship, seconds: number, headset = false) {
  for (let i = 0; i < Math.round(seconds * 20); i++) ship.step(0.05, headset)
}

function cover(ship: Ship) {
  const field = ship.field!, from = new Vector3().subVectors(ship.position, field.host.position)
  return ship.weapons.fighters.map(f => field.rocks.find(r =>
    r.radius && contact(from.clone().sub(r.at), f.at, r.radius) < 1))
}

test('ambush arrives behind separate cover, warns in real time and attacks without a first shot', () => {
  const ship = flight(), g = ship.weapons
  ship.rate = 100
  g.fighterCount = 3
  g.select('Photon torpedoes')
  ship.flyAmbush()
  fly(ship, 1.95)
  expect(g.selected).toBeNull()
  expect(g.drill).toBe(false)
  fly(ship, 0.05)
  expect(ship.host.body.id).toBe('vesta')
  expect(ship.rate).toBe(100)
  expect(g.selected).toBe('Photon torpedoes')
  expect(g.remaining).toBe(2)
  expect(g.countdown).toBe(3)
  g.fire(true)
  fly(ship, 2.9)
  g.fire(false)
  const screens = cover(ship)
  expect(screens.every(Boolean)).toBe(true)
  expect(new Set(screens).size).toBe(2)
  expect(g.obstruction?.rock).toBe(screens[0]!)
  expect(g.stats.seconds).toBe(0)
  expect(g.bolts).toHaveLength(0)
  ship.wristMenu = true
  fly(ship, 4, true)
  expect(g.countdown).toBeCloseTo(0.1)
  ship.wristMenu = false
  fly(ship, 1)
  expect(cover(ship).some(Boolean)).toBe(false)
  expect(g.stats.weapons['Photon torpedoes'].fired).toBe(0)
  ship.flightMenu = true
  fly(ship, 5)
  expect(g.guard).toBe(100)
  ship.flightMenu = false
  fly(ship, 16)
  expect(g.result).toBe('Shields down')
  g.toggleDrill('fighter')
  expect(ship.jumpTime).toBe(0)
  expect(g.guard).toBe(100)
  expect(g.countdown).toBe(3)
  expect(g.fighterCount).toBe(3)
  expect(g.stats.received).toBe(0)
  expect(ship.rate).toBe(100)
  g.safe()
  expect(ship.field).toBeNull()
  expect(ship.host.body.id).toBe('vesta')
})

test('an ambush collision consumes cover and practice guard, sparing the simulated ship', () => {
  const ship = flight(), g = ship.weapons
  ship.systems.mode(true)
  ship.flyAmbush()
  fly(ship, 5)
  const rock = cover(ship)[0]!
  const direction = rock.at.clone().add(ship.host.position).sub(ship.position)
  ship.thrust.copy(direction.normalize().applyQuaternion(ship.attitude.clone().invert()))
  ship.boost = true
  for (let i = 0; i < 60 && rock.radius; i++) ship.step(0.05)
  expect(rock.radius).toBe(0)
  expect(g.guard).toBe(85)
  expect(g.stats.received).toBe(15)
  expect(ship.systems.shield).toBe(1)
  expect(ship.systems.hull).toBe(1)
  ship.flyAmbush()
  expect(cover(ship)[0]?.radius).toBeGreaterThan(0)
  expect(ship.thrust.lengthSq()).toBe(0)
  ship.flyField()
  expect(g.drill).toBe(false)
  expect(ship.field).toBeNull()
})

// Keep real firing and cover tests, shortening only the time to destroy a fighter.
function clearWave(ship: Ship) {
  const g = ship.weapons
  for (const f of g.fighters) { f.shield = 0; f.hull = 2 }
  g.select('Phasers')
  for (let i = 0; i < 300 && g.remaining; i++) {
    if (!g.pinned) g.togglePin()
    ship.faceTarget()
    g.fire(!!g.lock)
    ship.step(1 / 60)
  }
  g.fire(false)
  expect(g.remaining).toBe(0)
}

test('Vesta carries broken cover and guard through three waves and scores a single run', () => {
  const ship = flight(), g = ship.weapons, scores: number[] = []
  g.onSurvivalEnd = run => scores.push(run.score)
  g.survivalMode = 'Endless'
  g.difficulty = 'Veteran'
  ship.flyAmbush(3)
  fly(ship, 2)
  const run = g.survival!, screen = cover(ship)[0]!
  expect(run.mode).toBe('Vesta')
  expect(run.current.difficulty).toBe('Cadet')
  g.select('Photon torpedoes')
  ship.faceTarget()
  fly(ship, 3)
  g.fire(true)
  g.fire(false)
  fly(ship, 0.6)
  expect(screen.radius).toBe(0)
  g.guard = 60
  clearWave(ship)
  expect(run.cleanPoints).toBe(50)
  const elapsed = g.stats.seconds
  fly(ship, 5)
  expect(g.stats.seconds).toBe(elapsed)
  expect(g.guard).toBe(90)
  expect(g.remaining).toBe(2)
  expect(run.current.difficulty).toBe('Standard')
  expect(cover(ship).every(Boolean)).toBe(true)
  expect(ship.field!.rocks).toContain(screen)
  expect(screen.radius).toBe(0)
  clearWave(ship)
  fly(ship, 5)
  expect(g.guard).toBe(100)
  expect(run.current.difficulty).toBe('Veteran')
  expect(g.remaining).toBe(3)
  expect(scores).toHaveLength(0)
  clearWave(ship)
  fly(ship, 6)
  expect(g.result).toBe('Survived')
  expect(run.kills).toBe(7)
  expect(scores).toEqual([1100 + 450 + 250 + 150 + run.accuracyPoints])
  g.toggleDrill('survival')
  expect(g.survival?.mode).toBe('Vesta')
  expect(g.survival?.score).toBe(0)
  expect(cover(ship)[0]?.radius).toBeGreaterThan(0)
  g.safe()
  expect(g.survivalMode).toBe('Endless')
  expect(g.difficulty).toBe('Veteran')
  expect(scores).toHaveLength(1)
})

test('a fatal rock strike during repairs ends the run without reviving the pilot', () => {
  const ship = flight(), g = ship.weapons, scores: number[] = []
  g.onSurvivalEnd = run => scores.push(run.score)
  ship.flyAmbush(3)
  fly(ship, 5)
  clearWave(ship)
  ship.systems.mode(true)
  const rock = ship.field!.rocks[0]!
  ship.thrust.copy(rock.at).add(ship.host.position).sub(ship.position).normalize().applyQuaternion(ship.attitude.clone().invert())
  ship.boost = true
  g.guard = 1
  fly(ship, 7)
  expect(rock.radius).toBe(0)
  expect(g.result).toBe('Shields down')
  expect(g.survival?.wave).toBe(1)
  expect(g.survival?.recovery).toBe(0)
  expect(scores).toEqual([g.survival!.score])
})
