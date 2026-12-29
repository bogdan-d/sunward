import { Matrix4, Vector3 } from 'three'
import { integrate } from '../../sim/gravity.ts'
import type { ImpactBody, ImpactRecord } from '../../sim/impact-record.ts'
import { ImpactScene } from '../impact.ts'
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

export function reconstruction(textures: Textures, hit: ImpactRecord): { spec: SceneSpec; scene: Model } {
  const { a, b, axis, tangent, parts } = hit
  const side = new Vector3().crossVectors(axis, tangent)
  const model = new ImpactScene(textures, hit, new Vector3(-.69,.55,.55).normalize())
  // Present the contact normal across the screen, even for inclined orbits.
  model.group.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(axis, tangent, side)).invert()
  const x = hit.site.dot(axis)
  const middle = x + (b.radius - a.radius) / hit.unit
  const approach = track([a, b], hit, -CONTACT)
  const depart = track(parts, hit, DURATION - CONTACT)
  const targets = model.targets.map(m => m.p)
  const count = parts.length
  const angle = Math.round(Math.asin(hit.glance) * 180 / Math.PI)
  const speed = +hit.speed.toPrecision(3)
  const largest = +(100 * Math.max(...parts.map(p => p.gm)) / (a.gm + b.gm)).toPrecision(3)
  const spec: SceneSpec = {
    id: 'impact-replay', title: hit.outcome, duration: DURATION, radius: .4,
    description: hit.text.split(' · ')[0] + '. A slow-motion reconstruction of the recorded impact. The surface damage and spray are illustrative.',
    views: [
      ['Side view', [middle, .92, count > 2 ? 9.8 : 6.6], [middle, 0, 0]],
      ['Close up', [x + .4, .94, 2.45], [x, 0, 0], 'fixed'],
      ['Wide view', [-6, 8, 12]],
    ],
    cues: [['First contact', CONTACT, 0], ['Shock front', CONTACT + .68, 1], ['Aftermath', 12, 2]],
  }
  return { spec, scene: {
    group: model.group,
    update(seconds, _eye, headset) {
      const age = seconds - CONTACT
      approach(Math.min(0, age), model.incoming)
      depart(Math.max(0, age), targets)
      model.update(age, age * .36 * hit.crossing, headset)
    },
    reading(seconds) {
      const age = seconds - CONTACT
      const phase = age < 0 ? 'Approach' : age < .3 ? 'First contact' : age < 1.65 ? 'Shock front' : age < 4 ? 'Ejecta' : 'Aftermath'
      const result = count > 1 ? count + ' bodies · Largest holds ' + largest + '%' : 'One merged body'
      return phase + '\n' + speed + ' km/s · ' + angle + '° from head-on\n' + (age >= 0 ? result : a.name + ' and ' + b.name)
    },
  } }
}
