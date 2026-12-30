import { BufferAttribute, Color, DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, MathUtils, Mesh, type ShaderMaterial, Vector3, Vector4, type IUniform, type Vector2 } from 'three'
import { body, type Body, type BodyId } from '../data/bodies.ts'
import { colorOf } from '../data/looks.ts'
import type { Orbit } from '../sim/kepler.ts'
import { AU, hubOf, SECONDS_PER_DAY, TRACKS, type World } from '../sim/world.ts'
import { additive, paint } from './paint.ts'
import { drawWaypoint, passages, waypoint, type Waypoint } from './flyby.ts'
import type { Scale } from './scale.ts'

const VERTEX = `
  // two points of the line: how far along the orbit, and their places relative to the parent in two parts, the second for what
  // the first is too coarse for, or the line would miss the body when seen from close by
  attribute vec4 aFrom, aTo; attribute vec3 aFromRest, aToRest;
  uniform vec3 uBody, uPlace, uPlaceRest; uniform vec2 uViewport; uniform float uWidth, uPhase;
  uniform int uOwn; uniform vec4 uLastFrom, uLastTo;
  varying float vAlong, vAcross; varying vec3 vAt;
  void main() {
    // now relative to the body, whose own place is one more point: the piece it is on ends there, and an extra one goes on from it
    vec4 from = vec4((aFrom.xyz - uPlace) + (aFromRest - uPlaceRest), aFrom.w), to = vec4((aTo.xyz - uPlace) + (aToRest - uPlaceRest), aTo.w);
    if (gl_InstanceID == uOwn - 1) to = vec4(0.0, 0.0, 0.0, uPhase);
    if (aTo.w > 9.0) { from = uLastFrom; to = uLastTo; }
    vec4 a = projectionMatrix * viewMatrix * vec4(from.xyz + uBody, 1.0), b = projectionMatrix * viewMatrix * vec4(to.xyz + uBody, 1.0);
    float near = abs(projectionMatrix[3][2]) * 1.5 + 1e-9;
    if (a.w < near && b.w < near) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
    if (a.w < near) a = mix(a, b, (near - a.w) / (b.w - a.w));
    else if (b.w < near) b = mix(b, a, (near - b.w) / (a.w - b.w));
    vec2 along = (b.xy / b.w - a.xy / a.w) * uViewport;
    along = length(along) > 1e-4 ? normalize(along) : vec2(1.0, 0.0);
    vec4 p = position.x < 0.5 ? a : b;
    p.xy += vec2(-along.y, along.x) * position.y * (uWidth + 1.0) / uViewport * p.w; // no overlap at the joints: light adds up
    vAlong = position.x < 0.5 ? from.w : to.w;
    vAcross = position.y;
    vAt = mix(from.xyz, to.xyz, position.x);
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
  private parent: Body
  private fraction = 1
  private readonly system = new Vector3()
  /** the line around the parent, four numbers for each point: where it is, and how far along */
  private readonly line: Float64Array
  /** the same as the GPU gets it: seven numbers for each, and one more point that marks the extra piece */
  private readonly points: Float32Array
  private readonly buffer: InstancedInterleavedBuffer
  private count: number
  private orbit: Orbit | null = null
  private madeAt = NaN
  private madeFor = NaN
  /** spacecraft: the years JPL covers, and the places its line is drawn through */
  private readonly span: { from: number; to: number } | null = null
  private readonly way: { tt: number; place: Waypoint }[] = []
  private overview?: Path['way']
  private reduced = false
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
    this.points = new Float32Array((this.count + 2) * STRIDE).fill(10, (this.count + 1) * STRIDE)
    this.buffer = new InstancedInterleavedBuffer(this.points, STRIDE, 1).setUsage(DynamicDrawUsage)
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', QUAD)
    g.setIndex(QUAD_INDEX)
    g.setAttribute('aFrom', new InterleavedBufferAttribute(this.buffer, 4, 0))
    g.setAttribute('aFromRest', new InterleavedBufferAttribute(this.buffer, 3, 4))
    g.setAttribute('aTo', new InterleavedBufferAttribute(this.buffer, 4, STRIDE))
    g.setAttribute('aToRest', new InterleavedBufferAttribute(this.buffer, 3, STRIDE + 4))
    g.instanceCount = this.count + 1
    const color = new Color(colorOf(id))
    // very dark or bright bodies would give uneven lines, so keep the hue and even out the brightness
    const { r, g: green, b } = color
    color.multiplyScalar(0.62 / Math.max(0.2, 0.3 * r + 0.6 * green + 0.1 * b))
    this.mesh = new Mesh(
      g,
      paint({
        uniforms: {
          uBody: { value: new Vector3() }, uViewport: { value: viewport }, uWidth: { value: 1.5 }, uColor: { value: color },
          uPhase: { value: 0 }, uOpacity: { value: 0 }, uClear: { value: 1 }, uOpen: { value: this.span ? 1 : 0 }, uEnds: { value: 0 }, uFace: face,
          uPlace: { value: new Vector3() }, uPlaceRest: { value: new Vector3() }, uOwn: { value: 0 }, uLastFrom: { value: new Vector4() }, uLastTo: { value: new Vector4() },
        },
        vertexShader: VERTEX, fragmentShader: FRAGMENT, side: 2, ...additive,
      }),
    )
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    this.mesh.renderOrder = 1
  }

  /** `at` is the body's drawn position relative to its parent, `rel` the same relative to the camera target. */
  update(world: World, tt: number, scale: Scale, at: Vector3, rel: Vector3, size: number, width: number, wide: boolean, pair?: BodyId) {
    // something thrown in leaves no orbit behind when it goes
    const state = world.get(this.body.id)
    if (!state.exists || world.sandbox?.centreId === this.body.id || (this.span && world.sandbox)) this.opacity = 0
    this.mesh.visible = this.opacity > 0.004
    if (!this.mesh.visible) return
    // Both paths share the relative orbit, split at the centre of mass.
    const source = pair ? world.get(pair) : state
    const host = source.body.parent ? world.get(source.body.parent).body : body('sun')
    const fraction = pair ? (pair === this.body.id ? host.gm! : -source.body.gm!) / (host.gm! + source.body.gm!) : 1
    if (pair) at.multiplyScalar(fraction)
    if (this.parent !== host || this.fraction !== fraction) {
      this.madeFor = NaN
      this.parent = host
      this.fraction = fraction
    }
    const then = tt - source.lag
    if (this.span) this.lead(scale, wide && scale.realism === 0)
    const system = world.sandbox && !source.body.parent ? this.system : undefined
    const orbit = this.span ? null : this.rebuild(world, then, scale, system, source.body.id)
    if (!this.span && !orbit) { this.mesh.visible = false; return }
    const phase = !orbit ? this.along(tt) : this.open ? orbit.anomaly(tt) / this.reach / 2 : MathUtils.euclideanModulo(orbit.anomaly(then) / (2 * Math.PI), 1)
    if (system) scale.apply(host, system)
    this.place(system ?? at, phase)
    const u = this.mesh.material.uniforms
    u.uBody!.value.copy(rel)
    if (system) u.uBody!.value.add(system).sub(at)
    // Both loops of a tight binary can run within one radius of the surface.
    u.uClear!.value = pair ? size * .32 : size
    u.uOpacity!.value = this.opacity
    u.uWidth!.value = width
    u.uPhase!.value = phase
  }

  /** Spacecraft lines give most of their points to the early, twisty years. */
  private along(tt: number) {
    const { from, to } = this.span!
    return Math.sign(tt - from) * Math.sqrt(Math.abs(tt - from) / (to - from))
  }

  /** Skip straight stretches in the overview. Bound the error at the actual time of every sample, including flybys. */
  private simplify(scale: Scale) {
    const points = this.way.map(({ place }) => drawWaypoint(scale, place, new Vector3()))
    const phases = this.way.map(({ tt }) => this.along(tt))
    const keep = [this.way[0]!], line = new Vector3()
    const section = (start: number, end: number) => {
      const span = phases[end]! - phases[start]!
      let worst = 0.02 ** 2, bend = 0 // 0.2 px at 100 scene units and 1000 px/radian
      for (let i = start + 1; span && i < end; i++) {
        line.lerpVectors(points[start]!, points[end]!, (phases[i]! - phases[start]!) / span)
        const error = line.distanceToSquared(points[i]!)
        if (error > worst) { bend = i; worst = error }
      }
      if (!bend) return void keep.push(this.way[end]!)
      section(start, bend)
      section(bend, end)
    }
    section(0, points.length - 1)
    return keep
  }

  private lead(scale: Scale, reduced: boolean) {
    if (this.madeFor === scale.realism && this.reduced === reduced) return
    this.madeFor = scale.realism
    this.reduced = reduced
    const samples = reduced ? this.overview ??= this.simplify(scale) : this.way
    const p = new Vector3()
    samples.forEach(({ tt, place }, i) => this.put(i, drawWaypoint(scale, place, p), this.along(tt)))
    this.count = samples.length - 1
    this.points[samples.length * STRIDE + 3] = 10
    this.mesh.geometry.instanceCount = samples.length
    this.buffer.needsUpdate = true
  }

  /** The orbit of anything else. */
  private rebuild(world: World, tt: number, scale: Scale, system: Vector3 | undefined, source: BodyId) {
    // planets drift slowly off yesterday's ellipse; refresh it every half percent of a turn
    const lifetime = this.open || !this.orbit ? 400 : Math.min(this.orbit.period / 200, 4000)
    const free = world.sandbox !== null
    const stale = !(Math.abs(tt - this.madeAt) < lifetime) || free || this.free
    const hub = free ? new Vector3() : hubOf(this.body.id, tt)
    const unchanged = this.madeFor === scale.realism && !hub.lengthSq()
    if (unchanged && !stale) return this.orbit!
    const orbit = stale ? world.orbit(source, system) : this.orbit
    if (!orbit) return null
    // Gravity can change an orbit in one frame. Check against the last curve actually sent to the GPU.
    if (unchanged && free && this.free && this.orbit!.samePath(orbit)) {
      if (!this.open || Math.abs(orbit.anomaly(tt)) < 0.95 * this.reach) return orbit
    }
    this.madeAt = tt
    this.madeFor = scale.realism
    this.free = free
    this.orbit = orbit
    const p = new Vector3()
    const unit = this.fraction !== 1 ? this.fraction * scale.radius(this.parent) / this.parent.radius : 0
    this.open = this.body.kind === 'comet' || !orbit.closed
    // a comet's line: from far out on one side of its orbit to far out on the other, and at least to where it is
    this.reach = this.open ? orbit.anomalyAt(Math.max(60 * AU, world.get(this.body.id).position.length() * 1.6)) : Math.PI
    for (let i = 0; i <= this.count; i++) {
      const f = i / this.count, u = f * 2 - 1
      // points crowd together around the Sun, where an open orbit bends
      const E = this.open ? Math.sign(u) * Math.abs(u) ** 2.2 * this.reach : f * 2 * Math.PI
      orbit.pointAt(E, p).add(hub)
      if (unit) p.multiplyScalar(unit)
      else scale.apply(this.parent, p)
      this.put(i, p, this.open ? E / this.reach / 2 : f)
    }
    this.buffer.needsUpdate = true
    this.mesh.material.uniforms.uOpen!.value = this.mesh.material.uniforms.uEnds!.value = this.open ? 1 : 0
    return orbit
  }

  private put(i: number, p: Vector3, along: number) {
    const j = i * STRIDE
    p.toArray(this.line, i * 4)
    p.toArray(this.points, j)
    this.line[i * 4 + 3] = this.points[j + 3] = along
    this.points[j + 4] = p.x - this.points[j]!
    this.points[j + 5] = p.y - this.points[j + 1]!
    this.points[j + 6] = p.z - this.points[j + 2]!
  }

  /** Let the line run right through the body, which is `at` this place, however close we look. */
  private place(at: Vector3, phase: number) {
    const { line, count } = this, u = this.mesh.material.uniforms
    let own = 0, end = count + 1
    while (own < end) {
      const mid = (own + end) >> 1
      if (line[mid * 4 + 3]! <= phase) own = mid + 1
      else end = mid
    }
    u.uOwn!.value = own
    u.uPlace!.value.copy(at).toArray(ROUNDED)
    u.uPlaceRest!.value.set(at.x - ROUNDED[0]!, at.y - ROUNDED[1]!, at.z - ROUNDED[2]!)
    // on to the next point, or up to here from the last
    const i = Math.min(own, count) * 4, [here, there] = own > count ? [u.uLastTo!, u.uLastFrom!] : [u.uLastFrom!, u.uLastTo!]
    here.value.set(0, 0, 0, phase)
    there.value.set(line[i]! - at.x, line[i + 1]! - at.y, line[i + 2]! - at.z, line[i + 3]!)
  }
}

const STRIDE = 7, ROUNDED = new Float32Array(3)
