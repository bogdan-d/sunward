import { expect, test } from 'bun:test'
import { saveBlock } from '../src/sim/flight-save.ts'
import { Ship } from '../src/sim/ship.ts'
import type { SurvivalMode } from '../src/sim/survival.ts'
import { World } from '../src/sim/world.ts'

function flight(mode: SurvivalMode = '5 waves') {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'earth')
  ship.setArcade(true)
  ship.weapons.survivalMode = mode
  ship.weapons.toggleDrill('survival')
  return ship
}

function fly(ship: Ship, seconds: number, fps = 60) {
  for (let i = 0; i < Math.round(seconds * fps); i++) ship.step(1 / fps)
}

// Keep real firing, targeting and breakup behaviour but shorten the fight to one hit per ship.
function clearWave(ship: Ship) {
  const guns = ship.weapons
  for (const f of guns.fighters) { f.shield = 0; f.hull = 1 }
  for (let i = 0; i < 180 && guns.remaining; i++) {
    if (i % 6 === 0) ship.faceTarget()
    if (guns.lock) guns.fire(true)
    ship.step(1 / 60)
    guns.fire(false)
  }
  expect(guns.remaining).toBe(0)
}

test('survival runs all five waves, keeps totals and leaves practice settings alone', () => {
  const ship = flight(), g = ship.weapons, target = ship.target
  const scores: number[] = []
  g.onSurvivalEnd = run => scores.push(run.score)
  ship.rate = 100
  fly(ship, 8, 20)
  expect(g.stats.seconds).toBe(0)
  expect(g.guard).toBe(100)
  for (const [i, level] of ['Cadet', 'Cadet', 'Standard', 'Standard', 'Veteran'].entries()) {
    if (i) {
      expect(g.result).toBe('')
      expect(g.bolts).toHaveLength(0)
      expect(g.target).toBeUndefined()
      expect(g.tracking).toBe(false)
      expect(saveBlock(ship)).toBeTruthy()
      const time = g.stats.seconds
      fly(ship, 4.9, 20)
      expect(g.stats.seconds).toBe(time)
      expect(g.remaining).toBe(0)
      fly(ship, 0.1, 20)
    }
    expect(g.survival?.wave).toBe(i + 1)
    expect(g.remaining).toBe([2, 3, 2, 3, 3][i]!)
    expect(g.fighters.every(f => f.difficulty === level)).toBe(true)
    clearWave(ship)
  }
  expect(g.result).toBe('Survived')
  expect(g.survival?.kills).toBe(13)
  expect(g.survival?.killPoints).toBe(1850)
  expect(g.stats.dealt).toBe(13)
  const time = g.stats.seconds
  fly(ship, 7)
  expect(scores).toEqual([g.survival!.score])
  expect(g.stats.seconds).toBe(time)
  expect(ship.target).toBe(target)
  expect(ship.rate).toBe(100)
  g.toggleDrill('fighter')
  expect(g.survival).toBeUndefined()
  expect(g.remaining).toBe(1)
  expect(g.fighter?.difficulty).toBe('Standard')
})

test('recovery pauses with flight, keeps damage and starts the next attack without another trigger press', () => {
  const ship = flight(), g = ship.weapons
  const scores: number[] = []
  g.onSurvivalEnd = run => scores.push(run.score)
  g.fire(true)
  g.fire(false)
  for (let i = 0; i < 600 && g.guard > 60; i++) ship.step(1 / 60)
  expect(g.guard).toBe(60)
  clearWave(ship)
  expect(g.warningSource).toBeUndefined()
  ship.faceTarget()
  expect(ship.arcade.facing).toBe(false)
  const fired = g.stats.weapons.Phasers.fired
  fly(ship, 2.2)
  expect(g.guard).toBe(72)
  ship.paused = true
  fly(ship, 8)
  expect(g.guard).toBe(72)
  ship.paused = false
  g.fire(true)
  g.fire(false)
  fly(ship, 2.9)
  expect(g.guard).toBe(90)
  expect(g.survival?.guardPoints).toBe(60)
  expect(g.survival?.streak).toBe(2)
  expect(scores).toHaveLength(0)
  expect(g.stats.weapons.Phasers.fired).toBe(fired)
  fly(ship, 18)
  expect(g.result).toBe('Shields down')
  expect(g.survival?.wave).toBe(2)
  expect(g.stats.received).toBe(130)
  expect(g.survival?.streak).toBe(0)
  expect(g.survival?.bestStreak).toBe(2)
  expect(g.survival?.streakPoints).toBe(25)
  expect(scores).toEqual([g.survival!.score])
  expect(ship.systems.shield).toBe(1)
  expect(ship.systems.hull).toBe(1)
  g.toggleDrill('survival')
  expect(g.guard).toBe(100)
  expect(g.stats.received).toBe(0)
  expect(g.survival?.wave).toBe(1)
  expect(g.survival?.kills).toBe(0)
  expect(g.survival?.score).toBe(0)
})

test('ending survival during recovery cancels the next wave', () => {
  const ship = flight(), g = ship.weapons
  g.onSurvivalEnd = () => { throw new Error('An abandoned run must not count toward records') }
  clearWave(ship)
  g.toggleDrill('survival')
  g.toggleDrill()
  fly(ship, 8)
  expect(g.survival).toBeUndefined()
  expect(g.fighters).toHaveLength(0)
  expect(g.drones).toHaveLength(3)
  expect(g.stats.seconds).toBe(0)
})

test('endless veterans attack faster and leave fewer repairs without increasing the wing size', () => {
  const ship = flight('Endless'), g = ship.weapons
  const run = g.survival!
  for (let wave = 1; wave <= 5; wave++) {
    clearWave(ship)
    expect(g.result).toBe('')
    fly(ship, 5, 20)
  }
  expect(run.wave).toBe(6)
  expect(run.kills).toBe(13)
  const firstReload = g.fighters[0]!.reload
  for (let i = 0; i < 10; i++) {
    expect(g.fighters).toHaveLength(3)
    expect(g.fighters.every(f => f.difficulty === 'Veteran')).toBe(true)
    clearWave(ship)
    g.guard = 50
    fly(ship, 5, 20)
    expect(g.guard).toBe(i < 3 ? 75 - 5 * i : 60)
  }
  expect(run.wave).toBe(16)
  expect(g.fighters[0]!.reload).toBeLessThan(firstReload)
  expect(g.fighters[0]!.reload).toBeGreaterThan(0)
  expect(run.bonus).toBe(100)
  fly(ship, 30)
  expect(g.result).toBe('Shields down')
  g.toggleDrill('survival')
  expect(g.survival?.mode).toBe('Endless')
  expect(g.survival?.score).toBe(0)
})

test('survival averages accuracy per weapon and caps the reward for waiting', () => {
  const { weapons: g } = flight(), run = g.survival!
  g.stats.seconds = 300
  expect(run.score).toBe(0)
  g.stats.weapons.Phasers = { fired: 8, hits: 4 }
  g.stats.weapons['Photon torpedoes'] = { fired: 1, hits: 1 }
  run.kill()
  run.kill()
  run.clear(60)
  // Two Cadets, a streak, remaining guard, 75% accuracy and a capped time bonus.
  expect(run.score).toBe(200 + 25 + 60 + 75 + 20)
})
