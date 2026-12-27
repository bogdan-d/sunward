import { BackSide, Color, MathUtils, Mesh, SphereGeometry, Vector3 } from 'three'
import { LOOKS } from '../data/looks.ts'
import type { Body } from '../data/bodies.ts'
import type { Ship } from '../sim/ship.ts'
import { terrain } from './terrain.ts'
import { noiseGlsl } from './noise.ts'
import { paint } from './paint.ts'
import sky from './glsl/surfaceSky.frag?raw'

const { smoothstep } = MathUtils
const tint = new Color()

/** Broad fronts travel through body-fixed coordinates as the simulation advances. Illustrative weather, not a forecast. */
function dustAt(ship: Ship, up: Vector3) {
  if (ship.marsDust !== 'Local') return ship.marsDust === 'Storm' ? 1 : 0
  const t = ship.world.ut
  const front = Math.sin(1.38 * t + 6 * up.x - 3 * up.z) + 0.62 * Math.sin(0.39 * t + 4 * up.y + 2 * up.z)
  return smoothstep(front, 0.59, 1.56)
}

/** A single scattering approximation. The dome, ground and stones share a horizon colour and extinction. */
export class Weather {
  readonly uniforms = {
    uUp: { value: new Vector3() }, uSun: { value: new Vector3() }, uLight: { value: new Color() },
    uHaze: { value: new Color() }, uZenith: { value: new Color() }, uGlow: { value: new Color() },
    uSunSize: { value: 0 }, uAir: { value: 0 }, uFog: { value: 0 }, uDust: { value: 0 }, uTime: { value: 0 },
  }
  readonly sky = new Mesh(new SphereGeometry(1, 36, 22), paint({
    uniforms: this.uniforms,
    vertexShader: `
      varying vec3 vRay;
      void main() {
        vRay = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: noiseGlsl + sky, side: BackSide, transparent: true, depthWrite: false,
  }))

  constructor() {
    this.sky.renderOrder = 4
    this.sky.frustumCulled = false
  }

  update(ship: Ship, body: Body, up: Vector3, altitude: number, fade: number, dt: number) {
    const { uniforms: u, sky } = this
    const id = body.template ?? body.id
    const air = terrain(body).air
    const top = LOOKS[id]?.air?.top ?? 0.035
    const depth = air * (1 - smoothstep(altitude / body.radius, 0, top)) ** 2.4
    const thin = id === 'pluto' || id === 'triton'
    u.uAir.value = Math.min(1, depth * (thin ? 0.08 : 1)) * fade
    sky.visible = u.uAir.value > 0.001
    u.uDust.value = 0
    u.uFog.value = 0
    if (!sky.visible) return
    const mars = id === 'mars', thick = id === 'venus' || id === 'titan'
    const dust = mars ? dustAt(ship, up) * u.uAir.value : 0
    const h = u.uSun.value.dot(up), day = smoothstep(h, -0.19, 0.32)
    const dusk = (1 - smoothstep(Math.abs(h), 0.015, 0.34)) * smoothstep(h, -0.17, -0.01)
    const beam = smoothstep(h, -0.10, 0.005) * (thick ? 0.14 : 1) * (1 - dust * 0.96)
    u.uUp.value.copy(up)
    u.uDust.value = dust
    if (!ship.paused && !ship.planner) u.uTime.value += dt
    u.uFog.value = u.uAir.value * (thick ? 0.42 : mars ? 0.067 + 2.5 * dust ** 3 : 0.036)
    u.uZenith.value.set(mars ? 0x9d6450 : thick ? 0xbc702b : 0x327adc)
      .lerp(tint.set(0xb87541), dust).multiplyScalar(0.012 + day * 0.82)
    u.uHaze.value.set(mars ? 0xf1aa7d : thick ? 0xffc679 : 0xb9dbff)
      .lerp(tint.set(mars ? 0xa95840 : 0xff7333), dusk).multiplyScalar(0.009 + day * 0.77 + dusk * 0.18)
    // Martian dust scatters a blue aureole around the setting Sun.
    u.uGlow.value.set(0xffedc4).lerp(tint.set(mars ? 0x7dbaff : 0xff6724), dusk)
      .multiply(u.uLight.value).multiplyScalar(beam)
    u.uLight.value.lerp(tint.set(0xff8844).multiply(u.uLight.value), dusk * (mars ? 0.27 : 0.81))
      .multiplyScalar((thick ? 0.48 : 1) * (1 - 0.87 * dust))
  }
}
