import { expect, test } from 'bun:test'
import { eclipseComparison, moonChanges } from '../src/sim/eclipse-experiment.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { LUXOR, SPAIN, TEXAS, solarEclipseAt } from '../src/sim/solar-eclipse.ts'
import { SECONDS_PER_DAY, World } from '../src/sim/world.ts'

function experiment(ut: number) {
  const world = new World()
  world.update(ut, true)
  const sim = world.sandbox = new Sandbox(world)
  function edit(radius: number, distance: number) {
    for (const change of moonChanges(world, radius, distance)) sim.change(change)
    world.update(world.ut, true)
  }
  return { world, sim, edit }
}

// From the GSFC elements at each local peak, 2R (sqrt(1 − x² − y²) tan f2 − l2) for a spherical Earth.
// https://eclipse.gsfc.nasa.gov/SEcat5/beselm.html
for (const [site, diameter] of [[TEXAS, 184.3], [SPAIN, 112.8], [LUXOR, 255.1]] as const) {
  test(`${site.name} retains the calibrated sky and casts a wider umbra when enlarged`, () => {
    const { world, edit } = experiment(site.peak)
    const sky = solarEclipseAt(site.peak, site)
    const initial = eclipseComparison(world, site)
    expect(initial.original).toEqual(sky)
    expect(initial.changed).toEqual(sky)
    expect(initial.originalWidthKm).toBeCloseTo(diameter, 0)
    expect(initial.changedWidthKm).toBe(initial.originalWidthKm)

    edit(1.1, 1)
    const { original, changed, changedWidthKm } = eclipseComparison(world, site)
    expect(original).toEqual(sky)
    expect(changed.right).toBe(sky.right)
    expect(changed.up).toBe(sky.up)
    expect(changed.moonRatio).toBeCloseTo(1.1 * sky.moonRatio, 5)
    expect(changedWidthKm - initial.originalWidthKm).toBeCloseTo(348, 0)
    expect(changed.total).toBe(true)
  })
}

test('a closer Moon shifts down more at sunset, taking Burgos out of totality while Luxor stays in', () => {
  for (const site of [SPAIN, LUXOR]) {
    const { world, edit } = experiment(site.peak)
    edit(1, 0.9)
    const { original, changed, originalWidthKm, changedWidthKm } = eclipseComparison(world, site)
    expect(changedWidthKm).toBeGreaterThan(originalWidthKm)
    expect(changed.moonRatio).toBeGreaterThan(original.moonRatio / 0.9)
    expect(changed.up - original.up).toBeCloseTo(site === SPAIN ? -0.417 : -0.062, 2)
    expect(changed.obscuration).toBeCloseTo(site === SPAIN ? 0.853 : 1, 2)
    expect(changed.total).toBe(site === LUXOR)
  }
})

test('moving the Moon farther from Earth leaves a ring of sunlight with no umbra on Earth', () => {
  const { world, edit } = experiment(LUXOR.peak)
  edit(1, 1.3)
  const { changed, changedWidthKm } = eclipseComparison(world, LUXOR)
  expect(changed.moonRatio).toBeGreaterThan(0.8)
  expect(changed.obscuration).toBeCloseTo(changed.moonRatio ** 2, 8)
  expect(changed.total).toBe(false)
  expect(changedWidthKm).toBe(0)
})

test('edits compound about Earth and leave lunar mass and velocity alone', () => {
  const { world, edit } = experiment(TEXAS.peak)
  const moon = world.get('moon'), earth = world.get('earth'), { radius, gm } = moon.body
  const velocity = world.velocity('moon'), position = moon.position.clone()
  edit(1.1, 0.9)
  edit(1.2, 1.1)
  expect(moon.body.radius).toBeCloseTo(radius * 1.32, 8)
  expect(moon.body.gm).toBe(gm)
  expect(moon.position.distanceTo(earth.position.clone().lerp(position, 0.99))).toBeLessThan(1e-6)
  expect(world.velocity('moon')).toEqual(velocity)
  expect(moonChanges(world, 1.2, Infinity)).toEqual([])
  expect(moonChanges(world, 1, 0.01)).toEqual([])
  expect(moonChanges(world, 200, 1)).toEqual([])
})

test('after the original sunlight return, the enlarged Moon still eclipses the Sun at the same UTC', () => {
  const { world, edit } = experiment(LUXOR.peak)
  edit(1.1, 1)
  const ut = LUXOR.sunlightReturn + 30 / SECONDS_PER_DAY
  world.update(ut, true)
  const { original, changed } = eclipseComparison(world, LUXOR)
  expect(original).toEqual(solarEclipseAt(ut, LUXOR))
  expect(original.total).toBe(false)
  expect(changed.total).toBe(true)
})

test('a miss, a removed Moon and a sunset leave no visible eclipse', () => {
  const { world, sim } = experiment(TEXAS.peak)
  const at = world.get('moon').position.clone()
  at.y += 20000
  sim.change({ kind: 'move', id: 'moon', at })
  world.update(TEXAS.peak, true)
  const miss = eclipseComparison(world, TEXAS)
  expect(miss.changed.moonRatio).toBeGreaterThan(1)
  expect(miss.changed.obscuration).toBe(0)
  expect(miss.changedWidthKm).toBe(0)
  sim.change({ kind: 'remove', id: 'moon' })
  world.update(TEXAS.peak, true)
  const gone = eclipseComparison(world, TEXAS)
  expect(gone.original.total).toBe(true)
  expect(gone.changed.moonRatio).toBe(0)
  expect(gone.changed.obscuration).toBe(0)
  expect(gone.changedWidthKm).toBe(0)
  expect(moonChanges(world, 1.1, 0.9)).toEqual([])

  const dusk = experiment(SPAIN.lastContact - 60 / SECONDS_PER_DAY)
  dusk.edit(1.2, 1)
  const { original, changed } = eclipseComparison(dusk.world, SPAIN)
  expect(original.altitude).toBeLessThan(0)
  expect(changed.obscuration).toBe(0)
  expect(changed.total).toBe(false)
})
