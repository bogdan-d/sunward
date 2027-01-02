import { BackSide, Color, MathUtils, Mesh, SphereGeometry, Vector3, Vector4, type Texture } from 'three'
import { lookOf, toneOf } from '../data/looks.ts'
import { madeOf } from '../sim/creation.ts'
import type { Ship } from '../sim/ship.ts'
import type { Surface } from '../sim/surface.ts'
import { canyon, stormAt, variableWeather } from '../sim/weather.ts'
import type { PlanetView } from './planet.ts'
import { terrain } from './terrain.ts'
import { noiseGlsl } from './noise.ts'
import { paint } from './paint.ts'
import sky from './glsl/surfaceSky.frag?raw'
import clouds from './glsl/clouds.frag?raw'

const { smoothstep } = MathUtils
const tint = new Color()

const calm = matchMedia('(prefers-reduced-motion: reduce)')
const ray = `
  varying vec3 vRay;
  void main() {
    vRay = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
  }`

/** A single scattering approximation. The dome, ground and stones share a horizon colour and extinction. */
export class Weather {
  readonly uniforms = {
    uUp: { value: new Vector3() }, uSun: { value: new Vector3() }, uLight: { value: new Color() },
    uHaze: { value: new Color() }, uZenith: { value: new Color() }, uGlow: { value: new Color() },
    uSunSize: { value: 0 }, uAir: { value: 0 }, uFog: { value: 0 }, uDust: { value: 0 }, uTime: { value: 0 },
    uStorm: { value: 0 }, uFlash: { value: 0 }, uLimb: { value: new Vector3() },
    uBanks: { value: new Vector4() },
  }
  private readonly layer = {
    uGeometry: { value: new Vector3() }, uBase: { value: 0 }, uRoof: { value: 0 }, uCover: { value: 0 },
    uClouds: { value: null as Texture | null }, uCloudTurn: { value: 0 }, uDeckColor: { value: new Color() }, uEarth: { value: false },
  }
  readonly sky = new Mesh(new SphereGeometry(1, 36, 22), paint({
    uniforms: this.uniforms, vertexShader: ray,
    fragmentShader: noiseGlsl + sky, side: BackSide, transparent: true, depthWrite: false,
  }))
  readonly deck = new Mesh(this.sky.geometry, paint({
    uniforms: { ...this.uniforms, ...this.layer }, vertexShader: ray, fragmentShader: noiseGlsl + clouds,
    side: BackSide, transparent: true, depthWrite: false,
  }))

  constructor() {
    this.sky.renderOrder = 4
    this.deck.renderOrder = 4.5
    this.sky.frustumCulled = false
    this.deck.frustumCulled = false
  }

  update(ship: Ship, ground: Surface, up: Vector3, altitude: number, fade: number, dt: number, planet: PlanetView, showClouds: boolean) {
    const { uniforms: u, layer, sky, deck } = this
    const body = ground.host.body
    const id = body.template ?? body.id
    const { air, clouds } = terrain(body)
    if (!ship.paused && !ship.surveying && !ship.planning && !ship.walker?.map) u.uTime.value += dt
    const earth = id === 'earth', mars = id === 'mars', thick = id === 'venus' || id === 'titan'
    const storm = variableWeather(id) ? stormAt(body, up, ship.world.ut, ship.weather[id]) * Math.min(1, air) : 0
    u.uStorm.value = storm * fade
    const pulse = (u.uTime.value + 3.8) % 6.4
    u.uFlash.value = earth && !calm.matches ? smoothstep(storm, .5, 1) * (1 - smoothstep(altitude, 8, 24))
      * (1 - smoothstep(pulse, .06, .48)) * smoothstep(pulse, 0, .06) : 0
    u.uUp.value.copy(up)
    deck.visible = fade > 0 && (thick || earth && showClouds) && air > .01 && clouds > .01
    if (deck.visible) {
      // Lift the deck over high plateaus. Below its base, the real terrain
      // must occlude the clouds even on a long sightline across a valley.
      const base = layer.uBase.value = earth ? Math.max(1.45, (ground.heights?.at(up) ?? 0) + 1) : id === 'venus' ? 49 : 11
      const roof = layer.uRoof.value = earth ? base + 7.55 + 5 * storm : id === 'venus' ? 70 : 30
      layer.uDeckColor.value.set(earth ? 0xf2f7ff : body.world ? toneOf(body) : id === 'venus' ? 0xffdaa1 : 0xffc577)
      layer.uGeometry.value.set(body.radius, altitude, fade)
      layer.uEarth.value = earth
      layer.uClouds.value = planet.cloudMap
      layer.uCloudTurn.value = planet.cloudTurn
      layer.uCover.value = clouds * Math.min(1, air) * (earth && ship.weather.earth === 'Clear' ? .08 : 1)
      deck.scale.setScalar(altitude < base ? 2 * body.radius : Math.max(.12, .9 * (altitude - roof)))
    }
    const top = lookOf(body)?.air?.top ?? 0.035
    const depth = air * (1 - smoothstep(altitude / body.radius, 0, top)) ** (thick ? 1 : 2.4)
    const thin = id === 'pluto' || id === 'triton'
    u.uAir.value = Math.min(1, depth * (thin ? 0.08 : 1)) * fade
    // At altitude the horizon falls below the local horizontal. Keep a
    // grazing column of air even when the sky straight up is already black.
    const deckHeight = thick && deck.visible ? layer.uRoof.value : 0
    const aboveDeck = altitude - deckHeight
    const limb = Math.min(air, 1) * (thin ? .04 : 1) * fade * smoothstep(aboveDeck / body.radius, .003, .023)
    u.uLimb.value.set(body.radius + deckHeight, aboveDeck, limb)
    sky.visible = u.uAir.value > 0.001 || limb > .001
    sky.scale.setScalar(limb ? .8 * aboveDeck : 2 * body.radius)
    sky.renderOrder = limb ? 4.8 : 4
    u.uDust.value = 0
    u.uFog.value = 0
    if (!sky.visible) return
    const dust = mars ? storm * u.uAir.value : 0
    const valley = mars && !body.world ? canyon.weight(up) * (1 - smoothstep(altitude, 0, 7)) : 0
    const banks = u.uBanks.value.set(0, 0, 0, 0)
    if (valley && ship.weather.mars === 'Storm') {
      const { x, y, z } = canyon.west
      banks.set(x * valley, y * valley, z * valley, canyon.position(up, ship.world.ut))
    }
    const h = u.uSun.value.dot(up), day = smoothstep(h, -0.19, 0.32)
    const dusk = (1 - smoothstep(Math.abs(h), 0.015, 0.34)) * smoothstep(h, -0.17, -0.01)
    const beam = smoothstep(h, -0.10, 0.005) * (thick ? 0.14 : 1) * (1 - dust * 0.96)
    u.uDust.value = dust
    const above = smoothstep(altitude, 1, 45)
    // Let the opposite escarpment show through the breaks in the dust.
    const extinction = thick ? .32 : mars ? .067 - .042 * valley + .78 * dust ** 3 : .036 * (body.world ? .5 : 1) + .095 * storm
    u.uFog.value = u.uAir.value * extinction * (1 - .93 * above)
    const own = body.world && madeOf(body.world).sky
    u.uZenith.value.set(own?.[0] ?? (mars ? 0x9d6450 : thick ? 0xbc702b : 0x327adc))
      .lerp(tint.set(0xb87541), dust).multiplyScalar(0.012 + day * 0.82)
    u.uHaze.value.set(own?.[1] ?? (mars ? 0xf1aa7d : thick ? 0xffc679 : 0xb9dbff))
      .lerp(tint.set(mars ? 0xa95840 : 0xff7333), dusk).multiplyScalar(0.009 + day * 0.77 + dusk * 0.18)
    // At night silhouette the walls against cool airglow, keeping the Sun below the horizon.
    if (valley) u.uHaze.value.lerp(tint.setRGB(.046, .037, .072), valley * (1 - day) * (1 - dusk))
    // Martian dust scatters a blue aureole around the setting Sun.
    u.uGlow.value.set(0xffedc4).lerp(tint.set(mars ? 0x7dbaff : 0xff6724), dusk)
      .multiply(u.uLight.value).multiplyScalar(beam)
    u.uLight.value.lerp(tint.set(0xff8844).multiply(u.uLight.value), dusk * (mars ? 0.27 : 0.81))
      .multiplyScalar((thick ? 0.48 : 1) * (1 - 0.87 * dust))
    if (earth) {
      const grey = storm * (1 - above)
      u.uHaze.value.lerp(tint.set(0x69829d).multiplyScalar(day + .04), grey)
      u.uZenith.value.lerp(tint.set(0x334663).multiplyScalar(day + .04), grey)
      u.uLight.value.multiplyScalar(1 - .7 * grey)
    }
  }
}
