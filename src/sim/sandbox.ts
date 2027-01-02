import { MakeTime } from 'astronomy-engine'
import { MathUtils, Quaternion, Vector3 } from 'three'
import { ADDITIONS, BODIES, FRAGMENTS, body, type Body, type BodyId } from '../data/bodies.ts'
import { SECONDS_PER_DAY, World } from './world.ts'
import { EARLIEST, LATEST } from './clock.ts'
import { horizon, isHole, type Change } from './experiment.ts'
import { integrate, tidalLoad, type Particle, type Progress } from './gravity.ts'
import { equilibrium, initialTemperature, radiation, reservoir, starTemperature } from './thermal.ts'
import { BLACKOUT_GIANT, transmission } from './shadow.ts'
import { adjustEnvironment, climateTransition, environmentFor } from './environment.ts'
import { impact } from './impact.ts'
import { aftermath } from './aftermath.ts'
import { binding, feed, particle, split, stream, STREAM_LIMIT, type Mass, type Stream } from './debris.ts'
import { diskAt, type AccretionState, type Disk } from './accretion.ts'
import { canHostRing, formRing, releaseFromRing, ringAt, ringShade, type DebrisRing, type RingEvent } from './rings.ts'
import { Recording, intervention, type Event, type Frame, type Layout } from './history.ts'
import type { Request, Result } from './gravity.worker.ts'
import { captureWind, END, massive, PEAK, phase, stellarState, trackFor } from './stellar.ts'
import { collapse, flashFlux, recoil, shellCentre, shockWorld } from './supernova.ts'
import type { Gravity } from './relativity.ts'
import { embryos, type Formation } from './formation.ts'
import { balance, changeSince, planetSystems, type Balance } from './long-orbits.ts'
import { closeBinary, type Binary } from './overflow.ts'
import { intercept, preview } from './trajectory.ts'

function climateEvent(events: Event[], before: Body, after: Body, loss = 0) {
  if (loss >= 0.01) events.push({ kind: 'climate', focus: after.id,
    text: `${after.name} · impact stripped ${+(100 * loss).toPrecision(3)}% of the atmosphere` })
  const transition = climateTransition(before, after)
  if (transition) events.push({ kind: 'climate', focus: after.id, text: `${after.name} · ${transition}` })
}

export interface Collision {
  lost: BodyId
  alsoLost?: BodyId
  into: BodyId
  fragments?: BodyId[]
  message?: string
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
    const tide = (hole.gm / Math.max(1e-10, sun.gm)) * (sun.radius / Math.max(1e-6, r)) ** 3
    this.pull = Math.max(0, Math.min(1, (tide - 0.03) * 1.1 / (tide + 0.94)))
    this.pole.subVectors(sun.v, hole.v).crossVectors(this.radial, this.pole)
    this.spin = Math.min(1, this.pole.length() / Math.sqrt(hole.gm * sun.radius))
    if (r) this.radial.normalize()
    else this.radial.set(1, 0, 0)
    // A radial drop has no orbital plane. Use the star's rotation for the little swirl that remains.
    if (this.spin < 0.002) {
      this.pole.copy(this.north).projectOnPlane(this.radial)
      if (this.pole.lengthSq() < 1e-8) this.pole.set(1, 0, 0).projectOnPlane(this.radial)
    }
    this.pole.normalize()
  }
}

/** The centre is a drawing reference only. The Sun participates in every kick and drift. */
export class Sandbox {
  private model: Gravity = 'Newtonian'
  get gravity() { return this.model }

  private readonly masses: Mass[] = []
  stars: readonly Mass[] = []
  binary?: Binary<Mass>
  blasts: readonly Mass[] = []
  revision = 0
  private centre: Mass
  private readonly collisions: Collision[] = []
  streams: Stream[] = []
  disks: Disk[] = []
  rings: DebrisRing[] = []
  readonly accretion: AccretionState[] = []
  readonly stretch = new Map<BodyId, { host: BodyId; pull: number }>()
  tide: SolarTide | null = null
  holeId: BodyId | null = null
  private readonly solarNorth = new Vector3(0, 1, 0)
  private contact: { ut: number; direction: number; sun?: Mass; hole?: Mass; previous?: Disk[] } | null = null
  private readonly spin = new Map<BodyId, number>()
  private readonly bound = new Set<BodyId>()
  recording: Recording | null = null
  private layout?: Layout
  /** Changes when the independent belt simulation needs to be reseeded. */
  seekCount = 0

  private worker: Worker | null = null
  private pending: { to: number; offset: number; ready?: Result } | null = null
  private sequence = 0
  /** Real seconds not yet consumed by the gravity solver, including a pending worker job. */
  private aging = 0
  private failed = false

  private ut: number
  formation?: Formation
  bombardment?: number[]
  baseline?: Balance
  constructor(world: World, { formation, planets, system }: { formation?: Formation; planets?: number; system?: Mass[] } = {}) {
    this.ut = world.ut
    this.formation = formation
    this.solarNorth.applyQuaternion(world.get('sun').spin)
    // The picture can lag at high speed. Start every body at the same physical instant.
    const exact = world.states.some((s) => s.lag) ? new World() : world
    if (exact !== world) {
      exact.climb = world.climb
      exact.update(this.ut, true)
    }
    if (system) {
      this.masses.push(...system)
      for (const { id } of system) this.spin.set(id, this.ut)
    } else if (planets) {
      this.masses.push(...planetSystems(exact, planets))
      this.model = 'Fine Newtonian'
      this.baseline = balance(this.masses, this.ut)
    } else for (const b of BODIES) {
      const state = exact.get(b.id)
      if (!state.exists || formation && b.id !== 'sun') continue
      const mined = b.id === 'mercury' && world.climb?.mercury(this.ut)
      this.masses.push({ ...(mined || b), gm: (mined || b).gm ?? 0, p: state.position.clone(), v: exact.velocity(b.id) })
    }
    if (formation) for (const m of embryos(formation)) {
      this.masses.push(m)
      this.spin.set(m.id, this.ut)
    }
    this.centre = this.find('sun')!
    this.temperatures()
    this.refresh()
  }

  /** Seed new worlds and pre-thermal recordings from the catalogue or their local flux. */
  private temperatures() {
    this.updateDisks()
    this.stars = this.masses.filter((m) => starTemperature(m) != null)
    this.blasts = this.masses.filter((m) => m.blast)
    for (const m of this.masses) {
      m.environment = environmentFor(m)
      if (m.temperature != null) continue
      const start = initialTemperature(m)
      if (start != null) { m.temperature = start; continue }
      const surface = reservoir(m)
      if (surface) m.temperature = equilibrium(surface, this.flux(m))
    }
  }

  private flux(m: Mass) {
    return this.irradiance(m.p, m)
  }

  /** W/m² at an inertial point, including delayed flashes and accreting gas. */
  irradiance(at: Vector3, surface?: Mass) {
    let flux = 0
    const ring = surface && this.ringAt(surface.id)
    const light = (p: Vector3) => ring ? 1 - ringShade(ring, surface!.radius, p.x - at.x, p.y - at.y, p.z - at.z) : 1
    for (const star of this.stars) {
      const visible = surface?.id === 'earth' ? transmission(surface, star, this.masses) : 1
      flux += visible * light(star.p) * radiation(star.radius, starTemperature(star)!) / Math.max(star.radius ** 2, star.p.distanceToSquared(at))
    }
    for (const source of this.blasts) {
      const p = shellCentre(source.blast!, this.ut) ?? source.p
      flux += light(p) * flashFlux(source.blast!, this.ut, p.distanceToSquared(at))
    }
    for (const d of this.accretion) {
      const p = this.find(d.disk.host)!.p
      flux += light(p) * d.power / Math.max(d.inner ** 2, p.distanceToSquared(at))
    }
    return flux
  }

  climate(id: BodyId) {
    const m = this.find(id)
    if (!m || m.temperature == null) return
    const surface = reservoir(m)
    if (!surface) return
    const flux = this.flux(m), target = equilibrium(surface, flux)
    const difference = target - m.temperature
    return { kelvin: m.temperature, target, flux, trend: Math.abs(difference) < 0.1 ? 'Stable' : difference > 0 ? 'Heating' : 'Cooling' }
  }

  private particles(seconds: number) {
    return this.masses.map((m) => {
      const b = particle(m, m.p, m.v), source = starTemperature(m), surface = reservoir(m)
      b.id = m.id
      // Even the slowest blackout crossing lasts less than a day. Don't fill long recordings with repeated contacts.
      if (m.template === 'jupiter' && m.name === BLACKOUT_GIANT && this.recording && Math.abs(this.ut - this.recording.start) < 1)
        b.recordTransit = true
      if (source != null) b.power = radiation(m.radius, source)
      if (m.blast) b.flash = { source: m.blast, ut: this.ut }
      if (source != null && (this.aging || this.stars.length > 1) && seconds) {
        const track = trackFor(m)
        if (track) b.star = { track: { ...track }, pace: track.rate * this.aging / Math.abs(seconds) }
      }
      if (b.hole) {
        const d = this.accreting(m.id)
        if (d) {
          b.power = d.power
          b.disk = { source: d.disk, ut: this.ut }
        }
      }
      if (surface) b.heat = { ...surface, kelvin: m.temperature!, environment: m.environment, template: m.template ?? m.id }
      const ring = this.rings.find((r) => r.host === m.id)
      if (ring) b.ring = { source: ring, ut: this.ut }
      return b
    })
  }

  private acceptProperties(bodies: Particle[], seconds: number) {
    let consumed = 0
    const events: Event[] = []
    bodies.forEach(({ heat, ring, radius, star }, i) => {
      if (heat) {
        const m = this.masses[i]!
        if (heat.environment && this.recording) climateEvent(events, m, { ...m, temperature: heat.kelvin, environment: heat.environment })
        m.temperature = heat.kelvin
        m.environment = heat.environment
      }
      if (ring) this.masses[i]!.radius = radius
      if (star && (star.pace || star.donor || star.track.exchange !== this.masses[i]!.stellar?.exchange)) {
        const m = this.masses[i]!
        if (star.pace) consumed = Math.abs(seconds) * star.pace / m.stellar!.rate
        if (!m.stellar || (star.donor && !m.stellar.wind) || !!m.stellar.exchange !== !!star.track.exchange) {
          this.layout = undefined
          this.revision++
        }
        if (star.donor && !m.stellar?.wind) events.push(this.windEvent(m, this.find(star.donor)!))
        m.stellar = star.track
        Object.assign(m, stellarState(star.track))
      }
    })
    this.aging = Math.max(0, this.aging - consumed)
    return events
  }

  private windEvent(receiver: Mass, donor: Mass): Event {
    return { kind: 'orbit', focus: receiver.id, text: `${receiver.name} began capturing stellar wind from ${donor.name}` }
  }

  find(id: BodyId) {
    return this.masses.find((m) => m.id === id)
  }

  get drift() {
    if (!this.baseline) return
    const r = this.recording
    if (r && !r.live && r.frames[r.cursor]!.ut !== this.ut) return
    return changeSince(this.baseline, balance(this.masses, this.ut))
  }

  /** Count the resolved disk bodies, including fragments and later interventions. */
  get growth() {
    if (!this.formation) return
    let count = 0, gm = 0, largest: Mass | undefined
    for (const m of this.masses) {
      if (!m.gm || isHole(m) || starTemperature(m) != null) continue
      count++
      gm += m.gm
      if (!largest || m.gm > largest.gm) largest = m
    }
    return { count, gm, largest }
  }

  record() {
    return this.recording = new Recording([this.snapshot()])
  }

  snapshot(events: Event[] = []): Frame {
    if (!this.layout) {
      const disk = this.contact && this.tide ? {
        ut: this.contact.ut, direction: this.contact.direction, radial: this.tide.radial.toArray(),
        pole: this.tide.pole.toArray(), spin: this.tide.spin, pull: this.tide.pull,
      } : undefined
      this.layout = {
        gravity: this.model, formation: this.formation, bombardment: this.bombardment, baseline: this.baseline,
        bodies: this.masses.map(({ p, v, environment, ...b }) => b), centre: this.centreId, north: this.solarNorth.toArray(),
        spin: this.masses.map((m) => this.spin.get(m.id) ?? null), disk,
        streams: this.streams, disks: this.disks, rings: this.rings,
      }
    }
    const state = new Array<number>(6 * (this.masses.length + 1))
    this.centre.p.toArray(state, 0)
    this.centre.v.toArray(state, 3)
    this.masses.forEach(({ p, v }, i) => { p.toArray(state, 6 * i + 6); v.toArray(state, 6 * i + 9) })
    const ringRadii = this.rings.length ? this.rings.map((r) => this.find(r.host)!.radius) : undefined
    const tracks = this.stars.flatMap((m) => m.stellar ? [m.stellar] : [])
    const ages = tracks.length ? tracks.map((t) => t.age) : undefined
    const winds = tracks.some((t) => t.wind) ? tracks.map((t) => t.wind ?? 0) : undefined
    const exchanges = tracks.some((t) => t.exchange != null) ? tracks.map((t) => t.exchange ?? 0) : undefined
    const environments: NonNullable<Frame['environments']> = {}
    for (const m of this.masses) if (m.environment) environments[m.id] = m.environment
    return { ut: this.ut, layout: this.layout, state, ringRadii, ages, winds, exchanges, environments, temperatures: this.masses.map((m) => m.temperature ?? null), events }
  }

  restore(frame: Frame, seek = true) {
    this.pending = null
    this.aging = 0
    this.bound.clear()
    this.collisions.length = 0
    if (seek) this.seekCount++
    const { layout, state } = frame
    this.ut = frame.ut
    if (this.layout !== layout) {
      this.revision++
      this.layout = layout
      this.model = layout.gravity ?? 'Newtonian'
      this.formation = layout.formation
      this.bombardment = layout.bombardment
      this.baseline = layout.baseline
      this.streams = layout.streams ?? []
      this.disks = layout.disks ?? []
      this.rings = layout.rings ?? []
      this.solarNorth.fromArray(layout.north)
      this.masses.length = 0
      this.spin.clear()
      layout.bodies.forEach((b, i) => {
        this.masses.push({ ...b, gm: b.gm ?? 0, p: new Vector3(), v: new Vector3() })
        if (layout.spin[i] != null) this.spin.set(b.id, layout.spin[i]!)
      })
      this.centre = this.find(layout.centre) ?? { ...body('sun'), gm: 0, p: new Vector3(), v: new Vector3() }
      this.contact = layout.disk ?? null
      this.tide = null
      if (layout.disk) {
        this.holeId = layout.centre
        this.tide = new SolarTide(this.solarNorth)
        this.tide.radial.fromArray(layout.disk.radial)
        this.tide.pole.fromArray(layout.disk.pole)
        this.tide.spin = layout.disk.spin
        this.tide.pull = layout.disk.pull
      }
    }
    this.centre.p.fromArray(state)
    this.centre.v.fromArray(state, 3)
    let age = 0
    this.masses.forEach((m, i) => {
      m.p.fromArray(state, 6 * i + 6)
      m.v.fromArray(state, 6 * i + 9)
      m.temperature = frame.temperatures?.[i] ?? layout.bodies[i]!.temperature
      m.environment = frame.environments?.[m.id]
      if (m.stellar && frame.ages) {
        m.stellar = { ...layout.bodies[i]!.stellar!, age: frame.ages[age]! }
        if (frame.winds) m.stellar.wind = frame.winds[age]
        if (frame.exchanges) m.stellar.exchange = frame.exchanges[age]
        age++
        if (m.stellar.age >= (massive(m.stellar) ? PEAK : END)) m.stellar.rate = 0
        Object.assign(m, stellarState(m.stellar))
      }
    })
    frame.ringRadii?.forEach((radius, i) => { this.find(this.rings[i]!.host)!.radius = radius })
    this.temperatures()
    this.refresh()
  }

  private sample(events: Event[] = [], boundary = false) {
    if (this.recording) this.recording.append(this.snapshot(events), boundary)
  }

  /** Position and velocity for interventions are relative to the current reference. */
  private guest(b: Body, position: Vector3, velocity: Vector3): Mass {
    return { ...b, gm: b.gm ?? 0, p: position.clone().add(this.centre.p), v: velocity.clone().add(this.centre.v) }
  }

  add(id: BodyId, at: Vector3, velocity: Vector3) {
    this.change({ kind: 'add', object: body(id), at, velocity })
  }

  change(action: Change) {
    const name = action.kind === 'add' ? action.object.name : action.kind === 'gravity' ? '' : this.find(action.id)!.name
    if (this.recording && !this.recording.live) this.recording.branch(this.snapshot())
    this.pending = null
    this.aging = 0
    const extra: Event[] = []
    if (action.kind === 'gravity') this.model = action.model
    else if (action.kind === 'add') {
      if (this.has(action.object.id)) throw new Error('Already in this experiment')
      const m = this.guest(action.object, action.at, action.velocity)
      this.masses.push(m)
      this.spin.set(m.id, this.ut)
    } else {
      const m = this.find(action.id)
      if (!m) throw new Error('That object is gone')
      switch (action.kind) {
        case 'supernova':
          this.explode(m, extra, action.kick)
          break
        case 'evolve': {
          const track = trackFor(m)
          if (!track) throw new Error('This object has no stellar evolution track')
          const limit = massive(track) ? PEAK : END
          const previous = m.gm
          const age = Math.max(track.age, Math.min(limit, action.age ?? track.age))
          const rate = age >= limit ? 0 : action.rate ?? track.rate
          if (track.age < PEAK && age > PEAK) {
            m.stellar = { ...track, age: PEAK }
            Object.assign(m, stellarState(m.stellar))
            this.engulf(m, extra)
          }
          m.stellar = { ...(m.stellar ?? track), age, rate }
          Object.assign(m, stellarState(m.stellar))
          this.engulf(m, extra)
          const lost = previous - m.gm + m.stellar.gained - track.gained
          if (lost > 0) {
            const companions = new Map(this.stars.map((s) => [s, trackFor(s)]))
            const wind = captureWind(m, this.stars.filter((s) => companions.get(s) && this.has(s.id)), lost)
            if (wind) {
              const { receiver, gm } = wind, companion = companions.get(receiver)!
              if (!companion.wind) extra.push(this.windEvent(receiver, m))
              receiver.stellar = { ...companion, wind: (companion.wind ?? 0) + gm }
            }
          }
          break
        }
        case 'collapse':
          this.centre = { ...action.object, system: m.system, gm: m.gm, p: m.p, v: m.v }
          this.masses[this.masses.indexOf(m)] = this.centre
          break
        case 'edit': {
          const before = { ...m }
          if (m.stellar && (m.gm !== action.values.gm || m.radius !== action.values.radius || action.values.temperature != null)) m.stellar = undefined
          if (isHole(m) && m.gm !== action.values.gm) this.disks = this.disks.filter((d) => d.host !== m.id)
          if (m.gm !== action.values.gm) this.rings = this.rings.filter((r) => r.host !== m.id)
          const tiltChanged = 'tilt' in action.values && action.values.tilt !== m.tilt
          if (tiltChanged) m.spinAxis = undefined
          if (tiltChanged || 'day' in action.values && action.values.day !== m.day) this.spin.set(m.id, this.ut)
          m.environment = action.values.environment ?? adjustEnvironment(m, action.values)
          Object.assign(m, action.values, { gm: action.values.gm ?? 0 })
          climateEvent(extra, before, m)
          break
        }
        case 'push': m.v.add(action.delta); break
        case 'move':
          // Move a system in one intervention, without recording spurious escapes and recaptures.
          if (action.withMoons) for (const moon of this.masses) {
            if (moon.parent !== m.id) continue
            moon.p.sub(m.p).add(this.centre.p).add(action.at)
            if (action.velocity) moon.v.sub(m.v).add(this.centre.v).add(action.velocity)
          }
          m.p.addVectors(this.centre.p, action.at)
          if (action.velocity) m.v.addVectors(this.centre.v, action.velocity)
          break
        case 'remove':
          this.bound.delete(m.id)
          this.masses.splice(this.masses.indexOf(m), 1)
          if (m === this.centre) {
            // With no central body keep coasting in its last inertial frame.
            this.centre = { ...body('sun'), system: m.system, gm: 0, p: m.p.clone(), v: m.v.clone() }
          }
          break
      }
    }
    if ((action.kind === 'remove' || action.kind === 'edit') && action.id === this.holeId) this.contact = null
    const events = action.kind === 'supernova' ? extra : [intervention(action, name, this.centreId), ...extra]
    this.prepare(events)
    this.sample(events, true)
  }

  private prepare(events?: Event[]) {
    this.streams = this.streams.filter((s) => this.has(s.host))
    this.disks = this.disks.filter((d) => this.has(d.host))
    this.rings = this.rings.filter((r) => {
      const host = this.find(r.host)
      return host && canHostRing(host) && host.gm > r.gm && r.radius > 1.003 * host.radius
    }).map((r) => r.disturbedBy ? { ...r, disturbedBy: r.disturbedBy.filter((id) => this.has(id)) } : r)
    this.temperatures()
    this.layout = undefined
    this.revision++
    this.refresh(events)
  }

  /** A bound companion within its local sphere of influence is a useful
   * origin for the path and label. It has no influence on the integration itself. */
  private refresh(events?: Event[]) {
    const c = this.centre
    this.binary = this.stars.length > 1 ? closeBinary(this.stars.filter(trackFor)) : undefined
    if (this.contact && this.tide) this.tide.hours = (this.ut - this.contact.ut) * this.contact.direction * 24
    else {
      // Only one disruption can be drawn. Follow the strongest tide as visitors pass.
      let hole: Mass | undefined, strongest = 0
      if (this.has('sun')) for (const m of this.masses) {
        if (!isHole(m)) continue
        const tide = m.gm / m.p.distanceTo(c.p) ** 3
        if (tide > strongest) { strongest = tide; hole = m }
      }
      this.holeId = hole?.id ?? null
      if (hole) {
        this.tide ??= new SolarTide(this.solarNorth)
        this.tide.hours = 0
        this.tide.approach(c, hole)
      } else this.tide = null
    }
    const hosts = this.masses.flatMap((h, index) => h === c || !h.gm ? [] : [{
      h, index, hill2: c.gm ? h.p.distanceToSquared(c.p) * (h.gm / (3 * c.gm)) ** (2 / 3) : (1000 * h.radius) ** 2,
    }])
    this.stretch.clear()
    for (const [i, m] of this.masses.entries()) {
      const resistance = binding(m)
      if (resistance && m.remnant !== 'fragment') {
        const star = starTemperature(m) != null
        let strongest = 0.05
        for (const h of this.masses) {
          if (h.gm <= m.gm && !(star && isHole(h))) continue
          const r = m.p.distanceTo(h.p)
          if (!r || 2 * h.gm < strongest * resistance * r ** 3) continue
          const load = tidalLoad(h.gm, resistance, r, m.v.distanceToSquared(h.v))
          if (load <= strongest) continue
          strongest = load
          this.stretch.set(m.id, { host: h.id, pull: Math.min(1, (load - 0.05) / 2.15) })
        }
      }
      const previous = m.parent
      m.parent = undefined
      if (m === c) { this.bound.delete(m.id); continue }
      let best = 0
      for (const { h, index, hill2 } of hosts) {
        // For equal-mass binaries use the first member as the reference, never both.
        if (h.gm < m.gm || (h.gm === m.gm && index >= i)) continue
        const r2 = h.p.distanceToSquared(m.p)
        if (r2 >= hill2) continue
        const pull = h.gm / r2
        if (pull > best && m.v.distanceToSquared(h.v) * Math.sqrt(r2) < 2 * (h.gm + m.gm)) {
          best = pull
          m.parent = h.id
        }
      }
      // Changing a reference frame must not freeze the rest of the system
      // during replay or sever every other world's trail.
      if (m.parent !== previous && events && this.layout) {
        this.sample([], true)
        this.layout = undefined
      }
      if (events && m.parent !== previous && m.kind !== 'craft') {
        const host = this.find((m.parent ?? previous)!)
        if (host) events.push({ kind: 'orbit', focus: m.id, outcome: m.parent ? 'capture' : 'escape', text: m.parent ? `${m.name} captured by ${host.name}` : `${m.name} escaped ${host.name}` })
      }
      const bound = !m.parent && c.gm && m.v.distanceToSquared(c.v) * m.p.distanceTo(c.p) < 2 * (m.gm + c.gm)
      if (events && c.gm && !m.parent && !bound && this.bound.has(m.id) && m.kind !== 'craft')
        events.push({ kind: 'orbit', focus: m.id, outcome: 'escape', text: `${m.name} is on an escape path from ${c.name}` })
      if (bound) this.bound.add(m.id)
      else this.bound.delete(m.id)
    }
  }

  dispose() {
    this.worker?.terminate()
    this.worker = this.pending = null
  }

  /** At fast forward, keep one bounded job in flight. Edits, pauses and reversals
   * invalidate it, so a late reply cannot overwrite a user's intervention. */
  tick(ut: number, elapsed = 0, stopAt?: number): number {
    const delta = ut - this.ut
    if (delta && this.recording) {
      const frame = this.recording.playback(ut)
      if (frame) { this.restore(frame, false); return this.ut }
    }
    // Sample a jump in simulation time, independent of how fast the screen refreshes.
    // A six-hour jump can contain several orbits of a newly accelerated moon.
    const spacing = stopAt != null && this.recording ? Math.max(1 / SECONDS_PER_DAY, Math.min(3, Math.abs(stopAt - this.recording.start) / 160)) : Infinity
    if (this.failed || Math.abs(delta) < 0.01 || spacing < 0.1) return this.advance(ut, 2, elapsed, spacing)
    if (this.stars.some((b) => b.stellar?.rate)) this.aging += elapsed
    let offset = delta
    const job = this.pending
    if (job && (job.to - this.ut) * delta > 0) {
      if (!job.ready) {
        job.offset = Math.sign(delta) * Math.min(Math.abs(job.offset + delta), 3 * Math.abs(delta))
        return this.ut
      }
      const { bodies } = job.ready
      this.masses.forEach(({ p, v }, i) => {
        p.copy(bodies[i]!.p)
        v.copy(bodies[i]!.v)
      })
      this.accept(job.ready, job.to, this.acceptProperties(bodies, job.ready.seconds), stopAt != null)
      if (!this.recording) this.refresh()
      if (stopAt != null && job.ready.hit) {
        this.pending = null
        return this.ut
      }
      offset += job.offset
    }
    // While finding an event the worker may have accumulated several frames of time.
    const low = delta < 0 ? Math.max(stopAt ?? EARLIEST, this.ut - spacing) : EARLIEST
    const high = delta > 0 ? Math.min(stopAt ?? LATEST, this.ut + spacing) : LATEST
    const to = this.destination(MathUtils.clamp(this.ut + offset, low, high))
    if (to === this.ut) { this.pending = null; return this.ut }
    if (!this.worker) {
      this.worker = new Worker(new URL('./gravity.worker.ts', import.meta.url), { type: 'module' })
      this.worker.onmessage = ({ data }: MessageEvent<Result>) => {
        if (this.pending && data.sequence === this.sequence) this.pending.ready = data
      }
      this.worker.onerror = () => {
        this.dispose()
        this.failed = true
      }
    }
    this.pending = { to, offset: 0 }
    const bodies = this.particles((to - this.ut) * SECONDS_PER_DAY)
    this.worker.postMessage({ bodies, gravity: this.model, seconds: (to - this.ut) * SECONDS_PER_DAY, sequence: ++this.sequence } satisfies Request)
    return this.ut
  }

  /** Run to a date or until a close encounter consumes the available time slice. */
  advance(ut: number, budget = Infinity, elapsed = 0, spacing = Infinity): number {
    this.pending = null
    if (ut === this.ut) return ut
    if (this.stars.some((b) => b.stellar?.rate)) this.aging += elapsed
    const end = performance.now() + budget
    while (this.ut !== ut) {
      const to = this.destination(MathUtils.clamp(ut, this.ut - spacing, this.ut + spacing))
      const bodies = this.particles((to - this.ut) * SECONDS_PER_DAY)
      const result = integrate(bodies, (to - this.ut) * SECONDS_PER_DAY, end - performance.now(), this.model)
      this.accept(result, to, this.acceptProperties(bodies, result.seconds), spacing !== Infinity)
      // Give a search the exact contact sample before any secondary impacts.
      if (spacing !== Infinity && result.hit) break
      if (performance.now() >= end || (!result.hit && !result.tide && !result.seconds)) break
    }
    if (!this.recording) this.refresh()
    return this.ut
  }

  private destination(ut: number) {
    const hit = this.contact
    if (hit && !this.recording && (ut - hit.ut) * hit.direction < 0) {
      if (this.ut !== hit.ut) return hit.ut
      this.separate(hit)
    }
    return ut
  }

  private accept({ seconds, hit, approach, tide, ring, stages, shocks, overflow, eclipse }: Progress, to: number, events: Event[], keep = false) {
    const direction = Math.sign(to - this.ut)
    if (!this.has(this.centre.id)) this.centre.p.addScaledVector(this.centre.v, seconds)
    this.ut = seconds === (to - this.ut) * SECONDS_PER_DAY ? to : this.ut + seconds / SECONDS_PER_DAY
    if (this.disks.length) this.updateDisks()
    if (this.recording && seconds) {
      if (eclipse && eclipse !== 'sample') {
        const text = eclipse === 'total' ? 'Earth’s entire dayside in shadow'
          : eclipse === 'partial' ? 'Partial eclipse on Earth' : 'Sunlight restored on Earth'
        events.push({ kind: 'climate', focus: 'earth', text })
      }
      if (overflow) {
        const donor = this.masses[overflow[0]]!, receiver = this.masses[overflow[1]]!
        events.push({ kind: 'orbit', focus: donor.id, text: `Roche lobe overflow · ${donor.name} → ${receiver.name}` })
      }
      for (const index of stages ?? []) {
        const m = this.masses[index]!
        events.push({ kind: 'orbit', focus: m.id, text: `${m.name} · ${phase(m.stellar!)}` })
      }
      if (approach) {
        const m = this.masses[approach[0]]!, h = this.masses[approach[1]]!
        const text = approach[2] ? `${m.name} passed ${h.name} at ${Math.round(m.p.distanceTo(h.p)).toLocaleString('en')} km`
          : `${m.name} crossed the tidal limit of ${h.name}`
        events.push({ kind: 'tide', focus: m.id, text })
      }
      this.refresh(events)
      this.sample(events, keep || !!hit || !!tide || !!ring || !!stages || !!shocks || !!eclipse)
    }
    if (shocks) {
      const arrivals: Event[] = []
      for (const [source, target] of shocks) {
        const star = this.masses[source]!, world = this.masses[target]!, blast = star.blast!
        star.blast = { ...blast, reached: [...(blast.reached ?? []), world.id] }
        const before = { ...world }
        const { dv, rise, loss } = shockWorld(star, world, direction, this.ut)
        const air = loss ? ` · ${+(100 * loss).toPrecision(3)}% air stripped` : ''
        arrivals.push({ kind: 'impact', focus: world.id,
          text: `Supernova ejecta reached ${world.name} · Δv ${+(1000 * dv).toPrecision(3)} m/s · +${+rise.toPrecision(3)} K${air}` })
        climateEvent(arrivals, before, world)
      }
      this.prepare(arrivals)
      this.sample(arrivals, true)
    }
    if (stages) {
      const events: Event[] = []
      for (const i of stages) {
        const m = this.masses[i]!
        if (m.stellar && massive(m.stellar) && m.stellar.age >= PEAK) this.explode(m, events)
      }
      if (events.length) {
        this.prepare(events)
        this.sample(events, true)
      }
    }
    if (ring) return this.disturbRing(ring)
    if (tide) {
      const [i, j, response] = tide
      const m = this.masses[i]!, host = this.masses[j]!
      const stellar = isHole(host) && starTemperature(m) != null && m.gm > 0
      if (stellar && response === 'strip') {
        // A grazing pass can return a luminous core. Transfer only the stripped envelope.
        const gas = { ...m, gm: 0.18 * m.gm }
        m.gm -= gas.gm
        m.radius *= Math.cbrt(0.82)
        m.remnant = 'core'
        m.stellar = undefined
        this.capture(host, gas, direction)
        this.prepare()
        this.sample([{ kind: 'tide', focus: m.id, text: `${host.name} stripped 18% of ${m.name} into its disk` }], true)
        return
      }
      if (response !== 'feed' && !stellar) {
        this.disrupt(m, host, direction, response === 'break')
        return
      }
      hit = [i, j]
    }
    if (!hit) return
    let big = this.masses[hit[0]]!, small = this.masses[hit[1]]!
    // On a tie keep the original world when it collides with its duplicate.
    if (isHole(small) !== isHole(big) ? isHole(small) : small.gm > big.gm || (small.gm === big.gm && small.radius >= big.radius))
      [big, small] = [small, big]
    const orientation = (m: Mass) => {
      const spin = new Quaternion()
      World.orient({ body: m, position: m.p, spin }, MakeTime(this.ut), this.spin.get(m.id), m.parent && this.find(m.parent)?.p)
      return spin
    }
    const result = impact(big, small, this.masses, this.ut, direction, m => new Vector3(0, 1, 0).applyQuaternion(orientation(m)),
      this.rings)
    if (result) {
      const { parts, text, plume, loss, graze } = result
      const first = parts[0]!, survived = parts[1]?.id === small.id
      this.masses.splice(this.masses.indexOf(small), 1)
      this.masses.splice(this.masses.indexOf(big), 1, ...parts)
      if (!survived) this.bound.delete(small.id)
      if (first.id !== big.id) this.bound.delete(big.id)
      for (const b of parts) if (!graze || parts.length > 2 && b !== first) this.spin.set(b.id, this.ut)
      if (plume) {
        if (plume.hot && result.site.ground > .5 && first.remnant !== 'fragment') {
          const spin = orientation(first)
          plume.site = new Vector3().fromArray(plume.position).normalize().applyQuaternion(spin.invert()).toArray()
          const radius = result.site.radius
          const mark = aftermath(first, this.ut)
          const previous = (first.scar?.radius ?? 0) * (mark?.gas ? mark.cover : 1)
          if (radius > previous) first.scar = { site: plume.site, radius, ut: this.ut }
        }
        this.streams = [...this.streams, plume].slice(-STREAM_LIMIT)
      }
      this.collisions.push({ lost: small.id, alsoLost: first.id !== big.id ? big.id : undefined, into: graze ? parts[1]!.id : first.id, message: text })
      if (result.ring) this.rings = [...this.rings, result.ring]
      this.prepare()
      const changes: Event[] = [{ kind: 'impact', focus: first.id, text, contact: [big.id, small.id], graze: graze || undefined }]
      if (result.site.airLoss > .01) changes.push({ kind: 'climate', focus: first.id,
        text: `${big.name} · atmosphere absorbed about ${+(100 * result.site.airLoss).toPrecision(2)}% of the incoming energy` })
      if (result.ring) changes.push({ kind: 'orbit', focus: first.id, text: `Bound ejecta formed a ring around ${first.name}` })
      climateEvent(changes, big, first, loss)
      if (survived) climateEvent(changes, small, parts[1]!, result.secondaryLoss)
      this.sample(changes, true)
      return
    }
    if (isHole(big) && small.id === 'sun') {
      this.holeId = big.id
      this.tide ??= new SolarTide(this.solarNorth)
      this.tide.approach(small, big)
      this.contact = { ut: this.ut, direction, sun: small, hole: { ...big, p: big.p.clone(), v: big.v.clone() }, previous: this.disks }
    } else if (small.id === this.holeId) this.contact = null
    this.capture(big, small, direction)
    this.masses.splice(this.masses.indexOf(small), 1)
    this.bound.delete(small.id)
    const message = big.stellar ? `${big.name} engulfed ${small.name}`
      : isHole(big) && small.id !== 'sun' && starTemperature(small) != null ? `${big.name} tore ${small.name} into a stream of gas`
      : tide ? `${small.name} joined the disk around ${big.name}` : undefined
    this.collisions.push({ lost: small.id, into: big.id, ...(message && { message }) })
    if (small === this.centre) this.centre = big
    this.prepare()
    this.sample([{ kind: 'impact', focus: big.id, text: message ?? `${small.name} ${isHole(big) ? 'fell into' : 'hit'} ${big.name}` }], true)
  }

  private disrupt(m: Mass, host: Mass, direction: number, full: boolean) {
    m.stellar = undefined
    const cloud = stream(m, host, this.ut, direction)
    this.streams = [...this.streams, cloud].slice(-STREAM_LIMIT)
    const axis = m.p.clone().sub(host.p).normalize()
    const parts = split(m, this.masses, axis, direction * cloud.speed * 1.35, full ? 0.44 : 0.18, full)
    const first = parts[0]!
    const old = this.rings.find((r) => r.host === host.id)
    const ring = formRing(m, host, parts[1] ?? first, this.ut, direction, old)
    if (ring !== undefined) this.rings = this.rings.filter((r) => r !== old).concat(ring ?? [])
    this.masses.splice(this.masses.indexOf(m), 1, ...parts)
    if (m === this.centre) this.centre = first
    this.bound.delete(m.id)
    for (const b of parts) if (b.id !== m.id) this.spin.set(b.id, this.ut)
    const text = first.remnant === 'core' ? `${host.name} stripped 18% of ${m.name}` : `${host.name} tore ${m.name} apart`
    this.collisions.push({ lost: m.id, into: first.id, fragments: parts.map(p => p.id), message: text })
    this.prepare()
    const events: Event[] = [{ kind: 'tide', focus: first.id, text }]
    if (ring) events.push({ kind: 'tide', focus: host.id, text: old ? `${m.name} added debris to the ring around ${host.name}` : `${m.name} debris began forming a ring around ${host.name}` })
    if (ring === null) events.push({ kind: 'tide', focus: host.id, text: `Opposing streams fell onto ${host.name}` })
    this.sample(events, true)
  }

  ringAt(id: BodyId) {
    if (!this.rings.length) return
    const ring = this.rings.find((r) => r.host === id)
    if (ring) return ringAt(ring, this.find(id)!, this.ut)
  }

  private disturbRing({ host: index, pass }: RingEvent) {
    const host = this.masses[index]!, state = this.ringAt(host.id)!
    const { ring, outer, inner } = state, next = { ...ring }
    const events: Event[] = []
    if (pass) {
      const body = this.masses[pass.body]!
      next.gap = { radius: pass.radius, width: pass.width, ut: this.ut }
      next.disturbedBy = [...(ring.disturbedBy ?? []), body.id]
      events.push({ kind: 'tide', focus: host.id, text: `${body.name} opened a gap in the ring around ${host.name}` })
    } else next.spawned = true
    const slot = FRAGMENTS.find((f) => !this.has(f.id))
    if (slot && (!pass || pass.eject)) {
      const distance = pass ? pass.radius : outer
      const share = pass ? 0.04 : Math.min(0.16, (outer - state.limit) / (outer - inner))
      const clump = releaseFromRing(state, host, share, distance, !!pass)
      const pole = new Vector3().fromArray(ring.pole)
      const radial = new Vector3().fromArray(ring.radial).applyAxisAngle(pole, state.phase)
      const at = new Vector3()
      // Try a bounded number of longitudes. Never create a moon inside another clump.
      for (let k = 0; clump && k < 12; k++, radial.applyAxisAngle(pole, Math.PI / 6)) {
        const { gm, radius, speed, fraction, day, orbit } = clump
        at.copy(host.p).addScaledVector(radial, distance * (1 - fraction))
        if (distance <= host.radius + radius || this.masses.some(b => b !== host && b.p.distanceTo(at) <= b.radius + radius)) continue
        const relative = pole.cross(radial).multiplyScalar(speed)
        host.p.addScaledVector(radial, -fraction * distance)
        host.v.addScaledVector(relative, -fraction)
        host.gm -= gm
        const name = host.name + (pass ? ' ring ejecta' : ' moonlet')
        const moon: Mass = { ...slot, template: pass ? 'vesta' : 'moon', name, gm, radius, day, spinAxis: ring.pole,
          temperature: host.temperature, material: ring.ice ? 'Ice' : 'Rock', remnant: pass ? 'fragment' : undefined,
          p: at, v: host.v.clone().add(relative) }
        this.masses.push(moon)
        this.spin.set(moon.id, this.ut)
        Object.assign(next, { gm: state.gm - gm, ut: this.ut, spread: state.laps, radius: orbit, width: Math.min(ring.width, 0.25 * orbit) })
        events.push({ kind: 'orbit', focus: moon.id, text: pass ? `Debris escaped the ring around ${host.name}` : `A moonlet formed from the ring around ${host.name}` })
        break
      }
    }
    this.rings = this.rings.map((r) => r === ring ? next : r)
    this.prepare()
    this.sample(events, true)
  }

  private explode(star: Mass, events: Event[], kick?: number) {
    const remnant = collapse(star, this.ut)
    if (!remnant) throw new Error('Core collapse requires a massive star')
    // The catalogue Sun has a permanent surface mesh. Its successor needs a guest identity.
    const free = (b: Body) => b.kind === 'guest' && !this.has(b.id)
    const id = star.id === 'sun' ? (ADDITIONS.findLast(free) ?? FRAGMENTS.findLast(free))?.id : star.id
    if (!id) {
      events.push({ kind: 'orbit', focus: star.id, text: 'Remove an added object to make room for the remnant, then trigger core collapse' })
      return
    }
    const core: Mass = { ...body(id), ...remnant, system: star.system, p: star.p, v: star.v }
    if (kick != null) recoil(core, this.centre, kick)
    this.masses[this.masses.indexOf(star)] = core
    if (this.centre === star) this.centre = core
    if (star.id !== id) this.bound.delete(star.id)
    this.spin.set(id, this.ut)
    const text = `${star.name} went supernova, leaving a ${isHole(core) ? 'black hole' : 'neutron star'}`
    this.collisions.push({ lost: star.id, into: id, message: text })
    events.push({ kind: 'impact', focus: id, text })
    if (kick != null && core !== this.centre) {
      const speed = core.v.distanceTo(this.centre.v)
      const escape = Math.sqrt(2 * (core.gm + this.centre.gm) / core.p.distanceTo(this.centre.p))
      const outcome = speed < escape ? 'Bound pair' : 'Unbound pair'
      events.push({ kind: 'orbit', focus: id, text: `${outcome} · ${kick} km/s kick · ${speed.toFixed(1)} km/s relative · escape at ${escape.toFixed(1)} km/s` })
    }
  }

  /** An instantaneous age jump still sweeps everything between the old and new photosphere. */
  private engulf(star: Mass, events: Event[]) {
    for (const m of this.masses.slice()) {
      if (m === star || isHole(m) || starTemperature(m) != null || m.gm >= star.gm || m.p.distanceTo(star.p) > star.radius + m.radius) continue
      this.capture(star, m, 1)
      this.masses.splice(this.masses.indexOf(m), 1)
      this.bound.delete(m.id)
      const text = `${star.name} engulfed ${m.name}`
      this.collisions.push({ lost: m.id, into: star.id, message: text })
      events.push({ kind: 'impact', focus: star.id, text })
    }
  }

  private capture(big: Mass, small: Mass, direction: number) {
    if (isHole(big) && !isHole(small) && small.gm && big.gm) {
      const disk = feed(big, small, this.ut, direction, this.disks.find((d) => d.host === big.id))
      this.disks = [...this.disks.filter((d) => d.host !== big.id), disk]
    }
    const sum = big.gm + small.gm
    if (sum) {
      big.p.lerp(small.p, small.gm / sum)
      big.v.lerp(small.v, small.gm / sum)
    }
    big.gm = sum
    if (big.stellar) {
      big.stellar = { ...big.stellar, gained: big.stellar.gained + small.gm }
      Object.assign(big, stellarState(big.stellar))
      return
    }
    if (isHole(big)) big.radius = horizon(sum)
    else if (small.gm) big.radius = Math.cbrt(big.radius ** 3 + small.radius ** 3)
  }

  private updateDisks() {
    this.accretion.length = 0
    for (const disk of this.disks) {
      const host = this.find(disk.host)!
      const d = diskAt(disk, host.gm, this.ut)
      host.radius = horizon(d.hole)
      this.accretion.push(d)
    }
  }

  accreting(id: BodyId) { return this.accretion.find((d) => d.disk.host === id) }
  diskGm(id: BodyId) { return this.accreting(id)?.gas ?? 0 }

  get diskLight() {
    return Math.min(1, (this.accreting(this.centreId)?.luminosity ?? 0) / 3.828e26)
  }

  private separate(hit: NonNullable<Sandbox['contact']>) {
    const hole = hit.hole!, sun = hit.sun!
    Object.assign(this.centre, hole)
    this.disks = hit.previous ?? []
    // Round-off at contact must not immediately merge them again on the way out.
    sun.p.sub(hole.p).setLength((sun.radius + hole.radius) * (1 + 1e-8)).add(hole.p)
    this.masses.unshift(sun)
    this.centre = sun
    this.contact = null
    this.prepare()
  }

  takeCollisions(): Collision[] {
    return this.collisions.splice(0)
  }

  has(id: BodyId) { return this.find(id) !== undefined }
  get origin() { return this.centre.p }
  get originVelocity() { return this.centre.v }
  get centreId(): BodyId { return this.centre.id }
  /** Give a body another face, and leave it on its way. */
  become(id: BodyId, changes: Partial<Body>) {
    const i = this.masses.findIndex((m) => m.id === id)
    if (i >= 0) this.masses[i] = { ...this.masses[i]!, ...changes }
    this.layout = undefined
    this.revision++
  }
  /** The star system it is about, if that is not ours. Also once its star is gone. */
  get system() { return this.centre?.system ?? this.masses.find((m) => m.system)?.system }
  get centreGm() { return this.centre.gm }
  spinSince(id: BodyId) { return this.spin.get(id) }

  position(id: BodyId, out: Vector3): boolean {
    const m = this.find(id)
    if (m) out.subVectors(m.p, this.centre.p)
    else out.setScalar(0)
    return !!m
  }

  velocity(id: BodyId, out: Vector3): Vector3 {
    const m = this.find(id)
    return m ? out.subVectors(m.v, this.centre.v) : out.setScalar(0)
  }

  intercept(object: Body, position: Vector3, id: BodyId, direction = 1) {
    const target = this.find(id)
    if (target) return intercept(this.masses, this.centre, this.guest(object, position, new Vector3()), target, direction, this.model)
  }

  preview(object: Body, position: Vector3, velocity: Vector3, direction = 1, days?: number) {
    return preview(this.masses, this.centre, this.guest(object, position, velocity), direction, this.model, days)
  }

  predict(id: BodyId, position: Vector3, velocity: Vector3, days?: number) {
    return this.preview(body(id), position, velocity, 1, days).path
  }
}
