import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { flightReadings, trace } from '../src/sim/navigation.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function launch() {
  const world = new World()
  world.update(9800, true)
  return new Ship(world, 'earth')
}

test('the horizontal frame follows the tilted planet, independently of reference velocity', () => {
  const ship = launch(), earth = ship.reference
  ship.position.copy(earth.position).add(new Vector3(1e4, 0, 0).applyQuaternion(earth.spin))
  ship.attitude.copy(earth.spin)
  const east = flightReadings(ship)
  expect(east.heading).toBeCloseTo(90, 6)
  expect(east.pitch).toBeCloseTo(0, 6)
  expect(east.roll).toBeCloseTo(90, 6)
  ship.steer(0, 0, -Math.PI / 2)
  expect(flightReadings(ship).roll).toBeCloseTo(0, 6)
})

test('coast plot closes at orbital speed and stops at the predicted surface crossing after a burn', () => {
  const ship = launch(), earth = ship.reference
  const circle = flightReadings(ship)
  expect(circle.course!.near - earth.body.radius).toBeCloseTo(ship.altitude, 5)
  expect(circle.course!.far).toBeCloseTo(circle.p.length(), 5)
  expect(circle.course!.escape).toBeCloseTo(Math.SQRT2 * circle.v.length(), 5)
  expect(circle.danger).toBeNull()
  expect(trace(circle).at(-1)![0]).toBeCloseTo(circle.p.length(), 5)
  ship.position.copy(earth.position).z += earth.body.radius + 100
  ship.world.velocity('earth', ship.velocity).z -= 1
  const reading = flightReadings(ship)
  expect(reading.danger?.body).toBe(earth)
  // The chosen path misses the equator. Intersect the actual oblate surface at this latitude.
  const polar = new Vector3(0, 0, 1).applyQuaternion(earth.spin.clone().invert())
  polar.y /= 1 - earth.body.flattening!
  const contact = earth.body.radius / polar.length() + 0.0056
  expect(reading.eta).toBeCloseTo(100 + earth.body.radius - contact)
  expect(Math.hypot(...trace(reading).at(-1)!)).toBeCloseTo(contact, 4)
  ship.rate = 10
  let seconds = 0
  while (!ship.impact && seconds < 100) { ship.step(0.02); seconds += 0.2 }
  expect(Math.abs(seconds - reading.hit)).toBeLessThan(0.21)
})

test('an outbound escape has no future impact even with a buried periapsis, an incoming moon does', () => {
  const ship = launch(), earth = ship.reference
  ship.position.copy(earth.position).z += 10000
  ship.world.velocity('earth', ship.velocity).z += 20
  const reading = flightReadings(ship)
  expect(reading.course!.bound).toBe(false)
  expect(reading.danger).toBeNull()
  expect(reading.eta).toBe(Infinity)
  const moon = ship.world.get('moon')
  ship.position.copy(moon.position).z -= moon.body.radius + 50
  ship.world.velocity('moon', ship.velocity).z += 5
  const threat = flightReadings(ship).danger!
  expect(threat.body).toBe(moon)
  expect(threat.seconds).toBeCloseTo(10)
})
