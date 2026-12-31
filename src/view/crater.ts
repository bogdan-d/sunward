import { Group, Matrix4, Quaternion, Vector3 } from 'three'
import { polar } from '../sim/expeditions.ts'
import type { Ship } from '../sim/ship.ts'
import { LocalFrame } from '../sim/surface-nav.ts'
import { Basin } from './basin.ts'
import { Vault } from './vault.ts'
import type { Stage } from './stage.ts'

// Align the fictional terrain with east, up and south at the landing site.
const frame = new LocalFrame(polar.site.local, 1)
const local = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(frame.east, frame.centre, frame.north.negate())).invert()
const earth = new Vector3(), sun = new Vector3(), spin = new Quaternion()

function* prepare() {
  const basin = yield* Basin.prepare()
  const vault = yield* Vault.prepare()
  const root = new Group().add(basin.root, vault.root)
  return { basin, vault, root }
}

export class CraterView {
  private work?: ReturnType<typeof prepare>
  private scene?: { basin: Basin, vault: Vault, root: Group }

  show(stage: Stage, parent: Group, ship: Ship) {
    const u = ship.walker?.polar
    if (!u && !ship.approachingCrater) return this.clear()
    if (!this.scene) {
      const job = this.work ??= prepare()
      const until = performance.now() + 1.4
      do {
        const part = job.next()
        if (part.done) {
          this.scene = part.value
          this.work = undefined
          stage.prepareModel(this.scene.root)
          parent.add(this.scene.root)
          break
        }
      } while (u || performance.now() < until)
    }
    if (!this.scene) return
    const { basin, vault, root } = this.scene
    root.visible = !!u
    if (!u) return
    root.quaternion.copy(u.attitude).invert()
    root.position.copy(u.position).negate().applyQuaternion(root.quaternion)
    basin.root.visible = !u.inside
    if (!u.inside) {
      const moon = ship.world.get('moon')
      spin.copy(moon.spin).invert().premultiply(local)
      earth.subVectors(ship.world.get('earth').position, ship.position).normalize().applyQuaternion(spin)
      sun.subVectors(ship.world.get('sun').position, ship.position).normalize().applyQuaternion(spin)
      basin.update(u.position, ship.suit.lamp, earth, sun)
    }
    vault.update(u, ship.suit.lamp)
  }

  clear() {
    this.scene?.root.removeFromParent()
    this.scene?.basin.dispose()
    this.scene?.vault.dispose()
    this.scene = this.work = undefined
  }
}
