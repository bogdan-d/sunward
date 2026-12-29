import { BackSide, BoxGeometry, CanvasTexture, Group, MathUtils, Matrix3, Matrix4, Mesh, RepeatWrapping, SRGBColorSpace, Texture, Vector2, Vector3 } from 'three'
import { earthriseAt, sunsetsAt } from '../sim/lunar-views.ts'
import type { World } from '../sim/world.ts'
import fragmentShader from './glsl/lunar-views.frag?raw'
import { QUEST } from './headset.ts'
import { order } from './loader.ts'
import { paint } from './paint.ts'

// As in SolarEclipse, neither eye translation nor the floating origin moves the distant scene.
const vertexShader = `
  varying vec3 vRay;
  uniform bool uRise;
  void main() {
    vRay = position;
    // Keep both discs in the picture through first and last contact on a narrow phone.
    if (!uRise) vRay.xy *= max(1., .34 * projectionMatrix[0][0]);
    gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.);
    #ifdef USE_REVERSED_DEPTH_BUFFER
      gl_Position.z = 0.;
    #else
      gl_Position.z = gl_Position.w;
    #endif
  }`

/** The project's small maps, decoded off the render thread. A headset never needs an 8k globe here. */
function map(name: string, widest = 1024) {
  const slot = { value: null as Texture | null }
  void order({ kind: 'map', url: `textures/lo/${name}.avif`, widest }).then(image => {
    const texture = new Texture(image)
    if (name === 'earth') texture.colorSpace = SRGBColorSpace
    texture.wrapS = RepeatWrapping
    texture.onUpdate = () => { image.close(); texture.onUpdate = null }
    texture.needsUpdate = true
    slot.value = texture
  }).catch(() => {}) // The silhouette, lighting and timing work even if a map is unavailable.
  return slot
}

// On desktop retain just the strip around Anders' Earthrise and 8 Homeward.
// The worker already flipped the map. Canvas honours the crop even on Firefox.
async function craterStrip() {
  const source = await order({ kind: 'map', url: 'textures/moon-relief.avif', widest: 8192 })
  try {
    const tile = document.createElement('canvas')
    tile.width = source.width / 8
    tile.height = source.height / 8
    tile.getContext('2d')!.drawImage(source, -source.width * 23 / 32, -source.height * 3 / 8)
    const texture = new CanvasTexture(tile)
    texture.flipY = false
    return texture
  } finally {
    source.close()
  }
}

export class LunarViews {
  readonly group = new Group()
  private readonly uniforms = {
    uRise: { value: false }, uEarth: { value: new Vector2() }, uToEarth: { value: new Matrix3() },
    uToMoon: { value: new Matrix3() }, uDip: { value: 0 }, uSun: { value: new Vector3() }, uMoonSun: { value: new Vector3() },
    uTransit: { value: new Vector3() }, uLight: { value: 0 }, uFlash: { value: 0 },
    uDay: map('earth'), uClouds: map('earth-clouds'), uNight: map('earth-night'), uRelief: map('moon-relief', 2048),
    uStrip: { value: null as Texture | null },
  }
  private sharpen = !QUEST && !matchMedia('(pointer: coarse)').matches
  private readonly frame = new Matrix4()
  private readonly rotation = new Matrix4()

  constructor() {
    const sky = new Mesh(new BoxGeometry(2, 2, 2), paint({
      uniforms: this.uniforms, vertexShader, fragmentShader, side: BackSide, depthWrite: false,
    }))
    sky.rotation.x = 0.15
    sky.frustumCulled = false
    sky.renderOrder = -10
    this.group.add(sky)
  }

  update(world: World, mode: 'earthrise' | 'sunsets'): void {
    const u = this.uniforms, moon = world.get('moon'), earth = world.get('earth')
    const orbit = mode === 'earthrise' ? earthriseAt(world) : null
    u.uRise.value = !!orbit
    // At the lunar prime meridian on the equator, local zenith is +X and north is +Y.
    const sight = orbit?.sight ?? earth.position.clone().sub(moon.position).applyQuaternion(moon.spin.clone().invert())
      .sub(new Vector3(moon.body.radius, 0, 0)).normalize()
    const right = sight.clone().cross(orbit?.zenith ?? new Vector3(0, 1, 0)).normalize()
    const up = right.clone().cross(sight)
    this.frame.makeBasis(right, up, sight.clone().negate())
    const spin = earth.spin.clone().invert().multiply(moon.spin)
    u.uToEarth.value.setFromMatrix4(this.rotation.makeRotationFromQuaternion(spin).multiply(this.frame))

    if (orbit) {
      if (this.sharpen) {
        this.sharpen = false
        void craterStrip().then(map => { u.uStrip.value = map }).catch(() => {}) // The small map remains.
      }
      // The window magnifies the whole field 5×, including the moving ground.
      u.uEarth.value.set(5 * Math.tan(orbit.clearance) - 0.12, 5 * Math.tan(orbit.earthRadius))
      u.uDip.value = Math.tan(orbit.dip)
      u.uToMoon.value.setFromMatrix4(this.frame.multiply(this.rotation.makeRotationX(-orbit.clearance)))
      u.uSun.value.set(orbit.sun.dot(right), orbit.sun.dot(up), -orbit.sun.dot(sight))
      u.uMoonSun.value.subVectors(world.get('sun').position, moon.position).applyQuaternion(moon.spin.clone().invert()).normalize()
    } else {
      const { right, up, separation, earthRadius, sunRadius, obscuration } = sunsetsAt(world.ut)
      // The Sun's track and both radii share one magnification.
      u.uEarth.value.set(0, 11 * MathUtils.DEG2RAD * earthRadius)
      u.uTransit.value.set(right, up, sunRadius).divideScalar(earthRadius)
      u.uLight.value = Math.sqrt(1 - obscuration)
      u.uFlash.value = Math.exp(-Math.abs(separation + sunRadius - earthRadius) * 175)
    }
  }
}
