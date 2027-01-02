import { Matrix4, Vector3 } from 'three'
import type { BodyId } from '../data/bodies.ts'
import { madeOf, type WorldKind } from './creation.ts'
import { discoveries } from './discoveries.ts'
import { crossTo, learn, PARSEC, type Planet, type System, systemHere } from './neighbours.ts'
import type { Ship } from './ship.ts'
import { GALAXY, type StarCatalogue } from './star-map.ts'
import { Vessel } from './vessel.ts'
import type { State, World } from './world.ts'

/** A white dwarf 15 light years from the Sun with nothing around it. The charts on the stones cross there. */
export const GATE_STAR = 'Gliese 440'
/** How many charts it takes to see where. */
export const CHARTS = 3

const spot = GALAXY.middle.clone().addScaledVector(GALAXY.pole, 41000).addScaledVector(GALAXY.middle.clone().normalize(), 30000), away = spot.length()
const planet = (name: string, kind: WorldKind, seed: number, a: number, size: number, mass: number, kelvin: number, ground: number, about: string, more: Partial<Planet> & { ruins?: true; ringed?: true } = {}): Planet => ({
  name, kind, a, size, mass, kelvin, ground, about, e: 0.01, days: more.around === undefined ? 365.25 * Math.sqrt(a ** 3 / 1.1) : 365.25 * Math.sqrt(a ** 3 / (420 / 332946)), around: more.around,
  world: { seed, kind, rise: 0.0022 / Math.max(0.5, size), star: 4700, wonder: more.ruins && 'ruins', ringed: more.ringed },
})
export const REACH = 2

/** An old star far above the disc of the Milky Way. It has swollen once and shrunk again, and cooked its worlds on the way. */
export const BEYOND: System = {
  id: 'beyond', name: 'Elder', parsecs: away / PARSEC, way: spot.clone().normalize().toArray() as [number, number, number], mass: 1.1, size: 11, kelvin: 4700, days: 190, kind: 'giant', first: 'Reach',
  about: 'An old giant far outside the Milky Way, which hangs in the sky like a wheel. It is on no chart of ours.',
  planets: [
    planet('Cinder', 'lava', 90210, 0.35, 0.7, 0.3, 1174, 1290, 'The innermost world. It has no crust to speak of.'),
    planet('Cradle', 'scorched', 41, 1.1, 1.02, 1.05, 662, 662, 'It had seas once. Their beds are white with salt.', { ruins: true }),
    planet('Reach', 'desert', 7313, 6.6, 0.94, 0.8, 270, 284, 'Dry for a long time, but mild again.', { ruins: true }),
    planet('Tiller', 'giant', 5150, 24, 11.2, 420, 142, 142, 'A giant with rings, and the anchor of the last shelter.', { ringed: true }),
    planet('Haven', 'frozen', 2203, 0.0052, 0.36, 0.03, 142, 142, 'A moon of ice. Somebody has cut a door into it.', { around: 3, ruins: true }),
    planet('Ford', 'barren', 1729, 0.0091, 0.27, 0.014, 142, 142, 'A quiet moon.', { around: 3 }),
  ],
}
learn(BEYOND)

/** What the three sites have to say, by the place of their world. */
export const SITES: Record<number, { title: string; text: string }> = {
  1: { title: 'The city on Cradle', text: 'First home. “We counted our years by a gentle star. Then it began to swell, and the shores drew back. We had forty thousand years to leave. It was almost enough.”' },
  2: { title: 'The domes on Reach', text: 'Second home. “Here we taught our children the old rivers by name. When the heat followed us, some said: go on. Others said: leave something behind.”' },
  4: { title: 'The shelter on Haven', text: 'Last shelter. “Those who went on set up the stones, so that somebody would come. Here sleep the seeds of our world, and the chart of everything we saw. They are yours now.” Decide at the helm.' },
}
export const ENDINGS = {
  sow: { act: 'Wake the seeds', title: 'The seeds are awake', text: 'You opened the shelter to the light. The seeds are on their way to Reach, where their makers could not stay. Go and see what becomes of it.' },
  chart: { act: 'Take the chart', title: 'The chart is yours', text: 'Everything they saw is in your log now. Every wonder within sixty light years of the Sun shows as a lead on your star map.' },
  rest: { act: 'Let them sleep', title: 'The lights are out', text: 'You closed the shelter. One after the other the stones went dark, here and everywhere. Nobody else will be called.' },
} as const
export type Ending = keyof typeof ENDINGS

const REACHED = 0.9, out = new Vector3(), at = new Vector3(), side = new Vector3(), ahead = new Vector3(), UP = new Vector3(0, 1, 0), turn = new Matrix4()

/** A ring that leads to another sky. It keeps its place beside a world. */
export class Gate extends Vessel {
  /** in km */
  static readonly radius = REACHED
  constructor(readonly anchor: State, private readonly post: Vector3, face: Vector3) {
    super('Gate', anchor, 0, 0, 1.2)
    this.attitude.setFromRotationMatrix(turn.lookAt(out.setScalar(0), face, UP))
  }
  follow(world: World) {
    this.host = this.anchor
    this.position.addVectors(this.anchor.position, this.post)
    world.motion(this.anchor.body.id, this.velocity)
  }
  override drift() {}
  override finish(world: World) { this.follow(world) }
  override get standoff() { return 5.5 }
  /** In front of it, with the opening ahead. */
  override place(ship: Ship, range: number) {
    ship.beyond.arriving = true
    ship.attitude.copy(this.attitude)
    ship.position.set(0.5, 0.35, range).applyQuaternion(this.attitude).add(this.position)
    ship.velocity.copy(this.velocity)
    ahead.subVectors(this.position, ship.position)
    ship.attitude.setFromRotationMatrix(turn.lookAt(ship.position, this.position, side.copy(UP).applyQuaternion(this.attitude)))
  }
  /** Distance to the ring itself, so that the ship slows down for it but can pass through. */
  gap(ship: Ship) {
    at.subVectors(ship.position, this.position).applyQuaternion(ship.attitude.clone().copy(this.attitude).invert())
    return Math.max(0.4, Math.hypot(Math.hypot(at.x, at.y) - REACHED, at.z))
  }
}

/** The story of those who set up the stones, as far as this flight takes part in it. */
export class OtherSide {
  gate?: Gate
  /** the pilot has asked for the gate, so the sight leads there */
  tracking = false
  /** just put in front of a gate, to hold still there */
  arriving = false
  private last?: Vector3
  /** seconds since Reach could have changed */
  private calm = 0

  /** Where the gate stands in this system, if the pilot knows of it. */
  private open(ship: Ship, system: System) {
    const { world } = ship
    if (system.id === BEYOND.id) {
      const reach = world.states.find(({ exists, body }) => exists && body.id === 'guest' + REACH)
      // From its far side the whole Milky Way lies ahead, a little above the nose.
      if (reach) return new Gate(reach, new Vector3(61000, 20000, 38000), out.subVectors(GALAXY.middle, spot).normalize().addScaledVector(UP, -0.13).normalize().clone())
    } else if (discoveries.story.gate && discoveries.catalogue?.name(discoveries.catalogue.index(system.id) ?? 0) === GATE_STAR) return new Gate(world.get('sun'), new Vector3(1.5e7, 2e6, 5e6), new Vector3(0.3, 0.1, -1).normalize())
  }

  get dark() { return discoveries.story.end === 'rest' }

  /** Reach becomes what the pilot has made of it, once they look at it from far enough away. */
  private settle(ship: Ship, dt: number) {
    const { world } = ship, reach = beyondNow().planets[REACH]!, { exists, body } = world.get(ID)
    if (!exists || body.world?.kind === reach.kind || nearReach(ship)) { this.calm = 0; return }
    if ((this.calm += dt) < 2) return
    world.sandbox?.become(ID, { world: { ...reach.world!, noon: body.world?.noon, warm: { kelvin: reach.ground!, flux: body.world?.warm?.flux ?? 0 } }, template: madeOf(reach.world!).template, temperature: reach.ground })
    ship.resurface(ID)
  }

  step(ship: Ship, dt = 0) {
    const system = systemHere(ship.world)
    if (!system) { this.gate = undefined; return }
    if (system.id === BEYOND.id && !ship.jumpTime) this.settle(ship, dt)
    if (!this.gate) {
      this.gate = this.open(ship, system)
      this.gate?.follow(ship.world)
      this.last = undefined
      if (this.gate) this.announce(ship, system)
    }
    const { gate } = this
    if (!gate || ship.jumpTime || ship.secured || ship.walker) { this.last = undefined; return }
    const here = new Vector3().subVectors(ship.position, gate.position).applyQuaternion(gate.attitude.clone().invert()), { last } = this
    this.last = here
    if (!last || last.z * here.z > 0 || last.z === here.z) return
    const t = last.z / (last.z - here.z), r = Math.hypot(last.x + (here.x - last.x) * t, last.y + (here.y - last.y) * t)
    if (r < REACHED * 0.93) this.pass(ship, system)
  }

  private announce({ charting }: Ship, { id }: System) {
    const { sites, end } = discoveries.story
    if (id !== BEYOND.id) { if (!this.dark) charting.say('Something on no chart · Ops → Missions', 14) }
    else if (!sites.length && !end) charting.say('Ruins on three worlds · Ops → Missions', 18)
  }

  /** Through the ring, to the other side or back. */
  private pass(ship: Ship, from: System) {
    if (this.dark && from.id !== BEYOND.id) return
    const stars = discoveries.catalogue, to = from.id === BEYOND.id ? stars?.system(stars.find(GATE_STAR)[0]!) : beyondNow()
    if (!to) return
    this.tracking = false
    crossTo(ship, to, () => {
      const gate = this.open(ship, to)
      if (!gate) return
      ship.beyond.gate = gate
      if (to.id === BEYOND.id) this.announce(ship, to)
      gate.follow(ship.world)
      gate.place(ship, 2.2)
      // Out of the ring, and on.
      ship.position.copy(gate.position).addScaledVector(out.set(0, 0, -1).applyQuaternion(gate.attitude), 2.2)
      ship.attitude.copy(gate.attitude)
    })
  }
}

/** Whether the pilot may set out through the gate from here. */
export const nearGate = (ship: Ship) => !!ship.beyond.gate

/** A stone or a site was read. Returns what to say besides the chart. */
export function chartsSay(stars: StarCatalogue | undefined) {
  const { story, totals: { read } } = discoveries
  if (story.gate) return 'The lines still cross at ' + GATE_STAR + '.'
  if (read === 1) return ''
  if (read < CHARTS) return 'On both stones one line runs on, past the edge.'
  story.gate = true
  const i = stars?.find(GATE_STAR)[0]
  if (i !== undefined) discoveries.point(stars!.id(i))
  return 'Three charts, three lines, and they cross at one star: ' + GATE_STAR + '. It burnt out long ago, and nothing circles it.'
}

const ID = ('guest' + REACH) as BodyId
/** On the ground of Reach, or not far above it. */
const nearReach = ({ host, position }: Ship) => host.body.id === ID && position.distanceTo(host.position) < 1.4 * host.body.radius
/** The ground of Reach is about to be another. A ship that is down there sees that from orbit. */
function makeRoom(ship: Ship) {
  const reach = ship.world.get(ID)
  if (systemHere(ship.world)?.id !== BEYOND.id || reach.body.world?.kind === beyondNow().planets[REACH]!.kind || !nearReach(ship)) return
  ship.target = reach
  ship.jump()
}

/** What the pilot decides in the end. It can be undone by starting over. */
export function decide(ending: Ending, ship: Ship) {
  discoveries.story.end = ending
  if (ending === 'chart') discoveries.revealAll()
  discoveries.touch()
  makeRoom(ship)
}
export function beginAgain(ship: Ship) {
  const { story } = discoveries
  story.end = undefined
  story.sites = []
  discoveries.touch()
  makeRoom(ship)
}
const SOWN: System = { ...BEYOND, planets: BEYOND.planets.map((p, i) => i === REACH ? { ...p, kind: 'living', ground: 288, about: 'Green from pole to pole. It took the seeds no time at all.', world: { ...p.world!, kind: 'living' } } : p) }
/** The worlds beyond as they are after what the pilot has done. */
export const beyondNow = () => learn(discoveries.story.end === 'sow' ? SOWN : BEYOND)
