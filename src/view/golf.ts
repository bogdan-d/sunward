import { BufferAttribute, BufferGeometry, CircleGeometry, Color, Group, LineSegments, MathUtils, Mesh, PlaneGeometry, Points, Quaternion, type ShaderMaterial, SphereGeometry, Vector2, Vector3, Vector4, type IUniform, type WebGLRenderer } from 'three'
import { body } from '../data/bodies.ts'
import { toneOf } from '../data/looks.ts'
import { ballAt, cupAt, type Golf, HOLES } from '../sim/golf.ts'
import type { Ship } from '../sim/ship.ts'
import { Board, EMBER, INK, SOFT } from '../ui/board.ts'
import { additive, paint } from './paint.ts'
import type { Textures } from './textures.ts'

const { DEG2RAD, clamp } = MathUtils
const Z = new Vector3(0, 0, 1), UP = new Vector3(0, 1, 0), V = new Vector3(), A = new Vector3(), D = new Vector3(), Q = new Quaternion(), at = { x: 0, z: 0 }
const MOST = 5, TRAIL = 1400
const SHIFT = 'uniform vec2 uOffset;\n', PLACE = 'gl_Position.xy += uOffset * gl_Position.w;'
const over = { depthTest: false, depthWrite: false, transparent: true } as const
/** How deep the net hangs under a world that pulls this hard. */
const WELL = `
  uniform vec4 uBalls[${MOST}];
  float well(vec2 p) {
    float y = 0.;
    for (int i = 0; i < ${MOST}; i++) y -= uBalls[i].z / max(length(p - uBalls[i].xy), uBalls[i].w * .9);
    return max(y * .42, -.85);
  }`

/** A table in front of the pilot. The net shows how the worlds pull, and the probe flies over it. */
export class GolfView {
  readonly root = new Group()
  private readonly table = new Group()
  private readonly offset = new Vector2()
  private readonly bounds = { x: 0, y: 0, radius: 0.4 }
  private readonly balls = Array.from({ length: MOST }, () => new Vector4(0, 0, 0, 1))
  private readonly shared = { uOffset: { value: this.offset }, uBalls: { value: this.balls }, uTime: { value: 0 } }
  private readonly worlds: Mesh<SphereGeometry, ShaderMaterial>[]
  private readonly lines: LineSegments<BufferGeometry, ShaderMaterial>
  private readonly dots: Points<BufferGeometry, ShaderMaterial>
  private readonly spots: Points<BufferGeometry, ShaderMaterial>
  private readonly cup: Mesh<PlaneGeometry, ShaderMaterial>
  private caption?: Board
  private golf?: Golf
  private shown = -1
  private yaw = 0
  private pitch = 0.86
  private start?: { x: number; z: number; moved: boolean }
  private screen = true
  private path: number[] = []
  private turn = 0

  constructor(private readonly renderer: WebGLRenderer, private readonly textures: Textures, scale: IUniform<number>) {
    const { shared } = this
    const backing = new Mesh(new CircleGeometry(1.75, 40), paint({
      uniforms: { ...shared, uScreen: { value: 0 } },
      vertexShader: SHIFT + `varying vec2 p; uniform float uScreen; void main() { p = position.xy * (1. + 9. * uScreen); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0., 1.); ${PLACE} }`,
      fragmentShader: 'varying vec2 p; uniform float uScreen; void main() { float d = length(p); gl_FragColor = vec4(vec3(.003, .007, .016), mix(.90 * smoothstep(1.73, 1.3, d), .93, uScreen)); }',
      ...over,
    }))
    const net = new Mesh(new PlaneGeometry(2.9, 2.9, 76, 76).rotateX(-Math.PI / 2), paint({
      uniforms: shared,
      vertexShader: SHIFT + WELL + `varying vec2 p; varying float vDeep; void main() { p = position.xz; vDeep = well(p); gl_Position = projectionMatrix * modelViewMatrix * vec4(p.x, vDeep - .012, p.y, 1.); ${PLACE} }`,
      fragmentShader: `varying vec2 p; varying float vDeep; uniform float uTime;
        void main() {
          float d = length(p);
          if (d > 1.45) discard;
          vec2 g = p / .1, w = fwidth(g), l = abs(fract(g + .5) - .5) / w;
          float line = 1. - smoothstep(.0, 1.3, min(l.x, l.y)), deep = clamp(-vDeep * 2.2, 0., 1.);
          vec3 c = mix(vec3(.04, .20, .32), vec3(.75, .28, .10), deep) * (line * .75 + .035) * smoothstep(1.45, 1.05, d);
          c += vec3(.10, .45, .62) * (1. - smoothstep(.0, 2., abs(d - 1.44) / fwidth(d)));
          gl_FragColor = vec4(c, 1.);
        }`,
      ...additive, ...over, side: 2,
    }))
    this.worlds = Array.from({ length: MOST }, () => new Mesh(new SphereGeometry(1, 40, 24), paint({
      uniforms: { ...shared, uMap: { value: null }, uMapped: { value: 0 }, uTone: { value: new Color() }, uStar: { value: 0 }, uHole: { value: 0 }, uSea: { value: 0 } },
      vertexShader: SHIFT + `varying vec2 vUv; varying vec3 vNormal, vEye; void main() { vUv = uv; vNormal = normalMatrix * normal; vec4 e = modelViewMatrix * vec4(position, 1.); vEye = -e.xyz; gl_Position = projectionMatrix * e; ${PLACE} }`,
      fragmentShader: `uniform sampler2D uMap; uniform float uMapped, uStar, uHole, uSea, uTime; uniform vec3 uTone; varying vec2 vUv; varying vec3 vNormal, vEye;
        void main() {
          vec3 n = normalize(vNormal), c = mix(uTone, texture2D(uMap, vUv + vec2(uTime * .01, 0.)).rgb * 1.25, uMapped);
          // The map of Earth leaves the sea black, for water to be added.
          c += uSea * uMapped * vec3(.015, .09, .24) * (1. - smoothstep(.0, .05, c.g));
          float mu = max(dot(n, normalize(vEye)), 0.), sun = max(dot(n, normalize(vec3(-.55, .62, .56))), 0.);
          c = mix(c * (.10 + 1.15 * sun), uTone * (1.5 + .8 * mu), uStar);
          c += vec3(.15, .35, .5) * pow(1. - mu, 4.) * (1. - uStar) * (1. - uHole);
          if (uHole > .5) c = vec3(2.4, 1.05, .32) * pow(1. - mu, 2.4) * 1.7;
          gl_FragColor = vec4(c, 1.);
        }`,
      ...over,
    })))
    this.cup = new Mesh(new PlaneGeometry(2, 2).rotateX(-Math.PI / 2), paint({
      uniforms: shared,
      vertexShader: SHIFT + `varying vec2 p; void main() { p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); ${PLACE} }`,
      fragmentShader: `varying vec2 p; uniform float uTime;
        void main() {
          float r = length(p), w = fwidth(r);
          if (r > 1.) discard;
          vec3 c = vec3(.2, 1.5, .8) * (smoothstep(w * 2.5, 0., abs(r - .94)) + .8 * smoothstep(w * 2., 0., abs(r - fract(uTime * .5))) * (1. - fract(uTime * .5)) + .16 * (1. - r));
          gl_FragColor = vec4(c, 1.);
        }`,
      ...additive, ...over, side: 2,
    }))
    this.lines = new LineSegments(new BufferGeometry(), paint({
      uniforms: shared,
      vertexShader: SHIFT + `attribute vec4 aTone; varying vec3 vTone; void main() { vTone = aTone.rgb * aTone.a; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); ${PLACE} }`,
      fragmentShader: 'varying vec3 vTone; void main() { gl_FragColor = vec4(vTone, 1.); }',
      ...additive, ...over,
    }))
    this.lines.geometry.setAttribute('position', new BufferAttribute(new Float32Array(6 * TRAIL), 3)).setAttribute('aTone', new BufferAttribute(new Float32Array(8 * TRAIL), 4))
    const sprite = (size: string, shape: string) => paint({
      uniforms: { ...shared, uScale: scale },
      vertexShader: SHIFT + `attribute vec4 aTone; uniform float uScale; varying vec3 vTone; void main() { vTone = aTone.rgb; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); ${PLACE} gl_PointSize = aTone.a * ${size} * uScale; }`,
      fragmentShader: `varying vec3 vTone; void main() { float r = length(gl_PointCoord * 2. - 1.); if (r > 1.) discard; gl_FragColor = vec4(vTone * (${shape}), 1.); }`,
      ...additive, ...over,
    })
    const cloud = (n: number) => new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(3 * n), 3)).setAttribute('aTone', new BufferAttribute(new Float32Array(4 * n), 4))
    this.dots = new Points(cloud(160), sprite('5.', 'exp(-r * r * 3.)'))
    this.spots = new Points(cloud(3), sprite('1.', 'exp(-r * r * 6.) + .9 * exp(-r * r * 40.)'))
    this.table.add(net, this.cup, this.lines, this.dots, ...this.worlds, this.spots)
    this.root.add(backing, this.table)
    backing.renderOrder = 45
    net.renderOrder = 46
    this.cup.renderOrder = this.lines.renderOrder = this.dots.renderOrder = 47
    this.worlds.forEach((w) => { w.renderOrder = 48 })
    this.spots.renderOrder = 49
    this.root.visible = false
    this.root.traverse((o) => (o.frustumCulled = false))
  }

  fit(frame: DOMRect) {
    const unit = 2 * Math.tan(34 * DEG2RAD) / innerHeight
    this.bounds.x = (frame.x + frame.width / 2 - innerWidth / 2) * unit
    this.bounds.y = (innerHeight / 2 - frame.y - frame.height / 2) * unit
    this.bounds.radius = Math.min(frame.width / 2.9, frame.height / 2.3) * unit
  }

  rotate(dx: number, dy: number) {
    this.yaw += dx
    this.pitch = clamp(this.pitch + dy, 0.25, 1.45)
  }
  zoom(_factor: number) { /* The table has one size. */ }
  tap() { /* Every press is a pull. */ }

  /** Where somebody points on the table, in its own measure. */
  hit(from: Vector3, ahead: Vector3) {
    const { root, table } = this
    if (!root.visible) return null
    D.copy(ahead)
    if (this.screen) D.set(ahead.x + ahead.z * this.bounds.x, ahead.y + ahead.z * this.bounds.y, ahead.z).normalize()
    Q.copy(root.quaternion).multiply(table.quaternion).invert()
    A.subVectors(from, root.position).applyQuaternion(Q).divideScalar(root.scale.x)
    D.applyQuaternion(Q)
    const t = -A.y / D.y
    if (!(t > 0)) return null
    const x = A.x + D.x * t, z = A.z + D.z * t
    if (Math.hypot(x, z) > 2.2) return null
    return { point: new Vector3(x, 0, z).applyQuaternion(Q.invert()).multiplyScalar(root.scale.x).add(root.position), direct: false, range: t * root.scale.x, x, z }
  }

  /** Take hold of the probe. It follows the hand from wherever that is. */
  press(at: { x: number; z: number } | null) {
    this.start = at && !this.golf?.shot ? { x: at.x, z: at.z, moved: false } : undefined
  }
  drag(at: { x: number; z: number } | null) {
    const { golf, start } = this
    if (!golf || !start || !at) return
    const x = at.x - start.x, z = at.z - start.z
    // A trigger moves the hand a little. That is not a pull yet, and keeps the aim.
    if (Math.hypot(x, z) > (this.screen ? 0.03 : 0.09)) start.moved = true
    if (start.moved) golf.pull(golf.now.tee[0] + x, golf.now.tee[1] + z)
  }
  /** Let go: the probe flies. In a headset a press without a pull sends it where it was aimed before. After the hole it leads on. */
  let() {
    const { golf, start } = this
    this.start = undefined
    if (!golf || !start) return
    if (golf.done[golf.hole]) { if (!start.moved) golf.next() }
    else if (start.moved || !this.screen) golf.shoot()
  }
  /** The pull was broken off. */
  drop() { this.start = undefined }
  get pulling() { return !!this.start }

  private lay(golf: Golf) {
    this.shown = golf.hole
    golf.now.balls.forEach(({ look }, i) => {
      const u = this.worlds[i]!.material.uniforms, hole = golf.hole
      u.uMap!.value = null
      u.uMapped!.value = 0
      u.uTone!.value.set(toneOf(body(look)))
      u.uStar!.value = look === 'sun' || look === 'reddwarf' ? 1 : 0
      u.uHole!.value = look === 'blackhole' ? 1 : 0
      u.uSea!.value = look === 'earth' ? 1 : 0
      void this.textures.face(body(look), true)?.then((map) => { if (this.shown === hole) { u.uMap!.value = map; u.uMapped!.value = 1 } }, () => { /* A plain ball will do. */ })
    })
  }

  update(ship: Ship, vr: boolean, dt: number) {
    const { golf } = ship
    this.root.visible = !!golf
    if (!golf) { this.golf = undefined; this.start = undefined; return }
    if (golf !== this.golf) { this.golf = golf; this.shown = -1 }
    if (golf.hole !== this.shown) this.lay(golf)
    golf.step(dt)
    this.shared.uTime.value += dt
    this.screen = !vr
    const { root, bounds, table } = this, hole = golf.now
    if (vr) {
      this.offset.set(0, 0)
      root.position.set(0, -0.06, -0.8)
      root.scale.setScalar(0.3)
    } else {
      const f = Math.tan(34 * DEG2RAD)
      this.offset.set(bounds.x * innerHeight / innerWidth / f, bounds.y / f)
      root.position.set(0, 0, -0.68)
      root.scale.setScalar(bounds.radius * 0.54)
    }
    root.quaternion.setFromUnitVectors(Z, V.copy(root.position).negate().normalize())
    table.quaternion.setFromAxisAngle(V.set(1, 0, 0), this.pitch).multiply(Q.setFromAxisAngle(UP, this.yaw));
    (root.children[0] as Mesh<CircleGeometry, ShaderMaterial>).material.uniforms.uScreen!.value = vr ? 0 : 1
    hole.balls.forEach((ball, i) => {
      ballAt(hole, i, golf.time, at)
      this.balls[i]!.set(at.x, at.z, ball.pull, ball.r)
      this.worlds[i]!.position.set(at.x, 0, at.z)
      this.worlds[i]!.scale.setScalar(ball.r)
      this.worlds[i]!.visible = true
    })
    for (let i = hole.balls.length; i < MOST; i++) { this.balls[i]!.set(9, 9, 0, 1); this.worlds[i]!.visible = false }
    cupAt(hole, golf.time, at)
    this.cup.position.set(at.x, 0.004, at.z)
    this.cup.scale.setScalar(hole.cup[2])
    this.trails(golf)
    this.describe(golf, vr)
  }

  private trails(golf: Golf) {
    const { trail, before, aim, now, shot } = golf
    const { position, aTone } = this.lines.geometry.attributes as Record<string, BufferAttribute>
    let n = 0
    const line = (ax: number, az: number, bx: number, bz: number, r: number, g: number, b: number, a: number, c = a) => {
      if (n >= 2 * TRAIL) return
      position!.setXYZ(n, ax, 0.006, az)
      aTone!.setXYZW(n++, r, g, b, a)
      position!.setXYZ(n, bx, 0.006, bz)
      aTone!.setXYZW(n++, r, g, b, c)
    }
    for (let i = 2; i < before.length; i += 2) line(before[i - 2]!, before[i - 1]!, before[i]!, before[i + 1]!, 0.25, 0.35, 0.5, 0.35)
    for (let i = 2; i < trail.length; i += 2) { const k = 0.25 + 0.75 * Math.exp(-(trail.length - i) / 90); line(trail[i - 2]!, trail[i - 1]!, trail[i]!, trail[i + 1]!, 1.5, 0.95, 0.4, k) }
    const [tx, tz] = now.tee
    if (aim && !shot) {
      // The pull, like a stretched string, redder with more of it
      const far = aim.power * 0.55, x = tx - far * Math.cos(aim.angle), z = tz - far * Math.sin(aim.angle), s = 0.02
      for (const k of [-1, 1]) line(tx - k * s * Math.sin(aim.angle), tz + k * s * Math.cos(aim.angle), x, z, 0.5 + 1.4 * aim.power, 1.2 - 0.8 * aim.power, 0.3, 1)
    }
    this.lines.geometry.setDrawRange(0, n)
    for (const data of [position!, aTone!]) {
      data.clearUpdateRanges()
      data.addUpdateRange(0, n * data.itemSize)
      data.needsUpdate = true
    }
    // A headset works the path out on every third frame only.
    if (!aim || shot) this.path = []
    else if (this.screen || this.turn++ % 3 === 0) this.path = golf.preview()
    const { path } = this, dots = this.dots.geometry.attributes as Record<string, BufferAttribute>, count = Math.min(160, path.length / 2)
    for (let i = 0; i < count; i++) { dots.position!.setXYZ(i, path[2 * i]!, 0.006, path[2 * i + 1]!); const k = 1 - i / count; dots.aTone!.setXYZW(i, 0.5 * k, 1.3 * k, 1.5 * k, 1) }
    this.dots.geometry.setDrawRange(0, count)
    dots.position!.needsUpdate = dots.aTone!.needsUpdate = true
    const spots = this.spots.geometry.attributes as Record<string, BufferAttribute>
    spots.position!.setXYZ(0, tx, 0.006, tz)
    spots.aTone!.setXYZW(0, 0.5, 0.9, 1.2, shot ? 12 : 24)
    spots.position!.setXYZ(1, shot?.x ?? 9, 0.01, shot?.z ?? 9)
    spots.aTone!.setXYZW(1, 2, 1.6, 1, shot ? 26 : 0)
    this.spots.geometry.setDrawRange(0, 2)
    spots.position!.needsUpdate = spots.aTone!.needsUpdate = true
  }

  private describe(golf: Golf, vr: boolean) {
    if (this.caption) this.caption.mesh.visible = vr
    if (!vr) return
    if (!this.caption) {
      this.caption = new Board(this.renderer, 1040, 194, 2.3)
      this.caption.mesh.position.set(0, -1.5, 0.3)
      this.caption.mesh.renderOrder = 51
      this.root.add(this.caption.mesh)
    }
    const { now, hole, strokes, done, status } = golf, board = this.caption, hands = this.renderer.xr.getSession()?.inputSources[0]?.hand
    const title = `${hole + 1} of ${HOLES.length}   /   ${now.name}   /   Par ${now.par}`, count = strokes[hole] + (strokes[hole] === 1 ? ' shot' : ' shots')
    const info = done[hole] ? status || count : status ? count + '   ·   ' + status : strokes[hole] ? count : now.text
    const hint = done[hole] ? (hands ? 'Pinch' : 'Trigger') + (golf.finished ? ': new round' : ': next hole') : hands ? 'Pinch, pull back and let go   ·   Two fingers on the left for the menu' : 'Trigger: pull back and let go   ·   Right stick: fine aim   ·   Grip turns'
    board.write(title + info + hint, () => {
      board.line(title, 30, 42, 48, EMBER, 980)
      board.line(info, 30, 103, 42, INK, 980)
      board.line(hint, 30, 157, 36, SOFT, 980)
      board.ground()
    })
  }
}
