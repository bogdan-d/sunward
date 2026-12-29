import { expect, test } from 'bun:test'
import { saveBlock } from '../src/sim/flight-save.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function flight() {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'earth')
  ship.setArcade(true)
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
  expect(g.stats.dealt).toBe(13)
  const time = g.stats.seconds
  fly(ship, 7)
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
  expect(g.stats.weapons.Phasers.fired).toBe(fired)
  fly(ship, 18)
  expect(g.result).toBe('Shields down')
  expect(g.survival?.wave).toBe(2)
  expect(g.stats.received).toBe(130)
  expect(ship.systems.shield).toBe(1)
  expect(ship.systems.hull).toBe(1)
  g.toggleDrill('survival')
  expect(g.guard).toBe(100)
  expect(g.stats.received).toBe(0)
  expect(g.survival?.wave).toBe(1)
  expect(g.survival?.kills).toBe(0)
})

test('ending survival during recovery cancels the next wave', () => {
  const ship = flight(), g = ship.weapons
  clearWave(ship)
  g.toggleDrill('survival')
  g.toggleDrill()
  fly(ship, 8)
  expect(g.survival).toBeUndefined()
  expect(g.fighters).toHaveLength(0)
  expect(g.drones).toHaveLength(3)
  expect(g.stats.seconds).toBe(0)
})
