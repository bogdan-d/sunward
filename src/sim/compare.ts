import { Vector3 } from 'three'
import type { Body, BodyId } from '../data/bodies.ts'
import { diskAt, horizon } from './accretion.ts'
import { EARTH_GM } from './experiment.ts'
import { conditions } from './environment.ts'
import type { Frame } from './history.ts'
import { ringAt } from './rings.ts'
import { stellarState } from './stellar.ts'
import { incoming, radiation, reservoir, starTemperature, type LightSource } from './thermal.ts'
import type { World } from './world.ts'

export const METRICS = {
  radius: 'Distance (km)', speed: 'Speed (km/s)', temperature: 'Temperature (K)', mass: 'Mass (Earths)',
  eccentricity: 'Eccentricity', flux: 'Irradiance (W/m²)',
  pressure: 'Pressure (bar)', co2: 'Dry CO₂ (%)', water: 'Total water (m)', liquid: 'Liquid water (m)',
  ice: 'Ice (m)', vapour: 'Water vapour (m)', albedo: 'Reflectivity (%)', greenhouse: 'Greenhouse warming (K)',
}
export type Metric = keyof typeof METRICS

function reading(body: Body, position: Vector3, velocity: Vector3, centreGm: number, flux: () => number | undefined) {
  const radius = position.length(), speed = velocity.length()
  const env = body.environment
  const state = conditions(body)
  return {
    body, position, radius, speed, mass: body.gm == null ? undefined : body.gm / EARTH_GM, temperature: body.temperature,
    pressure: state?.pressure, co2: env?.gas ? env.co2 * 100 : undefined, water: env && env.water / 1000,
    liquid: state ? state.liquid / 1000 : undefined, ice: state ? state.ice / 1000 : undefined,
    vapour: state ? state.vapour / 1000 : undefined, albedo: state ? state.albedo * 100 : undefined,
    greenhouse: state ? body.temperature! * (1 - state.emission ** 0.25) : undefined,
    get flux() { return flux() },
    get eccentricity() {
      if (!radius || !centreGm) return
      const h = position.clone().cross(velocity)
      return h.cross(velocity).divideScalar(centreGm + (body.gm ?? 0)).addScaledVector(position, 1 / radius).length()
    },
  }
}

export type Reading = ReturnType<typeof reading>

export function liveReading(world: World, id: BodyId) {
  const state = world.get(id)
  if (!state.exists) return
  const sun = world.get('sun').body
  const flux = world.sandbox ? world.sandbox.climate(id)?.flux : reservoir(state.body)
    ? radiation(sun.radius, starTemperature(sun)!) / state.position.lengthSq() : undefined
  return reading(state.body, state.position.clone(), world.velocity(id), world.sandbox?.centreGm ?? sun.gm!, () => flux)
}

/** A reused guest slot can refer to an entirely different world on the other timeline. */
export function sameObject(a: Body, b: Body) {
  return a.id === b.id && (a.kind !== 'guest' || (a.template === b.template && a.name === b.name))
}

function physicalBody({ layout, temperatures, environments, ages, winds, exchanges }: Frame, i: number): Body {
  const b = layout.bodies[i]!
  if (b.stellar && ages) {
    let n = 0
    for (let j = 0; j < i; j++) if (layout.bodies[j]!.stellar) n++
    return { ...b, ...stellarState({ ...b.stellar, age: ages[n]!, wind: winds?.[n] ?? b.stellar.wind, exchange: exchanges?.[n] ?? b.stellar.exchange }) }
  }
  return temperatures?.[i] != null ? { ...b, temperature: temperatures[i]!, environment: environments?.[b.id] } : b
}

/** Reconstruct only the light sources for the plotted world, using the same heating law as the solver. */
function irradiance(frame: Frame, target: Body, k: number) {
  if (!reservoir(target)) return
  const { layout, state, ut } = frame
  const sources: LightSource[] = []
  layout.bodies.forEach((b, i) => {
    const disk = layout.disks?.find((d) => d.host === b.id)
    if (!disk && !b.blast && starTemperature(b) == null) return
    const star = physicalBody(frame, i), kelvin = starTemperature(star)
    const gas = disk && diskAt(disk, star.gm!, ut)
    sources.push({
      p: new Vector3().fromArray(state, 6 * (i + 1)), radius: gas ? horizon(gas.hole) : star.radius,
      disk: disk && { source: disk, ut },
      power: gas?.power ?? (kelvin != null ? radiation(star.radius, kelvin) : 0),
      flash: b.blast && { source: b.blast, ut },
    })
  })
  const n = layout.rings?.findIndex((r) => r.host === target.id) ?? -1
  const radius = frame.ringRadii?.[n] ?? target.radius
  const ring = n < 0 ? undefined : ringAt(layout.rings![n]!, { gm: target.gm, radius }, ut)
  const blockers = target.id === 'earth' ? layout.bodies.map((b, i) => ({ p: new Vector3().fromArray(state, 6 * (i + 1)), radius: b.radius })) : undefined
  return incoming({ p: new Vector3().fromArray(state, k), radius }, sources, ring, 0, blockers)
}

/** Frame coordinates are inertial. Compare motion relative to each run's moving origin. */
export function recordedReading(frame: Frame, id: BodyId) {
  const { layout, state } = frame
  const i = layout.bodies.findIndex((b) => b.id === id)
  if (i < 0) return
  const b = physicalBody(frame, i), k = 6 * (i + 1)
  const centre = layout.bodies.findIndex((m) => m.id === layout.centre)
  const centreGm = centre < 0 ? 0 : physicalBody(frame, centre).gm ?? 0
  const relative = (j: number) => new Vector3(state[k + j]! - state[j]!, state[k + j + 1]! - state[j + 1]!, state[k + j + 2]! - state[j + 2]!)
  return reading(b, relative(0), relative(3), centreGm, () => irradiance(frame, b, k))
}

/** A world can both appear and disappear during the same experiment. Count each transition where it occurred. */
export function outcomes(frames: Frame[]) {
  const created = new Set<string>(), lost = new Set<string>(), captures = new Set<string>(), escapes = new Set<string>()
  let previous = frames[0]!.layout
  for (const { layout, events } of frames) {
    if (layout !== previous) {
      const now = new Map(layout.bodies.map((b) => [b.id, b]))
      for (const body of previous.bodies) {
        const match = now.get(body.id)
        if (match && sameObject(body, match)) now.delete(body.id)
        else lost.add(body.name)
      }
      for (const body of now.values()) created.add(body.name)
      previous = layout
    }
    for (const event of events) {
      if (!event.outcome) continue
      const body = layout.bodies.find((b) => b.id === event.focus)
      if (body) (event.outcome === 'capture' ? captures : escapes).add(body.name)
    }
  }
  return { 'Added or formed': created, 'Removed or destroyed': lost, 'Captured': captures, 'Escaped or on escape paths': escapes }
}
