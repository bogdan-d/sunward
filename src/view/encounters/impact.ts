import { Group, MathUtils, Matrix4, Mesh, Quaternion, Vector3 } from 'three'
import { integrate } from '../../sim/gravity.ts'
import type { ImpactBody, ImpactRecord } from '../../sim/impact-record.ts'
import { calm, direction } from '../camera.ts'
import { ImpactSurface } from '../impact-surface.ts'
import { ImpactScene } from '../impact.ts'
import type { Landmark } from '../roam.ts'
import type { Textures } from '../textures.ts'
import type { Model, SceneSpec } from './index.ts'

const CONTACT = 4, DURATION = 16, STEP = .125

/** Reconstruct the short approach backwards and the separation forwards
 * from the recorded boundary. Use the same gravity solver on local copies,
 * in radii and crossing times. Stop at any further surface contact. */
function track(bodies: ImpactBody[], hit: ImpactRecord, span: number) {
  const local = bodies.map(m => ({
    gm: m.gm * hit.crossing ** 2 / hit.unit ** 3,
    p: m.p.clone(), v: m.v.clone().multiplyScalar(hit.crossing),
    radius: .999 * m.radius / hit.unit,
  }))
  const positions = () => local.map(m => m.p.clone())
  const frames = [positions()]
  for (let t = 0; t < Math.abs(span); t += STEP) {
    const { hit: next } = integrate(local, Math.sign(span) * STEP * .36)
    frames.push(positions())
    if (next) break
  }
  return (age: number, out: Vector3[]) => {
    const t = Math.min(frames.length - 1, Math.abs(age) / STEP)
    const a = frames[Math.floor(t)]!, b = frames[Math.ceil(t)]!
    for (let i = 0; i < out.length; i++) out[i]!.lerpVectors(a[i]!, b[i]!, t % 1)
  }
}

const { clamp, lerp, smoothstep } = MathUtils
const FOLLOW = 3, SURFACE = 4, SATELLITE = 5

const eye = new Vector3(), offset = new Vector3()

/** Keep the requested heading while lifting the eye over nearby terrain.
 * At contact two skins may overlap. Leave the seam perpendicular to the
 * plane of motion to avoid bouncing between the two spheres. */
function clear(pivot: Vector3, back: Vector3, bodies: Landmark[]) {
  eye.addVectors(pivot, back)
  const pad = .08 * back.length()
  for (const { at, size } of bodies) {
    const radius = size + Math.min(.035 * size, pad)
    if (eye.distanceToSquared(at) >= radius * radius) continue
    offset.subVectors(eye, at)
    if (!offset.lengthSq()) offset.copy(back)
    eye.copy(at).add(offset.setLength(radius))
  }
  let gap = Infinity
  for (const { at, size } of bodies) gap = Math.min(gap, eye.distanceTo(at) - size)
  if (gap <= 0) {
    const sign = back.z < 0 ? -1 : 1
    gap = Infinity
    for (const { at, size } of bodies) {
      const radius = size + Math.min(.035 * size, pad)
      const depth = radius ** 2 - (eye.x - at.x) ** 2 - (eye.y - at.y) ** 2
      if (depth > 0) eye.z = sign * Math.max(sign * eye.z, sign * at.z + Math.sqrt(depth))
    }
    for (const { at, size } of bodies) gap = Math.min(gap, eye.distanceTo(at) - size)
  }
  pivot.subVectors(eye, back)
  return gap
}

export function reconstruction(textures: Textures, hit: ImpactRecord): { spec: SceneSpec; scene: Model } {
  const { a, b, axis, parts, target, projectile, moon, unit } = hit
  const group = new Group()
  const light = new Vector3(-.69,.55,.55).normalize()
  const model = new ImpactScene(textures, hit, light)
  group.add(model.group)
  // A nearly head-on strike has no reliable incoming tangent. Look
  // across the plane of the outgoing fragments instead of along it.
  const tangent = hit.glance < .001 && parts.length > 2
    ? parts[1]!.p.clone().projectOnPlane(axis) : hit.tangent.clone()
  if (tangent.lengthSq() < 1e-12) tangent.copy(hit.tangent)
  tangent.normalize()
  const side = new Vector3().crossVectors(axis, tangent)
  const sign = target === a ? 1 : -1
  const ground = target.radius / unit, rock = projectile.radius / unit
  const basis = (x: Vector3, y: Vector3) => new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, side)).invert()
  const profile = basis(axis, tangent)
  const horizon = basis(tangent.clone().multiplyScalar(-sign), axis.clone().multiplyScalar(sign))
  const observer = moon && new ImpactSurface(textures, moon, 0, light)
  const vantage = moon ? 'Near ' + (moon.id === 'moon' ? 'the Moon' : moon.name) : 'Virtual satellite'
  if (observer) {
    observer.update(-1, 1, 0, axis)
    observer.mesh.quaternion.premultiply(profile)
    group.add(observer.mesh)
  }
  const bearing = moon ? moon.p.clone().sub(target.p).applyQuaternion(profile).normalize() : new Vector3(.42 * sign,.72,.55)
  // Keep the contact limb in sight even if the moon was behind one of the worlds.
  bearing.x = sign * clamp(sign * bearing.x, .08, .42)
  bearing.z = Math.sign(bearing.z || 1) * Math.max(.58, Math.abs(bearing.z))
  bearing.normalize()
  const x = hit.site.dot(axis)
  const middle = x + (b.radius - a.radius) / hit.unit
  const approach = track([a, b], hit, -CONTACT)
  const depart = track(parts, hit, DURATION - CONTACT)
  const targets = model.targets.map(m => m.p)
  // Read the same deforming, disappearing globes that are drawn, including
  // the interval when the incoming bodies and new fragments coexist.
  const surfaces = model.group.children.filter(o => o instanceof Mesh)
  const solids = surfaces.map(() => ({ at: new Vector3(), size: 0 }))
  const landmarks: Landmark[] = []
  const satellite = { at: new Vector3(), size: 0 }
  const subject = new Vector3(), aim = new Vector3(), station = new Vector3()
  const incoming = projectile === a ? 0 : 1
  const runner = parts.findIndex(m => m.id === projectile.id)
  const survivor = parts.findIndex(m => m.id === target.id)
  let sampled = NaN, stereo = false
  function sample(seconds: number, headset: boolean) {
    if (seconds === sampled && headset === stereo) return false
    sampled = seconds
    stereo = headset
    const age = seconds - CONTACT
    approach(Math.min(0, age), model.incoming)
    depart(Math.max(0, age), targets)
    model.update(age, age * .36 * hit.crossing, headset)
    return true
  }
  function locate() {
    landmarks.length = 0
    for (const [i, mesh] of surfaces.entries()) {
      if (!mesh.visible) continue
      const body = solids[i]!
      body.at.copy(mesh.position).applyQuaternion(model.group.quaternion)
      body.size = mesh.scale.x
      landmarks.push(body)
    }
    if (observer?.mesh.visible) landmarks.push(satellite)
  }
  const count = parts.length
  const angle = Math.round(Math.asin(hit.glance) * 180 / Math.PI)
  const speed = +hit.speed.toPrecision(3)
  const largest = +(100 * Math.max(...parts.map(p => p.gm)) / (a.gm + b.gm)).toPrecision(3)
  const spec: SceneSpec = {
    id: 'impact-replay', title: hit.outcome, duration: DURATION, radius: .4,
    description: hit.text.split(' · ')[0] + '. A slow-motion reconstruction. Surface damage and spray are illustrative.'
      + (moon ? ' The moon view compresses distance and adjusts the angle to show contact.' : ''),
    views: [
      ['Side view', [middle, .92, count > 2 ? 9.8 : 6.6], [middle, 0, 0]],
      ['Close up', [x + .4, .94, 2.45], [x, 0, 0], 'fixed'],
      ['Wide view', [-6, 8, 12]],
      ['Follow impactor', [0, 0, 1], undefined, 'fixed'],
      ['Target surface', [0, 0, 1], undefined, 'fixed'],
      [vantage, bearing.toArray(), undefined, 'fixed'],
    ],
    cues: [['First contact', CONTACT], ['Shock front', CONTACT + .68], ['Aftermath', 12]],
  }
  return { spec, scene: {
    group, landmarks,
    orbit(view, seconds, pivot, back, width, headset) {
      sample(seconds, headset)
      const age = seconds - CONTACT
      const steady = headset || calm.matches
      const fit = headset ? .76 : 1 / clamp(width, .38, 1)
      const zoom = back.length()
      const yaw = Math.atan2(back.x, back.z), pitch = Math.asin(back.y / zoom)
      const rotation = model.group.quaternion.copy(view === SURFACE ? horizon : profile)
      if (observer) observer.mesh.visible = view === SATELLITE

      if (view < FOLLOW) {
        const centre = spec.views[view]![2]
        if (centre && centre !== 'primary') pivot.fromArray(centre)
        else pivot.setScalar(0)
      } else if (view === FOLLOW) {
        // Ride just off the shoulder, then let the flash overtake the camera.
        // On a graze stay with the runner. Otherwise reveal the impact basin.
        const reveal = smoothstep(age, 0, 3.6)
        const lead = .46 * rock
        subject.copy(model.incoming[incoming]!).applyQuaternion(rotation)
        subject.x -= sign * lead
        const part = runner >= 0 ? runner : Math.max(0, survivor)
        aim.copy(targets[part]!).applyQuaternion(rotation)
        const radius = parts[part]!.radius / unit
        if (runner < 0 && survivor >= 0) aim.x += sign * radius * (1 - .5 * Math.sqrt(rock))
        pivot.copy(subject).lerp(aim, reveal)
        const start = Math.max(.006, 4.35 * rock)
        const end = runner >= 0 ? 4.6 * radius : 4.2 * radius * Math.sqrt(rock)
        const small = 1 - smoothstep(rock, 0, .35)
        const pull = smoothstep(age, -.7 * small, 2.8)
        const trailing = steady ? .48 : 1 - smoothstep(age, -3.8, .25)
        const angle = .18 + .25 * small + .8 * trailing + (steady ? 0 : .64 * reveal)
        const dip = .12 - sign * hit.glance * trailing * .74
        direction(yaw + sign * angle, clamp(pitch + dip, -1.54, 1.54), back)
          .multiplyScalar(zoom * fit * lerp(start, Math.max(.18, end), pull))
      } else if (view === SURFACE) {
        // Look up from the limb as the projectile fills the sky. A fixed
        // horizon leaves headset users free to follow it with their head.
        const lift = smoothstep(age, 0, survivor < 0 ? 2 : 3.2)
        // Stand just above the spherical surface at the edge of the
        // excavation. Sight along the local horizon, clear of the bow.
        const arc = Math.min(1.04, .08 + Math.sqrt(rock / ground))
        const range = Math.sin(arc) * ground
        const height = ground + .028 * range
        subject.copy(model.incoming[1 - incoming]!).applyQuaternion(rotation)
        station.copy(subject)
        station.z += Math.sin(arc) * height
        station.y += Math.cos(arc) * height
        const tiltUp = steady ? (headset ? .23 : .12) : arc + .025
        if (steady) station.y = subject.y + ground + .02 * range
        pivot.copy(station)
        pivot.z -= Math.cos(tiltUp) * range
        pivot.y += Math.sin(tiltUp) * range
        if (!steady) {
          aim.copy(model.incoming[incoming]!).applyQuaternion(rotation)
          pivot.lerp(aim, .65 * (1 - smoothstep(age, -3.7, -.5)))
        }
        aim.copy(targets[Math.max(0, survivor)]!).applyQuaternion(rotation)
        if (survivor >= 0) aim.y += .72 * parts[survivor]!.radius / unit
        const distance = range + 1.25 + rock
        if (steady) aim.y += Math.tan(tiltUp) * distance
        pivot.lerp(aim, lift)
        aim.z += distance
        aim.y += steady ? -Math.tan(tiltUp) * distance : .6
        station.lerp(aim, lift).sub(pivot)
        const pan = Math.atan2(station.x, station.z)
        const tilt = Math.asin(station.y / station.length())
        direction(yaw + pan, clamp(pitch + tilt, -1.54, 1.54), back).multiplyScalar(zoom * station.length())
      } else if (view === SATELLITE) {
        const reach = (4.6 + 2.6 * rock) * fit
        pivot.set(middle, 0, 0)
        if (!observer && !steady) direction(yaw - sign * age * .035, pitch, back).multiplyScalar(zoom)
        back.multiplyScalar(reach)
        if (observer) {
          const up = aim.set(0, 1, 0).projectOnPlane(bearing).normalize()
          satellite.size = reach * .13
          satellite.at.copy(pivot).addScaledVector(bearing, .75 * reach).addScaledVector(up, -(headset ? .29 : .205) * reach)
          observer.mesh.position.copy(satellite.at)
          observer.mesh.scale.setScalar(satellite.size)
        }
      }
      locate()
      return clear(pivot, back, landmarks)
    },
    update(seconds, _eye, headset) {
      if (sample(seconds, headset)) locate()
    },
    reading(seconds) {
      const age = seconds - CONTACT
      const phase = age < 0 ? 'Approach' : age < .3 ? 'First contact' : age < 1.65 ? 'Shock front' : age < 4 ? 'Ejecta' : 'Aftermath'
      const result = count > 1 ? count + ' bodies · Largest holds ' + largest + '%' : 'One merged body'
      return phase + '\n' + speed + ' km/s · ' + angle + '° from head-on\n' + (age >= 0 ? result + (hit.ring ? '\nBound debris ring' : '') : a.name + ' and ' + b.name)
    },
  } }
}
