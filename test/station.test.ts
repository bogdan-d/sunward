import { expect, test } from 'bun:test'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function visit() {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'earth')
  const port = ship.traffic.find(p => p.name === 'Aurora')!
  ship.track(port)
  port.place(ship, port.standoff)
  ship.finiteFuel = true
  ship.carrier.tank.fuel *= .4
  ship.dock(port)
  const tick = (seconds: number) => {
    for (let i = 0; i < Math.round(30 * seconds); i++) ship.step(1/30)
  }
  tick(20)
  expect(ship.moored).toBe(port)
  ship.changeSeat()
  const v = ship.interior!
  v.deck = 'Airlock'
  v.position.set(0, .32, 0)
  v.angles.set(0, 0, 0)
  const walk = (x: number, z: number) => {
    for (const [axis, goal] of [['x', x], ['z', z]] as const) {
      const sign = Math.sign(goal - v.position[axis])
      v.move[axis] = sign
      let budget = 600
      while ((goal - v.position[axis]) * sign > .08 && --budget) tick(1/30)
      if (!budget) throw Error('Blocked at ' + v.position.toArray() + ' going to ' + [x,z])
      v.move[axis] = 0
      v.suit.brake = true
      tick(.1)
      v.suit.brake = false
    }
  }
  v.use('Cycle out')
  tick(1.3)
  return { ship, v, port, tick, walk }
}

test('walk through the sealed docking link, service both craft and leave a moving station with the supplies', () => {
  const { ship, v, port, tick, walk } = visit()
  const start = port.position.clone().sub(port.host.position)
  expect(v.airlock.pressure).toBe(1)
  expect(v.airlock.outer).toBe(1)
  walk(0, -14)
  expect(v.eva).toBeFalse()
  ship.undock()
  ship.changeSeat()
  expect(ship.moored).toBe(port)
  expect(ship.interior).toBe(v)
  v.interact('Refuel both ships')
  expect(ship.carrier.tank.fraction).toBeLessThan(.5)
  walk(-2.9, -14)
  v.interact('Refuel both ships')
  expect(ship.carrier.tank.fraction).toBe(1)
  ship.shuttle.maintenance.fail('shields')
  walk(2.9, -14)
  v.interact('Repair and recharge')
  expect(ship.shuttle.maintenance.fault).toBeNull()
  walk(0, -22.5)
  v.interact('Ride to habitat')
  tick(1.5)
  expect(v.station.gate + v.station.rim).toBe(0)
  tick(4.5)
  expect(v.station.habitat).toBeTrue()
  walk(0, -30.5)
  walk(-11, -30.5)
  expect(v.station.room).toBe('Crew quarters')
  v.interact('Take reserve pack')
  walk(0, -22.5)
  v.interact('Ride to docks')
  tick(6)
  walk(0, 0)
  v.use('Cycle in')
  tick(1.5)
  expect(v.airlock.sealed).toBeTrue()
  ship.changeSeat()
  expect(ship.interior).toBeUndefined()
  expect(port.offset(ship).length()).toBeLessThan(.001)
  expect(port.position.clone().sub(port.host.position).distanceTo(start)).toBeGreaterThan(100)
  const copy = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  expect(copy.suit.reserve).toBeTrue()
  expect(copy.systems.tank.fraction).toBe(1)
  ship.undock()
  expect(port.speed(ship)).toBeCloseTo(.0015, 6)
  ship.systems.mode(true)
  ship.changeSeat()
  const outside = ship.interior!
  outside.deck = 'Airlock'
  outside.position.set(0, .32, 0)
  outside.angles.set(0, 0, 0)
  outside.use('Cycle out')
  tick(5)
  outside.move.z = -1
  tick(4)
  expect(outside.eva).toBeTrue()
  outside.suit.oxygen = .1
  tick(.1)
  expect(outside.suit.oxygen).toBeGreaterThan(.99)
  expect(ship.suit.reserve).toBeFalse()
  outside.suit.battery = .01
  tick(.1)
  expect(outside.suit.returning).toBeTrue()
})

test('the station prevents bypassing the lift or walking out through a window', () => {
  const { ship, v, tick, walk } = visit()
  walk(0, -14)
  v.move.y = 1
  tick(2)
  expect(v.field?.readout).toContain('0.0 m/s')
  v.move.y = 0
  walk(0, -22.5)
  v.move.z = -1
  tick(3)
  v.stop()
  expect(v.station.inCar).toBeTrue()
  expect(v.station.habitat).toBeFalse()
  const atDoor = v.position.clone()
  v.interact('Ride to habitat')
  tick(6)
  expect(v.position).toEqual(atDoor)
  v.move.z = -1
  tick(10)
  v.stop()
  expect(v.position.z).toBeWithin(-35.91, -35.7)
  const direction = ship.view.clone()
  tick(1)
  expect(direction.angleTo(ship.view)).toBeCloseTo(Math.PI / 36, 4)
})

test('the watch officer warns of a timed rescue even during a local calibration', () => {
  const { ship, v, tick, walk } = visit()
  walk(0, -22.5)
  v.interact('Ride to habitat')
  tick(6)
  walk(0, -30.5)
  walk(11, -30.5)
  v.interact('Start calibration')
  walk(0, -22.5)
  v.interact('Ride to docks')
  tick(6)
  walk(0, -14)
  walk(-2.9, -14)
  v.interact('Collect detector')
  walk(0, -22.5)
  v.interact('Ride to habitat')
  tick(6)
  walk(0, -34)
  walk(3, -34)
  ship.cycleRate()
  ship.cycleRate()
  expect(v.field?.tip).toContain('three-hour rescue clock at 100×')
  v.interact('Compare readings')
  expect(v.field?.readout).toBe('Reference recorded')
  v.interact('Rescue Osprey')
  expect(v.field?.readout).toBe('SOS · Osprey · 180 min')
  expect(ship.rate).toBe(100)
  v.interact('Set flight to 1×')
  expect(ship.rate).toBe(1)
  expect(ship.missions.distress?.name).toBe('Osprey')
  expect(ship.contact).toBe(ship.moored)
  expect(v.airlock.pressure).toBe(1)
})
