import { Matrix3, Vector3 } from 'three'
import { FRAGMENTS } from '../data/bodies.ts'
import { binding, gravitationalBinding, split, type Mass, type Stream } from './debris.ts'
import { DENSITY, planetOrRock, templateOf } from './experiment.ts'
import { environmentState } from './environment.ts'
import { canHostRing, impactRing, ringAt, type DebrisRing } from './rings.ts'
import { impactSite } from './aftermath.ts'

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

const inertia = (m: Mass, belt = 0) => 0.4 * (m.gm - belt) * m.radius ** 2
const radiansPerDay = 2 * Math.PI / 86400

function poleOf(m: Mass) {
  const tilt = (m.tilt ?? 0) * Math.PI / 180
  return m.spinAxis ? new Vector3().fromArray(m.spinAxis) : new Vector3(Math.sin(tilt), Math.cos(tilt), 0)
}

/** Sample a finite tail of the cumulative size law N(>D) ∝ D^-2.85
 * (Leinhardt & Stewart, §3.2). Each clump carries unresolved smaller grains. */
function shatter(m: Mass, partner: Mass, all: Mass[], axis: Vector3, tangent: Vector3, severity: number) {
  const full = severity >= 1
  const count = Math.min(8, 3 + Math.floor(3 * severity))
  const free = FRAGMENTS.filter(slot => !all.some(b => b.id === slot.id))
  const slots = (full ? free : [m, ...free]).slice(0, count)
  if (slots.length < 3) return split(m, all, axis, 0, Math.min(0.5, 0.5 * severity), full, partner)
  const weights = slots.slice(1).map((_, i) => (i + 1) ** (-3 / 2.85))
  const total = weights.reduce((sum, w) => sum + w, 0)
  // Below the mass resolution of the pool, even the largest piece is an aggregate.
  const largest = Math.max(1 / (1 + total), 1 - 0.5 * severity)
  const mean = new Vector3(), normal = axis.clone().cross(tangent)
  const pieces = slots.map((slot, i): Mass => {
    const fraction = i ? (1 - largest) * weights[i - 1]! / total : largest
    const p = new Vector3()
    if (i) {
      // Wind around the contact axis at the golden angle. Lighter parcels
      // start farther out and move faster under homologous expansion.
      const angle = (i - 1) * Math.PI * (3 - Math.sqrt(5))
      const x = 1 - (2 * i - 1) / weights.length
      p.copy(tangent).multiplyScalar(Math.cos(angle)).addScaledVector(normal, Math.sin(angle))
        .multiplyScalar(Math.sqrt(1 - x * x)).addScaledVector(axis, x).multiplyScalar(m.radius * (1.05 + 0.5 * i))
      mean.addScaledVector(p, fraction)
    }
    const identity = i || full
      ? { ...slot, name: m.name + ' fragment ' + (full ? i + 1 : i), template: 'vesta' as const, remnant: 'fragment' as const }
      : { ...m, remnant: 'core' as const }
    return {
      ...identity, material: m.material, temperature: m.temperature, gm: m.gm * fraction,
      radius: m.radius * Math.cbrt(fraction), p, v: m.v.clone(),
    }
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

export function impact(a: Mass, b: Mass, all: Mass[], ut: number, direction: number, pole = poleOf, rings: DebrisRing[] = []) {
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
  const belt = (m: Mass) => {
    const r = rings.find(r => r.host === m.id)
    return r && ringAt(r, m, ut)
  }
  const beltA = belt(a), beltB = belt(b)
  const previous = (m: Mass) => m.id === a.id ? beltA : m.id === b.id ? beltB : undefined
  const volume = (m: Mass) => m.radius ** 3 * m.gm / (m.gm - (previous(m)?.gm ?? 0))
  const spinOf = (m: Mass) => pole(m).multiplyScalar(m.day ? inertia(m) * radiansPerDay / m.day : 0)
  let ring: DebrisRing | undefined
  const finish = (parts: Mass[], message: string, cost = 0, graze = false) => {
    // Measure the loss in the centre-of-mass frame, including recoil and escaping clumps.
    // Illustrative 12% retained as heat, 1000 J/(kg K). Cap heating as vaporisation is unresolved.
    const remaining = parts.reduce((e, m) => e + 0.5 * m.gm / gm * m.v.distanceToSquared(v), 0)
    const dissipated = Math.max(0, energy - remaining - cost / gm)
    const rise = 120 * dissipated
    const loss = stripAtmosphere(parts[0]!, graze ? [a] : [a, b], dissipated)
    const secondaryLoss = graze ? stripAtmosphere(parts[1]!, [b], dissipated) : 0
    for (const m of parts) if (m.temperature != null && m.temperature < 3500)
      m.temperature = Math.min(3500, m.temperature + rise)
    const plume = severity > 0 ? ejecta(parts[0]!, b.radius, axis, speed, ut, direction, severity) : undefined
    const site = impactSite(a, b, speed, offset, Math.min(1, severity))
    return { parts, text: message + detail, plume, loss, secondaryLoss, graze, ring, site }
  }

  // The minimum-energy way to carry the remaining angular momentum is
  // rigid rotation. Include the orbital inertia of the clumps in all three axes.
  function redistributeSpin(before: Mass[], parts: Mass[], angular = new Vector3(), centre = p) {
    let oldSpin = 0
    for (const m of before) {
      const sheet = previous(m)
      const moment = inertia(m, sheet?.gm)
      const rate = m.day ? radiansPerDay / m.day : 0
      angular.addScaledVector(pole(m), moment * rate)
      oldSpin += 0.5 * moment * rate ** 2
      if (sheet) angular.addScaledVector(new Vector3().fromArray(sheet.ring.pole), sheet.gm * Math.sqrt(m.gm * sheet.ring.radius))
    }
    // The host's GM already includes its ring. Reserve the orbiting share
    // only when it still clears the remnant, otherwise mix it into the clumps.
    let moment = 0
    for (const m of parts) {
      const sheet = previous(m)
      let held = ring?.host === m.id ? ring.gm : 0
      if (sheet && m.gm > sheet.ring.gm && canHostRing(m)) {
        const radius = m.radius * Math.cbrt(1 - sheet.gm / m.gm)
        if (sheet.ring.radius > 1.003 * radius) {
          m.radius = radius
          held = sheet.gm
          angular.addScaledVector(new Vector3().fromArray(sheet.ring.pole), -held * Math.sqrt(m.gm * sheet.ring.radius))
        }
      }
      moment += inertia(m, held)
    }
    let xx = moment, yy = moment, zz = moment, xy = 0, yz = 0, xz = 0
    for (const m of parts) {
      const { x, y, z } = m.p.clone().sub(centre)
      xx += m.gm * (y * y + z * z)
      yy += m.gm * (x * x + z * z)
      zz += m.gm * (x * x + y * y)
      xy -= m.gm * x * y
      yz -= m.gm * y * z
      xz -= m.gm * x * z
    }
    const spin = angular.applyMatrix3(new Matrix3().set(xx, xy, xz, xy, yy, yz, xz, yz, zz).invert())
    const rate = spin.length()
    for (const m of parts) {
      m.day = rate > 1e-14 ? radiansPerDay / rate : 0
      m.spinAxis = rate ? spin.clone().normalize().toArray() : [0, 1, 0]
      m.tilt = Math.acos(Math.max(-1, Math.min(1, m.spinAxis[1]!))) * 180 / Math.PI
      m.v.add(spin.clone().cross(m.p.clone().sub(centre)))
    }
    return Math.max(0, 0.5 * moment * rate ** 2 - oldSpin)
  }

  const radius = Math.cbrt(volume(a) + volume(b))
  if (offset > a.radius / contact && severity < 1) {
    // Keep tangential motion. Dissipate most of the normal kinetic energy at contact.
    const inward = relative.dot(axis)
    // At planetary distances a tiny body's radius can be smaller than the
    // roundoff in its absolute coordinates times the usual relative margin.
    const clearance = Math.max(contact * 1e-9, 16 * Number.EPSILON * p.length())
    let separation = contact + clearance
    const out = relative.clone().addScaledVector(axis, -inward).multiplyScalar(a.p.distanceTo(b.p) / separation)
    out.addScaledVector(axis, direction * 0.45 * Math.abs(inward))
    const escaping = out.lengthSq() > escape2
    // A compact sphere cannot retain more spin than its surface can bind.
    const spinA = spinOf(a), spinB = spinOf(b)
    const spin2 = angular.clone().add(spinA).add(spinB).lengthSq()
    const moment = 0.4 * gm * radius ** 2
    const available = 2 * gm * energy + spinA.lengthSq() / inertia(a) + spinB.lengthSq() / inertia(b)
    const overspin = spin2 > moment * Math.min(available, 0.4 * gm ** 2 / radius)
    const circular = angular.lengthSq() / (gm * reduced ** 2)
    if (escaping || (overspin && circular > 1.05 * contact)) {
      // Collapse repeated grazing contacts into a circular binary at fixed
      // angular momentum. Otherwise the rebound can shrink to a zero-length step.
      if (!escaping) {
        separation = circular
        out.copy(angular).cross(axis).divideScalar(reduced * separation)
      }
      const recoil = (m: Mass, f: number) => ({
        ...m, p: p.clone().addScaledVector(axis, f * separation), v: v.clone().addScaledVector(out, f),
      })
      const target = recoil(a, -share), runner = recoil(b, 1 - share)
      const loss = escaping ? erosion(a, b, offset, speed) : 0
      const message = b.name + ' grazed ' + a.name
      if (loss >= 0.01 && b.remnant !== 'fragment') {
        // Spend part of the lost normal motion on separating the runner
        // and its ejecta perpendicular to the encounter plane.
        const normal = axis.clone().cross(out).normalize()
        const recoilSpeed = Math.sqrt(0.35 * reduced * (speed ** 2 - out.lengthSq()) / (b.gm * loss * (1 - loss)))
        const chips = split({ ...runner, radius: Math.cbrt(volume(b)) }, all, normal, direction * recoilSpeed, loss, loss === 0.5)
        if (chips.length > 1) {
          const label = loss === 0.5 ? ' and broke apart' : ' and lost ' + Math.round(loss * 100) + '% of its mass'
          const pieces = [target, ...chips]
          const work = Math.max(0, gravitationalBinding([a, b]) - gravitationalBinding(pieces))
          return finish(pieces, message + label, work + redistributeSpin([b], chips, new Vector3(), runner.p), true)
        }
      }
      const work = a.gm * b.gm * (1 / contact - 1 / separation)
      return finish([target, runner], message + (escaping ? ' and escaped' : ' and remained bound'), work, true)
    }
  }

  const merged = { ...a, gm, p, v, radius }
  if (a.temperature != null && b.temperature != null) merged.temperature = a.temperature + share * (b.temperature - a.temperature)
  const normal = angular.clone().normalize()
  const debris = a.remnant === 'fragment' || b.remnant === 'fragment'
  const merge = () => {
    const text = debris && speed ** 2 <= escape2
      ? a.name + ' and ' + b.name + ' reassembled under gravity'
      : b.name + ' merged with ' + a.name
    return finish([merged], text, redistributeSpin([a, b], [merged], angular))
  }
  const full = severity >= 1
  // Secondary impacts can exchange mass but never multiply the clump count.
  if (speed ** 2 <= escape2 || severity < 0.02 || (debris && !full)) return merge()
  const tangent = normal.clone().cross(axis)
  if (!tangent.lengthSq()) tangent.set(Math.abs(axis.y) < 0.9 ? 0 : 1, Math.abs(axis.y) < 0.9 ? 1 : 0, 0).projectOnPlane(axis).normalize()
  const parts = debris ? split(merged, all, axis, 0, 0.5, true, b)
    : shatter(merged, b, all, axis, tangent.multiplyScalar(direction), severity)
  if (!full && parts.length === 1) return merge()
  const host = parts[0]!
  // Charge positive separation work to the expansion budget. Compression
  // energy stays unresolved rather than boosting the recoil.
  const work = Math.max(0, gravitationalBinding([a, b]) - gravitationalBinding(parts))
  let ringCost = 0
  if (!full && !beltA) {
    ring = impactRing(host, gm - host.gm, axis, relative, contact, ut, direction)
    if (ring) {
      angular.addScaledVector(normal, -ring.gm * Math.sqrt(host.gm * ring.radius))
      ringCost = ring.gm * host.gm * (1 / host.radius - 0.5 / ring.radius)
    }
  }
  const cost = redistributeSpin([a, b], parts, angular) + work + ringCost
  // Reserve half the available kinetic energy for heating and damage. An
  // oblique hit already spent some of the remainder on spin and sideways motion.
  const recoil = parts.reduce((total, m) => total + m.gm * m.v.distanceToSquared(v), 0)
  const spread = parts.reduce((total, m) => total + m.gm * m.p.distanceToSquared(p), 0)
  if (spread) {
    const expansion = direction * Math.sqrt(Math.max(0, energy * gm - recoil - 2 * cost) / spread)
    for (const m of parts) m.v.addScaledVector(m.p.clone().sub(p), expansion)
  }
  const fraction = 1 - (host.gm - (ring?.gm ?? 0)) / gm
  const text = full ? a.name + ' and ' + b.name + ' shattered into ' + parts.length + ' clumps'
    : b.name + ' hit ' + a.name + ' and ejected ' + Math.round(100 * fraction) + '% of their combined mass'
  return finish(parts, text, cost)
}
