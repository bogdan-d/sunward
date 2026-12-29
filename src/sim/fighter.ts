import { Euler, Matrix4, Quaternion, Vector3 } from 'three'

export const SHRIKE = { shield: 150, hull: 240, port: new Vector3(0.52, -0.02, 0.6), engine: new Vector3(0.27, 0, -0.78) }
export const DIFFICULTIES = ['Cadet', 'Standard', 'Veteran'] as const
export type Difficulty = typeof DIFFICULTIES[number]
// Reaction and flank delays are multiples of the original duel timings.
const tactics = {
  Cadet:    { reaction: 1.65, turn: 1.8, reload: 3.2, dodge: 6,   flank: 3,    retreat: 0.1 },
  Standard: { reaction: 1,    turn: 2.5, reload: 2.45, dodge: 3.4, flank: 1,    retreat: 0.25 },
  Veteran:  { reaction: 0.64, turn: 3.4, reload: 2,   dodge: 2.2, flank: 0.65, retreat: 0.4 },
}
const basis = new Matrix4(), facing = new Quaternion(), origin = new Vector3()
const pilot = new Vector3(), radial = new Vector3(), across = new Vector3(), vertical = new Vector3()
const course = new Vector3(), aim = new Vector3(), bank = new Vector3(), relative = new Vector3()
const change = new Vector3(), separation = new Vector3()
const torpedoSpeed = 3.6
type Maneuver = 'Standby' | 'Strafing' | 'Pursuit' | 'Flanking' | 'On your six' | 'Evading' | 'Breaking off' | 'Covering'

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
  private readonly lastPilot = new Vector3()
  shield = SHRIKE.shield
  hull = SHRIKE.hull
  reload: number
  private side = 1
  private maneuver: Maneuver = 'Standby'
  private time = 0
  private started = 0
  private sinceHit = Infinity
  private nextFlank: number
  private nextBreak: number
  private nextDodge: number
  private sweep = 1
  private charging = false

  get tactic() { return this.charging ? 'Recharging' : this.maneuver }
  get flash() { return Math.max(0, 0.16 - this.sinceHit) }
  get thrust() { return Math.min(1, this.velocity.length() / 2.4) }

  constructor(pilot: Quaternion, occupied: boolean, readonly difficulty: Difficulty, readonly slot: number, private readonly reloadScale = 1) {
    const skill = tactics[difficulty]
    this.reload = (1.25 * skill.reaction + slot * skill.reload * 0.55) * reloadScale
    this.nextFlank = (slot === 1 ? 1.2 : 2.4) * skill.flank
    this.nextBreak = 1.6 * skill.reaction
    this.nextDodge = 1.3 * skill.reaction
    if (slot) {
      this.sweep = slot === 1 || occupied ? -1 : 1
      this.at = new Vector3(1.65 * this.sweep, slot === 1 ? 0.7 : -0.46, -4.25)
    } else this.at = new Vector3(occupied ? 1.45 : 0, 0, -3.4)
    this.at.applyQuaternion(pilot)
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

  private choose(range: number, nose: Vector3, threat: boolean, wing: readonly Fighter[], retreat?: Fighter): Maneuver {
    const t = this.time, elapsed = t - this.started, skill = tactics[this.difficulty]
    if (this.maneuver === 'Breaking off') {
      if (elapsed < 5.5 && this.shield < SHRIKE.shield * 0.65 && range < 9) return 'Breaking off'
      this.nextBreak = t + 7 * skill.reaction
    }
    // A veteran finishes the evasive pass before exposing its stern to recharge.
    const evading = this.maneuver === 'Evading' && elapsed < 0.82
    if (!retreat && this.shield < SHRIKE.shield * skill.retreat && t >= this.nextBreak && range < 5 &&
      !(evading && this.difficulty === 'Veteran')) return 'Breaking off'

    // One ship screens the retreat. A third keeps attacking from another bearing.
    if (retreat) {
      let escort: Fighter | undefined
      for (const f of wing) {
        if (f === retreat || !f.hull || f.at.lengthSq() > 5.2 ** 2) continue
        if (f.maneuver === 'Covering' && f.shield) { escort = f; break }
        if (!escort || f.shield > escort.shield) escort = f
      }
      if (escort === this) return 'Covering'
    }
    if (range > 5.2 || this.maneuver === 'Pursuit' && range > 3.6) return 'Pursuit'
    if (evading) return 'Evading'
    if ((threat || this.sinceHit < 0.25) && t >= this.nextDodge) {
      this.sweep *= -1
      this.nextDodge = t + skill.dodge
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
      this.nextFlank = t + 2.4 * skill.flank
    }
    if (t >= this.nextFlank && !wing.some(f => f !== this && f.hull && (f.maneuver === 'Flanking' || f.maneuver === 'On your six'))) {
      this.nextFlank = t + 8 * skill.flank
      this.approach.copy(nose)
      if (Math.abs(side) > 0.1) this.sweep = side > 0 ? -1 : 1
      return 'Flanking'
    }
    return 'Strafing'
  }

  private steer(dt: number, range: number, wing: readonly Fighter[], retreat?: Fighter) {
    const mode = this.maneuver
    const boost = mode === 'Evading' && this.difficulty === 'Veteran'
    if (mode === 'Pursuit') {
      const speed = Math.min(10, Math.max(3.6, range * 0.55, pilot.length() + 1.8))
      course.copy(pilot).multiplyScalar(Math.min(2, intercept(this.at, pilot, speed))).sub(this.at).setLength(speed)
    } else if (mode === 'Covering' && retreat) {
      // Cross the pilot's line of fire. The normal weapon traces decide what gets hit.
      course.copy(retreat.at).setLength(2.35).sub(this.at).multiplyScalar(2.5)
      if (radial.dot(retreat.at) < 0) course.addScaledVector(across, 4 * this.sweep)
      course.clampLength(0, 3.8).addScaledVector(pilot, 0.85)
    } else {
      let distance = 3.3, lateral = this.time < 1.3 ? 0.48 : 0.86, lift = 0.22 * Math.sin(this.time * 1.6)
      if (mode === 'Flanking') {
        distance = 2.7
        lateral = 1.95
        lift = -this.approach.dot(vertical)
      } else if (mode === 'Evading') {
        if (boost) distance = 2.2
        lateral = boost ? 4.2 : 2.1
        lift = 1.15 * this.sweep
      } else if (mode === 'Breaking off') distance = 6.4
      else if (mode === 'On your six') lateral = 0.32
      course.copy(radial).multiplyScalar((distance - range) * 1.8)
        .addScaledVector(across, lateral * this.sweep).addScaledVector(vertical, lift)
        .clampLength(0, boost ? 4.6 : 3.2).addScaledVector(pilot, 0.85).clampLength(0, 9)
    }
    for (const other of wing) {
      if (other === this || !other.hull) continue
      // Steer around a crossing wingmate before the hulls meet, including a handoff after recharging.
      separation.subVectors(this.at, other.at)
      relative.subVectors(this.velocity, other.velocity)
      const closest = -separation.dot(relative) / (relative.lengthSq() || 1)
      separation.addScaledVector(relative, Math.max(0, Math.min(0.65, closest)))
      const gap = separation.length()
      if (gap < 1.6) course.addScaledVector(separation, 5 * (1.6 - gap) / (gap || 1))
    }
    this.velocity.add(course.sub(this.velocity).clampLength(0, (boost ? 12 : 6) * dt))
    // Leave room for a flyby even when the pilot reverses a high-speed boost.
    const closing = radial.dot(pilot) - radial.dot(this.velocity)
    const limit = Math.max(0, range - 1.1) * 3
    if (closing > limit) this.velocity.addScaledVector(radial, closing - limit)
  }

  /** Choose velocity and launch before any fighter changes position. */
  command(dt: number, drift: Vector3, nose: Vector3, engaged: boolean, threat: boolean, wing: readonly Fighter[]) {
    this.sinceHit += dt
    if (!engaged) {
      this.velocity.setScalar(0)
      if (this.maneuver !== 'Standby') return
      // Hold formation with the pilot until the first shot. Clamping each ship
      // independently would pile them up at the same range on a long boost.
      if (wing.length > 1) this.velocity.copy(drift).divideScalar(dt)
      else {
        relative.subVectors(this.at, drift)
        this.velocity.copy(relative).clampLength(1.2, 6).sub(relative).divideScalar(dt)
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
    const retreat = wing.find(f => f !== this && f.hull && f.maneuver === 'Breaking off')
    const next = this.choose(range, nose, threat, wing, retreat)
    if (this.maneuver !== next) {
      this.started = this.time
      this.maneuver = next
    }
    this.steer(dt, range, wing, retreat)
    this.charging = next === 'Breaking off' && range > 4.5 && this.sinceHit > 2
    if (this.charging) this.shield = Math.min(SHRIKE.shield * 0.65, this.shield + 34 * dt)

    const attack = next !== 'Breaking off' && next !== 'Evading', skill = tactics[this.difficulty]
    // A torpedo inherits the launcher's motion, including a fast pursuit or a sideways pass.
    relative.subVectors(pilot, this.velocity)
    if (this.difficulty === 'Cadet') relative.addScaledVector(pilot, -0.5)
    if (this.difficulty === 'Veteran') {
      // Anticipate a short continuation of the pilot's acceleration, never steer after launch.
      relative.add(change.subVectors(pilot, this.lastPilot).multiplyScalar(0.23 / dt).clampLength(0, 0.32))
      this.lastPilot.copy(pilot)
    }
    const lead = intercept(this.at, relative, torpedoSpeed)
    if (attack) aim.copy(relative).multiplyScalar(Math.min(lead, 2)).sub(this.at)
    else aim.copy(this.velocity)
    bank.copy(vertical).addScaledVector(across, -this.velocity.dot(across) * 0.25)
    facing.setFromRotationMatrix(basis.lookAt(aim, origin, bank))
    this.attitude.rotateTowards(facing, skill.turn * dt)

    // Launch from the start of this step. The weapons simulation sweeps both the shot and the pilot.
    let shot
    const aligned = attack && lead > 0.55 && lead < 3.5 && this.attitude.angleTo(facing) < 0.25
    this.reload = Math.max(aligned ? 0 : 0.7 * skill.reaction, this.reload - dt)
    if (!this.reload) {
      const at = this.muzzle(new Vector3())
      const arrival = intercept(at, relative, torpedoSpeed)
      if (arrival < 4) {
        const velocity = relative.clone().multiplyScalar(arrival).sub(at).setLength(torpedoSpeed).add(this.velocity)
        shot = { kind: 'Enemy torpedo' as const, at, velocity, life: 4 }
        this.side *= -1
        const reload = skill.reload * this.reloadScale
        this.reload = reload
        // Stagger the salvo and leave room for wingmates before taking another shot.
        for (const other of wing) if (other !== this && other.hull) {
          other.reload = Math.max(other.reload, reload * 0.42)
          this.reload += reload * 0.52
        }
      }
    }
    return shot
  }
}
