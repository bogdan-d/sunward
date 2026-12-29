import { Matrix3, Matrix4, RepeatWrapping, SRGBColorSpace, Texture, Vector3, Vector4 } from 'three'
import type { Moment } from '../data/moments.ts'
import { telescopeAt } from '../sim/telescope-sky.ts'
import type { World } from '../sim/world.ts'
import fragmentShader from './glsl/telescope-sky.frag?raw'
import { order } from './loader.ts'
import { noiseGlsl } from './noise.ts'
import { groundSky } from './solar-eclipse.ts'

const moons = ['io', 'europa', 'ganymede', 'callisto'] as const

/** A fixed eyepiece at infinity. Magnify the field, leaving the headset projection and head tracking alone. */
export class TelescopeSky {
  private readonly uniforms = {
    uMode: { value: 0 }, uTarget: { value: new Vector3() }, uOther: { value: new Vector3() },
    uToJupiter: { value: new Matrix3() }, uToSaturn: { value: new Matrix3() },
    uJupiter: { value: null as Texture | null }, uSaturn: { value: null as Texture | null },
    uMoons: { value: moons.map(() => new Vector4()) },
  }
  readonly group = groundSky(noiseGlsl + fragmentShader, this.uniforms)
  private readonly frame = new Matrix4()
  private readonly rotation = new Matrix4()
  private mapped = false

  update(world: World, moment: Moment): void {
    const sky = telescopeAt(world, moment)
    this.group.visible = !!sky
    if (!sky) return
    const u = this.uniforms, { other } = sky
    const pair = moment.focus === 'jupiter', transit = moment.focus === 'sun'
    // Aim a little north of Jupiter. As Saturn leaves the field, keep following Jupiter and the moons.
    const zoom = pair ? 330 : transit ? 96 : 128, height = pair ? -0.285 : 0
    u.uMode.value = pair ? 2 : transit ? 1 : 0
    u.uTarget.value.set(0, height, sky.radius * zoom)
    u.uOther.value.set(other.x * zoom, height + other.y * zoom, transit && !other.nearer ? 0 : other.radius * zoom)
    if (!pair) return

    if (!this.mapped) {
      this.mapped = true
      clouds('jupiter', u.uJupiter)
      clouds('saturn', u.uSaturn)
    }
    this.frame.makeBasis(sky.right, sky.up, sky.back)
    for (const id of ['jupiter', 'saturn'] as const) {
      const matrix = id === 'jupiter' ? u.uToJupiter : u.uToSaturn
      matrix.value.setFromMatrix4(this.rotation.makeRotationFromQuaternion(world.get(id).spin.clone().invert()).multiply(this.frame))
    }
    for (const [i, id] of moons.entries()) {
      const moon = sky.project(id)
      u.uMoons.value[i]!.set(moon.x * zoom, height + moon.y * zoom, moon.radius * zoom, moon.nearer ? 1 : 0)
    }
  }
}

/** Even at conjunction the globes span only a few dozen pixels in the headset. */
function clouds(name: string, slot: { value: Texture | null }) {
  void order({ kind: 'map', url: `textures/lo/${name}.avif`, widest: 512 }).then(image => {
    const texture = new Texture(image)
    texture.colorSpace = SRGBColorSpace
    texture.wrapS = RepeatWrapping
    texture.onUpdate = () => { image.close(); texture.onUpdate = null }
    texture.needsUpdate = true
    slot.value = texture
  }).catch(() => {}) // Keep the illustrated belts if the map is unavailable.
}
