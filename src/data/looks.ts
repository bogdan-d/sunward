import type { Body, BodyId } from './bodies.ts'
import { madeOf } from '../sim/creation.ts'

type RGB = readonly [number, number, number]

/** Optical depths are for looking straight up from the ground; heights are in planet radii. */
export interface Air {
  top: number
  rayleigh: RGB
  rayleighHeight: number
  mie: RGB
  /** light the haze swallows instead of scattering */
  mieAbsorb: RGB
  mieHeight: number
  ozone?: RGB
  /** 0 scatters evenly, towards 1 throws light forwards */
  forward: number
  /** strength of repeatedly scattered light */
  bounce: number
}

export interface RingBand {
  /** km from the planet's centre */
  inner: number
  outer: number
  /** how much light it blocks seen face-on, 0..1 */
  opacity: number
}

export interface Rings {
  /** a measured profile in public/data, or bands to paint */
  source: string | readonly RingBand[]
  /** Loaded RGBA profile, shared with the ship’s particle sensors. */
  profile?: Uint8Array
  /** km */
  span: readonly [number, number]
  color?: RGB
  /** 1 for bright lumps of ice, 0 for fine dark dust */
  ice: number
  bright: number
  grain?: number
  arcs?: readonly [number, number, number]
}

export interface Look {
  shader: 'rock' | 'gas' | 'earth' | 'sun' | 'hole'
  /** texture name; `-relief` and `-surface` variants follow the same name */
  map: string
  /** width of the full-size map */
  size: number
  /** the average colour, for markers, orbits and the interface */
  color: string
  tint?: RGB
  /** range of the relief map in radii, exaggerated the same way its slopes are */
  relief?: number
  reliefMap?: string
  /** surface radii file for bodies that are not round */
  shape?: string
  rough?: number
  flow?: number
  stormy?: number
  air?: Air
  rings?: Rings
  /** what lies under the clouds, when radar or infrared has shown us */
  surface?: { map: string; label: string }
  /** no spacecraft has photographed it closely, so the surface is invented */
  imagined?: boolean
}

const dust = (inner: number, outer: number, opacity: number): RingBand => ({ inner, outer, opacity })

export const LOOKS: Partial<Record<BodyId, Look>> = {
  sun: { shader: 'sun', map: '', size: 0, color: '#ffd9a0' },
  mercury: { shader: 'rock', map: 'mercury', size: 8192, color: '#b5a898', relief: 0.0089, reliefMap: 'mercury-relief', tint: [1.0, 0.97, 0.93], rough: 1 },
  venus: {
    shader: 'gas', map: 'venus', size: 4096, color: '#f0d9a8', flow: 0.55, tint: [0.98, 0.95, 0.88],
    air: { top: 0.022, rayleigh: [0.02, 0.03, 0.05], rayleighHeight: 0.0022, mie: [0.55, 0.50, 0.40], mieAbsorb: [0.01, 0.04, 0.12], mieHeight: 0.0019, forward: 0.72, bounce: 0.55 },
    surface: { map: 'venus-surface', label: 'Radar view' },
  },
  earth: {
    shader: 'earth', map: 'earth', size: 8192, color: '#7fb0ea',
    air: { top: 0.030, rayleigh: [0.046, 0.108, 0.265], rayleighHeight: 0.0026, mie: [0.022, 0.022, 0.022], mieAbsorb: [0.002, 0.002, 0.002], mieHeight: 0.0009, ozone: [0.012, 0.034, 0.002], forward: 0.76, bounce: 0.5 },
  },
  moon: { shader: 'rock', map: 'moon', size: 8192, color: '#cfcac2', relief: 0.0215, reliefMap: 'moon-relief', tint: [0.86, 0.85, 0.83], rough: 1 },
  mars: {
    shader: 'rock', map: 'mars', size: 8192, color: '#e08f5c', relief: 0.028, reliefMap: 'mars-relief', rough: 1,
    air: { top: 0.040, rayleigh: [0.004, 0.006, 0.010], rayleighHeight: 0.0045, mie: [0.115, 0.080, 0.052], mieAbsorb: [0.004, 0.018, 0.040], mieHeight: 0.0042, forward: 0.68, bounce: 0.9 },
  },
  phobos: { shader: 'rock', map: 'phobos', size: 4096, color: '#a3917f', shape: 'phobos', rough: 0.8, tint: [0.72, 0.70, 0.68] },
  deimos: { shader: 'rock', map: 'deimos', size: 2048, color: '#b7a48f', shape: 'deimos', rough: 0.6, tint: [0.82, 0.80, 0.77] },

  ceres: { shader: 'rock', map: 'ceres', size: 4096, color: '#a9a39b', relief: 0.03, reliefMap: 'ceres-relief', rough: 1 },
  vesta: { shader: 'rock', map: 'vesta', size: 4096, color: '#b8ab9b', shape: 'vesta', rough: 1, tint: [1.2, 1.16, 1.1] },

  jupiter: {
    shader: 'gas', map: 'jupiter', size: 8192, color: '#e3b98b', flow: 1, stormy: 1,
    air: { top: 0.012, rayleigh: [0.03, 0.045, 0.07], rayleighHeight: 0.0013, mie: [0.05, 0.045, 0.035], mieAbsorb: [0.01, 0.02, 0.03], mieHeight: 0.0010, forward: 0.6, bounce: 0.8 },
    rings: { source: [dust(100000, 122400, 0.010), dust(122400, 129100, 0.045), dust(129100, 181350, 0.004)], span: [98000, 183000], color: [0.72, 0.52, 0.40], ice: 0, bright: 0.17 },
  },
  amalthea: { shader: 'rock', map: 'cratered', size: 2048, color: '#b0604a', shape: 'amalthea', reliefMap: 'cratered-relief', relief: 0.02, tint: [0.78, 0.40, 0.29], rough: 1, imagined: true },
  io: { shader: 'rock', map: 'io', size: 8192, color: '#f2e27a', rough: 0.7 },
  europa: { shader: 'rock', map: 'europa', size: 8192, color: '#e9dfd0', rough: 0.6 },
  ganymede: { shader: 'rock', map: 'ganymede', size: 8192, color: '#b7a792', rough: 0.8 },
  callisto: { shader: 'rock', map: 'callisto', size: 8192, color: '#94826e', rough: 0.8, tint: [1.15, 1.13, 1.1] },

  saturn: {
    shader: 'gas', map: 'saturn', size: 4096, color: '#f0d6a2', flow: 0.45, tint: [1.0, 0.86, 0.66],
    air: { top: 0.016, rayleigh: [0.02, 0.03, 0.045], rayleighHeight: 0.0020, mie: [0.07, 0.062, 0.045], mieAbsorb: [0.005, 0.015, 0.03], mieHeight: 0.0016, forward: 0.6, bounce: 0.8 },
    rings: { source: 'saturn-rings', span: [66900, 141000], ice: 1, bright: 1.25, grain: 0.5 },
  },
  mimas: { shader: 'rock', map: 'mimas', size: 4096, color: '#d5d2cc', shape: 'mimas', rough: 0.8, tint: [1.15, 1.15, 1.15] },
  enceladus: { shader: 'rock', map: 'enceladus', size: 8192, color: '#f3f7fa', rough: 0.4 },
  tethys: { shader: 'rock', map: 'tethys', size: 4096, color: '#dedad2', rough: 0.8 },
  dione: { shader: 'rock', map: 'dione', size: 4096, color: '#d2cec6', rough: 0.8 },
  rhea: { shader: 'rock', map: 'rhea', size: 4096, color: '#cfcac0', rough: 0.8 },
  titan: {
    shader: 'gas', map: '', size: 1, color: '#e9b04f', tint: [0.80, 0.50, 0.17], flow: 0,
    air: { top: 0.20, rayleigh: [0.006, 0.012, 0.024], rayleighHeight: 0.045, mie: [0.42, 0.27, 0.10], mieAbsorb: [0.02, 0.16, 0.42], mieHeight: 0.018, forward: 0.62, bounce: 0.75 },
    surface: { map: 'titan-surface', label: 'Infrared view' },
  },
  hyperion: { shader: 'rock', map: 'sponge', size: 2048, color: '#c4ab8c', shape: 'hyperion', reliefMap: 'sponge-relief', relief: 0.05, tint: [0.98, 0.85, 0.70], rough: 1, imagined: true },
  iapetus: { shader: 'rock', map: 'iapetus', size: 4096, color: '#a89c8b', rough: 0.8, tint: [1.1, 1.08, 1.05] },
  phoebe: { shader: 'rock', map: 'phoebe', size: 2048, color: '#7d756c', shape: 'phoebe', rough: 0.9 },

  uranus: {
    shader: 'gas', map: 'uranus', size: 2048, color: '#a9dce2', flow: 0.2,
    air: { top: 0.030, rayleigh: [0.025, 0.09, 0.12], rayleighHeight: 0.0042, mie: [0.03, 0.04, 0.04], mieAbsorb: [0.09, 0.01, 0.0], mieHeight: 0.0030, forward: 0.5, bounce: 0.8 },
    rings: {
      source: [
        dust(26840, 34900, 0.004), dust(37000, 39500, 0.010),
        ...([[41838, 60, 0.26], [42234, 60, 0.36], [42571, 60, 0.26], [44718, 70, 0.34], [45661, 75, 0.30], [47176, 60, 0.30], [47627, 60, 0.30], [48300, 65, 0.36], [50024, 50, 0.10], [51149, 110, 0.78]] as const)
          .map(([r, half, o]) => dust(r - half, r + half, o)),
      ],
      span: [26000, 52000], color: [0.30, 0.30, 0.31], ice: 0.5, bright: 1.5,
    },
  },
  miranda: { shader: 'rock', map: 'miranda', size: 2048, color: '#c3c3c1', rough: 1, tint: [1.25, 1.25, 1.24] },
  ariel: { shader: 'rock', map: 'ariel', size: 2048, color: '#cfcac3', rough: 1, tint: [1.2, 1.2, 1.18] },
  umbriel: { shader: 'rock', map: 'umbriel', size: 2048, color: '#8b8a8c', rough: 1, tint: [1.2, 1.2, 1.2] },
  titania: { shader: 'rock', map: 'titania', size: 2048, color: '#c4b3a7', rough: 1, tint: [1.2, 1.18, 1.15] },
  oberon: { shader: 'rock', map: 'oberon', size: 2048, color: '#b09d92', rough: 1, tint: [1.25, 1.2, 1.15] },

  neptune: {
    shader: 'gas', map: 'neptune', size: 4096, color: '#7fb0ee', flow: 0.8,
    air: { top: 0.030, rayleigh: [0.018, 0.075, 0.17], rayleighHeight: 0.0040, mie: [0.02, 0.03, 0.04], mieAbsorb: [0.12, 0.02, 0.0], mieHeight: 0.0030, forward: 0.5, bounce: 0.8 },
    rings: { source: [dust(41000, 43000, 0.010), dust(53080, 53320, 0.10), dust(53200, 57200, 0.012), dust(57100, 57300, 0.03), dust(62780, 63080, 0.13)], span: [40000, 64000], color: [0.50, 0.44, 0.42], ice: 0.1, bright: 0.9, arcs: [0.0, 0.26, 0.58] },
  },
  proteus: { shader: 'rock', map: 'cratered', size: 2048, color: '#8d8a88', shape: 'proteus', reliefMap: 'cratered-relief', relief: 0.02, tint: [0.52, 0.51, 0.50], rough: 1, imagined: true },
  triton: {
    shader: 'rock', map: 'triton', size: 4096, color: '#e8d5cb', rough: 0.6,
    air: { top: 0.045, rayleigh: [0.001, 0.002, 0.004], rayleighHeight: 0.010, mie: [0.004, 0.004, 0.005], mieAbsorb: [0, 0, 0], mieHeight: 0.007, forward: 0.7, bounce: 0.4 },
  },
  nereid: { shader: 'rock', map: 'cratered', size: 2048, color: '#a5a3a0', shape: 'nereid', reliefMap: 'cratered-relief', relief: 0.02, tint: [0.72, 0.71, 0.70], rough: 1, imagined: true },

  pluto: {
    shader: 'rock', map: 'pluto', size: 4096, color: '#dcc0a2', rough: 0.7,
    air: { top: 0.17, rayleigh: [0.0014, 0.0036, 0.0090], rayleighHeight: 0.040, mie: [0.004, 0.006, 0.010], mieAbsorb: [0, 0, 0], mieHeight: 0.030, forward: 0.72, bounce: 0.3 },
  },
  charon: { shader: 'rock', map: 'charon', size: 4096, color: '#b9b2ab', rough: 0.8 },
  nix: { shader: 'rock', map: 'cratered', size: 2048, color: '#cfc7bd', shape: 'nix', reliefMap: 'cratered-relief', relief: 0.02, tint: [1.05, 1.0, 0.94], rough: 1, imagined: true },
  hydra: { shader: 'rock', map: 'cratered', size: 2048, color: '#d5d3cf', shape: 'hydra', reliefMap: 'cratered-relief', relief: 0.02, tint: [1.1, 1.09, 1.07], rough: 1, imagined: true },

  haumea: {
    shader: 'rock', map: 'frosted', size: 2048, color: '#e8e6e4', shape: 'haumea', reliefMap: 'frosted-relief', relief: 0.01, tint: [1.0, 0.99, 0.98], rough: 0.7, imagined: true,
    rings: { source: [dust(2252, 2322, 0.5)], span: [2200, 2374], color: [0.6, 0.58, 0.56], ice: 0.7, bright: 1 },
  },
  makemake: { shader: 'rock', map: 'frosted', size: 2048, color: '#d9a78a', reliefMap: 'frosted-relief', relief: 0.01, tint: [0.98, 0.74, 0.58], rough: 0.7, imagined: true },
  eris: { shader: 'rock', map: 'frosted', size: 2048, color: '#f1efec', reliefMap: 'frosted-relief', relief: 0.01, tint: [1.1, 1.09, 1.07], rough: 0.7, imagined: true },

  apophis: { shader: 'rock', map: 'cratered', size: 2048, color: '#ff9f7a', shape: 'nucleus', reliefMap: 'cratered-relief', relief: 0.02, tint: [0.62, 0.52, 0.43], rough: 1, imagined: true },

  halley: { shader: 'rock', map: 'cratered', size: 2048, color: '#a7d8ff', shape: 'nucleus', reliefMap: 'cratered-relief', relief: 0.02, tint: [0.22, 0.20, 0.19], rough: 1, imagined: true },
  encke: { shader: 'rock', map: 'cratered', size: 2048, color: '#a7d8ff', shape: 'nucleus', reliefMap: 'cratered-relief', relief: 0.02, tint: [0.22, 0.20, 0.19], rough: 1, imagined: true },
  halebopp: { shader: 'rock', map: 'cratered', size: 2048, color: '#a7d8ff', shape: 'nucleus', reliefMap: 'cratered-relief', relief: 0.02, tint: [0.22, 0.20, 0.19], rough: 1, imagined: true },
  atlas: { shader: 'rock', map: 'cratered', size: 2048, color: '#a7f0d8', shape: 'nucleus', reliefMap: 'cratered-relief', relief: 0.02, tint: [0.24, 0.20, 0.17], rough: 1, imagined: true },

  straycomet: { shader: 'rock', map: 'cratered', size: 2048, color: '#a7d8ff', shape: 'nucleus', reliefMap: 'cratered-relief', relief: 0.02, tint: [0.22, 0.20, 0.19], rough: 1 },
  strayplanet: {
    shader: 'rock', map: 'frosted', size: 2048, color: '#c79bff', reliefMap: 'frosted-relief', relief: 0.01, tint: [0.62, 0.46, 0.80], rough: 1,
    air: { top: 0.05, rayleigh: [0.10, 0.05, 0.16], rayleighHeight: 0.0045, mie: [0.05, 0.04, 0.05], mieAbsorb: [0.004, 0.006, 0.002], mieHeight: 0.003, forward: 0.7, bounce: 0.7 },
  },
  reddwarf: { shader: 'sun', map: '', size: 0, color: '#ff6a3c' },
  blackhole: { shader: 'hole', map: '', size: 0, color: '#ffb58a' },
}

/** Colours for things without a surface of their own. */
export const colorOf = (id: BodyId): string => LOOKS[id]?.color ?? '#9fd6c4'

/** The look of a body: its own if it was invented, or else that of the world whose surface it has. */
export const lookOf = (b: Body): Look | undefined => b.world ? madeOf(b.world).look : LOOKS[b.template ?? b.id]
export const toneOf = (b: Body): string => lookOf(b)?.color ?? '#9fd6c4'
