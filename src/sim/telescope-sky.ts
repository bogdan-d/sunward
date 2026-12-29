import { Vector3 } from 'three'
import type { BodyId } from '../data/bodies.ts'
import type { Moment } from '../data/moments.ts'
import type { World } from './world.ts'

/** Ecliptic north up, as in the desktop telescope. Offsets and angular radii are in radians. */
export function telescopeAt(world: World, moment: Moment) {
  if (!moment.from) return
  const eye = world.get(moment.from), target = world.get(moment.focus)
  if (!eye.exists || !target.exists) return
  const back = eye.position.clone().sub(target.position)
  const km = back.length(), radius = Math.asin(target.body.radius / km)
  back.normalize()
  const right = new Vector3(0, 1, 0).cross(back).normalize(), up = back.clone().cross(right)

  function project(id: BodyId) {
    const state = world.get(id), offset = state.position.clone().sub(eye.position)
    const x = offset.dot(right), y = offset.dot(up), lateral = Math.hypot(x, y)
    const separation = Math.atan2(lateral, -offset.dot(back)), scale = lateral ? separation / lateral : 0
    const distance = offset.length()
    return { x: x * scale, y: y * scale, separation, radius: Math.asin(state.body.radius / distance), nearer: distance < km }
  }

  const other = project(moment.focus === 'sun' ? 'venus' : moment.focus === 'jupiter' ? 'saturn' : 'sun')
  return { km, radius, right, up, back, other, project }
}

const arcsec = 180 * 3600 / Math.PI

export function telescopeReading(world: World, moment: Moment): string {
  const sky = telescopeAt(world, moment)
  if (!sky) return moment.from === 'voyager1' ? 'Voyager 1 has yet to launch' : ''
  const diameter = 2 * sky.radius * arcsec
  if (moment.focus === 'earth') return `Earth · ${(sky.km / 1e9).toFixed(2)} billion km\n${diameter.toFixed(2)}″ across`
  const minutes = sky.other.separation * arcsec / 60
  const gap = minutes < 60 ? `${minutes.toFixed(2)}′` : `${(minutes / 60).toFixed(2)}°`
  const width = (2 * sky.other.radius * arcsec).toFixed(1)
  if (moment.focus === 'sun') return `Venus · ${width}″ across\n${gap} from the Sun’s centre`
  return `${gap} apart\nJupiter ${diameter.toFixed(1)}″ · Saturn ${width}″`
}
