import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'
import { PORTS } from '../src/sim/wormhole.ts'
import { readFlight, resumeFlight, saveBlock, saveFlight } from '../src/sim/flight-save.ts'

function flight() {
  const world = new World()
  world.update(9856.5, true)
  const ship = new Ship(world, 'moon')
  ship.setArcade(true)
  ship.rate = 100
  return ship
}

function step(ship: Ship, frames: number) {
  for (let i = 0; i < frames; ++i) ship.step(.05)
}

test('guided passages pause on both sides, preserve time settings and release into a circular orbit', () => {
  for (const id of PORTS) {
    const ship = flight(), { world } = ship, start = world.ut
    const to = world.get(id === 'earth' ? 'saturn' : 'earth')
    ship.openWormhole(id)
    step(ship, 180)
    expect(ship.host.body.id).toBe(id)
    const p = ship.wormhole!.progress
    expect(p).toBeGreaterThan(0)
    ship.paused = true
    step(ship, 90)
    expect(ship.wormhole!.progress).toBe(p)
    expect(saveBlock(ship)).toContain('jump')
    ship.paused = false
    step(ship, 80)
    expect(ship.host).toBe(to)
    expect(ship.target).toBe(to)
    expect(ship.wormhole!.progress).toBeGreaterThan(.5)
    expect(world.ut).toBe(start)
    step(ship, 61)
    expect(ship.jumpTime).toBe(0)
    expect(ship.rate).toBe(100)
    expect(ship.wormhole!.near.host).toBe(to)
    expect(ship.altitude).toBeGreaterThan(to.body.radius * 2)
    const v = ship.velocity.clone().sub(world.velocity(to.body.id))
    const r = ship.position.clone().sub(to.position)
    expect(v.lengthSq()).toBeCloseTo(to.body.gm! / r.length(), 2)
    expect(Math.abs(v.clone().normalize().dot(r.normalize()))).toBeLessThan(.001)
    expect(ship.impact).toBeNull()
  }
})

test('manual Arcade flight crosses the moving mouth and can turn back through the same link', () => {
  const ship = flight()
  ship.openWormhole('earth', false)
  step(ship, 50)
  expect(ship.jumpTime).toBe(0)
  expect(ship.arcade.active).toBeTrue()
  for (const from of PORTS) {
    const gate = ship.wormhole!
    expect(gate.near.host.body.id).toBe(from)
    const to = gate.far.host
    if (from === 'earth') ship.steer(1.4, 3.08, 0)
    expect(ship.canFaceWormhole).toBeTrue()
    ship.faceTarget('wormhole')
    for (let i = 0; i < 110 && ship.arcade.facing; ++i) ship.step(.04, true)
    expect(ship.arcade.facing).toBeFalse()
    ship.thrust.z = -1
    for (let i = 0; i < 80 && !gate.active; ++i) ship.step(.04)
    expect(gate.active).toBeTrue()
    expect(ship.thrust.lengthSq()).toBe(0)
    step(ship, 182)
    expect(gate.active).toBeFalse()
    expect(ship.host).toBe(to)
    expect(ship.impact).toBeNull()
  }
})

test('a saved approach keeps both mouths in place and the pilot can still fly through', () => {
  const ship = flight()
  ship.openWormhole('saturn', false)
  step(ship, 120)
  const file = JSON.parse(JSON.stringify(saveFlight(ship)))
  const restored = resumeFlight(new World(), readFlight(file))
  const gate = restored.wormhole!
  expect(gate.near.id).toBe('saturn')
  expect(gate.near.offset.distanceTo(ship.wormhole!.near.offset)).toBeLessThan(1e-8)
  expect(gate.far.offset.distanceTo(ship.wormhole!.far.offset)).toBeLessThan(1e-8)
  restored.paused = false
  restored.thrust.z = -1
  step(restored, 70)
  expect(gate.active).toBeTrue()
  file.wormhole.near = [0, 0, 0]
  expect(() => readFlight(file)).toThrow('Invalid flight save')
})

test('a fast glancing approach misses outside the rim, while an intersecting step stops at first contact', () => {
  const ship = flight()
  ship.openWormhole('saturn', false)
  step(ship, 41)
  const gate = ship.wormhole!, { offset, radius, host } = gate.near
  const sweep = (height: number) => {
    const previous = new Vector3(-3 * radius, height, 0).add(offset)
    ship.position.copy(host.position).add(previous).addScaledVector(new Vector3(1,0,0), 6 * radius)
    return gate.crosses(ship, previous)
  }
  expect(sweep(radius + .1)).toBeFalse()
  expect(sweep(radius - .1)).toBeTrue()
  expect(ship.position.distanceTo(host.position.clone().add(offset))).toBeCloseTo(radius, 5)
})

test('skipping the crossing lands on the correct side once and a regular jump clears the route', () => {
  for (const frames of [80, 259]) {
    const ship = flight()
    ship.openWormhole('saturn')
    step(ship, frames)
    ship.paused = true
    ship.finishWormhole()
    expect(ship.paused).toBeTrue()
    expect(ship.host.body.id).toBe('earth')
    expect(ship.jumpTime).toBe(0)
    expect(ship.wormhole).toBeUndefined()
    ship.openWormhole('earth', false)
    step(ship, 41)
    ship.jump()
    expect(ship.wormhole).toBeUndefined()
  }
})
