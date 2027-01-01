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

export const settings = { level: 'Pilot' as Level }
export const nextLevel = () => { settings.level = LEVEL_NAMES[(LEVEL_NAMES.indexOf(settings.level) + 1) % LEVEL_NAMES.length]! }
