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

test('both hulls stay latched under manual inputs, can be serviced and push clear on release', () => {
  for (const shuttle of [false, true]) {
    const ship = pilot()
    ship.systems.mode(true)
    if (shuttle) ship.launch()
    const port = ship.traffic.find(p => p.host === ship.host)!
    ship.track(port)
    port.place(ship, 0.22)
    ship.finiteFuel = true
    ship.systems.hull = 0.4
    ship.systems.tank.fuel *= 0.5
    ship.dock(port, shuttle)
    if (shuttle) ship.thrust.z = -1
    for (let i = 0; i < 80 && ship.docking; i++) ship.step(0.1)
    expect(ship.moored).toBe(port)
    expect(ship.systems.tank.fraction).toBeLessThan(0.5)
    ship.thrust.x = 1
    ship.jump()
    ship.toggleWarp()
    ship.command('Land')
    for (let i = 0; i < 50; i++) ship.step(0.1)
    expect(ship.jumpTime).toBe(0)
    expect(ship.drive.active).toBe(false)
    expect(ship.autopilot).toBeNull()
    expect(port.speed(ship)).toBe(0)
    expect(port.offset(ship).length()).toBeLessThan(0.001)
    ship.service()
    ship.refuel()
    expect(ship.systems.hull).toBe(1)
    expect(ship.systems.tank.fraction).toBe(1)
    const copy = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
    expect(copy.moored?.name).toBe(port.name)
    copy.undock()
    expect(copy.contact!.speed(copy)).toBeCloseTo(0.0015, 6)
    copy.paused = false
    copy.step(0.02)
    expect(copy.contact!.offset(copy).z).toBeGreaterThan(2.9)
    expect(copy.thrust.lengthSq()).toBe(0)
  }
})

test('a courier in an eccentric orbit can be intercepted and followed without capturing it as a port', () => {
  const ship = pilot()
  ship.rockets = true
  const courier = ship.traffic.find(p => p.role === 'Courier')!
  const start = courier.position.distanceTo(courier.host.position)
  ship.track(courier)
  ship.rendezvous(courier)
  for (let i = 0; i < 400; i++) ship.step(0.05)
  expect(courier.position.distanceTo(courier.host.position)).toBeGreaterThan(start + 150)
  expect(courier.range(ship)).toBeCloseTo(0.12, 3)
  expect(courier.speed(ship)).toBeLessThan(0.0005)
  ship.dock(courier)
  expect(ship.docking?.phase).toBe('On station')
  expect(ship.docking?.meet).toBe(true)
})
