import type { DiveSite } from '../sim/dive.ts'
import { type Best, type Level, LEVEL_NAMES, type Track } from '../sim/race.ts'

const key = (track: Track, level: Level) => `sunward-race-v1-${track.id}-${level.toLowerCase()}`
const kept = new Map<string, Best | undefined>()
const numbers = (a: unknown, most: number): a is number[] => Array.isArray(a) && a.length <= most && a.every((x) => Number.isFinite(x) && Math.abs(x) < 1e5)

/** The best run on a track, with the path its ghost flies. Lasts until the page is closed if the browser cannot store it. */
export function bestRun(track: Track, level: Level) {
  const name = key(track, level)
  if (kept.has(name)) return kept.get(name)
  let best: Best | undefined
  try {
    const data = JSON.parse(localStorage.getItem(name) ?? 'null')
    const gates = track.gates.length + +track.loop
    if (data && data.time > 0 && data.time < 3600 && numbers(data.splits, 60) && data.splits.length === gates && numbers(data.path, 60_000) && data.path.length % 3 === 0) best = data
  } catch { /* race without a ghost */ }
  kept.set(name, best)
  return best
}

export function keepRun(track: Track, level: Level, run: Best) {
  kept.set(key(track, level), run)
  try { localStorage.setItem(key(track, level), JSON.stringify(run)) } catch { /* until the page is closed */ }
}

const depths = (site: DiveSite, level: Level) => `sunward-dive-v1-${site.id}-${level.toLowerCase()}`, scores = new Map<string, number>()
/** The most points that were brought up from a dive. */
export function bestDive(site: DiveSite, level: Level) {
  const name = depths(site, level)
  let best = scores.get(name)
  if (best === undefined) {
    try { best = Number(localStorage.getItem(name)) } catch { /* no record yet */ }
    if (!best || !(best > 0 && best < 1e7)) best = 0
    scores.set(name, best)
  }
  return best
}
export function keepDive(site: DiveSite, level: Level, score: number) {
  if (score <= bestDive(site, level)) return
  scores.set(depths(site, level), score)
  try { localStorage.setItem(depths(site, level), String(score)) } catch { /* until the page is closed */ }
}

export const settings = { level: 'Pilot' as Level }
export const nextLevel = () => { settings.level = LEVEL_NAMES[(LEVEL_NAMES.indexOf(settings.level) + 1) % LEVEL_NAMES.length]! }
