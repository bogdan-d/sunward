import { AstroTime, Body as AstroBody, GeoMoon, GeoMoonState, HelioState, HelioVector, MakeTime, RotateVector, Rotation_EQD_EQJ, RotationAxis, SiderealTime, Vector, type StateVector } from 'astronomy-engine'
import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { BODIES, body, type Body, type BodyId } from '../data/bodies.ts'
import trackData from '../data/craft.json'
import orbitData from '../data/orbits.json'
import { eclipticToScene, Orbit, type Elements } from './kepler.ts'
import type { Climb } from './climb.ts'
import type { Sandbox } from './sandbox.ts'
import { radiation, SOLAR_TEMPERATURE } from './thermal.ts'
import { luminosity } from './stellar.ts'

export const AU = 149597870.7
export const SOLAR_FLUX = radiation(body('sun').radius, SOLAR_TEMPERATURE) / AU ** 2
export const SECONDS_PER_DAY = 86400
const DEG = Math.PI / 180

/** Mean equator of J2000 (what astronomy-engine uses) to scene axes, where +Y is ecliptic north. */
const [CE, SE] = [Math.cos(23.43929111 * DEG), Math.sin(23.43929111 * DEG)]
const equatorToScene = (x: number, y: number, z: number, out = new Vector3()) => out.set(x, z * CE - y * SE, -(y * CE + z * SE))
const fromEngine = (v: { x: number; y: number; z: number }, unit: number, out = new Vector3()) => equatorToScene(v.x * unit, v.y * unit, v.z * unit, out)

const ENGINE: Partial<Record<BodyId, AstroBody>> = {
  sun: AstroBody.Sun, mercury: AstroBody.Mercury, venus: AstroBody.Venus, earth: AstroBody.Earth, moon: AstroBody.Moon, mars: AstroBody.Mars,
  jupiter: AstroBody.Jupiter, saturn: AstroBody.Saturn, uranus: AstroBody.Uranus, neptune: AstroBody.Neptune, pluto: AstroBody.Pluto,
}

const fixedOrbits = new Map<BodyId, Orbit>()
for (const [id, el] of Object.entries({ ...orbitData.moons, ...orbitData.dwarfs })) fixedOrbits.set(id as BodyId, Orbit.fromElements(el as Elements))

/** Comets get one orbit per return, because planets nudge them between visits. */
const cometOrbits = new Map<BodyId, { perihelion: number; orbit: Orbit }[]>()
for (const [id, list] of Object.entries(orbitData.comets))
  cometOrbits.set(id as BodyId, list.map((el) => ({ perihelion: el.epoch, orbit: Orbit.fromElements(el) })))

type Node = readonly [t: number, x: number, y: number, z: number, vx: number, vy: number, vz: number]
/** Spacecraft, and Apophis, whose path Earth will bend in 2029. */
export const TRACKS = trackData as unknown as Partial<Record<BodyId, {
  /** JPL state vectors around the Sun, AU and AU/day */
  path: readonly Node[]
  /** and around a planet while passing it, km and km/day */
  flybys: readonly { planet: BodyId; nodes: readonly Node[] }[]
}>>

/** Turns per second that are still comfortable to watch, and the pace that anything faster keeps to instead. */
const SPIN = { most: 0.35, calm: 0.06 }, ORBIT = { most: 0.1, calm: 0.05 }

/** Days that the inner planets take around the Sun. */
const QUICK: Partial<Record<BodyId, number>> = { mercury: 87.969, venus: 224.701, earth: 365.256, mars: 686.98 }

/** Pluto's small moons circle the point between Pluto and Charon, this far along the line between the two. */
const CHARON_SHARE = body('charon').gm! / (body('pluto').gm! + body('charon').gm!)

export interface State {
  body: Body
  /** km from the Sun, scene axes */
  position: Vector3
  spin: Quaternion
  /** false for spacecraft before launch, and for anything the sandbox has destroyed */
  exists: boolean
  /** the planet a spacecraft is passing, and where it is from there, km */
  passing: Flyby | null
  /** days its orbit and its spin are held back, so that fast time does not make them flicker */
  lag: number
  turnLag: number
}

/** Where everything truly is. Planets follow VSOP87, moons and small bodies follow orbits fitted to JPL Horizons. */
export class World {
  readonly states: readonly State[] = BODIES.map((b) => ({ body: b, position: new Vector3(), spin: new Quaternion(), exists: true, passing: null, lag: 0, turnLag: 0 }))
  private readonly index = new Map(this.states.map((s) => [s.body.id, s]))
  /** when set, planets move under gravity alone instead of following the ephemeris */
  sandbox: Sandbox | null = null
  /** when set, a civilisation surrounds the Sun as the years go by */
  climb: Climb | null = null
  /** seconds since the last picture, to keep what is drawn calm while a civilisation climbs through the years */
  beat = 0
  /** days since J2000, universal time */
  ut = 0
  private settled = false

  get(id: BodyId): State {
    return this.index.get(id)!
  }

  /** Pass `exact` to put every moon in its true place at once, instead of letting fast ones catch up. */
  update(ut: number, exact = false, frame = false, elapsed = 0, stopAt?: number) {
    // At rest the camera can still move. Let lagging moons catch up and always poll a running experiment.
    if (frame && !exact && !this.sandbox && this.settled && ut === this.ut) return
    if (this.sandbox) ut = frame ? this.sandbox.tick(ut, elapsed, stopAt) : this.sandbox.advance(ut, Infinity, elapsed)
    this.settled = !this.sandbox
    const step = exact ? Infinity : ut - this.ut
    this.ut = ut
    const now = MakeTime(ut)
    const before = (lag: number) => (lag === 0 ? now : MakeTime(ut - lag))
    for (const s of this.states) {
      const { id } = s.body
      if (this.sandbox) {
        s.lag = 0
        s.passing = null
        s.exists = this.sandbox.position(id, s.position)
        if (!s.exists) continue
        s.body = this.sandbox.find(id)!
      } else s.body = id === 'mercury' && this.climb?.mercury(ut) || body(id)
      const { parent, kind, day } = s.body
      if (parent && !this.sandbox) {
        const period = id === 'moon' ? day! : fixedOrbits.get(id)!.period
        s.lag = holdBack(s.lag, step, period, this.most(step, period, ORBIT))
        moonPosition(id, before(s.lag), s.position).add(this.get(parent).position)
        s.exists = this.get(parent).exists
      } else if (!this.sandbox) {
        s.exists = kind !== 'guest' && (kind !== 'craft' || now.tt >= TRACKS[id]!.path[0]![0])
        s.passing = TRACKS[id] ? flyby(id, now.tt) : null
        const year = this.climb && QUICK[id]
        s.lag = year ? holdBack(s.lag, step, year, this.most(step, year, ORBIT)) : 0
        if (id === 'mercury' && this.climb) s.exists = !!this.climb.mercury(ut)
        if (kind !== 'guest') truePosition(id, before(s.lag), s.position)
      }
      s.turnLag = day ? holdBack(s.turnLag, step, Math.abs(day), this.most(step, Math.abs(day), SPIN)) : 0
      if (s.lag || s.turnLag) this.settled = false
      World.orient(s, before(s.turnLag), this.sandbox?.spinSince(id), parent && this.get(parent).position)
    }
  }

  /**
   * How much of a turn anything may make until the next picture. For someone watching decades go by, a planet that spins several
   * times a second is as bad as one that flickers, so past that it turns at so many turns a second instead.
   */
  private most(step: number, period: number, { calm, most }: typeof SPIN) {
    if (!this.climb || !this.beat) return MAX_TURN
    return Math.min(MAX_TURN, (Math.abs(step) > most * this.beat * period ? calm : most * 1.2) * this.beat)
  }

  /** Also used at the physical instant of impact, independent of any display lag. */
  static orient(s: Pick<State, 'body' | 'position' | 'spin'>, time: AstroTime, since?: number, primary?: Vector3) {
    const { id, parent, pole, day } = s.body
    if (since !== undefined) {
      const tilt = (s.body.tilt ?? 0) * DEG
      const axis = s.body.spinAxis ? Y.fromArray(s.body.spinAxis) : Y.set(Math.sin(tilt), Math.cos(tilt), 0)
      spinAbout(axis, day ? (360 / day) * (time.ut - since) : 0, s.spin)
    } else if (id === 'earth') {
      const [angle, today] = [SiderealTime(time) * 15 * DEG, Rotation_EQD_EQJ(time)]
      const greenwich = fromEngine(RotateVector(today, new Vector(Math.cos(angle), Math.sin(angle), 0, time)), 1, X)
      setBasis(fromEngine(RotateVector(today, new Vector(0, 0, 1, time)), 1, Y), greenwich, s.spin)
    } else if (ENGINE[id]) {
      const axis = RotationAxis(ENGINE[id], time)
      spinFromPole(axis.ra * 15, axis.dec, axis.spin, s.spin)
    } else if (pole) spinFromPole(pole[0], pole[1], pole[2] + (360 / day!) * time.tt, s.spin)
    else if (parent && primary && !day && fixedOrbits.has(id)) facePlanet(s, primary)
    // no published pole: turn about the orbit's axis, or for loners about any tilted one
    else if (day) spinAbout(fixedOrbits.get(id)?.normal ?? TILTED, (360 / day) * time.tt, s.spin)
  }

  /** Instantaneous orbit relative to the parent (km). For drawing the
   * outer orbit of a system, optionally fit and return its barycentre. */
  orbit(id: BodyId, system?: Vector3): Orbit | null {
    const time = MakeTime(this.ut)
    // whatever everything else goes round has no orbit itself
    if (!this.get(id).exists || id === (this.sandbox?.centreId ?? 'sun')) return null
    if (this.sandbox) {
      const here = this.get(id), host = this.get(here.body.parent ?? this.sandbox.centreId)
      if (!host.exists || !host.body.gm) return null
      const r = (system ?? new Vector3()).copy(here.position)
      const v = this.velocity(id)
      let gm = here.body.gm ?? 0
      if (system) for (const moon of this.states) {
        if (!moon.exists || moon.body.parent !== id || !moon.body.gm) continue
        gm += moon.body.gm
        r.lerp(moon.position, moon.body.gm / gm)
        v.lerp(this.velocity(moon.body.id), moon.body.gm / gm)
      }
      r.sub(host.position)
      if (!r.lengthSq()) return null
      v.sub(this.velocity(host.body.id)).multiplyScalar(SECONDS_PER_DAY)
      return Orbit.fromState(r, v, (host.body.gm + gm) * SECONDS_PER_DAY ** 2, time.tt)
    }
    if (id === 'moon') return osculating(GeoMoonState(time), body('earth').gm! + body('moon').gm!, time.tt)
    if (body(id).parent) return fixedOrbits.get(id)!
    if (ENGINE[id]) return osculating(HelioState(ENGINE[id], time), body('sun').gm! + (body(id).gm ?? 0), time.tt)
    if (fixedOrbits.has(id)) return fixedOrbits.get(id)!
    if (cometOrbits.has(id)) {
      const { from, to, share } = handover(id, time.tt)
      if (share === 0 || share === 1) return share ? to : from
    }
    const gm = body('sun').gm! + (body(id).gm ?? 0)
    return Orbit.fromState(this.get(id).position, this.velocity(id).multiplyScalar(SECONDS_PER_DAY), gm * SECONDS_PER_DAY ** 2, time.tt)
  }

  /** After disruption, the disk lights the planets until the gas runs out. */
  get sunlight(): number {
    const sun = this.get('sun')
    if (sun.exists) return sun.body.stellar ? Math.min(5, luminosity(sun.body) ** 0.22) : 1
    const sim = this.sandbox
    return sim?.accreting(sim.centreId) ? sim.diskLight : sim?.tide?.light ?? 0
  }

  /** Distance from the Sun giving the same irradiance as all the stars and disks combined, in AU. */
  solarDistance(id: BodyId) {
    const { position } = this.get(id), through = Math.sqrt(this.climb?.transmission(this, position) ?? 1)
    if (!this.sandbox) return position.length() / AU / through
    const flux = this.sandbox.climate(id)?.flux
    return flux ? Math.sqrt(SOLAR_FLUX / flux) / through : Infinity
  }

  glows(id: BodyId): boolean {
    return (body(id).kind === 'comet' || (this.get(id).body.template ?? id) === 'straycomet') && this.solarDistance(id) < 3.5
  }

  /** Track the actual fitted path for flight, including libration. The experiment engine
   * instead seeds moons at the physical speed for their mean period. */
  motion(id: BodyId, out = new Vector3()): Vector3 {
    const parent = this.get(id).body.parent
    // At Pluto the interpolated position drifts from HelioState by decimetres per second.
    // A landing or hover needs the derivative of the same path that moves the ground.
    if (id === 'pluto' && !this.sandbox) {
      const h = 0.0005
      truePosition(id, MakeTime(this.ut + h), out)
      return out.sub(truePosition(id, MakeTime(this.ut - h), new Vector3())).divideScalar(2 * h * SECONDS_PER_DAY)
    }
    if (this.sandbox || !parent || !fixedOrbits.has(id) || !this.get(id).exists) return this.velocity(id, out)
    const h = 0.00005
    moonPosition(id, MakeTime(this.ut + h), out)
    return out.sub(moonPosition(id, MakeTime(this.ut - h), new Vector3())).divideScalar(2 * h * SECONDS_PER_DAY).add(this.motion(parent))
  }

  /** Velocity relative to the Sun, km/s. */
  velocity(id: BodyId, out = new Vector3()): Vector3 {
    if (!this.get(id).exists) return out.set(0, 0, 0)
    if (this.sandbox?.has(id)) return this.sandbox.velocity(id, out)
    if (ENGINE[id]) {
      const v = HelioState(ENGINE[id], MakeTime(this.ut))
      return equatorToScene(v.vx, v.vy, v.vz, out).multiplyScalar(AU / SECONDS_PER_DAY)
    }
    const h = 0.0005
    const parent = body(id).parent
    if (parent && id !== 'nix' && id !== 'hydra') {
      // The fitted elements average radius and period separately. Match the period
      // when converting them to a physical state, or fast moons drift by degrees a day.
      const orbit = fixedOrbits.get(id)!, gm = body(parent).gm! + (body(id).gm ?? 0)
      const a = Math.cbrt(gm * (orbit.period * SECONDS_PER_DAY / (2 * Math.PI)) ** 2)
      const tt = MakeTime(this.ut).tt, r = orbit.position(tt).length()
      orbit.position(tt + h, out).sub(orbit.position(tt - h)).setLength(Math.sqrt(gm * (2 / r - 1 / a)))
      return out.add(this.velocity(parent))
    }
    const at = (t: AstroTime, p: Vector3) => {
      const { parent } = body(id)
      return parent ? moonPosition(id, t, p).add(truePosition(parent, t, new Vector3())) : truePosition(id, t, p)
    }
    at(MakeTime(this.ut + h), out)
    return out.sub(at(MakeTime(this.ut - h), new Vector3())).divideScalar(2 * h * SECONDS_PER_DAY)
  }
}

/** Where a moon is from the centre of its planet, km. */
function moonPosition(id: BodyId, time: AstroTime, out: Vector3): Vector3 {
  if (id === 'moon') return fromEngine(GeoMoon(time), AU, out)
  return fixedOrbits.get(id)!.position(time.tt, out).add(hubOf(id, time.tt))
}

/** What a moon circles, from the centre of its planet, km. Only for Pluto's small moons is that somewhere else. */
export function hubOf(id: BodyId, tt: number): Vector3 {
  return id === 'nix' || id === 'hydra' ? fixedOrbits.get('charon')!.position(tt).multiplyScalar(CHARON_SHARE) : new Vector3()
}

/** Where anything that circles the Sun is, km. */
export function truePosition(id: BodyId, time: AstroTime, out: Vector3): Vector3 {
  if (id === 'sun') return out.set(0, 0, 0)
  if (ENGINE[id]) return fromEngine(HelioVector(ENGINE[id], time), AU, out)
  if (TRACKS[id]) {
    trackPosition(id, time.tt, out)
    const pass = flyby(id, time.tt)
    return pass ? out.lerp(truePosition(pass.planet, time, new Vector3()).add(pass.offset), pass.weight) : out
  }
  if (!cometOrbits.has(id)) return fixedOrbits.get(id)!.position(time.tt, out)
  const { from, to, share } = handover(id, time.tt)
  if (share === 1) return to.position(time.tt, out)
  from.position(time.tt, out)
  return share ? out.lerp(to.position(time.tt), share) : out
}

/** Every return of a comet has its own orbit. Far out, half way between two of them, one gives way to the next. */
function handover(id: BodyId, tt: number): { from: Orbit; to: Orbit; share: number } {
  const returns = cometOrbits.get(id)!
  const next = returns.find((r) => r.perihelion > tt)
  const last = returns.findLast((r) => r.perihelion <= tt)
  const [from, to] = [(last ?? next)!, (next ?? last)!]
  return { from: from.orbit, to: to.orbit, share: from === to ? 0 : MathUtils.smoothstep((tt - from.perihelion) / (to.perihelion - from.perihelion), 0.35, 0.65) }
}

function osculating(s: StateVector, gm: number, epoch: number): Orbit {
  return Orbit.fromState(fromEngine(s, AU), equatorToScene(s.vx * AU, s.vy * AU, s.vz * AU), gm * SECONDS_PER_DAY ** 2, epoch)
}

/** Where a tracked body is around the Sun, km. Outside the years JPL covers it keeps to the orbit it was last on. */
function trackPosition(id: BodyId, tt: number, out: Vector3): Vector3 {
  const { path } = TRACKS[id]!
  const [first, last] = [path[0]!, path.at(-1)!]
  if (tt >= first[0] && tt <= last[0]) return alongTrack(path, AU, tt, out)
  const key = `${id}${tt < first[0]}`
  if (!onwards.has(key)) {
    const [t, x, y, z, vx, vy, vz] = tt < first[0] ? first : last
    onwards.set(key, Orbit.fromState(eclipticToScene(x, y, z).multiplyScalar(AU), eclipticToScene(vx, vy, vz).multiplyScalar(AU), body('sun').gm! * SECONDS_PER_DAY ** 2, t))
  }
  return onwards.get(key)!.position(tt, out)
}
const onwards = new Map<string, Orbit>()

export interface Flyby {
  planet: BodyId
  offset: Vector3
  /** 0 to 1, how far the view from the planet should count: it takes over gently on the way in and out */
  weight: number
}

/** The planet a tracked body is passing at this moment, if any. */
function flyby(id: BodyId, tt: number): Flyby | null {
  for (const { planet, nodes } of TRACKS[id]!.flybys) {
    const [from, to] = [nodes[0]![0], nodes.at(-1)![0]]
    if (tt > from && tt < to) return { planet, offset: alongTrack(nodes, 1, tt, new Vector3()), weight: MathUtils.smoothstep(Math.min(tt - from, to - tt) / (to - from), 0, 0.15) }
  }
  return null
}

/** When a spacecraft is closest to a planet it passes, and how close, km. */
export function closestApproach(id: BodyId, nodes: readonly Node[]): { tt: number; km: number } {
  const range = (tt: number) => flyby(id, tt)!.offset.length()
  let [a, b] = [nodes[0]![0], nodes.at(-1)![0]]
  while (b - a > 1e-5) {
    const third = (b - a) / 3
    if (range(a + third) < range(b - third)) b -= third
    else a += third
  }
  const tt = (a + b) / 2
  return { tt, km: range(tt) }
}

/** Cubic Hermite curve through state vectors. */
function alongTrack(nodes: readonly Node[], unit: number, tt: number, out: Vector3): Vector3 {
  const i = Math.max(1, nodes.findIndex((n) => n[0] >= tt))
  const [a, b] = [nodes[i - 1]!, nodes[i]!]
  const h = b[0] - a[0]
  const s = (tt - a[0]) / h
  const at = (k: 1 | 2 | 3) => {
    const v = (k + 3) as 4 | 5 | 6
    return ((2 * s ** 3 - 3 * s * s + 1) * a[k] + (s ** 3 - 2 * s * s + s) * h * a[v] + (3 * s * s - 2 * s ** 3) * b[k] + (s ** 3 - s * s) * h * b[v]) * unit
  }
  return eclipticToScene(at(1), at(2), at(3), out)
}

// --- which way things face ---

const [X, Y, Z, NODE, TILTED] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3(0.2, 1, 0.1).normalize()]
const BASIS = new Matrix4()

/** Body axes: +Y north pole, +X where the prime meridian crosses the equator. */
function setBasis(north: Vector3, meridian: Vector3, out: Quaternion) {
  Z.crossVectors(meridian, north)
  out.setFromRotationMatrix(BASIS.makeBasis(meridian, north, Z))
}

/** The IAU's way: right ascension and declination of the pole, and the angle of the prime meridian. */
function spinFromPole(ra: number, dec: number, w: number, out: Quaternion) {
  const [a, d] = [ra * DEG, dec * DEG]
  equatorToScene(Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d), Y)
  spinFrom(Y, equatorToScene(-Math.sin(a), Math.cos(a), 0, NODE), w, out)
}

function spinAbout(axis: Vector3, degrees: number, out: Quaternion) {
  Y.copy(axis)
  spinFrom(Y, Math.abs(Y.x) > 0.99999 ? NODE.set(0, 0, 1) : NODE.set(1, 0, 0).addScaledVector(Y, -Y.x).normalize(), degrees, out)
}

function spinFrom(north: Vector3, node: Vector3, degrees: number, out: Quaternion) {
  const w = (degrees % 360) * DEG
  Z.crossVectors(north, node)
  setBasis(north, X.copy(node).multiplyScalar(Math.cos(w)).addScaledVector(Z, Math.sin(w)), out)
}

/** Tidally locked: longitude 0 looks at the planet, and north is the pole on the planet's northern side. */
function facePlanet(s: Pick<State, 'body' | 'position' | 'spin'>, planet: Vector3) {
  Y.copy(fixedOrbits.get(s.body.id)!.normal)
  // the IAU puts north on the ecliptic's north side for planets and their moons; Pluto's family uses the right-hand rule
  if (Y.y < 0 && s.body.parent !== 'pluto') Y.negate()
  X.subVectors(planet, s.position).normalize()
  setBasis(Y, X.addScaledVector(Y, -X.dot(Y)).normalize(), s.spin)
}

/** Fraction of a turn anything may make per frame before it would appear to flicker. */
const MAX_TURN = 1 / 48

/**
 * At a month per second Io circles Jupiter 17 times between two blinks, and every frame shows a random
 * position. Motions that would alias go at a watchable pace instead and fall behind. The debt is kept
 * modulo one turn and paid back as soon as time slows down.
 */
function holdBack(lag: number, step: number, period: number, share = MAX_TURN): number {
  if (step === Infinity) return 0
  const most = period * share
  if (Math.abs(step) > most) {
    lag += step - Math.sign(step) * most
    // The Moon never repeats a turn exactly, so taking off whole ones would shake it while someone watches decades go by.
    if (share !== MAX_TURN) return lag
  } else {
    lag -= period * Math.round(lag / period)
    lag -= Math.sign(lag) * Math.min(Math.abs(lag), most - Math.abs(step))
  }
  return lag - period * Math.round(lag / period)
}
