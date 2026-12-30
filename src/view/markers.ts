import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Points, type ShaderMaterial, type IUniform, type Vector3 } from 'three'
import { BODIES, type BodyId } from '../data/bodies.ts'
import { colorOf } from '../data/looks.ts'
import { additive, paint } from './paint.ts'

/** Worlds too small to resolve show as points of light, the way planets look from Earth. */
export class Markers {
  readonly points: Points<BufferGeometry, ShaderMaterial>
  private readonly position: BufferAttribute
  private readonly strength: BufferAttribute
  private readonly index = new Map(BODIES.map((b, i) => [b.id, i]))

  constructor(pixelScale: IUniform<number>) {
    const g = new BufferGeometry()
    const count = BODIES.length + 1
    this.position = new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage)
    this.strength = new BufferAttribute(new Float32Array(count), 1).setUsage(DynamicDrawUsage)
    const color = new BufferAttribute(new Float32Array(count * 3), 3)
    BODIES.forEach((b, i) => {
      const c = new Color(colorOf(b.id))
      color.setXYZ(i, c.r, c.g, c.b)
    })
    g.setAttribute('position', this.position)
    g.setAttribute('aStrength', this.strength)
    g.setAttribute('aColor', color)
    this.points = new Points(
      g,
      paint({
        uniforms: { uScale: pixelScale },
        vertexShader: `
          attribute float aStrength; attribute vec3 aColor; uniform float uScale; varying vec3 vColor;
          void main() {
            vColor = aColor * aStrength;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = aStrength < 0. ? 19.*uScale : aStrength > 0.0 ? (4.0 + 5.0 * aStrength) * uScale : 0.0;
            if (aStrength < 0.) vColor = vec3(-1.);
          }`,
        fragmentShader: `varying vec3 vColor;
          void main() {
            vec2 p = abs(gl_PointCoord * 2.0 - 1.0);
            float r = length(p);
            if (r > 1.0) discard;
            if (vColor.r < 0.) {
              float crosshair = max(1.-smoothstep(.05,.18,min(p.x,p.y)), 1.-smoothstep(.03,.16,abs(r-.55)));
              gl_FragColor = vec4(vec3(1.,.72,.35) * crosshair,1.);
            } else gl_FragColor = vec4(vColor * (exp(-r * r * 9.0) * 1.9 + 0.10 * (1.0 - r)), 1.0);
          }`,
        ...additive,
      }),
    )
    this.points.frustumCulled = false
    this.points.renderOrder = 8
  }

  set(id: BodyId, at: Vector3, strength: number) {
    const i = this.index.get(id)!
    this.position.setXYZ(i, at.x, at.y, at.z)
    this.strength.setX(i, strength)
  }

  centre(at?: Vector3) {
    if (at) this.position.setXYZ(BODIES.length, at.x, at.y, at.z)
    this.strength.setX(BODIES.length, at ? -1 : 0)
  }

  flush() {
    this.position.needsUpdate = true
    this.strength.needsUpdate = true
  }
}
