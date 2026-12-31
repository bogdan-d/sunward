import { Euler, MathUtils, Quaternion, Vector3 } from 'three'
import type { Interior } from './interior.ts'

const { clamp } = MathUtils
export const HATCH = -3.6
export const BOW = 30.4
export const collar = new Vector3(0, .32, HATCH)
const wish = new Vector3(), line = new Vector3()
const orientation = new Quaternion(), delta = new Quaternion(), turn = new Euler(0, 0, 0, 'YXZ')
const approach = new Vector3(0, .32, HATCH - 1.4)
const threshold = new Vector3(0, .32, HATCH + .65)
const length = 45

/** Two independent doors. Reversing a cycle closes the open one before changing pressure. */
export class Airlock {
  pressure = 1
  outer = 0
  departing = false
  private cancelling = false

  constructor(private readonly cabin: Interior) {}

  get block() {
    const { position } = this.cabin
    if (position.z > 1.92 || position.z < HATCH + .45) return 'Stand clear of doors'
    return this.unsafe
  }

  get unsafe() {
    const { ship } = this.cabin
    if (ship.weapons.drill || ship.docking || ship.planning) return 'Finish manoeuvre first'
    // The pilot and winch operate in real seconds, even at 100× orbital speed.
    return ship.launchBlock || (ship.navigation.coastImpact < 60 * ship.rate ? 'Unsafe trajectory' : '')
  }

  get sealed() { return this.pressure === 1 && !this.outer && !this.departing }
  get cycling() { return this.departing ? this.outer < 1 : !this.sealed }

  get status() {
    const mode = this.sealed ? this.block || 'Ready' :
      this.departing ? this.cabin.door ? 'Closing inner hatch' : this.pressure ? 'Venting' : this.outer < 1 ? 'Opening outer hatch' : this.unsafe ? 'Step back · ' + this.unsafe : 'Walk out' :
        this.outer ? 'Closing outer hatch' : 'Pressurizing'
    return mode + ' · ' + Math.round(this.pressure * 100) + '%'
  }

  cycle(out: boolean, cancel = false) {
    this.departing = out
    this.cancelling = cancel
  }

  get canCancel() { return this.cycling && !this.cancelling }

  step(dt: number) {
    if (this.departing && this.cabin.position.z > HATCH + .45 && this.block) this.cycle(false)
    if (this.departing && this.cabin.door) return
    if (!this.departing && this.outer > 0) this.outer = Math.max(0, this.outer - dt)
    else if (this.departing && !this.pressure) this.outer = Math.min(1, this.outer + dt)
    else this.pressure = clamp(this.pressure + (this.departing ? -dt : dt) / 3, 0, 1)
  }
}

/** Metres and m/s in Asteria's frame. Both bodies share orbital acceleration at tether distances. */
export class Spacewalk {
  readonly velocity = new Vector3()
  brake = false
  returning = false
  lamp = true
  stable = true
  oxygen = 1
  battery = 1
  propellant = 1
  cable = length
  private limit = length
  private aligning = false
  private entering = false

  constructor(private readonly cabin: Interior) {}

  get distance() { return this.cabin.position.distanceTo(collar) }
  get status() {
    const home = this.returning ? 'Returning' : this.distance >= this.cable - .01 ? 'Tether taut' : 'Hatch'
    const range = home + ' ' + this.distance.toFixed(1) + ' m · ' + this.velocity.length().toFixed(1) + ' m/s'
    const pct = (v: number) => Math.ceil(v * 100) + '%'
    return range + ' · Line ' + this.cable.toFixed(0) + ' m' + (this.cabin.ship.systems.simulation
      ? ' · O₂ ' + pct(this.oxygen) + ' · Fuel ' + pct(this.propellant) + ' · Cell ' + pct(this.battery) : '')
  }

  reel(out: boolean) { this.limit = clamp(this.limit + (out ? 5 : -5), 3, length) }
  atLimit(out: boolean) { return out ? this.limit === length : this.limit === 3 }

  recall() {
    if (this.returning) return
    this.returning = true
    this.cabin.stop()
  }

  look(yaw: number, pitch: number) {
    if (!yaw && !pitch) return
    const a = this.cabin.angles
    orientation.setFromEuler(a).multiply(delta.setFromEuler(turn.set(pitch, yaw, 0)))
    a.setFromQuaternion(orientation)
  }

  launch() {
    this.stable = !this.cabin.ship.systems.simulation
    this.cabin.eva = true
    this.velocity.setScalar(0)
    this.cable = this.limit = length
    this.aligning = this.entering = false
  }

  step(dt: number) {
    const v = this.cabin, p = v.position, a = v.angles
    if (v.ship.paused || !dt) return
    if (!this.returning && v.airlock.unsafe) this.recall()
    const simulation = v.ship.systems.simulation
    if (simulation) {
      this.oxygen = Math.max(0, this.oxygen - dt / 1200)
      this.battery = Math.max(0, this.battery - dt / (this.lamp ? 900 : 1800))
      if (Math.min(this.oxygen, this.battery, this.propellant) <= .02) this.recall()
    }
    const vel = this.velocity
    if (this.returning || this.stable && !v.turn.z) {
      const bank = Math.atan2(Math.sin(a.z), Math.cos(a.z))
      a.z = MathUtils.damp(bank, 0, 2.8, dt)
    }
    if (this.returning) {
      // The winch brings us to the normal of the opening before drawing us through it.
      if (p.distanceTo(approach) < .1) this.aligning = true
      const goal = this.entering || this.aligning ? threshold : approach
      wish.subVectors(goal, p).multiplyScalar(3).clampLength(0, 3)
      vel.add(wish.sub(vel).clampLength(0, 6 * dt))
    } else {
      a.z += v.turn.z * dt * 1.25
      wish.copy(v.move).clampLength(0, 1).applyEuler(a)
      const before = vel.length()
      if (this.brake || this.stable && !wish.lengthSq()) {
        vel.setLength(Math.max(0, before - dt * (this.brake ? 6 : 2.8)))
      } else {
        const boost = v.fast ? 2 : 1
        vel.addScaledVector(wish, dt * 1.6 * boost).clampLength(0, 5)
      }
      if (simulation) this.propellant = Math.max(0, this.propellant - (this.brake || !wish.lengthSq()
        ? Math.abs(before - vel.length()) : dt * 1.6 * wish.length() * (v.fast ? 2 : 1)) / 250)
    }
    // Start braking before crossing the sill if the pilot comes in at full thrust.
    if (!this.returning && vel.z > 0 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1.2) {
      const stopping = Math.sqrt(10 * Math.max(0, threshold.z - p.z))
      if (vel.z > stopping) vel.z = Math.max(stopping, vel.z - 8 * dt)
    }
    const inDoor = p.z > HATCH - .45
    p.addScaledVector(vel, dt)
    const payout = clamp(this.limit - this.cable, -2 * dt, 2 * dt)
    this.cable += payout
    line.subVectors(p, collar)
    if (line.lengthSq() > this.cable ** 2) {
      line.normalize()
      p.copy(collar).addScaledVector(line, this.cable)
      vel.addScaledVector(line, Math.min(0, payout / dt - vel.dot(line)))
    }
    if (inDoor && p.z > HATCH - .45) {
      if (Math.abs(p.x) > .64) { p.x = Math.sign(p.x) * .64; vel.x = 0 }
      if (Math.abs(p.y) > .81) { p.y = Math.sign(p.y) * .81; vel.y = 0 }
    }
    const centred = Math.abs(p.x) <= .64 && Math.abs(p.y) <= .81
    if (p.z > HATCH - .45 && !centred) {
      p.z = HATCH - .45
      vel.z = Math.min(vel.z, 0)
    }
    if (p.z >= HATCH - .001 && centred && vel.z > 0) {
      this.entering = true
      this.recall()
    }
    if (this.entering && p.distanceToSquared(threshold) < .0001 && vel.lengthSq() < .001 && Math.abs(a.z) < .01) {
      this.returning = v.eva = false
      vel.setScalar(0)
      v.stop()
      a.z = 0
      p.copy(threshold)
      v.airlock.cycle(false)
    }
  }
}
