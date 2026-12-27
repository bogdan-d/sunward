import type { Body } from '../data/bodies.ts'
import { horizon, SOLAR_GM } from './experiment.ts'
import { massive, trackFor } from './stellar.ts'

/** One free-expanding shell, anchored to the remnant. No gravitational mass is assigned to the escaping gas. */
export interface Blast {
  ut: number
  radius: number
  ejecta: number
  speed: number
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
