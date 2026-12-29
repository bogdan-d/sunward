import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { DISCOVERIES, matches, nearby, surprise, TIMELINE } from '../src/data/discover.ts'
import { ENCOUNTERS } from '../src/data/encounters.ts'
import { MOMENTS, momentPeak } from '../src/data/moments.ts'
import { SCENARIOS } from '../src/sim/scenarios.ts'

test('every original has one discovery and a unique filename for its preview', () => {
  const originals = [...MOMENTS, ...SCENARIOS, ...ENCOUNTERS]
  const sources = new Set(DISCOVERIES.map(d => d.kind === 'moment' ? d.moment : d.kind === 'scenario' ? d.scenario : d.encounter))
  expect(DISCOVERIES).toHaveLength(originals.length)
  expect(originals.every(source => sources.has(source))).toBeTrue()
  const ids = DISCOVERIES.map(d => d.id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(ids.filter(id => !existsSync('public/data/discover/' + id + '.webp'))).toEqual([])
  expect(ids.every(id => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id))).toBeTrue()
})

test('the timeline contains only dated visits in chronological order and searches by peak day', () => {
  expect(TIMELINE).toHaveLength(MOMENTS.length)
  const times = TIMELINE.map(d => d.kind === 'moment' ? momentPeak(d.moment) : NaN)
  expect(times.every((t, i) => t > (times[i - 1] ?? -Infinity))).toBeTrue()
  expect(find('1128-04-18')).toEqual(['gathering-1128'])
  expect(find('6 June 2012 Venus')).toEqual(['venus-transit'])
  expect(find('2 Aug 2027 Luxor')).toEqual(['egypt-eclipse'])
})

test('nearby puts a moon’s own events ahead of its host and includes smaller moons in the family', () => {
  const io = nearby('io')
  expect(io[0]?.id).toBe('jupiter-shadows')
  expect(io.some(d => d.id === 'voyager-2-jupiter')).toBeTrue()
  expect(nearby('deimos')[0]?.id).toBe('eclipse-on-mars')
  expect(nearby('nix')[0]?.id).toBe('farewell-to-pluto')
  expect(nearby('pioneer10')).toEqual([])
})

const find = (query: string) => DISCOVERIES.filter(d => matches(d, query)).map(d => d.id)

test('search combines names, punctuation, dates and keywords without confusing the Voyagers', () => {
  expect(find('   ')).toHaveLength(DISCOVERIES.length)
  expect(find('saturn\'s RINGS')).toEqual(['saturn-rings'])
  expect(find('3i-atlas')).toEqual(['3i-atlas'])
  expect(find('voyager 1')).toEqual(['pale-blue-dot'])
  expect(find('grand tour')).toEqual(find('Voyager 2'))
  expect(find('Eris')).toContain('planet-nine')
  expect(find('kilonova')).toEqual(['dance'])
  expect(find('solar eclipse Dallas 2027')).toEqual([])
})

test('surprise stays in the selection and repeats only when there is no other choice', () => {
  const a = DISCOVERIES[0]!, b = DISCOVERIES[1]!
  expect(surprise([])).toBeUndefined()
  expect(surprise([a], a.id)).toBe(a)
  expect(surprise([a, b], a.id)).toBe(b)
  expect(surprise([a, b], b.id)).toBe(a)
})
