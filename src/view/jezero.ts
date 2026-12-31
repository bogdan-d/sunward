import type { Group } from 'three'
import type { Ship } from '../sim/ship.ts'
import type { Stage } from './stage.ts'
import { RiftView } from './rift.ts'
import { Squall } from './squall.ts'

export class JezeroView {
  private storm?: Squall
  private cave?: RiftView
  private building?: ReturnType<typeof RiftView.prepare>

  show(stage: Stage, root: Group, ship: Ship) {
    const { walker, lost } = ship
    if (!walker || !lost.active) {
      this.clear()
      return
    }
    if (!this.storm) {
      this.storm = new Squall()
      stage.prepareModel(this.storm.root)
      root.add(this.storm.root)
    }
    this.storm.root.visible = !walker.gallery
    if (this.storm.root.visible) this.storm.update(ship)
    const { rift } = walker
    if (!this.cave) {
      const building = this.building ??= RiftView.prepare()
      const until = performance.now() + 1.4
      do {
        const part = building.next()
        if (part.done) {
          this.cave = part.value
          this.building = undefined
          stage.prepareModel(this.cave.root)
          root.add(this.cave.root)
          break
        }
      } while (rift || performance.now() < until)
    }
    if (!this.cave) return
    const model = this.cave.root
    model.visible = !!rift
    if (rift) {
      model.quaternion.copy(rift.attitude).invert()
      model.position.copy(rift.position).negate().applyQuaternion(model.quaternion)
      this.cave.update(rift.position, rift.time, ship.suit.lamp, rift.drone, rift.scans, rift.taken)
    }
  }

  clear() {
    for (const scene of [this.storm, this.cave]) {
      scene?.root.removeFromParent()
      scene?.dispose()
    }
    this.storm = this.cave = this.building = undefined
  }
}
