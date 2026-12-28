import { Matrix4, type Object3D, Vector3 } from 'three'
import type { Hand } from '../view/headset.ts'

const up = new Vector3(0, 1, 0)

/** The panel and the tracked hands share the same seat-local metre coordinates. */
export class HandMenu {
  enabled = true
  holder?: XRInputSource
  private readonly anchor = new Vector3()
  private readonly facing = new Matrix4()
  private missing = 0

  constructor(private readonly mesh: Object3D) {}

  follow(hands: readonly Hand[], face: Vector3, dt: number) {
    // With only one pointer, keep the old stationary menu so it can still be selected.
    const left = hands.length > 1 && hands.find(h => h.source.handedness === 'left')
    if (!left) {
      if ((this.missing += dt) > 0.3) this.holder = undefined
      return
    }
    const { mesh, anchor } = this
    // Snap on opening, then filter tracking tremor independently of the refresh rate.
    anchor.lerp(left.wrist ?? left.touch, this.holder === left.source ? 1 - Math.exp(-22 * dt) : 1)
    this.holder = left.source
    this.missing = 0

    // Float above and beyond the grip. Apply the near limit after smoothing so a fast
    // hand movement cannot pull the panel through the eyes. Keep the text upright.
    const offset = mesh.position.subVectors(anchor, face).setY(0)
    const reach = offset.length()
    if (reach < 0.08) offset.set(-1, 0, -1)
    offset.setLength(Math.max(0.58, reach + 0.16)).add(face)
    mesh.position.y = anchor.y + 0.24
    mesh.quaternion.setFromRotationMatrix(this.facing.lookAt(face, mesh.position, up))
    mesh.scale.setScalar(mesh.position.distanceTo(face) / 0.85)
  }
}
