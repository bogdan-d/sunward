/**
 * How settlers spread through a galaxy like ours. Distances are in kpc and times in Myr. Stars go around the centre at one speed, so
 * the inner ones overtake the outer ones, and a wave that takes hundreds of millions of years is wound up along the way.
 */
export const HOME = 8.2
const EDGE = 15, SCALE = 3.4
/** 220 km/s, and the radius inside which the galaxy turns as one. */
export const SPEED = 0.225, RISE = 1.1
export const turning = (r: number) => SPEED / Math.max(r, RISE)
/** The spiral pattern itself turns more slowly than most stars, which pass through its arms. */
export const PATTERN = 0.0256
const LIGHT = 306.6
export const LIGHT_YEARS = 3261.56

/** Light-years between one settled star and the next, and years to build new ships there. */
const LEAP = 10, STOP = 500
/** Ship speeds to compare, as shares of light speed. Voyager 1 does 17 km/s. */
export const SHIPS = [0.1, 0.01, 17 / 299_792.458] as const
/** kpc per Myr, stops included. */
export const front = (ship: number) => LIGHT * LEAP / (LEAP / ship + STOP)

/** Stars in the galaxy as measured in Suns' worth of light, and their light in watts. */
const SUNS = 5e10
export const GALAXY = SUNS * 3.828e26
/** Kardashev's scale from one star's whole light, Type II, to a galaxy's, Type III, in even powers of ten. */
export const galacticType = (share: number) => 2 + Math.max(0, 1 + Math.log(Math.max(share, 1e-30)) / Math.log(SUNS))

export interface Settlement {
  /** radius, angle at the start and height above the plane */
  stars: Float32Array<ArrayBuffer>
  /** 0 bar and bulge, 1 old disk, 2 dust, 3 arms, 4 young */
  kinds: Float32Array<ArrayBuffer>
  seeds: Float32Array<ArrayBuffer>
  /** for each star when each kind of ship reaches it, as a share of the time below */
  arrivals: Float32Array<ArrayBuffer>
  /** Myr until nearly all are settled, for each kind of ship */
  spans: number[]
}

function galaxy(count: number) {
  let seed = 90210
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const scatter = () => 2 * (random() + random() + random() - 1.5)
  const stars = new Float32Array(3 * count), kinds = new Float32Array(count), seeds = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const pick = random(), kind = pick < 0.16 ? 0 : pick < 0.56 ? 1 : pick < 0.68 ? 2 : pick < 0.91 ? 3 : 4
    let r: number
    do r = -Math.log(random() * random()) * (kind ? SCALE : 0.62)
    while (r > EDGE || kind === 2 && r < 1.5)
    const height = kind === 0 ? 0.38 * Math.exp(-r / 2.4) : kind === 1 ? 0.28 : kind === 2 ? 0.04 : 0.09
    stars.set([r, 2 * Math.PI * random(), height * scatter()], 3 * i)
    kinds[i] = kind
    seeds[i] = random()
  }
  return { stars, kinds, seeds }
}

/**
 * Each star is a patch of the galaxy. Once settled, its ships reach out in all directions as far as `hop` and settle what they meet,
 * while everything moves on along its own orbit.
 */
export function spread(stars: Float32Array, speed: number) {
  const count = stars.length / 3, hop = 0.75 * Math.sqrt(Math.max(1, 16384 / count)), step = hop / speed / 5
  const side = Math.ceil(2 * (EDGE + hop) / hop), cell = (v: number) => Math.min(side - 1, Math.max(0, Math.floor(v / hop + side / 2)))
  const arrival = new Float32Array(count).fill(Infinity), x = new Float32Array(count), y = new Float32Array(count)
  const heads = new Int32Array(side * side), next = new Int32Array(count)
  let waiting = Array.from({ length: count }, (_, i) => i)
  for (let time = step; waiting.length && time < 4 * EDGE / speed; time += step) {
    heads.fill(-1)
    for (let i = 0; i < count; i++) {
      const r = stars[3 * i]!, a = stars[3 * i + 1]! + turning(r) * time
      x[i] = r * Math.cos(a)
      y[i] = r * Math.sin(a)
      if (arrival[i] === Infinity) continue
      const k = cell(x[i]!) + side * cell(y[i]!)
      next[i] = heads[k]!
      heads[k] = i
    }
    const hx = HOME * Math.cos(turning(HOME) * time), hy = HOME * Math.sin(turning(HOME) * time)
    const reached: [number, number][] = []
    waiting = waiting.filter((i) => {
      const px = x[i]!, py = y[i]!, home = Math.hypot(px - hx, py - hy)
      let first = home <= Math.min(hop, speed * time) ? home / speed : Infinity
      const cx = cell(px), cy = cell(py)
      for (let v = Math.max(0, cy - 1); v <= Math.min(side - 1, cy + 1); v++) for (let u = Math.max(0, cx - 1); u <= Math.min(side - 1, cx + 1); u++) {
        for (let j = heads[u + side * v]!; j >= 0; j = next[j]!) {
          const d = Math.hypot(px - x[j]!, py - y[j]!)
          if (d <= hop) first = Math.min(first, arrival[j]! + d / speed)
        }
      }
      if (first > time) return true
      // Stars that only now came within reach are settled now, not in the past.
      reached.push([i, Math.max(first, time - step)])
      return false
    })
    for (const [i, at] of reached) arrival[i] = at
  }
  const span = Float32Array.from(arrival).sort()[Math.floor(0.995 * count)]!
  return { arrival: arrival.map((a) => Math.min(1, a / span)), span }
}

export function settle(count: number): Settlement {
  const { stars, kinds, seeds } = galaxy(count), arrivals = new Float32Array(3 * count)
  const spans = SHIPS.map((ship, k) => {
    const { arrival, span } = spread(stars, front(ship))
    arrival.forEach((a, i) => { arrivals[3 * i + k] = a })
    return span
  })
  return { stars, kinds, seeds, arrivals, spans }
}

/** Share of the time that has passed. The scene opens and closes with a few quiet seconds. */
export const LENGTH = 60
export const elapsed = (seconds: number) => Math.min(1, Math.max(0, (seconds - 3) / 52))

/** The share of the galaxy that is settled, down to the single star it starts from. */
export function settled({ stars, kinds, arrivals, spans }: Settlement) {
  const lit = (i: number, inner: boolean) => kinds[i] !== 2 && (!inner || stars[3 * i]! < 1.2)
  const order = (inner: boolean) => SHIPS.map((_, k) => Float32Array.from({ length: kinds.length }, (_, i) => i).filter((i) => lit(i, inner)).map((i) => arrivals[3 * i + k]!).sort())
  const all = order(false), core = order(true)
  const share = (sorted: Float32Array, at: number) => {
    let low = 0, high = sorted.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (sorted[middle]! <= at) low = middle + 1
      else high = middle
    }
    return low / sorted.length
  }
  // Too few settled patches to count at first, so use the density of stars around home.
  const density = 0.84 * Math.exp(-HOME / SCALE) / (2 * Math.PI * SCALE ** 2) * Math.PI
  return (ship: number, seconds: number) => {
    const at = elapsed(seconds), reach = front(SHIPS[ship]!) * spans[ship]! * at
    return { all: at ? Math.min(1, Math.max(share(all[ship]!, at), Math.min(0.01, density * reach * reach), 1 / SUNS)) : 1 / SUNS, core: share(core[ship]!, at) }
  }
}
