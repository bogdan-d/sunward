import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { ASSAY_PANEL } from '../src/sim/interior.ts'
import { EXPEDITIONS } from '../src/sim/missions.ts'
import { Ship } from '../src/sim/ship.ts'
import { Site } from '../src/sim/site.ts'
import { World } from '../src/sim/world.ts'

function run(ship: Ship, seconds: number) {
  for (let i = 0; i < Math.round(20 * seconds); i++) ship.step(.05)
}

function land(shuttle = false) {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'europa')
  if (shuttle) ship.launch()
  const job = EXPEDITIONS.find(j => j.id === 'europa')!
  ship.missions.accept(ship, job)
  ship.survey.start()
  ship.survey.step(ship, 3)
  ship.site = new Site(ship.host, new Vector3(1, 0, 0), job.local)
  ship.site.searching = false
  ship.rate = 100
  ship.command('Land')
  for (let i = 0; i < 1800 && !ship.landed; i++) ship.step(.05)
  expect(ship.landed).toBeTrue()
  ship.walk()
  ship.samples.deploy()
  return ship
}

const load = (ship: Ship) => resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))

test('the drill stays outside until collected, and the lab resumes a paused analysis tied to its expedition', () => {
  const ship = land()
  run(ship, 1)
  expect(ship.walker!.action).not.toBe('Collect sample')
  ship.walk()
  ship.samples.use('Analyse sample')
  expect(ship.samples.analysing).toBeFalse()
  const copy = load(ship)
  expect(copy.samples.field?.progress).toBeCloseTo(1 / 3)
  copy.walk()
  run(copy, 2.2)
  expect(copy.walker!.action).toBe('Collect sample')
  const up = copy.walker!.up, at = up.clone()
  up.negate()
  copy.interact()
  expect(copy.samples.cargo?.in).toBe('Drill')
  up.copy(at)
  copy.interact()
  expect(copy.samples.cargo?.in).toBe('Suit')
  copy.walker!.plant()
  expect(copy.missions.stage).toBe('Return')
  copy.walk()
  copy.changeSeat()
  const room = copy.interior!, panel = ASSAY_PANEL
  room.deck = 'Science lab'
  room.angles.set(0, 0, 0)
  room.position.set(0, .32, 1)
  const aim = new Vector3(0, panel.y + panel.height / 2 - panel.top - panel.row / 2, panel.z).sub(room.position).normalize()
  const hit = room.pick(new Vector3(), aim)
  expect(hit?.station).toBe('Analyse sample')
  room.use(hit!.station)
  run(copy, 1)
  copy.changeSeat()
  const saved = load(copy)
  run(saved, 7)
  expect(saved.samples.cargo?.progress).toBeCloseTo(.25)
  saved.paused = false
  run(saved, 3.2)
  expect(saved.samples.cargo).toBeUndefined()
  const [reading] = saved.samples.readings()
  expect(reading?.title).toBe('Core · Ice camp')
  expect(reading?.local.toArray()).toEqual(ship.samples.local.toArray())
  expect(load(saved).samples.readings()).toEqual([reading!])
  saved.walk()
  saved.samples.deploy()
  saved.walk()
  expect(saved.samples.field).toBeDefined()
  expect(saved.samples.selected).toBeUndefined()
  saved.lab.run('Reset flight')
  expect(saved.samples.records).toHaveLength(0)
})

test('shuttle cargo must be docked with Asteria to reach the analyser', () => {
  const ship = land(true)
  run(ship, 3.1)
  ship.interact()
  ship.walk()
  const copy = load(ship)
  expect(copy.samples.cargo?.in).toBe('Kestrel')
  copy.paused = false
  copy.samples.use('Analyse sample')
  expect(copy.samples.analysing).toBeFalse()
  copy.jump(copy.mothership)
  run(copy, 2.05)
  copy.dock()
  run(copy, 4)
  expect(copy.samples.cargo?.in).toBe('Asteria')
  copy.samples.use('Analyse sample')
  run(copy, 4.1)
  expect(copy.samples.records).toHaveLength(1)
})
