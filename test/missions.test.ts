import { expect, test } from 'bun:test'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { EXPEDITIONS } from '../src/sim/missions.ts'
import { Ship } from '../src/sim/ship.ts'
import { LocalFrame } from '../src/sim/surface-nav.ts'
import { World } from '../src/sim/world.ts'

function pilot() {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'moon')
  ship.rate = 100
  return ship
}

test('field data needs a fresh scan, a nearby beacon on the right world and the correct receiving port', () => {
  const ship = pilot(), job = EXPEDITIONS[0]!, { missions } = ship
  missions.accept(ship, job)
  missions.plant(ship.host, job.local)
  missions.scanned('mars')
  expect(missions.stage).toBe('Scan')
  ship.survey.start()
  for (let i = 0; i < 32; i++) ship.step(0.1)
  expect(missions.stage).toBe('Beacon')
  const map = new LocalFrame(job.local, ship.host.body.radius)
  missions.plant(ship.host, map.point(31, 0))
  missions.plant(ship.world.get('mars'), job.local)
  expect(missions.stage).toBe('Beacon')
  missions.plant(ship.host, map.point(0, 29))
  const copy = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  expect(copy.missions.stage).toBe('Return')
  copy.missions.docked('Aurora')
  expect(copy.missions.completed.size).toBe(0)
  const base = copy.traffic.find(p => p.name === job.port)!
  base.place(copy, 0.22)
  copy.dock(base)
  copy.paused = false
  for (let i = 0; i < 90 && copy.docking; i++) copy.step(0.1)
  expect(copy.missions.completed.has(job.name)).toBe(true)
  expect(copy.missions.active).toBeUndefined()
})
