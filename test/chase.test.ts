import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'
import { SurveyCraft } from '../src/view/survey.ts'

const DT = 1 / 72

function flight() {
  const world = new World()
  world.update(9670, true)
  const ship = new Ship(world, 'earth')
  ship.arcade.enabled = ship.external = true
  ship.step(DT, true)
  return ship
}
const run = (ship: Ship, seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds / DT; i++) { each?.(); ship.step(DT, true) }
}
const nose = (ship: Ship) => new Vector3(0, 0, -1).applyQuaternion(ship.attitude)
const up = (ship: Ship) => new Vector3(0, 1, 0).applyQuaternion(ship.view)
/** A hand held still in the seat, seen from the pilot's place behind the ship. */
const point = (ship: Ship, x: number, y: number, z: number) => {
  const way = ship.course = new Vector3(x, y, z).normalize().applyQuaternion(ship.view)
  ship.thrust.copy(way).applyQuaternion(ship.attitude.clone().invert())
}

test('in chase view the ship flies where a hand points and stops when it lets go', () => {
  const ship = flight(), way = new Vector3(0.4, 0.5, -1).normalize().applyQuaternion(ship.view)
  const from = ship.position.clone().sub(ship.host.position)
  run(ship, 2, () => {
    ship.course = way.clone()
    ship.thrust.copy(way).applyQuaternion(ship.attitude.clone().invert())
  })
  expect(nose(ship).angleTo(way)).toBeLessThan(0.02)
  const moved = ship.position.clone().sub(ship.host.position).sub(from)
  expect(moved.length()).toBeGreaterThan(100)
  expect(moved.angleTo(way)).toBeLessThan(0.05)
  ship.course = undefined
  ship.thrust.setScalar(0)
  run(ship, 3)
  expect(ship.arcade.velocity.length()).toBeLessThan(0.1)
})

test('the headset view turns after the ship without pitching or rolling', () => {
  const ship = flight(), level = up(ship)
  run(ship, 4, () => point(ship, 1, 0.8, -1))
  expect(up(ship).angleTo(level)).toBeLessThan(1e-3)
  // held to the side, a hand keeps turning the ship and the view with it
  expect(nose(ship).applyQuaternion(ship.view.clone().invert()).y).toBeGreaterThan(0.4)
  ship.course = undefined
  ship.thrust.setScalar(0)
  run(ship, 6)
  const lead = nose(ship).applyQuaternion(ship.view.clone().invert())
  expect(Math.abs(Math.atan2(lead.x, -lead.z))).toBeLessThan(0.12)
})

test('snap turns move the view in steps', () => {
  const ship = flight()
  ship.snapTurns = true
  const views = new Set<string>()
  run(ship, 2, () => { point(ship, 0.7, 0, -1); views.add(ship.view.toArray().map(n => n.toFixed(4)).join()) })
  expect(views.size).toBeGreaterThan(1)
  expect(views.size).toBeLessThan(7)
})

test('the view levels with a world on the way down', () => {
  const ship = flight(), { host } = ship
  const out = ship.position.clone().sub(host.position).normalize()
  ship.position.copy(host.position).addScaledVector(out, host.body.radius * 1.3)
  expect(up(ship).angleTo(out)).toBeGreaterThan(1)
  run(ship, 12)
  expect(up(ship).angleTo(ship.position.clone().sub(host.position))).toBeLessThan(0.02)
})

test('Level horizon brings the view and the ship level with the local world, then lets go', () => {
  const ship = flight()
  ship.levelFlight()
  run(ship, 10)
  const out = ship.position.clone().sub(ship.host.position)
  expect(up(ship).angleTo(out)).toBeLessThan(0.05)
  expect(Math.abs(nose(ship).angleTo(out) - Math.PI / 2)).toBeLessThan(0.05)
  expect(ship.arcade.leveling).toBeFalse()
})

test('one flick of a snap turn takes the view along', () => {
  const ship = flight(), before = ship.view.clone()
  ship.snapTurns = true
  ship.steer(0, Math.PI / 6)
  run(ship, 0.1)
  expect(ship.view.angleTo(before)).toBeCloseTo(Math.PI / 6, 3)
})

test('leaving a dock eases the view to the new horizon', () => {
  const ship = flight(), port = ship.traffic.find(craft => craft.role === 'Station')!
  ship.moored = ship.contact = port
  port.place(ship, port.captureRange(ship))
  ship.centerView()
  run(ship, 1)
  const { cuts } = ship.chase!
  ship.undock()
  expect(ship.moored).toBeUndefined()
  let last = ship.view.clone(), most = 0
  run(ship, 5, () => { most = Math.max(most, ship.view.angleTo(last)); last = ship.view.clone() })
  expect(most).toBeLessThan(0.02)
  expect(ship.chase!.cuts).toBe(cuts)
})

test('in Orbital the ship rolls and the view does not', () => {
  const ship = flight(), level = up(ship)
  ship.setArcade(false)
  run(ship, 1, () => ship.turn.set(0, 0, 0.6))
  ship.turn.setScalar(0)
  run(ship, 2)
  expect(up(ship).angleTo(level)).toBeLessThan(1e-3)
  expect(new Vector3(0, 1, 0).applyQuaternion(ship.attitude).angleTo(level)).toBeGreaterThan(0.4)
})

test('the ship keeps its attitude while a burn is planned', () => {
  const ship = flight()
  run(ship, 1, () => point(ship, 0.3, 0.5, -1))
  ship.planBurn()
  expect(ship.planning).toBeDefined()
  const held = ship.attitude.clone()
  run(ship, 1)
  expect(ship.attitude.angleTo(held)).toBeLessThan(1e-6)
})

test('the chosen view outlasts a walk and a new encounter, and a screen keeps its own', () => {
  const ship = flight()
  ship.prefersChase = true
  ship.changeSeat()
  expect(ship.external).toBeFalse()
  ship.changeSeat()
  expect(ship.external).toBeTrue()
  ship.arrive(ship.world.get('mars'))
  expect(ship.external).toBeTrue()
  ship.step(DT, false)
  expect(ship.chase).toBeUndefined()
})

test('a survey ship flies where a hand points, with the view level behind it', () => {
  const craft = new SurveyCraft(0.6, 0.3), { attitude } = craft.tail
  const level = new Vector3(0, 1, 0).applyQuaternion(attitude)
  const way = craft.course = new Vector3(1, 0.6, -1).normalize().applyQuaternion(attitude)
  for (let i = 0; i < 4 / DT; i++) craft.step(DT)
  expect(new Vector3(0, 0, -1).applyQuaternion(craft.hull).angleTo(way)).toBeLessThan(0.01)
  expect(new Vector3(0, 1, 0).applyQuaternion(attitude).angleTo(level)).toBeLessThan(1e-3)
  const lead = way.clone().applyQuaternion(attitude.clone().invert())
  expect(Math.abs(Math.atan2(lead.x, -lead.z))).toBeLessThan(0.12)
})
