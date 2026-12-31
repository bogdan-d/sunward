import { MathUtils, Vector3 } from 'three'
import { body } from '../data/bodies.ts'
import { SIGMA } from './accretion.ts'
import { dateToUt } from './clock.ts'
import { evolve, reservoir, type Heat } from './thermal.ts'
import { AU, SOLAR_FLUX, type World } from './world.ts'

const { clamp, smoothstep } = MathUtils
const newYear = (y: number) => dateToUt(Date.UTC(y, 0, 1))
const YEAR = 365.25

/** An optimistic future: twenty years to use as much power as Sagan's Type I, and forty more to surround the Sun. */
export const TODAY = newYear(2027), TYPE_ONE = newYear(2047), TYPE_TWO = newYear(2087)
/** Watts used today, watts of a planetary civilisation and watts of the Sun. */
const USED = 2e13, PLANETARY = 1e16
export const SOLAR_OUTPUT = 4 * Math.PI * SIGMA * 5772 ** 4 * (body('sun').radius * 1000) ** 2
/** Collectors never fit together without gaps. */
export const FULL = 0.998
const FINAL = FULL * SOLAR_OUTPUT

/** Kilometres from the Sun to the swarm, inside the orbit of Mercury. */
export const RADIUS = 0.25 * AU
/** Kelvin of collectors that give the captured light back as heat from their outer face. */
export const COLLECTOR_KELVIN = (SOLAR_OUTPUT / (4 * Math.PI * SIGMA * (RADIUS * 1000) ** 2)) ** 0.25
/** Half the angle of the gap that follows Earth, and how sharp its edge is. */
export const WINDOW = 5 * MathUtils.DEG2RAD
const [OUTER, INNER] = [Math.cos(WINDOW), Math.cos(WINDOW * 0.8)]
/** Kilometres over which a ship passing through the swarm goes from light into shade. */
const DEPTH = 200

const from = new Vector3(), to = new Vector3()
const years = (ut: number, since: number) => (ut - since) / YEAR
const CLIMB = Math.log(PLANETARY / USED) / years(TYPE_ONE, TODAY)
const SPREAD = Math.log(FINAL / PLANETARY) / years(TYPE_TWO, TYPE_ONE)

/** Watts. Each stretch grows by a constant share a year. Before it, by the 2% a year of recent history. */
export function power(ut: number) {
  if (ut < TODAY) return USED * Math.exp(0.02 * years(ut, TODAY))
  if (ut < TYPE_ONE) return USED * Math.exp(CLIMB * years(ut, TODAY))
  return Math.min(FINAL, PLANETARY * Math.exp(SPREAD * years(ut, TYPE_ONE)))
}

/** Sagan's scale up to Type I. From there it reaches II with the whole Sun, as Kardashev defined it. */
export function kardashev(ut: number) {
  const p = power(ut)
  return p <= PLANETARY ? (Math.log10(p) - 6) / 10 : 1 + Math.log(p / PLANETARY) / Math.log(FINAL / PLANETARY)
}

/** Share of the Sun's light the swarm captures. */
export const coverage = (ut: number) => ut <= TYPE_ONE ? 0 : power(ut) / SOLAR_OUTPUT
/** When it captures a given share. */
export const whenCovered = (share: number) => TYPE_ONE + YEAR * Math.log(share * SOLAR_OUTPUT / PLANETARY) / SPREAD

// --- the shape of the swarm ---

/** Collectors circle the Sun in bands, each on its own tilted orbit. */
export const BANDS = 9
/** Half the width a band is drawn with while it is still far thinner, as the sine of an angle. */
const THREAD = 0.011
/** How much later each band widens than the one before. */
const DELAY = 0.012
const FIRST = newYear(2048), APART = 2.6 * YEAR, LAYING = 6 * YEAR

/** The first ring lies close to the plane of the planets. The others lean ever further from it. */
export const POLES: readonly Vector3[] = Array.from({ length: BANDS }, (_, i) => {
  const lean = Math.acos(1 - (i + 0.02) / (BANDS - 0.4)), turn = i * 2.39996 + 0.84
  return new Vector3(Math.sin(lean) * Math.cos(turn), Math.cos(lean), Math.sin(lean) * Math.sin(turn))
})
/** Two directions in the plane of each band. Angles along it are counted from the first. */
export const AXES: readonly (readonly [Vector3, Vector3])[] = POLES.map((pole) => {
  const across = new Vector3().crossVectors(pole, new Vector3(0.36, 0.8, 0.48)).normalize()
  return [across, new Vector3().crossVectors(pole, across)] as const
})

/** For evenly spread places, how wide the bands must be to reach them, in order. So the widths follow from the share covered. */
const reached = (() => {
  const n = 4000, p = new Vector3()
  return Float64Array.from({ length: n }, (_, i) => {
    const y = 1 - (2 * i + 1) / n, r = Math.sqrt(1 - y * y), a = i * 2.399963
    p.set(r * Math.cos(a), y, r * Math.sin(a))
    return Math.min(...POLES.map((pole, k) => Math.abs(p.dot(pole)) + k * DELAY))
  }).sort()
})()

export interface Band {
  /** share of the circle laid so far */
  arc: number
  /** half its width, as the sine of an angle */
  half: number
}

export function bandsAt(ut: number): Band[] {
  const share = coverage(ut)
  const at = share / FULL * (reached.length - 1), i = Math.floor(at)
  const width = share >= FULL - 1e-9 ? 1 : MathUtils.lerp(reached[i]!, reached[Math.min(i + 1, reached.length - 1)]!, at - i) * smoothstep(share, 0, 1e-3)
  return POLES.map((_, k) => {
    const arc = clamp((ut - FIRST - k * APART) / LAYING, 0, 1)
    return { arc, half: arc && Math.max(THREAD, width - k * DELAY) }
  })
}

/** Is there a band in this direction from the Sun, or within a small angle of it? A negative angle asks for that much more around it. */
export function banded(ut: number, direction: Vector3, margin = 0) {
  return bandsAt(ut).some(({ arc, half }, k) => {
    if (!half || Math.abs(direction.dot(POLES[k]!)) >= half + margin) return false
    if (arc === 1) return true
    const turn = MathUtils.euclideanModulo(Math.atan2(direction.dot(AXES[k]![1]), direction.dot(AXES[k]![0])) / (2 * Math.PI), 1), more = margin / (2 * Math.PI)
    return turn < arc + more && (more > 0 || turn > -more) || turn > 1 - more
  })
}

// --- what it does to the worlds outside ---

/** Sunlight Earth absorbs, and how much more of the swarm's infrared, which clouds and ice hardly reflect. */
const INFRARED = 0.9 / 0.7
const COOLING_FROM = newYear(2070), STEP = 0.05 * YEAR

/** The timeline and the two choices about Earth. Everything follows from the date, so time can run either way. */
export class Climb {
  /** kelvin of Earth every `STEP` days */
  private heat?: number[]

  /**
   * `window` leaves a gap that follows Earth, so that daylight still reaches it. What the swarm captures it must radiate again as
   * infrared. `steered` sends that past Earth. Otherwise Earth receives as much heat as ever, or twice as much with its daylight.
   */
  constructor(readonly window = true, readonly steered = true) {}

  /** Are there collectors in this direction from the Sun, or within a small angle of it? See `banded`. */
  covers(world: World, direction: Vector3, margin = 0) {
    if (!banded(world.ut, direction, margin)) return false
    const earth = world.get('earth')
    if (!this.window || !earth.exists) return true
    return to.subVectors(earth.position, world.get('sun').position).angleTo(direction) > WINDOW - margin
  }

  /**
   * All the power that reaches a place, as a share of what the Sun alone would give. The swarm sends out as heat what it takes in as
   * light, so that is little less than ever, except towards Earth.
   */
  irradiance(world: World, position: Vector3) {
    const light = this.transmission(world, position), sun = world.get('sun'), earth = world.get('earth')
    if (!sun.exists || from.subVectors(position, sun.position).length() < RADIUS) return light
    const spared = this.steered && earth.exists && to.subVectors(earth.position, sun.position).angleTo(from) < WINDOW
    return light + (spared ? 0 : coverage(world.ut))
  }

  /** Share of the sunlight that gets through to a place, km from the Sun. */
  transmission(world: World, position: Vector3) {
    const sun = world.get('sun')
    if (!sun.exists) return 1
    const range = from.subVectors(position, sun.position).length()
    if (range < RADIUS - DEPTH) return 1
    let shade = coverage(world.ut) * smoothstep(range, RADIUS - DEPTH, RADIUS + DEPTH)
    const earth = world.get('earth')
    if (shade && this.window && earth.exists) shade *= 1 - smoothstep(from.dot(to.subVectors(earth.position, sun.position).normalize()) / range, OUTER, INNER)
    return 1 - shade
  }

  /** Mean temperature of Earth, kelvin. Its oceans take years to cool. */
  earth(ut: number) {
    this.heat ??= this.history()
    const at = clamp((ut - COOLING_FROM) / STEP, 0, this.heat.length - 1), i = Math.floor(at)
    return MathUtils.lerp(this.heat[i]!, this.heat[Math.min(i + 1, this.heat.length - 1)]!, at - i)
  }

  private history() {
    const earth: Heat = { ...reservoir(body('earth'))!, kelvin: 288.15 }, out = [earth.kelvin]
    for (let ut = COOLING_FROM; ut < TYPE_TWO + 60 * YEAR; ut += STEP) {
      const share = coverage(ut + STEP / 2)
      evolve(earth, SOLAR_FLUX * ((this.window ? 1 : 1 - share) + (this.steered ? 0 : share * INFRARED)), STEP * 86400)
      out.push(earth.kelvin)
    }
    return out
  }
}
