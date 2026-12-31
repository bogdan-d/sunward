import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { BOW, HATCH, hullDistance } from '../src/sim/plating.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

const centre = BOW - .71 * 17.5

test('airlock, deck, keel and both engine assemblies are solid with open space between them', () => {
  const p = new Vector3(), n = new Vector3()
  expect(hullDistance(p.set(0, .32, HATCH))).toBeLessThan(0)
  expect(hullDistance(p.set(0, .32, HATCH - 1.4), n)).toBeWithin(1, 1.3)
  expect(n.z).toBeCloseTo(-1)
  expect(hullDistance(p.set(0, 5, centre))).toBeLessThan(0)
  expect(hullDistance(p.set(0, 9.3, centre), n)).toBeWithin(.6, .9)
  expect(n.y).toBeCloseTo(1)
  expect(hullDistance(p.set(0, -5, BOW + 5))).toBeLessThan(0)
  for (const side of [-1, 1]) {
    expect(hullDistance(p.set(side * 17, .8, centre))).toBeLessThan(0)
    expect(hullDistance(p.set(side * 8, 0, BOW + 12))).toBeLessThan(0)
    expect(hullDistance(p.set(side * 15.4, 4.4, BOW + 28))).toBeLessThan(0)
    expect(hullDistance(p.set(side * 9, 3, BOW + 21))).toBeGreaterThan(3)
  }
})

function walker() {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'earth')
  ship.changeSeat()
  const cabin = ship.interior!
  cabin.eva = true
  cabin.angles.set(0, 0, 0)
  return cabin
}

test('holding a stride carries the walker over the rim onto the underside without rolling the view', () => {
  const v = walker(), { boots, velocity } = v.suit
  v.position.set(9, 4.52, centre)
  v.move.x = 1
  const view = v.angles.clone()
  boots.toggle()
  let farthest = 0, closest = Infinity
  for (let i = 0; i < 16 * 60; i++) {
    v.move.z = .087 * Math.sin(i / 9)
    boots.step(1 / 60)
    farthest = Math.max(farthest, v.position.x)
    closest = Math.min(closest, hullDistance(v.position))
  }
  expect(closest).toBeGreaterThan(1)
  expect(farthest).toBeGreaterThan(18)
  expect(v.position.x).toBeLessThan(12)
  expect(v.position.y).toBeLessThan(-3)
  expect(v.angles.equals(view)).toBeTrue()

  boots.toggle()
  expect(velocity.x).toBeLessThan(-1)
  expect(velocity.y).toBeLessThan(0)
  v.position.addScaledVector(velocity, .5)
  boots.toggle()
  expect(boots.active).toBeTrue()
  expect(velocity.length()).toBe(0)
})

test('grip rounds the first corner and a deliberate push leaves the rail', () => {
  const v = walker()
  v.position.set(1.29, .3, -4.66)
  v.use('Grab rail')
  v.move.x = 1
  for (let i = 0; i < 80; i++) v.step(1/60)
  v.move.set(0, 0, 1)
  for (let i = 0; i < 180; i++) v.step(1/60)
  expect(v.suit.holds.active).toBeTrue()
  expect(v.position.z).toBeGreaterThan(-2)
  expect(hullDistance(v.position)).toBeGreaterThan(.6)
  v.use('Push off')
  expect(v.suit.holds.active).toBeFalse()
  expect(v.suit.velocity.z).toBeGreaterThan(2)
})

test('looking directly at the hatch, walk up the face and across the roof onto the saucer', () => {
  const v = walker(), { boots } = v.suit
  v.position.set(0, .32, HATCH - 5)
  boots.toggle()
  expect(boots.active).toBeFalse()
  v.position.z = HATCH - 1.4
  v.angles.y = Math.PI
  v.move.z = -1
  boots.toggle()
  for (let i = 0; i < 300; i++) boots.step(1 / 30)
  expect(v.position.z).toBeGreaterThan(5)
  expect(v.position.y).toBeGreaterThan(3)
  expect(hullDistance(v.position)).toBeWithin(1.3, 1.5)
})
