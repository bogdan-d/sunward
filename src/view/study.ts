import type { Viewpoint } from '../app.ts'
import { MakeTime } from 'astronomy-engine'
import { Vector3 } from 'three'
import type { BodyId } from '../data/bodies.ts'
import type { Study } from '../sim/scenarios.ts'
import { AU, truePosition, type World } from '../sim/world.ts'
import type { Rig, Shot } from './camera.ts'
import type { Stage } from './stage.ts'

/** An experiment can lose either member of a pair. Reframe from the state now on screen, including after a rewind. */
export function studyShot(stage: Stage, world: World, study: Study, view: Viewpoint): { focus: BodyId; shot: Shot; km?: number; pair?: Rig['twin'] } {
  const { rig, headset } = stage
  const alive = (id: BodyId) => world.get(id).exists
  const close = (id: BodyId, beside?: BodyId) => {
    const focus = alive(id) ? id : alive('earth') ? 'earth' : 'sun'
    const shot = rig.compose(focus, { beside: beside && alive(beside) ? beside : undefined })
    return { focus, shot }
  }
  const span = (focus: BodyId, km: number, yaw: number, pitch: number, pair?: Rig['twin']) => {
    if (!alive(focus)) return close('earth')
    const room = headset.on ? 1.7 : 3.45 / Math.min(1, rig.camera.aspect)
    const host = world.get(focus).body
    const reach = (typeof pair === 'object' ? stage.scale.radius(host) * km / host.radius : stage.scale.distance(host, km)) * room
    const shot: Shot = { yaw, pitch, reach }
    return { focus, shot, pair, km }
  }
  const primary = alive('jupiter') ? 'jupiter' : 'reddwarf'
  if (view === 'system') {
    const distance = study === 'wander' && alive('earth') ? Math.max(2 * AU, world.get('earth').position.length() * 1.2) : 6 * AU
    return span('sun', distance, -0.5, 1.14)
  }
  if (view === 'ground' || (study === 'double' || study === 'second') && view === 'detail') {
    if (!alive('earth')) return close('sun')
    const shot = rig.sunward('earth', 4.2)
    if (view === 'ground') { shot.yaw = 0; shot.pitch = headset.on ? 0.1 : -0.15 }
    return { focus: 'earth' as const, shot }
  }
  if (study === 'rime') {
    if (view === 'detail' || !alive('neptune')) return close('neptune')
    const ring = world.sandbox?.ringAt('neptune')
    if (!ring && !alive('guest11')) return close('neptune')
    const host = world.get('neptune')
    const pole = ring ? new Vector3().fromArray(ring.ring.pole)
      : new Vector3().subVectors(world.get('guest11').position, host.position).cross(world.velocity('guest11').sub(world.velocity('neptune'))).normalize()
    if (view === 'partner') {
      if (pole.dot(host.position) > 0) pole.negate()
      return span('neptune', 63000, Math.atan2(pole.x, pole.z), Math.asin(pole.y))
    }
    return { focus: 'neptune', shot: rig.compose('neptune', { radii: 8.6, pole }) }
  }
  if (study === 'cinder' || study === 'nomad') {
    const id = study === 'cinder' ? 'venus' : 'mars'
    if (!alive('guest11') || !alive(id) || view === 'detail') return close(id, 'guest11')
    if (view === 'partner') return close('guest11', id)
    const host = world.get(id), companion = world.get('guest11')
    const gap = host.position.distanceTo(companion.position)
    const yaw = Math.atan2(-host.position.x, -host.position.z)
    // The VR seat hangs a north-pole view low like a tabletop. Look from
    // the other pole to keep the full orbit close to the resting gaze.
    const pitch = headset.on ? -1.08 : 1.08
    if (study === 'cinder') {
      const share = host.body.gm! / (host.body.gm! + companion.body.gm!)
      return span(id, gap * share + companion.body.radius, yaw + .34, pitch, { barycentre: 'guest11' })
    }
    const shot = span(id, gap, yaw + .58, pitch, 'guest11')
    const drawn = stage.get('guest11')
    const width = drawn.at.distanceTo(stage.get(id).at) * .5 + drawn.size
    shot.shot.reach = width * (headset.on ? 1.9 : 3.42 / Math.min(1, rig.camera.aspect))
    return shot
  }
  if (view === 'detail') {
    if (study === 'bombardment' && stage.bombardment) {
      const { last } = stage.bombardment.reading(world.ut)
      if (last && alive(last.target)) {
        const planet = stage.get(last.target)
        const offset = stage.bombardment.position(last.particle, last.ut).sub(truePosition(last.target, MakeTime(last.ut), new Vector3()))
        // Look along the impact normal or across the line of closest approach.
        if (!last.impact) offset.cross(new Vector3(0, 1, 0))
        offset.normalize()
        const shot = rig.compose(last.target, { radii: last.impact ? 4.7 : Math.max(9, last.km / planet.body.radius * 3.5 * stage.scale.realism) })
        shot.yaw = Math.atan2(offset.x, offset.z)
        shot.pitch = Math.asin(offset.y)
        return { focus: last.target, shot }
      }
    }
    if (study === 'intruder' && alive('blackhole')) return close('blackhole')
    if (study === 'awakening') return close(primary)
    if (study === 'broken') return alive('strayplanet') ? close('strayplanet', 'guest11') : close('guest11')
    if (study === 'saturn') return close('saturn', 'earth')
    return close('earth', study === 'twins' ? 'guest11' : 'moon')
  }
  if (view === 'partner') {
    if (study === 'bombardment') return close('earth')
    if (study === 'awakening') return alive('callisto') ? close('callisto', primary) : close(primary)
    if (study === 'twins') return close('guest11', 'earth')
    if (study === 'saturn') {
      const view = close('earth', 'saturn')
      if (!headset.on && alive('earth') && alive('saturn')) {
        // The rings extend far beyond Saturn's disc. Allow room above the foreground Earth on a phone.
        const saturn = stage.get('saturn'), gap = saturn.at.distanceTo(stage.get('earth').at)
        const room = rig.room.beside === 'above' ? Math.max(16, 7.6 / rig.camera.aspect) : 7.6
        view.shot.reach = Math.max(view.shot.reach, room * saturn.size - 0.89 * gap)
      }
      return view
    }
    if (study === 'broken') {
      const fragment = world.states.find(s => s.exists && s.body.remnant === 'fragment' && s.body.name.startsWith('Rocky world'))
      return close(fragment?.body.id ?? 'guest11')
    }
    return close('moon')
  }
  switch (study) {
    case 'twins': {
      if (!alive('guest11') || !alive('earth')) return close('earth')
      const gap = world.get('earth').position.distanceTo(world.get('guest11').position)
      const km = gap / 2 + world.get('earth').body.radius
      return span('earth', km, 0.4, headset.on ? -1.08 : 1.08, { barycentre: 'guest11' })
    }
    case 'awakening': return span(primary, 2.15e6, -0.9, 0.74)
    case 'stolen': {
      const gap = world.get('earth').position.distanceTo(world.get('strayplanet').position)
      return span('earth', Math.max(1.15e6, 1.1 * gap), 0.18, 1.27)
    }
    case 'saturn': {
      const gap = world.get('earth').position.distanceTo(world.get('saturn').position)
      return span('saturn', Math.min(3.2e6, gap * 1.12), 0.36, 0.83)
    }
    case 'double':
    case 'second': return span('earth', 445000, -0.8, 1.14)
    case 'wander': return close('earth', 'moon')
    case 'intruder': return span('sun', Math.max(4.5 * AU, world.get('blackhole').position.length() * 1.1), -0.54, 1.04)
    case 'bombardment': return span('sun', 3.2 * AU, 0.54, 1.39)
    // The flyby plane faces the Sun at 3.2 AU. It stays useful after the original world has broken up.
    case 'broken': return span('guest11', 245000, 0.38, -0.5)
  }
}
