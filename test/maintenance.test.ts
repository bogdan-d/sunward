import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import type { Maintenance } from '../src/sim/maintenance.ts'
import { Ship } from '../src/sim/ship.ts'
import { Systems } from '../src/sim/systems.ts'
import { World } from '../src/sim/world.ts'

function pilot() {
  const world = new World()
  world.update(9800, true)
  return new Ship(world, 'earth')
}

function diagnose(m: Maintenance) {
  for (const key of ['Scan panel', 'Open panel', 'Trace B', 'Reconnect']) m.use(key, 'Engineering')
}

function fit(m: Maintenance) {
  m.use('Take cutter', 'Rack')
  m.use('Cut latch', 'Panel')
  m.stow()
  m.use('Take welder', 'Rack')
  m.use('Weld fitting', 'Panel')
  m.stow()
  m.use('Take spare', 'Rack')
  m.use('Fit spare', 'Panel')
}

test('a hard strike trips shields after absorption and repair restores protection without healing the hull', () => {
  const s = new Systems(), m = s.maintenance
  s.mode(true)
  s.update(1, 0, false, .12)
  expect(m.fault).toBeNull()
  s.update(1, 0, false, .5)
  expect(s.hull).toBe(1)
  expect(m.fault).toBe('shields')
  const reserve = s.shield
  s.shields = true
  s.update(1, 0, false, .1)
  expect(s.shield).toBe(reserve)
  expect(s.hull).toBeCloseTo(.93)
  m.use('Take cutter', 'Rack')
  m.use('Cut latch', 'Panel')
  expect(m.cut).toBeFalse()
  diagnose(m)
  m.use('Take spare', 'Rack')
  m.use('Take cutter', 'Rack')
  expect(m.tool).toBe('Spare')
  m.use('Cut latch', 'Panel')
  m.use('Fit spare', 'Panel')
  m.use('Test circuit', 'Panel')
  expect(m.cut).toBeFalse()
  expect(m.fault).toBe('shields')
  m.use('Stow tool', 'Panel')
  fit(m)
  expect(m.tool).toBeNull()
  expect(s.protected).toBeFalse()
  m.use('Test circuit', 'Panel')
  expect(s.protected).toBeTrue()
  s.update(1, 0, false, .1)
  expect(s.hull).toBeCloseTo(.93)
  expect(s.shield).toBeLessThan(reserve)
})

test('overheating trips the pump once, passive cooling releases the drive cutout and the repair restores pumped cooling', () => {
  const s = new Systems(), m = s.maintenance
  s.mode(true)
  s.space.heating = 15e6
  for (let i = 0; i < 15 && !s.offline; i++) s.update(1, 0, false)
  expect(s.offline).toBeTrue()
  expect(m.fault).toBe('cooling')
  diagnose(m)
  s.cooling = true
  s.space.heating = 0
  for (let i = 0; i < 300 && s.offline; i++) s.update(1, 0, false)
  expect(s.offline).toBeFalse()
  expect(s.cooling).toBeFalse()
  const passive = s.coolingRate
  expect(passive).toBeGreaterThan(0)
  fit(m)
  expect(s.cooling).toBeFalse()
  m.use('Test circuit', 'Panel')
  s.update(1, 0, false)
  expect(s.coolingRate).toBeGreaterThan(passive + 300000)
})

test('a partial repair survives a save and a second hit, and inconsistent or legacy slots are handled', () => {
  const ship = pilot(), m = ship.systems.maintenance
  ship.systems.mode(true)
  m.use('Shield drill', 'Engineering')
  diagnose(m)
  m.use('Take cutter', 'Rack')
  m.use('Cut latch', 'Panel')
  m.stow()
  ship.systems.update(1, 0, false, .4)
  const raw = JSON.parse(JSON.stringify(saveFlight(ship)))
  const loaded = resumeFlight(new World(), readFlight(raw)).systems
  const repair = loaded.maintenance
  expect(loaded.protected).toBeFalse()
  expect(repair.cut).toBeTrue()
  repair.use('Take welder', 'Rack')
  repair.use('Weld fitting', 'Panel')
  repair.stow()
  repair.use('Take spare', 'Rack')
  repair.use('Fit spare', 'Panel')
  repair.use('Test circuit', 'Panel')
  expect(loaded.protected).toBeTrue()
  raw.carrier.maintenance.circuit = 'idle'
  expect(() => resumeFlight(new World(), readFlight(raw))).toThrow('Invalid flight save')
  delete raw.carrier.maintenance
  expect(resumeFlight(new World(), readFlight(raw)).systems.maintenance.fault).toBeNull()
})

test('Exploration stays safe, drills work in either mode and station service respects switches', () => {
  const ship = pilot(), s = ship.systems, m = s.maintenance
  s.space.heating = 1e9
  s.update(1, 0, false, 1)
  expect(m.fault).toBeNull()
  m.use('Cooling drill', 'Engineering')
  expect(s.cooling).toBeFalse()
  s.update(1, 0, false, 1)
  expect(s.kelvin).toBe(295)
  expect(s.hull).toBe(1)
  s.mode(true)
  expect(s.cooling).toBeTrue()
  s.shields = false
  m.use('Cooling drill', 'Engineering')
  diagnose(m)
  m.use('Take cutter', 'Rack')
  ship.service()
  expect(m.fault).toBe('cooling')
  ship.moored = ship.traffic[0]
  ship.service()
  expect(m.tool).toBeNull()
  expect(m.circuit.scanned).toBeFalse()
  expect(s.cooling).toBeTrue()
  expect(s.shields).toBeFalse()
})

test('hull work needs a live target within reach, and the winch stows the tool without undoing work', () => {
  const ship = pilot(), m = ship.systems.maintenance
  m.fail('shields')
  diagnose(m)
  ship.changeSeat()
  const v = ship.interior!
  v.deck = 'Airlock'
  v.position.set(0, .32, 0)
  v.angles.set(0, 0, 0)
  v.use('Cycle out')
  for (let i = 0; i < 240; i++) {
    if (i === 150) v.move.z = -1
    ship.step(1/30)
  }
  v.stop()
  expect(v.eva).toBeTrue()
  v.position.set(-1.65, .35, -5.91)
  v.angles.y = Math.PI
  const hand = new Vector3(0, .45, -.25), ray = new Vector3(0, 0, -1)
  const hit = v.tools.pick(hand, ray)!
  expect(hit.key).toBe('Take cutter')
  v.tools.use(hit.key, 'left')
  expect(m.tool).toBe('Cutter')
  v.tools.use('Cut latch')
  expect(m.cut).toBeFalse()
  v.position.x = 1.65
  hand.y = 0
  const action = v.tools.pick(hand, ray)!.key
  ship.paused = true
  v.tools.use(action)
  expect(m.cut).toBeFalse()
  ship.paused = false
  v.tools.use(action)
  v.suit.recall()
  expect(m.tool).toBeNull()
  expect(m.cut).toBeTrue()
  expect(m.fault).toBe('shields')
})
