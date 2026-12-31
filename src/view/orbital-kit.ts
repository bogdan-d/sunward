import { CylinderGeometry, Matrix4, Quaternion, type Color, type Group, type Vector3 } from 'three'
import type { Instrument, OrbitalKit } from '../sim/orbital-kit.ts'
import type { Rig } from './camera.ts'
import { parts } from './hull.ts'

const alloy = 0xc3cbd2, dark = 0x182637, gold = 0xe29843, blue = 0x235098
const ice = 0x48ceff, amber = 0xff9942, white = 0xfff0ce

/** Metres, instrument aperture along +Z. One batch per deployed instrument. */
function model(kind: Instrument) {
  const { add, box, mesh } = parts()
  const drum = (tint: number, front: number, back: number, z: number, depth: number) =>
    add(new CylinderGeometry(front, back, depth, 16).rotateX(Math.PI / 2).translate(0, 0, z), tint)
  if (kind === 'Descent probe') {
    drum(gold, 1.95, .8, 0, 2.4)
    drum(dark, 1.5, 2.15, 1.45, .55)
    drum(amber, 2.15, 2.15, 1.12, .14)
    drum(alloy, .79, .79, -1.32, .25)
    drum(dark, .1, .1, -2, 1.2)
    drum(amber, .21, .21, -2.6, .24)
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3
      box(alloy, 1.95 * Math.cos(a), 1.95 * Math.sin(a), .15, .95, .12, 1.7, a)
    }
  } else {
    const scope = kind === 'Telescope'
    if (scope) {
      drum(alloy, 1.6, 1.6, 0, 6)
      drum(dark, 1.64, 1.64, 2.9, .65)
      drum(blue, 1.27, 1.27, 3.24, .08)
      drum(gold, 1.66, 1.66, -2.3, .72)
      drum(white, .95, .95, -3, .14)
    } else {
      box(gold, 0, 0, 0, 2.4, 2.2, 2.8)
      drum(dark, .9, .9, 1.55, .4)
      drum(ice, .6, .6, 1.8, .15)
      drum(alloy, .25, 1.7, -2, 1.35)
      drum(ice, .25, .25, -2.92, .6)
    }
    const cells = scope ? 2 : 4
    box(alloy, 0, 0, 0, 4 + cells * 2.4, .18, .18)
    for (const sign of [-1, 1]) {
      for (let i = 0; i < cells; i++)
        box(blue, sign * (2.6 + i * 1.2), 0, 0, 1.14, 2.65, .12)
      box(scope ? white : ice, sign * (2 + cells * 1.2), 0, 0, .13, 2.74, .19)
    }
  }
  return mesh(false)
}

const inverse = new Quaternion(), attitude = new Quaternion(), frame = new Matrix4()

export class OrbitalView {
  private readonly models = new Map<Instrument, ReturnType<typeof model>>()

  update(kit: OrbitalKit, root: Group, rig: Rig, light: Vector3, tint: Color) {
    if (!kit.flights.size && !this.models.size) return
    for (const craft of this.models.values()) craft.visible = false
    for (const [kind, f] of kit.flights) {
      const range = f.position.distanceTo(rig.observer)
      if (range > 20) continue
      let craft = this.models.get(kind)
      if (!craft) {
        craft = model(kind)
        this.models.set(kind, craft)
        root.add(craft)
      }
      craft.visible = true
      inverse.copy(root.quaternion).invert()
      // Keep instruments outside the bridge without sacrificing depth precision at the rings.
      // In chase view they share the hull's offset and scale.
      const chase = kit.ship.external && !kit.ship.walker
      const km = chase ? .001 * kit.ship.hullMetres / rig.hullScale : Math.min(rig.localKm, Math.max(.001, range / 10))
      craft.position.subVectors(f.position, chase ? kit.ship.position : rig.observer).applyQuaternion(inverse).divideScalar(km)
      if (chase) craft.position.add(rig.hullOffset)
      craft.scale.setScalar(.001 / km)
      const aim = f.target.exists ? f.target : f.host
      craft.quaternion.setFromRotationMatrix(frame.lookAt(aim.position, f.position, f.normal))
      const u = craft.material.uniforms
      u.sun!.value.copy(light).applyQuaternion(attitude.copy(craft.quaternion).invert())
      u.tintSun!.value.copy(tint)
      craft.quaternion.premultiply(inverse)
    }
  }
}
