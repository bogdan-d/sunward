import type { Vector3 } from 'three'
import { binding, split, type Mass, type Stream } from './debris.ts'
import { DENSITY, templateOf } from './experiment.ts'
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

function planetOrRock(m: Mass) {
  return m.gm > 0 && m.kind !== 'craft' && !['sun', 'reddwarf', 'blackhole'].includes(templateOf(m))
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

/** A thin spray launched from the contact side. Its mass is already in the survivors. */
function ejecta(host: Mass, radius: number, axis: Vector3, speed: number, ut: number, direction: number, severity: number): Stream {
  return {
    ut, direction, host: host.id, mu: host.gm, plume: Math.min(1, severity), hot: speed > 2,
    position: axis.clone().multiplyScalar(host.radius * 1.001).toArray(),
    velocity: axis.clone().multiplyScalar(speed * 0.3 * direction).toArray(),
    radius: Math.min(radius, host.radius) * 0.25, speed: speed * 0.2,
  }
}

export function impact(a: Mass, b: Mass, all: Mass[], ut: number, direction: number) {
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
  const finish = (parts: Mass[], message: string) => {
    // Measure the loss in the centre-of-mass frame, including recoil and escaping clumps.
    // Illustrative 12% retained as heat, 1000 J/(kg K). Cap heating as vaporisation is unresolved.
    const remaining = parts.reduce((e, m) => e + 0.5 * m.gm / gm * m.v.distanceToSquared(v), 0)
    const dissipated = Math.max(0, energy - remaining)
    const rise = 120 * dissipated
    const graze = parts[1]?.id === b.id
    const loss = stripAtmosphere(parts[0]!, graze ? [a] : [a, b], dissipated)
    const secondaryLoss = graze ? stripAtmosphere(parts[1]!, [b], dissipated) : 0
    for (const m of parts) if (m.temperature != null && m.temperature < 3500)
      m.temperature = Math.min(3500, m.temperature + rise)
    const plume = severity > 0 ? ejecta(parts[0]!, b.radius, axis, speed, ut, direction, severity) : undefined
    return { parts, text: message + detail, plume, loss, secondaryLoss }
  }

  if (offset > a.radius / contact && severity < 1) {
    // Keep tangential motion. Dissipate most of the normal kinetic energy at contact.
    const inward = relative.dot(axis)
    const out = relative.addScaledVector(axis, direction * 0.45 * Math.abs(inward) - inward)
    if (out.lengthSq() > escape2) {
      // Clear the contact boundary even if the integration stopped a little inside it.
      const recoil = (m: Mass, f: number) => ({
        ...m, p: p.clone().addScaledVector(axis, f * contact * 1.000001), v: v.clone().addScaledVector(out, f),
      })
      return finish([recoil(a, -share), recoil(b, 1 - share)], `${b.name} grazed ${a.name} and escaped`)
    }
  }

  const merged = { ...a, gm, p, v, radius: Math.cbrt(a.radius ** 3 + b.radius ** 3) }
  if (a.temperature != null && b.temperature != null) merged.temperature = a.temperature + share * (b.temperature - a.temperature)
  if (speed ** 2 <= escape2 || severity < 0.02) return finish([merged], `${b.name} merged with ${a.name}`)

  // Resolve down to 1% ejecta. Beyond half-mass disruption both clumps represent
  // fragment populations. Reserve half the available kinetic energy for heating and damage.
  const full = severity >= 1, fraction = Math.min(0.5, 0.5 * severity)
  // Two aggregates can exchange material or shatter, but never start an unbounded cascade.
  if (a.remnant === 'fragment' && !full) return finish([merged], `${b.name} merged with ${a.name}`)
  const speedOut = Math.sqrt(energy / (fraction * (1 - fraction)))
  const parts = split(merged, all, axis, direction * speedOut, fraction, full)
  if (!full && parts.length === 1) return finish([merged], `${b.name} hit ${a.name} · debris included in the remnant`)
  const text = full ? `${a.name} and ${b.name} shattered`
    : `${b.name} hit ${a.name} and ejected ${Math.round(100 * fraction)}% of their combined mass`
  return finish(parts, text)
}
