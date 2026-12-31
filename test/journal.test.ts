import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Heights } from '../src/sim/elevation.ts'
import { jezero } from '../src/sim/expeditions.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { archive, readings, retired } from '../src/sim/journal.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

function flight() {
  const world = new World()
  world.update(9800, true)
  return new Ship(world, 'moon')
}

function resume(ship: Ship) {
  return resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
}

test('replaying a case keeps the prior decision and the return point in the saved journal', () => {
  const ship = flight()
  ship.lost.load({ stage: 'recovered', scans: 3 })
  ship.lost.decide('seal')
  const decision = ship.lost.log
  ship.flyPass(jezero, new Heights(new Int16Array(gunzipSync(readFileSync('public/data/mars-heights.bin')).buffer)))
  for (let i = 0; i < 44; i++) ship.step(.05)
  expect(ship.lost.finished).toBeFalse()
  const pad = ship.ground!.local.toArray()
  ship.walk()
  const visit = ship.voyage.visits.find(v => v.world === 'mars')!
  expect(visit.pad).toEqual(pad)
  ship.liftOff()
  ship.target = ship.world.get('moon')
  ship.jump()
  for (let i = 0; i < 44; i++) ship.step(.05)
  const copy = resume(ship)
  expect(copy.voyage.visits.find(v => v.world === 'mars')).toEqual(visit)
  expect(copy.voyage.records(copy).filter(e => e.detail === decision).map(e => e.title)).toEqual(['Prior · Jezero · Decision'])
})

test('replaying the freighter case never archives an unfinished Saturn signal', () => {
  const ship = flight(), { story } = ship.missions
  story.restore({ circuit: 'powered', log: true, recorder: true, sampled: true, choice: 'isolate', complete: true })
  for (const action of ['3 ticks', '1 2 7', '2 6']) ship.echoes.use(action)
  const unfinished = ship.echoes.log
  ship.voyage.preserve(ship, 'freighter')
  story.use('Replay', null)
  story.use('Restart', null)
  ship.echoes.inspect()
  ship.echoes.use('Answer')
  const rows = ship.voyage.records(ship)
  expect(rows.some(row => row.title.startsWith('Prior · '))).toBeTrue()
  expect(rows.some(row => row.detail === unfinished)).toBeFalse()
  expect(rows.some(row => row.detail === ship.echoes.log)).toBeTrue()
})

test('Places counts a wormhole exit and a close approach inside another planet’s gravity', () => {
  const ship = flight()
  ship.openWormhole('earth')
  for (let i = 0; i < 400; i++) ship.step(.05)
  expect(ship.voyage.visits.at(-1)?.world).toBe('saturn')
  ship.target = ship.world.get('amalthea')
  ship.position.copy(ship.target.position).y += 2 * ship.target.body.radius
  ship.world.motion('amalthea', ship.velocity)
  ship.step(.05)
  expect(ship.host.body.id).toBe('jupiter')
  expect(ship.voyage.visits.at(-1)?.world).toBe('amalthea')
})

test('an asteroid stays historical after an impact, a save and the next launch using the same slot', () => {
  const ship = flight()
  function jump() {
    ship.jump()
    for (let i = 0; i < 44; i++) ship.step(.05)
  }
  ship.lab.run('Fire asteroid')
  const id = ship.target.body.id
  jump()
  ship.target = ship.world.get('earth')
  jump()
  ship.rate = 100
  for (let i = 0; i < 60 && ship.world.get(id).exists; i++) ship.step(.05)
  expect(ship.world.get(id).exists).toBeFalse()
  const copy = resume(ship)
  const visit = copy.voyage.visits.find(v => v.world === id)!
  expect(visit.name).toBe('Asteroid')
  copy.lab.run('Fire asteroid')
  expect(copy.target.body.id).toBe(id)
  expect(retired(copy, id, visit.ut)).toBeTrue()
  copy.jump()
  for (let i = 0; i < 44; i++) copy.step(.05)
  expect(copy.voyage.visits.filter(v => v.world === id)).toHaveLength(2)
})

test('only completed measurements survive a change of target and a flight save', () => {
  const ship = flight()
  ship.survey.start()
  ship.survey.step(ship, 1)
  expect(readings(ship)).toEqual([])
  expect(archive(ship)).toEqual([])
  ship.survey.step(ship, 2)
  ship.target = ship.world.get('mars')
  const receiver = ship.missions.signal.page(ship)
  receiver.entries.find(e => e.text === 'Tune assist')!.press()
  receiver.actions.find(e => e.text === 'Record bearing')!.press()
  ship.umbra.load({ probes: [[0, 20]], open: false, tuned: 0 })
  ship.europa.load({ scans: 2, progress: 0 })
  const rows = readings(ship)
  expect(rows[0]?.world).toBe('moon')
  expect(rows[0]?.detail).toContain('1.624 m/s²')
  expect(rows.find(r => r.detail.includes('Bearing'))?.title).toBe('Distress signal')
  expect(rows.filter(r => r.world === 'europa').map(r => r.title)).toEqual(['East gauge'])
  expect(rows.filter(r => r.world === 'moon' && r.fiction).map(r => r.detail)).toEqual([expect.stringContaining(ship.umbra.ranges[0]!.toFixed(1) + ' ms')])
  expect(readings(resume(ship))).toEqual(rows)
  expect(archive(ship)).toEqual([])
})

test('reviewing the archive leaves the helm on its page and preserves the full recovered text', () => {
  const ship = flight(), { story } = ship.missions
  story.restore({ circuit: 'powered', log: true, recorder: false, sampled: true, choice: 'isolate', complete: false })
  story.use('Review', null)
  story.use('Next', null)
  const page = story.page(null)
  const entries = archive(ship)
  expect(story.page(null)).toEqual(page)
  expect(entries.map(e => e.detail).join(' ')).toContain(page.tip)
  expect(entries.some(e => e.title.includes('Flight recorder'))).toBeFalse()
  expect(entries.some(e => e.title.includes('Hold isolated'))).toBeTrue()
  expect(entries.some(e => e.detail.includes('Evidence filed'))).toBeFalse()
  story.use('Close', null)
  story.use('File evidence', null)
  const filed = archive(resume(ship))
  expect(filed.map(e => e.detail).join(' ')).toContain(story.page(null).tip)
  expect(filed.every(e => e.fiction && e.title.length <= 25 && e.detail.length <= 145)).toBeTrue()
})

test('site keys, relay bits and tuned traces unlock only the corresponding records', () => {
  const ship = flight()
  ship.finds.add('apollo12')
  ship.finds.add('cave-vein')
  ship.lost.load({ stage: 'flight', scans: 2 })
  ship.umbra.load({ probes: [[0, 20], [21, -11], [-19, -10]], open: true, tuned: 1 })
  const entries = archive(resume(ship))
  expect(entries.filter(e => !e.fiction).map(e => e.title)).toEqual(['Apollo 12'])
  expect(entries.filter(e => e.fiction && e.world === 'moon').map(e => e.title)).toEqual(['Lunar trace 1'])
  expect(entries.filter(e => e.world === 'mars').map(e => e.title)).toEqual([
    'Jezero cave · vein', 'Crawler memory', 'Saffron · Bunk message', 'Jezero · Relay 2',
  ])
})

test('decisions keep earlier evidence and distinguish partial evacuation from a completed rescue', () => {
  const ship = flight(), { light } = ship.missions
  ship.lost.load({ stage: 'recovered', scans: 3 })
  const tape = ship.lost.log
  ship.lost.decide('seal')
  ship.europa.load({ scans: 3, progress: 1, record: 'silent' })
  ship.umbra.load({ probes: [[0, 20], [21, -11], [-19, -10]], open: true, tuned: 3, choice: 'rest' })
  light.load(ship, { seconds: 100, screen: 0, retrieved: false, watch: { phase: 'evac', lamp: true, away: ['stores'] } }, false)
  const entries = archive(resume(ship))
  const text = entries.map(e => e.detail).join(' ')
  for (const log of [tape, ship.lost.log, ship.europa.log, ship.umbra.log]) expect(text).toContain(log)
  expect(text).toContain('1/5 aboard Asteria · Val')
  expect(entries.some(e => e.title.includes('Orbit stable'))).toBeFalse()
})
