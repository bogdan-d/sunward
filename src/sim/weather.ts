import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import type { Body, BodyId } from '../data/bodies.ts'
import { datum, landable, type Heights } from './elevation.ts'
import { conditions } from './environment.ts'
import { tripBlock } from './expeditions.ts'
import { direction } from './experiment.ts'
import { surfaceMotion } from './hazards.ts'
import { sourcesAt } from './light.ts'
import type { Ship } from './ship.ts'
import { Site } from './site.ts'
import type { State } from './world.ts'

export const WEATHER = ['Local', 'Clear', 'Storm'] as const
export type WeatherMode = typeof WEATHER[number]
export const variableWeather = (id: BodyId) => id === 'earth' || id === 'mars' || id === 'titan'
export const PASSES = [
  { title: 'Earth reentry', id: 'earth', height: 128, pitch: 21 },
  { title: 'Thunderheads', id: 'earth', height: 1.1, pitch: 6, mode: 'Storm' },
  { title: 'Ocean skim', id: 'earth', height: .09, pitch: 10, mode: 'Clear' },
  { title: 'Dust devils', id: 'mars', height: .07, pitch: 6, mode: 'Storm' },
  { title: 'Valles Marineris', id: 'mars', height: .55, pitch: .85, mode: 'Storm' },
  { title: 'Clouds of Venus', id: 'venus', height: 75, pitch: 14 },
  { title: 'Methane rain', id: 'titan', height: .12, pitch: 8, mode: 'Storm' },
  { title: 'Great Red Spot', id: 'jupiter', height: 14600, pitch: 58 },
] as const
export type Pass = typeof PASSES[number]

// The centre on Sunward's Jupiter texture, in equirectangular map coordinates.
export const RED_SPOT = [.355, .377, .026, .035] as const
/** The volcano on Io, in the axes of the moon. */
export const PELE = direction(104.7, -18.7)
const axis = new Vector3(), local = new Vector3(), inverse = new Quaternion()
const { smoothstep } = MathUtils

// Five MOLA cells west between the scarps. The sight points at the landing
// site while the initial flight path clears the saddle above it.
const mouth = direction(-64.9375, -13.5625), landing = direction(-65.5625, -13.5625)
const west = landing.clone().sub(mouth).normalize()
const middle = mouth.clone().add(landing).normalize()
const halfSpan = landing.dot(west)

/** Two banks of blowing dust with sheltered stretches between. Keep them in
 * the terrain frame so gusts, visibility and a resumed flight agree. */
export const canyon = {
  west,
  weight(up: Vector3) {
    return 1 - smoothstep(up.distanceToSquared(middle), halfSpan ** 2, 3 * halfSpan ** 2)
  },
  // The banks lie at -1 and +1, halfway from the centre to each end.
  position(up: Vector3, ut: number) {
    return 2 * up.dot(west) / halfSpan + .15 * Math.sin(240 * ut)
  },
}

export function oblateClouds(s: State) {
  const { id } = s.body
  return id === 'jupiter' || id === 'saturn' || id === 'uranus' || id === 'neptune'
}

/** Radius along a ray in world axes. At the Red Spot a spherical
 * collision boundary would stop a descent hundreds of km above the deck. */
export function cloudRadius(s: State, offset: Vector3) {
  if (!oblateClouds(s)) return s.body.radius
  return datum(s.body, local.copy(offset).normalize().applyQuaternion(inverse.copy(s.spin).invert()))
}

/** Map an oblate cloud boundary to a sphere for the swept collision test. */
export function stretchPole(s: State, v: Vector3) {
  axis.set(0, 1, 0).applyQuaternion(s.spin)
  return v.addScaledVector(axis, v.dot(axis) * (1 / (1 - (s.body.flattening ?? 0)) - 1))
}

/** Smooth, moving fronts in body coordinates. The switch is local to
 * each world and cannot conjure rain after an experiment dries Earth. */
export function stormAt(body: Body, up: Vector3, ut: number, mode: WeatherMode) {
  if (mode === 'Clear') return 0
  const atmosphere = conditions(body)
  if (atmosphere && !atmosphere.pressure) return 0
  const wet = body.id === 'earth' && atmosphere
    ? smoothstep(atmosphere.vapour, 0, 12) * smoothstep(atmosphere.liquid, 0, 1e4) : 1
  if (mode === 'Storm') {
    if (body.id !== 'mars') return wet
    const weight = canyon.weight(up)
    if (!weight) return 1
    const gap = Math.abs(Math.abs(canyon.position(up, ut)) - 1)
    return 1 - .82 * weight * smoothstep(gap, .11, .78)
  }
  const t = ut * (body.id === 'titan' ? .067 : 1)
  const front = Math.sin(1.38 * t + 6 * up.x - 3 * up.z) + .62 * Math.sin(.39 * t + 4 * up.y + 2 * up.z)
  return wet * smoothstep(front, body.id === 'titan' ? 1.25 : .59, 1.56)
}

export function canFlyPass(ship: Ship, pass: Pass) {
  if (pass.title === 'Valles Marineris' && tripBlock(ship, pass)) return false
  const state = ship.world.get(pass.id)
  if (!ship.canJump || ship.surveying || ship.planning || ship.weapons.drill || !state.exists || state.body.remnant) return false
  if (pass.id === 'jupiter') return !ship.systems.simulation
  const air = conditions(state.body)
  return landable(state) && (!air || air.pressure > 0 && (pass.id !== 'earth' || air.liquid > 0))
}

/** Pick a sunlit ocean with enough uninterrupted water for the glide.
 * Sample the actual grid, so rotation and the time of day are respected. */
function ocean(sun: Vector3, map: Heights) {
  let best = -Infinity, up = direction(-135, 0)
  for (let lat = -52; lat <= 52; lat += 8) for (let lon = -180; lon < 180; lon += 8) {
    const p = direction(lon, lat)
    if (map.at(p) !== 0) continue
    const light = p.dot(sun), score = -Math.abs(light - .45) - Math.abs(lat) * .001
    if (score <= best) continue
    const path = new Vector3().crossVectors(new Vector3(0, 1, 0), p).normalize()
    if ([1, 2, 3, 4, 5].some(d => map.at(p.clone().addScaledVector(path, d * .015).normalize()) !== 0)) continue
    best = score
    up = p
  }
  return up
}

/** A local starting pose for an optional flight shortcut. It never advances
 * the calendar or replaces an ongoing experiment. */
export function startPass(ship: Ship, pass: Pass, heights?: Heights) {
  const { host, ground, arcade } = ship
  if (host.body.id !== pass.id || (pass.id === 'jupiter' && ship.systems.simulation)) return
  const valles = pass.title === 'Valles Marineris'
  if (valles && (!heights || !ground)) return
  const lamp = sourcesAt(ship.world, host.position)[0]?.source
  const sun = lamp ? lamp.position.clone().sub(host.position).normalize().applyQuaternion(inverse.copy(host.spin).invert()) : new Vector3(1, 0, 0)
  let up = sun.clone().applyAxisAngle(axis.set(0, 1, 0), -.95)
  if (pass.id === 'earth' && heights) up = ocean(sun, heights)
  if ('mode' in pass) ship.weather[pass.id] = pass.mode
  if (ground) ground.heights = heights
  const path = new Vector3().crossVectors(axis, up).normalize()
  if (!path.lengthSq()) path.set(1, 0, 0)
  if (valles) {
    ship.external = ship.prefersChase
    up.copy(mouth)
    path.copy(landing).projectOnPlane(up).normalize()
  } else if (pass.id === 'mars') path.applyAxisAngle(up, .68)
  const pitch = pass.pitch * Math.PI / 180
  if (pass.id === 'jupiter') {
    // Surface coordinates are stretched with Jupiter's polar axis.
    up = direction(360 * (RED_SPOT[0] - .5), 180 * (RED_SPOT[1] - .5))
    up.y *= 1 - host.body.flattening!
    up.normalize()
    up.applyAxisAngle(axis, -.14)
    path.crossVectors(axis, up).normalize()
  }
  const radius = ground ? ground.radius(up) + ground.bottom(false) : datum(host.body, up)
  up.applyQuaternion(host.spin)
  path.applyQuaternion(host.spin).multiplyScalar(Math.cos(pitch)).addScaledVector(up, -Math.sin(pitch))
  const offset = up.clone().multiplyScalar(radius + pass.height)
  ship.position.addVectors(host.position, offset)
  surfaceMotion(ship.world, host, offset, ship.velocity)
  ship.attitude.setFromRotationMatrix(new Matrix4().lookAt(new Vector3(), path, up))
  ship.centerView()
  ship.site = valles ? new Site(host, sun, landing, heights, 'West landing') : null
  ship.bodyClearance = pass.height
  const entry = pass.title === 'Earth reentry'
  if (ship.arcadeMode) {
    arcade.hold()
    arcade.pitch = -pitch
    arcade.entering = entry
  } else if (entry) ship.velocity.addScaledVector(path, 7.8)
  ground?.sample(ship)
}
