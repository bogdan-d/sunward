import { expect, test } from 'bun:test'
import { HeadsetTour, results, type Moment, type Stop } from '../src/view/headset-tour.ts'
import { Recorder } from '../src/view/recorder.ts'

const settled = () => new Promise((f) => setTimeout(f, 0))

function setup(stops: Stop[]) {
  const recorder = new Recorder(), seen: string[] = []
  let left = 0, fresh = 0
  const tour: HeadsetTour = new HeadsetTour(stops, { get tag() { return recorder.tag }, set tag(v) { recorder.tag = v }, get active() { return recorder.active },
    get count() { return recorder.count }, toggle: () => recorder.toggle(false), get notes() { return recorder.notes }, set notes(v) { recorder.notes = v } }, { changed: () => seen.push(tour.phase), leave: () => left++, fresh: () => fresh++ })
  let t = 0
  /** Run for so many seconds at 72 frames a second, late on purpose if asked. */
  const run = async (seconds: number, ms = 1000 / 72, moment: Moment = {}) => {
    for (let passed = 0; passed < seconds; passed += ms / 1000) {
      tour.tick(ms / 1000, moment)
      if (recorder.active) recorder.measure(t += ms, 3, 72, recorder.tag ?? 'Other', '', 900, 900, 900, { calls: 10, triangles: 100 })
      await Promise.resolve()
    }
    await settled()
  }
  return { tour, recorder, seen, run, left: () => left, fresh: () => fresh }
}

test('each scene is loaded, measured apart from its arrival, and followed by a question', async () => {
  let there = false
  const { tour, recorder, run, left, fresh } = setup([
    { name: 'Calm', begin: () => {} },
    { name: 'Storm', begin: (wait) => wait(() => there), settle: 2, measure: 3 },
  ])
  tour.start()
  await settled()
  expect(tour.phase).toBe('settling')
  // Nothing counts until the picture is back after the cut.
  await run(10, 1000 / 72, { dark: 1 })
  await run(10, 1000 / 72, { loading: true })
  expect([tour.phase, fresh()]).toEqual(['settling', 0])
  await run(6.1)
  expect([tour.phase, recorder.tag, recorder.active, fresh()]).toEqual(['measuring', 'Calm', true, 1])
  await run(8.1)
  expect([tour.phase, recorder.active]).toEqual(['asking', false])
  // It waits for an answer as long as it takes.
  await run(60)
  tour.answer('Looks fine')
  await settled()
  expect([tour.phase, tour.stop!.name]).toEqual(['going', 'Storm'])
  await run(3)
  expect(tour.phase).toBe('going')
  there = true
  await run(.05)
  await run(2.01)
  expect(tour.phase).toBe('measuring')
  await run(3.1, 25)
  tour.answer('Stutters')
  await settled()
  expect([tour.phase, left()]).toEqual(['done', 1])
  const report = recorder.finish()!
  const [calm, storm] = results(report)
  expect(calm).toMatchObject({ stop: 'Calm', verdict: 'Smooth', answer: 'Looks fine' })
  expect(calm!.fps).toBeCloseTo(72, 0)
  expect(storm).toMatchObject({ stop: 'Storm', verdict: 'Too slow', answer: 'Stutters' })
  expect(storm!.fps).toBeCloseTo(40, 0)
  tour.finish()
  expect([tour.running, left()]).toEqual([false, 1])
  expect(recorder.notes).toEqual([])
})

test('a scene that fails or never turns up is noted and left behind', async () => {
  let late = () => {}
  const { tour, recorder, run } = setup([
    { name: 'Broken', begin: () => { throw new Error('no map') } },
    { name: 'Lost', begin: (wait) => wait(() => false) },
    { name: 'Slow', begin: () => new Promise<void>((f) => { late = f }) },
    { name: 'Last', begin: () => {} },
  ])
  const { warn } = console
  console.warn = () => {}
  tour.start()
  await settled()
  expect(tour.stop!.name).toBe('Lost')
  await run(45.1)
  expect(tour.stop!.name).toBe('Slow')
  await settled()
  tour.skip()
  await settled()
  // Arriving after all must not disturb the scene that took its place.
  await run(7)
  expect([tour.stop!.name, tour.phase]).toEqual(['Last', 'measuring'])
  late()
  await settled()
  expect([tour.stop!.name, tour.phase]).toEqual(['Last', 'measuring'])
  console.warn = warn
  expect(recorder.notes.map((n) => [n.stop, n.answer])).toEqual([['Broken', 'Did not start'], ['Lost', 'Did not start'], ['Slow', 'Skipped'], ['Last', 'No answer']])
})

test('ending early goes home once, keeps the results so far and can start over', async () => {
  const { tour, recorder, run, left } = setup([{ name: 'One', begin: () => {} }, { name: 'Two', begin: () => {} }])
  tour.start()
  await settled()
  await run(15)
  tour.answer('Uncomfortable')
  await settled()
  await run(1)
  tour.finish()
  expect([tour.running, recorder.active, recorder.tag, left()]).toEqual([false, false, undefined, 1])
  expect(results(recorder.report!)).toHaveLength(1)
  tour.finish()
  expect(left()).toBe(1)
  tour.start()
  await settled()
  expect([tour.stop!.name, recorder.notes.length]).toEqual(['One', 1])
})

test('a menu in the way restarts the measurement, and seeing a scene again replaces it', async () => {
  const { tour, recorder, run } = setup([{ name: 'One', begin: () => {}, settle: 1, measure: 4 }, { name: 'Two', begin: () => {} }])
  tour.start()
  await settled()
  await run(3)
  expect(tour.phase).toBe('measuring')
  // Half of it was spoiled before the menu came up.
  await run(1, 100)
  await run(5, 1000 / 72, { held: true })
  expect(tour.phase).toBe('settling')
  await run(1.1)
  await run(4.1)
  expect(tour.phase).toBe('asking')
  expect(results(recorder.report!)[0]).toMatchObject({ stop: 'One', verdict: 'Smooth', answer: 'No answer', late: 0 })
  tour.repeat()
  await settled()
  await run(1.01)
  await run(4.1, 50)
  tour.answer('Stutters')
  const [one, two] = results(recorder.report!)
  expect(one).toMatchObject({ verdict: 'Too slow', answer: 'Stutters' })
  expect(one!.fps).toBeCloseTo(20, 0)
  // Were the browser to close now, the report would say where.
  expect(two).toMatchObject({ stop: 'Two', answer: 'No answer', verdict: '' })
  // Another tour in the same session starts with a clean slate.
  tour.finish()
  expect(recorder.notes.map((n) => n.stop)).toEqual(['One', 'One'])
  tour.start()
  await settled()
  await run(1.1)
  await run(4.1)
  tour.answer('Looks fine')
  tour.finish()
  expect(results(recorder.report!)).toMatchObject([{ stop: 'One', verdict: 'Smooth', answer: 'Looks fine' }])
})

test('a scene whose maps never arrive is measured in the end', async () => {
  const { tour, run } = setup([{ name: 'One', begin: () => {} }])
  tour.start()
  await settled()
  await run(24, 1000 / 72, { loading: true })
  expect(tour.phase).toBe('settling')
  await run(8, 1000 / 72, { loading: true })
  expect(tour.phase).toBe('measuring')
})

test('a headset that holds 60 where it should show 72 is too slow, and one that shrinks the picture is blurrier', () => {
  const sample = { body: '', targetHz: 72, seconds: 1, frames: 72, late: 0, fps: 72, worstMs: 14, workMs: 2, scale: 80, minScale: 80, eyeWidth: 1, eyeHeight: 1, draws: 1, triangles: 1 }
  const report = { samples: [{ ...sample, scene: 'A · arriving', worstMs: 120 }, { ...sample, scene: 'A' }, { ...sample, scene: 'B', frames: 60, scale: 100 }],
    notes: [{ stop: 'A', answer: 'Looks fine' as const, from: 0, measured: 1 }, { stop: 'B', answer: 'Stutters' as const, from: 2, measured: 2 }] }
  expect(results(report)).toEqual([
    { stop: 'A', fps: 72, scale: 80, late: 0, longest: 14, arriving: 120, answer: 'Looks fine', verdict: 'Smooth, but blurrier' },
    { stop: 'B', fps: 60, scale: 100, late: 0, longest: 14, arriving: 0, answer: 'Stutters', verdict: 'Too slow' },
  ])
})
