import { Quaternion, Vector3 } from 'three'
import type { Ship } from './ship.ts'

/**
 * A ring all the way around Earth, held up by a cable spinning inside it faster than an orbit, as Paul Birch proposed in 1982. The ring
 * itself turns with the ground, so lifts can hang from it.
 */
export const RING = { altitude: 1000, half: 20, thick: 9, lifts: 12 } as const
/** Power stations stand over the equator, where an orbit takes a day. */
export const STATIONS = { radius: 42_164, count: 36 } as const

const at = new Vector3(), turn = new Vector3(), spin = new Quaternion()

/** Where a place is relative to the ring: kilometres above its middle, to its north, and the share of a turn along it. Undefined where none is laid. */
export function besideRing(ship: Ship) {
  const { world } = ship, earth = world.get('earth')
  if (!world.climb || !earth.exists) return
  const { arc } = world.climb.orbital(world.ut)
  if (!arc) return
  turn.copy(at.subVectors(ship.position, earth.position)).applyQuaternion(spin.copy(earth.spin).invert())
  const along = Math.atan2(-turn.z, turn.x) / (2 * Math.PI)
  if (laid(along) > arc) return
  return { up: Math.hypot(turn.x, turn.z) - earth.body.radius - RING.altitude, north: turn.y, along }
}

/** How far along between two lifts, from 0 at a lift to 1 half way to the next. It is built outwards from the lifts. */
export const laid = (along: number) => Math.abs(((along * RING.lifts + 0.5) % 1 + 1) % 1 - 0.5) * 2

/** Kilometres to the ring, or infinity when it is far off or not there. */
export function ringGap(ship: Ship) {
  const here = besideRing(ship)
  if (!here) return Infinity
  return Math.hypot(Math.max(0, Math.abs(here.up) - RING.thick / 2), Math.max(0, Math.abs(here.north) - RING.half))
}
