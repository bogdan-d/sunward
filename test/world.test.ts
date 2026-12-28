import { describe, expect, test } from 'bun:test'
import { Libration, MakeTime, NextGlobalSolarEclipse, Observer, ObserverVector, SearchGlobalSolarEclipse } from 'astronomy-engine'
import { Vector3 } from 'three'
import { body, type BodyId } from '../src/data/bodies.ts'
import { dateToUt } from '../src/sim/clock.ts'
import { eclipticToScene } from '../src/sim/kepler.ts'
import { AU, World } from '../src/sim/world.ts'

test('pausing after fast travel lets the moons and their spins catch up to the exact date', () => {
  const world = new World(), exact = new World()
  world.update(0, false, true)
  expect(world.get('earth').position.length()).toBeGreaterThan(0.9 * AU)
  world.update(60, false, true)
  exact.update(60, true)
  expect(world.get('io').lag).not.toBe(0)
  for (let frame = 0; frame < 30; frame++) world.update(60, false, true)
  for (const s of world.states) if (s.exists) {
    const target = exact.get(s.body.id)
    expect(s.position.distanceTo(target.position)).toBeLessThan(0.001)
    expect(s.spin.angleTo(target.spin)).toBeLessThan(1e-6)
  }
})

/** JPL Horizons positions (km, J2000 ecliptic) at dates that were not used to fit any orbit. */
const HORIZONS: [BodyId, string, [number, number, number], maxDegrees: number][] = [
  ['earth', '2027-08-02T10:07:00Z', [96646163, -117095849, 6874], 0.01],
  ['moon', '2027-08-02T10:07:00Z', [-227549.2, 275579.6, 881.6], 0.01],
  ['mars', '2003-08-27T09:51:00Z', [185823737, -90125015, -6453431], 0.01],
  ['jupiter', '2026-12-26T12:00:00Z', [-592884900, 533971835, 11046914], 0.02],
  ['neptune', '1989-08-25T04:00:00Z', [897634542, -4429293332, 70527979], 0.02],
  ['pluto', '2015-07-14T11:50:00Z', [1197206379, -4772417553, 164243865], 0.02],
  ['phobos', '2031-03-17T06:00:00Z', [-7380.3, 4615.4, 3828.7], 3],
  ['io', '2031-03-17T06:00:00Z', [-347368.3, -236642.7, -13374.1], 1],
  ['europa', '2019-05-04T18:00:00Z', [-596654.3, -319496, -25491.9], 1.5],
  ['titan', '2005-01-14T10:00:00Z', [108814.9, -1070510.7, 541531.8], 1.5],
  ['mimas', '2017-09-15T10:00:00Z', [-19676, -161347, 81755.5], 4],
  ['titania', '2033-11-02T00:00:00Z', [211602.1, 6977.5, 382108.5], 1],
  ['triton', '2029-06-06T00:00:00Z', [-249724.6, 40879.8, 248593.2], 6],
  // decades outside the years it was fitted to: its orbit runs backwards and turns quickly
  ['phoebe', '1960-03-12T00:00:00Z', [12362886, 4482884, -1073629], 10],
  ['phoebe', '2085-02-09T00:00:00Z', [10829388, 10098017, -1742882], 10],
  ['charon', '2015-07-14T11:50:00Z', [-14390.2, -10792.3, 7781.2], 0.5],
  ['ceres', '2015-03-06T12:00:00Z', [36605301, -426971369, -20162826], 0.5],
  ['halley', '1986-03-14T00:03:00Z', [-79210186, -109251312, -3618659], 0.1],
  ['atlas', '2025-10-03T00:00:00Z', [-151131455, -196923037, 21223908], 0.1],
  ['voyager1', '2012-08-25T00:00:00Z', [-3889905872, -14394703460, 10420696634], 0.01],
  ['voyager2', '1989-08-25T04:00:00Z', [897660901, -4429295484, 70548933], 0.01],
  ['newhorizons', '2015-07-14T11:50:00Z', [1197218597, -4772419610, 164237941], 0.01],
]

const [COS, SIN] = [Math.cos((23.43929111 * Math.PI) / 180), Math.sin((23.43929111 * Math.PI) / 180)]
const degrees = (a: Vector3, b: Vector3) => (a.angleTo(b) * 180) / Math.PI
const at = (iso: string) => {
  const world = new World()
  world.update(dateToUt(new Date(iso)), true)
  return world
}

describe('positions match JPL Horizons', () => {
  for (const [id, iso, km, maxDegrees] of HORIZONS)
    test(`${body(id).name}, ${iso.slice(0, 10)}`, () => {
      const world = at(iso)
      const parent = body(id).parent
      const p = world.get(id).position.clone()
      if (parent) p.sub(world.get(parent).position)
      const truth = eclipticToScene(...km)
      expect(degrees(p, truth)).toBeLessThan(maxDegrees)
      expect(Math.abs(p.length() / truth.length() - 1)).toBeLessThan(0.05)
    })
})

test('Apophis passes 38,000 km from Earth in 2029 and still circles the Sun in 2100', () => {
  const near = at('2029-04-13T21:46:00Z')
  expect(near.get('apophis').position.distanceTo(near.get('earth').position)).toBeWithin(37000, 39000)
  expect(at('2100-01-01T00:00:00Z').get('apophis').position.length() / AU).toBeWithin(0.7, 1.4)
})

test('the Moon’s shadow passes over the places where eclipses are predicted, from 2010 to 2050', () => {
  // the shader shades each body using exactly these positions and rotations
  const { radius, flattening } = body('earth'), squash = (1 - flattening!) ** 2
  let count = 0
  for (let eclipse = SearchGlobalSolarEclipse(MakeTime(new Date('2010-01-01'))); eclipse.peak.date.getUTCFullYear() < 2050; eclipse = NextGlobalSolarEclipse(eclipse.peak)) {
    if (eclipse.kind === 'partial') continue
    const world = at(eclipse.peak.date.toISOString())
    const [earth, moon] = [world.get('earth'), world.get('moon')]
    const lat = (eclipse.latitude! * Math.PI) / 180, lon = (eclipse.longitude! * Math.PI) / 180
    const place = new Vector3(Math.cos(lat) * Math.cos(lon), squash * Math.sin(lat), -Math.cos(lat) * Math.sin(lon))
    place.multiplyScalar(radius / Math.sqrt(Math.cos(lat) ** 2 + squash * Math.sin(lat) ** 2)).applyQuaternion(earth.spin).add(earth.position)
    // how far the shadow's axis passes from there
    const fromMoon = place.sub(moon.position), along = fromMoon.dot(moon.position.clone().normalize())
    // the Moon's light is 1.3 s old when it gets here, in which Earth moves 38 km; that is left out
    expect(Math.sqrt(fromMoon.lengthSq() - along ** 2)).toBeLessThan(45)
    count++
  }
  expect(count).toBeGreaterThan(40)
})

describe('things face the right way', () => {
  for (const iso of ['1650-06-01T03:00:00Z', '1989-08-25T04:00:00Z', '2000-01-01T12:00:00Z', '2027-08-02T10:07:00Z', '2390-03-01T00:00:00Z'])
    test(`Greenwich, ${iso.slice(0, 4)}`, () => {
      const v = ObserverVector(MakeTime(new Date(iso)), new Observer(0, 0, 0), false)
      const truth = eclipticToScene(v.x, v.y * COS + v.z * SIN, v.z * COS - v.y * SIN)
      expect(degrees(new Vector3(1, 0, 0).applyQuaternion(at(iso).get('earth').spin), truth)).toBeLessThan(0.05)
    })

  test('the Moon shows Earth the side it really shows', () => {
    const iso = '2026-12-26T12:00:00Z'
    const world = at(iso)
    const [moon, earth] = [world.get('moon'), world.get('earth')]
    const seen = earth.position.clone().sub(moon.position).applyQuaternion(moon.spin.clone().invert()).normalize()
    const truth = Libration(MakeTime(new Date(iso)))
    expect((Math.asin(seen.y) * 180) / Math.PI).toBeCloseTo(truth.elat, 0)
    expect((Math.atan2(-seen.z, seen.x) * 180) / Math.PI).toBeCloseTo(truth.elon, 0)
  })

  test('Io looks at Jupiter', () => {
    const world = at('2026-12-26T12:00:00Z')
    const io = world.get('io')
    expect(degrees(new Vector3(1, 0, 0).applyQuaternion(io.spin), world.get('jupiter').position.clone().sub(io.position))).toBeLessThan(1)
  })
})

describe('nothing jumps', () => {
  test('Halley, handed over from one return to the next', () => {
    const world = new World()
    const [last, now] = [new Vector3(), new Vector3()]
    for (let ut = dateToUt(Date.UTC(1990, 0, 1)); ut < dateToUt(Date.UTC(2060, 0, 1)); ut += 30) {
      world.update(ut, true)
      now.copy(world.get('halley').position)
      if (last.lengthSq()) expect(now.distanceTo(last) / (30 * 86400)).toBeLessThan(60) // km/s
      last.copy(now)
    }
  })

  test('Voyager 2 is as fast at Neptune as its path says', () => {
    const [a, b] = [at('1989-08-25T03:59:00Z'), at('1989-08-25T04:01:00Z')]
    const moved = b.get('voyager2').position.distanceTo(a.get('voyager2').position) / 120
    expect(a.velocity('voyager2').length()).toBeCloseTo(moved, 0)
    expect(moved).toBeGreaterThan(25)
  })
})

test('the line a body is drawn on runs through the body', () => {
  for (const year of [1990, 2027, 2050]) {
    const world = at(`${year}-01-01T00:00:00Z`)
    const { tt } = MakeTime(world.ut)
    for (const id of ['halley', 'halebopp', 'ceres', 'mars', 'pluto', 'titan'] as const) {
      const { parent } = body(id)
      const place = world.get(id).position.clone()
      if (parent) place.sub(world.get(parent).position)
      expect(world.orbit(id)!.position(tt).distanceTo(place) / place.length()).toBeLessThan(1e-4)
    }
  }
})
