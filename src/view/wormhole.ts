import { BackSide, Matrix3, Matrix4, Mesh, Quaternion, SphereGeometry, type Texture, Vector3 } from 'three'
import type { Ship } from '../sim/ship.ts'
import type { Stage } from './stage.ts'
import { noiseGlsl } from './noise.ts'
import { paint } from './paint.ts'
import fragment from './glsl/wormhole.frag?raw'

const reduce = matchMedia('(prefers-reduced-motion: reduce)')
const rotation = new Matrix4(), inverse = new Quaternion(), forward = new Vector3()

/** One shell behind the hull for both eyes. The other end uses the existing
 * planet and sky textures, without rendering a second scene each frame. */
export class Passage {
  private readonly u = {
    uMap: { value: null as Texture | null }, uLayer: { value: null as Texture | null }, uSky: { value: null as Texture | null },
    uFar: { value: new Matrix3() }, uPlanet: { value: new Matrix3() }, uSpace: { value: new Matrix3() },
    uCentre: { value: new Vector3() }, uSun: { value: new Vector3() }, uPortal: { value: new Vector3() },
    uSaturn: { value: false }, uCloudTurn: { value: 0 }, uCloudCover: { value: 1 },
    uTime: { value: 0 }, uTravel: { value: 0 }, uMotion: { value: 1 },
    uScale: { value: 1 }, uRadius: { value: 1 },
  }

  readonly mesh = new Mesh(new SphereGeometry(1, 32, 18), paint({
    uniforms: this.u, side: BackSide, transparent: true, depthWrite: false,
    vertexShader: `
      varying vec3 vRay, vOffset;
      uniform float uScale;
      void main() {
        mat3 basis = mat3(modelViewMatrix);
        vec3 eye = -modelViewMatrix[3].xyz * basis / dot(basis[0],basis[0]);
        vRay = position - eye;
        vOffset = eye * uScale;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: noiseGlsl + fragment,
  }))

  constructor() {
    // Cover stellar glare (20), leaving exhaust and flight instruments in front.
    this.mesh.renderOrder = 21
  }

  update(ship: Ship, stage: Stage, time: number) {
    const { mesh, u } = this, gate = ship.wormhole
    mesh.visible = false
    if (!gate || !gate.active && ship.jumpTime && ship.jumpTime < 1 || ship.surveying) return
    const { near, far, progress } = gate, { host } = far
    const planet = stage.planets.get(host.body.id)
    if (!planet) return
    const offset = u.uPortal.value.subVectors(near.host.position, ship.position).add(near.offset)
    const range = offset.length()
    if (!gate.active && (range > near.radius * 100 || range < near.radius)) return
    // On release the mouth is entirely aft. In VR cull against the pilot's gaze.
    if (!gate.active) {
      forward.set(0, 0, -1)
      if (stage.headset.on) forward.applyQuaternion(stage.headset.orientation)
      const cockpit = stage.headset.on && !ship.external && !ship.interior && !ship.walker
      forward.applyQuaternion(cockpit ? ship.attitude : ship.view)
      if (offset.dot(forward) < -2 * near.radius) return
    }
    mesh.visible = true
    mesh.quaternion.copy(mesh.parent!.quaternion).invert().multiply(ship.attitude)
    offset.applyQuaternion(inverse.copy(ship.attitude).invert()).divideScalar(near.radius)
    // Keep the near mouth behind any intervening planet, and the tunnel
    // outside even the most distant chase camera.
    const km = stage.rig.localKm
    u.uScale.value = Math.max(12, progress ? 40 : (range - near.radius) / km)
    mesh.scale.setScalar(u.uScale.value)
    u.uRadius.value = near.radius / km
    u.uTravel.value = progress
    u.uTime.value = time
    u.uMotion.value = reduce.matches ? .06 : stage.headset.on ? .38 : 1
    u.uSaturn.value = host.body.id === 'saturn'
    u.uMap.value = planet.groundMap
    u.uLayer.value = planet.ringMap ?? planet.cloudMap
    u.uCloudTurn.value = planet.cloudTurn
    u.uCloudCover.value = planet.cloudOpacity
    u.uSky.value = stage.sky.map.value
    u.uSpace.value.setFromMatrix4(rotation.makeRotationFromQuaternion(ship.attitude))
    u.uFar.value.setFromMatrix4(rotation.makeRotationFromQuaternion(far.exit))
    inverse.copy(host.spin).invert()
    u.uSun.value.subVectors(ship.world.get('sun').position, host.position).normalize().applyQuaternion(inverse)
    if (progress >= .5) u.uCentre.value.subVectors(ship.position, host.position)
    else u.uCentre.value.copy(far.offset)
    u.uCentre.value.divideScalar(host.body.radius).applyQuaternion(inverse)
    u.uPlanet.value.setFromMatrix4(rotation.makeRotationFromQuaternion(inverse.multiply(far.exit)))
  }
}
