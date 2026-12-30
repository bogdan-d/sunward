import { MathUtils, Vector3 } from 'three'
import { body, type Body, type BodyId, type Template } from '../data/bodies.ts'
import { dateToUt } from './clock.ts'
import { align } from './alignment.ts'
import { blackout } from './blackout.ts'
import { awaken, intruder, jupiterMasses, wander } from './visitors.ts'
import { brokenPlanet, saturnNextDoor, secondMoon, stolenMoon, twoEarths } from './perturbations.ts'
import { doubleEclipse } from './double-eclipse.ts'
import { binaryVenus, iceRing, rogueGiant } from './exotic.ts'
import { collapsedSun, EARTH_GM, guest, horizon, openLongitude, orbitAround, PRESETS, SOLAR_GM, type Change } from './experiment.ts'
import { Sandbox } from './sandbox.ts'
import { diskEdge, stirringLevels, type Formation } from './formation.ts'
import { rocheRadius } from './overflow.ts'
import { AU, World } from './world.ts'

interface Parameter {
  label: string
  unit: string
  initial: number
  options: number[]
}

interface Setup {
  changes: Change[]
  formation?: Formation
  planets?: number
  focus: BodyId
  radii?: number
  pole?: Vector3
  yaw?: number
  /** Frame a group of bodies out to this distance from the focus, in km. */
  span?: number
}

export interface Scenario {
  name: string
  study?: 'stolen' | 'twins' | 'second' | 'awakening' | 'saturn' | 'bombardment' | 'wander' | 'intruder' | 'double' | 'broken' | 'rime' | 'cinder' | 'nomad'
  icon: Template
  description: string
  gear: number
  parameters: Parameter[]
  prepare: (world: World, first: number, second: number, third?: number, fourth?: number) => Setup
}
export type Study = NonNullable<Scenario['study']>

function parameter(label: string, unit: string, initial: number, ...options: number[]): Parameter {
  return { label, unit, initial, options }
}

export const YEAR = parameter('Start year', '', 2027, 1900, 2000, 2027, 2050, 2100, 2200)
const separation = parameter('Separation', 'AU', 3, 0.5, 1, 2, 3, 5, 10, 30)
const starMass = parameter('Star mass', 'Suns', 1, 0.25, 0.5, 1, 2, 5, 10)
export const kicks = [-150, 0, 150, 300, -300, -225, -75]
const binaryDistance = 0.12 * AU
export const lobeFills = [112, 120, 92, 100, 105]
const transferDistance = 0.03 * AU
const star = (world: World, mass: number) => ({
  ...guest(world, PRESETS.find((p) => p.name === 'Star')!)!,
  gm: mass * SOLAR_GM, radius: 695700 * mass ** 0.7, temperature: 5772 * mass ** 0.42,
})

/** Orient a close orbit so sunlight catches the debris in any season. */
export function skimOrbit(world: World, moon: Body, distance = 9200, inclination = 25) {
  const earth = world.get('earth')
  distance = Math.max(distance, 1.02 * (earth.body.radius + moon.radius))
  const start = Math.atan2(-earth.position.z, earth.position.x) * MathUtils.RAD2DEG + 90
  const longitude = openLongitude(world, 'earth', moon, distance, start)
  const { at, velocity } = orbitAround(world, 'earth', moon, distance, longitude, inclination)
  const pole = at.clone().sub(earth.position).cross(velocity.clone().sub(world.velocity('earth'))).normalize()
  return { at, velocity, pole }
}

export function supernovaStar(object: Body, mass: number, distance: number) {
  return {
    object: { ...object, gm: mass * SOLAR_GM, radius: 5.2e6, temperature: 25000 },
    at: new Vector3(1, 0.35, -0.5).setLength(distance * AU), velocity: new Vector3(),
  }
}

export const alignment: Scenario = {
  name: 'Perfect Alignment', icon: 'neptune', gear: 5,
  description: 'Line up all eight planets on one side of the Sun. Keep their speeds, distances and moons. Watch Mercury pull ahead.',
  parameters: [],
  prepare: world => ({ focus: 'sun', span: 31 * AU, changes: align(world) }),
}

export const planetaryBlackout: Scenario = {
  name: 'Planetary blackout', icon: 'jupiter', gear: 1,
  description: 'Send a gas giant across the Sun. Follow the moving shadow and measure Earth’s cooling and deflection. Try a 70,000 km offset for a partial eclipse.',
  parameters: [
    parameter('Radius', '× Jupiter', 1, 0.5, 0.75, 1, 1.25, 1.5),
    parameter('Distance', 'million km', 5, 3, 5, 8, 12, 16),
    parameter('Speed', 'km/s', 50, 25, 50, 75, 100),
    parameter('Offset', 'km', 0, 0, 45000, 50000, 70000, 90000, 110000),
  ],
  prepare: blackout,
}

export const SCENARIOS: readonly Scenario[] = [
  alignment,
  planetaryBlackout,
  {
    name: 'The stolen Moon', icon: 'moon', gear: 5, study: 'stolen',
    description: 'Bring a planet three times as heavy as Earth past the Moon. Vary its course to leave the Moon in orbit, set it free or let the visitor carry it away.',
    parameters: [parameter('Speed', 'km/s', 3.5, 2.8, 3.5, 4, 6, 10, 12), parameter('Course offset', 'lunar distances', 0.6, 0.4, 0.6, 1.5, 2, 2.5, 4)],
    prepare: stolenMoon,
  },
  {
    name: 'Two Earths', icon: 'earth', gear: 4, study: 'twins',
    description: 'Replace the Moon with a twin of Earth. Each world orbits the point halfway between them as the pair travels around the Sun.',
    parameters: [parameter('Separation', 'km', 60000, 45000, 60000, 90000, 120000, 180000), parameter('Eccentricity', '', 0, 0, 0.1, 0.25, 0.5)],
    prepare: twoEarths,
  },
  {
    name: 'The second Moon', icon: 'moon', gear: 3, study: 'second',
    description: 'Add a large moon inside the lunar orbit. Follow both moons, their changing separation and the shadows they cast across Earth.',
    parameters: [parameter('Orbit radius', 'km', 120000, 60000, 90000, 120000, 180000, 240000, 300000),
      parameter('Mass', 'Moons', 2, 0.5, 1, 2, 4, 8), parameter('Inclination', '°', 0, 0, 5, 15, 30, 60, 90)],
    prepare: secondMoon,
  },
  {
    name: 'Jupiter awakens', icon: 'reddwarf', gear: 2, study: 'awakening',
    description: 'Give Jupiter the mass of a brown dwarf or star. Add speed to its moons to preserve their orbits, or leave them to fall. Try 1 Jupiter for a control.',
    parameters: [parameter('Mass', 'Jupiters', 84, ...jupiterMasses), parameter('Moon speed boost', '% of required', 100, 0, 25, 50, 75, 100, 125, 150)],
    prepare: awaken,
  },
  {
    name: 'Saturn next door', icon: 'saturn', gear: 3, study: 'saturn',
    description: 'Bring Saturn and its moons close to Earth. Watch the rings fill the sky and see whether Earth becomes a moon of Saturn.',
    parameters: [parameter('Distance', 'km', 800000, 400000, 600000, 800000, 1200000, 1800000, 3000000),
      parameter('Side speed', '% of circular', 100, 50, 75, 100, 125, 150, 200)],
    prepare: saturnNextDoor,
  },
  {
    name: 'The great bombardment', icon: 'vesta', gear: 7, study: 'bombardment',
    description: 'Brake a swarm of asteroids onto paths aimed at Earth. Follow close passes and collisions for two years. Try shifting the aim or changing the spread.',
    parameters: [
      parameter('Extra braking', 'm/s', 0, -250, -25, -1, 0, 1, 25, 250),
      parameter('Aim above plane', 'km', 0, -100000, -20000, 0, 20000, 100000),
      parameter('Spread', '×', 1, 0.25, 1, 4, 16), parameter('Seed', '', 1, 1, 2, 3, 4, 5),
    ],
    prepare: () => ({ focus: 'sun', span: 3.2 * AU, changes: [] }),
  },
  {
    name: 'The wandering Earth', icon: 'earth', gear: 7, study: 'wander',
    description: 'Push Earth and the Moon together along their orbit. A 15 km/s boost sends them out of the Solar System. Watch the sunlight fade and the oceans freeze.',
    parameters: [parameter('Impulse', 'km/s', 15, 0, 6, 11, 12, 13, 15, 25, 50, 100), parameter('Above orbital plane', '°', 0, -90, -45, 0, 30, 45, 60, 90)],
    prepare: wander,
  },
  {
    name: 'The invisible intruder', icon: 'blackhole', gear: 5, study: 'intruder',
    description: 'A dark mass is passing through the planetary orbits. Find it by the starlight it bends and the changes in Earth’s path. The lens is enlarged for visibility.',
    parameters: [parameter('Mass', 'Suns', 3, 1, 3, 5, 10, 30), parameter('Nominal perihelion', 'AU', 1.5, 0.25, 0.75, 1.5, 2, 4), parameter('Speed at infinity', 'km/s', 60, 35, 60, 90, 160)],
    prepare: intruder,
  },
  {
    name: 'The double eclipse', icon: 'moon', gear: 1, study: 'double',
    description: 'Send the Moon and a smaller moon named Iris across the Sun in opposite directions. Adjust their crossing times and offsets north of the observer.',
    parameters: [
      parameter('Moon crossing', 'min', 25, 0, 10, 25, 45, 70, 120), parameter('Moon offset', 'km', 700, -4000, -1500, -700, -400, 0, 400, 700, 1500, 4000),
      parameter('Iris crossing', 'min', 25, 0, 10, 25, 45, 70, 120), parameter('Iris offset', 'km', -400, -4000, -1500, -700, -400, 0, 400, 700, 1500, 4000),
    ],
    prepare: doubleEclipse,
  },
  {
    name: 'The broken planet', icon: 'mars', gear: 2, study: 'broken',
    description: 'Launch a rocky world the size of Mars past a massive gas giant. Change the closest approach to see a flyby, a tidal breakup or a direct hit.',
    parameters: [parameter('Closest approach', 'km', 82000, 70000, 78000, 82000, 90000, 100000, 120000, 150000),
      parameter('Giant mass', 'Jupiters', 6, 1, 3, 4, 5, 6, 8, 10)],
    prepare: brokenPlanet,
  },
  {
    name: 'A thousand Suns', icon: 'blackhole', gear: 5,
    description: 'Replace the Sun with a black hole. Follow Earth as its old orbital speed becomes too slow to keep it clear.',
    parameters: [parameter('Hole mass', 'Suns', 1000, 1, 5, 10, 100, 500, 1000, 5000)],
    prepare(world, mass) {
      const object = collapsedSun(world)!, gm = mass * SOLAR_GM
      return { focus: 'earth', radii: 7, changes: [
        { kind: 'collapse', id: 'sun', object },
        { kind: 'edit', id: object.id, values: { gm, radius: horizon(gm) } },
      ] }
    },
  },
  {
    name: 'Earth with rings', icon: 'earth', gear: 3,
    description: 'Put a second moon close to Earth. Watch for tidal breakup, then speed up to see whether a new moon forms.',
    parameters: [parameter('Orbit radius', 'km', 9200, 8500, 9200, 10500, 12000, 16000, 25000), parameter('Inclination', '°', 25, 0, 25, 45, 70, 90)],
    prepare(world, radius, inclination) {
      const object = guest(world, body('moon'))!
      const { at, velocity, pole } = skimOrbit(world, object, radius, inclination)
      return { focus: 'earth', radii: Math.max(6.1, 3.2 * radius / body('earth').radius), pole, changes: [{ kind: 'add', object, at, velocity }] }
    },
  },
  {
    name: 'Two Suns', icon: 'sun', gear: 6,
    description: 'Give the Sun a stellar companion. Track the inner planets or age one star to test wind capture.',
    parameters: [starMass, separation],
    prepare(world, mass, distance) {
      const object = star(world, mass)
      return { focus: 'sun', span: distance * AU, changes: [{ kind: 'add', object, ...orbitAround(world, 'sun', object, distance * AU, 0, 0) }] }
    },
  },
  {
    name: 'The dying Sun', icon: 'sun', gear: 6,
    description: 'Start late in the Sun’s life. Watch its surface expand past the inner planets before the core cools.',
    parameters: [parameter('Starting age', '% of lifetime', 117, 90, 100, 110, 117, 119), parameter('Aging rate', '% per sec', 1, 0.1, 1, 5)],
    prepare: (_, age, rate) => ({ focus: 'sun', changes: [{ kind: 'evolve', id: 'sun', age: age / 100, rate: rate / 100 }] }),
  },
  {
    name: 'Rogue star', icon: 'reddwarf', gear: 7,
    description: 'Send a star across the planetary orbits. Look for planets that escape or leave with the passing star.',
    parameters: [starMass, parameter('Entry speed', 'km/s', 45, 20, 30, 45, 60, 90, 120)],
    prepare: (world, mass, speed) => ({
      focus: 'sun', span: 6 * AU, changes: [{ kind: 'add', object: star(world, mass), at: new Vector3(5, 0.25, 1).multiplyScalar(AU), velocity: new Vector3(-speed, 0, 0) }],
    }),
  },
  {
    name: 'The giant impact', icon: 'mars', gear: 1,
    description: 'Aim a Mars-sized body at Earth. Vary the approach to see a merger, escaping debris or a grazing pass.',
    parameters: [parameter('Closing speed', 'km/s', 15, 5, 8, 12, 15, 20, 40), parameter('Side speed', 'km/s', 3, 0, 3, 6, 10, 15, 25)],
    prepare(world, speed, side) {
      const object = { ...guest(world, body('mars'))!, name: 'Impactor' }
      const earth = world.get('earth'), light = earth.position.clone().normalize().negate()
      // Approach across the sunlit limb so both bodies are visible at every starting date.
      const axis = new Vector3(light.z, 0, -light.x).normalize()
      const at = earth.position.clone().addScaledVector(axis, earth.body.radius + object.radius + 1500)
      const velocity = world.velocity('earth').addScaledVector(axis, -speed).addScaledVector(light, side)
      const yaw = Math.atan2(light.x, light.z) + 0.32
      return { focus: 'earth', radii: 9, yaw, changes: [{ kind: 'add', object, at, velocity }] }
    },
  },
  {
    name: 'Eternal winter', icon: 'earth', gear: 7,
    description: 'Remove the Sun. Follow Earth’s temperature and watch its oceans freeze as it drifts away.',
    parameters: [parameter('Earth at start', 'K', 288.15, 265, 288.15, 310, 350, 390)],
    prepare: (_, temperature) => ({ focus: 'earth', changes: [
      { kind: 'edit', id: 'earth', values: { gm: EARTH_GM, radius: body('earth').radius, temperature } },
      { kind: 'remove', id: 'sun' },
    ] }),
  },
  {
    name: 'Feeding the void', icon: 'blackhole', gear: 2,
    description: 'Send a star past a black hole. Change the sideways speed to see how much gas settles into a disk.',
    parameters: [parameter('Hole mass', 'Suns', 10, 2, 5, 10, 25, 50), parameter('Side speed', 'km/s', 74, 0, 40, 74, 120, 250, 500)],
    prepare(world, mass, speed) {
      const object = collapsedSun(world)!, gm = mass * SOLAR_GM
      return { focus: object.id, span: 4.5e6, changes: [
        { kind: 'add', object: { ...object, gm, radius: horizon(gm) }, at: new Vector3(4.5e6, 0, 0), velocity: new Vector3(0, 0, -speed) },
      ] }
    },
  },
  {
    name: 'Nearby supernova', icon: 'sun', gear: 4,
    description: 'Collapse a massive star, then visit Earth. The flash arrives first. Later, the ejecta push and heat the planet and strip its atmosphere.',
    parameters: [parameter('Star mass', 'Suns', 12, 8, 12, 20, 25, 35, 60, 120), parameter('Distance', 'AU', 60, 10, 30, 60, 100, 600, 6000)],
    prepare(world, mass, distance) {
      const launch = supernovaStar(star(world, mass), mass, distance)
      return { focus: launch.object.id, changes: [{ kind: 'add', ...launch }, { kind: 'supernova', id: launch.object.id }] }
    },
  },
  {
    name: 'Planet formation', icon: 'mercury', gear: 3,
    description: 'Start in a disk of rocky embryos. Lower side speeds favour mergers. Try faster passes and watch for pairs that stay in orbit.',
    parameters: [parameter('Embryos', '', 10, 4, 6, 8, 10, 12), parameter('Side speed', '% escape', 15, ...stirringLevels)],
    prepare(world, count, stirring) {
      return { focus: 'sun', span: diskEdge(count) * AU, formation: { ut: world.ut, count, stirring }, changes: [] }
    },
  },
  {
    name: 'Long orbits', icon: 'saturn', gear: 8,
    description: 'Follow Mercury and its neighbours for centuries. Each planet includes the mass of its moons. Watch how well the system conserves energy and angular momentum.',
    parameters: [parameter('Planets from the Sun', '', 8, 2, 4, 6, 8)],
    prepare(world, planets) {
      const last = world.states.filter(s => s.body.kind === 'planet')[planets - 1]!
      return { focus: 'sun', span: last.position.length(), planets, changes: [] }
    },
  },
  {
    name: 'Binary recoil', icon: 'reddwarf', gear: 4,
    description: 'A companion collapses beside the Sun. A negative kick opposes its motion. Compare −150 km/s and zero to see whether the pair stays bound.',
    parameters: [parameter('Star mass', 'Suns', 12, 8, 12, 20, 25, 30, 35), parameter('Kick along orbit', 'km/s', -150, ...kicks)],
    prepare(world, mass, kick) {
      const object = { ...star(world, mass), name: 'Vesper' }
      return { focus: 'sun', span: 1.4 * binaryDistance, changes: [
        { kind: 'add', object, ...orbitAround(world, 'sun', object, binaryDistance, 0, 0) },
        { kind: 'supernova', id: object.id, kick },
      ] }
    },
  },
  {
    name: 'Mass transfer', icon: 'sun', gear: 3,
    description: 'Lyra orbits close to the Sun. Above 100% fill it spills gas onto the Sun. Compare lighter and heavier donors to see how the orbit responds.',
    parameters: [parameter('Donor mass', 'Suns', 1.25, 0.8, 1, 1.25, 1.5), parameter('Roche lobe fill', '%', 112, ...lobeFills)],
    prepare(world, mass, fill) {
      const object = { ...star(world, mass), name: 'Lyra', radius: rocheRadius(transferDistance, mass) * fill / 100, temperature: 4350 }
      return { focus: 'sun', span: 1.75 * transferDistance, changes: [
        { kind: 'add', object, ...orbitAround(world, 'sun', object, transferDistance, 0, 0) },
      ] }
    },
  },
  {
    name: 'Planetary migration', icon: 'jupiter', gear: 6,
    description: 'Move Jupiter and its moons to a tighter orbit. Watch what happens to the inner planets.',
    parameters: [parameter('Orbit radius', 'AU', 1.5, 0.4, 0.75, 1, 1.5, 2, 3), parameter('Inclination', '°', 0, 0, 15, 30, 60, 90)],
    prepare(world, distance, inclination) {
      const orbit = orbitAround(world, 'sun', body('jupiter'), distance * AU, 0, inclination)
      return { focus: 'sun', span: Math.max(distance, 1.5) * AU, changes: [{ kind: 'move', id: 'jupiter', ...orbit, withMoons: true }] }
    },
  },
  {
    name: 'Earth without the Moon', icon: 'moon', gear: 6,
    description: 'Remove the Moon without pushing Earth. Follow the subtle change in Earth’s path around the Sun.',
    parameters: [],
    prepare: () => ({ focus: 'earth', radii: 7, changes: [{ kind: 'remove', id: 'moon' }] }),
  },
  {
    name: 'Planet Nine', icon: 'neptune', gear: 8,
    description: 'Place a hypothetical cold planet beyond Neptune. Explore its orbit and the pull it exerts on distant worlds.',
    parameters: [parameter('Planet mass', 'Earths', 5, 2, 5, 8, 10, 20), parameter('Orbit radius', 'AU', 400, 100, 200, 400, 600, 800)],
    prepare(world, mass, distance) {
      const object = { ...guest(world, body('neptune'))!, name: 'Planet Nine', gm: mass * EARTH_GM, radius: 6378 * mass ** 0.4, temperature: 30 }
      return { focus: object.id, radii: 6, changes: [{ kind: 'add', object, ...orbitAround(world, 'sun', object, distance * AU, 40, 20) }] }
    },
  },
  {
    name: 'Neptune’s ice ring', icon: 'neptune', gear: 3, study: 'rime',
    description: 'Send Rime, an icy moon, through Neptune’s tidal limit. Watch the debris spread into a bright ring. Try a 55,000 km pass to keep Rime intact.',
    parameters: [parameter('Periapsis', 'km', 31000, 30000, 31000, 35000, 40000, 45000, 55000),
      parameter('Moon density', 'g/cm³', 0.8, 0.6, 0.8, 1, 1.4, 1.8)],
    prepare: iceRing,
  },
  {
    name: 'Binary Venus', icon: 'venus', gear: 3, study: 'cinder',
    description: 'Pair Venus with a smaller rocky planet, Cinder. Change Cinder’s mass to move their shared centre of gravity from inside Venus into the space between them.',
    parameters: [parameter('Cinder mass', '% of Venus', 40, 5, 10, 20, 40, 60, 80),
      parameter('Separation', 'km', 40000, 25000, 30000, 40000, 50000, 60000)],
    prepare: binaryVenus,
  },
  {
    name: 'Rogue gas giant', icon: 'jupiter', gear: 3, study: 'nomad',
    description: 'Nomad sweeps past Mars on its way towards the Sun. Compare a close slingshot with a wide pass and see whether Mars stays in the Solar System.',
    parameters: [parameter('Nomad mass', 'Jupiters', 2, 0.5, 1, 2, 3, 5),
      parameter('Closest approach', 'km', 220000, 180000, 220000, 350000, 600000, 1200000, 3000000),
      parameter('Excess speed at Mars', 'km/s', 45, 35, 45, 60, 80)],
    prepare: rogueGiant,
  },
]

export const defaults = (scenario: Scenario) => [YEAR.initial, ...scenario.parameters.map((p) => p.initial)]
export const epoch = (year: number) => dateToUt(Date.UTC(year, 0, 1, 12))

/** Recreate the initial view from a recording's recipe, even after switching runs or reloading. */
export function scenarioSetup(scenario: Scenario, values: number[], instant?: number) {
  const [year, first = 0, second = 0, third = 0, fourth = 0] = values
  const world = new World()
  world.update(instant ?? epoch(year!), true)
  const { changes, formation, planets, ...view } = scenario.prepare(world, first, second, third, fourth)
  return { world, changes, formation, planets, view }
}

/** Build from an exact, independent ephemeris. The existing run is untouched until setup succeeds. */
export function prepareScenario(scenario: Scenario, values = defaults(scenario), instant?: number) {
  const { world, changes, formation, planets, view } = scenarioSetup(scenario, values, instant)
  const sim = new Sandbox(world, { formation, planets })
  // A constructed pair or a change of stellar type is one initial condition. Never replay a
  // half-built system or count the visitor's preparation as a physical capture.
  if (scenario.study) for (const change of changes) sim.change(change)
  const recipe = { name: scenario.name, values: values.slice() }
  if (scenario.study === 'bombardment') sim.bombardment = recipe.values
  const recording = sim.record()
  recording.recipe = recipe
  if (!scenario.study) for (const change of changes) sim.change(change)
  // Restart must include the last intervention, even when it produced only a supernova impact.
  recording.frames[recording.last]!.events.unshift({ kind: 'change', text: scenario.name, focus: view.focus })
  return { sim, view, start: recording.start }
}
