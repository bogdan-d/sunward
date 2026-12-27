import type { Body } from '../data/bodies.ts'
import type { Change } from '../sim/experiment.ts'
import { ageLabel, DWARF, END, expands, luminosity, massive, PEAK, phase, rateName, RATES, type StellarTrack } from '../sim/stellar.ts'

export function stellarReadings(b: Body, s: StellarTrack): [string, string][] {
  return [
    ['Stage', phase(s)], ['Stellar age', ageLabel(s)], ['Luminosity', `${+luminosity(b).toPrecision(4)} L☉`],
    ['Aging', s.rate ? rateName(s.rate) : 'Held'],
  ]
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
  return actions
}
