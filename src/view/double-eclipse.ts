import { MathUtils, Vector2, Vector3 } from 'three'
import { doubleEclipseAt } from '../sim/double-eclipse.ts'
import type { World } from '../sim/world.ts'
import fragmentShader from './glsl/double-eclipse.frag?raw'
import { noiseGlsl } from './noise.ts'
import { groundSky } from './solar-eclipse.ts'

/** A Sun-tracking panorama. Frame all three discs at the same magnification,
 * backing off near the horizon as in the historical eclipse views. */
export class DoubleEclipse {
  private readonly uniforms = {
    uSun: { value: new Vector3() }, uRadius: { value: 0 },
    uNear: { value: new Vector3() }, uFar: { value: new Vector3() },
    uLight: { value: 0 }, uFlow: { value: new Vector2() },
  }
  readonly group = groundSky(noiseGlsl + fragmentShader, this.uniforms)

  update(world: World) {
    const sky = doubleEclipseAt(world), { moon, iris } = sky, u = this.uniforms
    const elevation = Math.min(17, sky.altitude) * MathUtils.DEG2RAD
    const zoom = MathUtils.clamp(1.7 * sky.altitude, 1, 28)
    u.uSun.value.set(0, Math.sin(elevation), -Math.cos(elevation))
    u.uRadius.value = Math.tan(Math.min(0.7, sky.sunRadius * zoom))
    const near = iris.range < moon.range ? iris : moon, far = near === iris ? moon : iris
    u.uNear.value.set(near.right, near.up, near.radius)
    u.uFar.value.set(far.right, far.up, far.radius)
    u.uLight.value = Math.sqrt(1 - sky.obscuration) * MathUtils.smoothstep(sky.altitude, -6, 12)
    const phase = (world.ut % 1) * Math.PI * 48
    u.uFlow.value.set(Math.cos(phase), Math.sin(phase))
    return sky
  }
}
