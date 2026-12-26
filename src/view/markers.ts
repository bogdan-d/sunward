import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Points, ShaderMaterial, type IUniform, type Vector3 } from 'three'
import { BODIES, type BodyId } from '../data/bodies.ts'
import { colorOf } from '../data/looks.ts'
import { additive } from './planet.ts'

/** Worlds too small to resolve show as points of light, the way planets look from Earth. */
export class Markers {
  readonly points: Points<BufferGeometry, ShaderMaterial>
  private readonly position: BufferAttribute
  private readonly strength: BufferAttribute
  private readonly index = new Map(BODIES.map((b, i) => [b.id, i]))

  constructor(pixelScale: IUniform<number>) {
    const g = new BufferGeometry()
    this.position = new BufferAttribute(new Float32Array(BODIES.length * 3), 3).setUsage(DynamicDrawUsage)
    this.strength = new BufferAttribute(new Float32Array(BODIES.length), 1).setUsage(DynamicDrawUsage)
    const color = new BufferAttribute(new Float32Array(BODIES.length * 3), 3)
    BODIES.forEach((b, i) => {
      const c = new Color(colorOf(b.id))
      color.setXYZ(i, c.r, c.g, c.b)
    })
    g.setAttribute('position', this.position)
    g.setAttribute('aStrength', this.strength)
    g.setAttribute('aColor', color)
    this.points = new Points(
      g,
      new ShaderMaterial({
        uniforms: { uScale: pixelScale },
        vertexShader: `
          attribute float aStrength; attribute vec3 aColor; uniform float uScale; varying vec3 vColor;
          void main() {
            vColor = aColor * aStrength;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = aStrength > 0.0 ? (4.0 + 5.0 * aStrength) * uScale : 0.0;
          }`,
        fragmentShader: `varying vec3 vColor; void main() { float r = length(gl_PointCoord * 2.0 - 1.0); if (r > 1.0) discard; gl_FragColor = vec4(vColor * (exp(-r * r * 9.0) * 1.9 + 0.10 * (1.0 - r)), 1.0); }`,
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

  flush() {
    this.position.needsUpdate = true
    this.strength.needsUpdate = true
  }
}
