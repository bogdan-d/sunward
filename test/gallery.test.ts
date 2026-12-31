import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { Gallery, galleryFinds } from '../src/sim/gallery.ts'

test('a late frame cannot cross the entrance wall, and pushing diagonally slides along it', () => {
  const g = new Gallery('tube', new Set())
  g.step(3, 1, 0, true)
  expect(g.position.x).toBeGreaterThan(1)
  expect(g.position.x).toBeLessThan(2)
  const wall = g.position.x
  g.step(1, 1, 1, true)
  expect(g.position.x).toBeCloseTo(wall)
  expect(g.position.z).toBeLessThan(-2)
  g.look(1.4, Math.PI / 2)
  expect(new Vector3(0, 0, -1).applyQuaternion(g.attitude).y).toBeGreaterThan(0.9)
  g.step(1, 0, 1, false)
  expect(g.position.x).toBeLessThan(0)
  expect(g.position.y).toBe(1.68)
})

// Walk each branch from the previous find. Each letter is four metres, facing into the entrance.
const routes = {
  tube: ['FFLL', 'RRFFRFRR', 'LLFFFR'],
  cave: ['FFRR', 'LFFFLLFFL', 'RBBRRRF'],
  habitat: ['FFFLLB', 'FRFFFL', 'RBRRFR'],
}

test('all nine discoveries require a local inspection and persist across visits in one field log', () => {
  const log = new Set(['apollo11'])
  for (const kind of ['tube', 'cave', 'habitat'] as const) {
    const g = new Gallery(kind, log)
    g.use()
    expect(g.status).toContain('0/3')
    for (const route of routes[kind]) {
      for (const key of route) g.step(4 / 3.8, key === 'R' ? 1 : key === 'L' ? -1 : 0, key === 'F' ? 1 : key === 'B' ? -1 : 0, true)
      expect(g.action).not.toBe('')
      expect(g.note).toBe('')
      const before = log.size
      g.use()
      g.use()
      expect(log.size).toBe(before + 1)
      expect(g.note).not.toBe('')
      expect(g.action).toBe('')
    }
    const revisit = new Gallery(kind, log)
    expect(revisit.status).toContain('3/3')
    expect(revisit.note).toBe('')
  }
  expect(log).toEqual(new Set(['apollo11', ...galleryFinds]))
})
