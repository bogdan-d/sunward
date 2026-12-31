import { CylinderGeometry, Group, Mesh, MeshBasicMaterial, Quaternion, Vector3, type WebGLRenderer } from 'three'
import { BOW, HATCH, collar } from '../sim/spacewalk.ts'
import type { Interior } from '../sim/interior.ts'
import { Board } from '../ui/board.ts'
import type { Headset } from './headset.ts'
import type { cruiser } from './hull.ts'
import { evaGear } from './eva.ts'

/** In airlock coordinates. Reuse the flight model at true scale, independently of the chase camera. */
export function spacewalk(renderer: WebGLRenderer, ship: ReturnType<typeof cruiser>) {
  const root = new Group(), hull = new Mesh(ship.geometry, ship.material)
  hull.position.z = BOW
  hull.scale.setScalar(17.5)
  const gear = evaGear(renderer)
  const safety = new MeshBasicMaterial({ color: 0xffb52b })
  const cable = new Mesh(new CylinderGeometry(.014, .014, 1, 6), safety)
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
  root.add(hull, cable, marker.mesh, gear.root)
  return { root, update(v: Interior, headset: Headset, time: number) {
    gear.update(v, headset, time)
    view.setFromEuler(v.angles)
    end.set(-.19, -.39, -.12).applyQuaternion(view).add(v.position)
    along.subVectors(end, anchor)
    cable.position.lerpVectors(anchor, end, .5)
    cable.scale.y = along.length()
    cable.quaternion.setFromUnitVectors(y, along.normalize())
    marker.mesh.visible = v.suit.distance > 2
    marker.mesh.scale.setScalar(Math.max(1, v.suit.distance * .13))
    marker.mesh.quaternion.copy(view)
    if (headset.on) marker.mesh.quaternion.multiply(headset.orientation)
  } }
}
