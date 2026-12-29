import { percent } from '../sim/systems.ts'
import { WEAPONS, type Weapons } from '../sim/weapons.ts'

/** The cockpit and Operations show the same results, even after choosing the next difficulty. */
export function debrief(guns: Weapons) {
  const run = guns.survival
  const { seconds, dealt, received, weapons } = guns.stats
  const stats: [string, string][] = []
  for (const name of WEAPONS) {
    const { fired, hits } = weapons[name]
    if (!fired) continue
    const label = name === 'Photon torpedoes' ? 'Torpedoes' : name === 'Burst lasers' ? 'Lasers' : name
    const used = name === 'Phasers' ? fired.toFixed(1) + ' s' : fired
    stats.push([label, used + ' · ' + percent(hits / fired)])
  }
  return {
    title: guns.result + (run ? ' · ' + run.progress : guns.fighters.length ? ' · ' + guns.fighters[0]!.difficulty : ''),
    readout: seconds.toFixed(1) + ' s · ' + Math.round(dealt) + ' dealt · ' + received + ' taken',
    summary: run ? run.kills + ' kills · Guard ' + guns.guard + '%' : '',
    stats,
  }
}
