import { Vector3 } from 'three'
import type { Interior } from './interior.ts'
import { boardingRails } from './boarding.ts'
import { rails } from './rails.ts'

const axis = new Vector3(), point = new Vector3(), closest = new Vector3()
const target = new Vector3(), delta = new Vector3(), outward = new Vector3()
const reach = 1.05

function nearest(from: Vector3, radius: number, boarding: boolean) {
  let best = radius * radius, found = false
  for (const { a, b } of boarding ? boardingRails : rails) {
    axis.subVectors(b, a)
    const along = point.subVectors(from, a).dot(axis) / axis.lengthSq()
    point.copy(a).addScaledVector(axis, Math.max(0, Math.min(1, along)))
    const distance = point.distanceToSquared(from)
    if (distance > best) continue
    best = distance
    closest.copy(point)
    found = true
  }
  return found
}

/** A catch stops the suit without moving the pilot to the rail. All distances are in airlock metres. */
export class Handholds {
  private anchor?: Vector3
  private hand?: Vector3

  constructor(private readonly cabin: Interior) {}

  get active() { return !!this.anchor }
  get tracked() { return !!this.hand }
  get available() { return this.near() }

  near(touch?: Vector3) {
    const v = this.cabin
    if (!v.eva || v.suit.returning || v.ship.paused) return false
    const from = touch ? target.copy(touch).applyEuler(v.angles).add(v.position) : v.position
    if (nearest(from, touch ? .15 : reach, v.boarding) && this.cabin.clearance(point.copy(v.position).lerp(closest, .5)) >= 0) return true
    if (!touch || this.cabin.clearance(v.position) < 0) return false
    // A real hand can push against flat plating too. Leave the open hatch clear.
    const gap = this.cabin.clearance(from)
    return gap <= .09 && gap >= -.16 && (from.z > 0 || Math.abs(from.x) > .84 || Math.abs(from.y) > 1)
  }

  grab(touch?: Vector3, wrist = touch) {
    if (!this.near(touch)) return false
    const v = this.cabin
    v.suit.boots.active = false
    v.suit.velocity.setScalar(0)
    // Test the pinch at the fingertip but anchor the wrist so closing the fingers doesn't move the suit.
    this.hand = wrist
    this.anchor = wrist ? wrist.clone().applyEuler(v.angles).add(v.position) : closest.clone()
    return true
  }

  track(hand: Vector3) {
    if (this.tracked) this.hand = hand
  }

  toggle() {
    if (!this.active) this.grab()
    else {
      const { velocity } = this.cabin.suit
      if (velocity.lengthSq() < .08 ** 2) velocity.setScalar(0)
      this.cabin.suit.drifting = velocity.lengthSq() > 0
      this.hand = this.anchor = undefined
    }
  }

  push() {
    if (!this.anchor) return
    const { move, angles, position, suit } = this.cabin
    const direction = delta.copy(move).applyEuler(angles)
    if (!direction.lengthSq()) direction.subVectors(position, this.anchor)
    if (!direction.lengthSq()) this.cabin.clearance(position, direction)
    suit.velocity.copy(direction).setLength(2.4)
    this.toggle()
  }

  reset() {
    if (this.active) this.cabin.suit.velocity.setScalar(0)
    this.hand = this.anchor = undefined
  }

  step(dt: number) {
    if (!this.anchor || dt <= 0) return
    const { move, angles, position, fast, suit } = this.cabin
    if (this.hand) {
      target.copy(this.hand).applyEuler(angles).add(position)
      delta.subVectors(this.anchor, target)
      // A tracking discontinuity or a taut cable mustn't yank the pilot back across the hull.
      if (delta.lengthSq() > .35 ** 2) return this.reset()
      position.add(delta.clampLength(0, 4 * dt))
      suit.velocity.lerp(delta.divideScalar(dt), 1 - Math.exp(-25 * dt)).clampLength(0, 3)
    } else {
      if (position.distanceToSquared(this.anchor) > (reach + .1) ** 2) return this.reset()
      // Project each movement onto the rails. Shared endpoints allow turning onto the next segment.
      delta.copy(move).clampLength(0, 1).applyEuler(angles).multiplyScalar(dt * (fast ? 1.8 : 1))
      target.addVectors(this.anchor, delta)
      if (suit.brake || !delta.lengthSq() || !nearest(target, delta.length() + 1e-6, this.cabin.boarding)) return void suit.velocity.setScalar(0)
      // Round a convex corner before advancing the grip beyond arm's reach.
      if (closest.distanceToSquared(position) < reach ** 2) this.anchor.copy(closest)
      const gap = this.cabin.clearance(this.anchor, outward)
      target.copy(this.anchor).addScaledVector(outward, Math.max(.22, .82 - gap))
      delta.subVectors(target, position).clampLength(0, dt * (fast ? 2.5 : 1.65))
      position.add(delta)
      suit.velocity.copy(delta).divideScalar(dt)
    }
  }
}
