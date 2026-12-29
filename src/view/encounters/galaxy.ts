import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, InstancedBufferGeometry, MathUtils, Mesh, PlaneGeometry, Points, Vector3, Vector4 } from 'three'
import { collisionMyr, galacticDisks, galaxyCore, type GalaxySamples } from '../../sim/galaxy.ts'
import vertexShader from '../glsl/galaxy-stars.vert?raw'
import fragmentShader from '../glsl/galaxy-stars.frag?raw'
import { QUEST } from '../headset.ts'
import { additive, paint } from '../paint.ts'

/** Unresolved old starlight. Keep the surrounding association visible when
 * crossing the nucleus instead of filling the field of view with glare. */
function nucleus(companion: boolean) {
  const warmth = { value: companion ? new Vector3(1, 0.68, 0.36) : new Vector3(1, 0.49, 0.18) }
  const light = { value: 1 }
  const mesh = new Mesh(new PlaneGeometry(2, 2), paint({
    uniforms: { uWarmth: warmth, uLight: light },
    vertexShader: `
      varying vec2 vAt;
      void main() {
        vec4 centre = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        float scale = length(modelMatrix[0].xyz);
        vAt = position.xy * 6.0;
        centre.xy += vAt * min(scale, max(0.0, -centre.z) * 0.12);
        gl_Position = projectionMatrix * centre;
      }`,
    fragmentShader: `
      uniform vec3 uWarmth;
      uniform float uLight;
      varying vec2 vAt;
      void main() {
        float r = length(vAt);
        float halo = 0.13 * exp(-0.74 * r) + 0.85 * exp(-2.2 * r);
        float core = 0.65 * exp(-4.2 * r * r) + 3.6 * exp(-42.0 * r * r);
        vec3 glow = uWarmth * halo + vec3(1.0, 0.85, 0.62) * core;
        gl_FragColor = vec4(glow * uLight * (1.0 - smoothstep(4.0, 6.0, r)), 1.0);
      }`,
    ...additive,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  function update(seconds: number, eye: Vector3) {
    galaxyCore(seconds, companion, mesh.position)
    light.value = MathUtils.smoothstep(eye.distanceTo(mesh.position), 0.18, 2.8)
  }
  return { mesh, update }
}

export function collision(saved: GalaxySamples) {
  const group = new Group(), first = nucleus(false), second = nucleus(true)
  const count = saved.population.length / 4, { population, sample } = galacticDisks(count, saved)
  const centres = new BufferAttribute(sample(0), 3).setUsage(DynamicDrawUsage)
  const seeds = new BufferAttribute(population, 4)
  const viewport = new Vector4()
  const uniforms = {
    uFirst: { value: first.mesh.position }, uSecond: { value: second.mesh.position },
    uHeight: { value: 1 }, uLimit: { value: 44 }, uGain: { value: 1 }, uAge: { value: 0 },
  }
  const bright: number[] = [], dust: number[] = []
  for (let i = 0; i < count; i++) (population[4 * i] === 2 ? dust : bright).push(i)

  // Each instance samples a different part of every association. All passes
  // share one dynamic position buffer, including the foreground dust lanes.
  const stars = new Points(new InstancedBufferGeometry(), paint({ uniforms, vertexShader, fragmentShader, ...additive }))
  stars.geometry.instanceCount = QUEST ? 5 : 6
  stars.geometry.setIndex(bright)
  stars.renderOrder = 3
  const lanes = new Points(new BufferGeometry(), paint({
    uniforms, vertexShader, fragmentShader, defines: { DUST: 1 }, transparent: true, depthWrite: false,
  }))
  lanes.geometry.setIndex(dust)
  lanes.renderOrder = 4
  for (const layer of [stars, lanes]) {
    layer.geometry.setAttribute('position', centres)
    layer.geometry.setAttribute('aPopulation', seeds)
    layer.frustumCulled = false
    layer.onBeforeRender = renderer => { uniforms.uHeight.value = renderer.getCurrentViewport(viewport).w }
  }
  group.add(first.mesh, second.mesh, stars, lanes)
  let last = 0

  function update(seconds: number, eye: Vector3, headset: boolean) {
    first.update(seconds, eye)
    second.update(seconds, eye)
    uniforms.uLimit.value = headset || QUEST ? 24 : 44
    uniforms.uGain.value = (QUEST ? 2.6 : 1) * (headset ? 0.82 : 1)
    uniforms.uAge.value = MathUtils.smoothstep(seconds, 47, 60)
    if (seconds !== last) {
      sample(seconds)
      centres.needsUpdate = true
      last = seconds
    }
  }

  function reading(seconds: number, eye: Vector3) {
    const a = galaxyCore(seconds), b = galaxyCore(seconds, true)
    const gap = a.distanceTo(b), range = Math.min(eye.distanceTo(a), eye.distanceTo(b))
    const stage = seconds < 6 ? 'Approach' : seconds < 13 ? 'First pass' : seconds < 32 ? 'Tidal tails'
      : seconds < 41 ? 'Second pass' : gap > 0.7 ? 'Inward spiral' : 'Merger remnant'
    const detail = gap > 0.7 ? `Nuclei ${gap.toFixed(1)} kpc apart` : 'One bright nucleus'
    return `${Math.round(collisionMyr(seconds))} Myr · ${stage}\n${detail}\n${range.toFixed(1)} kpc to nearest nucleus`
  }

  return { group, update, reading }
}
