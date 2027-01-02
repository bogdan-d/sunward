import { Vector3 } from 'three'
import { horizon } from './accretion.ts'
import { ADDITIONS, body, type Body, type BodyId, type Template } from '../data/bodies.ts'
import type { World } from './world.ts'
import type { Gravity } from './relativity.ts'
import type { ImpactPlan } from './impact-plan.ts'

export const EARTH_GM = body('earth').gm!, SOLAR_GM = body('sun').gm!
/** Convert GM / radius³ to mean density in g/cm³. */
export const DENSITY = 3 / (4 * Math.PI * 6.6743e-8)

export interface Preset {
  name: string
  template: Template
  gm: number
  radius: number
  day: number
  material: string
  temperature: number
}

export const PRESETS: readonly Preset[] = [
  { name: 'Comet', template: 'straycomet', gm: 0.00007, radius: 8, day: 0.9, material: 'Ice and dust', temperature: 120 },
  { name: 'Asteroid', template: 'vesta', gm: 0.7, radius: 95, day: 0.4, material: 'Rock', temperature: 180 },
  { name: 'Moon', template: 'moon', gm: 4902.8, radius: 1737.4, day: 27.32, material: 'Rock', temperature: 250 },
  { name: 'Rocky planet', template: 'strayplanet', gm: 2.2e6, radius: 9600, day: 0.8, material: 'Rock and iron', temperature: 290 },
  { name: 'Gas giant', template: 'jupiter', gm: 1.26686534e8, radius: 71492, day: 0.414, material: 'Hydrogen and helium', temperature: 165 },
  { name: 'Brown dwarf', template: 'reddwarf', gm: 0.05 * SOLAR_GM, radius: 68000, day: 0.35, material: 'Hydrogen and helium', temperature: 1400 },
  { name: 'Red dwarf', template: 'reddwarf', gm: 2e10, radius: 139000, day: 20, material: 'Plasma', temperature: 3200 },
  { name: 'Star', template: 'sun', gm: SOLAR_GM, radius: 695700, day: 25.38, material: 'Plasma', temperature: 5772 },
  { name: 'Neutron star', template: 'sun', gm: 1.4 * SOLAR_GM, radius: 12, day: 0.00001, material: 'Neutron-rich matter', temperature: 600000 },
  { name: 'Black hole', template: 'blackhole', gm: 1.32712e12, radius: 30, day: 1, material: 'Black hole', temperature: 0 },
  { name: 'Custom object', template: 'mars', gm: EARTH_GM, radius: 6378, day: 1, material: 'Rock', temperature: 280 },
]

export const templateOf = (b: Body) => b.template ?? (b.id as Template)
export const isHole = (b: Body) => templateOf(b) === 'blackhole'
export function planetOrRock(b: Body) {
  return !!b.gm && b.kind !== 'craft' && !['sun', 'reddwarf', 'blackhole'].includes(templateOf(b))
}

export { horizon }

export function axialTilt(world: World, b: Body) {
  const pole = new Vector3(0, 1, 0).applyQuaternion(world.get(b.id).spin)
  return b.tilt ?? Math.acos(Math.max(-1, Math.min(1, pole.y))) * 180 / Math.PI
}

export function collapsedSun(world: World) {
  const sun = world.get('sun')
  if (!sun.exists || !sun.body.gm) return null
  const hole = guest(world, PRESETS.find((p) => p.template === 'blackhole')!)
  return hole && { ...hole, gm: sun.body.gm, radius: horizon(sun.body.gm) }
}

/** One free identity per addition, independent of the surface used to draw it. */
export function guest(world: World, source: Preset | Body): Body | null {
  const template = 'id' in source ? templateOf(source) : source.template
  const free = (id: BodyId) => !world.get(id).exists
  const id = body(template).kind === 'guest' && free(template) ? template
    : ADDITIONS.findLast((b) => b.kind === 'guest' && free(b.id))?.id
  if (!id) return null
  const base = 'id' in source ? `${source.name} copy` : source.name
  const names = new Set(world.states.filter((s) => s.exists).map((s) => s.body.name))
  let name = base
  for (let i = 2; names.has(name); i++) name = `${base} ${i}`
  const { gm, radius, material, temperature } = source
  const tilt = 'id' in source ? axialTilt(world, source) : 0
  const day = source.day ?? ('id' in source ? world.orbit(source.id)?.period : undefined)
  const environment = 'id' in source ? source.environment : undefined
  const scar = 'id' in source ? source.scar : undefined
  const spinAxis = 'id' in source ? source.spinAxis : undefined
  const made = 'id' in source ? source.world : undefined
  return { id, template, kind: 'guest', name, gm, radius: template === 'blackhole' ? horizon(gm!) : radius, day: Number.isFinite(day) ? day : 0, material, temperature, tilt, spinAxis, environment, scar, ...(made && { world: made }) }
}

export type Change =
  | { kind: 'gravity'; model: Gravity }
  | { kind: 'supernova'; id: BodyId; kick?: number }
  | { kind: 'evolve'; id: BodyId; age?: number; rate?: number }
  | { kind: 'add'; object: Body; at: Vector3; velocity: Vector3; plan?: ImpactPlan }
  | { kind: 'edit'; id: BodyId; values: Pick<Body, 'gm' | 'radius' | 'day' | 'tilt' | 'temperature' | 'material' | 'environment'> }
  | { kind: 'move'; id: BodyId; at: Vector3; velocity?: Vector3; withMoons?: boolean }
  | { kind: 'push'; id: BodyId; delta: Vector3 }
  | { kind: 'remove'; id: BodyId }
  | { kind: 'collapse'; id: 'sun'; object: Body }

/** Ecliptic longitude and latitude in degrees. */
export function direction(longitude: number, latitude = 0) {
  const a = longitude * Math.PI / 180, b = latitude * Math.PI / 180
  return new Vector3(Math.cos(a) * Math.cos(b), Math.sin(b), -Math.sin(a) * Math.cos(b))
}

/** Leave room for another object when repeating a placement while paused. */
export function openLongitude(world: World, host: BodyId, object: Body, distance: number, start = 0) {
  for (let angle = start; angle < start + 360; angle += 15) {
    const at = direction(angle).multiplyScalar(distance).add(world.get(host).position)
    if (!world.states.some((s) => s.exists && s.body.id !== object.id && s.position.distanceTo(at) <= s.body.radius + object.radius)) return angle
  }
  return start
}

/** Circular speed is relative to the moving host and includes both masses. */
export function orbitAround(world: World, host: BodyId, object: Body, distance: number, longitude: number, inclination: number) {
  const ref = world.get(host), radial = direction(longitude)
  const speed = Math.sqrt(((ref.body.gm ?? 0) + (object.gm ?? 0)) / distance)
  const velocity = direction(longitude + 90, inclination).multiplyScalar(speed).add(world.velocity(host))
  return { at: radial.multiplyScalar(distance).add(ref.position), velocity }
}

export function relativeVelocity(world: World, b: Body) {
  const relative = world.velocity(b.id)
  if (b.parent) relative.sub(world.velocity(b.parent))
  return relative
}

export function massLabel(gm: number) {
  if (!gm) return 'Test particle'
  const value = gm >= SOLAR_GM * 0.01 ? gm / SOLAR_GM : gm / EARTH_GM
  const unit = gm >= SOLAR_GM * 0.01 ? 'Sun' : 'Earth'
  return `${+value.toPrecision(4)} × ${unit}`
}
