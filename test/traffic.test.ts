import { expect, test } from 'bun:test'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function pilot() {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'moon')
  ship.rate = 100
  return ship
}

test('stations orbit independently and a restored approach holds the same moving port', () => {
  const ship = pilot()
  ship.rockets = true
  const port = ship.traffic.find(p => p.host === ship.host)!
  const start = port.position.clone().sub(port.host.position)
  ship.track(port)
  ship.rendezvous(port)
  for (let i = 0; i < 80; i++) ship.step(0.05)
  const moved = port.position.clone().sub(port.host.position)
  expect(moved.distanceTo(start)).toBeGreaterThan(500)
  expect(Math.abs(moved.length() - start.length())).toBeLessThan(3)
  const saved = readFlight(JSON.parse(JSON.stringify(saveFlight(ship))))
  const other = resumeFlight(new World(), saved)
  expect(other.contact?.position.equals(port.position)).toBe(true)
  expect(other.docking?.target).toBe(other.contact)
  other.paused = false
  for (let i = 0; i < 650 && other.docking?.phase !== 'On station'; i++) other.step(0.05)
  expect(other.docking?.phase).toBe('On station')
  expect(other.contact!.range(other)).toBeCloseTo(0.22, 3)
  expect(other.attitude.angleTo(other.contact!.attitude)).toBeLessThan(0.052)
  other.track()
  expect(other.docking).toBeUndefined()
  expect(other.contact).toBeUndefined()
})
