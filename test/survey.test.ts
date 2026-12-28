import { expect, test } from 'bun:test'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

test('pointing and pause gate the exposure, with a mid-scan save and a body-fixed landing fix', () => {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'moon')
  ship.rate = 100
  ship.survey.start()
  for (let i = 0; i < 10; i++) ship.step(0.1)
  expect(ship.survey.progress).toBeCloseTo(1 / 3)
  const q = ship.attitude.clone()
  ship.steer(0, Math.PI, 0)
  ship.step(0.1)
  expect(ship.survey.progress).toBeCloseTo(1 / 3)
  ship.attitude.copy(q)
  const copy = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  copy.step(0.1)
  expect(copy.survey.progress).toBeCloseTo(1 / 3)
  copy.paused = false
  for (let i = 0; i < 32 && copy.survey.active; i++) copy.step(0.1)
  const scan = copy.survey.log.get('moon')!
  expect(scan.ut).toBe(copy.world.ut)
  expect(scan.gravity).toBeCloseTo(1.62, 2)
  expect(scan.bar).toBe(0)
  expect(scan.flux).toBeGreaterThan(1250)
  expect(scan.flux).toBeLessThan(1450)
  const local = copy.position.clone().sub(copy.target.position).normalize().applyQuaternion(copy.target.spin.clone().invert())
  expect(scan.latitude).toBeCloseTo(Math.asin(local.y) * 180 / Math.PI, 6)
  expect(scan.longitude).toBeCloseTo(Math.atan2(-local.z, local.x) * 180 / Math.PI, 6)
  copy.survey.start()
  copy.target = copy.world.get('earth')
  expect(copy.survey.active).toBe(false)
  expect(copy.survey.signal(copy)).toContain('closer')
  expect(copy.rate).toBe(100)
})
