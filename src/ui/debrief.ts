import { percent } from '../sim/systems.ts'
import { WEAPONS, type Weapons } from '../sim/weapons.ts'
import { records } from './survival-records.ts'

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
  const best = run && records[run.mode]
  const difficulty = guns.custom?.waves[0].difficulty ?? guns.fighters[0]?.difficulty
  return {
    title: guns.result + (run ? ' · ' + run.progress : difficulty ? ' · ' + difficulty : ''),
    readout: seconds.toFixed(1) + ' s · ' + Math.round(dealt) + ' dealt · ' + received + ' taken',
    summary: run ? run.score + ' pts · ' + (!best ? 'Custom' : best.newScore ? 'New best' : 'Best ' + best.score) +
      ' · ' + run.kills + (run.kills === 1 ? ' kill' : ' kills') + ' · ' + guns.healthLabel + ' ' + guns.guard + '%'
      : guns.shields ? 'Hull ' + guns.guard + '%' : '',
    stats,
  }
}
