import type { Body, BodyId } from '../data/bodies.ts'
import type { Particle } from './gravity.ts'
import { horizon, SOLAR_GM } from './experiment.ts'
import { massive, trackFor } from './stellar.ts'

/** One free-expanding shell, anchored to the remnant. No gravitational mass is assigned to the escaping gas. */
export interface Blast {
  ut: number
  radius: number
  ejecta: number
  speed: number
  /** Shared with earlier layouts. Always replace this list when the shell reaches a world. */
  reached?: readonly BodyId[]
}

/** Split the next drift at a moving shell. Approach conservatively, refining down to a millisecond. */
export function shellWatches(input: Particle[], direction: number) {
  const watches: { source: number; target: number; gap: (t: number) => number; limit: (t: number) => number }[] = []
  input.forEach(({ flash, p, v }, source) => {
    if (!flash || (flash.ut - flash.source.ut) * direction < 0) return
    const { speed, reached } = flash.source
    const start = explosionAt(flash.source, flash.ut).radius
    input.forEach((b, target) => {
      if (!b.id || !b.gm || !b.heat || reached?.includes(b.id)) return
      const gap = (t: number) => Math.hypot(b.p.x - p.x, b.p.y - p.y, b.p.z - p.z) - b.radius - start - Math.abs(t) * speed
      // Older recordings and late additions can start behind the shell. Allow an exact pre-impact branch.
      if (gap(0) < -0.002 * speed) return
      const limit = (t: number) => Math.max(0.001, gap(t) / (speed + Math.hypot(b.v.x - v.x, b.v.y - v.y, b.v.z - v.z)))
      watches.push({ source, target, gap, limit })
    })
  })
  return watches
}

export function collapse(b: Body, ut: number) {
  const track = trackFor(b)
  if (!track || !massive(track) || !b.gm) return
  // Progenitor mass is only a proxy for core structure and fallback.
  const hole = track.gm >= 25 * SOLAR_GM
  const gm = hole ? 0.3 * track.gm : 1.4 * SOLAR_GM
  const ejecta = b.gm - gm
  if (ejecta <= 0) return
  // Characteristic non-relativistic speed for 10^44 J of kinetic energy.
  const speed = Math.min(30000, Math.sqrt(2e44 * 6.6743e-20 / ejecta) / 1000)
  const blast: Blast = { ut, radius: b.radius, ejecta, speed }
  return {
    gm, blast, radius: hole ? horizon(gm) : 12, day: hole ? 0 : 1e-6,
    template: hole ? 'blackhole' as const : 'sun' as const, temperature: hole ? 0 : 600000,
    material: hole ? 'Black hole' : 'Neutron-rich matter', name: b.name + ' remnant',
  }
}

export function explosionAt(blast: Blast, ut: number) {
  const days = Math.abs(ut - blast.ut)
  const radius = blast.radius + days * 86400 * blast.speed
  return { radius, days, brightness: flash(days) }
}

/** Illustrative radiative peak followed by a fading tail, in solar luminosities. */
function flash(days: number) {
  if (days < 0 || days > 1500) return 0
  return 1e9 * (0.8 * Math.exp(-days / 17) + 0.2 * Math.exp(-days / 85))
}

export function flashFlux(blast: Blast, ut: number, distance2: number) {
  const delay = Math.max(0, Math.sqrt(distance2) - blast.radius) / (299792.458 * 86400)
  const solar = flash(Math.abs(ut - blast.ut) - delay)
  return solar * 3.828e26 / (4 * Math.PI * 1e6 * Math.max(distance2, blast.radius ** 2))
}
