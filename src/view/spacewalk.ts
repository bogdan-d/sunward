import { CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Vector3, type WebGLRenderer } from 'three'
import { BOW, HATCH, collar } from '../sim/spacewalk.ts'
import type { Interior } from '../sim/interior.ts'
import { Board } from '../ui/board.ts'
import type { Headset } from './headset.ts'
import type { cruiser } from './hull.ts'
import { hullDetail } from './hull-detail.ts'
import { evaGear } from './eva.ts'

/** In airlock coordinates. Reuse the flight model at true scale, independently of the chase camera. */
export interface Exterior {
  root: Group
  update(v: Interior, headset: Headset, time: number): void
}

export function* spacewalk(renderer: WebGLRenderer, ship: ReturnType<typeof cruiser>): Generator<void, Exterior> {
  const root = new Group(), hull = new Mesh(ship.geometry, ship.material)
  hull.position.z = BOW
  hull.scale.setScalar(17.5)
  const gear = evaGear(renderer)
  yield
  const detail = yield* hullDetail(renderer, ship)
  const safety = new MeshBasicMaterial({ color: 0xffb52b })
  const cable = new InstancedMesh(new CylinderGeometry(.014, .014, 1, 6), safety, 256)
  cable.frustumCulled = false
  const transform = new Matrix4(), orientation = new Quaternion()
  const centre = new Vector3(), scale = new Vector3(1, 1, 1)
  const y = new Vector3(0, 1, 0), end = new Vector3(), along = new Vector3()
  const anchor = new Vector3(-.84, -.36, HATCH - .15)
  const marker = new Board(renderer, 416, 88, 1)
  marker.write('hatch', c => {
    c.textAlign = 'center'
    marker.line('◇   AIRLOCK', 208, 43, 52, '#aaffef', 394)
    marker.ground()
  })
  marker.mesh.position.copy(collar).add(new Vector3(0, 1.45, -.25))
  const view = new Quaternion()
  root.add(hull, cable, marker.mesh, gear.root, detail.root)
  return { root, update(v: Interior, headset: Headset, time: number) {
    gear.update(v, headset, time)
    view.setFromEuler(v.angles)
    end.set(-.19, -.39, -.12).applyQuaternion(view).add(v.position)
    detail.update(v, time)
    const { path } = v.suit.tether
    let start = anchor
    cable.count = 0
    // Omit the fairlead while the pilot is still in the hatch.
    const first = path.length === 1 && v.position.z < HATCH + 1.5 && Math.abs(v.position.x) < 1 && Math.abs(v.position.y) < 1 && v.position.z > HATCH - 1.4 ? 1 : 0
    for (let i = first; i <= path.length && cable.count < cable.instanceMatrix.count; i++) {
      const finish = path[i] ?? end
      along.subVectors(finish, start)
      scale.y = along.length()
      if (scale.y > .001) {
        centre.lerpVectors(start, finish, .5)
        orientation.setFromUnitVectors(y, along.normalize())
        cable.setMatrixAt(cable.count++, transform.compose(centre, orientation, scale))
      }
      start = finish
    }
    cable.instanceMatrix.needsUpdate = true
    marker.mesh.visible = v.suit.distance > 2
    marker.mesh.scale.setScalar(Math.max(1, v.suit.distance * .13))
    marker.mesh.quaternion.copy(view)
    if (headset.on) marker.mesh.quaternion.multiply(headset.orientation)
  } }
}
