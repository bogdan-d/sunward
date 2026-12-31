import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import type { BodyId } from '../src/data/bodies.ts'
import { FlightEvents } from '../src/sim/flight-events.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { RESCUES } from '../src/sim/missions.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function pilot(id: BodyId = 'earth') {
  const world = new World()
  world.update(9800, true)
  return new Ship(world, id).events
}

function receive(events: FlightEvents, kind: NonNullable<FlightEvents['active']>['kind']) {
  // A local cycle has up to nine events plus a possible follow-up evacuation.
  for (let i = 0; i < 10; i++) {
    events.listen()
    if (events.active?.kind === kind) return
    events.ignore()
  }
  throw new Error('Missing local event: ' + kind)
}

function face(events: FlightEvents) {
  events.ship.attitude.setFromUnitVectors(new Vector3(0, 0, -1), events.direction)
}

test('alerts follow pilot time, deadlines follow flight time, and acceleration never queues a burst', () => {
  const events = pilot(), { ship } = events
  ship.rate = 100
  events.step(5900, 59)
  expect(events.active).toBeUndefined()
  events.step(4200, 42)
  expect(events.active).toBeDefined()
  expect(events.alert).toBeTruthy()
  expect(new FlightEvents(ship).load(events.snapshot())).toBe(true)
  const remaining = events.active!.remaining
  expect(remaining).toBeGreaterThanOrEqual(3000)
  events.step(10, .1)
  expect(events.active!.remaining).toBe(remaining - 10)
  events.step(10000, 100)
  events.step(1000, 10)
  expect(events.active).toBeUndefined()
  expect(events.alert).toBe('')
  expect(ship.rate).toBe(100)
  events.setFrequency('Frequent')
  events.step(14, 14)
  expect(events.active).toBeUndefined()
  events.step(12, 12)
  expect(events.active).toBeDefined()
  events.setFrequency('Off')
  events.listen()
  events.step(86400, 864)
  expect(events.active).toBeUndefined()
  expect(events.alert).toBe('')
  expect(events.interference).toBe(false)
})

test('paused flight, adventures, the interior and combat keep the receiver quiet', () => {
  const events = pilot(), { ship } = events
  function quiet() {
    events.listen()
    events.step(200, 200)
    expect(events.snapshot().active).toBeUndefined()
    expect(events.alert).toBe('')
  }
  ship.paused = true
  quiet()
  ship.paused = false
  ship.missions.signal.listening = true
  quiet()
  ship.missions.signal.listening = false
  ship.weapons.selected = 'Phasers'
  quiet()
  ship.weapons.safe()
  ship.changeSeat()
  expect(ship.interior).toBeDefined()
  quiet()
})

test('the local call hands tracking and life support to the matching rescue mission', () => {
  const events = pilot('moon'), { ship } = events
  receive(events, 'distress')
  const tern = ship.traffic.find(c => c.name === 'Tern')!
  expect(events.direction.distanceTo(tern.position.clone().sub(ship.position).normalize())).toBeLessThan(1e-8)
  events.defer()
  events.use('Accept rescue')
  expect(ship.missions.active).toBeUndefined()
  events.resume()
  events.use('Accept rescue')
  expect(ship.missions.distress).toBe(RESCUES.find(job => job.name === 'Tern'))
  expect(ship.contact).toBe(tern)
  expect(ship.missions.remaining).toBe(10800)
  events.step(400, 400)
  expect(events.snapshot().active).toBeUndefined()
  expect(events.records[0]?.world).toBe('moon')
})

test('no station or rescue traffic is invented when a host loses its port', () => {
  const events = pilot('mars')
  events.ship.traffic.find(c => c.name === 'Meridian')!.lost = true
  const kinds = new Set()
  for (let i = 0; i < 6; i++) {
    events.listen()
    kinds.add(events.active?.kind)
    events.ignore()
  }
  expect(kinds).toEqual(new Set(['meteors', 'storm', 'transmission', 'anomaly', 'wreck', 'contact']))
})

test('cutting the short saves the station, while losing cooling gives the pods a separate window', () => {
  const events = pilot('europa')
  receive(events, 'failure')
  expect(events.title).toContain('Borealis')
  events.use('Test relays')
  const checkpoint = events.snapshot()
  const a = events.tip.includes('A draws 42')
  events.use(a ? 'Cut relay A' : 'Cut relay B')
  expect(events.active).toBeUndefined()
  expect(events.records[0]?.detail).toContain('back online')
  expect(events.load(checkpoint)).toBe(true)
  events.use(a ? 'Cut relay B' : 'Cut relay A')
  expect(events.active?.kind).toBe('evacuation')
  events.use('Guide pods')
  face(events)
  events.step(4, 4)
  expect(events.records[0]?.detail).toContain('Both pods')
  expect(events.load(checkpoint)).toBe(true)
  events.defer()
  events.step(checkpoint.active!.remaining + 12, 2)
  expect(events.active).toMatchObject({ kind: 'evacuation', deferred: true, remaining: 288 })
  expect(events.alert).toBe('')
  expect(events.load(checkpoint)).toBe(true)
  events.ignore()
  expect(events.active).toBeUndefined()
  events.listen()
  expect(events.active?.kind).toBe('evacuation')
})

test('storms disrupt only free flight and a timed sunward lock restores the link', () => {
  const events = pilot(), { ship } = events
  receive(events, 'storm')
  events.use('Tune filter')
  face(events)
  ship.paused = true
  events.step(100, 4)
  expect(events.active?.progress).toBe(0)
  ship.paused = false
  ship.missions.signal.listening = true
  expect(events.interference).toBe(false)
  expect(events.alert).toBe('')
  events.step(4, 4)
  ship.missions.signal.listening = false
  expect(events.interference).toBe(true)
  events.step(30, 1)
  expect(events.active?.progress).toBe(1)
  events.step(2, 2)
  expect(events.interference).toBe(false)
  expect(events.records[0]?.detail).toContain('clear')
})

test('a saved exposure keeps its world bearing, needs a second pointing and rejects corrupt data atomically', () => {
  const events = pilot()
  receive(events, 'anomaly')
  events.use('Triangulate')
  face(events)
  const first = events.direction.clone()
  events.step(3, 3)
  expect(events.direction.dot(first)).toBeLessThan(.9)
  events.step(4, 4)
  expect(events.active?.progress).toBe(2)
  events.defer()
  const copy = new FlightEvents(events.ship)
  expect(copy.load(JSON.parse(JSON.stringify(events.snapshot())))).toBe(true)
  expect(copy.direction.angleTo(events.direction)).toBeLessThan(1e-6)
  face(copy)
  copy.step(5, 5)
  expect(copy.active?.progress).toBe(2)
  const save = copy.snapshot()
  for (const bad of [null, { direction: [0, 0, 0] }, { frequency: 'Off' }, { records: [null] },
    { active: { ...save.active, kind: 'constructor' } }, { active: { ...save.active, phase: 'choice' } },
    { active: { ...save.active, remaining: NaN } }, { active: { ...save.active, world: 'nowhere' } }]) {
    expect(copy.load(bad && { ...save, ...bad })).toBe(false)
    expect(copy.snapshot()).toEqual(save)
  }
  copy.resume()
  copy.step(2, 2)
  expect(copy.active).toBeUndefined()
  expect(copy.records[0]).toMatchObject({ world: 'earth', fiction: true })
})

test('finishing a radar lock between frames preserves the choice and its outcome across a save', () => {
  const events = pilot('saturn')
  receive(events, 'contact')
  events.use('Track radar')
  face(events)
  events.step(2.1, 2.1)
  const copy = new FlightEvents(events.ship)
  expect(copy.load(events.snapshot())).toBe(true)
  expect(copy.actions).toEqual(['Hail', 'Stay quiet'])
  copy.use('Hail')
  events.use('Stay quiet')
  expect(copy.tip).toBe(copy.records[0]!.detail)
  expect(events.tip).not.toBe(copy.tip)
})

test('a saved storm holds survey integrations until the pilot turns to filter it, without retargeting the ship', () => {
  const events = pilot(), { ship } = events
  ship.setArcade(true)
  ship.rate = 10
  receive(events, 'storm')
  expect(ship.orbital.deploy('Satellite')).toBeTrue()
  ship.survey.start()
  ship.step(.1)
  expect(ship.survey.signal(ship)).toContain('Solar noise')
  events.use('Tune filter')
  events.defer()
  const restored = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  expect(restored.events.active?.deferred).toBeTrue()
  restored.events.resume()
  restored.paused = false
  restored.faceTarget('event')
  for (let i = 0; i < 80; i++) restored.step(.025, true)
  expect(restored.orbital.flights.get('Satellite')!.elapsed).toBe(0)
  for (let i = 0; i < 280; i++) restored.step(.025, true)
  expect(restored.events.interference).toBeFalse()
  expect(restored.events.records[0]?.detail).toContain('clear')
  expect(restored.orbital.readings().length).toBe(1)
  expect(restored.target.body.id).toBe('earth')
  expect(restored.rate).toBe(10)
})

test('pod guidance needs line of sight and follows the station at close Arcade range', () => {
  const events = pilot(), { ship } = events
  const port = ship.traffic.find(c => c.name === 'Aurora')!
  ship.setArcade(true)
  receive(events, 'evacuation')
  events.use('Guide pods')
  expect(events.obscuredStation).toBe(port)
  face(events)
  events.step(4, 4)
  expect(events.active?.progress).toBe(0)
  ship.track(port)
  ship.jump(port)
  for (let i = 0; i < 20; i++) ship.step(.1)
  expect(events.obscuredStation).toBeUndefined()
  ship.brake = true
  for (const rate of [1, 100] as const) {
    ship.rate = rate
    ship.step(.016)
    const actual = port.position.clone().sub(ship.position)
    expect(actual.length()).toBeLessThan(.25)
    expect(events.direction.angleTo(actual)).toBeLessThan(1e-6)
  }
  expect(events.active?.progress).toBeGreaterThan(0)
})

test('accepting a matching rescue in Missions closes its call', () => {
  const events = pilot(), { ship } = events
  receive(events, 'distress')
  ship.missions.accept(ship, RESCUES.find(job => job.id === 'earth')!)
  expect(events.records[0]?.detail).toContain('Accepted')
  ship.missions.end()
  expect(events.active).toBeUndefined()
})

test('a jump or save restore drops obsolete local follow-ups', () => {
  const events = pilot(), { ship } = events
  receive(events, 'failure')
  events.ignore()
  const queued = events.snapshot()
  expect(queued.evacuation).toBe('earth')
  ship.target = ship.world.get('mars')
  ship.jump()
  for (let i = 0; i < 20; i++) ship.step(.1)
  expect(events.snapshot().evacuation).toBeUndefined()
  expect(events.load(queued)).toBeTrue()
  expect(events.snapshot().evacuation).toBeUndefined()
})
