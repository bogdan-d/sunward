import { AstroTime } from 'astronomy-engine'
import { MathUtils, Quaternion, Vector3 } from 'three'
import { body, type Body, type BodyId } from '../data/bodies.ts'
import { closestApproach, TRACKS, truePosition } from '../sim/world.ts'
import { Scale } from './scale.ts'

/*
 * In the model, planets are drawn far too large for the distances around them, so a spacecraft passing one would go
 * right through it. Here it is pushed out instead, away from the planet, to about where a moon at that distance is
 * drawn. The push fades as the course it really took keeps clear of the planet by itself: far away, or at true scale.
 */

const SUN = body('sun')
const MODEL = new Scale()
const STILL = new Quaternion()
/** Beyond this many planet radii moons are few, and distances around the Sun begin to count for more. */
const EDGE = 12
const { smoothstep } = MathUtils

/** A spacecraft at its closest to a planet it passes, or setting out from Earth. */
export interface Passage {
  planet: Body
  tt: number
  /** km, or 0 for setting out */
  closest: number
  /**
   * Where the planet was then, on which side of it the spacecraft passed, and where that came from and went to, km.
   * Not for an asteroid, which keeps pace with Earth and has no line of this kind.
   */
  course: { planet: Vector3; side: Vector3; before: Vector3; after: Vector3 } | null
}

const place = (id: BodyId, tt: number) => truePosition(id, AstroTime.FromTerrestrialTime(tt), new Vector3())
const known = new Map<BodyId, Passage[]>()

export function passages(id: BodyId): Passage[] {
  if (!known.has(id)) {
    const { path, flybys } = TRACKS[id]!, start = path[0]![0]
    known.set(id, [
      ...(body(id).kind === 'craft' ? [passage(id, 'earth', start, 0)] : []),
      ...flybys.map(({ planet, nodes }) => {
        const { tt, km } = closestApproach(id, nodes)
        return passage(id, planet, tt, km)
      }),
    ])
  }
  return known.get(id)!
}

function passage(id: BodyId, planet: BodyId, tt: number, closest: number): Passage {
  const p = { planet: body(planet), tt, closest }
  if (body(id).kind !== 'craft') return { ...p, course: null }
  const then = place(planet, tt)
  /** where it comes out from behind the enlarged planet, or went in */
  const beyond = (direction: 1 | -1) => {
    for (let days = 1; ; days *= 1.1) {
      const at = place(id, tt + direction * days)
      if (days > 400 || MODEL.apply(SUN, at.clone()).distanceTo(MODEL.apply(SUN, then.clone())) > 7 * MODEL.radius(p.planet)) return at
    }
  }
  return { ...p, course: { planet: then, side: place(id, tt).sub(then).normalize(), before: beyond(-1), after: beyond(1) } }
}

/** A place on a spacecraft's way, km. */
export interface Waypoint {
  tt: number
  at: Vector3
  /** the encounter nearest in time, and where that planet is now */
  passage: Passage
  centre: Vector3
  /** how much that planet counts: nothing any more half way to the next */
  share: number
}

/** `where` tells the true position of a body at that time. */
export function waypoint(id: BodyId, tt: number, where = (b: BodyId) => place(b, tt)): Waypoint {
  const list = passages(id), next = list.findIndex((p) => p.tt > tt)
  const [a, b] = [list.at(next < 0 ? -1 : Math.max(0, next - 1))!, list.at(next)!]
  const way = a === b ? 0 : (tt - a.tt) / (b.tt - a.tt)
  const passage = way < 0.5 ? a : b
  return { tt, at: where(id), passage, centre: where(passage.planet.id), share: smoothstep(Math.abs(way - 0.5), 0, 0.2) }
}

/** Where a spacecraft is drawn. */
export function drawWaypoint(scale: Scale, { tt, at, passage, centre, share }: Waypoint, out: Vector3): Vector3 {
  scale.apply(SUN, out.copy(at))
  if (scale.realism === 1) return out
  const { planet, closest, course } = passage
  const side = at.clone().sub(centre), km = side.length(), edge = EDGE * planet.radius
  side.divideScalar(km)
  // It passes on its true side of the planet, but comes and goes along its own course, which leaves a line that stays
  // put while the planet moves on: so measure from where the planet was at closest approach, except near true scale.
  const held = course ? 1 - smoothstep(scale.realism, 0.6, 0.9) : 0
  // the share of the turn from one to the other it has made: 0 at closest approach, 1 far away
  const turned = Math.acos(Math.min(1, closest / km)) / (Math.PI / 2)
  const from = scale.apply(SUN, centre.clone())
  if (held) from.lerp(scale.apply(SUN, course!.planet.clone()), held * turned)
  const offset = out.clone().sub(from), apart = offset.length()
  // the room it needs: where a moon would be, levelling off further out
  const room = km < edge ? scale.distance(planet, km) : scale.distance(planet, edge) * (1 + scale.spread * 1.8 * (1 - (km / edge) ** (-1 / 1.8)))
  if (held) {
    // while its course is still hidden inside the planet, that is towards where it will come out
    const ahead = scale.apply(SUN, (tt < passage.tt ? course!.before : course!.after).clone()).sub(scale.apply(SUN, course!.planet.clone())).normalize()
    ahead.lerp(offset.normalize(), smoothstep(apart / room, 0.3, 1)).normalize()
    const made = course!.side.clone().applyQuaternion(STILL.clone().slerp(new Quaternion().setFromUnitVectors(course!.side, ahead), turned))
    side.lerp(made, held).normalize()
  }
  // a smooth maximum of that and the room it has, which sharpens as the two grow alike towards true scale
  const most = Math.max(room, apart), p = 4 / (1 - scale.realism)
  const reach = most * (1 + (Math.min(room, apart) / most) ** p) ** (1 / p)
  return out.lerp(from.addScaledVector(side, reach), share)
}
