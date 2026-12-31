import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { Investigation } from '../src/sim/investigation.ts'

const panel = new Vector3(0, 0, -4)
const terminal = new Vector3(0, 0, -9)
const recorder = new Vector3(0, 0, -13)
const hold = new Vector3(0, 0, -24)
const helm = null

function act(story: Investigation, point: Vector3 | null, ...keys: string[]) {
  for (const key of keys) {
    const { title, readout, tip, actions } = story.page(point)
    if (title.length > 25 || readout.length > 80 || tip.length > 155 || actions.length > 4 || actions.some(a => a.length > 18))
      throw new Error('Oversize investigation page: ' + title)
    expect(actions).toContain(key)
    story.use(key, point)
  }
}

function resume(story: Investigation) {
  const copy = new Investigation()
  expect(copy.restore(JSON.parse(JSON.stringify(story.save())))).toBe(true)
  return copy
}

test('the suit keeps a partial repair across trips and refuses a live lead or remote input', () => {
  const story = new Investigation()
  const above = new Vector3(0, 2, -4)
  story.use('Scan panel', above)
  expect(story.scanned).toBe(false)
  act(story, panel, 'Guide', 'Back', 'Scan panel', 'Open panel', 'Trace A')
  story.use('Reconnect', panel)
  story.use('Read log', terminal)
  expect(story.log).toBe(false)
  act(story, helm, 'Review', 'Close')
  const copy = resume(story)
  expect(copy.open).toBe(true)
  expect(copy.powered).toBe(false)
  act(copy, new Vector3(-2, 0, -4), 'Trace B')
  copy.use('Reconnect', terminal)
  expect(copy.powered).toBe(false)
  act(copy, panel, 'Reconnect')
  expect(copy.powered).toBe(true)
  expect(copy.page(terminal).actions).toContain('Read log')
})

test('the helm archives only recovered records and replay gives the other ending', () => {
  let story = new Investigation()
  const initial = story.save()
  const endings = new Set<string>()
  for (const decision of ['Isolate', 'Sustain']) {
    act(story, panel, 'Scan panel', 'Open panel', 'Trace B', 'Reconnect')
    story = resume(story)
    act(story, terminal, 'Read log', 'Next entry')
    act(story, helm, 'Review', 'Next', 'Next')
    expect(story.page(helm).actions).toEqual(['Close'])
    act(story, helm, 'Close')
    if (decision === 'Isolate') act(story, recorder, 'Take recorder', 'Next entry')
    act(story, hold, 'Scan object', decision)
    story = resume(story)
    story.use(decision === 'Isolate' ? 'Sustain' : 'Isolate', hold)
    story.use('File evidence', hold)
    expect(story.choice).toBe(decision === 'Isolate' ? 'isolate' : 'sustain')
    expect(story.complete).toBe(false)
    expect(story.page(helm).tip.includes('Flight recorder')).toBe(decision === 'Isolate')
    act(story, helm, 'File evidence')
    story = resume(story)
    expect(story.complete).toBe(true)
    endings.add(story.page(helm).tip)
    act(story, helm, 'Review', 'Close', 'Replay', 'Cancel', 'Replay', 'Restart')
    expect(story.save()).toEqual(initial)
  }
  expect(endings.size).toBe(2)
})

test('invalid or contradictory saves leave the current case intact', () => {
  const story = new Investigation()
  act(story, panel, 'Scan panel')
  const before = story.save()
  for (const data of [null, {}, ...[
    { circuit: 'bogus' }, { log: true }, { recorder: true }, { sampled: true }, { choice: 'sustain' },
    { choice: 'unknown' }, { circuit: 'powered', log: 1 }, { circuit: 'powered', complete: true },
  ].map(patch => ({ ...before, ...patch }))]) {
    expect(story.restore(data as typeof before)).toBe(false)
    expect(story.save()).toEqual(before)
  }
})
