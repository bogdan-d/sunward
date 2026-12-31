import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { lagoon } from '../src/sim/expeditions.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { readings } from '../src/sim/journal.ts'
import { Titan } from '../src/sim/titan.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function flight() {
  const world = new World()
  world.update(9810, true)
  const ship = new Ship(world, 'earth')
  ship.rate = 100
  ship.setArcade(true)
  return ship
}

function run(ship: Ship, seconds: number) {
  for (let i = 0; i < Math.round(20 * seconds); i++) ship.step(.05)
}

function reload(ship: Ship) {
  const copy = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  copy.paused = false
  return copy
}

function cycleOut(ship: Ship) {
  ship.changeSeat()
  const v = ship.interior!
  v.deck = 'Airlock'
  v.angles.set(0, 0, 0)
  v.position.set(0, .32, 0)
  expect(v.airlock.unsafe).toBe('')
  v.use('Cycle out')
  run(ship, 5)
  return v
}

test('the first lane is clear for a spacewalk and coasts with the ring at 100×', () => {
  const ship = flight()
  ship.visitRings()
  run(ship, 2.2)
  const ice = ship.ice!
  ship.brake = true
  run(ship, 2)
  const v = cycleOut(ship)
  v.move.z = -1
  run(ship, 6)
  expect(v.eva).toBeTrue()
  expect(ice.pilot.length()).toBeLessThan(.1)
  expect(ice.nearest).toBeGreaterThan(10)
  const rock = ice.rocks[0]!
  const p = rock.at.clone().add(new Vector3(0, 0, 30.4))
  expect(v.clearance(p)).toBeCloseTo(-rock.radius, 2)
  v.use('Return to hatch')
  run(ship, 20)
  expect(v.airlock.sealed).toBeTrue()
})

test('recall around a drifting boulder keeps the suit outside the ice', () => {
  const ship = flight()
  ship.visitRings()
  run(ship, 2.2)
  const v = cycleOut(ship)
  v.move.z = -1
  run(ship, 3)
  for (const point of [new Vector3(-30, 34, -44), new Vector3(-64, 30, -44), new Vector3(-86, 6, -40)]) {
    for (let i = 0; i < 600 && v.position.distanceTo(point) > 1; i++) {
      v.move.subVectors(point, v.position).clampLength(0, 1)
      ship.step(1 / 30)
    }
  }
  expect(v.suit.tether.path.length).toBeGreaterThan(1)
  v.stop()
  v.use('Return to hatch')
  let gap = Infinity
  for (let i = 0; i < 3600 && v.eva; i++) {
    ship.step(1 / 30)
    gap = Math.min(gap, ship.ice!.suitGap(ship, v.position, Infinity))
  }
  expect(gap).toBeGreaterThan(.5)
  expect(v.eva).toBeFalse()
})

test('a head-on pass breaks the blocking ice, keeping the gap on reload', () => {
  const ship = flight()
  ship.visitRings()
  run(ship, 2.1)
  ship.thrust.z = -1
  run(ship, 3)
  expect(ship.ice!.rocks.some(r => r.broken)).toBeFalse()
  expect(ship.ice!.status).toContain('Brake')
  run(ship, 4)
  ship.stop()
  const ice = ship.ice!
  expect(ice.rocks[2]!.broken).toBeTrue()
  const copy = reload(ship)
  expect(copy.ice!.rocks[2]!.broken).toBeTrue()
  expect(copy.ice!.rocks[1]!.at.distanceTo(ice.rocks[1]!.at)).toBeLessThan(.001)
  expect(copy.ice!.pilot.distanceTo(ice.pilot)).toBeLessThan(.001)
  copy.jump()
  run(copy, 2.2)
  expect(copy.ice).toBeUndefined()
})

test('the edge of the encounter requires a fresh input before accelerating to planetary speeds', () => {
  const ship = flight()
  ship.visitRings()
  run(ship, 2.2)
  ship.thrust.y = 1
  ship.boost = true
  run(ship, 12)
  expect(ship.ice).toBeUndefined()
  expect(ship.altitude).toBeGreaterThan(60000)
  expect(ship.altitude).toBeLessThan(80000)
  ship.arcade.dodge(ship)
  ship.boost = false
  run(ship, .1)
  ship.thrust.y = 0
  run(ship, .1)
  expect(ship.arcade.dodging).toBeFalse()
  ship.thrust.y = 1
  run(ship, .2)
  expect(ship.arcade.active).toBeTrue()
})

test('braking in Simulation cancels drift without dropping out of orbit', () => {
  const ship = flight()
  ship.systems.mode(true)
  ship.rate = 1
  ship.visitRings()
  run(ship, 2.2)
  ship.thrust.x = 1
  run(ship, 1)
  ship.stop()
  ship.brake = true
  run(ship, .5)
  expect(ship.ice!.speed(ship)).toBeLessThan(.00001)
  ship.brake = false
  ship.setAssist('hold')
  const offset = ship.ice!.pilot.clone()
  run(ship, 8)
  expect(ship.ice!.pilot.distanceTo(offset)).toBeLessThan(.1)
})

test('a fast crossing between ticks hits ice and loads shields in Simulation', () => {
  const ship = flight()
  ship.systems.mode(true)
  ship.visitRings()
  run(ship, 2.1)
  ship.velocity.add(new Vector3(0, 0, -.052).applyQuaternion(ship.attitude))
  ship.step(.05)
  expect(ship.ice!.rocks[2]!.broken).toBeTrue()
  expect(ship.systems.shield).toBeLessThan(.99)
  expect(ship.systems.hull).toBe(1)
})

function followSignal(ship: Ship) {
  for (const tick of ['3 ticks', '1 2 7', '2 6']) ship.echoes.use(tick)
  ship.visitRings(true)
  run(ship, 2.1)
}

test('one accelerated step cannot skip across the signal or leave residual velocity at the stop', () => {
  const ship = flight()
  ship.systems.mode(true)
  followSignal(ship)
  const ice = ship.ice!
  const approach = ice.signalDirection(new Vector3())
  ship.velocity.add(approach.clone().setLength(.078))
  ship.step(.05)
  const remaining = ice.signalDirection(new Vector3())
  expect(approach.dot(remaining)).toBeGreaterThan(0)
  expect(remaining.length()).toBeCloseTo(48, 1)
  expect(ice.speed(ship)).toBeLessThan(.00001)
})

test('after a sideways detour the pilot cannot start an assisted leg through moving ice', () => {
  const ship = flight()
  followSignal(ship)
  ship.thrust.x = -1
  run(ship, 2)
  ship.stop()
  ship.crossGap()
  run(ship, 3)
  expect(ship.arcade.leg).toBeUndefined()
  expect(ship.ice!.rocks.every(r => !r.broken)).toBeTrue()
})

test('automatic station keeping at 100× leaves the departing pilot free to move', () => {
  const ship = flight()
  followSignal(ship)
  for (let i = 0; i < 3; i++) {
    ship.crossGap()
    run(ship, 10)
  }
  ship.setArcade(false)
  ship.thrust.z = -1
  for (let i = 0; i < 60 && !ship.ice!.stopped; i++) ship.step(.05)
  expect(ship.ice!.stopped).toBeTrue()
  ship.systems.maintenance.fail('shields')
  const v = cycleOut(ship)
  v.move.z = -1
  run(ship, 8)
  expect(v.eva).toBeTrue()
  expect(v.position.z).toBeLessThan(-10)
  expect(ship.lab.message).toBe('')
  v.interact('Inspect relay')
  expect(ship.echoes.inspected).toBeTrue()
})

test('a decoded transmission leads through the ice to an EVA inspection and an answer back aboard', () => {
  let ship = flight()
  followSignal(ship)
  ship.crossGap()
  run(ship, 1)
  ship.brake = true
  run(ship, .5)
  ship.brake = false
  expect(ship.arcade.leg).toBeUndefined()
  expect(ship.ice!.speed(ship)).toBeLessThan(.0001)
  for (let i = 0; i < 3; i++) {
    ship.crossGap()
    run(ship, 10)
    ship = reload(ship)
  }
  expect(ship.ice!.rocks.every(r => !r.broken)).toBeTrue()
  expect(ship.ice!.rangeToSignal).toBeCloseTo(60, 0)
  const v = cycleOut(ship)
  v.move.z = -1
  run(ship, 4)
  v.interact('Inspect relay')
  expect(ship.echoes.inspected).toBeFalse()
  run(ship, 7)
  v.stop()
  expect(v.pick(new Vector3(), new Vector3(0, 0, 1))).toBeUndefined()
  const hit = v.pick(new Vector3(), new Vector3(0, 0, -1))!
  expect(hit.station).toBe('Inspect relay')
  v.use(hit.station)
  v.use('Return to hatch')
  run(ship, 24)
  ship.changeSeat()
  ship = reload(ship)
  expect(ship.echoes.inspected).toBeTrue()
  ship.echoes.use('Answer')
  const copy = reload(ship)
  expect(copy.echoes.choice).toBe('answer')
  expect(copy.voyage.records(copy).some(entry => entry.detail === copy.echoes.log)).toBeTrue()
})

test('the downhill face of the submerged boulder still blocks an 18 m dive', () => {
  const sub = new Titan().launch('Clear')
  const move = (seconds: number, x = 0, forward = 0) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) sub.step(1 / 60, x, forward, false)
  }
  move(14.2, 0, 1)
  move(2)
  sub.use(true)
  move(6)
  expect(sub.depth).toBe(18)
  move(10, -1)
  expect(sub.position.x).toBeGreaterThan(-30)
  expect(sub.position.x).toBeLessThan(-25)
  move(2, 1)
  expect(sub.position.x).toBeGreaterThan(-23)
})

test('cross Titan’s shore, sample three layers, follow rising ground and board with readings', () => {
  const ship = flight()
  ship.flyPass(lagoon)
  run(ship, 2.2)
  const lake = ship.titan
  expect(ship.walker?.lake).toBe(lake)
  ship.interact()
  ship.thrust.z = -1
  run(ship, 12)
  ship.stop()
  ship.interact()
  ship.interact(true)
  run(ship, 6)
  expect(lake.depth).toBeGreaterThan(15)
  ship.interact()
  lake.ballast(100)
  run(ship, 12)
  expect(lake.sounding - lake.depth).toBeCloseTo(2)
  ship.thrust.z = 1
  run(ship, 17)
  expect(lake.submerged).toBeFalse()
  ship.walk()
  expect(ship.walker).toBeFalsy()
  const copy = reload(ship)
  expect(readings(copy).filter(r => r.world === 'titan')).toHaveLength(3)
  expect(copy.rate).toBe(100)
})
