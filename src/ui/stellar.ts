import type { Body } from '../data/bodies.ts'
import type { Change } from '../sim/experiment.ts'
import { isHole, massLabel } from '../sim/experiment.ts'
import { explosionAt } from '../sim/supernova.ts'
import type { World } from '../sim/world.ts'
import { readings } from '../sim/observe.ts'
import { distance, number } from './dom.ts'
import { ageLabel, DWARF, END, expands, luminosity, massive, PEAK, phase, rateName, RATES, type StellarTrack } from '../sim/stellar.ts'

export function stellarReadings(b: Body, s: StellarTrack): [string, string][] {
  const rows: [string, string][] = [
    ['Stage', phase(s)], ['Stellar age', ageLabel(s)], ['Luminosity', `${+luminosity(b).toPrecision(4)} L☉`],
    ['Aging', s.rate ? rateName(s.rate) : 'Held'],
  ]
  if (s.wind) rows.push(['Wind captured', massLabel(s.wind)])
  if (s.exchange) rows.push([s.exchange < 0 ? 'Gas donated' : 'Gas received', massLabel(Math.abs(s.exchange))])
  return rows
}

export function blastReadings(b: Body, ut: number): [string, string][] {
  const blast = b.blast!, { days, brightness, radius } = explosionAt(blast, ut)
  const rows: [string, string][] = [
    ['Remnant', isHole(b) ? 'Black hole' : 'Neutron star'],
    ['Since collapse', days < 1 ? `${number(days * 24)} h` : `${number(days)} days`],
    ['Ejected mass', massLabel(blast.ejecta)],
    ['Shell radius', distance(radius)],
    ['Expansion', `${number(blast.speed)} km/s`],
    ['Flash', `${number(brightness)} L☉`],
  ]
  if (blast.launch) rows.push(['Kick along orbit', number(blast.launch.kick) + ' km/s'])
  return rows
}

export function recoilReport(world: World) {
  const core = world.sandbox?.blasts.find(b => b.blast?.launch)
  const launch = core?.blast?.launch
  if (!core || !launch) return
  const orbit = readings(world, core)
  if (!orbit) return
  const speed = world.velocity(core.id).distanceTo(world.velocity(orbit.host.id))
  return { core, orbit, kick: launch.kick, speed, status: orbit.bound ? 'Bound pair' : 'Unbound pair' }
}

/** The headset and the desktop issue identical, recordable changes. */
export function stellarActions(b: Body, s: StellarTrack, apply: (action: Change) => void) {
  const end = massive(s) ? PEAK : END
  const actions: { text: string; press: () => void; on?: boolean }[] = []
  if (s.age < end) {
    for (const rate of RATES) actions.push({ text: rateName(rate), on: rate === s.rate, press: () => apply({ kind: 'evolve', id: b.id, rate }) })
    const step = (text: string, age: number) => {
      if (s.age < age) actions.push({ text, press: () => apply({ kind: 'evolve', id: b.id, age }) })
    }
    step('Advance 10% of lifetime', Math.min(end, s.age + 0.1))
    if (expands(s)) {
      step(massive(s) ? 'Expand into a supergiant' : 'Expand into a red giant', 1.17)
      step('Maximum expansion', PEAK)
    }
    if (!massive(s)) step('Become a white dwarf', DWARF)
  }
  if (massive(s)) actions.push({ text: 'Trigger core collapse', press: () => apply({ kind: 'supernova', id: b.id }) })
  return actions
}
