import { MathUtils, Matrix4, type Quaternion, Vector3 } from 'three'
import { isBodyId } from '../data/bodies.ts'
import { canOrbit, circularVelocity } from './propulsion.ts'
import type { Ship } from './ship.ts'
import { Orbiter } from './traffic.ts'
import { Vessel } from './vessel.ts'
import type { World } from './world.ts'

const STEP = 15, HOLD = 0.0544, DURATION = 9
const wrap = (degrees: number) => MathUtils.euclideanModulo(degrees, 360)
const degrees = (angle: number) => wrap(Math.round(angle)) + '°'
const offset = new Vector3(), goal = new Vector3()

type Reading = { position: number[]; bearing: number }
type Control = { text: string; press: () => void; on?: boolean }

class Freighter extends Vessel {
  override get standoff() { return 0.15 }
}

/** A circular orbit outside the A ring. Look across the sunlit face of the rings from above. */
function freighter(world: World) {
  const host = world.get('saturn')
  if (!canOrbit(host)) return
  const wreck = new Freighter('Vesper', host, 0, 0)
  const pole = new Vector3(0, 1, 0).applyQuaternion(host.spin)
  const radial = world.get('sun').position.clone().sub(host.position).projectOnPlane(pole)
  if (!radial.lengthSq()) radial.set(1, 0, 0).applyQuaternion(host.spin)
  radial.normalize().applyAxisAngle(pole, 0.55)
  const tangent = new Vector3().crossVectors(pole, radial)
  const radius = host.body.radius * 2.64
  wreck.position.copy(radial).addScaledVector(pole, 0.32).setLength(radius).add(host.position)
  circularVelocity(host, wreck.position, tangent, wreck.velocity, world.sandbox?.gravity)
  wreck.velocity.add(world.motion(host.body.id, offset))
  const backdrop = host.position.clone().addScaledVector(radial, radius * 0.55).addScaledVector(tangent, radius * 0.28)
  wreck.attitude.setFromRotationMatrix(new Matrix4().lookAt(wreck.position, backdrop, pole))
  return wreck
}

// Ecliptic azimuth. A second fix needs a baseline and intersecting lines of sight.
function bearing(ship: Ship | Vessel, wreck: Vessel) {
  const { x, z } = offset.subVectors(wreck.position, ship.position)
  return wrap(MathUtils.radToDeg(Math.atan2(-z, x)))
}

function gain(angle: number, dish: number) {
  return Math.round(100 * Math.max(0, Math.cos(MathUtils.degToRad(angle - dish))) ** 8)
}

function crosses(first: Reading, position: Vector3, angle: number) {
  return position.distanceTo(offset.fromArray(first.position)) >= 50000 &&
    Math.abs(Math.sin(MathUtils.degToRad(angle - first.bearing))) >= Math.sin(MathUtils.degToRad(5))
}

function jumpBlock(ship: Ship) {
  if (ship.mothership) return 'Return to Asteria first.'
  if (ship.moored) return 'Undock to jump.'
  if (ship.rockets) return 'Rocket only disables jumps.'
  if (ship.weapons.drill) return 'End combat training first.'
  if (ship.jumpTime) return 'Jump in progress.'
  if (!ship.canJump || ship.planning || ship.surveying) return 'Return to the helm to jump.'
  return ''
}

function matchable(ship: Ship, wreck: Vessel) {
  return !ship.mothership && !ship.planning && !ship.weapons.drill && ship.canMeet(wreck) &&
    wreck.range(ship) <= 0.3 && wreck.speed(ship) < 0.025 &&
    offset.subVectors(ship.position, wreck.position).dot(goal.set(0, 0, 1).applyQuaternion(wreck.attitude)) > 0.035
}

export class Signal {
  wreck?: Vessel
  listening = false
  locked = false
  private dish = 0
  private readings: Reading[] = []
  private approach?: { from: Vector3; attitude: Quaternion; elapsed: number }

  get located() { return this.readings.length === 2 }
  get approaching() { return !!this.approach }

  reception(ship: Ship) {
    if (!this.listening || !this.wreck || this.wreck.lost || !this.wreck.host.exists) return 0
    return this.located ? 1 : .15 + .85 * gain(bearing(ship, this.wreck), this.dish) / 100
  }

  release(ship?: Ship) {
    if (ship && this.approach && this.wreck) ship.velocity.copy(this.wreck.velocity)
    this.approach = undefined
    this.locked = false
  }

  private jump(ship: Ship, port: Vessel) {
    if (jumpBlock(ship) || port.lost || !port.host.exists) return
    ship.target = port.host
    ship.jump(port)
  }

  private match(ship: Ship, wreck: Vessel) {
    if (this.approaching || this.locked || !matchable(ship, wreck)) return
    ship.takeControl()
    ship.stop()
    ship.arcade.reset()
    ship.paused = false
    this.approach = { from: ship.position.clone().sub(wreck.position), attitude: ship.attitude.clone(), elapsed: 0 }
  }

  /** Follow the moving breach in real pilot time. Velocity is in km per orbital second. */
  step(ship: Ship, dt: number) {
    const { wreck, approach } = this
    if (!wreck || (!approach && !this.locked)) return
    if (wreck.lost || !wreck.host.exists || ship.jumpTime || ship.impact || ship.mothership || ship.secured ||
      ship.systems.lost || wreck.range(ship) > 0.4) return this.release()
    if (!ship.interior && (ship.thrust.lengthSq() || ship.turn.lengthSq() || ship.boost || ship.brake ||
      ship.assist !== 'coast' || ship.drive.active || ship.autopilot || ship.burn || ship.docking ||
      ship.arcade.active || ship.arcade.facing || ship.arcade.leveling ||
      ship.attitude.angleTo(approach?.attitude ?? wreck.attitude) > 1e-6)) return this.release(ship)
    if (approach) {
      if (ship.systems.offline) return this.release(ship)
      approach.elapsed += dt
      const t = approach.elapsed / DURATION
      if (t < 1) {
        goal.set(0, 0, HOLD).applyQuaternion(wreck.attitude)
        offset.copy(approach.from).lerp(goal, t * t * (3 - 2 * t))
        ship.position.copy(wreck.position).add(offset)
        ship.velocity.copy(wreck.velocity).addScaledVector(goal.sub(approach.from), 6 * t * (1 - t) / (DURATION * ship.rate))
        ship.attitude.copy(approach.attitude.rotateTowards(wreck.attitude, dt * 0.5))
        return
      }
      this.approach = undefined
      this.locked = true
    }
    wreck.place(ship, HOLD)
  }

  page(ship: Ship) {
    const wreck = this.wreck ??= freighter(ship.world)
    const entries: Control[] = [], actions: Control[] = []
    if (!wreck || wreck.lost || !wreck.host.exists) return {
      readout: 'No carrier', tip: 'No transmission in this system.', entries, actions,
    }
    actions.push({ text: this.listening ? 'Mute' : 'Listen', on: this.listening, press: () => { this.listening = !this.listening } })
    const block = jumpBlock(ship)
    if (this.located) {
      const near = wreck.range(ship) < 1
      const readout = wreck.name + ' · ' + (near
        ? (wreck.range(ship) * 1000).toFixed(1) + ' m · ' + (wreck.speed(ship) * 1000).toFixed(1) + ' m/s'
        : wreck.host.body.name + ' · ' + this.readings.map(r => degrees(r.bearing)).join(' × '))
      let tip = block || 'Jump to the intercept point, then match drift.'
      if (this.locked) {
        tip = 'Drift matched. Leave the helm to explore. Steering releases the hold.'
        if (!ship.interior) entries.push({ text: 'Release hold', press: () => this.release() })
      } else if (this.approaching) {
        tip = 'Matching drift · Closing to 54.4 m.'
        entries.push({ text: 'Abort approach', press: () => { if (this.approaching) this.release(ship) } })
      } else if (matchable(ship, wreck)) {
        tip = 'Match drift to approach and hold position.'
        entries.push({ text: 'Match drift', press: () => this.match(ship, wreck) })
      } else if (!block) entries.push({ text: 'Intercept', press: () => this.jump(ship, wreck) })
      return { readout, tip, entries, actions }
    }

    const first = this.readings[0], angle = bearing(ship, wreck)
    const strength = gain(angle, this.dish)
    const clear = !first || crosses(first, ship.position, angle)
    const readout = 'Bearing ' + degrees(angle) + ' · Dish ' + degrees(this.dish) + ' · ' + strength + '%'
    const tip = ship.jumpTime ? block : first && !clear ? block || 'First fix ' + degrees(first.bearing) + '. Jump to another listening point for a cross bearing.'
      : (first ? 'First fix ' + degrees(first.bearing) + '. ' : 'Two bearings needed. ') + (strength >= 90
        ? 'Strong signal. Record this bearing.' : 'Sweep to 90% or more, or use Tune assist.')
    entries.push(
      { text: 'Sweep −15°', press: () => { this.dish = wrap(this.dish - STEP) } },
      { text: 'Sweep +15°', press: () => { this.dish = wrap(this.dish + STEP) } },
      { text: 'Tune assist', press: () => { this.dish = wrap(Math.round(bearing(ship, wreck) / STEP) * STEP) } },
    )
    const host = ship.world.get('saturn')
    if (!block && canOrbit(host)) for (const [name, phase] of [['Point A', 0], ['Point B', Math.PI / 2]] as const) {
      const point = new Orbiter(name, 'Survey', host, ship.world, host.body.radius * 7, phase, 0, 0)
      if (first && !crosses(first, point.position, bearing(point, wreck))) continue
      entries.push({ text: 'Jump · ' + name, press: () => this.jump(ship, point) })
    }
    actions.push({ text: 'Record bearing', on: !ship.jumpTime && clear && strength >= 90, press: () => {
      if (ship.jumpTime || this.located) return
      const current = bearing(ship, wreck), previous = this.readings[0]
      if (gain(current, this.dish) < 90 || previous && !crosses(previous, ship.position, current)) return
      this.readings.push({ position: ship.position.toArray(), bearing: current })
    } })
    return { readout, tip, entries, actions, dial: { bearing: angle, dish: this.dish, strength, previous: first?.bearing } }
  }

  save() {
    const { wreck, listening, dish, locked } = this
    return {
      listening, dish, locked, readings: this.readings.map(r => ({ ...r, position: [...r.position] })),
      wreck: wreck && { host: wreck.host.body.id, lost: wreck.lost, p: wreck.position.toArray(), v: wreck.velocity.toArray(), q: wreck.attitude.toArray() },
    }
  }

  restore(ship: Ship, data: ReturnType<Signal['save']>): boolean {
    if (!data) return false
    const { listening, dish, locked, readings, wreck: pose } = data
    const vector = (a: number[]) => Array.isArray(a) && a.length === 3 && a.every(x => Number.isFinite(x) && Math.abs(x) <= 1e28)
    if (typeof listening !== 'boolean' || typeof locked !== 'boolean' || !Number.isInteger(dish) || dish < 0 || dish >= 360 ||
      dish % STEP || !Array.isArray(readings) || readings.length > 2 || readings.some(r =>
        !r || !vector(r.position) || !Number.isFinite(r.bearing) || r.bearing < 0 || r.bearing >= 360)) return false
    const [first, second] = readings
    if (second && !crosses(first!, new Vector3().fromArray(second.position), second.bearing)) return false
    let wreck: Vessel | undefined
    if (pose !== undefined) {
      if (!pose || !isBodyId(pose.host) || typeof pose.lost !== 'boolean' || !vector(pose.p) || !vector(pose.v) ||
        !Array.isArray(pose.q) || pose.q.length !== 4 || !pose.q.every(Number.isFinite) || Math.abs(Math.hypot(...pose.q) - 1) > 1e-6) return false
      wreck = new Freighter('Vesper', ship.world.get(pose.host), 0, 0)
      wreck.position.fromArray(pose.p)
      wreck.velocity.fromArray(pose.v)
      wreck.attitude.fromArray(pose.q)
      wreck.lost = pose.lost
    } else if (readings.length || listening) return false
    if (locked) {
      if (!wreck || wreck.lost || !wreck.host.exists || !second || ship.mothership || ship.secured || ship.arcade.active ||
        ship.assist !== 'coast' || ship.autopilot || ship.burn || ship.docking) return false
      goal.set(0, 0, HOLD).applyQuaternion(wreck.attitude)
      if (wreck.speed(ship) > 1e-6 || ship.attitude.angleTo(wreck.attitude) > 1e-6 ||
        goal.add(wreck.position).distanceTo(ship.position) > 1e-5) return false
    }
    this.wreck = wreck
    this.listening = listening
    this.dish = dish
    this.readings = readings.map(r => ({ bearing: r.bearing, position: [...r.position] }))
    this.locked = locked
    this.approach = undefined
    return true
  }
}
