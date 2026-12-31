import { expect, test } from 'bun:test'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'
import { HATCH } from '../src/sim/spacewalk.ts'
import { hullDistance } from '../src/sim/plating.ts'

function atLock(simulation = false) {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'earth')
  ship.systems.mode(simulation)
  ship.changeSeat()
  const v = ship.interior!
  v.deck = 'Airlock'
  v.position.set(0, .32, 0)
  v.angles.set(0, 0, 0)
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(60 * seconds); i++) ship.step(1 / 60)
  }
  return { v, ship, run }
}

test('airlock interlocks the two hatches even when reversing either pressure cycle', () => {
  const { v, ship, run } = atLock()
  v.position.z = 2.2
  run(.5)
  v.use('Cycle out')
  expect(v.airlock.departing).toBeFalse()
  v.position.z = 1.4
  v.use('Cycle out')
  ship.changeSeat()
  expect(ship.interior).toBe(v)
  const cycle = (seconds: number) => {
    let ventedIntoShip = false, ventedOutside = false
    for (let i = 0; i < seconds * 60; i++) {
      run(1/60)
      if (v.door && v.airlock.pressure < 1) ventedIntoShip = true
      if (v.airlock.outer && v.airlock.pressure > 0) ventedOutside = true
    }
    expect(ventedIntoShip || ventedOutside).toBeFalse()
  }
  cycle(2)
  expect(v.airlock.pressure).toBeWithin(.4,.6)
  v.use('Cancel cycle')
  cycle(3)
  expect(v.airlock.sealed).toBeTrue()
  v.use('Cycle out')
  cycle(5)
  v.use('Cycle in')
  cycle(2)
  v.use('Cancel cycle')
  cycle(3)
  expect(v.airlock.outer).toBe(1)
  v.use('Cycle in')
  cycle(5)
  expect(v.seatBlocked).toBeFalse()
})

test('a change in flight safety at the threshold blocks exit until the pilot backs away', () => {
  const { v, ship, run } = atLock()
  v.use('Cycle out')
  run(5)
  v.position.z = HATCH + .2
  ship.assist = 'hold'
  v.move.z = -1
  run(1)
  expect(v.eva).toBeFalse()
  expect(v.airlock.outer).toBe(1)
  v.move.z = 1
  run(5)
  expect(v.airlock.sealed).toBeTrue()
})

test('lateral thrust inside the collar stops at the frame without pushing the suit out', () => {
  const { v, run } = atLock()
  v.use('Cycle out')
  run(5)
  v.move.z = -1
  run(2.67)
  v.move.set(0, 1, 0)
  run(2)
  expect(v.position.z).toBeCloseTo(HATCH)
  expect(v.position.y).toBeLessThan(1)
})

test('coast relative to a moving ship, brake and recover from a taut tether', () => {
  const { v, ship, run } = atLock(true)
  v.use('Cycle out')
  run(4.5)
  v.move.z = -1
  run(4)
  v.stop()
  const speed = v.suit.velocity.length(), distance = v.suit.distance
  const start = ship.position.clone()
  run(2)
  expect(ship.position.distanceTo(start)).toBeGreaterThan(1)
  expect(v.suit.distance - distance).toBeCloseTo(speed*2, 4)
  expect(v.suit.propellant).toBeLessThan(1)
  v.suit.brake = true
  run(1)
  expect(v.suit.velocity.length()).toBe(0)
  v.stop()
  v.move.set(.7,.5,-1)
  run(26)
  expect(v.suit.tether.span(v.position)).toBeCloseTo(v.suit.cable, 4)
  v.use('Reel in')
  run(1)
  expect(v.suit.velocity.length()).toBeCloseTo(2, 1)
  run(2)
  // The winch has stopped, but the suit still carries inward momentum.
  expect(v.suit.distance).toBeLessThan(v.suit.cable)
  v.use('Return to hatch')
  run(40)
  expect(v.eva).toBeFalse()
  expect(v.position.z).toBeGreaterThan(HATCH)
  expect(v.airlock.sealed).toBeTrue()
  ship.changeSeat()
  expect(ship.interior).toBeUndefined()
})

test('Exploration stops on release, leaves reserves full and keeps the selected time rate', () => {
  const { v, ship, run } = atLock()
  ship.rate = 10
  v.use('Cycle out')
  run(4.5)
  v.move.z = -1
  run(4)
  v.stop()
  run(2)
  expect(v.eva).toBeTrue()
  expect(v.suit.velocity.length()).toBe(0)
  expect(v.suit.battery).toBe(1)
  expect(ship.rate).toBe(10)
  v.move.z = 1
  run(11)
  expect(v.eva).toBeFalse()
  expect(v.airlock.sealed).toBeTrue()
})

test('turns follow the rolled suit and recovery brakes a full-speed departure gradually', () => {
  const { v, run } = atLock(true)
  v.use('Cycle out')
  run(5)
  v.move.z = -1
  run(7)
  v.stop()
  v.angles.z = Math.PI
  v.look(Math.PI / 2, 0)
  expect(v.position.clone().set(0, 0, -1).applyEuler(v.angles).x).toBeCloseTo(1)
  const before = v.suit.velocity.clone()
  v.suit.recall()
  run(1/60)
  expect(v.suit.velocity.distanceTo(before)).toBeCloseTo(.1)
  run(20)
  expect(v.airlock.sealed).toBeTrue()
})

test('a walk over the bow routes the cable around the hull and the winch follows it home', () => {
  const { v, run } = atLock()
  v.use('Cycle out')
  run(5)
  v.move.z = -1
  run(4)
  v.stop()
  run(1)
  v.use('Mag boots')
  v.move.y = 1
  run(25)
  expect(v.position.z).toBeGreaterThan(20)
  expect(v.suit.tether.path.length).toBeGreaterThan(1)
  v.use('Return to hatch')
  let gap = Infinity
  for (let i = 0; i < 1800 && v.eva; i++) {
    run(1/60)
    if (v.position.z > 0) gap = Math.min(gap, hullDistance(v.position))
  }
  expect(gap).toBeGreaterThan(.5)
  run(5)
  expect(v.airlock.sealed).toBeTrue()
})

test('a depleted suit can still winch home and recharge, including after a pause', () => {
  const { v, ship, run } = atLock(true)
  v.use('Cycle out')
  run(5)
  v.move.z = -1
  run(5)
  v.suit.propellant = 0
  run(.1)
  expect(v.suit.returning).toBeTrue()
  ship.paused = true
  const position = v.position.clone(), oxygen = v.suit.oxygen
  run(2)
  expect(v.position.equals(position)).toBeTrue()
  expect(v.suit.oxygen).toBe(oxygen)
  ship.paused = false
  run(15)
  expect(v.airlock.sealed).toBeTrue()
  expect(v.suit.propellant).toBe(1)
})
