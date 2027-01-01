import { BufferAttribute, BufferGeometry, Group, InstancedBufferGeometry, MathUtils, Mesh, PlaneGeometry, Points, Vector3, Vector4 } from 'three'
import { elapsed, GALAXY, galacticType, HOME, PATTERN, RISE, settled, SPEED, turning, type Settlement } from '../../sim/settlement.ts'
import vertex from '../glsl/settlement.vert?raw'
import fragmentShader from '../glsl/galaxy-stars.frag?raw'
import { QUEST } from '../headset.ts'
import { infrared } from '../infrared.ts'
import { additive, paint } from '../paint.ts'

const { clamp, smoothstep } = MathUtils
const vertexShader = `const float SPEED = ${SPEED}, RISE = ${RISE}, PATTERN = ${PATTERN};\n` + vertex

/** The light of the bar and bulge that is too dense to show as stars. It goes out with them. */
function bulge() {
  const light = { value: 1 }, dark = { value: 0 }
  const mesh = new Mesh(new PlaneGeometry(2, 2), paint({
    uniforms: { light, dark, heat: infrared },
    vertexShader: `
      varying vec2 at;
      void main() {
        vec4 centre = modelViewMatrix * vec4(0., 0., 0., 1.);
        at = position.xy * 6.;
        centre.xy += at * min(length(modelMatrix[0].xyz), max(0., -centre.z) * .12);
        gl_Position = projectionMatrix * centre;
      }`,
    fragmentShader: `
      uniform float light, dark, heat;
      varying vec2 at;
      void main() {
        float r = length(at);
        float glow = .10 * exp(-.74 * r) + .55 * exp(-2.2 * r), core = .5 * exp(-4.2 * r * r) + 2.4 * exp(-42. * r * r);
        vec3 day = vec3(1., .52, .2) * glow + vec3(1., .85, .62) * core, ember = vec3(.34, .05, .012) * (glow + .25 * core);
        // Settled, it is brighter than ever to a heat camera.
        vec3 shown = mix(mix(day, .08 * ember, dark), (glow + .3 * core) * vec3(mix(.35, 1.3, dark)), heat);
        gl_FragColor = vec4(shown * light * (1. - smoothstep(4., 6., r)), 1.);
      }`,
    ...additive,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  return { mesh, light, dark }
}

/** Where the first ships left. */
function beacon() {
  const strength = { value: 1 }, time = { value: 0 }
  const mesh = new Mesh(new PlaneGeometry(2, 2), paint({
    uniforms: { strength, time },
    vertexShader: `
      varying vec2 at;
      void main() {
        at = position.xy;
        vec4 centre = modelViewMatrix * vec4(0., 0., 0., 1.);
        centre.xy += at * max(.12 * length(modelMatrix[0].xyz), -centre.z * .022);
        gl_Position = projectionMatrix * centre;
      }`,
    fragmentShader: `
      uniform float strength, time;
      varying vec2 at;
      float bell(float x) { return exp(-x * x); }
      void main() {
        float r = length(at), ring = fract(time * .5);
        float glow = exp(-60. * r * r) + .55 * bell((r - ring) * 16.) * (1. - ring) + .4 * bell((r - .42) * 34.);
        gl_FragColor = vec4(vec3(.45, .95, 1.3) * glow * strength * (1. - smoothstep(.8, 1., r)), 1.);
      }`,
    ...additive,
  }))
  mesh.frustumCulled = false
  mesh.renderOrder = 6
  return { mesh, strength, time }
}

const up = new Vector3(0, 1, 0)
const NUMBER = new Intl.NumberFormat('en-GB', { maximumSignificantDigits: 3 })
const span = (myr: number) => myr < .001 ? 'Departure' : myr < 1 ? NUMBER.format(myr * 1000) + ' thousand years' : NUMBER.format(myr) + ' million years'

export function galacticAge(data: Settlement) {
  const group = new Group(), middle = bulge(), home = beacon(), count = data.seeds.length, share = settled(data)
  const viewport = new Vector4()
  const uniforms = {
    uHeight: { value: 1 }, uLimit: { value: 44 }, uGain: { value: 1 }, uMyr: { value: 0 }, uDone: { value: 0 }, uShip: { value: new Vector3(1, 0, 0) },
  }
  const place = new BufferAttribute(data.stars, 3), kinds = new BufferAttribute(data.kinds, 1), seeds = new BufferAttribute(data.seeds, 1), arrivals = new BufferAttribute(data.arrivals, 3)
  const bright: number[] = [], dust: number[] = []
  for (let i = 0; i < count; i++) (data.kinds[i] === 2 ? dust : bright).push(i)
  // As in the galactic collision, each instance shows another part of every patch of stars.
  const stars = new Points(new InstancedBufferGeometry(), paint({ uniforms, vertexShader, fragmentShader, ...additive }))
  stars.geometry.instanceCount = QUEST ? 5 : 6
  stars.geometry.setIndex(bright)
  stars.renderOrder = 3
  const lanes = new Points(new BufferGeometry(), paint({ uniforms, vertexShader, fragmentShader, defines: { DUST: 1 }, transparent: true, depthWrite: false }))
  lanes.geometry.setIndex(dust)
  lanes.renderOrder = 4
  for (const layer of [stars, lanes]) {
    layer.geometry.setAttribute('position', place)
    layer.geometry.setAttribute('kind', kinds)
    layer.geometry.setAttribute('seed', seeds)
    layer.geometry.setAttribute('arrival', arrivals)
    layer.frustumCulled = false
    layer.onBeforeRender = (renderer) => { uniforms.uHeight.value = renderer.getCurrentViewport(viewport).w }
  }
  group.add(middle.mesh, stars, lanes, home.mesh)
  let ship = 0
  const myr = (seconds: number) => elapsed(seconds) * data.spans[ship]!
  const homeAt = (seconds: number, out: Vector3) => {
    const a = turning(HOME) * myr(seconds)
    return out.set(HOME * Math.cos(a), 0, -HOME * Math.sin(a))
  }

  return {
    group,
    choose(index: number) {
      ship = index
      uniforms.uShip.value.set(+(index === 0), +(index === 1), +(index === 2))
    },
    centre(view: number, seconds: number, out: Vector3) { if (view === 1) homeAt(seconds, out) },
    /** Stay beside home as it goes around the galaxy, facing inwards. With a headset on, the sky must not turn by itself. */
    orbit(view: number, seconds: number, pivot: Vector3, back: Vector3, _width: number, headset: boolean) {
      if (view === 1) {
        homeAt(seconds, pivot)
        if (!headset) back.applyAxisAngle(up, turning(HOME) * myr(seconds))
      }
      return back.length()
    },
    update(seconds: number, eye: Vector3, headset: boolean) {
      uniforms.uLimit.value = headset || QUEST ? 24 : 44
      uniforms.uGain.value = (QUEST ? 2.6 : 1) * (headset ? .82 + 1.1 * infrared.value : 1) // no glow is added there to help the heat along
      uniforms.uMyr.value = myr(seconds)
      // A patch is settled one star at a time, so let the last ones finish in the quiet seconds at the end.
      uniforms.uDone.value = elapsed(seconds) + .11 * smoothstep(seconds, 54, 58)
      middle.light.value = smoothstep(eye.length(), .18, 2.8)
      middle.dark.value = share(ship, seconds).core
      homeAt(seconds, home.mesh.position)
      home.time.value = performance.now() / 1000 % 1000
      // Everyone knows the way by the time the galaxy is settled.
      home.strength.value = clamp(1 - elapsed(seconds) * 1.6, 0, 1) * (1 - .7 * infrared.value)
    },
    standing(seconds: number) {
      const { all } = share(ship, seconds)
      const type = galacticType(all)
      return { type, level: type - 2, dark: all }
    },
    reading(seconds: number) {
      const { all } = share(ship, seconds), n = Math.floor(Math.log10(all * GALAXY)), type = Math.floor(galacticType(all) * 100 + 1e-6) / 100
      const watts = (all * GALAXY / 10 ** n).toFixed(1) + ' × 10' + String(n).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[+d]!) + ' W'
      const stars = all < 1e-9 ? 'One star' : all < .001 ? 'under 0.1% of the stars' : (all < .1 ? (100 * all).toFixed(1) : Math.floor(100 * all + 1e-6)) + '% of the stars'
      return `${span(myr(seconds))}\nType ${type.toFixed(2)} · ${stars}\n${watts}`
    },
    landmarks: [{ at: new Vector3(), size: 0, pace: 2 }],
  }
}
