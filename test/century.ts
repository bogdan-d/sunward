/** Run manually with bun test/century.ts. Wall time varies by machine. */
import { Vector3 } from 'three'
import { Orbit } from '../src/sim/kepler.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { epoch } from '../src/sim/scenarios.ts'
import { SECONDS_PER_DAY, World } from '../src/sim/world.ts'

const world = new World()
world.update(epoch(2027), true)

function century(planets: number) {
  const sim = new Sandbox(world, { planets })
  sim.record()
  const p = new Vector3()
  sim.position('mercury', p)
  const gm = sim.centreGm + sim.find('mercury')!.gm
  const orbit = Orbit.fromState(p, sim.velocity('mercury', new Vector3()).multiplyScalar(SECONDS_PER_DAY), gm * SECONDS_PER_DAY ** 2, world.ut)
  let energy = 0, angular = 0, error = 0
  const start = performance.now()
  for (let i = 1; i <= 200; i++) {
    const ut = world.ut + 365.25 * i / 2
    if (sim.advance(ut) !== ut) throw new Error('Integration stopped early')
    const drift = sim.drift!
    energy = Math.max(energy, drift.energy)
    angular = Math.max(angular, drift.angular)
    if (planets === 1) {
      sim.position('mercury', p)
      error = Math.max(error, p.distanceTo(orbit.position(ut)))
    }
  }
  const elapsed = performance.now() - start
  console.log(`${planets === 1 ? 'Mercury alone' : planets + ' planets'} · ${elapsed.toFixed()} ms · ΔE/E ${energy.toExponential(2)} · ΔL/L ${angular.toExponential(2)}`)
  if (planets === 1) console.log(`Maximum sampled Mercury position error · ${error.toPrecision(3)} km`)
  return { energy, angular, error }
}

console.log('Fine Newtonian · 100 years · largest fractional changes at six-month intervals')
for (const n of [1, 2, 4, 6, 8]) {
  const { energy, angular, error } = century(n)
  if (!(energy < 1e-8 && angular < 1e-9 && error < 100)) throw new Error('Century check exceeded tolerance')
}
