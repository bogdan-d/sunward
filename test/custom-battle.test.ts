import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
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

function incoming(ship: Ship, direction = new Vector3(0, 0, -1), kind: 'Enemy torpedo' | 'Return fire' = 'Enemy torpedo') {
  const at = direction.normalize().applyQuaternion(ship.attitude)
  ship.weapons.bolts.push({ kind, at, velocity: at.clone().negate(), life: 2 })
}

test('turning before contact exposes a different shield, which recharges on its own combat clock', () => {
  const ship = flight(), g = ship.weapons
  ship.rate = 100
  ship.flyBattle({ site: 'Here', start: 'First shot', defenses: 'Tactical', waves: [{ opponents: 1, difficulty: 'Cadet' }] })
  const shields = g.shields!
  incoming(ship)
  fly(ship, 0.3)
  expect(g.warning.z).toBeCloseTo(-1)
  ship.steer(0, Math.PI / 2)
  fly(ship, 0.5)
  expect(shields.struck).toBe('Starboard')
  ship.steer(0, -Math.PI / 2)
  fly(ship, 0.1)
  expect(g.warning.x).toBeCloseTo(1)
  fly(ship, 2)
  incoming(ship, new Vector3(-1, 4, 0))
  incoming(ship, new Vector3(0, -1, 1))
  fly(ship, 1)
  ship.wristMenu = true
  fly(ship, 10, true)
  expect(shields.charge).toEqual({ Fore: 40, Starboard: 20, Aft: 20, Port: 20 })
  ship.wristMenu = false
  fly(ship, 1.95)
  expect(shields.charge).toEqual({ Fore: 40, Starboard: 24, Aft: 20, Port: 20 })
  expect(g.guard).toBe(100)
  expect(g.stats.received).toBe(60)
  fly(ship, 16)
  expect(shields.charge).toEqual({ Fore: 40, Starboard: 40, Aft: 40, Port: 40 })
})

test('only overflow hits the practice hull, defeat caps damage and retry restores all defenses', () => {
  const ship = flight(), g = ship.weapons
  ship.systems.mode(true)
  ship.flyBattle({ site: 'Here', start: 'First shot', defenses: 'Tactical', waves: [{ opponents: 'Drones', difficulty: 'Cadet' }] })
  incoming(ship, undefined, 'Return fire')
  incoming(ship, undefined, 'Return fire')
  incoming(ship)
  fly(ship, 0.8)
  expect(g.shields?.breached).toBe(true)
  expect(g.shields?.charge.Fore).toBe(0)
  expect(g.guard).toBe(96)
  for (let i = 0; i < 5; i++) incoming(ship)
  fly(ship, 8)
  expect(g.result).toBe('Hull destroyed')
  expect(g.stats.received).toBe(140)
  expect(g.shields?.charge.Fore).toBe(0)
  expect(ship.systems.shield).toBe(1)
  expect(ship.systems.hull).toBe(1)
  g.toggleDrill()
  expect(g.guard).toBe(100)
  expect(g.shields?.charge.Fore).toBe(40)
  expect(g.stats.received).toBe(0)
  g.safe()
  g.toggleDrill()
  expect(g.shields).toBeUndefined()
})

test('a simultaneous shield hit cannot mask the direction of a hull breach', () => {
  const ship = flight(), g = ship.weapons
  ship.flyBattle({ site: 'Here', start: 'First shot', defenses: 'Tactical', waves: [{ opponents: 1, difficulty: 'Cadet' }] })
  incoming(ship, new Vector3(-1, 0, 0))
  for (let i = 0; i < 3; i++) incoming(ship, new Vector3(1, 0, 0))
  fly(ship, 0.8)
  expect(g.shields?.charge.Port).toBe(20)
  expect(g.guard).toBe(80)
  expect(g.shields?.struck).toBe('Starboard')
  expect(g.shieldHit).toBe(false)
  expect(g.warning.x).toBeCloseTo(1)
})

test('balancing conserves charge, respects the hit delay and cooldown, and leaves hull damage intact', () => {
  const ship = flight(), g = ship.weapons
  ship.flyBattle({ site: 'Here', start: 'First shot', defenses: 'Tactical', waves: [{ opponents: 1, difficulty: 'Cadet' }] })
  const shields = g.shields!
  fly(ship, 8)
  for (let i = 0; i < 3; i++) incoming(ship)
  fly(ship, 0.8)
  g.balanceShields()
  expect(shields.charge).toEqual({ Fore: 30, Starboard: 30, Aft: 30, Port: 30 })
  // Idle time at full strength cannot turn into instant charge after donating.
  fly(ship, 0.3)
  expect(shields.charge).toEqual({ Fore: 30, Starboard: 31, Aft: 31, Port: 31 })
  incoming(ship, new Vector3(-1, 0, 0))
  fly(ship, 0.8)
  const before = { ...shields.charge }
  ship.flightMenu = true
  fly(ship, 8)
  g.balanceShields()
  expect(shields.charge).toEqual(before)
  ship.flightMenu = false
  fly(ship, 5.2)
  const total = () => Object.values(shields.charge).reduce((a, b) => a + b, 0)
  const stored = total()
  expect(stored % 4).not.toBe(0)
  expect(shields.even).toBe(false)
  g.balanceShields()
  expect(shields.even).toBe(true)
  expect(total()).toBe(stored)
  expect(g.guard).toBe(80)
  expect(g.waitingForShot).toBe(true)
})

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

test('Tactical waves score the surviving hull before repairs and carry depleted shields across waves', () => {
  const ship = flight(), g = ship.weapons
  ship.flyBattle({ site: 'Here', start: 'First shot', defenses: 'Tactical', waves: [
    { opponents: 1, difficulty: 'Cadet' },
    { opponents: 'Drones', difficulty: 'Standard', repair: 15 },
  ] })
  for (let i = 0; i < 3; i++) incoming(ship)
  fly(ship, 0.8)
  clearWave(ship)
  expect(g.survival?.guardPoints).toBe(80)
  fly(ship, 5)
  expect(g.survival?.wave).toBe(2)
  expect(g.guard).toBe(95)
  expect(g.shields!.charge.Fore).toBeGreaterThan(0)
  expect(g.shields!.charge.Fore).toBeLessThan(40)
  expect(g.shields!.charge.Aft).toBe(40)
})

test('a collision with Vesta cover drains the shield facing the rock', () => {
  const ship = flight(), g = ship.weapons
  ship.flyBattle({ site: 'Vesta', start: 'First shot', defenses: 'Tactical', waves: [{ opponents: 1, difficulty: 'Cadet' }] })
  fly(ship, 2)
  const rock = ship.field!.rocks[2]!
  ship.thrust.copy(rock.at).add(ship.host.position).sub(ship.position).normalize().applyQuaternion(ship.attitude.clone().invert())
  ship.boost = true
  for (let i = 0; i < 60 && rock.radius; i++) ship.step(0.05)
  expect(rock.radius).toBe(0)
  expect(g.rockHit).toBe(true)
  expect(g.shields?.charge.Starboard).toBe(25)
  expect(g.guard).toBe(100)
})
