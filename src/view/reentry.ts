import { DoubleSide, Matrix4, Mesh, PlaneGeometry, Quaternion, Vector3, type Object3D } from 'three'
import type { Ship } from '../sim/ship.ts'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import { additive, blend, paint } from './paint.ts'
import vertexShader from './glsl/reentry.vert?raw'
import fragment from './glsl/reentry.frag?raw'

const aft = new Vector3(0, 0, 1), direction = new Vector3(), rotation = new Quaternion()

/** A single open shock layer in hull coordinates, shared by both ships and both eyes. */
export class Reentry {
  private readonly uniforms = {
    uAxes: { value: new Vector3() }, uFrame: { value: new Matrix4() },
    uHeat: { value: 0 }, uTime: { value: 0 }, uBridge: { value: false },
  }
  readonly mesh = new Mesh(new PlaneGeometry(1, 1, QUEST ? 40 : 72, QUEST ? 22 : 40), paint({
    ...additive, side: DoubleSide, forceSinglePass: true, uniforms: this.uniforms,
    vertexShader, fragmentShader: noiseGlsl + fragment,
  }))

  constructor() {
    this.mesh.visible = this.mesh.frustumCulled = false
    this.mesh.renderOrder = 8
  }

  update(ship: Ship, hull: Object3D, cabin: Object3D, time: number, headset: boolean) {
    const { mesh, uniforms: u } = this, { space } = ship.systems, { dive } = ship, { velocity } = ship.arcade
    // A dive is flown by the arcade engines, which do not heat the hull by themselves.
    const diving = dive && !dive.over && velocity.lengthSq() > 0, glow = diving ? Math.max(space.plasma, dive.site.fire * dive.depth ** 1.5) : space.plasma
    mesh.visible = glow > 0.001 && !ship.impact && !ship.secured && !ship.drive.active &&
      !ship.jumpTime && !ship.surveying && !ship.interior && !ship.systems.lost
    if (!mesh.visible) return
    const parent = ship.external ? hull : cabin
    if (mesh.parent !== parent) parent.add(mesh)
    blend(mesh.material, headset)
    // The cockpit is built in metres. Keep the glow outside its windows, inside the local sky.
    mesh.scale.setScalar(ship.external ? 1 : Math.min(3.5, ship.hullMetres))
    u.uBridge.value = !ship.external
    u.uHeat.value = glow
    u.uTime.value = time
    const axes = u.uAxes.value
    if (ship.mothership) axes.set(1.65, 0.94, 2.12)
    else axes.set(1.36, 0.67, 2.12)
    // Orient in unit-sphere space so stretching the shell over the hull preserves the wind direction.
    direction.copy(diving ? velocity : space.flow).applyQuaternion(rotation.copy(ship.attitude).invert()).divide(axes).normalize()
    u.uFrame.value.makeRotationFromQuaternion(rotation.setFromUnitVectors(aft, direction))
  }
}
