import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, Quaternion, Vector3, Vector4 } from 'three'
import { body } from '../data/bodies.ts'
import { SHOEMAKER, SHOEMAKER_FRAGMENTS as FRAGMENTS, SHOEMAKER_VIEW, shoemakerAt } from '../sim/shoemaker.ts'
import { SECONDS_PER_DAY, type World } from '../sim/world.ts'
import limb from './glsl/shoemaker-limb.glsl?raw'
import plumeVert from './glsl/shoemaker-plume.vert?raw'
import plumeFrag from './glsl/shoemaker-plume.frag?raw'
import scarVert from './glsl/shoemaker-scar.vert?raw'
import scarFrag from './glsl/shoemaker-scar.frag?raw'
import trainVert from './glsl/shoemaker-train.vert?raw'
import trainFrag from './glsl/shoemaker-train.frag?raw'
import { noiseGlsl } from './noise.ts'
import { additive, blend, paint } from './paint.ts'
import type { Stage } from './stage.ts'

const jupiter = body('jupiter')
export const TRAIN_EXTENT = 70 * jupiter.radius
const seconds = (ut: number) => (ut - SHOEMAKER.first) * SECONDS_PER_DAY

/** Pass keepPitch to Rig.fly in VR. The optional wide shot fits the train's full 70-radius extent at any scale. */
export function shoemakerShot(stage: Stage, wide = false) {
  const { scale, rig, headset } = stage
  const radii = wide
    ? (headset.on ? 1.15 : 2.25) * scale.distance(jupiter, TRAIN_EXTENT) / scale.radius(jupiter)
    : headset.on ? 3.1 : SHOEMAKER_VIEW.radii
  const { reach } = rig.compose('jupiter', { radii })
  const { yaw, pitch } = wide ? { yaw: 1.26, pitch: 0.18 } : SHOEMAKER_VIEW
  return { yaw, pitch, reach }
}

function patches(across = 1, high = 1) {
  const plane = new PlaneGeometry(2, 2, across, high)
  const geometry = new InstancedBufferGeometry()
  geometry.index = plane.index
  geometry.attributes = plane.attributes
  return geometry
}

/** Everything is in Jupiter's rotating frame, in drawn equatorial radii. */
export class Shoemaker {
  readonly group = new Group()
  private readonly head = new InstancedBufferAttribute(new Float32Array(FRAGMENTS.length * 4), 4).setUsage(DynamicDrawUsage)
  private readonly wake = new InstancedBufferAttribute(new Float32Array(FRAGMENTS.length * 4), 4).setUsage(DynamicDrawUsage)
  private readonly uniforms = {
    uSun: { value: new Vector3() }, uAxes: { value: new Vector3(1, 1 - jupiter.flattening!, 1) },
    uTime: { value: 0 }, uAge: { value: 0 }, uSite: { value: new Vector4() },
  }
  private readonly train = new Mesh(patches(2), paint({ uniforms: this.uniforms, vertexShader: limb + trainVert, fragmentShader: noiseGlsl + trainFrag, ...additive }))
  private readonly scars = new Mesh(patches(16, 16), paint({ uniforms: this.uniforms, vertexShader: scarVert, fragmentShader: noiseGlsl + scarFrag, transparent: true, depthWrite: false }))
  private readonly plume = new Mesh(patches(), paint({ uniforms: this.uniforms, vertexShader: limb + plumeVert, fragmentShader: noiseGlsl + plumeFrag, transparent: true, depthWrite: false }))
  private readonly local = new Quaternion()
  private readonly point = new Vector3()
  private readonly trail = new Vector3()

  constructor() {
    this.train.geometry.setAttribute('aHead', this.head)
    this.train.geometry.setAttribute('aWake', this.wake)
    const sites = new InstancedBufferAttribute(new Float32Array(FRAGMENTS.length * 4), 4)
    const times = new InstancedBufferAttribute(new Float32Array(FRAGMENTS.length), 1)
    FRAGMENTS.forEach(({ site, ut, strength }, i) => {
      sites.setXYZW(i, site.x, site.y, site.z, strength)
      times.setX(i, seconds(ut))
    })
    this.scars.geometry.setAttribute('aSite', sites)
    this.scars.geometry.setAttribute('aTime', times)
    this.scars.renderOrder = 1 // beneath the atmosphere
    this.plume.geometry.instanceCount = 40
    this.plume.renderOrder = 4
    this.train.renderOrder = 5
    for (const mesh of [this.train, this.scars, this.plume]) {
      mesh.frustumCulled = mesh.visible = false
      this.group.add(mesh)
    }
  }

  update(stage: Stage, world: World): void {
    const { ut } = world, planet = world.get('jupiter'), drawn = stage.get('jupiter')
    const { group, train, scars, plume, uniforms, local, point, trail } = this
    // The train can be in sight while Jupiter's centre is off screen.
    if (!planet.exists || drawn.pixels < 1 || ut < SHOEMAKER.start - 1 || ut > SHOEMAKER.last + 35) {
      train.visible = scars.visible = plume.visible = false
      return
    }
    group.position.copy(drawn.rel)
    group.scale.setScalar(drawn.size)
    group.quaternion.copy(planet.spin)
    local.copy(planet.spin).invert()
    const sun = uniforms.uSun.value.subVectors(world.get('sun').position, planet.position).normalize().applyQuaternion(local)
    const { count, last } = shoemakerAt(ut)
    uniforms.uTime.value = seconds(ut)
    scars.geometry.instanceCount = count
    scars.visible = count > 0 && drawn.pixels > 4

    // Even the Q pair is nearly half an hour apart. Only one plume can be aloft at once.
    const age = last ? (ut - last.ut) * SECONDS_PER_DAY : Infinity
    plume.visible = age < 1200
    if (last && plume.visible) {
      const { site, strength } = last
      uniforms.uAge.value = age
      uniforms.uSite.value.set(site.x / jupiter.radius, site.y / jupiter.radius, site.z / jupiter.radius, strength)
    }

    train.visible = count < FRAGMENTS.length
    if (!train.visible) return
    blend(train.material, stage.headset.on)
    train.geometry.instanceCount = FRAGMENTS.length - count
    for (let i = count; i < FRAGMENTS.length; i++) {
      const { orbit, strength, ut: impact } = FRAGMENTS[i]!
      stage.scale.apply(planet.body, orbit.position(ut, point)).divideScalar(drawn.size).applyQuaternion(local)
      // Short dust wakes lag behind the nuclei and fan away from the Sun.
      orbit.velocity(ut, trail).applyQuaternion(local).setLength(-0.25 - 0.2 * strength).addScaledVector(sun, -0.12)
      this.head.setXYZW(i - count, point.x, point.y, point.z, strength)
      this.wake.setXYZW(i - count, trail.x, trail.y, trail.z, (impact - ut) * SECONDS_PER_DAY)
    }
    this.head.needsUpdate = this.wake.needsUpdate = true
  }
}
