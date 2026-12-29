import { expect, test } from 'bun:test'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function flight() {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'earth')
  ship.setArcade(true)
  return ship
}

function fly(ship: Ship, seconds: number, headset = false) {
  for (let i = 0; i < Math.round(seconds * 20); i++) ship.step(0.05, headset)
}

test('a local countdown holds for the wrist menu and retries without changing the regular drill', () => {
  const ship = flight(), g = ship.weapons, start = ship.position.clone()
  ship.rate = 100
  ship.flyBattle({ site: 'Here', start: 'Countdown', waves: [{ opponents: 3, difficulty: 'Veteran' }] })
  expect(ship.position.equals(start)).toBe(true)
  expect(g.countdown).toBe(3)
  ship.wristMenu = true
  fly(ship, 4, true)
  ship.wristMenu = false
  g.fire(true)
  fly(ship, 2.95)
  g.fire(false)
  expect(g.stats.seconds).toBe(0)
  expect(g.remaining).toBe(3)
  fly(ship, 18)
  expect(g.stats.weapons.Phasers.fired).toBe(0)
  expect(g.result).toBe('Shields down')
  g.toggleDrill('fighter')
  expect(g.guard).toBe(100)
  expect(g.countdown).toBe(3)
  expect(g.fighters.map(f => f.difficulty)).toEqual(['Veteran', 'Veteran', 'Veteran'])
  expect(ship.rate).toBe(100)
  g.safe()
  g.toggleDrill('fighter')
  expect(g.remaining).toBe(1)
  expect(g.fighter?.difficulty).toBe('Standard')
  expect(g.countdown).toBe(0)
})

test('a lunar drone battle arms on arrival, retries in orbit and respects jump restrictions', () => {
  const ship = flight(), g = ship.weapons, home = ship.target
  const battle = { site: 'Lunar orbit', start: 'Countdown', waves: [{ opponents: 'Drones', difficulty: 'Cadet' }] } as const
  g.select('Photon torpedoes')
  ship.rockets = true
  ship.flyBattle(battle)
  expect(ship.target).toBe(home)
  expect(g.drill).toBe(false)
  ship.rockets = false
  ship.flyBattle(battle)
  fly(ship, 1.95)
  expect(g.selected).toBeNull()
  fly(ship, 0.05)
  expect(ship.host.body.id).toBe('moon')
  expect(ship.field).toBeNull()
  expect(g.selected).toBe('Photon torpedoes')
  expect(g.drones).toHaveLength(3)
  expect(g.countdown).toBe(3)
  fly(ship, 11)
  expect(g.guard).toBeLessThan(100)
  ship.flyBattle(battle)
  expect(ship.jumpTime).toBe(0)
  expect(g.countdown).toBe(3)
  expect(g.guard).toBe(100)
  expect(g.stats.received).toBe(0)
})

test('Vesta can hold fire for a single pilot shot, then retry with fresh cover', () => {
  const ship = flight(), g = ship.weapons
  ship.flyBattle({ site: 'Vesta', start: 'First shot', waves: [{ opponents: 1, difficulty: 'Cadet' }] })
  fly(ship, 10)
  expect(g.countdown).toBe(0)
  expect(g.stats.seconds).toBe(0)
  expect(g.remaining).toBe(1)
  expect(g.fighter?.difficulty).toBe('Cadet')
  const rock = g.obstruction?.rock
  expect(rock).toBeDefined()
  ship.faceTarget()
  fly(ship, 1)
  g.select('Photon torpedoes')
  g.fire(true)
  g.fire(false)
  fly(ship, 1)
  expect(rock!.radius).toBe(0)
  expect(g.stats.seconds).toBeCloseTo(1)
  fly(ship, 30)
  expect(g.result).toBe('Shields down')
  g.toggleDrill('fighter')
  expect(ship.jumpTime).toBe(0)
  expect(g.remaining).toBe(1)
  expect(g.countdown).toBe(0)
  expect(ship.field!.rocks[0]!.radius).toBeGreaterThan(0)
})

test('custom drone difficulty changes return fire without changing the normal drill', () => {
  const ship = flight(), g = ship.weapons
  for (const difficulty of ['Cadet', 'Veteran'] as const) {
    ship.flyBattle({ site: 'Here', start: 'Countdown', waves: [{ opponents: 'Drones', difficulty }] })
    fly(ship, 5)
    expect(g.bolts.some(b => b.kind === 'Return fire')).toBe(difficulty === 'Veteran')
  }
  g.safe()
  g.toggleDrill()
  g.fire(true)
  g.fire(false)
  fly(ship, 1.6)
  expect(g.bolts).toHaveLength(0)
  fly(ship, 0.4)
  expect(g.bolts).toHaveLength(1)
})

test('drones strafe around the Vesta rocks without passing through them', () => {
  const ship = flight()
  ship.flyBattle({ site: 'Vesta', start: 'Countdown', waves: [{ opponents: 'Drones', difficulty: 'Standard' }] })
  fly(ship, 2)
  let gap = Infinity
  for (let i = 0; i < 400; i++) {
    ship.step(0.05)
    for (const d of ship.weapons.drones) {
      const at = d.at.clone().add(ship.position).sub(ship.host.position)
      for (const rock of ship.field!.rocks) if (rock.radius) gap = Math.min(gap, at.distanceTo(rock.at) - d.radius - rock.radius)
    }
  }
  expect(gap).toBeGreaterThanOrEqual(0)
  expect(ship.weapons.guard).toBeLessThan(100)
})

// Keep aiming and hit detection real, but let a single phaser hit finish each opponent.
function clearWave(ship: Ship) {
  const g = ship.weapons
  for (const enemy of g.enemies) { enemy.shield = 0; enemy.hull = 1 }
  for (let i = 0; i < 180 && g.remaining; i++) {
    if (!g.pinned) g.togglePin()
    ship.faceTarget()
    g.fire(!!g.lock)
    ship.step(1 / 60)
  }
  g.fire(false)
  expect(g.remaining).toBe(0)
}

test('a mixed custom run changes opponents and repairs between waves without awarding survival records', () => {
  const ship = flight(), g = ship.weapons
  const scores: number[] = []
  g.onSurvivalEnd = run => scores.push(run.score)
  ship.flyBattle({ site: 'Here', start: 'First shot', waves: [
    { opponents: 1, difficulty: 'Cadet' },
    { opponents: 'Drones', difficulty: 'Standard', repair: 15 },
    { opponents: 2, difficulty: 'Veteran', repair: 0 },
  ] })
  expect(g.waitingForShot).toBe(true)
  g.guard = 50
  clearWave(ship)
  expect(g.survival?.kills).toBe(1)
  fly(ship, 2)
  expect(g.guard).toBe(56)
  ship.flightMenu = true
  fly(ship, 6)
  expect(g.guard).toBe(56)
  ship.flightMenu = false
  fly(ship, 3)
  expect(g.guard).toBe(65)
  expect(g.drones).toHaveLength(3)
  expect(g.fighters).toHaveLength(0)
  expect(g.waitingForShot).toBe(false)
  clearWave(ship)
  expect(g.survival?.kills).toBe(4)
  fly(ship, 5)
  expect(g.guard).toBe(65)
  expect(g.drones).toHaveLength(0)
  expect(g.fighters.map(f => f.difficulty)).toEqual(['Veteran', 'Veteran'])
  clearWave(ship)
  expect(g.result).toBe('Survived')
  expect(g.survival?.kills).toBe(6)
  expect(g.survival?.score).toBeGreaterThan(0)
  expect(scores).toEqual([])
  g.toggleDrill('survival')
  expect(g.survival?.progress).toBe('Wave 1/3')
  expect(g.survival?.score).toBe(0)
  expect(g.waitingForShot).toBe(true)
  expect(g.remaining).toBe(1)
  expect(g.guard).toBe(100)
})
