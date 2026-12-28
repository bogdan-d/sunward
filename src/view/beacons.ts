import { CylinderGeometry, InstancedMesh, Matrix4, Quaternion, Vector3, type IUniform } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Surface } from '../sim/surface.ts'
import type { SurfaceLog } from '../sim/surface-nav.ts'
import { paint } from './paint.ts'
import lamps from './glsl/lamps.glsl?raw'

/** One draw for the nearby survey masts. All pieces are modelled in metres from the foot. */
export function beacons(uniforms: Record<string, IUniform>) {
  const part = (top: number, bottom: number, from: number, to: number) =>
    new CylinderGeometry(top, bottom, to - from, 12).translate(0, (to + from) / 2, 0)
  const shape = mergeGeometries([
    part(0.19, 0.21, -0.15, 0.06), part(0.07, 0.17, 0.06, 0.17),
    part(0.041, 0.054, 0.17, 1.14), part(0.085, 0.06, 1.14, 1.24),
    part(0.074, 0.074, 1.24, 1.4), part(0.03, 0.095, 1.4, 1.45),
  ])
  const mesh = new InstancedMesh(shape, paint({
    uniforms,
    vertexShader: `
      varying vec3 vPoint, vNormal;
      varying float height;
      void main() {
        height = position.y;
        vNormal = mat3(instanceMatrix) * normal;
        vPoint = (instanceMatrix * vec4(position,1.)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(vPoint,1.);
      }`,
    fragmentShader: lamps + `
      uniform vec3 uSun, uLight, uHaze, uViewer;
      uniform float uTime, uFog;
      varying vec3 vPoint, vNormal;
      varying float height;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 enamel = vec3(.042,.065,.09);
        if (height > .18 && height < 1.13) {
          enamel = mix(vec3(.92,.24,.028), vec3(.8,.86,.92), step(.67,fract(height*3.)));
        }
        vec3 c = enamel*(vec3(.11,.14,.18)+uLight*max(0.,dot(n,uSun))+lamps(vPoint,n));
        if (height > 1.24 && height < 1.4) c = vec3(2.6,.64,.06)*(1.+2.*pow(.5+.5*cos(uTime*4.),8.));
        if (abs(height-1.17)<.007 || abs(height-.04)<.009) c = vec3(.23,1.3,1.8);
        gl_FragColor = vec4(mix(c,uHaze,1.-exp(-uFog*distance(vPoint,uViewer))),1.);
      }`,
  }), 64)
  mesh.frustumCulled = false
  mesh.visible = false
  mesh.count = 0
  const last = new Vector3(), up = new Vector3(0, 1, 0), metre = new Vector3().setScalar(0.001)
  const position = new Vector3(), rotation = new Quaternion(), matrix = new Matrix4()
  let previous: SurfaceLog | undefined, revision = -1
  function update(ground: Surface, log: SurfaceLog | undefined, anchor: Vector3) {
    if (previous === log && (!log || revision === log.revision && last.equals(anchor))) return
    previous = log
    revision = log?.revision ?? -1
    last.copy(anchor)
    mesh.visible = false
    mesh.count = 0
    if (!log) return
    const centre = anchor.clone().normalize(), range = 2 / ground.host.body.radius
    const near = log.marks.filter(m => m.kind === 'beacon' && m.local.distanceTo(centre) < range)
    if (near.length > mesh.instanceMatrix.count)
      near.sort((a, b) => a.local.distanceToSquared(centre) - b.local.distanceToSquared(centre))
    for (const { local } of near) {
      position.copy(local).multiplyScalar(ground.radius(local)).sub(anchor)
      mesh.setMatrixAt(mesh.count++, matrix.compose(position, rotation.setFromUnitVectors(up, local), metre))
      if (mesh.count === mesh.instanceMatrix.count) break
    }
    mesh.instanceMatrix.needsUpdate = mesh.visible = mesh.count > 0
  }
  return { mesh, update }
}
