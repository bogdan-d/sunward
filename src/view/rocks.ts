import { IcosahedronGeometry, InstancedMesh, Matrix4, Vector3 } from 'three'
import { ROCKS } from '../sim/field.ts'
import type { Ship } from '../sim/ship.ts'
import { AU } from '../sim/world.ts'
import { noiseGlsl } from './noise.ts'
import { paint } from './paint.ts'
import { UNITS_PER_AU } from './scale.ts'

const matrix = new Matrix4(), offset = new Vector3(), scale = new Vector3()

/** One instanced draw around the flight origin. Keep the centres in double precision until the last subtraction. */
export function rocks() {
  const sun = new Vector3()
  const mesh = new InstancedMesh(new IcosahedronGeometry(1, 2), paint({
    uniforms: { sun: { value: sun } },
    vertexShader: `
      varying vec3 local, point;
      void main() {
        float seed = float(gl_InstanceID);
        float lump = 0.065 * sin(7.5*position.x + seed) * sin(6.3*position.y + seed) + 0.04 * sin(12.*position.z + seed);
        local = position + fract(seed * vec3(0.13,0.27,0.41))*12.;
        vec4 p = instanceMatrix * vec4(position * (1. + lump), 1.);
        point = p.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: noiseGlsl + `
      uniform vec3 sun;
      varying vec3 local, point;
      void main(){
        vec3 n = normalize(cross(dFdx(point), dFdy(point)));
        float detail = noise(local*7.) + .42*noise(local*38.);
        float scatter = .06 + max(0.,dot(n,sun)) * (0.72 + 0.38*detail);
        gl_FragColor = vec4(vec3(.58,.47,.39) * scatter * (1.+.45*detail),1.);
      }`,
  }), ROCKS)
  mesh.frustumCulled = mesh.visible = false
  function update(ship: Ship, metre: number, light: Vector3, time: number) {
    mesh.visible = !!ship.field?.visible
    if (!ship.field || !mesh.visible) return
    mesh.quaternion.copy(mesh.parent!.quaternion).invert()
    mesh.scale.setScalar(UNITS_PER_AU / (AU * metre))
    sun.copy(light)
    const { host, rocks } = ship.field
    let i = 0
    for (const { at, radius } of rocks) {
      if (!radius) continue
      offset.subVectors(host.position, ship.position).add(at)
      matrix.makeRotationZ(i * 3.8 + time * (0.011 + 0.005 * (i % 7)))
      matrix.scale(scale.set(radius, radius * (0.78 + (i % 5) * 0.06), radius * 0.95)).setPosition(offset)
      mesh.setMatrixAt(i++, matrix)
    }
    mesh.count = i
    mesh.instanceMatrix.needsUpdate = true
  }
  return { mesh, update }
}
