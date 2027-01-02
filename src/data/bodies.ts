import type { StellarTrack } from '../sim/stellar.ts'
import type { Blast } from '../sim/supernova.ts'
import type { Environment } from '../sim/environment.ts'
import type { Creation } from '../sim/creation.ts'

/**
 * The catalogue. Radii are equatorial and in km, gravity (`gm`) in km^3/s^2, `day` is the sidereal
 * rotation in days (negative when retrograde). A moon without a `day` keeps one face to its planet.
 * Parents are listed before the things that orbit them.
 */
export type Kind = 'star' | 'planet' | 'dwarf' | 'asteroid' | 'moon' | 'comet' | 'craft' | 'guest'

interface Spec {
  id: string
  name: string
  kind: Kind
  parent?: string
  radius: number
  flattening?: number
  gm?: number
  day?: number
  /** IAU north pole (right ascension, declination) and prime meridian at J2000, degrees */
  pole?: readonly [ra: number, dec: number, w: number]
}

const catalogue = [
  { id: 'sun', name: 'Sun', kind: 'star', radius: 695700, gm: 1.32712440018e11, day: 25.38 },

  { id: 'mercury', name: 'Mercury', kind: 'planet', radius: 2440.5, flattening: 0.0009, gm: 22031.87, day: 58.6462 },
  { id: 'venus', name: 'Venus', kind: 'planet', radius: 6051.8, gm: 324858.59, day: -243.0226 },
  { id: 'earth', name: 'Earth', kind: 'planet', radius: 6378.14, flattening: 0.003353, gm: 398600.44, day: 0.99726968 },
  { id: 'moon', name: 'Moon', kind: 'moon', parent: 'earth', radius: 1737.4, gm: 4902.8, day: 27.321661 },
  { id: 'mars', name: 'Mars', kind: 'planet', radius: 3396.19, flattening: 0.00589, gm: 42828.38, day: 1.02595676 },
  { id: 'phobos', name: 'Phobos', kind: 'moon', parent: 'mars', radius: 11.08, gm: 0.000711 },
  { id: 'deimos', name: 'Deimos', kind: 'moon', parent: 'mars', radius: 6.2, gm: 0.0000985 },

  { id: 'ceres', name: 'Ceres', kind: 'dwarf', radius: 482.1, flattening: 0.0749, gm: 62.63, day: 0.37809042, pole: [291.42, 66.76, 170.65] },
  { id: 'vesta', name: 'Vesta', kind: 'asteroid', radius: 283.6, flattening: 0.2125, gm: 17.29, day: 0.22258874, pole: [309.03, 42.24, 285.39] },

  { id: 'apophis', name: 'Apophis', kind: 'asteroid', radius: 0.17, day: 1.275 },

  { id: 'jupiter', name: 'Jupiter', kind: 'planet', radius: 71492, flattening: 0.06487, gm: 1.26686534e8, day: 0.41353832 },
  { id: 'amalthea', name: 'Amalthea', kind: 'moon', parent: 'jupiter', radius: 83.5 },
  { id: 'io', name: 'Io', kind: 'moon', parent: 'jupiter', radius: 1821.6, gm: 5959.9 },
  { id: 'europa', name: 'Europa', kind: 'moon', parent: 'jupiter', radius: 1560.8, gm: 3202.7 },
  { id: 'ganymede', name: 'Ganymede', kind: 'moon', parent: 'jupiter', radius: 2631.2, gm: 9887.8 },
  { id: 'callisto', name: 'Callisto', kind: 'moon', parent: 'jupiter', radius: 2410.3, gm: 7179.3 },

  { id: 'saturn', name: 'Saturn', kind: 'planet', radius: 60268, flattening: 0.09796, gm: 3.7931206e7, day: 0.44400926 },
  { id: 'mimas', name: 'Mimas', kind: 'moon', parent: 'saturn', radius: 198.2, gm: 2.503 },
  { id: 'enceladus', name: 'Enceladus', kind: 'moon', parent: 'saturn', radius: 252.1, gm: 7.21 },
  { id: 'tethys', name: 'Tethys', kind: 'moon', parent: 'saturn', radius: 531.1, gm: 41.21 },
  { id: 'dione', name: 'Dione', kind: 'moon', parent: 'saturn', radius: 561.4, gm: 73.12 },
  { id: 'rhea', name: 'Rhea', kind: 'moon', parent: 'saturn', radius: 763.8, gm: 153.94 },
  { id: 'titan', name: 'Titan', kind: 'moon', parent: 'saturn', radius: 2574.7, gm: 8978.14 },
  { id: 'hyperion', name: 'Hyperion', kind: 'moon', parent: 'saturn', radius: 135, gm: 0.37, day: 4.9 },
  { id: 'iapetus', name: 'Iapetus', kind: 'moon', parent: 'saturn', radius: 746, flattening: 0.046, gm: 120.51 },
  { id: 'phoebe', name: 'Phoebe', kind: 'moon', parent: 'saturn', radius: 106.5, gm: 0.553, day: 0.38641, pole: [356.9, 77.8, 178.58] },

  { id: 'uranus', name: 'Uranus', kind: 'planet', radius: 25559, flattening: 0.02293, gm: 5.7939512e6, day: -0.71833333 },
  { id: 'miranda', name: 'Miranda', kind: 'moon', parent: 'uranus', radius: 235.8, gm: 4.3 },
  { id: 'ariel', name: 'Ariel', kind: 'moon', parent: 'uranus', radius: 578.9, gm: 83.5 },
  { id: 'umbriel', name: 'Umbriel', kind: 'moon', parent: 'uranus', radius: 584.7, gm: 85.1 },
  { id: 'titania', name: 'Titania', kind: 'moon', parent: 'uranus', radius: 788.9, gm: 226.9 },
  { id: 'oberon', name: 'Oberon', kind: 'moon', parent: 'uranus', radius: 761.4, gm: 205.3 },

  { id: 'neptune', name: 'Neptune', kind: 'planet', radius: 24764, flattening: 0.01708, gm: 6.8350995e6, day: 0.67125 },
  { id: 'proteus', name: 'Proteus', kind: 'moon', parent: 'neptune', radius: 210 },
  { id: 'triton', name: 'Triton', kind: 'moon', parent: 'neptune', radius: 1353.4, gm: 1428.5 },
  { id: 'nereid', name: 'Nereid', kind: 'moon', parent: 'neptune', radius: 170, day: 0.48 },

  { id: 'pluto', name: 'Pluto', kind: 'dwarf', radius: 1188.3, gm: 869.3, day: 6.3872304 },
  { id: 'charon', name: 'Charon', kind: 'moon', parent: 'pluto', radius: 606, gm: 105.9 },
  { id: 'nix', name: 'Nix', kind: 'moon', parent: 'pluto', radius: 19, day: -1.829 },
  { id: 'hydra', name: 'Hydra', kind: 'moon', parent: 'pluto', radius: 19, day: 0.4295 },

  { id: 'haumea', name: 'Haumea', kind: 'dwarf', radius: 774, gm: 267.4, day: 0.16314, pole: [285.1, -10.6, 0] },
  { id: 'makemake', name: 'Makemake', kind: 'dwarf', radius: 715, gm: 180, day: 0.9511, pole: [330, 60, 0] },
  { id: 'eris', name: 'Eris', kind: 'dwarf', radius: 1163, gm: 1099, day: 15.786, pole: [300, 28, 0] },

  { id: 'halley', name: 'Halley’s Comet', kind: 'comet', radius: 5.5, day: 2.2 },
  { id: 'encke', name: 'Comet Encke', kind: 'comet', radius: 2.4, day: 0.46 },
  { id: 'halebopp', name: 'Comet Hale–Bopp', kind: 'comet', radius: 30, day: 0.472 },
  { id: 'atlas', name: '3I/ATLAS', kind: 'comet', radius: 1.3, day: 0.67 },

  { id: 'voyager1', name: 'Voyager 1', kind: 'craft', radius: 0.006 },
  { id: 'voyager2', name: 'Voyager 2', kind: 'craft', radius: 0.006 },
  { id: 'newhorizons', name: 'New Horizons', kind: 'craft', radius: 0.0014 },
  { id: 'pioneer10', name: 'Pioneer 10', kind: 'craft', radius: 0.0015 },
  { id: 'pioneer11', name: 'Pioneer 11', kind: 'craft', radius: 0.0015 },

  // not really there: they appear only when someone throws them in
  { id: 'straycomet', name: 'Your comet', kind: 'guest', radius: 8, gm: 0.00007, day: 0.9 },
  { id: 'strayplanet', name: 'Your planet', kind: 'guest', radius: 9600, gm: 2.2e6, day: 0.8 },
  { id: 'reddwarf', name: 'Red dwarf', kind: 'guest', radius: 139000, gm: 2.0e10, day: 20 },
  { id: 'blackhole', name: 'Black hole', kind: 'guest', radius: 30, gm: 1.32712e12, day: 1 },
] as const satisfies readonly Spec[]

export type Template = (typeof catalogue)[number]['id']
export type BodyId = Template | `guest${number}`

export interface Body extends Spec {
  id: BodyId
  parent?: BodyId
  /** Original surface to use for a new instance. */
  template?: Template
  /** the star system it belongs to, if that is not ours */
  system?: string
  /** what its surface is made from, if nobody has seen it */
  world?: Creation
  tilt?: number
  /** Pole of a remnant in scene axes, including the direction of the impact. */
  spinAxis?: number[]
  temperature?: number
  environment?: Environment
  /** Largest surviving impact basin, fixed in the rotating surface frame. */
  scar?: { site: number[]; radius: number; ut?: number }
  material?: string
  remnant?: 'core' | 'fragment'
  stellar?: StellarTrack
  blast?: Blast
}

// The marker and headset label buffers have a fixed size. Only active guests need a mesh or physics.
const slots = Array.from({ length: 24 }, (_, i): Body => ({ id: `guest${i}`, kind: 'guest', name: 'New object', radius: 1 }))
export const ADDITIONS: readonly Body[] = [...catalogue, ...slots.slice(0, 12)]
/** Reserve identities for debris so a breakup never takes away the user's last throw. */
export const FRAGMENTS = slots.slice(12)
export const BODIES: readonly Body[] = [...ADDITIONS, ...FRAGMENTS]

const byId = new Map<BodyId, Body>(BODIES.map((b) => [b.id, b]))

export const body = (id: BodyId): Body => byId.get(id)!

export const isBodyId = (id: string): id is BodyId => byId.has(id as BodyId)

export const moonsOf = (id: BodyId): Body[] => BODIES.filter((b) => b.parent === id)

/** The name as it reads in a sentence: Mars, the Moon, the red dwarf, your comet. */
export function called(id: BodyId): string {
  const { name, kind } = body(id)
  if (id === 'sun' || id === 'moon') return `the ${name}`
  if (kind === 'guest') return name.startsWith('Your') ? name.toLowerCase() : `the ${name.toLowerCase()}`
  return name
}

/** The planet a moon belongs to, or the body itself. */
export const systemOf = (id: BodyId): BodyId => body(id).parent ?? id
