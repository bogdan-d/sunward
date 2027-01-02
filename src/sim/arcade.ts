import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import type { Ship } from './ship.ts'
import type { State } from './world.ts'
import type { Vessel } from './vessel.ts'
import { LIGHT_SPEED } from './relativity.ts'
import { airAltitude, densityAt, surfaceMotion } from './hazards.ts'
import { keepOffRing, RingPort, ringGap } from './orbital-ring.ts'
import { cloudRadius, oblateClouds, stormAt, variableWeather } from './weather.ts'

export type Bearing = 'target' | 'wormhole' | 'event' | 'signal' | 'home'
export const speeds = [0.25, 0.5, 1, 2, 4] as const
const right = new Vector3(1, 0, 0), rotation = new Quaternion()
const wish = new Vector3(), away = new Vector3(), axis = new Vector3()
const level = new Quaternion(), basis = new Matrix4(), zero = new Vector3()
const approachSpeed = .019
const came = new Vector3()
const pitchLimit = Math.PI / 2 - 0.0001

/** Manual exploration drive. Like warp, travel is separate from the velocity handed back to orbital flight. */
export class ArcadeFlight {
  enabled = false
  speed = 1
  active = false
  entering = false
  leg?: Vector3
  facing: false | Bearing = false
  leveling = false
  pitch = 0
  readonly velocity = new Vector3()
  private readonly travel = new Vector3()
  private kick = 0
  private turnRemaining = 0
  private boosting = false
  private readonly offset = new Vector3()
  private frame?: State | Vessel
  private rotating = false
  private ring = Infinity
  private gustPhase = 0

  get load() {
    // Assisted translation bypasses the stick. Keep the vignette and jets in sync with it.
    const thrust = this.leg ? this.velocity.length() / approachSpeed : this.travel.length()
    return Math.min(1, thrust * .58)
  }
  get dodging() { return this.kick > 0 }

  /** Keyboard taps can begin and end between animation frames. */
  dodge(ship: Ship) {
    if (this.boosting || ship.brake || ship.paused || ship.contest) return
    this.entering = false
    this.leg = undefined
    ship.cancelPass()
    this.travel.copy(ship.thrust)
    if (!this.travel.lengthSq()) this.travel.z = -1
    this.travel.applyQuaternion(ship.attitude).setLength(3.6)
    this.kick = 0.14
    this.boosting = true
  }

  private brake() {
    this.travel.setScalar(0)
    this.velocity.setScalar(0)
    this.kick = 0
    this.boosting = false
  }

  halt() {
    this.facing = this.leveling = this.entering = false
    this.leg = undefined
    this.brake()
  }

  hold() {
    this.halt()
    this.active = true
  }

  reset() {
    this.halt()
    this.active = false
    this.pitch = 0
  }

  /** Undo the current pitch to find the yaw axis in ship coordinates. */
  steer(attitude: Quaternion, pitch: number, yaw: number) {
    const tilted = MathUtils.clamp(this.pitch + pitch, -pitchLimit, pitchLimit)
    axis.set(0, Math.cos(this.pitch), -Math.sin(this.pitch))
    attitude.multiply(rotation.setFromAxisAngle(axis, yaw))
    attitude.multiply(rotation.setFromAxisAngle(right, tilted - this.pitch)).normalize()
    this.pitch = tilted
  }

  faceOnce(towards: Bearing) {
    this.leveling = false
    this.facing = towards
    // A gate behind and above can take more than π in combined yaw and pitch,
    // especially while the ship is still coasting at 100×.
    this.turnRemaining = towards === 'target' ? Math.PI : 2 * Math.PI
  }

  /** Bring the marker to the nose without rolling, even when it starts behind us. */
  face(ship: Ship, dt: number, rate = 1, bearing = ship.weapons.bearing) {
    const to = bearing ? wish.copy(bearing) : ship.targetBearing(wish)
    to.normalize().applyQuaternion(rotation.copy(ship.attitude).invert())
    to.applyAxisAngle(right, this.pitch)
    const yaw = Math.abs(to.x) + Math.abs(to.z) < 1e-8 ? 0 : Math.atan2(-to.x, -to.z)
    const pitch = Math.asin(MathUtils.clamp(to.y, -1, 1)) - this.pitch
    const angle = Math.hypot(yaw, pitch)
    if (!to.lengthSq() || !angle) return true
    // At boost speed a fighter can circle faster than a comfortable headset turn.
    // Bound a manual turn. Autopilot tracking stays continuous.
    if (bearing && this.facing) {
      const step = Math.min(angle, dt * rate, this.turnRemaining)
      this.turnRemaining -= step
      this.steer(ship.attitude, pitch * step / angle, yaw * step / angle)
      return step === angle || !this.turnRemaining
    }
    const aligned = angle < 0.002
    const fraction = aligned ? 1 : Math.min(1 - Math.exp(-dt * 11), dt * rate / angle)
    this.steer(ship.attitude, pitch * fraction, yaw * fraction)
    return aligned
  }

  /** Match the local horizon on request. Never force a roll on a headset wearer. */
  level(ship: Ship, dt: number, headset: boolean) {
    const up = away.subVectors(ship.position, ship.host.position).normalize()
    const direction = wish.set(0, 0, -1).applyQuaternion(ship.attitude).projectOnPlane(up)
    if (direction.lengthSq() < 1e-8) direction.copy(right).applyQuaternion(ship.attitude).cross(up).negate()
    level.setFromRotationMatrix(basis.lookAt(zero, direction, up))
    ship.attitude.rotateTowards(level, dt * (headset ? 0.7 : 2.4))
    this.pitch = 0
    this.leveling = ship.attitude.angleTo(level) > 0.001
  }

  /** Find the closest surface, independently of navigation target or pinned instruments. */
  private clearance(ship: Ship) {
    const { position, ground } = ship
    let gap = Infinity, anchorGap = Infinity
    this.frame = ship.host
    for (const s of ship.world.states) {
      if (!s.exists) continue
      // Warp's stand-off radius can enclose an entire black-hole encounter.
      const offset = away.subVectors(position, s.position)
      const d = s === ground?.host ? ground.height : offset.length() - cloudRadius(s, offset)
      gap = Math.min(d, gap)
      // Slow down on approach, but don't hitch a ride on a distant passing probe.
      if (d < anchorGap && (s.body.kind !== 'craft' || d < 50 &&
        (ship.target === s || ship.world.motion(s.body.id, wish).distanceToSquared(ship.velocity) < 0.01))) {
        anchorGap = d
        this.frame = s
      }
    }
    // Reserve room for the hull and solar arrays. Docking controls handle the final approach.
    const consider = (craft?: Vessel) => {
      if (!craft || craft.lost) return
      const d = craft.range(ship) - craft.clearance
      if (d >= gap) return
      if (d < 50 && (craft === ship.contact || craft.velocity.distanceToSquared(ship.velocity) < 0.01)) this.frame = craft
      gap = d
    }
    const { signal } = ship.missions
    consider(ship.visitor.body)
    consider(ship.defense.body)
    const { station, wreck } = ship.forge
    // The station is dwarfed by its targets. Slow down enough to look around it, without holding the pilot back from them.
    if (station) gap = Math.min(gap, 6 * station.gap(ship))
    const { gate } = ship.beyond
    if (gate) gap = Math.min(gap, 2 * gate.gap(ship))
    if (signal.located) consider(signal.wreck)
    consider(ship.mothership)
    for (const craft of ship.traffic) consider(craft)
    if (ship.ice) {
      this.frame = ship.ice
      gap = Math.min(gap, .055, ship.ice.nearest / 1000)
    }
    // Drift with the collectors around the Sun, slowly enough to see them go by.
    // Slow down beside the ring around Earth, and turn with it.
    const ring = this.ring = ringGap(ship)
    gap = Math.min(gap, Math.max(1.5, ring))
    // A station of the ring turns with Earth, and what hovers beside it has to do the same.
    if (this.frame instanceof RingPort) this.frame = this.frame.host
    const swarm = ship.collectors.gap(ship)
    if (ship.collectors.anchor && swarm < anchorGap && 'body' in this.frame) this.frame = ship.collectors.anchor
    gap = Math.min(gap, swarm)
    // Stay with a cloud of debris, and slow down to fly among the pieces.
    if (wreck) {
      const { radius } = wreck.world, range = wreck.range(ship)
      if (range < 25 * radius && range - radius < anchorGap) {
        this.frame = wreck
        gap = Math.min(gap, Math.max(.2 * radius, range - 3 * radius))
      }
    }
    this.rotating = ground?.host === this.frame && ground.height < (ground.host.body.id === 'earth' ? 200 : 50) ||
      ring < 400 && 'body' in this.frame && this.frame.body.id === 'earth' ||
      this.frame === ship.host && oblateClouds(ship.host) && anchorGap < ship.host.body.radius * .3
    return Math.max(0, Math.min(gap, ship.field?.nearest ?? Infinity, ship.weapons.pace))
  }

  /** Stick response, braking and the distance covered use wall time, even at 100×. */
  move(ship: Ship, dt: number, headset: boolean) {
    this.active = true
    this.gustPhase += dt * 1.7
    const gap = this.clearance(ship), ring = this.ring
    wish.copy(ship.thrust).clampLength(0, 1)
    const boost = ship.boost && !ship.brake
    if (this.leg && (boost || ship.brake || wish.lengthSq() || !ship.ice?.tracking)) this.leg = undefined
    if (this.entering && (boost || ship.brake || wish.lengthSq() || this.facing || this.leveling ||
      ship.turn.lengthSq() || this.frame !== ship.ground?.host || gap < .25)) this.entering = false
    if (boost && !wish.lengthSq()) wish.z = -1
    wish.applyQuaternion(ship.attitude)
    // A desktop tap dodges in the chosen direction. In VR ease into boost without a camera kick.
    const game = ship.contest
    if (!headset && boost && !game) this.dodge(ship)
    this.boosting = boost
    let limit = 1000 * LIGHT_SPEED
    if (ship.brake) this.brake()
    else if (this.kick > 0) this.kick = Math.max(0, this.kick - dt)
    else {
      const response = boost ? 0.15 : wish.lengthSq() ? 0.18 : 0.24
      const decay = Math.exp(-dt / response)
      // Leaving a gravity well can increase the local speed scale faster than drag slows us.
      if (!wish.lengthSq() && !this.entering) limit = this.velocity.length() * decay
      this.travel.lerp(wish.multiplyScalar(boost ? game ? game.boost : 2.7 : 1), 1 - decay)
      if (this.travel.lengthSq() < 1e-6) this.travel.setScalar(0)
    }
    const frame = this.frame!
    const offset = this.offset.subVectors(ship.position, frame.position)
    const pace = this.speed * (headset ? 0.48 : 0.9)
    this.velocity.copy(this.travel).multiplyScalar(game ? game.pace : Math.max(gap, 0.025) * pace)
    if (this.leg && ship.ice) {
      const direction = wish.subVectors(this.leg, ship.ice.pilot)
      const metres = direction.length()
      if (metres < .08) this.halt()
      else {
        limit = Math.min(headset ? .011 : approachSpeed, metres * .002)
        this.velocity.copy(direction).applyQuaternion(ship.ice.attitude).setLength(limit)
      }
    } else if (this.entering) {
      // An assisted glide on the same terrain and air model as ordinary
      // flight. Pilot input takes over instantly. No forced camera turns.
      const up = away.copy(offset).normalize()
      this.velocity.set(0, 0, -1).applyQuaternion(ship.attitude).projectOnPlane(up)
        .setLength(Math.min(7.3, .26 * gap)).addScaledVector(up, -Math.min(3.1, gap * .22))
    } else if (gap < 1000 && !(game && ship.dive) && this.velocity.lengthSq()) {
      // Arcade thrusters compensate most of the drag and hold station at rest.
      const host = ship.host, id = host.body.id
      const rho = densityAt(host.body, airAltitude(host, away.subVectors(ship.position, host.position)))
      if (rho > 0) {
        const drag = Math.min(.6, Math.sqrt(rho) * .28)
        this.velocity.multiplyScalar(1 - drag)
        if (variableWeather(id) && ship.ground?.host === host) {
          const storm = stormAt(host.body, ship.ground.local, ship.world.ut, ship.weather[id])
          const gust = Math.sin(this.gustPhase)
          this.velocity.addScaledVector(away.cross(this.velocity).normalize(),
            Math.min(.02, this.velocity.length() * .08) * storm * gust * Math.min(1, rho * 100))
        }
      }
    }
    // A single step cannot consume the whole approach. At the surface allow an escape or a strafe.
    // A race is as fast on a slow display as on a fast one. The ground still lifts the ship over its slopes.
    this.velocity.clampLength(0, game ? limit : Math.min(limit, Math.max(gap, 0.025) * 0.25 / dt))
    // Nothing solid would stop it over clouds or the Sun.
    if (game?.floor) {
      const up = away.copy(offset).normalize(), inward = -this.velocity.dot(up), most = Math.max(0, gap - game.floor) / dt
      if (inward > most) this.velocity.addScaledVector(up, inward - most)
    }
    if (!ship.ice && gap < 0.1) {
      const outward = away.copy(offset).normalize()
      const inward = -this.velocity.dot(outward)
      const descent = Math.max(0, gap - 0.01) * Math.min(1.5, 0.25 / dt)
      if (inward > descent) this.velocity.addScaledVector(outward, inward - descent)
    }
    const start = came.copy(offset)
    offset.addScaledVector(this.velocity, dt)
    if (frame === ship.collectors.anchor && ship.collectors.contain(ship, start, offset)) ship.collectors.warn(ship)
    const earth = ship.world.get('earth')
    if (ship.ride && earth.exists) {
      if (boost || ship.brake || ship.thrust.lengthSq() || ship.ride.done) ship.ride = undefined
      else {
        this.frame = earth
        this.rotating = true
        offset.subVectors(ship.position, earth.position).applyQuaternion(rotation.copy(earth.spin).invert())
        const { ground } = ship
        ship.ride.move(earth.body.radius, offset, dt, ground?.host === earth ? Math.max(0, ground.radius(away.copy(offset).normalize()) - earth.body.radius) : 0)
        this.velocity.setScalar(0)
        return
      }
    }
    if (ring < 2000 && keepOffRing(ship.world, offset.add(away.subVectors(frame.position, earth.position)))) this.velocity.setScalar(0)
    if (ring < 2000) offset.sub(away.subVectors(frame.position, earth.position))
    if (this.rotating && 'body' in frame) {
      const ground = ship.ground
      offset.applyQuaternion(rotation.copy(frame.spin).invert())
      // Check the terrain under the new position. A radial descent limit alone misses rising slopes.
      if (ground && ground.height < 1) {
        const normal = away.copy(offset).normalize()
        const floor = ground.radius(normal) + ground.bottom(ship.gear) + Math.min(0.01, Math.max(0.001, ground.height))
        const lift = floor - offset.length()
        if (lift > 0) {
          offset.addScaledVector(normal, lift)
          this.velocity.addScaledVector(normal.applyQuaternion(ground.host.spin), lift / dt)
        }
      }
    }
  }

  /** Keep a stopped ship alongside a moving planet or station as the system advances. */
  follow(ship: Ship) {
    const frame = this.frame!
    if ('body' in frame) {
      if (!frame.exists) return this.reset()
      if (this.rotating) {
        this.offset.applyQuaternion(frame.spin)
        surfaceMotion(ship.world, frame, this.offset, ship.velocity)
      } else ship.world.motion(frame.body.id, ship.velocity)
    } else {
      if (frame.lost) return this.reset()
      ship.velocity.copy(frame.velocity)
    }
    ship.position.addVectors(frame.position, this.offset)
  }
}
