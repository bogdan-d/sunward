import { Vector3 } from 'three'
import { FRAGMENTS } from '../data/bodies.ts'
import { binding, split, type Mass, type Stream } from './debris.ts'
import { DENSITY, planetOrRock, templateOf } from './experiment.ts'
import { environmentState } from './environment.ts'

/** Mix the inventories by surface area, then estimate the fraction of gas and
 * steam unbound by the shock from the dissipated energy per unit mass. */
function stripAtmosphere(target: Mass, sources: Mass[], dissipated: number) {
  if (!target.environment || target.remnant === 'fragment') return 0
  const loss = Math.min(1, 2 * dissipated / (target.gm / target.radius))
  const retained = target.gm / sources.reduce((sum, b) => sum + b.gm, 0)
  let gas = 0, carbon = 0, water = 0, steam = 0
  for (const b of sources) {
    if (!b.environment) continue
    const area = (b.radius / target.radius) ** 2 * retained
    gas += area * b.environment.gas
    carbon += area * b.environment.gas * b.environment.co2
    water += area * b.environment.water
    steam += area * environmentState(b, b.environment, b.temperature!, templateOf(b)).vapour
  }
  target.environment = { gas: gas * (1 - loss), co2: gas ? Math.min(1, carbon / gas) : 0, water: Math.max(0, water - steam * loss) }
  return gas + steam > 0 ? loss : 0
}

/** Simplified gravity-regime scaling from Leinhardt & Stewart (2012). Compare the
 * kinetic energy per unit total mass to the energy that disperses half the mass. */
function disruptionEnergy(a: Mass, b: Mass, reduced: number, offset: number) {
  const gm = a.gm + b.gm
  const referenceRadius = Math.cbrt(gm * DENSITY) // combined mass at 1 g/cm³
  const small = referenceRadius < 1000
  const coupling = small ? 0.37 : 0.36
  const threshold = (small ? 5 : 1.9) * 0.6 * gm / referenceRadius
  // Approximate material correction relative to two purely self-gravitating rocks.
  const strength = (a.gm * binding(a) * a.radius ** 2 + b.gm * binding(b) * b.radius ** 2)
    / (a.gm ** 2 / a.radius + b.gm ** 2 / b.radius)
  // Only a spherical cap of the projectile overlaps the target in an oblique impact.
  const height = Math.min(2, (1 - offset) * (a.radius + b.radius) / b.radius)
  const fraction = height ** 2 * (3 - height) / 4
  const interacting = a.gm * b.gm * fraction / (a.gm + b.gm * fraction)
  return threshold * strength * (gm / (4 * reduced)) ** (2 / (3 * coupling) - 1) * (reduced / interacting) ** (2 - 1.5 * coupling)
}

/** Leinhardt & Stewart, eqs. 46–52. Reverse a grazing impact to estimate
 * how much of the departing projectile survives its passage through the target. */
function erosion(a: Mass, b: Mass, offset: number, speed: number) {
  const overlap = (a.radius + b.radius) * (1 - offset)
  const phi = 2 * Math.acos(Math.max(-1, Math.min(1, overlap / b.radius - 1)))
  const area = b.radius ** 2 * (Math.PI - (phi - Math.sin(phi)) / 2)
  const length = 2 * Math.sqrt(Math.max(0, a.radius ** 2 - (a.radius - overlap / 2) ** 2))
  const fraction = Math.min(1, area * length / (4 * Math.PI / 3 * a.radius ** 3))
  if (fraction < 1e-8) return 0
  const slice = { ...a, gm: a.gm * fraction, radius: a.radius * Math.cbrt(fraction) }
  const gm = b.gm + slice.gm, reduced = b.gm * slice.gm / gm
  const severity = 0.5 * reduced * speed ** 2 / gm / disruptionEnergy(b, slice, reduced, 0)
  return Math.min(0.5, 1 - gm / b.gm * (1 - 0.5 * severity))
}

const inertia = (m: Mass) => 0.4 * m.gm * m.radius ** 2
const radiansPerDay = 2 * Math.PI / 86400

function poleOf(m: Mass) {
  const tilt = (m.tilt ?? 0) * Math.PI / 180
  return m.spinAxis ? new Vector3().fromArray(m.spinAxis) : new Vector3(Math.sin(tilt), Math.cos(tilt), 0)
}

/** A complete breakup has several independently gravitating clumps when
 * slots permit. Re-colliding fragments never multiply without bound. */
function shatter(m: Mass, all: Mass[], axis: Vector3, tangent: Vector3, severity: number) {
  const free = FRAGMENTS.filter(slot => !all.some(b => b.id === slot.id)).slice(0, 4)
  if (free.length < 3) return split(m, all, axis, 0, 0.5, true)
  // Resolve the ejecta as a few progressively smaller parcels with a
  // wider spread for the lighter, faster material. Use the same pattern
  // when rewinding and branching an experiment.
  const weights = [1, .57, .32].slice(0, free.length - 1)
  const total = weights.reduce((sum, w) => sum + w, 0)
  const largest = Math.max(1 / (1 + total), 1 - 0.5 * severity)
  const mean = new Vector3()
  const pieces = free.map((slot, i) => {
    const fraction = i ? (1 - largest) * weights[i - 1]! / total : largest
    const angle = (free.length === 4 ? [-.18, 1.33, 2.71, 4.83] : [-.18, 1.81, 3.91])[i]!
    const p = axis.clone().multiplyScalar(-Math.cos(angle)).addScaledVector(tangent, Math.sin(angle))
    p.multiplyScalar(m.radius * (1.1 + .21 * i))
    mean.addScaledVector(p, fraction)
    return {
      ...slot, name: m.name + ' fragment ' + (i + 1), template: 'vesta', remnant: 'fragment',
      material: m.material, temperature: m.temperature, gm: m.gm * fraction,
      radius: m.radius * Math.cbrt(fraction), p, v: m.v.clone(),
    } satisfies Mass
  })
  for (const piece of pieces) piece.p.sub(mean).add(m.p)
  return pieces
}

/** A thin spray launched from the contact side. Its mass is already in the survivors. */
function ejecta(host: Mass, radius: number, axis: Vector3, speed: number, ut: number, direction: number, severity: number): Stream {
  return {
    ut, direction, host: host.id, mu: host.gm, plume: Math.min(1, severity), hot: speed > 2,
    position: axis.clone().multiplyScalar(host.radius * 1.001).toArray(),
    velocity: axis.clone().multiplyScalar(speed * 0.3 * direction).toArray(),
    radius: Math.min(radius, host.radius) * 0.25, speed: speed * 0.2,
  }
}

export function impact(a: Mass, b: Mass, all: Mass[], ut: number, direction: number, pole = poleOf) {
  if (!planetOrRock(a) || !planetOrRock(b)) return null
  const gm = a.gm + b.gm, share = b.gm / gm, contact = a.radius + b.radius
  const p = a.p.clone().lerp(b.p, share), v = a.v.clone().lerp(b.v, share)
  const relative = b.v.clone().sub(a.v), speed = relative.length()
  const axis = b.p.clone().sub(a.p).normalize()
  if (!axis.lengthSq()) axis.copy(relative).normalize().multiplyScalar(-direction)
  const offset = speed ? Math.min(1, axis.clone().cross(relative).length() / speed) : 0
  const angle = Math.round(Math.asin(offset) * 180 / Math.PI)
  const detail = ` · ${+speed.toPrecision(3)} km/s · ${angle}° from head-on`
  const escape2 = 2 * gm / contact
  const reduced = a.gm * share
  const energy = 0.5 * reduced / gm * speed ** 2
  const severity = energy / disruptionEnergy(a, b, reduced, offset)
  const angular = b.p.clone().sub(a.p).cross(relative).multiplyScalar(reduced)
  const spinOf = (m: Mass) => pole(m).multiplyScalar(m.day ? inertia(m) * radiansPerDay / m.day : 0)
  const finish = (parts: Mass[], message: string, spinCost = 0, graze = false) => {
    // Measure the loss in the centre-of-mass frame, including recoil and escaping clumps.
    // Illustrative 12% retained as heat, 1000 J/(kg K). Cap heating as vaporisation is unresolved.
    const remaining = parts.reduce((e, m) => e + 0.5 * m.gm / gm * m.v.distanceToSquared(v), 0)
    const dissipated = Math.max(0, energy - remaining - spinCost / gm)
    const rise = 120 * dissipated
    const loss = stripAtmosphere(parts[0]!, graze ? [a] : [a, b], dissipated)
    const secondaryLoss = graze ? stripAtmosphere(parts[1]!, [b], dissipated) : 0
    for (const m of parts) if (m.temperature != null && m.temperature < 3500)
      m.temperature = Math.min(3500, m.temperature + rise)
    const plume = severity > 0 ? ejecta(parts[0]!, b.radius, axis, speed, ut, direction, severity) : undefined
    return { parts, text: message + detail, plume, loss, secondaryLoss, graze }
  }

  // Treat the remnants as uniform spheres. Share angular momentum between
  // their rotation and tangential recoil at a common angular velocity.
  function redistributeSpin(before: Mass[], parts: Mass[], angular = new Vector3(), normal = new Vector3()) {
    let oldSpin = 0
    for (const m of before) {
      const rate = m.day ? radiansPerDay / m.day : 0
      angular.addScaledVector(pole(m), inertia(m) * rate)
      oldSpin += 0.5 * inertia(m) * rate ** 2
    }
    const moment = parts.reduce((sum, m) => sum + inertia(m), 0)
    const orbital = parts.reduce((sum, m) => sum + m.gm * m.p.distanceToSquared(p), 0)
    // Let widely dispersed clumps carry excess spin in their relative motion.
    const along = angular.dot(normal)
    const limit = Math.min(...parts.map(m => Math.sqrt(m.gm / m.radius ** 3)))
    const rateOut = along / (moment + orbital)
    const turn = normal.multiplyScalar(orbital && Math.abs(rateOut) > limit
      ? (along - Math.sign(rateOut) * moment * limit) / orbital : rateOut)
    const spin = angular.addScaledVector(turn, -orbital).divideScalar(moment)
    const rate = spin.length()
    for (const m of parts) {
      m.day = rate > 1e-14 ? radiansPerDay / rate : 0
      m.spinAxis = rate ? spin.clone().normalize().toArray() : [0, 1, 0]
      m.tilt = Math.acos(Math.max(-1, Math.min(1, m.spinAxis[1]!))) * 180 / Math.PI
      if (turn.lengthSq()) m.v.add(turn.clone().cross(m.p.clone().sub(p)))
    }
    return Math.max(0, 0.5 * moment * rate ** 2 - oldSpin)
  }

  const radius = Math.cbrt(a.radius ** 3 + b.radius ** 3)
  if (offset > a.radius / contact && severity < 1) {
    // Keep tangential motion. Dissipate most of the normal kinetic energy at contact.
    const inward = relative.dot(axis)
    const separation = contact * (1 + 1e-9)
    const out = relative.clone().addScaledVector(axis, -inward).multiplyScalar(a.p.distanceTo(b.p) / separation)
    out.addScaledVector(axis, direction * 0.45 * Math.abs(inward))
    const escaping = out.lengthSq() > escape2
    // A compact sphere cannot retain more spin than its surface can bind.
    const overspin = angular.clone().add(spinOf(a)).add(spinOf(b)).length() > 0.4 * gm * Math.sqrt(gm * radius)
    if (escaping || (overspin && out.lengthSq() > 0.5 * escape2)) {
      // Clear the contact boundary even if the integration stopped a little inside it.
      const recoil = (m: Mass, f: number) => ({
        ...m, p: p.clone().addScaledVector(axis, f * separation), v: v.clone().addScaledVector(out, f),
      })
      const target = recoil(a, -share), runner = recoil(b, 1 - share)
      const loss = erosion(a, b, offset, speed)
      const message = b.name + ' grazed ' + a.name
      if (loss >= 0.01 && b.remnant !== 'fragment') {
        // Spend part of the lost normal motion on separating the runner
        // and its ejecta perpendicular to the encounter plane.
        const normal = axis.clone().cross(out).normalize()
        const recoilSpeed = Math.sqrt(0.35 * reduced * (speed ** 2 - out.lengthSq()) / (b.gm * loss * (1 - loss)))
        const chips = split(runner, all, normal, direction * recoilSpeed, loss, loss === 0.5)
        if (chips.length > 1) {
          const label = loss === 0.5 ? ' and broke apart' : ' and lost ' + Math.round(loss * 100) + '% of its mass'
          return finish([target, ...chips], message + label, redistributeSpin([b], chips), true)
        }
      }
      return finish([target, runner], message + (escaping ? ' and escaped' : ' and remained bound'), 0, true)
    }
  }

  const merged = { ...a, gm, p, v, radius }
  if (a.temperature != null && b.temperature != null) merged.temperature = a.temperature + share * (b.temperature - a.temperature)
  const normal = angular.clone().normalize()
  const merge = () => finish([merged], b.name + ' merged with ' + a.name, redistributeSpin([a, b], [merged], angular))
  if (speed ** 2 <= escape2 || severity < 0.02) return merge()

  const full = severity >= 1, fraction = Math.min(0.5, 0.5 * severity)
  if (a.remnant === 'fragment' && !full) return merge()
  const tangent = normal.clone().cross(axis)
  if (!tangent.lengthSq()) tangent.set(Math.abs(axis.y) < 0.9 ? 0 : 1, Math.abs(axis.y) < 0.9 ? 1 : 0, 0).projectOnPlane(axis).normalize()
  const parts = full && a.remnant !== 'fragment' && b.remnant !== 'fragment'
    ? shatter(merged, all, axis, tangent, severity)
    : split(merged, all, axis, 0, fraction, full)
  if (!full && parts.length === 1) return merge()
  const spinCost = redistributeSpin([a, b], parts, angular, normal)
  // Reserve half the available kinetic energy for heating and damage. An
  // oblique hit already spent some of the remainder on spin and sideways motion.
  const recoil = parts.reduce((total, m) => total + m.gm * m.v.distanceToSquared(v), 0)
  const spread = parts.reduce((total, m) => total + m.gm * m.p.distanceToSquared(p), 0)
  if (spread) {
    const expansion = direction * Math.sqrt(Math.max(0, energy * gm - recoil - 2 * spinCost) / spread)
    for (const m of parts) m.v.addScaledVector(m.p.clone().sub(p), expansion)
  }
  const text = full ? a.name + ' and ' + b.name + ' shattered'
    : b.name + ' hit ' + a.name + ' and ejected ' + Math.round(100 * fraction) + '% of their combined mass'
  return finish(parts, text, spinCost)
}
