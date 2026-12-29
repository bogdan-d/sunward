import { expect, test } from 'bun:test'
import { saveBlock } from '../src/sim/flight-save.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function flight() {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'earth')
  ship.setArcade(true)
  return ship
}

function fly(ship: Ship, seconds: number, fps = 60) {
  for (let i = 0; i < Math.round(seconds * fps); i++) ship.step(1 / fps)
}

test('drill follows the starting orbit at 100×, waits for the pilot, and uses a separate practice shield', () => {
  const ship = flight(), control = flight(), guns = ship.weapons
  ship.rate = control.rate = 100
  guns.toggleDrill()
  fly(ship, 6, 20)
  expect(guns.guard).toBe(100)
  expect(guns.bolts).toHaveLength(0)
  expect(guns.lock).toBe(guns.drones[0]!)
  guns.fire(true)
  guns.fire(false)
  fly(ship, 18, 20)
  fly(control, 24, 20)
  expect(guns.result).toBe('Shields down')
  expect(ship.systems.shield).toBe(1)
  expect(ship.systems.hull).toBe(1)
  expect(ship.rate).toBe(100)
  expect(ship.position.distanceTo(control.position)).toBeLessThan(1e-6)
  guns.toggleDrill()
  expect(guns.guard).toBe(100)
  expect(guns.remaining).toBe(3)
  expect(guns.bolts).toHaveLength(0)
})

test('phasers strip shields, then a guided torpedo follows its target after the pilot turns away', () => {
  const ship = flight(), guns = ship.weapons
  guns.toggleDrill()
  const lead = guns.drones[0]!
  guns.fire(true)
  fly(ship, 0.5)
  expect(lead.shield).toBe(0)
  expect(lead.hull).toBeGreaterThan(90)
  guns.fire(false)
  guns.select('Photon torpedoes')
  guns.fire(true)
  guns.fire(false)
  ship.step(0.01)
  ship.steer(0, 0.7)
  fly(ship, 0.2)
  expect(guns.lock).toBeUndefined()
  expect(lead.hull).toBeGreaterThan(0)
  guns.select('Burst lasers')
  guns.select('Photon torpedoes')
  guns.fire(true)
  fly(ship, 0.5)
  expect(guns.launches).toBe(1)
  expect(lead.hull).toBe(0)
  expect(guns.remaining).toBe(2)
})

test('a short tap fires exactly three swept shots even when a bolt crosses a whole drone in one frame', () => {
  for (const fps of [10, 72]) {
    const ship = flight(), guns = ship.weapons
    guns.select('Burst lasers')
    guns.toggleDrill()
    guns.fire(true)
    guns.fire(false)
    fly(ship, 1, fps)
    expect(guns.lasers).toBe(3)
    expect(guns.drones[0]!.shield).toBe(6)
    expect(guns.bolts).toHaveLength(0)
  }
})

test('the pilot can dodge an inbound shot and face a drone without changing navigation target', () => {
  const ship = flight(), guns = ship.weapons, destination = ship.target
  guns.toggleDrill()
  guns.fire(true)
  guns.fire(false)
  fly(ship, 2)
  expect(guns.bolts.some(b => b.kind === 'Return fire')).toBe(true)
  ship.thrust.x = 1
  fly(ship, 0.5)
  ship.thrust.x = 0
  ship.faceTarget()
  fly(ship, 0.8)
  expect(guns.guard).toBe(100)
  expect(guns.lock).toBeDefined()
  expect(ship.target).toBe(destination)
})

test('pause releases the trigger, changing weapons cannot bypass cooling, and jumping clears combat', () => {
  const ship = flight(), guns = ship.weapons
  guns.toggleDrill()
  guns.fire(true)
  fly(ship, 3.6)
  expect(guns.hot).toBe(true)
  guns.select('Burst lasers')
  guns.fire(true)
  fly(ship, 0.3)
  expect(guns.lasers).toBe(0)
  ship.paused = true
  const heat = guns.heat
  fly(ship, 1)
  expect(guns.heat).toBe(heat)
  ship.paused = false
  fly(ship, 3)
  expect(guns.hot).toBe(false)
  expect(guns.lasers).toBe(0)
  guns.fire(true)
  fly(ship, 0.05)
  ship.jump()
  expect(guns.drill).toBe(false)
  expect(guns.selected).toBeNull()
  expect(guns.bolts).toHaveLength(0)
  fly(ship, 2.5)
  expect(guns.lasers).toBe(1)
})

test('Kestrel holds fire across the mothership and can turn to engage the deployed drones', () => {
  const ship = flight(), guns = ship.weapons
  ship.launch()
  guns.toggleDrill()
  guns.fire(true)
  fly(ship, 0.25)
  expect(guns.blockedBy).toBe('Asteria')
  expect(guns.heat).toBe(0)
  ship.faceTarget()
  fly(ship, 1)
  expect(guns.beaming).toBe(true)
  expect(guns.lock?.hull).toBeLessThan(100)
  expect(ship.carrier.hull).toBe(1)
})

test('the Vesta field loses only the intercepted rock and the real Vesta is unchanged', () => {
  const ship = flight(), guns = ship.weapons
  ship.flyField()
  fly(ship, 2.2)
  const field = ship.field!, radius = field.host.body.radius
  const active = field.rocks.filter(r => r.radius).length
  guns.select('Phasers')
  guns.fire(true)
  fly(ship, 0.1)
  const rock = guns.lock!
  expect(rock.hull).toBePositive()
  fly(ship, 2.1)
  expect(rock.radius).toBe(0)
  expect(field.rocks.filter(r => r.radius)).toHaveLength(active - 1)
  expect(field.host.body.radius).toBe(radius)
})

test('a duel replaces the drones and preserves navigation, time rate and ship health on defeat', () => {
  const ship = flight(), guns = ship.weapons, destination = ship.target
  ship.rate = 100
  guns.toggleDrill()
  guns.select('Photon torpedoes')
  guns.fire(true)
  fly(ship, 0.1)
  guns.toggleDrill('fighter')
  fly(ship, 4)
  expect(guns.drones).toHaveLength(0)
  expect(guns.bolts).toHaveLength(0)
  expect(guns.lock).toBe(guns.fighter!)
  expect(guns.guard).toBe(100)
  expect(saveBlock(ship)).toBeTruthy()
  guns.fire(true)
  guns.fire(false)
  fly(ship, 30, 20)
  expect(guns.result).toBe('Shields down')
  expect(ship.target).toBe(destination)
  expect(ship.rate).toBe(100)
  expect(ship.systems.hull).toBe(1)
  expect(ship.systems.shield).toBe(1)
  guns.toggleDrill('fighter')
  expect(guns.guard).toBe(100)
  expect(guns.result).toBe('')
  guns.safe()
  expect(saveBlock(ship)).toBe('')
  expect(guns.bearing).toBeUndefined()
})

test('a pilot tracking Shrike can destroy it and clear incoming fire', () => {
  const ship = flight(), guns = ship.weapons
  guns.toggleDrill('fighter')
  guns.fire(true)
  for (let frame = 0; frame < 60 * 15 && !guns.result; frame++) {
    if (frame % 20 === 0) ship.faceTarget()
    if (!guns.fighter!.shield) guns.select('Photon torpedoes')
    ship.step(1 / 60)
  }
  expect(guns.result).toBe('Duel won')
  expect(guns.explosions).toBe(1)
  expect(guns.bolts).toHaveLength(0)
  expect(guns.target).toBeUndefined()
  expect(guns.beaming).toBe(false)
})
