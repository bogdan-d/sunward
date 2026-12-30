import { Color, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, MathUtils, Mesh, PlaneGeometry, Vector3, Vector4 } from 'three'
import type { Surface } from '../sim/surface.ts'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import { additive, paint } from './paint.ts'
import boltVert from './glsl/precipitation-bolt.vert?raw'
import dustVert from './glsl/precipitation-dust.vert?raw'
import dustFrag from './glsl/precipitation-dust.frag?raw'
import rainVert from './glsl/precipitation-rain.vert?raw'

const { smoothstep } = MathUtils
const drops = QUEST ? 4200 : 7800, particles = QUEST ? 96 : 160
const rows = 4, columns = rows * rows, span = 1.04 // km across the repeating field of dust devils
const strikes = 3, steps = 64, forkSpacing = 12, forks = Math.floor(steps / forkSpacing), twigs = 15
const segments = strikes * (steps + forks * twigs)

function quads(count: number) {
  const plane = new PlaneGeometry(2, 2), geometry = new InstancedBufferGeometry()
  geometry.index = plane.index
  geometry.attributes = plane.attributes
  geometry.instanceCount = count
  return geometry
}

function randoms(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

function shower() {
  const geometry = quads(drops), random = randoms(189)
  const seeds = new Float32Array(drops * 4)
  for (let i = 0; i < seeds.length; i++) seeds[i] = random()
  geometry.setAttribute('aDrop', new InstancedBufferAttribute(seeds, 4))
  return geometry
}

const north = new Vector3(), point = new Vector3(), offset = new Vector3()
const start = new Vector3(), end = new Vector3(), branch = new Vector3()
const wrap = (x: number) => x - span * Math.round(x / span)

/** Three small, body-fixed particle fields. Only a storm on Earth needs a second draw, during a strike. */
export class Precipitation {
  readonly group = new Group()
  private readonly uniforms = {
    uStorm: { value: 0 }, uFlash: { value: 0 }, uTime: { value: 0 }, uLight: { value: new Color() },
    uUp: { value: new Vector3() }, uEast: { value: new Vector3() },
    uFeet: { value: Array.from({ length: columns }, () => new Vector4()) },
    uMethane: { value: false }, uShift: { value: [new Vector3(), new Vector3(), new Vector3()] },
    uFall: { value: [new Vector3(), new Vector3(), new Vector3()] },
  }
  private readonly rain = new Mesh(shower(), paint({
    uniforms: this.uniforms, transparent: true, depthWrite: false, vertexShader: rainVert,
    fragmentShader: `
      varying vec2 vDrop;
      varying vec4 vColor;
      void main() {
        float side = 1.-abs(vDrop.x);
        float head = smoothstep(-1.,.72,vDrop.y)*(1.-smoothstep(.76,1.,vDrop.y));
        gl_FragColor = vColor * vec4(vec3(.29+side*side),side*head);
      }`,
  }))
  private readonly dust = new Mesh(quads(columns * particles), paint({
    uniforms: this.uniforms, transparent: true, depthWrite: false,
    vertexShader: `#define COLUMNS ${columns}\n#define PARTICLES ${particles}\n` + dustVert,
    fragmentShader: noiseGlsl + dustFrag,
  }))
  private readonly from = new InstancedBufferAttribute(new Float32Array(segments * 4), 4).setUsage(DynamicDrawUsage)
  private readonly to = new InstancedBufferAttribute(new Float32Array(segments * 4), 4).setUsage(DynamicDrawUsage)
  private readonly bolt = new Mesh(quads(segments), paint({
    uniforms: this.uniforms, ...additive, vertexShader: boltVert,
    fragmentShader: `
      uniform float uFlash,uStorm;
      varying vec3 vArc;
      varying float vPower;
      void main() {
        vec2 d = vec2(vArc.x,max(0.,abs(vArc.y)-vArc.z));
        float r2 = dot(d,d);
        vec3 core = vec3(3.9,4.1,4.7)*exp(-175.*r2);
        vec3 halo = vec3(.19,.28,.69)*exp(-4.8*r2);
        gl_FragColor = vec4((core+halo)*vPower*uStorm*uFlash,1.);
      }`,
  }))
  private readonly origin = new Vector3()
  private readonly strike = new Vector3()
  private epoch = 0
  private ground?: Surface
  private count = 0

  constructor() {
    this.bolt.geometry.setAttribute('aStart', this.from)
    this.bolt.geometry.setAttribute('aEnd', this.to)
    for (const mesh of [this.bolt, this.dust, this.rain]) {
      mesh.visible = mesh.frustumCulled = false
      mesh.renderOrder = mesh === this.rain ? 6 : 5 // after the sky dome
      this.group.add(mesh)
    }
    this.group.visible = false
  }

  clear() {
    this.group.visible = this.bolt.visible = false
    this.ground = undefined
    this.count = 0
  }

  update(ground: Surface, anchor: Vector3, eye: Vector3, time: number, storm: number, flash: number, light: Color) {
    const { body } = ground.host, id = body.template ?? body.id
    const mars = id === 'mars', methane = id === 'titan'
    const u = this.uniforms
    this.group.visible = false
    if (this.ground !== ground) this.clear()
    if (!storm || !(mars || methane || id === 'earth')) { this.bolt.visible = false; return }
    const height = eye.length() - ground.radius(point.copy(eye).normalize())
    u.uStorm.value = storm * (1 - (mars ? smoothstep(height, .32, .94) : smoothstep(height, 1.35, 2.7)))
    if (!u.uStorm.value) { this.bolt.visible = false; return }

    // Retain a tangent frame when the worker replaces the terrain beneath us, including near the poles.
    const up = u.uUp.value, east = u.uEast.value
    if (!this.ground || eye.distanceTo(this.origin) > 40) {
      this.ground = ground
      this.epoch = time
      this.origin.copy(eye)
      up.copy(eye).normalize()
      east.set(0, 1, 0)
      if (Math.abs(up.y) > .99) east.set(0, 0, 1)
      east.cross(up).normalize()
    }
    north.crossVectors(up, east)
    u.uTime.value = time
    u.uLight.value.copy(light)
    u.uFlash.value = methane || mars ? 0 : flash
    this.group.visible = true
    this.dust.visible = mars
    this.rain.visible = !mars
    if (mars) this.whirlwinds(ground, anchor, eye, time - this.epoch)
    else {
      this.rain.position.subVectors(eye, anchor)
      u.uMethane.value = methane
      // Do the large translation and modulo in double precision before sending metres to the GPU.
      for (let i = 0; i < 3; i++) {
        const fall = u.uFall.value[i]!.copy(up).multiplyScalar(-(methane ? 1.55 : 7.8) * (.84 + .16 * i))
          .addScaledVector(east, methane ? .42 : 2.7).addScaledVector(north, methane ? -.18 : -1.15)
        const p = u.uShift.value[i]!.copy(eye).multiplyScalar(-1000).addScaledVector(fall, time).divideScalar(32)
        p.set(p.x % 1, p.y % 1, p.z % 1)
      }
    }
    if (u.uFlash.value > 0) {
      if (!this.bolt.visible) this.lightning(ground, eye)
      this.bolt.position.subVectors(this.strike, anchor)
    }
    this.bolt.visible = u.uFlash.value > 0
  }

  private whirlwinds(ground: Surface, anchor: Vector3, eye: Vector3, time: number) {
    const { uEast, uFeet } = this.uniforms
    offset.subVectors(eye, this.origin)
    const x = offset.dot(uEast.value), y = offset.dot(north)
    for (let i = 0; i < columns; i++) {
      const foot = uFeet.value[i]!
      const a = wrap(span * ((i % rows + .5) / rows - .5 + .064 * Math.sin(17 * i + 5)) + .004 * time - x)
      const b = wrap(span * ((Math.floor(i / rows) + .5) / rows - .5 + .071 * Math.cos(23 * i)) - .002 * time - y)
      const fade = 1 - smoothstep(Math.hypot(a, b), .33, span * .5)
      if (!fade) { foot.w = 0; continue }
      point.copy(eye).addScaledVector(uEast.value, a).addScaledVector(north, b).normalize()
      point.multiplyScalar(ground.radius(point)).sub(anchor)
      foot.set(point.x, point.y, point.z, fade)
    }
  }

  private segment(i: number, a: Vector3, b: Vector3, power: number, width: number) {
    this.from.setXYZW(i, a.x, a.y, a.z, power)
    this.to.setXYZW(i, b.x, b.y, b.z, width)
  }

  /** Trace upwards from real terrain, with fainter leaders branching back down from the channel. */
  private lightning(ground: Surface, eye: Vector3) {
    const random = randoms(761 + this.count * 7919), { uUp, uEast } = this.uniforms
    const up = uUp.value, east = uEast.value
    this.strike.copy(eye)
    let segment = 0
    for (let i = 0; i < strikes; i++) {
      const angle = this.count * 2.4 + i * 2 * Math.PI / strikes, range = 2.3 + random() * 1.7
      start.copy(eye).addScaledVector(east, range * Math.cos(angle)).addScaledVector(north, range * Math.sin(angle)).normalize()
      start.multiplyScalar(ground.radius(start) - .025).sub(eye)
      const rise = (2.5 + .6 * random()) / steps, power = i ? .54 : 1
      for (let j = 0; j < steps; j++) {
        end.copy(start).addScaledVector(up, rise).addScaledVector(east, (random() - .5) * .068).addScaledVector(north, (random() - .5) * .068)
        this.segment(segment++, start, end, power * (1 - smoothstep(j / steps, .72, 1)), .029)
        start.copy(end)
        if ((j + 1) % forkSpacing) continue
        const heading = random() * Math.PI * 2
        branch.copy(start)
        for (let k = 0; k < twigs; k++) {
          end.copy(branch).addScaledVector(up, -rise * random())
            .addScaledVector(east, .024 * Math.cos(heading) + .05 * (random() - .5))
            .addScaledVector(north, .024 * Math.sin(heading) + .05 * (random() - .5))
          this.segment(segment++, branch, end, power * .46 * (1 - k / twigs), .015)
          branch.copy(end)
        }
      }
    }
    this.count++
    this.from.needsUpdate = this.to.needsUpdate = true
  }
}
