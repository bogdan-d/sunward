import { expect, test } from 'bun:test'
import { MathUtils, Vector3 } from 'three'
import { Ship } from '../src/sim/ship.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { World } from '../src/sim/world.ts'

function pilot() {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'moon'), visitor = ship.visitor
  const page = () => visitor.page(ship)
  const press = (text: string) => {
    const { entries, actions } = page()
    const control = [...entries, ...actions].find(c => c.text === text)
    if (!control) throw new Error('Missing control ' + text)
    control.press()
  }
  function advance(seconds: number) {
    for (let i = 0; i < seconds * 10; i++) ship.step(.1)
  }
  return { ship, visitor, page, press, advance }
}

function intercept() {
  const flight = pilot(), { ship, visitor, press } = flight
  press('Start scan')
  press('Track assist')
  press('Intercept')
  ship.step(2)
  return { ...flight, body: visitor.body! }
}

test('the survey distinguishes an inbound hyperbola from a faster bound contact and can be put aside', () => {
  const { ship, visitor, page, press } = pilot()
  page()
  expect(visitor.active).toBe(false)
  expect(visitor.body).toBeUndefined()
  press('Start scan')
  expect(visitor.active).toBe(true)
  const { position, velocity, host } = visitor.body!
  const radial = position.clone().sub(host.position)
  expect(radial.dot(velocity)).toBeLessThan(0)
  expect(velocity.lengthSq() - 2 * host.body.gm! / radial.length()).toBeCloseTo(32 ** 2)
  const contacts = page().entries.map(({ text }) => {
    const [speed, escape] = text.split(' · ')[1]!.split(' / ').map(Number)
    return { text, speed: speed!, escape: escape! }
  })
  const fastest = contacts.sort((a, b) => b.speed - a.speed)[0]!
  press(fastest.text)
  expect(page().tip).toContain('bound')
  const track = contacts.find(c => c.speed > c.escape)!
  expect(track.speed).toBeCloseTo(velocity.length(), 1)
  press(track.text)
  press('Stop tracking')
  expect(visitor.active).toBe(false)
  press('Resume track')
  ship.rockets = true
  expect(page().tip).toContain('Rocket only')
  ship.rockets = false
  press('Intercept')
  ship.step(2)
  expect(visitor.body!.range(ship)).toBeCloseTo(visitor.body!.standoff, 6)
})

test('manual braking cancels real drift and spin trim cancels rotation about local +Z in pilot time', () => {
  const { ship, visitor, body, page, press, advance } = intercept()
  ship.rate = 100
  const initial = body.attitude.clone(), start = visitor.phase
  advance(1)
  expect(body.range(ship)).toBeCloseTo(body.standoff + .004, 6)
  expect(visitor.phase - start).toBeCloseTo(MathUtils.degToRad(3), 6)
  expect(body.attitude.equals(initial)).toBeTrue()
  for (let i = 4; i; i--) {
    expect(page().readout).toContain(i + ' cm/s')
    press('Brake 1 cm/s')
  }
  expect(body.speed(ship)).toBeLessThan(1e-9)
  press('Trim +1°/s')
  expect(page().entries.map(c => c.text)).not.toContain('Close & hold')
  const before = visitor.phase
  advance(1)
  expect(visitor.phase - before).toBeCloseTo(MathUtils.degToRad(2), 6)
  press('Trim +1°/s')
  press('Trim +1°/s')
  press('Close & hold')
  advance(4)
  expect(body.range(ship)).toBeWithin(.061, .219)
  expect(body.speed(ship)).toBeGreaterThan(0)
  press('Abort approach')
  expect(visitor.approaching).toBe(false)
  expect(body.speed(ship)).toBe(0)
  expect(ship.rate).toBe(100)
})

test('assisted capture holds the moving pole at 60 m across a save, then yields to steering', () => {
  const { ship, visitor, press, advance } = intercept()
  ship.setArcade(true)
  press('Match velocity')
  const level = ship.attitude.clone()
  advance(30)
  press('Spin assist')
  press('Close & hold')
  advance(14)
  expect(visitor.locked).toBe(true)
  expect(ship.attitude.angleTo(level)).toBeLessThan(1e-6)
  const saved = JSON.parse(JSON.stringify(visitor.save()))
  expect(visitor.restore(ship, saved)).toBe(true)
  const body = visitor.body!, attitude = ship.attitude.clone(), start = body.position.clone()
  ship.rate = 100
  ship.changeSeat()
  advance(2)
  expect(body.position.distanceTo(start)).toBeGreaterThan(1000)
  expect(ship.attitude.equals(attitude)).toBe(true)
  expect(body.attitude.equals(attitude)).toBe(true)
  expect(body.speed(ship)).toBe(0)
  const local = ship.position.clone().sub(body.position).applyQuaternion(attitude.invert())
  expect(local.distanceTo(new Vector3(0, 0, .060))).toBeLessThan(1e-7)
  expect(visitor.locked).toBe(true)
  ship.changeSeat()
  ship.steer(0, .1)
  advance(.1)
  expect(visitor.locked).toBe(false)
  expect(visitor.restore(ship, saved)).toBe(false)
  expect(ship.events.canListen).toBeTrue()
  ship.thrust.z = -1
  ship.step(1 / 60)
  expect(body.range(ship)).toBeWithin(.059, .0601)
  ship.brake = true
  advance(.5)
  expect(body.range(ship)).toBeWithin(.059, .0601)
  expect(body.speed(ship)).toBeLessThan(1e-6)
})

test.each([false, true])('spin trim clears residual yaw with rotation assist %s', assist => {
  const { ship, press, advance, visitor } = intercept()
  ship.setArcade(false)
  ship.rotationAssist = assist
  press('Match velocity')
  ship.turn.y = .3
  advance(.1)
  ship.turn.y = 0
  advance(.5)
  press('Spin assist')
  advance(.3)
  press('Close & hold')
  expect(visitor.approaching).toBeTrue()
  expect(ship.rotationAssist).toBe(assist)
})

test('invalid tracks and remote holds leave the current partial match intact', () => {
  const { ship, visitor, press } = intercept()
  press('Match velocity')
  press('Trim +1°/s')
  const saved = visitor.save(), bad = visitor.save()
  bad.body!.q[1] = NaN
  expect(visitor.restore(ship, bad)).toBe(false)
  expect(visitor.restore(ship, { ...saved, body: undefined })).toBe(false)
  expect(visitor.restore(ship, { ...saved, trim: 3, locked: true })).toBe(false)
  expect(visitor.restore(ship, { ...saved, trim: 9 })).toBe(false)
  expect(visitor.save()).toEqual(saved)
})

test('the tether reaches both outcrops and brings one sealed core through the airlock at 100×', () => {
  const { ship, press } = intercept()
  ship.setArcade(true)
  ship.rate = 100
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 30; i++) ship.step(1 / 30)
  }
  press('Match velocity')
  press('Spin assist')
  press('Close & hold')
  run(14)
  expect(ship.visitor.locked).toBeTrue()
  ship.changeSeat()
  const v = ship.interior!
  v.deck = 'Airlock'
  v.angles.set(0, 0, 0)
  v.position.set(0, .32, 0)
  v.use('Cycle out')
  run(5)
  v.move.z = -1
  for (let i = 0; i < 450 && !v.field?.actions.includes('Set anchor'); i++) ship.step(1 / 30)
  v.stop()
  v.interact('Chip blue seam')
  expect(ship.samples.cargo).toBeUndefined()
  const ahead = new Vector3(0, 0, -1)
  expect(v.pick(new Vector3(), ahead)?.station).toBe('Set anchor')
  v.interact('Set anchor')
  run(1)
  expect(v.pick(new Vector3(), ahead)?.station).toBe('Chip blue seam')
  expect(v.pick(new Vector3(), ahead.negate())).toBeUndefined()
  v.move.x = 1
  for (let i = 0; i < 180 && !v.field?.actions.includes('Chip copper crust'); i++) ship.step(1 / 30)
  v.stop()
  v.interact('Chip copper crust')
  expect(ship.samples.cargo?.in).toBe('Suit')
  v.use('Return to hatch')
  run(22)
  expect(v.airlock.sealed).toBeTrue()
  expect(ship.samples.cargo?.in).toBe('Asteria')
  ship.changeSeat()
  const copy = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  expect(copy.visitor.locked).toBeTrue()
  copy.paused = false
  copy.samples.use('Analyse sample')
  for (let i = 0; i < 50; i++) copy.step(.1)
  expect(copy.samples.cargo).toBeUndefined()
  expect(copy.samples.readings()[0]?.world).toBeUndefined()
  expect(copy.voyage.records(copy).some(r => r.title.includes('Copper crust'))).toBeTrue()
  expect(copy.rate).toBe(100)
  const log = copy.samples.visitorLog
  const core = copy.samples.records[0]!
  for (let i = 0; i < 64; i++) {
    copy.samples.cargo = { core: { ...core, world: 'mars', site: '' }, in: 'Analyser', progress: 0 }
    copy.samples.step(5)
  }
  expect(copy.samples.records.some(c => c.world === 'visitor')).toBeFalse()
  const restored = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(copy)))))
  expect(restored.samples.visitorLog).toBe(log)
})
