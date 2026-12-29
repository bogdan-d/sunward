import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { galacticDisks, galaxyCore } from '../src/sim/galaxy.ts'

test('the nuclei make two close passes and coalesce about a fixed barycentre', () => {
  const gap = (t: number) => galaxyCore(t).distanceTo(galaxyCore(t, true))
  for (const t of [0, 10.4, 24, 38.2, 42, 51, 60]) {
    const centre = galaxyCore(t).multiplyScalar(7).addScaledVector(galaxyCore(t, true), 5)
    expect(centre.length()).toBeLessThan(1e-10)
  }
  expect(gap(0)).toBeCloseTo(26, 1)
  expect(gap(10.4)).toBeLessThan(7)
  expect(gap(24)).toBeGreaterThan(15)
  expect(gap(38.2)).toBeLessThan(gap(42))
  expect(gap(42)).toBeLessThan(gap(24))
  expect(gap(60)).toBeLessThan(0.01)
})

test('the first encounter strips opposing tails from both outer disks while the inner stars follow their nuclei', () => {
  const { population, checkpoints, sample } = galacticDisks(1024)
  const initial = sample(0).slice(), tails = sample(24.32).slice(), star = new Vector3()
  for (const companion of [false, true]) {
    const start = galaxyCore(0, companion), now = galaxyCore(24.32, companion)
    let inner = 0, retained = 0, outer = 0, stripped = 0
    for (let i = 0; i < initial.length / 3; i++) {
      if (population[4 * i + 3] !== Number(companion)) continue
      const radius = star.fromArray(initial, 3 * i).distanceTo(start)
      star.fromArray(tails, 3 * i)
      if (radius < 3) {
        inner++
        if (star.distanceTo(now) < 5) retained++
      } else if (radius > 6) {
        outer++
        if (star.length() > 25 && (companion ? star.x < 0 : star.x > 0)) stripped++
      }
    }
    expect(retained).toBeGreaterThan(0.8 * inner)
    expect(stripped).toBeGreaterThan(0.2 * outer)
  }
  sample(60)
  expect(sample(24.32)).toEqual(tails)
  expect(sample(0)).toEqual(initial)
  const restored = galacticDisks(1024, { population, checkpoints })
  expect(restored.sample(24.32)).toEqual(tails)
  expect(restored.sample(0)).toEqual(initial)
})
