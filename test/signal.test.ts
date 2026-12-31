import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { RESCUES } from '../src/sim/missions.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function pilot() {
  const world = new World()
  world.update(9800, true)
  return new Ship(world, 'moon')
}

function press(ship: Ship, text: string) {
  const { entries, actions } = ship.missions.signal.page(ship)
  const control = [...entries, ...actions].find(c => c.text === text)
  if (!control) throw new Error('Missing control ' + text)
  control.press()
}

function jump(ship: Ship, text: string) {
  press(ship, text)
  expect(ship.jumpTime).toBeGreaterThan(0)
  ship.step(2)
}

function locate(ship: Ship) {
  for (const point of ['Point A', 'Point B']) {
    jump(ship, 'Jump · ' + point)
    press(ship, 'Tune assist')
    press(ship, 'Record bearing')
  }
  expect(ship.missions.signal.located).toBe(true)
}

function resume(ship: Ship) {
  return resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
}

test('recording uses the percentage shown on the receiver at the 90% boundary', () => {
  const ship = pilot(), { signal } = ship.missions
  signal.page(ship)
  for (const [angle, display] of [[9.6, 89], [9.4, 90]] as const) {
    const a = angle * Math.PI / 180
    ship.position.copy(signal.wreck!.position).addScaledVector(new Vector3(-Math.cos(a), 0, Math.sin(a)), 100000)
    expect(signal.page(ship).readout).toContain(display + '%')
    press(ship, 'Record bearing')
    expect(signal.save().readings).toHaveLength(display === 90 ? 1 : 0)
  }
})

test('the receiver needs a strong cross bearing and keeps a partial fix independently of a rescue', () => {
  const ship = pilot(), { missions } = ship, { signal } = missions
  missions.accept(ship, RESCUES[0])
  const contact = ship.contact
  press(ship, 'Listen')
  expect(signal.listening).toBe(true)
  press(ship, 'Sweep −15°')
  press(ship, 'Record bearing')
  expect(signal.save().readings).toHaveLength(0)
  press(ship, 'Sweep +15°')
  press(ship, 'Record bearing')
  press(ship, 'Mute')
  expect(signal.listening).toBe(false)
  expect(ship.contact).toBe(contact)
  const copy = resume(ship), radio = copy.missions.signal
  expect(copy.missions.distress).toBe(RESCUES[0])
  press(copy, 'Tune assist')
  press(copy, 'Record bearing')
  expect(radio.save().readings).toHaveLength(1)
  expect(radio.located).toBe(false)
  // Point A lies almost on the original line of sight at this epoch.
  expect(radio.page(copy).entries.map(c => c.text)).not.toContain('Jump · Point A')
  jump(copy, 'Jump · Point B')
  press(copy, 'Tune assist')
  press(copy, 'Record bearing')
  expect(radio.located).toBe(true)
  expect(copy.missions.distress).toBe(RESCUES[0])
})

test('intercept approaches a moving target continuously, can abort and holds the port frame after reload', () => {
  const ship = pilot(), { signal } = ship.missions
  ship.setArcade(true)
  locate(ship)
  jump(ship, 'Intercept')
  const wreck = signal.wreck!
  expect(ship.host.body.id).toBe('saturn')
  expect(wreck.range(ship)).toBeCloseTo(0.15, 5)
  const pole = new Vector3(0, 1, 0).applyQuaternion(ship.host.spin)
  const sight = new Vector3(0, 0, -1).applyQuaternion(ship.attitude)
  const origin = ship.position.clone().sub(ship.host.position)
  const distance = -origin.dot(pole) / sight.dot(pole)
  expect(distance).toBeGreaterThan(0)
  expect(origin.addScaledVector(sight, distance).length()).toBeWithin(66900, 141000)
  press(ship, 'Match drift')
  for (let i = 0; i < 30; i++) ship.step(0.1)
  const gap = wreck.range(ship)
  expect(gap).toBeGreaterThan(0.0544)
  expect(gap).toBeLessThan(0.15)
  expect(wreck.speed(ship)).toBeGreaterThan(0)
  press(ship, 'Abort approach')
  ship.step(0.1)
  expect(signal.approaching).toBe(false)
  expect(signal.locked).toBe(false)
  expect(wreck.range(ship)).toBeCloseTo(gap, 5)
  ship.rate = 100
  press(ship, 'Match drift')
  for (let i = 0; i < 100 && signal.approaching; i++) {
    const before = wreck.range(ship)
    ship.step(0.1)
    expect(before - wreck.range(ship)).toBeWithin(-1e-6, 0.002)
  }
  expect(signal.locked).toBe(true)
  const copy = resume(ship), radio = copy.missions.signal, target = radio.wreck!
  expect(target.position.equals(wreck.position)).toBe(true)
  copy.paused = false
  copy.changeSeat()
  for (let i = 0; i < 10; i++) copy.step(0.1)
  expect(target.position.distanceTo(wreck.position)).toBeGreaterThan(100)
  expect(radio.locked).toBe(true)
  const local = copy.position.clone().sub(target.position).applyQuaternion(target.attitude.clone().invert())
  expect(local.distanceTo(new Vector3(0, 0, 0.0544))).toBeLessThan(1e-6)
  expect(copy.attitude.equals(target.attitude)).toBe(true)
  expect(target.speed(copy)).toBe(0)
  copy.changeSeat()
  copy.steer(0, 0.1)
  copy.step(0.1)
  expect(radio.locked).toBe(false)
  copy.target = copy.world.get('earth')
  copy.jump()
  copy.step(2)
  copy.step(0.1)
  expect(copy.host.body.id).toBe('earth')
  jump(copy, 'Intercept')
  expect(radio.wreck).toBe(target)
  expect(target.range(copy)).toBeCloseTo(0.15, 5)
})

test('invalid fixes, poses and remote holds are rejected without changing the receiver', () => {
  const ship = pilot(), { signal } = ship.missions
  locate(ship)
  const good = signal.save()
  const bad = signal.save()
  bad.wreck!.q[1] = NaN
  expect(signal.restore(ship, bad)).toBe(false)
  expect(signal.restore(ship, { ...good, readings: [good.readings[0]!, good.readings[0]!] })).toBe(false)
  expect(signal.restore(ship, { ...good, locked: true })).toBe(false)
  expect(signal.save()).toEqual(good)
})

test('tether returns through the breach with a half-finished repair that survives a flight save', () => {
  const ship = pilot()
  locate(ship)
  jump(ship, 'Intercept')
  press(ship, 'Match drift')
  const advance = (seconds: number) => {
    for (let i = 0; i < seconds * 30; i++) ship.step(1 / 30)
  }
  advance(10)
  ship.changeSeat()
  const v = ship.interior!
  v.deck = 'Airlock'
  v.angles.set(0, 0, 0)
  v.position.set(0, .32, 0)
  v.use('Cycle out')
  advance(5)
  v.move.z = -1
  for (let i = 0; i < 600 && v.position.z > -27.6; i++) ship.step(1 / 30)
  v.stop()
  advance(1)
  const hit = v.pick(new Vector3(), new Vector3(-1, 0, 0))!
  expect(hit.station).toBe('Scan panel')
  // Both hands can have the same station selected before either lets go.
  v.use(hit.station)
  v.use(hit.station)
  expect(v.field?.actions).toContain('Open panel')
  v.interact('Open panel')
  v.move.z = -1
  advance(12)
  v.stop()
  expect(v.position.z).toBeLessThan(-42)
  v.use('Return to hatch')
  advance(30)
  expect(v.airlock.sealed).toBe(true)
  ship.changeSeat()
  const { signal, story } = resume(ship).missions
  expect(signal.locked).toBe(true)
  expect(story.open).toBe(true)
  expect(story.powered).toBe(false)
})

test('abort removes the closing speed and paused helm orders save without a stale hold', () => {
  const ship = pilot(), { signal } = ship.missions
  locate(ship)
  jump(ship, 'Intercept')
  press(ship, 'Match drift')
  for (let i = 0; i < 45; i++) ship.step(.1)
  ship.steer(0, .1)
  ship.step(.1)
  expect(signal.approaching).toBe(false)
  expect(signal.wreck!.speed(ship)).toBeLessThan(.00001)
  press(ship, 'Match drift')
  for (let i = 0; i < 95; i++) ship.step(.1)
  expect(signal.locked).toBe(true)
  ship.paused = true
  ship.setAssist('hold')
  const copy = resume(ship)
  expect(copy.missions.signal.locked).toBe(false)
  expect(copy.assist).toBe('hold')
  copy.setAssist('coast')
  copy.changeSeat()
  expect(copy.interior!.airlock.unsafe).toBe('Match drift first')
})

test('arcade thrust and braking stay local to the intercepted freighter', () => {
  const ship = pilot(), { signal } = ship.missions
  ship.setArcade(true)
  locate(ship)
  jump(ship, 'Intercept')
  ship.thrust.z = -1
  ship.step(1 / 60)
  expect(signal.wreck!.range(ship)).toBeWithin(.125, .15)
  ship.thrust.z = 0
  ship.brake = true
  ship.step(1 / 60)
  expect(signal.wreck!.speed(ship)).toBeLessThan(.00001)
})
