import { describe, expect, test } from 'bun:test'
import { AstroTime } from 'astronomy-engine'
import { Vector3 } from 'three'
import { body, type BodyId } from '../src/data/bodies.ts'
import { truePosition } from '../src/sim/world.ts'
import { drawWaypoint, passages, waypoint } from '../src/view/flyby.ts'
import { Scale } from '../src/view/scale.ts'

const CRAFT: BodyId[] = ['voyager1', 'voyager2', 'newhorizons', 'pioneer10', 'pioneer11']
const SUN = body('sun')

/** Places along a craft's way around a planet in the model, closest together around closest approach, and the planet's at the time. */
function swing(id: BodyId, scale: Scale, { tt, closest, planet }: ReturnType<typeof passages>[number]) {
  const unit = (closest || 1e5) / 25 / 86400, radius = scale.radius(planet)
  // at Earth, it starts there
  const steps = Array.from({ length: 1601 }, (_, i) => (i - 800) / 800).filter((s) => planet.id !== 'earth' || s >= 0)
  return steps.map((s) => waypoint(id, tt + unit * Math.sinh(s * Math.asinh(300 / unit)))).map((w) => ({
    at: drawWaypoint(scale, w, new Vector3()).divideScalar(radius),
    planet: scale.apply(SUN, w.centre.clone()).divideScalar(radius),
  }))
}

describe('in the model, spacecraft are led around the enlarged planets they pass, and out from Earth', () => {
  const scale = new Scale()
  for (const id of CRAFT)
    for (const passage of passages(id))
      test(`${id} at ${passage.planet.name}`, () => {
        const way = swing(id, scale, passage)
        // the line in steps that would show on screen
        const line = [way[0]!.at]
        for (const { at } of way) if (at.distanceTo(line.at(-1)!) > 0.33) line.push(at)
        // not through the planet, and as close as it really came if that was close; Earth follows those that leave it
        const nearest = Math.min(...way.map((w) => w.at.distanceTo(w.planet)))
        expect(nearest).toBeGreaterThan(passage.planet.id === 'earth' ? 2 : Math.min(passage.closest / passage.planet.radius, 2.6) * 0.98)
        // in one piece, and without hairpins
        for (let i = 2; i < line.length; i++) {
          const [a, b, c] = [line[i - 2]!, line[i - 1]!, line[i]!]
          expect(c.distanceTo(b)).toBeLessThan(1.2)
          expect(b.clone().sub(a).angleTo(c.clone().sub(b))).toBeLessThan(Math.PI / 2)
        }
      })
})

/** The largest sudden move in a series: where one step is much longer than its neighbours, halve it until only a jump could be left. */
function largestJump(at: (x: number) => Vector3, xs: number[]) {
  const places = xs.map(at), moves = xs.slice(1).map((_, i) => places[i]!.distanceTo(places[i + 1]!))
  return Math.max(0, ...moves.map((move, i) => {
    if (move < 0.05 || move < 2 * Math.max(moves[i - 1] ?? 0, moves[i + 1] ?? 0)) return 0
    let [a, b] = [xs[i]!, xs[i + 1]!]
    for (let k = 0; k < 34; k++) {
      const m = (a + b) / 2, middle = at(m)
      if (at(a).distanceTo(middle) > middle.distanceTo(at(b))) b = m
      else a = m
    }
    return at(a).distanceTo(at(b))
  }))
}

describe('nothing jumps, as time runs or the scale slides', () => {
  const scale = new Scale()
  for (const id of [...CRAFT, 'apophis' as const])
    test(id, () => {
      for (const { tt, closest, planet } of passages(id)) {
        /** where it is drawn, from the planet, in the planet's radii */
        const at = (t: number) => {
          const w = waypoint(id, t), planetAt = truePosition(planet.id, AstroTime.FromTerrestrialTime(t), new Vector3())
          return (realism: number) => {
            scale.realism = realism
            return drawWaypoint(scale, w, new Vector3()).sub(scale.apply(SUN, planetAt.clone())).divideScalar(scale.radius(planet))
          }
        }
        const unit = (closest || 1e5) / 25 / 86400, from = planet.id === 'earth' && id !== 'apophis' ? 0 : -200
        const times = Array.from({ length: 201 - from }, (_, i) => tt + unit * Math.sinh(((i + from) / 200) * Math.asinh(420 / unit)))
        for (const realism of [0, 0.4, 0.9]) expect(largestJump((t) => at(t)(realism), times)).toBeLessThan(0.02)
        for (const t of times.filter((_, i) => i % 40 === 0)) expect(largestJump(at(t), Array.from({ length: 401 }, (_, i) => i / 400))).toBeLessThan(0.02)
      }
    })
})

test('at true scale spacecraft are drawn where they are', () => {
  const scale = new Scale()
  scale.realism = 1
  const [{ tt }] = passages('voyager2') as [ReturnType<typeof passages>[number]]
  const w = waypoint('voyager2', tt + 0.3)
  expect(drawWaypoint(scale, w, new Vector3()).distanceTo(scale.apply(SUN, w.at.clone()))).toBe(0)
})
