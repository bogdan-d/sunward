import { TorusGeometry, type Group, type Mesh } from 'three'
import type { Europa } from '../sim/europa.ts'
import { EuropaIce } from './europa-ice.ts'
import { EuropaOcean } from './europa-ocean.ts'
import { parts } from './hull.ts'
import { disposeModel } from './paint.ts'
import type { Stage } from './stage.ts'

/** One rigid pressure frame around the glass. It stays put as the pilot looks around in VR. */
function bathysphere() {
  const { add, box, mesh } = parts()
  const hoop = (r: number, tube: number, z: number, color: number) =>
    add(new TorusGeometry(r, tube, 10, 80).scale(1.58, 1, 1).translate(0, 0, z), color)
  for (const z of [-1.22, 1.22]) {
    hoop(.82, .096, z, 0x455b68)
    hoop(.748, .022, z, 0x142232)
    hoop(.768, .008, z * .926, 0xa47442)
    for (let i = 0; i < 32; i++) {
      const t = i * Math.PI / 16
      const x = 1.58 * Math.cos(t), y = Math.sin(t)
      box(0x9cadbe, x * .822, y * .822, z * .925, .036, .036, .02, t)
      if (i % 8 === 4) {
        box(0x233541, x * .78, y * .78, z * .895, .22, .09, .09, -Math.sign(x * y) * .55)
        box(0x48ceff, x * .78, y * .78, z * .85, .126, .012, .012, -Math.sign(x * y) * .55)
      }
    }
  }
  for (const side of [-1, 1]) {
    box(0x182634, 0, side * .935, 0, 1.52, .22, 2.65)
    for (const up of [-1, 1]) {
      box(0x273b4a, side * 1.16, up * .54, 0, .28, .145, 2.55, side * up * -.68)
      box(0xe1884c, side * 1.095, up * .465, 0, .023, .012, 2.5)
    }
  }
  return mesh(false)
}

export class EuropaView {
  private ice?: EuropaIce
  private ocean?: EuropaOcean
  private building?: ReturnType<typeof EuropaOcean.prepare>
  private frame?: Mesh

  show(stage: Stage, parent: Group, dive: Europa | undefined, lamp: boolean, approaching: boolean) {
    if (!dive && !approaching) {
      if (this.ice) this.clear()
      return
    }
    // Use the jump to prepare even on a return visit when the shaft is already open.
    if (!this.ice) {
      this.ice = new EuropaIce()
      this.ice.root.visible = false
      parent.add(this.ice.root)
      if (!dive) return
    }
    if (!this.ocean) {
      const building = this.building ??= EuropaOcean.prepare()
      const until = performance.now() + 1.4
      do {
        const part = building.next()
        if (part.done) {
          this.ocean = part.value
          this.building = undefined
          stage.prepareModel(this.ocean.root)
          this.ocean.root.visible = false
          parent.add(this.ocean.root)
          break
        }
      } while (dive?.submerged || performance.now() < until)
      if (!dive) return
    }
    if (this.ocean && !this.frame) {
      this.frame = bathysphere()
      this.frame.visible = false
      parent.add(this.frame)
    }
    if (!dive) return
    this.ice.root.visible = !dive.submerged
    if (this.ocean && this.frame) this.ocean.root.visible = this.frame.visible = dive.submerged
    const scene = dive.submerged ? this.ocean! : this.ice
    const root = scene.root
    root.quaternion.copy(dive.attitude).invert()
    root.position.copy(dive.position).negate().applyQuaternion(root.quaternion)
    scene.update(dive, lamp)
  }

  clear() {
    for (const scene of [this.ice, this.ocean]) {
      scene?.root.removeFromParent()
      scene?.dispose()
    }
    if (this.frame) disposeModel(this.frame.removeFromParent())
    this.building = this.frame = this.ice = this.ocean = undefined
  }
}
