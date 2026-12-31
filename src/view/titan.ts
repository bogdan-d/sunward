import type { Group } from 'three'
import type { Stage } from './stage.ts'
import type { Land } from './titan-land.ts'
import { TitanWorld, type TitanScene } from './titan-scene.ts'

export type { TitanScene }

/** The field trip to a lake on Titan, seen from inside the submersible. */
export class TitanView {
  private world?: TitanWorld
  private worker?: Worker
  private land?: Land
  private settled = false

  /** Call it on every frame. `approaching` lets it prepare during the jump. */
  show(stage: Stage, parent: Group, trip: TitanScene | undefined, lamp: boolean, approaching: boolean) {
    if (!trip && !approaching) {
      if (this.world) this.clear()
      return
    }
    if (!this.world) {
      this.world = new TitanWorld()
      this.world.root.visible = false
      parent.add(this.world.root)
      stage.prepareModel(this.world.root)
      this.order()
      if (!trip) return
    }
    if (this.land && !this.settled) {
      this.world.settle(this.land)
      this.land = undefined
      this.settled = true
      stage.prepareModel(this.world.root)
    }
    this.world.root.visible = !!trip
    if (trip) this.world.update(trip, lamp, this.settled)
  }

  /** The ground takes a second or two to shape. Until it comes, the craft stands in thick haze. */
  private order() {
    const worker = this.worker = new Worker(new URL('./titan-land.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<Land>) => {
      this.land = data
      worker.terminate()
    }
    worker.onerror = async () => {
      worker.terminate()
      const { build } = await import('./titan-land.ts')
      if (this.worker === worker) this.land = build()
    }
  }

  clear() {
    this.worker?.terminate()
    this.world?.dispose()
    this.world = this.worker = this.land = undefined
    this.settled = false
  }
}
