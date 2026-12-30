import { BackSide, BufferAttribute, BufferGeometry, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Mesh, PlaneGeometry, Points, SphereGeometry, Vector3, type IUniform } from 'three'
import { DWARF_RADIUS, LOBE_SPEED, SHADOW_YEARS, YOUNG_STARS, coreAt, lobeRadius, outflowAge, shadowPhase } from '../../sim/nebula.ts'
import cloudVert from '../glsl/nebula-cloud.vert?raw'
import cloudFrag from '../glsl/nebula-cloud.frag?raw'
import coreVert from '../glsl/nebula-core.vert?raw'
import coreFrag from '../glsl/nebula-core.frag?raw'
import cavityVert from '../glsl/nebula-cavity.vert?raw'
import cavityFrag from '../glsl/nebula-cavity.frag?raw'
import grainsVert from '../glsl/nebula-grains.vert?raw'
import diskVert from '../glsl/nebula-disk.vert?raw'
import diskFrag from '../glsl/nebula-disk.frag?raw'
import knotVert from '../glsl/nebula-knot.vert?raw'
import knotFrag from '../glsl/nebula-knot.frag?raw'
import lobeVert from '../glsl/nebula-lobe.vert?raw'
import lobeFrag from '../glsl/nebula-lobe.frag?raw'
import { QUEST } from '../headset.ts'
import { noiseGlsl } from '../noise.ts'
import { additive, paint } from '../paint.ts'

function randoms(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

function instances(shape: BufferGeometry, name: string, sites: number[]) {
  const g = new InstancedBufferGeometry()
  g.index = shape.index
  g.attributes = shape.attributes
  g.instanceCount = sites.length / 4
  g.setAttribute(name, new InstancedBufferAttribute(new Float32Array(sites), 4))
  return g
}

/** A solid photosphere and an optical halo that survives without post-processing. */
function star(radius: number, colour: Vector3) {
  const uniforms = { uTint: { value: colour } }
  const sphere = new Mesh(new SphereGeometry(1, 36, 24), paint({
    uniforms,
    vertexShader: `
      varying float vCos;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vCos = dot(normalize(normalMatrix * normal), normalize(-p.xyz));
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform vec3 uTint;
      varying float vCos;
      void main() {
        gl_FragColor = vec4(uTint * (2.6 + 6.0 * max(vCos, 0.0)), 1.0);
      }`,
  }))
  sphere.scale.setScalar(radius)
  const glow = new Mesh(new PlaneGeometry(2, 2), paint({
    uniforms, ...additive,
    vertexShader: `
      varying vec2 vAt;
      void main() {
        vec4 p = modelViewMatrix[3];
        float radius = length(modelViewMatrix[0].xyz);
        float extent = clamp(19.0 * radius, 0.089 * length(p.xyz), 0.32 * length(p.xyz));
        p.xy += position.xy * extent;
        vAt = position.xy;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform vec3 uTint;
      varying vec2 vAt;
      void main() {
        float r = length(vAt);
        float d = min(abs(vAt.y), abs(0.866 * abs(vAt.x) - 0.5 * abs(vAt.y)));
        float w = 0.004 + fwidth(d);
        float rays = exp(-d / w) * (0.004 / w);
        float haze = 0.004 / (r * r + 0.0007) + (0.29 + 0.58 * rays) * exp(-6.5 * r);
        gl_FragColor = vec4(uTint * haze * (1.0 - smoothstep(0.64, 1.0, r)), 1.0);
      }`,
  }))
  glow.renderOrder = 2
  glow.frustumCulled = false
  sphere.add(glow)
  return sphere
}

type Tint = [number, number, number]
type Cloud = [x: number, y: number, z: number, radius: number]

/** The back wall curves around an open cavity. Two fingers of cold dust split the illuminated banks. */
function clouds(group: Group, phase: IUniform<number>) {
  const random = randoms(7919)
  const gas: number[] = [], dust: number[] = [], colours: number[] = [], edges: number[] = []
  const motes: number[] = [], light: number[] = []
  function bank(dark: boolean, tint: Tint, ...clouds: Cloud[]) {
    const sites = dark ? dust : gas, dyes = dark ? edges : colours
    for (const [x, y, z, r] of clouds) {
      sites.push(x, y, z, r)
      dyes.push(...tint)
      for (let i = 0; i < 3; i++) {
        const a = random() * Math.PI * 2, d = (0.58 + 0.32 * random()) * r
        const depth = z + (random() - 0.5) * r, size = r * (0.19 + random() * 0.29)
        // Keep the seeded stars and main clouds identical, with less overlapping gas per eye.
        if (QUEST && i > 0) continue
        sites.push(x + Math.cos(a) * d, y + Math.sin(a) * d, depth, size)
        dyes.push(...tint)
      }
      if (dark) continue
      for (let i = 0; i < 320; i++) {
        const a = random() * Math.PI * 2, h = random() * 2 - 1
        const reach = r * (0.36 + 0.94 * random()), d = reach * Math.sqrt(1 - h * h)
        motes.push(x + d * Math.cos(a), y + h * reach, z + d * Math.sin(a))
        const strength = 0.24 + 3.8 * random() ** 5
        light.push(tint[0] * strength, tint[1] * strength, tint[2] * strength)
      }
    }
  }
  bank(false, [0.24, 0.024, 0.047], [-9, -3, -4, 5.2], [-6, -5, -2, 4], [-4, -4, -7, 5.9], [2, -4, -8, 4.7])
  bank(false, [0.22, 0.069, 0.022], [-6, 0, -6, 4.5], [4, -0.5, -6, 5.7], [9, 2, -4, 5.3], [7, 6, 0, 4.1])
  bank(false, [0.025, 0.083, 0.23], [-2, 2, -8, 5.6], [-5, 5, -3, 4], [2, 3, -6, 3.9], [-7, 1, 3, 4.6])
  bank(false, [0.104, 0.027, 0.14], [-8, -3, 4, 3.8], [5, -5, 3, 4.7], [7, 0, 4, 3.8], [2, 6, 4, 3.3])
  bank(true, [0.56, 0.13, 0.034], [-10, -5, -1, 3.6], [-7.3, -3.4, -1.6, 3.0], [-5, -1.8, -2, 2.3],
    [-3.6, -0.8, -2.7, 1.5], [-2.7, 0.4, -3, 0.85], [-2.3, 1, -3, 0.47], [-3, -1.4, -2.1, 0.94], [-2, -1.2, -2.2, 0.62])
  bank(true, [0.38, 0.13, 0.08], [9, 6, -1, 3.8], [7, 3.7, -1, 2.75], [5.1, 2.8, -1.3, 1.85],
    [3.7, 1.7, -1.9, 1.26], [2.4, 1.5, -2, 0.82], [1.6, 1.2, -2, 0.48], [5.8, 1, -1.1, 1.24], [5.2, 0.4, -1.1, 0.61])
  bank(true, [0.075, 0.18, 0.39], [-8.5, 0, 5, 2.4], [-6.6, 1.2, 5.6, 1.6], [-5.7, 2.4, 5.2, 1.0],
    [7.6, -4.7, 5, 2.6], [5.9, -3.7, 5.6, 1.48], [4.5, -3.3, 5.8, 0.96], [3.4, -3.3, 6, 0.56])

  for (const dark of [false, true]) {
    const g = instances(new SphereGeometry(1, QUEST ? 12 : 20, QUEST ? 10 : 14), 'aCloud', dark ? dust : gas)
    g.setAttribute('aTint', new InstancedBufferAttribute(new Float32Array(dark ? edges : colours), 3))
    const mesh = new Mesh(g, paint({
      uniforms: { uPhase: phase }, side: BackSide, vertexShader: cloudVert,
      fragmentShader: noiseGlsl + (dark ? '\n#define DUST\n' : '') + cloudFrag,
      ...(dark ? { transparent: true, depthWrite: false } : additive),
    }))
    mesh.frustumCulled = false
    mesh.renderOrder = dark ? 5 : 0
    group.add(mesh)
  }
  const grains = new BufferGeometry()
  grains.setAttribute('position', new BufferAttribute(new Float32Array(motes), 3))
  grains.setAttribute('aLight', new BufferAttribute(new Float32Array(light), 3))
  const specks = new Points(grains, paint({
    ...additive,
    vertexShader: `
      attribute vec3 aLight;
      varying vec3 vLight;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        float range = length(p.xyz) / length(modelViewMatrix[0].xyz);
        float size = projectionMatrix[1][1] * 16.0 / max(range, 0.01);
        gl_PointSize = clamp(1.0 + size, 1.5, 13.0);
        vLight = aLight * smoothstep(0.06, 0.68, range) * clamp(0.35 * size, 0.14, 0.65);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      varying vec3 vLight;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        gl_FragColor = vec4(vLight * exp(-5.3 * dot(p, p)), 1.0);
      }`,
  }))
  specks.renderOrder = 1
  group.add(specks)
}

/** Everything here shares the disk axis and is measured in initial core radii. */
function molecularCore() {
  const group = new Group()
  const { tilt, roll } = YOUNG_STARS[0]
  group.rotation.set(tilt, 0, roll)
  const uniforms = {
    uFall: { value: 0 }, uTurn: { value: 0 }, uLight: { value: 0 }, uDisk: { value: 0 },
    uWind: { value: 0 }, uOrbit: { value: 0 }, uPhase: { value: 0 },
  }
  const gas = new Mesh(new SphereGeometry(1, QUEST ? 20 : 32, QUEST ? 14 : 24), paint({
    uniforms, side: BackSide, transparent: true, depthWrite: false,
    vertexShader: coreVert, fragmentShader: noiseGlsl + coreFrag,
  }))
  const walls = new Mesh(new PlaneGeometry(2, 2, QUEST ? 36 : 72, QUEST ? 24 : 48), paint({
    uniforms, side: DoubleSide, forceSinglePass: true, ...additive,
    vertexShader: cavityVert, fragmentShader: noiseGlsl + cavityFrag,
  }))
  const random = randoms(8191), count = 9000, samples = new Float32Array(count * 3)
  for (let i = 0; i < samples.length; i++) samples[i] = random()
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(samples, 3))
  const grains = new Points(g, paint({
    uniforms, ...additive, vertexShader: grainsVert,
    fragmentShader: `
      varying vec3 vLight;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        gl_FragColor = vec4(vLight * exp(-4.2 * dot(p, p)), 1.0);
      }`,
  }))
  const jets = new Mesh(new PlaneGeometry(2, 2, 1, 24), paint({
    uniforms, side: DoubleSide, forceSinglePass: true, ...additive,
    vertexShader: `
      varying vec2 vAt;
      void main() {
        vec3 axis = modelViewMatrix[1].xyz, centre = modelViewMatrix[3].xyz;
        vec3 side = cross(axis, -centre);
        side /= max(length(side), 1e-8);
        float width = 0.016 + 0.047 * abs(position.y);
        vec3 p = centre + 1.28 * axis * position.y + length(axis) * side * width * position.x;
        vAt = position.xy;
        gl_Position = projectionMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      varying vec2 vAt;
      uniform float uPhase;
      void main() {
        float s = abs(vAt.y), a = 6.2831853 * (s - uPhase);
        float x = vAt.x + 0.11 * sin(2.0 * a);
        float knot = pow(0.5 + 0.5 * cos(4.0 * a + 0.71 * sin(a)), 10.0);
        float fade = smoothstep(0.01, 0.06, s) * (1.0 - smoothstep(0.64, 1.0, s));
        vec3 light = vec3(0.04, 0.28, 0.58) * exp(-5.0 * x * x) + vec3(0.25, 0.67, 1.0) * exp(-36.0 * x * x);
        gl_FragColor = vec4(light * fade * (0.18 + 1.28 * knot) / (0.56 + 2.4 * s), 1.0);
      }`,
  }))
  grains.frustumCulled = jets.frustumCulled = walls.frustumCulled = false
  gas.renderOrder = 1
  walls.renderOrder = jets.renderOrder = 2
  grains.renderOrder = 4
  group.add(gas, grains, walls, jets)
  return {
    group,
    update(state: ReturnType<typeof coreAt>, headset: boolean) {
      group.scale.setScalar(state.radius / 100)
      uniforms.uTurn.value = state.turn
      uniforms.uFall.value = state.fall
      uniforms.uLight.value = state.light
      uniforms.uWind.value = state.wind
      uniforms.uOrbit.value = state.orbit
      uniforms.uDisk.value = state.centrifugal / state.radius
      uniforms.uPhase.value = (state.years - state.freeFall) / 1400
      walls.visible = jets.visible = state.wind > 0
      jets.scale.setScalar(Math.sqrt(state.wind))
      grains.geometry.setDrawRange(0, headset ? count / 2 : count)
    },
  }
}

export function nursery() {
  const group = new Group(), phase = { value: 0 }
  clouds(group, phase)
  const core = molecularCore()
  group.add(core.group)
  const tint = new Vector3()
  const turn = { value: 0 }, light = { value: 0 }
  const stars = YOUNG_STARS.map(({ at, disk, radius, tilt, roll }, i) => {
    const sun = star(radius, !i ? tint : disk ? new Vector3(1, 0.62, 0.29) : new Vector3(0.29, 0.61, 1.45))
    sun.position.fromArray(at)
    group.add(sun)
    if (!disk) return { sun, disk }
    const sheet = new Mesh(new PlaneGeometry(1, 1, QUEST ? 72 : 112, QUEST ? 24 : 36), paint({
      uniforms: {
        uPhase: phase, uOffset: { value: i * 1.43 },
        uTurn: i ? { value: 0 } : turn, uLight: i ? { value: 1 } : light,
      },
      vertexShader: diskVert, fragmentShader: noiseGlsl + diskFrag, transparent: true, side: DoubleSide,
    }))
    sheet.position.copy(sun.position)
    sheet.rotation.set(tilt, 0, roll)
    sheet.scale.setScalar(disk)
    sheet.renderOrder = 3
    sheet.frustumCulled = false
    group.add(sheet)
    return { sun, disk, sheet }
  })
  const { sun, sheet } = stars[0]!
  let choice = 0, time = 0, vr = false
  function evolve() {
    const state = coreAt(time, choice)
    core.update(state, vr)
    sun.visible = state.light > 0
    sun.scale.setScalar(YOUNG_STARS[0].radius * Math.sqrt(state.light))
    tint.set(1, 0.32 + 0.3 * state.light, 0.13 + 0.16 * state.light).multiplyScalar(state.light)
    sheet!.visible = state.disk > 0
    sheet!.scale.setScalar(state.disk / 100)
    turn.value = state.turn + state.orbit
    light.value = state.light
  }
  evolve()
  return {
    group,
    landmarks: stars.map(({ sun }, i) => ({ at: sun.position, size: YOUNG_STARS[i]!.radius })),
    choose(index: number) {
      choice = index
      evolve()
    },
    update(seconds: number, _eye: Vector3, headset: boolean) {
      phase.value = shadowPhase(seconds)
      time = seconds
      vr = headset
      evolve()
    },
    reading(seconds: number, eye: Vector3) {
      let nearest = stars[0]!
      for (const s of stars) if (eye.distanceToSquared(s.sun.position) < eye.distanceToSquared(nearest.sun.position)) nearest = s
      const au = Math.round(100 * eye.distanceTo(nearest.sun.position))
      if (nearest === stars[0] || au > 320) {
        const { years, freeFall, radius, disk, light, wind } = coreAt(seconds, choice)
        const stage = wind > 0.25 ? 'Bipolar outflow' : light > 0 ? 'Protostar' : disk > 0 ? 'Disk forming' : 'Cold core'
        const scale = disk >= 1 ? `Disk radius · ${Math.round(disk)} AU` : `Initial radius · ${radius} AU`
        return `${stage} · ${Math.round(years)} yr\n${scale}\nFree fall · ${Math.round(freeFall)} yr`
      }
      const year = (shadowPhase(seconds) * SHADOW_YEARS).toFixed(1)
      if (!nearest.disk) return `Hot star · ${au} AU away\nUV lights the cloud walls\n${year} years into the cycle`
      return `Young star · ${au} AU away\nDisk radius · ${Math.round(100 * nearest.disk)} AU\nShadow · ${year} of ${SHADOW_YEARS} years`
    },
  }
}

function knots(light: IUniform<number>) {
  const random = randoms(1229), sites: number[] = []
  for (let i = 0; i < 2100; i++) {
    const a = random() * Math.PI * 2, spread = random() + random() + random() - 1.5
    const r = 0.29 + 0.057 * spread + 0.031 * Math.sin(3 * a) + 0.018 * Math.sin(13 * a)
    const y = 0.092 * (random() + random() - 1) + 0.027 * Math.sin(5 * a + spread)
    sites.push(r * Math.cos(a), y, r * Math.sin(a), 0.004 + 0.013 * random() ** 3)
  }
  const mesh = new Mesh(instances(new PlaneGeometry(2, 2), 'aKnot', sites), paint({
    uniforms: { uLight: light }, vertexShader: knotVert, fragmentShader: knotFrag, side: DoubleSide, forceSinglePass: true, ...additive,
  }))
  mesh.frustumCulled = false
  return mesh
}

/** Two misaligned polar winds, a later hot bubble, and the slower equatorial waist. */
export function dying() {
  const group = new Group(), light = { value: 1 }
  group.add(star(DWARF_RADIUS, new Vector3(0.68, 0.89, 1.6)))
  const shape = new SphereGeometry(1, QUEST ? 72 : 112, QUEST ? 48 : 80)
  function shell(layer: number, tilt: number, roll: number) {
    const mesh = new Mesh(shape, paint({
      uniforms: { uLayer: { value: layer }, uLight: light },
      vertexShader: noiseGlsl + lobeVert, fragmentShader: noiseGlsl + lobeFrag, side: DoubleSide, forceSinglePass: true, ...additive,
    }))
    mesh.frustumCulled = false
    mesh.rotation.set(tilt, 0, roll)
    group.add(mesh)
    return mesh
  }
  const outer = shell(0, 0.39, 0.47), middle = shell(1, -0.53, -0.69), inner = shell(2, 0.17, 0.19)
  const waist = knots(light)
  const count = waist.geometry.instanceCount
  outer.add(waist)
  return {
    group,
    update(seconds: number, _eye: Vector3, headset: boolean) {
      const age = outflowAge(seconds)
      outer.scale.setScalar(lobeRadius(age))
      middle.scale.setScalar(lobeRadius(age, 25, 2000))
      const bubble = lobeRadius(age, 19, 6200)
      inner.visible = bubble > DWARF_RADIUS
      inner.scale.setScalar(Math.max(bubble, DWARF_RADIUS))
      light.value = (0.81 + 0.42 * MathUtils.smoothstep(age, 5000, 8700) - 0.54 * MathUtils.smoothstep(age, 9800, 14600)) * (headset ? 0.65 : 1)
      waist.geometry.instanceCount = headset ? count / 2 : count
    },
    reading(seconds: number, eye: Vector3) {
      const age = outflowAge(seconds)
      return `${Math.round(age)} yr since first outflow\nPolar radius ${(lobeRadius(age) / 10).toFixed(2)} ly · ${LOBE_SPEED} km/s\nWhite dwarf · ${(eye.length() / 10).toFixed(2)} ly away`
    },
  }
}
