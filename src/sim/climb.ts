import { MathUtils, Vector3 } from 'three'
import { body, type Body } from '../data/bodies.ts'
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
export function banded(bands: readonly Band[], direction: Vector3, margin = 0) {
  return bands.some(({ arc, half }, k) => {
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

/** How many times longer the climb takes at the slower pace, and how much faster it goes with Mercury already in pieces. */
const PATIENCE = 5, HASTE = 1.5
/** Share of Mercury that is of no use, or too deep in the end. */
const DREGS = 0.03
const MERCURY = body('mercury')

export interface Choices {
  /** leave a gap that follows Earth, so that daylight still reaches it */
  window: boolean
  /**
   * What the swarm captures it must radiate again as infrared. Send that past Earth, or else Earth receives as much heat as ever,
   * and twice as much with its daylight.
   */
  steered: boolean
  /** take three centuries instead of sixty years */
  patient: boolean
  /** when a lance broke Mercury up, if one did */
  cracked?: number
}

/** The timeline and the choices made about it. Everything follows from the date, so time can run either way. */
export class Climb {
  readonly choices: Readonly<Choices>
  /** kelvin of Earth every `STEP` days */
  private heat?: number[]
  private mined?: Body

  constructor(choices: Partial<Choices> = {}) { this.choices = { window: true, steered: true, patient: false, ...choices } }

  /** The same story with other choices. At another pace, Mercury still breaks at the same point in it. */
  with(choices: Partial<Choices>) {
    const { cracked } = this.choices, next = { ...this.choices, ...choices }
    if (cracked !== undefined && !('cracked' in choices) && next.patient !== this.choices.patient)
      next.cracked = new Climb({ ...next, cracked: undefined }).when(this.stage(cracked))
    return new Climb(next)
  }

  /** The builders only gain from the pieces once there are any builders. */
  private get relieved() {
    const { cracked } = this.choices
    return cracked === undefined ? undefined : Math.max(cracked, TODAY)
  }

  /** Where a date falls on the timeline of sixty years that the rest of this file describes. */
  stage(ut: number) {
    const { patient } = this.choices, { relieved: cracked } = this, pace = patient ? PATIENCE : 1
    const at = (t: number) => t < TODAY ? t : TODAY + (t - TODAY) / pace
    return cracked !== undefined && ut > cracked ? at(cracked) + HASTE * (at(ut) - at(cracked)) : at(ut)
  }

  /** The date at which a stage is reached. */
  when(stage: number) {
    const { patient } = this.choices, { relieved: cracked } = this, pace = patient ? PATIENCE : 1
    const early = stage < TODAY ? stage : TODAY + (stage - TODAY) * pace
    return cracked !== undefined && early > cracked ? cracked + (early - cracked) / HASTE : early
  }

  power(ut: number) { return power(this.stage(ut)) }
  kardashev(ut: number) { return kardashev(this.stage(ut)) }
  coverage(ut: number) { return coverage(this.stage(ut)) }
  bands(ut: number) { return bandsAt(this.stage(ut)) }

  /** How far Earth and the Moon have come towards Type I, from 0 to 1. */
  progress(ut: number) {
    const p = years(this.stage(ut), TODAY) / years(TYPE_ONE, TODAY)
    return p > 1 - 1e-9 ? 1 : Math.max(0, p)
  }

  /** The ring around Earth: how much of the circle is laid, how far its lifts reach down, and how many power stations shine. */
  orbital(ut: number) {
    const p = this.progress(ut)
    return { lifts: smoothstep(p, 0.28, 0.5), arc: clamp((p - 0.4) / 0.45, 0, 1), stations: smoothstep(p, 0.12, 1) }
  }

  /** Mercury with what is left of it, or nothing once it is in pieces. */
  mercury(ut: number): Body | undefined {
    const { cracked } = this.choices
    if (cracked !== undefined && ut >= cracked) return
    const left = this.remains(ut)
    if (left > 0.9999) return MERCURY
    // The same object as long as the change is too small to see, because the views compare them.
    if (!this.mined || Math.abs(this.mined.gm! / MERCURY.gm! - left) > 2e-4) this.mined = { ...MERCURY, gm: MERCURY.gm! * left, radius: MERCURY.radius * Math.cbrt(left) }
    return this.mined
  }

  /** Share of Mercury that has not been built into collectors yet. */
  remains(ut: number) { return 1 - (1 - DREGS) * this.coverage(ut) / FULL }

  /** Are there collectors in this direction from the Sun, or within a small angle of it? See `banded`. */
  covers(world: World, direction: Vector3, margin = 0) {
    if (!banded(this.bands(world.ut), direction, margin)) return false
    const earth = world.get('earth')
    if (!this.choices.window || !earth.exists) return true
    return to.subVectors(earth.position, world.get('sun').position).angleTo(direction) > WINDOW - margin
  }

  /**
   * All the power that reaches a place, as a share of what the Sun alone would give. The swarm sends out as heat what it takes in as
   * light, so that is little less than ever, except towards Earth.
   */
  irradiance(world: World, position: Vector3) {
    const light = this.transmission(world, position), sun = world.get('sun'), earth = world.get('earth')
    if (!sun.exists || from.subVectors(position, sun.position).length() < RADIUS) return light
    const spared = this.choices.steered && earth.exists && to.subVectors(earth.position, sun.position).angleTo(from) < WINDOW
    return light + (spared ? 0 : this.coverage(world.ut))
  }

  /** Share of the sunlight that gets through to a place, km from the Sun. */
  transmission(world: World, position: Vector3) {
    const sun = world.get('sun')
    if (!sun.exists) return 1
    const range = from.subVectors(position, sun.position).length()
    if (range < RADIUS - DEPTH) return 1
    let shade = this.coverage(world.ut) * smoothstep(range, RADIUS - DEPTH, RADIUS + DEPTH)
    const earth = world.get('earth')
    if (shade && this.choices.window && earth.exists) shade *= 1 - smoothstep(from.dot(to.subVectors(earth.position, sun.position).normalize()) / range, OUTER, INNER)
    return 1 - shade
  }

  /** Mean temperature of Earth, kelvin. Its oceans take years to cool. */
  earth(ut: number) {
    this.heat ??= this.history()
    const at = clamp((ut - this.when(COOLING_FROM)) / STEP, 0, this.heat.length - 1), i = Math.floor(at)
    return MathUtils.lerp(this.heat[i]!, this.heat[Math.min(i + 1, this.heat.length - 1)]!, at - i)
  }

  private history() {
    const earth: Heat = { ...reservoir(body('earth'))!, kelvin: 288.15 }, out = [earth.kelvin]
    const { window, steered } = this.choices, end = this.when(TYPE_TWO) + 60 * YEAR
    for (let ut = this.when(COOLING_FROM); ut < end; ut += STEP) {
      const share = this.coverage(ut + STEP / 2)
      evolve(earth, SOLAR_FLUX * ((window ? 1 : 1 - share) + (steered ? 0 : share * INFRARED)), STEP * 86400)
      out.push(earth.kelvin)
    }
    return out
  }
}
