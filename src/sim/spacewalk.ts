import { Euler, MathUtils, Quaternion, Vector3 } from 'three'
import { Boots, HATCH } from './plating.ts'
import { Handholds } from './handholds.ts'
import { collar, Tether } from './tether.ts'
import type { Interior } from './interior.ts'

const { clamp } = MathUtils
export { HATCH, BOW } from './plating.ts'
export { collar }
const wish = new Vector3(), previous = new Vector3()
const orientation = new Quaternion(), delta = new Quaternion(), turn = new Euler(0, 0, 0, 'YXZ')
const threshold = new Vector3(0, .32, HATCH + .65)
export const TETHER_LENGTH = 90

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
    if (this.cabin.station.linked) return ''
    if (ship.weapons.drill || ship.docking || ship.planning) return 'Finish manoeuvre first'
    const visitor = ship.visitor
    if (!visitor.locked && visitor.body && !visitor.body.lost && visitor.body.range(ship) < .3) return 'Match spin first'
    const { signal } = ship.missions
    // At tether range the two frames must stay aligned for a safe crossing.
    if (signal.located && !signal.locked && signal.wreck && !signal.wreck.lost && signal.wreck.range(ship) < .13)
      return 'Match drift first'
    // The pilot and winch operate in real seconds, even at 100× orbital speed.
    if (ship.ice && ship.ice.speed(ship) > .0005) return 'Brake before leaving the ship'
    return ship.departureBlock || (ship.navigation.coastImpact < 60 * ship.rate ? 'Unsafe trajectory' : '')
  }

  get sealed() { return this.pressure === 1 && !this.outer && !this.departing }
  get cycling() { return this.departing ? this.outer < 1 : !this.sealed }

  get status() {
    if (this.cabin.station.linked) {
      const mode = this.sealed ? this.block || 'Docked' : this.departing ?
        this.cabin.door ? 'Closing inner hatch' : this.outer < 1 ? 'Opening link' : 'Walk to station' : 'Sealing link'
      return mode + ' · 100%'
    }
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
    else if (this.departing && (this.cabin.station.linked || !this.pressure)) this.outer = Math.min(1, this.outer + dt)
    else if (!this.cabin.station.linked) this.pressure = clamp(this.pressure + (this.departing ? -dt : dt) / 3, 0, 1)
  }
}

/** Metres and m/s in Asteria's frame. Both bodies share orbital acceleration at tether distances. */
export class Spacewalk {
  readonly tether: Tether
  readonly boots: Boots
  readonly holds: Handholds
  readonly velocity = new Vector3()
  brake = false
  returning = false
  lamp = true
  stable = true
  drifting = false
  oxygen = 1
  battery = 1
  propellant = 1
  cable = TETHER_LENGTH
  private limit = TETHER_LENGTH
  private aligning = false
  private entering = false

  constructor(private readonly cabin: Interior) {
    this.tether = new Tether(cabin)
    this.boots = new Boots(cabin)
    this.holds = new Handholds(cabin)
  }

  get taut() { return this.tether.span(this.cabin.position) >= this.cable - .01 }
  get distance() { return this.cabin.position.distanceTo(collar) }
  get status() {
    const home = this.returning ? 'Returning' : this.taut ? 'Tether taut' :
      this.boots.active ? 'Walking · Hatch' : this.holds.active ? 'Gripping · Hatch' : 'Hatch'
    const range = home + ' ' + this.distance.toFixed(1) + ' m · ' + this.velocity.length().toFixed(1) + ' m/s'
    const pct = (v: number) => Math.ceil(v * 100) + '%'
    return range + ' · Line ' + this.cable.toFixed(0) + ' m' + (this.cabin.ship.systems.simulation
      ? ' · O₂ ' + pct(this.oxygen) + ' · Fuel ' + pct(this.propellant) + ' · Cell ' + pct(this.battery) + (this.cabin.ship.suit.reserve ? ' · Reserve' : '') : '')
  }

  reel(out: boolean) {
    this.limit = clamp(this.limit + (out ? 5 : -5), 3, TETHER_LENGTH)
  }
  atLimit(out: boolean) { return out ? this.limit === TETHER_LENGTH : this.limit === 3 }

  recall() {
    if (this.returning) return
    this.cabin.tools.stow()
    this.holds.reset()
    this.boots.active = false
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
    this.drifting = this.boots.follow = false
    this.cabin.eva = true
    this.tether.reset()
    this.velocity.setScalar(0)
    this.cable = this.limit = TETHER_LENGTH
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
      const low = Math.min(this.oxygen, this.battery, this.propellant)
      if (low <= .1 && v.ship.suit.reserve) {
        this.oxygen = this.battery = this.propellant = 1
        v.ship.suit.reserve = false
      } else if (low <= .02) this.recall()
    }
    previous.copy(p)
    const vel = this.velocity
    if (this.limit < this.cable && this.taut) {
      this.boots.active = false
      this.holds.reset()
    }
    const attached = this.boots.active || this.holds.active
    if (!this.returning) a.z += v.turn.z * dt * 1.25
    if (this.returning || this.stable && !v.turn.z && !this.holds.active && !this.boots.follow) {
      const bank = Math.atan2(Math.sin(a.z), Math.cos(a.z))
      a.z = bank + clamp(MathUtils.damp(bank, 0, 2.8, dt) - bank, -.65 * dt, .65 * dt)
    }
    if (this.returning) {
      // The winch brings us to the normal of the opening before drawing us through it.
      if (p.distanceTo(this.tether.guide) < .1) this.aligning = true
      const goal = this.entering || this.aligning ? threshold : this.tether.last
      wish.subVectors(goal, p).multiplyScalar(3).clampLength(0, 3)
      vel.add(wish.sub(vel).clampLength(0, 6 * dt))
    } else if (this.holds.active) this.holds.step(dt)
    else if (this.boots.active) this.boots.step(dt)
    else {
      wish.copy(v.move).clampLength(0, 1).applyEuler(a)
      const before = vel.length()
      const precision = (v.nearVisitor || v.nearRelay) && v.clearance(p) < 5 || v.boarding && p.z < -13 || v.tools.active && this.distance < 6
      const cruise = precision && this.stable && !v.fast ? 1.65 : 5
      if (this.brake || wish.lengthSq()) this.drifting = false
      if (this.brake || this.stable && !this.drifting && !wish.lengthSq()) {
        vel.setLength(Math.max(0, before - dt * (this.brake ? 6 : 2.8)))
      } else {
        const boost = v.fast ? 2 : 1
        vel.addScaledVector(wish, dt * 1.6 * boost).clampLength(0, Math.max(cruise, before - dt * 2.8))
      }
      if (simulation) this.propellant = Math.max(0, this.propellant - (this.brake || !wish.lengthSq()
        ? Math.abs(before - vel.length()) : dt * 1.6 * wish.length() * (v.fast ? 2 : 1)) / 250)
    }
    // Start braking before crossing the sill if the pilot comes in at full thrust.
    if (!this.returning && vel.z > 0 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1.2) {
      const stopping = Math.sqrt(10 * Math.max(0, threshold.z - p.z))
      if (vel.z > stopping) vel.z = Math.max(stopping, vel.z - 8 * dt)
    }
    if (!attached && !this.returning && v.nearVisitor) v.pull(dt)
    if (!attached) p.addScaledVector(vel, dt)
    const payout = clamp(this.limit - this.cable, -2 * dt, 2 * dt)
    this.cable += payout
    if (this.tether.resolve(p, previous, vel, this.cable, payout / dt, this.returning)) {
      this.entering = true
      this.recall()
    }
    if (this.entering && p.distanceToSquared(threshold) < .0001 && vel.lengthSq() < .001 && Math.abs(a.z) < .01) {
      this.returning = v.eva = false
      v.ship.samples.transfer()
      vel.setScalar(0)
      v.stop()
      a.z = 0
      p.copy(threshold)
      v.airlock.cycle(false)
    }
  }
}
