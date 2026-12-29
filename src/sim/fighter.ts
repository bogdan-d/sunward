import { Euler, Matrix4, Quaternion, Vector3 } from 'three'

export const SHRIKE = { shield: 150, hull: 240, port: new Vector3(0.52, -0.02, 0.6), engine: new Vector3(0.27, 0, -0.78) }
const basis = new Matrix4(), facing = new Quaternion(), origin = new Vector3()
const pilot = new Vector3(), radial = new Vector3(), across = new Vector3(), vertical = new Vector3()
const course = new Vector3(), aim = new Vector3(), bank = new Vector3(), relative = new Vector3()
const torpedoSpeed = 3.6
type Maneuver = 'Standby' | 'Strafing' | 'Pursuit' | 'Flanking' | 'On your six' | 'Evading' | 'Breaking off'

// Earliest intercept at constant velocity. The launch position is relative to the target.
export function intercept(from: Vector3, targetVelocity: Vector3, speed: number) {
  const b = from.dot(targetVelocity), c = from.lengthSq()
  const discriminant = b * b + (speed * speed - targetVelocity.lengthSq()) * c
  if (discriminant < 0) return Infinity
  const divisor = b + Math.sqrt(discriminant)
  return divisor > 0 ? c / divisor : Infinity
}

/** The Shrike shares the pilot's orbit. Its local +Z axis points out of the launchers. */
export class Fighter {
  readonly radius = 0.32
  readonly attitude: Quaternion
  readonly at: Vector3
  private readonly up: Vector3
  readonly velocity = new Vector3()
  private readonly approach = new Vector3()
  shield = SHRIKE.shield
  hull = SHRIKE.hull
  reload = 1.25
  private side = 1
  private maneuver: Maneuver = 'Standby'
  private time = 0
  private started = 0
  private sinceHit = Infinity
  private nextFlank = 2.4
  private nextBreak = 1.6
  private nextDodge = 1.3
  private sweep = 1
  private charging = false

  get tactic() { return this.charging ? 'Recharging' : this.maneuver }
  get flash() { return Math.max(0, 0.16 - this.sinceHit) }
  get thrust() { return Math.min(1, this.velocity.length() / 2.4) }

  constructor(pilot: Quaternion, occupied: boolean) {
    this.at = new Vector3(occupied ? 1.45 : 0, 0, -3.4).applyQuaternion(pilot)
    this.up = new Vector3(0, 1, 0).applyQuaternion(pilot)
    this.attitude = pilot.clone().multiply(facing.setFromEuler(new Euler(0.47, -0.64, -0.18, 'YXZ')))
  }

  muzzle(out: Vector3) {
    const { x, y, z } = SHRIKE.port
    return out.set(this.side * x, y, z).multiplyScalar(this.radius).applyQuaternion(this.attitude).add(this.at)
  }

  hit() {
    this.sinceHit = 0
    this.charging = false
  }

  private choose(range: number, nose: Vector3, threat: boolean): Maneuver {
    const t = this.time, elapsed = t - this.started
    if (this.maneuver === 'Breaking off') {
      if (elapsed < 5.5 && this.shield < SHRIKE.shield * 0.65 && range < 9) return 'Breaking off'
      this.nextBreak = t + 7
    }
    if (this.shield < SHRIKE.shield * 0.25 && t >= this.nextBreak && range < 5) return 'Breaking off'

    if (range > 5.2 || this.maneuver === 'Pursuit' && range > 3.6) return 'Pursuit'
    if (this.maneuver === 'Evading' && elapsed < 0.82) return 'Evading'
    if ((threat || this.sinceHit < 0.25) && t >= this.nextDodge) {
      this.sweep *= -1
      this.nextDodge = t + 3.4
      return 'Evading'
    }

    // Aim for the stern as it was at the start of the pass. Turning to meet
    // Shrike should spoil the flank instead of starting an endless turn fight.
    const alignment = radial.dot(nose), side = across.dot(nose)
    if (alignment < -0.72) return 'On your six'
    if (this.maneuver === 'Flanking' && elapsed < 4.8 && radial.dot(this.approach) > -0.72 &&
      (elapsed < 1 || alignment < 0.87)) return 'Flanking'
    if (this.maneuver === 'On your six' || this.maneuver === 'Flanking') {
      this.sweep = side > 0 ? 1 : -1
      this.nextFlank = t + 2.4
    }
    if (t >= this.nextFlank) {
      this.nextFlank = t + 8
      this.approach.copy(nose)
      if (Math.abs(side) > 0.1) this.sweep = side > 0 ? -1 : 1
      return 'Flanking'
    }
    return 'Strafing'
  }

  private steer(dt: number, range: number) {
    const mode = this.maneuver
    if (mode === 'Pursuit') {
      const speed = Math.min(10, Math.max(3.6, range * 0.55, pilot.length() + 1.8))
      course.copy(pilot).multiplyScalar(Math.min(2, intercept(this.at, pilot, speed))).sub(this.at).setLength(speed)
    } else {
      let distance = 3.3, lateral = this.time < 1.3 ? 0.48 : 0.86, lift = 0.22 * Math.sin(this.time * 1.6)
      if (mode === 'Flanking') {
        distance = 2.7
        lateral = 1.95
        lift = -this.approach.dot(vertical)
      } else if (mode === 'Evading') {
        lateral = 2.1
        lift = 1.15 * this.sweep
      } else if (mode === 'Breaking off') distance = 6.4
      else if (mode === 'On your six') lateral = 0.32
      course.copy(radial).multiplyScalar((distance - range) * 1.8)
        .addScaledVector(across, lateral * this.sweep).addScaledVector(vertical, lift)
        .clampLength(0, 3.2).addScaledVector(pilot, 0.85).clampLength(0, 9)
    }
    this.velocity.add(course.sub(this.velocity).clampLength(0, 6 * dt))
    // Leave room for a flyby even when the pilot reverses a high-speed boost.
    const closing = radial.dot(pilot) - radial.dot(this.velocity)
    const limit = Math.max(0, range - 1.1) * 3
    if (closing > limit) this.velocity.addScaledVector(radial, closing - limit)
  }

  step(dt: number, drift: Vector3, nose: Vector3, engaged: boolean, threat: boolean) {
    this.sinceHit += dt
    if (!engaged) {
      this.at.sub(drift)
      if (this.maneuver === 'Standby') {
        this.velocity.copy(this.at)
        this.at.clampLength(1.2, 6)
        this.velocity.subVectors(this.at, this.velocity).divideScalar(dt)
      }
      return
    }
    this.time += dt
    pilot.copy(drift).divideScalar(dt)
    const range = this.at.length()
    radial.copy(this.at).normalize()
    across.crossVectors(radial, this.up)
    if (across.lengthSq() < 1e-6) across.set(1, 0, 0).applyQuaternion(this.attitude).projectOnPlane(radial)
    across.normalize()
    vertical.crossVectors(across, radial)
    const next = this.choose(range, nose, threat)
    if (this.maneuver !== next) {
      this.started = this.time
      this.maneuver = next
    }
    this.steer(dt, range)
    this.charging = next === 'Breaking off' && range > 4.5 && this.sinceHit > 2
    if (this.charging) this.shield = Math.min(SHRIKE.shield * 0.65, this.shield + 34 * dt)

    const attack = next !== 'Breaking off' && next !== 'Evading'
    // A torpedo inherits the launcher's motion, including a fast pursuit or a sideways pass.
    relative.subVectors(pilot, this.velocity)
    const lead = intercept(this.at, relative, torpedoSpeed)
    if (attack) aim.copy(relative).multiplyScalar(Math.min(lead, 2)).sub(this.at)
    else aim.copy(this.velocity)
    bank.copy(vertical).addScaledVector(across, -this.velocity.dot(across) * 0.25)
    facing.setFromRotationMatrix(basis.lookAt(aim, origin, bank))
    this.attitude.rotateTowards(facing, 2.5 * dt)

    // Launch from the start of this step. The weapons simulation sweeps both the shot and the pilot.
    let shot
    const aligned = attack && lead > 0.55 && lead < 3.5 && this.attitude.angleTo(facing) < 0.25
    this.reload = Math.max(aligned ? 0 : 0.7, this.reload - dt)
    if (!this.reload) {
      const at = this.muzzle(new Vector3())
      const arrival = intercept(at, relative, torpedoSpeed)
      if (arrival < 4) {
        const velocity = relative.clone().multiplyScalar(arrival).sub(at).setLength(torpedoSpeed).add(this.velocity)
        shot = { kind: 'Enemy torpedo' as const, at, velocity, life: 4 }
        this.side *= -1
        this.reload = 2.45
      }
    }
    this.at.addScaledVector(this.velocity, dt).sub(drift)
    return shot
  }
}
