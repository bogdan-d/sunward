import { MathUtils, Quaternion, Vector3 } from 'three'
import { isBodyId } from '../data/bodies.ts'
import { canOrbit } from './propulsion.ts'
import type { Ship } from './ship.ts'
import { Vessel } from './vessel.ts'
import { AU, type State } from './world.ts'

export const VISITOR_RANGE = 60
const HOLD = VISITOR_RANGE / 1000, SPIN = 3, CM = .00001
const axis = new Vector3(0, 0, 1), offset = new Vector3(), goal = new Vector3()
type Control = { text: string; press: () => void; on?: boolean }

class Interloper extends Vessel {
  constructor(host: State) { super('The Visitor', host, 0, 0, .04) }

  // Arrive receding gently along the pole. An unattended intercept always opens the gap.
  override place(ship: Ship, range: number, speed = range === this.standoff ? 4 * CM : 0) {
    super.place(ship, range, speed)
  }
}

function escape(sun: State, radius: number) {
  return Math.sqrt(2 * sun.body.gm! / radius)
}

/** A steep inbound hyperbola with 32 km/s of excess speed. Vessel integrates the subsequent flyby. */
function incoming(ship: Ship) {
  const sun = ship.world.get('sun'), body = new Interloper(sun)
  body.position.set(.8, .6, 0).multiplyScalar(AU).add(sun.position)
  body.velocity.set(0, -.8, .6).multiplyScalar(Math.hypot(32, escape(sun, AU))).add(ship.world.motion('sun'))
  body.attitude.setFromUnitVectors(axis, new Vector3(-.8, -.3, .5).normalize())
  return body
}

export function jumpBlock(ship: Ship) {
  if (ship.mothership) return 'Return to Asteria first.'
  if (ship.moored) return 'Undock to jump.'
  if (ship.rockets) return 'Rocket only disables jumps.'
  if (ship.weapons.drill) return 'End combat training first.'
  if (ship.jumpTime) return 'Jump in progress.'
  if (!ship.canJump || ship.planning || ship.planner) return 'Return to the helm to jump.'
  return ''
}

function nearby(ship: Ship, body: Vessel) {
  return !ship.mothership && !ship.planning && !ship.weapons.drill && ship.canMeet(body) &&
    body.range(ship) <= .45 && body.speed(ship) < .025 &&
    offset.subVectors(ship.position, body.position).dot(goal.copy(axis).applyQuaternion(body.attitude)) > .05
}

function takeHelm(ship: Ship) {
  ship.takeControl()
  ship.stop()
  ship.arcade.reset()
  ship.paused = false
}

export class Visitor {
  body?: Vessel
  active = false
  locked = false
  // The rock turns about the approach axis. Matching its rate never commands a camera roll.
  phase = 0
  private tracked = false
  private rejected = ''
  private trim = 0
  private approach?: { from: Vector3; attitude: Quaternion; elapsed: number; duration: number }

  get approaching() { return !!this.approach }

  release(ship?: Ship) {
    if (ship && this.approach && this.body) ship.velocity.copy(this.body.velocity)
    this.approach = undefined
    this.locked = false
    this.trim = 0
  }

  private match(ship: Ship, body: Vessel, assist: boolean) {
    if (!nearby(ship, body) || this.approaching || this.locked) return
    offset.subVectors(ship.velocity, body.velocity)
    if (ship.arcade.active) offset.add(ship.arcade.velocity)
    takeHelm(ship)
    ship.velocity.copy(body.velocity)
    if (!assist && offset.length() > CM) ship.velocity.add(offset.setLength(offset.length() - CM))
  }

  private close(ship: Ship, body: Vessel) {
    if (this.approaching || this.locked || !nearby(ship, body) || body.speed(ship) >= CM / 2 || this.trim !== SPIN) return
    takeHelm(ship)
    this.trim = SPIN
    const from = ship.position.clone().sub(body.position), attitude = ship.attitude.clone()
    const travel = goal.set(0, 0, HOLD).applyQuaternion(body.attitude).distanceTo(from)
    const duration = Math.max(8, travel * 80, attitude.angleTo(body.attitude) / .16)
    this.approach = { from, attitude, elapsed: 0, duration }
  }

  step(ship: Ship, dt: number) {
    const { body, approach } = this
    if (!body) return
    if (body.lost || !body.host.exists) {
      this.active = false
      return this.release()
    }
    if (!approach && !this.locked) {
      // Show residual spin in the pilot's frame. The matched frame stays still even at 100×.
      const trim = this.trim && nearby(ship, body) ? this.trim : 0
      this.phase = (this.phase + MathUtils.degToRad(SPIN - trim) * dt) % (2 * Math.PI)
      return
    }
    if (ship.jumpTime || ship.impact || ship.mothership || ship.secured || ship.systems.lost || body.range(ship) > .5)
      return this.release()
    if (!ship.interior && (ship.thrust.lengthSq() || ship.turn.lengthSq() || ship.boost || ship.brake ||
      ship.assist !== 'coast' || ship.drive.active || ship.autopilot || ship.burn || ship.docking ||
      ship.arcade.active || ship.arcade.facing || ship.arcade.leveling ||
      ship.attitude.angleTo(approach?.attitude ?? body.attitude) > 1e-6)) return this.release(ship)
    if (approach) {
      if (ship.systems.offline) return this.release(ship)
      approach.elapsed += dt
      const t = approach.elapsed / approach.duration
      if (t < 1) {
        goal.set(0, 0, HOLD).applyQuaternion(body.attitude)
        offset.copy(approach.from).lerp(goal, t * t * (3 - 2 * t))
        ship.position.copy(body.position).add(offset)
        ship.velocity.copy(body.velocity).addScaledVector(goal.sub(approach.from), 6 * t * (1 - t) / (approach.duration * ship.rate))
        ship.attitude.copy(approach.attitude.rotateTowards(body.attitude, dt * .16))
        return
      }
      this.approach = undefined
      this.locked = true
    }
    body.place(ship, HOLD)
  }

  page(ship: Ship) {
    const { body } = this, sun = ship.world.get('sun')
    const entries: Control[] = [], actions: Control[] = []
    if (!this.active || !body || body.lost || !body.host.exists) {
      if (!canOrbit(sun) || sun.body.system) return { readout: 'No solar reference', tip: 'Scan in the solar system.', entries, actions }
      const resume = body && !body.lost && body.host.exists && this.tracked
      if (resume) entries.push({ text: 'Resume track', press: () => { this.active = true } })
      entries.push({ text: 'Start scan', press: () => {
        if (!body || body.lost || !body.host.exists) this.body = incoming(ship)
        this.active = true
        this.tracked = false
        this.rejected = ''
      } })
      return { readout: 'Solar survey', tip: resume ? 'Resume the intercept or scan again.' : 'Scan for a passing object.', entries, actions }
    }
    const distance = (body.range(ship) * 1000).toFixed(1) + ' m'
    if (this.locked) {
      if (!ship.interior) entries.push({ text: 'Release hold', press: () => this.release() })
      return { readout: distance + ' · Spin matched', tip: 'Leave the helm for the airlock. Steering releases the hold.', entries, actions }
    }
    if (this.approaching) {
      entries.push({ text: 'Abort approach', press: () => { if (this.approaching) this.release(ship) } })
      return { readout: distance + ' · Spin matched', tip: 'Aligning on the pole and closing to 60 m.', entries, actions }
    }
    if (!ship.jumpTime) actions.push({ text: 'Stop tracking', press: () => {
      this.active = false
      this.release(ship)
    } })
    const speed = body.velocity.distanceTo(ship.world.motion('sun'))
    const limit = escape(sun, body.position.distanceTo(sun.position))
    if (!this.tracked) {
      // Two bound returns at different radii. The fastest contact need not be the escaping one.
      const inner = escape(sun, .3 * AU), outer = escape(sun, 1.8 * AU)
      const track = () => { this.tracked = true }
      for (const [label, v, threshold] of [['A', inner * .86, inner], ['B', speed, limit], ['C', outer * .72, outer]] as const) {
        entries.push({ text: label + ' · ' + v.toFixed(1) + ' / ' + threshold.toFixed(1), press: () => {
          if (v > threshold) track()
          else this.rejected = label
        } })
      }
      actions.unshift({ text: 'Track assist', press: track })
      const tip = (this.rejected ? this.rejected + ' is bound. ' : '') + 'Pick the contact moving faster than its escape speed.'
      return { readout: 'Speed / solar escape · km/s', tip, entries, actions }
    }
    if (!nearby(ship, body)) {
      const block = jumpBlock(ship)
      if (!block) entries.push({ text: 'Intercept', press: () => {
        if (jumpBlock(ship) || body.lost || !body.host.exists) return
        ship.target = body.host
        ship.jump(body)
      } })
      const readout = speed.toFixed(1) + ' km/s · Escape ' + limit.toFixed(1) + ' km/s'
      return { readout, tip: block || 'Unbound track. Jump to intercept above its pole.', entries, actions }
    }
    const drift = Math.round(body.speed(ship) / CM)
    if (drift) {
      entries.push({ text: 'Brake 1 cm/s', press: () => this.match(ship, body, false) })
      actions.unshift({ text: 'Match velocity', press: () => this.match(ship, body, true) })
      return { readout: distance + ' · Drift ' + drift + ' cm/s', tip: 'Brake to zero drift or use Match velocity.', entries, actions }
    }
    const trim = (rate: number) => {
      // Cancel angular momentum even with rotation assist off, without changing the pilot's preference.
      ship.stop()
      this.trim = MathUtils.clamp(rate, 0, 6)
    }
    entries.push(
      { text: 'Trim −1°/s', press: () => trim(this.trim - 1) },
      { text: 'Trim +1°/s', press: () => trim(this.trim + 1) },
    )
    actions.unshift({ text: 'Spin assist', press: () => trim(SPIN) })
    const ready = this.trim === SPIN
    if (ready) entries.push({ text: 'Close & hold', press: () => this.close(ship, body) })
    const tip = ready ? 'Spin matched. Close to 60 m and hold.' : 'Match trim to spin or use Spin assist.'
    return { readout: distance + ' · Spin ' + SPIN + '°/s · Trim ' + this.trim + '°/s', tip, entries, actions }
  }

  save() {
    const { body, active, tracked, trim, locked } = this
    return {
      active, tracked, trim, locked, phase: this.phase,
      body: body && { host: body.host.body.id, lost: body.lost, p: body.position.toArray(), v: body.velocity.toArray(), q: body.attitude.toArray() },
    }
  }

  restore(ship: Ship, data: ReturnType<Visitor['save']>): boolean {
    if (!data) return false
    const { active, tracked, trim, locked, body: pose } = data
    if (!Number.isFinite(data.phase) || Math.abs(data.phase) > 2 * Math.PI || typeof active !== 'boolean' || typeof tracked !== 'boolean' || typeof locked !== 'boolean' ||
      !Number.isInteger(trim) || trim < 0 || trim > 6 || trim && (!active || !tracked)) return false
    const vector = (a: number[]) => Array.isArray(a) && a.length === 3 && a.every(x => Number.isFinite(x) && Math.abs(x) <= 1e28)
    let body: Vessel | undefined
    if (pose !== undefined) {
      if (!pose || !isBodyId(pose.host) || typeof pose.lost !== 'boolean' || !vector(pose.p) || !vector(pose.v) ||
        !Array.isArray(pose.q) || pose.q.length !== 4 || !pose.q.every(Number.isFinite) || Math.abs(Math.hypot(...pose.q) - 1) > 1e-6) return false
      body = new Interloper(ship.world.get(pose.host))
      body.position.fromArray(pose.p)
      body.velocity.fromArray(pose.v)
      body.attitude.fromArray(pose.q)
      body.lost = pose.lost
    } else if (active || tracked) return false
    if (locked) {
      if (!body || body.lost || !body.host.exists || trim !== SPIN || ship.mothership || ship.secured || ship.arcade.active ||
        ship.assist !== 'coast' || ship.autopilot || ship.burn || ship.docking) return false
      goal.set(0, 0, HOLD).applyQuaternion(body.attitude).add(body.position)
      if (body.speed(ship) > 1e-6 || ship.attitude.angleTo(body.attitude) > 1e-6 || goal.distanceTo(ship.position) > 1e-5) return false
    }
    this.phase = data.phase
    this.body = body
    this.active = active
    this.tracked = tracked
    this.trim = trim
    this.locked = locked
    this.rejected = ''
    this.approach = undefined
    return true
  }
}
