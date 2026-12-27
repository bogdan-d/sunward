import { BufferAttribute, Color, DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, MathUtils, Mesh, ShaderMaterial, Vector3, type IUniform, type Vector2 } from 'three'
import { body, type Body, type BodyId } from '../data/bodies.ts'
import { colorOf } from '../data/looks.ts'
import type { Orbit } from '../sim/kepler.ts'
import { AU, hubOf, SECONDS_PER_DAY, TRACKS, type World } from '../sim/world.ts'
import { additive } from './planet.ts'
import { drawWaypoint, passages, waypoint, type Waypoint } from './flyby.ts'
import type { Scale } from './scale.ts'

const VERTEX = `
  attribute vec4 aFrom, aTo; // position relative to the body, then how far along the orbit it is
  uniform vec3 uBody; uniform vec2 uViewport; uniform float uWidth;
  varying float vAlong, vAcross; varying vec3 vAt;
  void main() {
    vec4 a = projectionMatrix * viewMatrix * vec4(aFrom.xyz + uBody, 1.0), b = projectionMatrix * viewMatrix * vec4(aTo.xyz + uBody, 1.0);
    float near = abs(projectionMatrix[3][2]) * 1.5 + 1e-9;
    if (a.w < near && b.w < near) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
    if (a.w < near) a = mix(a, b, (near - a.w) / (b.w - a.w));
    else if (b.w < near) b = mix(b, a, (near - b.w) / (a.w - b.w));
    vec2 along = (b.xy / b.w - a.xy / a.w) * uViewport;
    along = length(along) > 1e-4 ? normalize(along) : vec2(1.0, 0.0);
    vec4 p = position.x < 0.5 ? a : b;
    p.xy += vec2(-along.y, along.x) * position.y * (uWidth + 1.0) / uViewport * p.w; // no overlap at the joints: light adds up
    vAlong = position.x < 0.5 ? aFrom.w : aTo.w;
    vAcross = position.y;
    vAt = mix(aFrom.xyz, aTo.xyz, position.x);
    gl_Position = p;
  }`

const FRAGMENT = `
  uniform vec3 uColor; uniform float uPhase, uOpacity, uWidth, uClear, uOpen, uEnds, uFace;
  varying float vAlong, vAcross; varying vec3 vAt;
  void main() {
    float behind = uOpen > 0.5 ? uPhase - vAlong : fract(uPhase - vAlong);
    float trail = uOpen > 0.5 ? (behind >= 0.0 ? 0.30 + 0.70 * exp(-behind * 9.0) : 0.10) : 0.16 + 0.84 * pow(1.0 - behind, 2.6);
    float edge = clamp((1.0 - abs(vAcross)) * (uWidth + 1.0) * 0.5, 0.0, 1.0);
    float room = smoothstep(1.3, 5.0, length(vAt) / uClear);
    float ends = 1.0 - uEnds * smoothstep(0.40, 0.5, abs(vAlong)); // it goes on, but this is where we stop drawing it
    float away = clamp((1.0 / gl_FragCoord.w - uFace) / max(uFace, 1e-12), 0.0, 1.0);
    gl_FragColor = vec4(uColor * uOpacity * trail * edge * room * ends * away, 1.0);
  }`

/** Four corners of one line segment: x picks the end, y the side. */
const QUAD = new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3)
const QUAD_INDEX = [0, 1, 2, 0, 2, 3]

/** The line a body travels along, brightest just behind it. */
export class Path {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>
  readonly body: Body
  opacity = 0
  private readonly parent: Body
  /** the line around the parent, four numbers for each point: where it is, and how far along */
  private readonly line: Float64Array
  /** the same as the GPU gets it */
  private readonly points: Float32Array
  private readonly buffer: InstancedInterleavedBuffer
  private readonly count: number
  private orbit: Orbit | null = null
  private madeAt = NaN
  private madeFor = NaN
  /** spacecraft: the years JPL covers, and the places its line is drawn through */
  private readonly span: { from: number; to: number } | null = null
  private readonly way: { tt: number; place: Waypoint }[] = []
  /** drawn as an arc with two ends instead of a closed loop, `reach` anomaly to either side */
  private open = false
  private reach = 1
  /** made while gravity had taken over */
  private free = false

  constructor(id: BodyId, viewport: Vector2, face: IUniform<number>) {
    this.body = body(id)
    this.parent = body(this.body.parent ?? 'sun')
    if (this.body.kind === 'craft') {
      const { path } = TRACKS[id]!
      const { from, to } = (this.span = { from: path[0]![0], to: path.at(-1)![0] })
      const times = Array.from({ length: 700 }, (_, i) => from + (i / 699) ** 2 * (to - from))
      // more for each swing around a planet: evenly spread in angle as it passes, ever further apart before and after
      for (const { tt, closest } of passages(id)) {
        const swing = (closest || 1e5) / 25 / SECONDS_PER_DAY // days it takes at a typical 25 km/s
        for (let i = tt === from ? 0 : -120; i <= 120; i++) times.push(MathUtils.clamp(tt + swing * Math.sinh((i / 120) * Math.asinh(200 / swing)), from, to))
      }
      this.way = times.sort((a, b) => a - b).map((tt) => ({ tt, place: waypoint(id, tt) }))
    }
    this.count = this.span ? this.way.length - 1 : this.body.kind === 'moon' ? 200 : this.body.kind === 'comet' || this.body.kind === 'guest' ? 700 : 420
    this.line = new Float64Array((this.count + 1) * 4)
    this.points = new Float32Array((this.count + 2) * 4) // and the body's own place
    this.buffer = new InstancedInterleavedBuffer(this.points, 4, 1).setUsage(DynamicDrawUsage)
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', QUAD)
    g.setIndex(QUAD_INDEX)
    g.setAttribute('aFrom', new InterleavedBufferAttribute(this.buffer, 4, 0))
    g.setAttribute('aTo', new InterleavedBufferAttribute(this.buffer, 4, 4))
    g.instanceCount = this.count + 1
    const color = new Color(colorOf(id))
    // very dark or bright bodies would give uneven lines, so keep the hue and even out the brightness
    const { r, g: green, b } = color
    color.multiplyScalar(0.62 / Math.max(0.2, 0.3 * r + 0.6 * green + 0.1 * b))
    this.mesh = new Mesh(
      g,
      new ShaderMaterial({
        uniforms: {
          uBody: { value: new Vector3() }, uViewport: { value: viewport }, uWidth: { value: 1.5 }, uColor: { value: color },
          uPhase: { value: 0 }, uOpacity: { value: 0 }, uClear: { value: 1 }, uOpen: { value: this.span ? 1 : 0 }, uEnds: { value: 0 }, uFace: face,
        },
        vertexShader: VERTEX, fragmentShader: FRAGMENT, side: 2, ...additive,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1
  }

  /** `at` is the body's drawn position relative to its parent, `rel` the same relative to the camera target. */
  update(world: World, tt: number, scale: Scale, at: Vector3, rel: Vector3, size: number, width: number) {
    // something thrown in leaves no orbit behind when it goes
    if (!world.get(this.body.id).exists || world.sandbox?.centreId === this.body.id) this.opacity = 0
    this.mesh.visible = this.opacity > 0.004
    if (!this.mesh.visible) return
    const then = tt - world.get(this.body.id).lag
    if (this.span) this.lead(scale)
    else this.rebuild(world, then, scale)
    const phase = this.span ? this.along(tt) : this.open ? this.orbit!.anomaly(tt) / this.reach / 2 : MathUtils.euclideanModulo(this.orbit!.anomaly(then) / (2 * Math.PI), 1)
    this.send(at, phase)
    const u = this.mesh.material.uniforms
    u.uBody!.value.copy(rel)
    u.uClear!.value = size
    u.uOpacity!.value = this.opacity
    u.uWidth!.value = width
    u.uPhase!.value = phase
  }

  /** Spacecraft lines give most of their points to the early, twisty years. */
  private along(tt: number) {
    const { from, to } = this.span!
    return Math.sign(tt - from) * Math.sqrt(Math.abs(tt - from) / (to - from))
  }

  /** The line of a spacecraft. */
  private lead(scale: Scale) {
    if (this.madeFor === scale.realism) return
    this.madeFor = scale.realism
    const p = new Vector3()
    this.way.forEach(({ tt, place }, i) => this.put(i, drawWaypoint(scale, place, p), this.along(tt)))
  }

  /** The orbit of anything else. */
  private rebuild(world: World, tt: number, scale: Scale) {
    // planets drift slowly off yesterday's ellipse; refresh it every half percent of a turn
    const lifetime = this.open || !this.orbit ? 400 : Math.min(this.orbit.period / 200, 4000)
    const stale = !(Math.abs(tt - this.madeAt) < lifetime) || world.sandbox !== null || this.free
    const hub = hubOf(this.body.id, tt)
    if (!stale && this.madeFor === scale.realism && !hub.lengthSq()) return
    this.madeAt = tt
    this.madeFor = scale.realism
    this.free = world.sandbox !== null
    if (stale) this.orbit = world.orbit(this.body.id)
    const orbit = this.orbit!, p = new Vector3()
    this.open = this.body.kind === 'comet' || !orbit.closed
    // a comet's line: from far out on one side of its orbit to far out on the other, and at least to where it is
    this.reach = this.open ? orbit.anomalyAt(Math.max(60 * AU, world.get(this.body.id).position.length() * 1.6)) : Math.PI
    for (let i = 0; i <= this.count; i++) {
      const f = i / this.count, u = f * 2 - 1
      // points crowd together around the Sun, where an open orbit bends
      const E = this.open ? Math.sign(u) * Math.abs(u) ** 2.2 * this.reach : f * 2 * Math.PI
      this.put(i, scale.apply(this.parent, orbit.pointAt(E, p).add(hub)), this.open ? E / this.reach / 2 : f)
    }
    this.mesh.material.uniforms.uOpen!.value = this.mesh.material.uniforms.uEnds!.value = this.open ? 1 : 0
  }

  private put(i: number, p: Vector3, along: number) {
    this.line.set([p.x, p.y, p.z, along], i * 4)
  }

  /**
   * Hand the line to the GPU as seen from the body, and with the body's own place as one of its points. So it runs
   * right through the body however close we look, which numbers counted from the Sun are too coarse for.
   */
  private send(at: Vector3, phase: number) {
    const { line, points, count } = this
    let own = 0
    while (own <= count && line[own * 4 + 3]! <= phase) own++
    for (let i = 0; i <= count; i++) {
      const from = i * 4, to = i < own ? from : from + 4
      points[to] = line[from]! - at.x
      points[to + 1] = line[from + 1]! - at.y
      points[to + 2] = line[from + 2]! - at.z
      points[to + 3] = line[from + 3]!
    }
    points.set([0, 0, 0, phase], own * 4)
    this.buffer.needsUpdate = true
  }
}
