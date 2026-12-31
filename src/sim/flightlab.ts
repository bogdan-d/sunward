import { Vector3 } from 'three'
import type { BodyId } from '../data/bodies.ts'
import { collapsedSun, guest, horizon, isHole, PRESETS, SOLAR_GM } from './experiment.ts'
import { Sandbox } from './sandbox.ts'
import { kicks, lobeFills, SCENARIOS } from './scenarios.ts'
import { Flyby, FlybySetup } from './flyby.ts'
import { firstSeed, seedIds, stirringLevels } from './formation.ts'
import { LIGHT_SPEED, nextGravity } from './relativity.ts'
import type { Frame } from './history.ts'
import type { Ship } from './ship.ts'
import { AU, type State, World } from './world.ts'

export const LAB = ['Hole mass', 'Replace Sun', 'Fire asteroid', 'Ride asteroid', 'Giant impact', 'Sun disruption',
  'Binary stars', 'Supernova', 'Follow Voyager 1', 'Gravity assist', 'Reset flight'] as const
export type Trial = typeof LAB[number] | 'Relativistic pass' | 'Newtonian pass' | 'Planet formation' | 'Binary recoil' | 'Mass transfer'
export type ConsoleControl = Trial | State | 'Lab' | 'Back to chart'
const masses = [1, 10, 100, 1000, 5000]
const momentum = [2.2, 1.94, 2.01, 2.65] // specific angular momentum in units of c times the horizon radius

/** Interventions continue from the current state. Prepared encounters start from a clean sky at the departure date. */
export class FlightLab {
  get start() { return this.origin.start }
  get departure() { return this.origin.frame }
  private mass = 3
  private approach = 0
  private stirring = 1
  private impulse = 0
  private fill = 0
  donor: 1.25 | 0.8 = 1.25
  progenitor: 12 | 30 = 12
  open = false
  message = ''
  private remaining = 0
  readonly setup = new FlybySetup()
  pass?: Flyby

  /** the timeline the flight set out in */
  private readonly climb: World['climb']

  constructor(private readonly ship: Ship, readonly origin: { home: BodyId; start: number; frame?: Frame }) {
    const { climb } = ship.world, { cracked } = climb?.choices ?? {}
    // A flight can be loaded after it broke Mercury up. Its departure was before that.
    this.climb = climb && cracked !== undefined && cracked > origin.start ? climb.with({ cracked: undefined }) : climb
  }

  get solarMasses() { return masses[this.mass]! }
  get sideSpeed() { return momentum[this.approach]! / 12 }
  cycleSpeed() { this.approach = (this.approach + 1) % momentum.length }
  get diskSpeed() { return stirringLevels[this.stirring]! }
  cycleDiskSpeed() { this.stirring = (this.stirring + 1) % stirringLevels.length }
  get kick() { return kicks[this.impulse]! }
  cycleKick() { this.impulse = (this.impulse + 1) % kicks.length }
  get lobeFill() { return lobeFills[this.fill]! }
  cycleFill() { this.fill = (this.fill + 1) % lobeFills.length }

  cycleGravity() {
    const { world, jumpTime } = this.ship
    if (jumpTime) return
    const sim = world.sandbox ??= new Sandbox(world)
    sim.change({ kind: 'gravity', model: nextGravity(sim.gravity) })
    world.update(world.ut, true)
    this.say(sim.gravity + ' gravity')
  }

  get brief() {
    if (this.message.length <= 31) return this.message
    const action = this.message.split(' · ')[0]!
    return action.length > 32 ? action.slice(0, 31) + '…' : action
  }

  tick(dt: number) {
    if (this.remaining > 0 && (this.remaining -= dt) <= 0) this.message = ''
    const pass = this.pass
    if (!pass || pass.result) return
    if (this.ship.drive.active || this.ship.impact || this.ship.landed) return this.endPass()
    pass.sample(this.ship)
    if (pass.result || this.remaining <= 0) {
      this.message = pass.status
      this.remaining = pass.result ? 20 : 0.2
    }
  }

  endPass() {
    if (this.pass) this.message = ''
    this.pass = undefined
  }

  get flybyHost() {
    const { target, world } = this.ship
    const { kind, gm } = target.body
    return kind === 'planet' || (kind === 'moon' && (gm ?? 0) > 500) ? target : world.get('jupiter')
  }

  say(text: string) {
    this.message = text
    this.remaining = 8
  }

  events(sim: Sandbox) {
    const { ship } = this
    for (const event of sim.takeCollisions()) {
      const lost = ship.world.get(event.lost), into = ship.world.get(event.into)
      if (!into.exists) continue
      this.say(event.message ?? lost.body.name + (isHole(into.body) ? ' fell into ' : ' hit ') + into.body.name)
      if (!ship.target.exists && (lost === ship.target || event.alsoLost === ship.target.body.id)) {
        const order = ship.autopilot?.command
        if (ship.pinned === ship.target) ship.pinned = into
        ship.target = into
        if (order === 'Follow object' && into.body.remnant === 'fragment') ship.command('Follow object')
        else ship.command(order === 'Follow object' || order === 'Face target' ? 'Face target' : null)
      }
    }
  }

  label(key: Trial) {
    if (key === 'Gravity assist') return 'Fly by ' + this.flybyHost.body.name
    return key === 'Hole mass' ? 'Hole mass · ' + this.solarMasses + ' M☉' : key
  }

  press(key: ConsoleControl) {
    if (typeof key !== 'string') {
      if (!this.ship.jumpTime && key.exists) this.ship.target = key
    } else if (key === 'Lab' || key === 'Back to chart') this.open = key === 'Lab'
    else this.run(key)
  }

  run(key: Trial) {
    const { ship } = this, { world, target } = ship
    if (ship.jumpTime) return
    if (key === 'Hole mass') {
      this.mass = (this.mass + 1) % masses.length
      return
    }
    this.endPass()
    if (key === 'Replace Sun' || key === 'Fire asteroid') {
      const collapse = key === 'Replace Sun'
      if (collapse && !world.get('sun').exists) return this.say('The Sun is gone · Reset flight')
      if (!collapse && (!target.exists || target.body.kind === 'craft')) return this.say('Select a world first')
      const object = collapse ? collapsedSun(world) : guest(world, PRESETS.find((p) => p.name === 'Asteroid')!)
      if (!object) return this.say('No free objects · Reset flight')
      const sim = world.sandbox ??= new Sandbox(world)
      if (collapse) {
        const gm = this.solarMasses * SOLAR_GM
        sim.change({ kind: 'collapse', id: 'sun', object })
        sim.change({ kind: 'edit', id: object.id, values: { gm, radius: horizon(gm) } })
        this.say('Sun replaced · ' + this.solarMasses + ' solar masses')
      } else {
        const axis = ship.position.clone().sub(target.position).cross(new Vector3(0, 1, 0)).normalize()
        if (!axis.lengthSq()) axis.set(1, 0, 0)
        const r = target.body.radius
        const at = target.position.clone().addScaledVector(axis, r + object.radius + Math.max(1000, 0.65 * r))
        const velocity = world.motion(target.body.id).addScaledVector(axis, -20)
        sim.change({ kind: 'add', object, at, velocity })
        this.say('Asteroid inbound · ' + target.body.name)
      }
      world.update(world.ut, true)
      ship.takeControl()
      ship.target = world.get(object.id)
      if (ship.pinned && !ship.pinned.exists) ship.setReference(null)
      this.open = false
      return
    }
    this.open = false
    const paused = ship.paused
    this.encounter(key)
    ship.paused = paused
  }

  private encounter(key: Exclude<Trial, 'Hole mass' | 'Replace Sun' | 'Fire asteroid'>) {
    const { ship } = this, { world } = ship
    const launch = new World()
    launch.update(this.start, true)
    if (key === 'Gravity assist') {
      const selected = this.flybyHost.body.id
      const id = launch.get(selected)?.body.gm ? selected : 'jupiter'
      const { position, velocity } = this.setup.start(launch, launch.get(id))
      world.sandbox?.dispose()
      world.sandbox = world.climb = null
      world.update(this.start, true)
      const host = world.get(id)
      ship.arrive(host, position, velocity)
      ship.command('Face target')
      this.pass = new Flyby(ship, host)
      this.say('Gravity assist · Try 100× to follow the pass')
      this.remaining = 3
      return
    }
    const reset = key === 'Reset flight', voyager = key === 'Follow Voyager 1'
    if (voyager && !launch.get('voyager1').exists) return this.say('Voyager 1 has yet to launch')
    const formation = key === 'Planet formation' ? { ut: this.start, count: 10, stirring: this.diskSpeed } : undefined
    const sim = new Sandbox(launch, { formation })
    if (reset && this.departure) sim.restore(this.departure)
    let target: BodyId = this.origin.home
    const at = new Vector3(), velocity = new Vector3(), face = new Vector3()
    let tip = ''
    if (key === 'Ride asteroid') {
      const earth = launch.get('earth'), stone = guest(launch, PRESETS.find((p) => p.name === 'Asteroid')!)!
      // Aim for a grazing collision. Offset the ship outwards so the pilot clears the limb.
      const outward = earth.position.clone().negate().normalize()
      const across = new Vector3().crossVectors(outward, new Vector3(0, 1, 0)).normalize()
      const r = 12000, v = 40, periapsis = earth.body.radius + 25
      const sine = periapsis * Math.sqrt(v ** 2 + 2 * earth.body.gm! * (1 / periapsis - 1 / r)) / (r * v)
      const cosine = Math.sqrt(1 - sine ** 2)
      const p = earth.position.clone().addScaledVector(outward, r)
      velocity.copy(launch.motion('earth')).addScaledVector(outward, -cosine * v).addScaledVector(across, sine * v)
      sim.change({ kind: 'add', object: stone, at: p, velocity })
      at.copy(p).addScaledVector(outward, 5 * stone.radius * sine).addScaledVector(across, 5 * stone.radius * cosine)
      face.copy(p)
      target = stone.id
      tip = 'Follow the asteroid · Try 10×'
    } else if (key === 'Planet formation') {
      // Coast around the pair's barycentre on the sunlit side, inside scanner range.
      const a = sim.find(firstSeed)!, b = sim.find(seedIds[1]!)!, total = a.gm + b.gm
      target = a.id
      face.copy(a.p).lerp(b.p, b.gm / total)
      const offset = new Vector3(-11850, 6500, -9200)
      at.copy(face).add(offset)
      const tangent = new Vector3(offset.z, 0, -offset.x).setLength(Math.sqrt(total / offset.length()))
      velocity.copy(a.v).lerp(b.v, b.gm / total).add(tangent)
      tip = 'Ember and Flint · Try 100×'
    } else if (key === 'Relativistic pass' || key === 'Newtonian pass') {
      const gm = 500000 * SOLAR_GM, radius = horizon(gm)
      const object = { ...collapsedSun(launch)!, gm, radius }
      target = object.id
      // Isolate the pass from the rest of the system. The two models get identical
      // initial velocities, marginally bound in the Schwarzschild approximation.
      face.set(0, 0, 1000 * AU)
      sim.change({ kind: 'add', object, at: face, velocity: new Vector3() })
      sim.change({ kind: 'gravity', model: key === 'Relativistic pass' ? 'Relativistic' : 'Fine Newtonian' })
      at.copy(face).z += 12 * radius
      velocity.set(this.sideSpeed, 0, -Math.sqrt((1 - 11 * this.sideSpeed ** 2) / 12)).multiplyScalar(LIGHT_SPEED)
      tip = key + ' · Try 10×'
    } else if (!reset && !voyager) {
      const [name, first, second] = ({
        'Giant impact': ['The giant impact', 15, 3], 'Sun disruption': ['Feeding the void', 10, 74],
        'Binary stars': ['Two Suns', 1, 0.055], 'Supernova': ['Nearby supernova', 12, 60],
        'Binary recoil': ['Binary recoil', this.progenitor, this.kick],
        'Mass transfer': ['Mass transfer', this.donor, this.lobeFill],
      } as const)[key]
      const setup = SCENARIOS.find((s) => s.name === name)!.prepare(launch, first, second)
      for (const change of setup.changes) sim.change(change)
      target = setup.focus
      if (key === 'Giant impact') {
        const earth = launch.get('earth')
        face.copy(earth.position)
        const sun = face.clone().normalize().negate()
        at.copy(face).addScaledVector(sun, 29000).addScaledVector(new Vector3(sun.z, 0, -sun.x), 4500)
        face.addScaledVector(new Vector3(sun.z, 0, -sun.x), 4100)
        velocity.copy(launch.motion('earth'))
        tip = 'Impactor closing · Try 10×'
      } else if (key === 'Binary recoil' || key === 'Mass transfer') {
        const other = key === 'Binary recoil' ? sim.blasts[0]! : sim.binary!.donor
        target = other.id
        face.copy(other.p).multiplyScalar(key === 'Binary recoil' ? 0.5 : 0.62)
        // Look across the pair from above its plane. Match its centre-of-mass motion.
        at.copy(face).addScaledVector(new Vector3(0, 1.65, 1), other.p.length())
        velocity.copy(other.v).multiplyScalar(other.gm / (SOLAR_GM + other.gm))
        velocity.x = Math.sqrt((other.gm + SOLAR_GM) / at.distanceTo(face))
        tip = key + ' · Try 100×'
      } else if (key === 'Supernova') {
        const source = sim.find(target)!
        face.copy(source.p)
        at.copy(face).add(new Vector3(0, 0, 4e7))
        tip = 'Ops → Science → Blast monitor · Try 100×'
      } else {
        const binary = key === 'Binary stars', separation = binary ? second * AU : 4.5e6
        if (binary) target = sim.stars.find((s) => s.id !== 'sun')!.id
        face.set(separation / 2, 0, 0)
        const range = separation * (binary ? 2.4 : 1.94)
        at.copy(face).addScaledVector(new Vector3(0, 0.43, 1).normalize(), range)
        velocity.x = (binary ? 1 : 0.38) * Math.sqrt((binary ? 2 : 11) * SOLAR_GM / range)
        velocity.z = sim.find(target)!.v.z * (binary ? 0.5 : 10 / 11)
        tip = binary ? 'Two Suns · Jump to visit the companion' : 'Watch the Sun unravel · Try 100×'
      }
    }
    sim.takeCollisions()
    world.sandbox?.dispose()
    world.sandbox = voyager || (reset && !this.departure) ? null : sim
    world.climb = reset ? this.climb : null
    world.update(this.start, true)
    if (reset) {
      ship.arrive(world.get(this.origin.home))
      this.say('Departure restored')
    } else if (voyager) {
      ship.arrive(world.get('voyager1'))
      ship.command('Follow object')
      this.say('Flying with Voyager 1')
    } else {
      ship.arrive(world.get(target), at, velocity, face)
      if (key === 'Ride asteroid') ship.command('Follow object')
      this.say(tip)
    }
  }
}
