import { MathUtils, Vector3 } from 'three'
import { BODIES, body, moonsOf, type BodyId } from '../data/bodies.ts'
import { AU, SECONDS_PER_DAY, type World } from './world.ts'

/** km^3/s^2 to km^3/day^2 */
const PER_DAY2 = SECONDS_PER_DAY ** 2
/** Steps allowed per frame. Past this the calendar slows down instead of the picture. */
const MOST_STEPS = 500

interface Mass {
  id: BodyId
  /** km^3/day^2 */
  gm: number
  radius: number
  /** km and km/day, in a frame that does not move with the Sun */
  p: Vector3
  v: Vector3
  a: Vector3
}

export interface Collision {
  lost: BodyId
  into: BodyId
}

/** The tide follows the actual separation up to contact. The debris keeps the encounter's orbital plane. */
export class SolarTide {
  /** From the hole towards the Sun, and the pole of their relative orbit. */
  readonly radial = new Vector3()
  readonly pole = new Vector3()
  pull = 0
  /** Specific angular momentum in units of a circular orbit at one solar radius. */
  spin = 0
  /** Simulated hours since contact, zero on approach. */
  hours = 0

  constructor(private readonly north: Vector3) {}

  /** The core unravels over roughly a solar dynamical time. */
  get core() {
    return 1 - MathUtils.smoothstep(this.hours, 0, 0.54)
  }

  /** Illustrative fallback light curve. A radial plunge drains sooner than a grazing encounter. */
  get light() {
    return (1 + Math.max(0, this.hours - 1) / (3 + 25 * this.spin)) ** (-5 / 3)
  }

  get visible() {
    return this.pull > 0 && this.light > 0.001
  }

  approach(sun: Mass, hole: Mass) {
    const r = this.radial.subVectors(sun.p, hole.p).length()
    // Tidal acceleration across the star relative to its own surface gravity.
    const tide = (hole.gm / sun.gm) * (sun.radius / r) ** 3
    this.pull = Math.max(0, Math.min(1, (tide - 0.03) * 1.1 / (tide + 0.94)))
    this.pole.crossVectors(this.radial, D.subVectors(sun.v, hole.v))
    this.spin = Math.min(1, this.pole.length() / Math.sqrt(hole.gm * sun.radius))
    this.radial.normalize()
    // A radial drop has no orbital plane. Use the star's rotation for the little swirl that remains.
    if (this.spin < 0.002) {
      this.pole.copy(this.north).projectOnPlane(this.radial)
      if (this.pole.lengthSq() < 1e-8) this.pole.set(1, 0, 0).projectOnPlane(this.radial)
    }
    this.pole.normalize()
  }
}

/**
 * The solar system under gravity alone. Everything that circles the Sun starts from its true position and
 * velocity, and whatever is thrown in pulls on all of it. Moons ride along with their planets.
 */
export class Sandbox {
  private readonly masses: Mass[] = []
  /** those heavy enough to pull on the others */
  private heavy: Mass[] = []
  /** what everything is measured from: the Sun, or whatever has swallowed it */
  private centre: Mass
  private readonly collisions: Collision[] = []
  tide: SolarTide | null = null
  private readonly solarNorth = new Vector3(0, 1, 0)
  /** Keep this one pair at contact so the time lever can replay the disruption. */
  private contact: { ut: number; direction: number; sun: Mass } | null = null
  /** the shortest time in which any body could fall onto a heavy one, days */
  private haste = 1

  constructor(world: World, private ut = world.ut) {
    this.solarNorth.applyQuaternion(world.get('sun').spin)
    for (const b of BODIES) {
      if (b.parent || !world.get(b.id).exists) continue
      const v = b.id === 'sun' ? new Vector3() : sharedVelocity(world, b.id).multiplyScalar(SECONDS_PER_DAY)
      this.masses.push({ id: b.id, gm: (b.gm ?? 0) * PER_DAY2, radius: b.radius, p: world.get(b.id).position.clone(), v, a: new Vector3() })
    }
    this.centre = this.find('sun')!
    this.prepare()
  }

  private prepare() {
    this.heavy = this.masses.filter((m) => m.gm > 1e4 * PER_DAY2)
    this.haste = accelerate(this.masses, this.heavy)
  }

  private find(id: BodyId) {
    return this.masses.find((m) => m.id === id)
  }

  /** Put a body in, at a position (km) and velocity (km/s) relative to the centre. Throwing it again moves it. */
  add(id: BodyId, position: Vector3, velocity: Vector3) {
    const i = this.masses.findIndex((m) => m.id === id)
    if (i >= 0) this.masses.splice(i, 1)
    const guest = this.guest(id, position, velocity)
    this.masses.push(guest)
    if (id === 'blackhole' && this.centre.id === 'sun') {
      this.tide = new SolarTide(this.solarNorth)
      this.tide.approach(this.centre, guest)
    }
    this.prepare()
  }

  private guest(id: BodyId, position: Vector3, velocity: Vector3): Mass {
    const b = body(id)
    return { id, gm: (b.gm ?? 0) * PER_DAY2, radius: b.radius, p: position.clone().add(this.centre.p), v: velocity.clone().multiplyScalar(SECONDS_PER_DAY).add(this.centre.v), a: new Vector3() }
  }

  /** Run to a time, forwards or backwards, and return how far it got. */
  advance(ut: number): number {
    for (let i = 0; i < MOST_STEPS && this.ut !== ut; i++) {
      let to = ut
      const hit = this.contact
      if (hit && (ut - hit.ut) * hit.direction < 0) {
        if (this.ut === hit.ut) this.separate(hit.sun)
        else to = hit.ut
      }
      const left = to - this.ut
      const h = Math.min(Math.abs(left), step(this.haste)) * Math.sign(left)
      this.haste = leap(this.masses, this.heavy, h)
      this.ut = h === left ? to : this.ut + h
      this.collide(h)
    }
    if (this.tide) {
      if (this.contact) this.tide.hours = (this.ut - this.contact.ut) * this.contact.direction * 24
      else this.tide.approach(this.centre, this.find('blackhole')!)
    }
    return this.ut
  }

  /** Anything that touches something heavier is swallowed, and its momentum with it. */
  private collide(h: number) {
    for (const big of this.heavy)
      for (const small of this.masses) {
        if (small === big || small.gm > big.gm || big.p.distanceToSquared(small.p) > (big.radius + small.radius) ** 2) continue
        if (big.id === 'blackhole' && small.id === 'sun') {
          // A shorter step on the way back can leave the two just touching as they separate.
          const towards = D.subVectors(big.p, small.p)
          if ((towards.dot(small.v) - towards.dot(big.v)) * h < 0) continue
          this.tide!.approach(small, big)
          // Retain the star's position and velocity relative to the hole, so the pair can be separated again.
          this.contact = { ut: this.ut, direction: Math.sign(h), sun: small }
          small.p.sub(big.p)
        }
        big.gm += small.gm
        big.v.addScaledVector(small.v.sub(big.v), small.gm / big.gm)
        this.masses.splice(this.masses.indexOf(small), 1)
        this.collisions.push({ lost: small.id, into: big.id })
        if (small === this.centre) this.centre = big
        return this.prepare()
      }
  }

  private separate(sun: Mass) {
    const hole = this.centre
    hole.v.addScaledVector(sun.v, -sun.gm / hole.gm)
    hole.gm -= sun.gm
    sun.p.add(hole.p)
    sun.v.add(hole.v)
    this.masses.unshift(sun)
    this.centre = sun
    this.contact = null
    this.tide!.hours = 0
    this.prepare()
  }

  /** Collisions since the last call. */
  takeCollisions(): Collision[] {
    return this.collisions.splice(0)
  }

  has(id: BodyId): boolean {
    return this.find(id) !== undefined
  }

  get centreId(): BodyId {
    return this.centre.id
  }

  /** Gravity of the body at the centre, km^3/s^2. */
  get centreGm() {
    return this.centre.gm / PER_DAY2
  }

  /** Relative to the centre, km. */
  position(id: BodyId, out: Vector3): boolean {
    const m = this.find(id)
    if (m) out.subVectors(m.p, this.centre.p)
    return m !== undefined
  }

  /** Relative to the centre, km/s. */
  velocity(id: BodyId, out: Vector3): Vector3 {
    const m = this.find(id)
    return m ? out.subVectors(m.v, this.centre.v).divideScalar(SECONDS_PER_DAY) : out.set(0, 0, 0)
  }

  /** Where a body thrown like this would go over the next `days`, relative to the centre (km). */
  predict(id: BodyId, position: Vector3, velocity: Vector3, days = Math.min(9000, Math.max(80, 440 * (position.length() / AU) ** 1.5))): Vector3[] {
    const copy = (m: Mass): Mass => ({ ...m, p: m.p.clone(), v: m.v.clone(), a: m.a.clone() })
    const thrown = this.guest(id, position, velocity)
    // A planet captured by a passing star can consume all the preview steps circling it, barely moving the star.
    // Keep the centre and significant pulls here. The actual throw still includes every body.
    let largestGuest = thrown.gm
    for (const m of this.heavy) if (body(m.id).kind === 'guest' && m.id !== id) largestGuest = Math.max(largestGuest, m.gm)
    const heavy = this.heavy.filter((m) => m.id !== id && (m === this.centre || m.gm >= largestGuest * 0.001)).map(copy)
    const centre = heavy.find((m) => m.id === this.centre.id)!
    const all = [...heavy, thrown]
    if (thrown.gm > 1e4 * PER_DAY2) heavy.push(thrown)
    let haste = accelerate(all, heavy)
    const path = [position.clone()]
    for (let t = 0, i = 0; t < days && i < 1400; i++) {
      const h = Math.min(step(haste), days - t)
      haste = leap(all, heavy, h)
      t += h
      path.push(thrown.p.clone().sub(centre.p))
      if (thrown.p.distanceTo(centre.p) < centre.radius) break
    }
    return path
  }
}

const D = new Vector3()

/** A planet with its moons moves as their common centre does. Earth alone also carries the Moon's monthly tug. */
function sharedVelocity(world: World, id: BodyId): Vector3 {
  const v = world.velocity(id), own = v.clone()
  for (const moon of moonsOf(id)) if (moon.gm) v.addScaledVector(world.velocity(moon.id).sub(own), moon.gm / (body(id).gm! + moon.gm))
  return v
}

/** Work out every pull, and return the shortest free-fall time among all pairs. */
function accelerate(masses: readonly Mass[], heavy: readonly Mass[]): number {
  let quickest = Infinity
  for (const m of masses) {
    m.a.set(0, 0, 0)
    for (const h of heavy) {
      if (h === m) continue
      D.subVectors(h.p, m.p)
      const r2 = D.lengthSq(), r3 = r2 * Math.sqrt(r2)
      m.a.addScaledVector(D, h.gm / r3)
      quickest = Math.min(quickest, r3 / (h.gm + m.gm))
    }
  }
  return Math.sqrt(quickest)
}

/** One kick-drift-kick step. It runs equally well backwards and keeps energy steady for thousands of orbits. */
function leap(masses: readonly Mass[], heavy: readonly Mass[], h: number): number {
  for (const m of masses) {
    m.v.addScaledVector(m.a, h / 2)
    m.p.addScaledVector(m.v, h)
  }
  const haste = accelerate(masses, heavy)
  for (const m of masses) m.v.addScaledVector(m.a, h / 2)
  return haste
}

/** Fifty steps in the time the closest pair would take to fall together, days. */
const step = (haste: number) => Math.max(0.02 * haste, 2e-5)
