import { DoubleSide, Group, MathUtils, Mesh, type Vector3 } from 'three'
import { ROUND } from './ball.ts'
import shellVert from './glsl/ejecta.vert?raw'
import shellFrag from './glsl/ejecta.frag?raw'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import { additive, paint } from './paint.ts'

/** Thin outer shock and slower, clumpier ejecta. Combine both on a headset to limit overdraw. */
export class Ejecta {
  readonly group = new Group()
  private readonly light = { value: 1 }
  private readonly spread = { value: 0 }

  constructor() {
    for (const layer of QUEST ? [0] : [0, 1]) {
      const material = paint({
        uniforms: { uLight: this.light, uSpread: this.spread, uLayer: { value: layer } },
        vertexShader: shellVert, fragmentShader: noiseGlsl + shellFrag, side: DoubleSide, ...additive,
      })
      material.forceSinglePass = true
      const mesh = new Mesh(ROUND.at(360), material)
      mesh.frustumCulled = false
      mesh.renderOrder = 6
      this.group.add(mesh)
    }
  }

  update(position: Vector3, size: number, days: number, brightness: number) {
    this.group.visible = true
    this.group.position.copy(position)
    this.group.scale.setScalar(size)
    this.spread.value = 1 - 1 / (1 + 4 * days)
    this.light.value = (brightness / 1e9) ** 0.4 * (1 - MathUtils.smoothstep(days, 240, 365))
  }
}
