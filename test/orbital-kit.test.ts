import { expect, test } from 'bun:test'
import { instruments, OrbitalKit } from '../src/sim/orbital-kit.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function flight(home: 'earth' | 'moon' = 'earth') {
  const world = new World()
  world.update(9800, true)
  return new OrbitalKit(new Ship(world, home))
}

function advance(kit: OrbitalKit, seconds: number) {
  const { ship } = kit
  ship.rate = 10
  for (let i = 0; i < seconds; i++) {
    ship.step(.1)
    kit.step(1)
  }
}

function resume(kit: OrbitalKit) {
  const copy = new OrbitalKit(kit.ship)
  expect(copy.load(JSON.parse(JSON.stringify(kit.snapshot())))).toBeTrue()
  return copy
}

test('launches clear the bow and follow Earth without changing flight. Only completed exposures enter the journal', () => {
  const kit = flight(), { ship } = kit
  const p = ship.position.clone(), v = ship.velocity.clone()
  for (const kind of instruments) {
    expect(kit.deploy(kind)).toBeTrue()
    const offset = kit.flights.get(kind)!.position.clone().sub(p).applyQuaternion(ship.attitude.clone().invert())
    expect(offset.z).toBeCloseTo(-.12)
  }
  expect(kit.deploy('Satellite')).toBeFalse()
  expect(ship.position.equals(p) && ship.velocity.equals(v)).toBeTrue()
  advance(kit, 7)
  expect(kit.readings()).toHaveLength(0)
  const copy = resume(kit)
  advance(copy, 5)
  expect(copy.flights.get('Satellite')!.position.distanceTo(ship.position)).toBeCloseTo(.127, 2)
  const records = copy.readings()
  expect(records.map(r => r.world)).toEqual(['earth', 'earth'])
  expect(records[0]!.detail).toContain('Orbit 450 min')
  expect(records[1]!.detail).toContain('Disc 38.28°')
  advance(copy, 600)
  expect(copy.readings().slice(1)).toEqual(records)
  expect(copy.observe('Satellite')).toBeTrue()
  advance(copy, 12)
  expect(copy.readings()[0]!.detail.split('UT · ')[1]).not.toEqual(records[0]!.detail.split('UT · ')[1])
})

test('the probe holds a rotating datum after descent. Local recovery survives a save and leaves the original reading intact', () => {
  const kit = flight(), { ship } = kit
  kit.deploy('Descent probe')
  advance(kit, 48)
  const log = kit.readings()
  expect(log[0]!.detail).toContain('1.01 bar')
  const copy = resume(kit)
  const probe = copy.flights.get('Descent probe')!, earth = probe.host
  const fix = () => probe.position.clone().sub(earth.position).applyQuaternion(earth.spin.clone().invert())
  const start = fix()
  function jump(id: 'earth' | 'moon') {
    ship.target = ship.world.get(id)
    ship.jump()
    for (let i = 0; i < 21; i++) ship.step(.1)
  }
  jump('moon')
  advance(copy, 60)
  expect(fix().distanceTo(start)).toBeLessThan(1e-6)
  expect(copy.equipment()[0]!.world).toBe('earth')
  expect(copy.recall('Descent probe')).toBeFalse()
  jump('earth')
  expect(copy.recall('Descent probe')).toBeTrue()
  advance(copy, 4)
  const returning = resume(copy)
  expect(returning.flights.get('Descent probe')!.position.distanceTo(probe.position)).toBeLessThan(.0001)
  ship.changeSeat()
  ship.interior!.deck = 'Science lab'
  advance(returning, 4)
  expect(returning.equipment()).toHaveLength(0)
  ship.changeSeat()
  jump('moon')
  expect(returning.deploy('Descent probe')).toBeTrue()
  advance(returning, 48)
  expect(returning.readings()[0]!.detail).toContain('· 0 bar')
  expect(returning.readings()[1]).toEqual(log[0]!)
})

test('Earth can hide a telescope target. Retargeting resets the exposure and links the reading to the observed world', () => {
  const kit = flight(), { ship } = kit
  const moon = ship.world.get('moon')
  kit.deploy('Telescope')
  advance(kit, 6)
  expect(kit.observe('Telescope', moon)).toBeTrue()
  const scope = kit.flights.get('Telescope')!
  const earth = ship.host.position
  moon.position.copy(earth).addScaledVector(scope.radial, -380000)
  kit.step(8)
  expect(kit.status(scope)).toContain('Behind Earth')
  ship.target = ship.world.get('mars')
  advance(kit, 7)
  expect(kit.readings()).toHaveLength(0)
  const copy = resume(kit)
  advance(copy, 1)
  expect(copy.equipment()[0]!.world).toBe('earth')
  expect(copy.readings()[0]!.world).toBe('moon')
  expect(copy.readings()[0]!.detail).toContain('Light time')
  expect(ship.target.body.id).toBe('mars')
})

test('invalid orbit frames, duplicate devices and bogus journal sources cannot replace a live kit', () => {
  const kit = flight()
  kit.deploy('Satellite')
  advance(kit, 12)
  const original = kit.snapshot()
  const bad = kit.snapshot()
  bad.flights[0]!.radial = bad.flights[0]!.normal
  expect(kit.load(bad)).toBeFalse()
  expect(kit.load({ ...original, flights: [...original.flights, ...original.flights] })).toBeFalse()
  expect(kit.load({ ...original, log: [{ ...original.log[0]!, world: 'guest1' }] })).toBeFalse()
  expect(kit.snapshot()).toEqual(original)
})
