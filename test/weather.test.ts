import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { Heights } from '../src/sim/elevation.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { Ship } from '../src/sim/ship.ts'
import { canFlyPass, PASSES, stormAt, type Pass } from '../src/sim/weather.ts'
import { World } from '../src/sim/world.ts'

const sea = new Heights(new Int16Array(32))

function flight() {
  const world = new World()
  world.update(9856.5, true)
  const ship = new Ship(world, 'moon')
  ship.setArcade(true)
  return ship
}

function jump(ship: Ship, name: Pass['title']) {
  const pass = PASSES.find(p => p.title === name)!
  ship.flyPass(pass, pass.id === 'earth' ? sea : undefined)
  for (let i = 0; i < 42; i++) ship.step(.05)
  expect(ship.host.body.id).toBe(pass.id)
}

test('assisted reentry heats, cools and stops above the ocean at high clock rates, with manual takeover', () => {
  const ship = flight()
  ship.rate = 100
  jump(ship, 'Earth reentry')
  let plasma = 0
  for (let i = 0; i < 1300; i++) {
    ship.step(.05, true)
    plasma = Math.max(plasma, ship.systems.space.plasma)
  }
  expect(plasma).toBeGreaterThan(.9)
  expect(ship.systems.space.plasma).toBe(0)
  expect(ship.ground!.water).toBeTrue()
  expect(ship.ground!.height).toBeCloseTo(.25, 2)
  expect(ship.arcade.entering).toBeFalse()
  expect(ship.impact).toBeFalsy()
  expect(ship.rate).toBe(100)
  ship.weather.earth = 'Clear'
  jump(ship, 'Earth reentry')
  expect(ship.arcade.entering).toBeTrue()
  expect(ship.weather.earth).toBe('Clear')
  const over = ship.ground!.local.clone()
  ship.steer(0, .03)
  for (let i = 0; i < 20; i++) ship.step(.05)
  expect(ship.arcade.entering).toBeFalse()
  expect(ship.arcade.velocity.length()).toBe(0)
  expect(ship.ground!.local.distanceTo(over)).toBeLessThan(1e-6)
})

test('storms respect the water inventory, and saved preferences are independent on each world', () => {
  const ship = flight()
  ship.target = ship.world.get('mars')
  expect(ship.weatherWorld).toBe('mars')
  jump(ship, 'Thunderheads')
  const up = ship.ground!.local, earth = ship.host.body
  expect(stormAt(earth, up, ship.world.ut, ship.weather.earth)).toBe(1)
  const dry = { ...earth, temperature: 288, environment: { gas: 10300, water: 0, co2: .00042 } }
  expect(stormAt(dry, up, ship.world.ut, 'Storm')).toBe(0)
  jump(ship, 'Methane rain')
  ship.cycleWeather()
  ship.cycleWeather()
  const data = JSON.parse(JSON.stringify(saveFlight(ship)))
  const saved = resumeFlight(new World(), readFlight(data))
  expect(saved.weather).toEqual({ mars: 'Local', earth: 'Storm', titan: 'Clear' })
  delete data.exploration.earth
  delete data.exploration.titan
  data.exploration.marsDust = 'Storm'
  const legacy = resumeFlight(new World(), readFlight(data))
  expect(legacy.weather).toEqual({ mars: 'Storm', earth: 'Local', titan: 'Local' })
})

test('a ship below Jupiter’s equatorial radius can fly over the Red Spot until it crosses the actual cloud surface', () => {
  const ship = flight()
  ship.systems.mode(true)
  expect(canFlyPass(ship, PASSES.find(p => p.id === 'jupiter')!)).toBeFalse()
  ship.systems.mode(false)
  jump(ship, 'Great Red Spot')
  const jupiter = ship.host, up = new Vector3().subVectors(ship.position, jupiter.position).normalize()
  ship.position.addScaledVector(up, 75 - ship.altitude)
  ship.step(.05)
  expect(ship.position.distanceTo(jupiter.position)).toBeLessThan(jupiter.body.radius)
  expect(ship.impact).toBeFalsy()
  expect(ship.clearance).toBeCloseTo(75)
  expect(ship.systems.space.density).toBeGreaterThan(0)
  ship.launch()
  expect(ship.mothership).toBeUndefined()
  ship.setArcade(false)
  for (let i = 0; i < 4; i++) ship.step(.05)
  expect(ship.navigation.danger?.body).toBe(jupiter)
  ship.velocity.addScaledVector(up, -100)
  for (let i = 0; i < 20; i++) ship.step(.05)
  expect(ship.impact).toBe(jupiter)
  expect(ship.altitude).toBeCloseTo(0)
})

test('a combat speed limit never brings storm winds or drag into orbit', () => {
  const world = new World()
  world.update(9856.5, true)
  const ship = new Ship(world, 'earth')
  ship.setArcade(true)
  ship.weather.earth = 'Storm'
  ship.weapons.toggleDrill()
  ship.thrust.x = 1
  for (let i = 0; i < 60; i++) ship.step(.05)
  const right = new Vector3(1, 0, 0).applyQuaternion(ship.attitude)
  expect(ship.systems.space.density).toBe(0)
  expect(ship.arcade.velocity.dot(right)).toBeCloseTo(1.8)
  expect(ship.arcade.velocity.angleTo(right)).toBeLessThan(1e-5)
})
