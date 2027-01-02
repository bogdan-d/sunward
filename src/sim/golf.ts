import type { Template } from '../data/bodies.ts'

/** A world on the table. Lengths are in radii of the table, and it pulls like a real one: with the square of the distance. */
export interface Ball { look: Template; r: number; pull: number; x?: number; z?: number; orbit?: { around?: number; r: number; seconds: number; phase: number } }
export interface Hole { name: string; text: string; par: number; tee: readonly [number, number]; cup: readonly [x: number, z: number, r: number]; balls: readonly Ball[]; cupOrbit?: { around: number; r: number; seconds: number; phase: number } }

export const HOLES: readonly Hole[] = [
  { name: 'First light', text: 'Nothing but the Moon in the way. Lead a little, and let it bend the path.', par: 2, tee: [-0.78, 0.1], cup: [0.74, 0.22, 0.085], balls: [{ look: 'moon', r: 0.11, pull: 0.07, x: 0.02, z: 0.1 }] },
  { name: 'Around the back', text: 'The ring hides behind Earth. Go round.', par: 2, tee: [-0.8, -0.05], cup: [0.34, 0.03, 0.075], balls: [{ look: 'earth', r: 0.17, pull: 0.16, x: -0.02, z: 0 }] },
  { name: 'Between two worlds', text: 'Pluto and Charon pull from both sides. Straight is not straight here.', par: 2, tee: [-0.82, 0.3], cup: [0.78, -0.3, 0.075], balls: [{ look: 'pluto', r: 0.12, pull: 0.09, x: -0.1, z: 0.26 }, { look: 'charon', r: 0.08, pull: 0.06, x: 0.2, z: -0.24 }] },
  { name: 'Slingshot', text: 'Jupiter moves, and it gives speed to what passes behind it.', par: 3, tee: [-0.8, 0.45], cup: [0.05, -0.82, 0.08], balls: [{ look: 'sun', r: 0.13, pull: 0.12, x: 0, z: 0 }, { look: 'jupiter', r: 0.09, pull: 0.09, orbit: { around: 0, r: 0.52, seconds: 9, phase: 0.2 } }] },
  { name: 'The needle', text: 'Saturn and Titan leave a narrow door.', par: 3, tee: [0, 0.86], cup: [0.02, -0.72, 0.065], balls: [{ look: 'saturn', r: 0.15, pull: 0.14, x: -0.24, z: 0.05 }, { look: 'titan', r: 0.07, pull: 0.06, x: 0.2, z: 0.02 }, { look: 'rhea', r: 0.05, pull: 0.03, x: 0.06, z: -0.36 }] },
  { name: 'Moving home', text: 'The ring circles Mars with its moons. Aim at where it will be.', par: 3, tee: [0.84, 0.3], cup: [0, 0, 0.08], cupOrbit: { around: 0, r: 0.44, seconds: 10, phase: 2 }, balls: [{ look: 'mars', r: 0.15, pull: 0.12, x: -0.1, z: 0 }, { look: 'phobos', r: 0.04, pull: 0.015, orbit: { around: 0, r: 0.27, seconds: 4.2, phase: 0 } }] },
  { name: 'Three in a row', text: 'Io, Europa and Ganymede keep time. Wait for the gap.', par: 3, tee: [-0.86, -0.2], cup: [0.82, 0.12, 0.07], balls: [{ look: 'jupiter', r: 0.16, pull: 0.17, x: 0, z: 0 }, { look: 'io', r: 0.045, pull: 0.03, orbit: { around: 0, r: 0.3, seconds: 4, phase: 0 } }, { look: 'europa', r: 0.045, pull: 0.03, orbit: { around: 0, r: 0.45, seconds: 8, phase: 2 } }, { look: 'ganymede', r: 0.055, pull: 0.04, orbit: { around: 0, r: 0.64, seconds: 16, phase: 4 } }] },
  { name: 'Two suns', text: 'They circle each other, and everything between them changes.', par: 3, tee: [-0.05, 0.9], cup: [0.1, -0.84, 0.075], balls: [{ look: 'sun', r: 0.11, pull: 0.10, orbit: { r: 0.3, seconds: 8, phase: 0 } }, { look: 'reddwarf', r: 0.09, pull: 0.08, orbit: { r: 0.36, seconds: 8, phase: Math.PI } }] },
  { name: 'The edge', text: 'A black hole. Close to it, light itself has to turn. So can you.', par: 4, tee: [-0.84, 0.34], cup: [-0.8, -0.34, 0.07], balls: [{ look: 'blackhole', r: 0.055, pull: 0.3, x: 0.12, z: 0 }] },
]

export const FASTEST = 1.15, STEP = 1 / 240, EDGE = 1.45, LONGEST = 16
export type Outcome = 'flying' | 'in' | 'hit' | 'lost'

/** Where a world of the hole is after so many seconds. */
export function ballAt(hole: Hole, i: number, time: number, out: { x: number; z: number }): { x: number; z: number } {
  const { x = 0, z = 0, orbit } = hole.balls[i]!
  if (!orbit) { out.x = x; out.z = z; return out }
  let cx = 0, cz = 0
  if (orbit.around !== undefined) { ballAt(hole, orbit.around, time, out); cx = out.x; cz = out.z }
  const a = orbit.phase + time / orbit.seconds * 2 * Math.PI
  out.x = cx + orbit.r * Math.cos(a)
  out.z = cz + orbit.r * Math.sin(a)
  return out
}
export function cupAt(hole: Hole, time: number, out: { x: number; z: number }) {
  const o = hole.cupOrbit
  if (!o) { out.x = hole.cup[0]; out.z = hole.cup[1]; return out }
  ballAt(hole, o.around, time, out)
  const a = o.phase + time / o.seconds * 2 * Math.PI
  out.x += o.r * Math.cos(a)
  out.z += o.r * Math.sin(a)
  return out
}

const at = { x: 0, z: 0 }
/** A probe under way. It starts at `time`, as the worlds do not wait. */
export class Shot {
  /** where the worlds are now, as x and z in turn */
  private readonly worlds: number[] = []
  x: number
  z: number
  vx: number
  vz: number
  age = 0
  outcome: Outcome = 'flying'

  constructor(readonly hole: Hole, public time: number, angle: number, power: number) {
    const v = FASTEST * power;
    [this.x, this.z] = hole.tee
    this.vx = v * Math.cos(angle)
    this.vz = v * Math.sin(angle)
    this.place()
  }

  private place() {
    for (let i = 0; i < this.hole.balls.length; i++) {
      ballAt(this.hole, i, this.time, at)
      this.worlds[2 * i] = at.x
      this.worlds[2 * i + 1] = at.z
    }
  }

  /** One step of the same kind that the flight uses: half a kick, a drift, half a kick. */
  step() {
    if (this.outcome !== 'flying') return
    this.kick()
    this.x += this.vx * STEP
    this.z += this.vz * STEP
    this.time += STEP
    this.age += STEP
    this.place()
    this.kick()
    const { hole, worlds } = this
    cupAt(hole, this.time, at)
    if (Math.hypot(this.x - at.x, this.z - at.z) < hole.cup[2]) { this.outcome = 'in'; return }
    if (hole.balls.some(({ r }, i) => Math.hypot(this.x - worlds[2 * i]!, this.z - worlds[2 * i + 1]!) < r)) { this.outcome = 'hit'; return }
    if (Math.hypot(this.x, this.z) > EDGE || this.age > LONGEST) this.outcome = 'lost'
  }

  private kick() {
    for (let i = 0; i < this.hole.balls.length; i++) {
      const dx = this.worlds[2 * i]! - this.x, dz = this.worlds[2 * i + 1]! - this.z, d = Math.max(0.02, Math.hypot(dx, dz)), k = this.hole.balls[i]!.pull / d ** 3 * STEP / 2
      this.vx += dx * k
      this.vz += dz * k
    }
  }
}

/** How much of the way ahead is shown before a shot, in seconds. */
export const LEVELS = { Cadet: 2.6, Pilot: 1.1, Ace: 0.25 } as const
export type Level = keyof typeof LEVELS
export const LEVEL_NAMES = Object.keys(LEVELS) as Level[]
/** A score against par, as golfers write it. */
export const versus = (n: number) => n > 0 ? '+' + n : n < 0 ? '−' + -n : 'Par'

/** A round of nine. */
export class Golf {
  hole = 0
  strokes: number[] = HOLES.map(() => 0)
  done: boolean[] = HOLES.map(() => false)
  time = 0
  aim: { angle: number; power: number } | undefined
  shot: Shot | undefined
  /** where the last probe went, as x and z in turn */
  trail: number[] = []
  /** the trail of the one before, to correct from */
  before: number[] = []
  level: Level = 'Pilot'
  status = ''
  /** the fewest shots each hole ever took, on each level */
  readonly best: Record<Level, (number | null)[]> = { Cadet: [], Pilot: [], Ace: [] }
  private over = 0
  /** time that was too short for a step */
  private rest = 0

  get now() { return HOLES[this.hole]! }
  get total() { return this.strokes.reduce((sum, n, i) => sum + (this.done[i] ? n - HOLES[i]!.par : 0), 0) }
  get finished() { return this.done.every(Boolean) }

  go(to: number) {
    this.hole = (to + HOLES.length) % HOLES.length
    this.aim = this.shot = undefined
    this.trail = []
    this.before = []
    this.time = 0
    this.status = ''
    if (this.done[this.hole]) return
    this.strokes[this.hole] = 0
  }
  /** Play the hole again from the start. */
  again() {
    this.done[this.hole] = false
    this.go(this.hole)
  }
  /** Go on to the next hole, or to the first of a new round after the last. */
  next() {
    if (this.finished) {
      this.done.fill(false)
      this.strokes.fill(0)
      this.go(0)
    } else this.go(this.done.indexOf(false, this.hole + 1) < 0 ? this.done.indexOf(false) : this.done.indexOf(false, this.hole + 1))
  }
  /** Shots and aims that were made with another level's help do not count. */
  set(level: Level) {
    if (level === this.level) return
    this.level = level
    if (!this.done[this.hole]) this.go(this.hole)
  }

  /** Pull back from the tee to here. The further, the harder. */
  pull(x: number, z: number) {
    if (this.shot || this.done[this.hole]) return
    const [tx, tz] = this.now.tee, dx = tx - x, dz = tz - z, far = Math.hypot(dx, dz)
    this.aim = far < 0.03 ? undefined : { angle: Math.atan2(dz, dx), power: Math.min(1, far / 0.55) }
  }
  /** Small corrections, for keys and sticks. */
  nudge(turn: number, more: number) {
    if (this.shot || this.done[this.hole]) return
    const { angle, power } = this.aim ?? { angle: Math.atan2(-this.now.tee[1], -this.now.tee[0]), power: 0.6 }
    this.aim = { angle: angle + turn, power: Math.min(1, Math.max(0.08, power + more)) }
  }

  shoot() {
    if (!this.aim || this.shot || this.done[this.hole]) return
    this.shot = new Shot(this.now, this.time, this.aim.angle, this.aim.power)
    this.strokes[this.hole]!++
    this.before = this.trail
    this.trail = [...this.now.tee]
    this.status = ''
  }

  step(dt: number) {
    for (this.rest += Math.min(dt, 0.1); this.rest >= STEP; this.rest -= STEP) {
      const { shot } = this
      this.time += STEP
      if (!shot) continue
      if (shot.outcome === 'flying') {
        shot.step()
        if (this.trail.length < 2 || Math.hypot(shot.x - this.trail.at(-2)!, shot.z - this.trail.at(-1)!) > 0.012) this.trail.push(shot.x, shot.z)
        if (shot.outcome !== 'flying') this.land(shot.outcome)
      } else if ((this.over -= STEP) <= 0) this.shot = undefined
    }
  }

  private land(outcome: Outcome) {
    const n = this.strokes[this.hole]!, { par } = this.now
    this.over = outcome === 'in' ? 1.6 : 0.9
    if (outcome !== 'in') { this.status = outcome === 'hit' ? 'Crashed. Try again.' : 'Lost in space. Try again.'; return }
    this.done[this.hole] = true
    this.aim = undefined
    const before = this.best[this.level][this.hole]
    if (!before || n < before) this.best[this.level][this.hole] = n
    this.status = (n === 1 ? 'Hole in one' : n < par - 1 ? 'Eagle' : n === par - 1 ? 'Birdie' : n === par ? 'Par' : n - par + ' over par') + (before && n < before ? ', your best so far' : '') +
      (this.finished ? '. All nine: ' + this.strokes.reduce((a, b) => a + b) + ' shots, ' + versus(this.total) : '')
  }

  /** The start of the path that the aim would give, as x and z in turn. */
  preview(): number[] {
    if (!this.aim || this.shot) return []
    const shot = new Shot(this.now, this.time, this.aim.angle, this.aim.power), path: number[] = [], steps = LEVELS[this.level] / STEP
    for (let i = 0; i < steps && shot.outcome === 'flying'; i++) { shot.step(); if (i % 6 === 0) path.push(shot.x, shot.z) }
    return path
  }
}
