import { Vector3 } from 'three'

const DEG = Math.PI / 180

/** Classical elements in the J2000 ecliptic. Angles in degrees, `n` in degrees per day, `a` negative when hyperbolic. */
export interface Elements {
  a: number
  e: number
  i: number
  /** longitude of the ascending node */
  om: number
  /** argument of periapsis */
  w: number
  /** mean anomaly at `epoch` */
  ma: number
  n: number
  /** days since J2000 */
  epoch: number
  /** long-period wobble of the mean anomaly: amplitude (deg), period (days), phase (deg) */
  lib?: readonly [number, number, number]
}

/** Ecliptic x, y, z (z north) to scene axes, where +Y is ecliptic north. */
export const eclipticToScene = (x: number, y: number, z: number, out = new Vector3()) => out.set(x, z, -y)

/** A two-body orbit in scene axes. Distances use whatever unit `a` is in. */
export class Orbit {
  private readonly b: number

  /** `p` points to periapsis and `q` 90 degrees ahead of it in the direction of motion, both of length 1. */
  private constructor(private readonly el: Pick<Elements, 'a' | 'e' | 'ma' | 'n' | 'epoch' | 'lib'>, private readonly p: Vector3, private readonly q: Vector3) {
    this.b = Math.abs(el.a) * Math.sqrt(Math.abs(1 - el.e * el.e))
  }

  static fromElements(el: Elements): Orbit {
    const [om, w, i] = [el.om * DEG, el.w * DEG, el.i * DEG]
    const [co, so, cw, sw, ci, si] = [Math.cos(om), Math.sin(om), Math.cos(w), Math.sin(w), Math.cos(i), Math.sin(i)]
    return new Orbit(el, eclipticToScene(co * cw - so * sw * ci, so * cw + co * sw * ci, sw * si), eclipticToScene(-co * sw - so * cw * ci, -so * sw + co * cw * ci, cw * si))
  }

  /** The orbit a body follows if nothing but its primary acts on it from now on. `r` in km, `v` in km/day, `gm` in km^3/day^2. */
  static fromState(r: Vector3, v: Vector3, gm: number, epoch: number): Orbit {
    const range = r.length()
    const h = r.clone().cross(v)
    const ecc = v.clone().cross(h).divideScalar(gm).addScaledVector(r, -1 / range)
    // At escape speed the semimajor axis is infinite. Draw the limiting open curve.
    const energy = 2 - range * v.lengthSq() / gm
    const a = range / (energy > 0 ? Math.max(energy, 1e-7) : Math.min(energy, -1e-7))
    // something falling straight down has e = 1 whether it is bound or not, so let the energy decide
    const radial = h.lengthSq() <= 1e-12 * range * gm
    const e = radial ? 1 : a > 0 ? Math.min(ecc.length(), 1 - 1e-7) : Math.max(ecc.length(), 1 + 1e-7)
    const p = ecc.lengthSq() > 1e-18 ? ecc.normalize() : r.clone().normalize()
    const q = radial ? new Vector3() : h.cross(p).normalize()
    // Radial ejecta have no transverse axis. Their radial velocity still fixes the
    // phase, including whether the material is falling back or moving away.
    const motion = r.dot(v) / Math.sqrt(gm * Math.abs(a))
    let ma: number
    if (a > 0) {
      const E = radial ? Math.atan2(motion, 1 - range / a)
        : Math.atan2(r.dot(q) / (a * Math.sqrt(1 - e * e)), r.dot(p) / a + e)
      ma = E - e * Math.sin(E)
    } else {
      const H = Math.asinh(motion / e)
      ma = e * Math.sinh(H) - H
    }
    return new Orbit({ a, e, ma: ma / DEG, n: Math.sqrt(gm / Math.abs(a) ** 3) / DEG, epoch }, p, q)
  }

  get closed() {
    return this.el.a > 0
  }

  /** Is the drawn curve still good to a fraction of a per cent? Phase along it may have changed. */
  samePath(other: Orbit): boolean {
    return Math.abs(other.el.a / this.el.a - 1) < 0.0002
      && Math.abs(other.el.e - this.el.e) < Math.abs(1 - this.el.e) * 0.0002
      && this.p.distanceToSquared(other.p) < 4e-8 && this.q.distanceToSquared(other.q) < 4e-8
  }

  /** Days per revolution. */
  get period() {
    return this.closed ? 360 / this.el.n : Infinity
  }

  /** Days after the epoch of a state vector until it next crosses this radius going in. */
  inwardCrossing(radius: number) {
    const { a, e, ma, n } = this.el
    if (!e || radius < a * (1 - e) || (this.closed && radius > a * (1 + e))) return Infinity
    const x = (1 - radius / a) / e
    const E = this.closed ? -Math.acos(Math.max(-1, Math.min(1, x))) : -Math.acosh(Math.max(1, x))
    const mean = this.closed ? E - e * Math.sin(E) : e * Math.sinh(E) - E
    const days = (mean / DEG - ma) / n
    if (!this.closed) return days < 0 ? Infinity : days
    return ((days % this.period) + this.period) % this.period
  }

  /** Eccentric (or hyperbolic) anomaly at time `t`, radians. */
  anomaly(t: number): number {
    const { e, ma, n, epoch, lib } = this.el
    let M = (ma + n * (t - epoch)) * DEG
    if (lib) M += lib[0] * DEG * Math.sin((2 * Math.PI * (t - epoch)) / lib[1] + lib[2] * DEG)
    return this.closed ? solveElliptic(M, e) : solveHyperbolic(M, e)
  }

  /** Anomaly at which the orbit is `r` from its focus on the way out, or the far end if it never gets there. */
  anomalyAt(r: number): number {
    const { a, e } = this.el
    if (this.closed) return Math.acos(Math.min(1, Math.max(-1, (1 - r / a) / e)))
    return Math.acosh(Math.max(1.0001, (1 - r / a) / e))
  }

  /** Point on the orbit at eccentric (or hyperbolic) anomaly `E`. */
  pointAt(E: number, out = new Vector3()): Vector3 {
    const { a, e } = this.el
    const x = this.closed ? a * (Math.cos(E) - e) : a * (Math.cosh(E) - e)
    const y = this.closed ? this.b * Math.sin(E) : this.b * Math.sinh(E)
    return out.copy(this.p).multiplyScalar(x).addScaledVector(this.q, y)
  }

  position(t: number, out = new Vector3()): Vector3 {
    return this.pointAt(this.anomaly(t), out)
  }

  /** Derivative of position for an osculating conic, in the same time units as fromState. */
  velocity(t: number, out = new Vector3()): Vector3 {
    const E = this.anomaly(t), { a, e, n } = this.el
    const c = this.closed ? Math.cos(E) : Math.cosh(E)
    const s = this.closed ? -Math.sin(E) : Math.sinh(E)
    const rate = n * DEG / (this.closed ? 1 - e * c : e * c - 1)
    return out.copy(this.p).multiplyScalar(a * s * rate).addScaledVector(this.q, this.b * c * rate)
  }

  /** Unit angular momentum vector. */
  get normal(): Vector3 {
    return this.p.clone().cross(this.q)
  }
}

function solveElliptic(M: number, e: number): number {
  M = M % (2 * Math.PI)
  if (M > Math.PI) M -= 2 * Math.PI
  else if (M < -Math.PI) M += 2 * Math.PI
  let E = e < 0.8 ? M + e * Math.sin(M) : Math.PI * Math.sign(M || 1)
  for (let k = 0; k < 40; k++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E))
    E -= d
    if (Math.abs(d) < 1e-12) break
  }
  return E
}

function solveHyperbolic(M: number, e: number): number {
  if (M === 0) return 0
  // For e close to one, starting near zero can make the first Newton step overflow.
  // sinh(H) >= H + H³/6 for H >= 0 gives a safe upper bound near periapsis.
  let H = e < 1.5 && Math.abs(M) < 1 ? Math.cbrt(6 * M / e) : Math.asinh(M / e)
  for (let k = 0; k < 40; k++) {
    const d = (e * Math.sinh(H) - H - M) / (e * Math.cosh(H) - 1)
    H -= d
    if (Math.abs(d) < 1e-12) break
  }
  return H
}
