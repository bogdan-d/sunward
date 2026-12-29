import { BackSide, BoxGeometry, DataTexture, Group, HalfFloatType, LinearFilter, Mesh, RGBAFormat, type Vector3 } from 'three'
import { horizon } from '../../sim/accretion.ts'
import { SOLAR_GM } from '../../sim/experiment.ts'
import { ANGLES, CRITICAL, RAYS } from '../../sim/light-rays.ts'
import fragment from '../glsl/dark.frag?raw'
import { noiseGlsl } from '../noise.ts'
import { paint, room } from '../paint.ts'

const radius = horizon(SOLAR_GM * 4e6)

/** A thin disk around a Schwarzschild hole. Each eye follows its own rays in the same table. */
export function heart(samples: Uint16Array<ArrayBuffer>) {
  const group = new Group(), time = { value: 0 }
  const rays = new DataTexture(samples, ANGLES, RAYS, RGBAFormat, HalfFloatType)
  rays.minFilter = rays.magFilter = LinearFilter
  rays.needsUpdate = true
  group.add(new Mesh(new BoxGeometry(42, 42, 42), paint({
    uniforms: { uTime: time, uMixed: room, uRays: { value: rays } },
    defines: { ANGLES, RAYS, CRITICAL },
    side: BackSide, transparent: true, premultipliedAlpha: true, depthWrite: false,
    vertexShader: `
      varying vec3 vEye, vRay;
      void main() {
        mat3 basis = mat3(modelViewMatrix);
        vEye = -modelViewMatrix[3].xyz * basis / dot(basis[0],basis[0]);
        vRay = position - vEye;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: noiseGlsl + fragment,
  })))
  return {
    group,
    update(seconds: number) { time.value = seconds },
    reading(_seconds: number, eye: Vector3) {
      return `4 million solar masses\nHorizon radius · ${(radius / 1e6).toFixed(2)} million km\nRange · ${eye.length().toFixed(1)} horizon radii`
    },
    dispose() { rays.dispose() },
  }
}
