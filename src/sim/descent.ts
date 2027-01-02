import { echoes } from './surface-nav.ts'
import { hasSea } from './elevation.ts'
import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { densityAt } from './hazards.ts'
import { occupied } from './expeditions.ts'
import { sourcesAt } from './light.ts'
import { gravityAt } from './propulsion.ts'
import type { Ship } from './ship.ts'
import type { Surface } from './surface.ts'

const zero = new Vector3(), forward = new Vector3(), aim = new Vector3(), site = new Vector3()
const matrix = new Matrix4(), pose = new Quaternion(), desired = new Vector3()
// A continuous burn at this setting leaves enough reactor output for shields and cooling.
export const DESCENT_THRUST = 0.36

function along(p: Vector3, up: Vector3) {
  p.projectOnPlane(up)
  if (p.lengthSq() < 1e-8) p.set(0, 1, 0).projectOnPlane(up)
  if (p.lengthSq() < 1e-8) p.set(1, 0, 0)
  return p.normalize()
}

/** From orbit, seek daylight and a view of the parent planet. From low flight, land near the pilot's chosen spot. */
function survey(ship: Ship, ground: Surface) {
  const { host, local, height } = ground
  const { body, spin, position } = host
  const inverse = spin.clone().invert()
  const parent = body.parent && ship.world.get(body.parent)
  const home = parent && parent.exists ? parent.position.clone().sub(position).normalize().applyQuaternion(inverse) : null
  const low = height < 0.1 * body.radius
  if (ship.site?.host === host) {
    const goal = ship.site.local.clone()
    const heading = along(home ?? new Vector3(0, 1, 0), goal)
    return { goal, heading }
  }
  const centre = local.clone()
  const star = sourcesAt(ship.world, position)[0]?.source
  const day = star ? star.position.clone().sub(position).normalize().applyQuaternion(inverse) : new Vector3()
  if (!low && home) {
    const lift = home.dot(day) < -0.85 ? 0.15 : 0.35
    centre.copy(along(day.clone(), home)).addScaledVector(home, lift).normalize()
  } else if (!low && day.lengthSq()) {
    centre.copy(along(local.clone(), day)).add(day).normalize()
  }
  const u = along(new Vector3(0, 1, 0), centre), v = u.clone().cross(centre)
  const goal = centre.clone()
  // Scan out from the desired coordinates for a dry, fairly level patch.
  for (let i = 0; i < 256; i++) {
    // Widen the search when the pilot is over open water.
    const a = i * 2.4, radius = i < 128 ? (i / 127) ** 2 * (low ? 0.025 : 1.5) : 0.025 + ((i - 128) / 127) ** 2 * 3
    goal.copy(centre).addScaledVector(u, Math.cos(a) * radius).addScaledVector(v, Math.sin(a) * radius).normalize()
    if (hasSea(body) && (ground.heights?.at(goal) ?? 1) < 0.02) continue
    if (!occupied(body.id, goal, body.radius) && !echoes.taken(body, goal) && ground.slopeAt(goal) < 8) break
  }
  const bow = home ?? (low ? new Vector3(0, 0, -1).applyQuaternion(ship.attitude).applyQuaternion(inverse) : u)
  return { goal, heading: along(bow, goal) }
}

/** Fly over the curved surface, then hover and settle. The same thrust and drag limits apply as in manual flight. */
export class Descent {
  private plan?: ReturnType<typeof survey>
  private mapped = false

  update(ship: Ship, ground: Surface, dt: number, gravity: Vector3, burn: Vector3, lift: boolean) {
    const { host, up, motion } = ground, { body } = host
    const { height } = ground, seconds = dt * ship.rate
    ship.pinned = host
    if (height < 3) ship.gear = true
    if (!this.plan || (!this.mapped && ground.heights)) {
      this.plan = survey(ship, ground)
      this.mapped = !!ground.heights
    }
    const { goal, heading } = this.plan
    const arc = lift ? 0 : 2 * Math.asin(Math.min(1, site.copy(goal).applyQuaternion(host.spin).distanceTo(up) / 2)) * body.radius
    // Keep an altitude reserve while travelling sideways. Limit approach to a fraction of the remaining distance per step.
    // Inside the last 20 cm, centimetres of lateral drift mustn't command a climb at touchdown.
    const clearanceArc = Math.max(0, arc - 0.0002)
    const altitude = lift ? 0.06 : Math.max(ground.surveying ? 70 : 0, Math.min(0.52 * body.radius, clearanceArc * 0.54))
    const error = height - altitude
    const interval = Math.max(2, 4 * seconds)
    const air = densityAt(body, Math.max(0, height * 0.6 - 24))
    const cap = Math.min(15, 0.32 / Math.sqrt(air))
    // Climb clear before traversing from a hover. Converge sideways faster than we descend to centre the pads.
    const clearance = Math.max(0.002, height) * 0.62
    // Keep margin for gravity, braking and the bend of the flight path under a lower thrust ceiling.
    const thrust = Math.min(DESCENT_THRUST, ship.systems.thrust)
    const traverse = Math.min(clearance, cap, Math.sqrt(arc * thrust * 0.39), arc / Math.max(2, 2.5 * seconds), Math.sqrt(body.radius * thrust / 6))
    const speed = lift ? 0.012 : Math.min(cap, Math.sqrt(Math.abs(error) * thrust * 0.44), Math.abs(error) / interval + 0.0007)
    // Flare before entering dense air. Keep the final descent under a metre per second.
    const terminal = 0.0007 + 0.16 * Math.max(0, height) ** 0.78
    let vertical = -Math.sign(error) * Math.min(speed, terminal)
    if (lift) vertical = Math.min(speed, -error / interval)
    forward.copy(heading).applyQuaternion(host.spin)
    along(forward, up)
    const pitch = 0.93 * MathUtils.smoothstep(Math.log1p(Math.max(0, height)), 0.2, 6)
    forward.addScaledVector(up, -Math.tan(pitch))
    pose.setFromRotationMatrix(matrix.lookAt(zero, forward, up))
    ship.attitude.rotateTowards(pose, dt * 0.52)
    if (!lift && height < 1 && ground.tilt > 8) vertical = Math.max(vertical, 0)
    if (lift && height >= 0.059) ship.setAssist('damp')
    const lateral = aim.copy(site).projectOnPlane(up)
    if (lateral.lengthSq() < 1e-16 && arc > 1) along(lateral.copy(forward), up)
    lateral.normalize()
    desired.copy(motion).addScaledVector(up, vertical).addScaledVector(lateral, traverse)
    gravityAt(ship.world, host, burn).add(ground.centripetal).sub(gravity).multiplyScalar(seconds)
    burn.add(desired).sub(ship.velocity).clampLength(0, DESCENT_THRUST * seconds)
    return lift ? 'Lift off' : ground.surveying ? 'Survey' : arc > 10 ? 'Transit' : height < 3 ? 'Final' : ship.systems.space.density > 0 ? 'Entry' : 'Descend'
  }
}
