import { BackSide, BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferGeometry, type IUniform, MathUtils, Mesh, PlaneGeometry, SphereGeometry, Vector3 } from 'three'
import { BEAM, BINARIES, CONTACT, danceAt, dipole, FLARES, magnetarAt, orbitalPhase, pulsarAt, RADIUS, TILT } from '../../sim/neutron.ts'
import beamVert from '../glsl/neutron-beam.vert?raw'
import ejectaFrag from '../glsl/neutron-ejecta.frag?raw'
import ejectaVert from '../glsl/neutron-ejecta.vert?raw'
import fieldVert from '../glsl/neutron-field.vert?raw'
import ribbonVert from '../glsl/neutron-ribbon.glsl?raw'
import surfaceFrag from '../glsl/neutron-surface.frag?raw'
import tailsVert from '../glsl/neutron-tails.vert?raw'
import waveVert from '../glsl/neutron-wave.vert?raw'
import windVert from '../glsl/neutron-wind.vert?raw'
import { QUEST } from '../headset.ts'
import { noiseGlsl } from '../noise.ts'
import { additive, paint } from '../paint.ts'

const { smoothstep } = MathUtils
const glow = { ...additive, side: DoubleSide, forceSinglePass: true }

function star(tint: Vector3, magnetar = false) {
  const group = new Group(), foot = new Vector3(0, 1, 0), heat = { value: 0 }, light = { value: 1 }
  const uniforms = { uTint: { value: tint }, uFoot: { value: foot }, uMagnetar: { value: magnetar }, uHeat: heat, uLight: light }
  group.add(new Mesh(new SphereGeometry(1, QUEST ? 80 : 112, QUEST ? 48 : 64), paint({
    uniforms, side: DoubleSide, fragmentShader: noiseGlsl + surfaceFrag,
    vertexShader: `
      varying vec3 vLocal, vNormal, vRay;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vLocal = position;
        vNormal = normalMatrix * normal;
        vRay = p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
  })))
  // Only the back of the halo is drawn. The opaque crust masks it right up to the limb.
  group.add(new Mesh(new SphereGeometry(2.8, 36, 24), paint({
    uniforms, side: BackSide, ...additive,
    vertexShader: `
      varying vec3 vCentre, vRay;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vCentre = modelViewMatrix[3].xyz / length(modelViewMatrix[0].xyz);
        vRay = p.xyz;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform vec3 uTint;
      uniform float uHeat, uLight;
      varying vec3 vCentre, vRay;
      void main() {
        vec3 ray = normalize(vRay);
        float r = length(vCentre - ray * max(0.0, dot(vCentre, ray)));
        float h = max(0.0, r - 1.0);
        float aura = 0.41 * exp(-24.0 * h) + 0.088 * exp(-5.4 * h) + 0.019 * exp(-1.7 * h);
        aura *= (1.0 - smoothstep(2.1, 2.7, r)) * (1.0 + uHeat);
        gl_FragColor = vec4(uTint * aura * uLight, 1.0);
      }`,
  })))
  return { group, foot, heat, light, tint }
}

function strips(steps: number, count: number) {
  const plane = new PlaneGeometry(1, 1, 1, steps), g = new InstancedBufferGeometry()
  g.attributes = plane.attributes
  g.index = plane.index
  g.instanceCount = count
  return g
}

function ribbons<T extends BufferGeometry>(geometry: T, vertex: string, uniforms: Record<string, IUniform>) {
  const mesh = new Mesh(geometry, paint({
    ...glow, uniforms, vertexShader: ribbonVert + vertex,
    fragmentShader: `
      varying vec3 vLight;
      varying float vAcross, vSpine;
      void main() {
        float x = vAcross * vAcross, edge = max(0.0, 1.0 - x);
        float profile = mix(1.0, 0.10 + 0.90 * exp(-24.0 * x), vSpine);
        gl_FragColor = vec4(vLight * edge * edge * profile, 1.0);
      }`,
  }))
  mesh.frustumCulled = false
  return mesh
}

export function lighthouse() {
  const group = new Group(), body = star(new Vector3(0.075, 0.45, 1.0)), time = { value: 0 }
  const beam = ribbons(strips(52, 36), beamVert, {
    uTime: time, uPower: { value: 1 }, uTint: { value: new Vector3(0.10, 0.58, 1) },
    uSlope: { value: Math.tan(BEAM) }, uExtent: { value: 7.4 },
  })
  body.group.add(beam)
  group.add(body.group, ribbons(strips(QUEST ? 84 : 128, 18), windVert, { uTime: time }))
  return {
    group,
    update(seconds: number, eye: Vector3, headset: boolean) {
      const state = pulsarAt(seconds, eye)
      time.value = state.time
      body.group.rotation.set(TILT, state.spin, 0, 'YXZ')
      body.heat.value = state.signal * (headset ? 0.58 : 1)
      beam.geometry.instanceCount = headset ? 24 : 36
    },
    reading(seconds: number, eye: Vector3) {
      if (eye.lengthSq() <= 1) return 'Inside the neutron star\nRadius 12 km'
      const { pole, offset } = pulsarAt(seconds, eye)
      const pulse = pole ? `${pole} beam crossing` : 'Outside both beams'
      return `${pulse}\nAxis offset ${(offset * 180 / Math.PI).toFixed(1)}° · limit 12°\n8 s per turn · slowed`
    },
  }
}

/** Build the meridians once. One batch includes the fine background lines and both bundles that can erupt. */
function field() {
  const points: number[] = [], arc: number[] = [], index: number[] = []
  const steps = QUEST ? 48 : 80, p = new Vector3()
  function line(apex: number, longitude: number, strand: number, event = -1) {
    for (let i = 0; i <= steps; i++) {
      const j = points.length / 3, s = i / steps
      dipole(apex, longitude, s, p)
      for (const side of [-1, 1]) {
        points.push(p.x, p.y, p.z)
        arc.push(s, side, strand, event)
      }
      if (i < steps) index.push(j, j + 1, j + 2, j + 2, j + 1, j + 3)
    }
  }
  for (let i = 0; i < (QUEST ? 38 : 54); i++) {
    const level = i % 5
    line(1.32 + 0.29 * level + 0.06 * level ** 2 + 0.065 * Math.sin(i * 5), 2.399963 * i, i)
  }
  FLARES.forEach(({ apex, longitude }, event) => {
    for (let k = 0; k < (QUEST ? 12 : 18); k++) {
      line(apex + 0.17 * Math.sin(k * 2.4), longitude + 0.055 * Math.sin(k * 1.7), k, event)
    }
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  g.setAttribute('aArc', new BufferAttribute(new Float32Array(arc), 4))
  g.setIndex(index)
  return g
}

export function magnetar() {
  const group = new Group(), tilt = 0.42, body = star(new Vector3(1, 0.091, 0.17), true)
  const time = { value: 0 }, age = { value: 0 }, active = { value: 0 }
  const feet = FLARES.map(({ apex, longitude }) => dipole(apex, longitude, 0))
  body.group.add(ribbons(field(), fieldVert, { uTime: time, uAge: age, uActive: active, uHeat: body.heat }))
  group.add(body.group)
  return {
    group,
    update(seconds: number, _eye: Vector3, headset: boolean) {
      const state = magnetarAt(seconds)
      time.value = state.time
      age.value = state.age
      active.value = state.active
      body.foot.copy(feet[state.active]!)
      body.heat.value = state.light * (headset ? 0.75 : 1)
      body.group.rotation.set(0, state.spin, -tilt, 'ZYX')
    },
    reading(seconds: number, eye: Vector3) {
      const { age } = magnetarAt(seconds)
      const event = age < 1 || age > 10.5 ? 'Quiet magnetic field' : age < 2 ? 'The crust heats up'
        : age < 6.9 ? 'Flare sweeps along the field' : 'Trapped plasma cools'
      const r = eye.length()
      if (r <= 1) return `${event}\nInside the magnetar`
      const axis = (eye.x * Math.sin(tilt) + eye.y * Math.cos(tilt)) / r
      const gauss = 5e14 * Math.sqrt(1 + 3 * axis ** 2) / r ** 3
      return `${event}\nPole 10¹⁵ gauss\nDipole here ~${gauss.toExponential(1)} G`
    },
  }
}

export function dance() {
  const group = new Group(), pair = new Group(), blue = new Vector3(0.074, 0.49, 1.0), ember = new Vector3(1, 0.19, 0.05)
  const first = star(blue.clone()), second = star(new Vector3(0.49, 0.21, 1.0))
  first.group.rotation.z = 0.46
  second.group.rotation.z = -0.75
  pair.add(first.group, second.group)
  const time = { value: 0 }, radius = { value: 0 }, phase = { value: 0 }, spread = { value: 0 }, red = { value: 0 }
  const jet = { value: 0 }, tide = { value: 0 }, power = { value: 0 }
  const slope = { value: 0 }, asymmetry = { value: 0 }, collapse = { value: 0 }
  const steps = QUEST ? 108 : 164, crests = strips(steps, 6)
  const angles = new BufferAttribute(new Float32Array(2 * (steps + 1)), 1).setUsage(DynamicDrawUsage)
  crests.setAttribute('aPhase', angles)
  const waves = ribbons(crests, waveVert, { uTime: time, uRadius: radius, uContact: { value: CONTACT } })
  const tails = ribbons(strips(72, 40), tailsVert, {
    uPhase: phase, uPower: tide, uRadius: radius, uSpread: spread, uRed: red, uAsymmetry: asymmetry, uCollapse: collapse,
  })
  const plume = new Vector3()
  const jets = ribbons(strips(40, 20), beamVert, {
    uTime: time, uPower: jet, uTint: { value: plume },
    uSlope: slope, uExtent: { value: 5.2 },
  })
  const shell = new Mesh(new SphereGeometry(1, QUEST ? 64 : 96, QUEST ? 40 : 56), paint({
    ...glow, uniforms: { uSpread: spread, uRed: red, uPower: power },
    vertexShader: ejectaVert, fragmentShader: noiseGlsl + ejectaFrag,
  }))
  shell.frustumCulled = false
  group.add(pair, waves, tails, jets, shell)
  let binary = BINARIES[0], lastWave = -1, headset = false

  function show(seconds: number) {
    const state = danceAt(seconds, binary)
    const { age, joined, days } = state
    time.value = state.time
    pair.rotation.y = phase.value = state.phase
    first.group.position.x = state.first / RADIUS
    second.group.position.x = state.second / RADIUS
    const fade = smoothstep(age, 2, 19)
    collapse.value = state.collapse
    first.group.scale.setScalar((1 + 0.18 * joined - 0.42 * state.collapse) * (1 - 0.7 * fade))
    second.group.scale.setScalar(1 - 0.45 * joined ** 2)
    second.group.visible = joined < 1
    const impact = smoothstep(time.value, CONTACT - 1.2, CONTACT + 1.1) * (1 - smoothstep(age, 1.1, 4))
    first.light.value = (1 + impact * (headset ? 0.8 : 1.6)) * (1 - 0.84 * fade) * (1 - state.collapse)
    second.light.value = first.light.value * (1 - joined)
    first.heat.value = second.heat.value = 0.56 * impact
    first.tint.copy(blue).lerp(ember, state.red)

    radius.value = Math.max(1, state.km / (2 * RADIUS))
    waves.visible = age < 5.05
    if (waves.visible && time.value !== lastWave) {
      // The two arms and their diffuse envelopes share the same retarded phases.
      for (let i = 0; i <= steps; i++) {
        const angle = orbitalPhase(time.value - 4.5 * (1 - i / steps), binary)
        angles.setX(2 * i, angle)
        angles.setX(2 * i + 1, angle)
      }
      angles.needsUpdate = true
      lastWave = time.value
    }

    // Compress the light curve for display, blending from the initial shock into radioactive heating.
    const shock = binary.ejecta / 0.05 * (1 - smoothstep(days, 0, 0.75))
    const brightness = Math.sqrt(shock + state.luminosity / 35)
    spread.value = state.spread
    red.value = state.red
    asymmetry.value = 1 - binary.b / binary.a
    tide.value = smoothstep(time.value, CONTACT - 2.4, CONTACT + 0.6) * (1 - 0.42 * fade) * brightness
    tails.geometry.instanceCount = headset ? 26 : 40
    tails.visible = tide.value > 0
    const wind = binary.outcome === 'survivor'
    slope.value = wind ? 0.45 : 0.102
    plume.copy(wind ? blue : ember)
    jet.value = binary.outcome === 'prompt' ? 0 : smoothstep(age, 0.45, 1.75) * (1 - smoothstep(age, 2.4, 5))
    jets.visible = jet.value > 0
    // Fast blue polar winds inflate the lobes. Prompt collapse leaves mostly equatorial debris.
    shell.scale.y = 0.55 + 1.3 * binary.blue / binary.ejecta
    power.value = smoothstep(age, 0, 1.8) * 1.3 * brightness
    shell.visible = power.value > 0
  }

  return {
    group,
    choose(index: number) {
      const next = BINARIES[index] ?? BINARIES[0]
      if (next === binary) return
      binary = next
      lastWave = -1
      show(time.value)
    },
    update(seconds: number, _eye: Vector3, inHeadset: boolean) {
      headset = inHeadset
      show(seconds)
    },
    reading(seconds: number, _eye: Vector3) {
      const { time, km, hz, age, days, red, luminosity, collapse } = danceAt(seconds, binary)
      const masses = `${binary.a} + ${binary.b} M☉`
      const ejecta = `~${+binary.ejecta.toFixed(3)} M☉ ejected`
      if (time < CONTACT) {
        const stage = time < CONTACT - 2.4 ? 'Inspiral' : 'Plunge'
        return `${stage} · ${masses}\nCentres ${km.toFixed(1)} km apart\nGravitational waves ${Math.round(hz)} Hz`
      }
      if (age < 1.3) return `Contact · ${masses}\nTidal arms shed matter\n${ejecta}`
      if (age < 4) {
        const fate = binary.outcome === 'prompt' ? 'Prompt collapse model\nFaint equatorial debris'
          : binary.outcome === 'survivor' ? 'Long-lived star model\nA broad polar wind'
          : collapse < 1 ? 'Short-lived star model\nTwo narrow jets' : 'Delayed collapse model\nJets fade'
        return `${fate}\n${ejecta}`
      }
      const light = days < 0.1 ? 'Radioactive heating' : `~${+luminosity.toFixed(1)} million Suns`
      const colour = red < 0.3 ? 'Blue' : red < 0.8 ? 'Cooling' : 'Infrared'
      return `Kilonova · day ${days.toFixed(1)}\n${light}\n${colour} · ${ejecta}`
    },
  }
}
