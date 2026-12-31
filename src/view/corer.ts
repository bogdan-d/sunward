import { CylinderGeometry, Matrix3, Mesh, Vector3, type IUniform } from 'three'
import type { Samples } from '../sim/samples.ts'
import type { Surface } from '../sim/surface.ts'
import { parts } from './hull.ts'
import { paint } from './paint.ts'
import lamps from './glsl/lamps.glsl?raw'

/** One metre-scale tripod. The orange sleeve and cutting head travel together. */
export function corer(uniforms: Record<string, IUniform>) {
  const { add, geometry } = parts()
  const drum = (r: number, y: number, h: number, color: number) =>
    add(new CylinderGeometry(r, r, h, 16).translate(0, y, 0), color)
  for (let i = 0; i < 3; i++) {
    const yaw = i * 2 * Math.PI / 3
    add(new CylinderGeometry(.027, .038, 1.17, 7).rotateZ(.27).translate(.27, .39, 0).rotateY(yaw), 0xcfccd2)
    add(new CylinderGeometry(.052, .08, .27, 8).translate(.385, .024, 0).rotateY(yaw), 0x384459)
  }
  drum(.145, .96, .14, 0x263244)
  drum(.082, 1.18, .35, 0xb5bfca)
  drum(.097, 1.37, .1, 0x48ceff)
  drum(.056, .55, 1, 0x8097aa)
  for (let i = 0; i < 3; i++) drum(.093, .25 + .16 * i, .135, 0xe87528)
  drum(.071, .053, .075, 0x12161a)
  const frame = new Matrix3(), up = new Vector3(0, 1, 0), origin = new Vector3()
  const progress = { value: 0 }
  const mesh = new Mesh(geometry(), paint({
    uniforms: { ...uniforms, uFrame: { value: frame }, uFoot: { value: origin }, uCut: progress },
    vertexShader: `
      attribute vec4 tint;
      uniform mat3 uFrame;
      uniform vec3 uFoot;
      uniform float uCut;
      varying vec3 vPoint, vNormal, enamel;
      varying float glow;
      void main() {
        vec3 p = position;
        if (p.y < .84 && length(p.xz) < .1) p.y -= .49*sin(uCut*3.14159);
        vPoint = uFoot + uFrame*p*.001;
        vNormal = uFrame*normal;
        enamel = tint.rgb;
        glow = tint.a;
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader: lamps + `
      uniform vec3 uSun, uLight, uHaze, uViewer;
      uniform float uCut, uFog;
      varying vec3 vPoint, vNormal, enamel;
      varying float glow;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 c = enamel*(vec3(.18,.22,.26)+uLight*max(0.,dot(n,uSun))+lamps(vPoint,n));
        if (glow > .5) c = uCut < 1. ? vec3(2.,.53,.1)*(.8+.55*cos(34.*uCut)) : vec3(.1,2.1,1.8);
        gl_FragColor = vec4(mix(c,uHaze,1.-exp(-uFog*distance(vPoint,uViewer))),1.);
      }`,
  }))
  mesh.scale.setScalar(.001)
  function update(samples: Samples, ground: Surface, anchor: Vector3) {
    const { field, local } = samples
    mesh.visible = field?.core.world === ground.host.body.id
    if (!mesh.visible || !field) return
    mesh.position.copy(local).multiplyScalar(ground.radius(local)).sub(anchor)
    mesh.quaternion.setFromUnitVectors(up, local)
    mesh.updateMatrix()
    frame.setFromMatrix4(mesh.matrix).multiplyScalar(1000)
    origin.copy(mesh.position)
    progress.value = field.progress
  }
  return { mesh, update }
}
