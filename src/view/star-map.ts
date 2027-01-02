import { BufferAttribute, BufferGeometry, CanvasTexture, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearMipmapLinearFilter, LineSegments, MathUtils, Matrix4, Mesh, NormalBlending, PlaneGeometry, Points, Quaternion, type ShaderMaterial, Vector2, Vector3, type IUniform, type WebGLRenderer } from 'three'
import { worldCount } from '../sim/discoveries.ts'
import type { Ship } from '../sim/ship.ts'
import { GALAXY, type StarCatalogue, type StarMap, SUN } from '../sim/star-map.ts'
import { Board, EMBER, INK, SOFT } from '../ui/board.ts'
import { additive, blend, paint } from './paint.ts'

const { DEG2RAD, clamp } = MathUtils
const Z = new Vector3(0, 0, 1), UP = new Vector3(0, 1, 0), V = new Vector3(), W = new Vector3(), A = new Vector3(), B = new Vector3(), ORIGIN = new Vector3(), AHEAD = new Vector3(), Q = new Quaternion()
const FLIP = new Quaternion()
const CROWD = 5000, LABELS = 14, LINE = 56, SHEET = 768
/** Towards the middle of the Milky Way, and a right angle from it. Both lie in its disc. */
const INWARD = GALAXY.middle.clone().addScaledVector(GALAXY.pole, -GALAXY.middle.dot(GALAXY.pole)).normalize(), ACROSS = new Vector3().crossVectors(GALAXY.pole, INWARD)
const SHIFT = 'uniform vec2 uOffset;\n', PLACE = 'gl_Position.xy += uOffset * gl_Position.w;'
const over = { depthTest: false, depthWrite: false, transparent: true } as const

/** A round number of light years, for the rings. */
export function pace(range: number) {
  const rough = range / 2.2, ten = 10 ** Math.floor(Math.log10(rough)), k = rough / ten
  return ten * (k >= 5 ? 5 : k >= 2 ? 2 : 1)
}
export const light = (years: number) => (years >= 100 ? Math.round(years).toLocaleString('en') : years.toFixed(1)) + ' ly'

/** Names that hang in the map, written on one sheet. */
class Names {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>
  private readonly sheet = document.createElement('canvas')
  private readonly texture = new CanvasTexture(this.sheet)
  private written = ''

  constructor(private readonly renderer: WebGLRenderer, rows: number, shared: Record<string, IUniform>) {
    this.sheet.width = SHEET
    this.sheet.height = LINE * rows
    this.texture.minFilter = LinearMipmapLinearFilter
    this.texture.anisotropy = 4
    const g = new InstancedBufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3)).setIndex([0, 1, 2, 1, 3, 2])
    g.setAttribute('aAt', new InstancedBufferAttribute(new Float32Array(3 * rows), 3))
    g.setAttribute('aRow', new InstancedBufferAttribute(new Float32Array(2 * rows), 2))
    g.instanceCount = 0
    this.mesh = new Mesh(g, paint({
      uniforms: { ...shared, uSheet: { value: this.texture }, uTall: { value: 0.016 } },
      vertexShader: SHIFT + `attribute vec3 aAt; attribute vec2 aRow; uniform float uTall; varying vec2 vUv;
        void main() {
          // Held upright and the same size wherever they hang. Each starts a little to the right of its star.
          vec4 at = modelViewMatrix * vec4(aAt, 1.);
          float tall = uTall * -at.z;
          at.xy += vec2(tall * (.85 + position.x * 2. * aRow.y * ${(SHEET / LINE).toFixed(3)}), tall * position.y);
          vUv = vec2(position.x * aRow.y, 1. - (aRow.x + .5 - position.y * .5) / ${rows}.);
          gl_Position = projectionMatrix * at; ${PLACE}
        }`,
      fragmentShader: 'uniform sampler2D uSheet; varying vec2 vUv; void main() { vec4 c = texture2D(uSheet, vUv); if (c.a < .01) discard; gl_FragColor = vec4(c.rgb * 1.7, c.a); }',
      ...over, blending: NormalBlending,
    }))
  }

  set tall(v: number) { this.mesh.material.uniforms.uTall!.value = v }
  place(i: number, { x, y, z }: Vector3) {
    const at = this.mesh.geometry.attributes.aAt as InstancedBufferAttribute
    at.setXYZ(i, x, y, z)
    at.needsUpdate = true
  }

  write(names: readonly { text: string; color: string }[]) {
    const key = names.map(({ text, color }) => text + color).join('|')
    if (key === this.written) return
    this.written = key
    const ink = this.sheet.getContext('2d')!, rows = this.mesh.geometry.attributes.aRow as InstancedBufferAttribute
    this.mesh.geometry.instanceCount = names.length
    this.mesh.visible = !!names.length
    if (!names.length) return
    ink.clearRect(0, 0, SHEET, this.sheet.height)
    ink.font = "500 38px 'Ysabeau Office Variable', sans-serif"
    ink.textBaseline = 'middle'
    ink.lineJoin = 'round'
    ink.lineWidth = 10
    ink.strokeStyle = 'rgb(2 7 15 / 0.92)'
    names.forEach(({ text, color }, i) => {
      const y = (i + 0.5) * LINE
      ink.strokeText(text, 6, y, SHEET - 12)
      ink.fillStyle = color
      ink.fillText(text, 6, y, SHEET - 12)
      rows.setXY(i, i, Math.min(1, (ink.measureText(text).width + 14) / SHEET))
    })
    rows.needsUpdate = this.texture.needsUpdate = true
    this.renderer.initTexture(this.texture)
  }
}

/** All the stars that the ship can jump to, hanging in front of the pilot. It turns and grows, and the pilot stays still. */
export class StarMapView {
  readonly root = new Group()
  private readonly cloud = new Group()
  // Shift the flat picture on a screen instead of stretching the cloud at the edge of a wide view, as the landing globe does.
  private readonly offset = new Vector2()
  private readonly bounds = { x: 0, y: 0, radius: 0.4 }
  private readonly shared = { uOffset: { value: this.offset }, uCentre: { value: new Vector3() }, uRange: { value: 24 } }
  private readonly disc: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly backing: Mesh<PlaneGeometry, ShaderMaterial>
  private readonly marks: Points<BufferGeometry, ShaderMaterial>
  private readonly lines: LineSegments<BufferGeometry, ShaderMaterial>
  private readonly tags: Names
  /** the name of what a hand or the mouse points at */
  private readonly tip: Names
  private stars?: Points<BufferGeometry, ShaderMaterial>
  /** where the pilot has been, and where the leads point */
  private readonly trail: Points<BufferGeometry, ShaderMaterial>
  private caption?: Board
  private map?: StarMap
  private screen = false
  private headset = false
  private yaw = 0.7
  private pitch = 0.42
  /** what is in sight, for pointing at, and which of them have a name beside them */
  private near: number[] = []
  private named: { star: number; text: string }[] = []
  private since = 1
  private pointed?: number
  private picked?: number

  constructor(private readonly renderer: WebGLRenderer, private readonly scale: IUniform<number>) {
    const { shared } = this
    this.backing = new Mesh(new PlaneGeometry(3, 3), paint({
      uniforms: { ...shared, uScreen: { value: 0 } },
      vertexShader: SHIFT + `varying vec2 p; uniform float uScreen;
        void main() { p = position.xy * (1. + 9. * uScreen); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0., 1.); ${PLACE} }`,
      fragmentShader: `varying vec2 p; uniform float uScreen;
        void main() {
          float d = length(p), edge = smoothstep(.006, .0, abs(d - 1.03));
          vec3 c = vec3(.002, .006, .014) + vec3(.02, .10, .19) * exp(-9. * abs(d - 1.03)) + vec3(.10, .34, .52) * edge;
          gl_FragColor = vec4(c, mix(.93 * smoothstep(1.34, 1.02, d), .88 + .09 * smoothstep(1.5, 1., d), uScreen));
        }`,
      ...over,
    }))
    this.disc = new Mesh(new PlaneGeometry(2, 2), paint({
      uniforms: { ...shared, uStep: { value: 10 }, uFlat: { value: new Vector2() } },
      vertexShader: SHIFT + `varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); ${PLACE} }`,
      fragmentShader: `varying vec2 p; uniform float uRange, uStep; uniform vec2 uFlat;
        void main() {
          float d = length(p);
          if (d > 1.) discard;
          float r = d * uRange / uStep, w = fwidth(r), line = 1. - smoothstep(.0, 1.6, abs(fract(r + .5) - .5) / w);
          vec2 a = abs(p) / fwidth(d);
          float cross = (1. - smoothstep(.0, 1.3, min(a.x, a.y))) * .35;
          vec3 c = vec3(.05, .17, .26) * (max(line * step(.5, r), cross) * .8 + .05) * (1. - .6 * d);
          // From further off the Milky Way itself comes into view. Its arms wind at thirteen degrees.
          float whole = smoothstep(1500., 9000., uRange);
          if (whole > 0.) {
            vec2 g = uFlat + p * uRange - vec2(26700., 0.);
            float far = length(g), turn = atan(g.y, g.x), arm = cos(4. * (turn - log(max(far, 900.) / 9000.) / .227) + 1.1);
            float fine = .5 + .5 * sin(turn * 9. + far * .0011) * sin(far * .0023 - turn * 5.);
            float stuff = exp(-far / 15000.) * smoothstep(54000., 38000., far);
            c += whole * (vec3(.20, .34, .62) * stuff * (.35 + .9 * smoothstep(-.2, .9, arm) * (.6 + .5 * fine)) + vec3(.95, .62, .32) * .8 * exp(-far * far / 3.2e7));
          }
          gl_FragColor = vec4(c, 1.);
        }`,
      ...additive, ...over, side: 2,
    }))
    const basis = new Matrix4().makeBasis(INWARD, ACROSS, GALAXY.pole)
    this.disc.quaternion.setFromRotationMatrix(basis)

    this.marks = new Points(new BufferGeometry(), paint({
      uniforms: { ...shared, uScale: scale, uTime: { value: 0 } },
      vertexShader: SHIFT + `attribute vec2 aKind; uniform float uScale; varying float vKind;
        void main() {
          vKind = aKind.x;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); ${PLACE}
          if (aKind.y < .5) gl_Position = vec4(2., 2., 2., 1.);
          gl_PointSize = (vKind > 2.5 ? 22. : 32.) * uScale;
        }`,
      fragmentShader: `uniform float uTime; varying float vKind;
        void main() {
          vec2 q = gl_PointCoord * 2. - 1.;
          float r = length(q), w = fwidth(r) * 1.3, a = atan(q.y, q.x);
          vec3 c;
          if (vKind < .5) c = vec3(1.5, 1.05, .35) * smoothstep(w, 0., abs(r - .62));                                     // the Sun
          else if (vKind < 1.5) { float s = abs(q.x) + abs(q.y); c = vec3(.15, 1.25, 1.1) * smoothstep(w * 1.6, 0., abs(s - .78)); } // the ship
          else if (vKind < 2.5) c = vec3(1.7, .95, .42) * smoothstep(w, 0., abs(r - .84)) * smoothstep(.1, .3, abs(sin(2. * a + uTime * .8)));
          else c = vec3(.8, 1.0, 1.1) * smoothstep(w, 0., abs(r - .78));
          gl_FragColor = vec4(c, 1.);
        }`,
      ...additive, ...over,
    }))
    this.marks.geometry.setAttribute('position', new BufferAttribute(new Float32Array(12), 3)).setAttribute('aKind', new BufferAttribute(new Float32Array([0, 0, 1, 0, 2, 0, 3, 0]), 2))
    this.lines = new LineSegments(new BufferGeometry(), paint({
      uniforms: shared,
      vertexShader: SHIFT + `attribute vec4 aTone; varying vec4 vTone; void main() { vTone = aTone; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); ${PLACE} }`,
      fragmentShader: 'varying vec4 vTone; void main() { gl_FragColor = vec4(vTone.rgb * step(.35, fract(vTone.a)), 1.); }',
      ...additive, ...over,
    }))
    this.lines.geometry.setAttribute('position', new BufferAttribute(new Float32Array(18), 3)).setAttribute('aTone', new BufferAttribute(new Float32Array(24), 4))

    this.trail = new Points(new BufferGeometry(), paint({
      uniforms: { ...shared, uScale: scale, uTime: this.marks.material.uniforms.uTime! },
      vertexShader: SHIFT + `attribute float aLead; uniform vec3 uCentre; uniform float uRange, uScale; varying float vLead;
        void main() {
          vec3 p = (position - uCentre) / uRange;
          vLead = aLead;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); ${PLACE}
          if (length(p) > 1.) gl_Position = vec4(2., 2., 2., 1.);
          gl_PointSize = (aLead > .5 ? 22. : 15.) * uScale;
        }`,
      fragmentShader: `uniform float uTime; varying float vLead;
        void main() {
          vec2 q = gl_PointCoord * 2. - 1.;
          float r = length(q), w = fwidth(r) * 1.4;
          vec3 c = vLead > .5 ? vec3(1.5, .55, 1.6) * smoothstep(w * 1.5, 0., abs(abs(q.x) + abs(q.y) - .62 - .12 * sin(uTime * 3.))) : vec3(.25, .85, .55) * smoothstep(w, 0., abs(r - .7));
          gl_FragColor = vec4(c, 1.);
        }`,
      ...additive, ...over,
    }))
    this.tags = new Names(renderer, LABELS, shared)
    this.tip = new Names(renderer, 1, shared)
    this.cloud.add(this.disc, this.lines, this.trail, this.marks, this.tags.mesh, this.tip.mesh)
    this.root.add(this.backing, this.cloud)
    this.root.visible = false
    this.trail.renderOrder = 48
    ;[this.backing, this.disc, this.lines, null, this.marks, this.tags.mesh, this.tip.mesh].forEach((part, i) => { if (part) part.renderOrder = 45 + i })
    this.root.traverse((o) => (o.frustumCulled = false))
  }

  /** The cloud fills this part of the page. */
  fit(frame: DOMRect) {
    const unit = 2 * Math.tan(34 * DEG2RAD) / innerHeight
    this.bounds.x = (frame.x + frame.width / 2 - innerWidth / 2) * unit
    this.bounds.y = (innerHeight / 2 - frame.y - frame.height / 2) * unit
    this.bounds.radius = Math.min(frame.width, frame.height) * 0.48 * unit
  }

  rotate(dx: number, dy: number) {
    this.yaw += dx
    this.pitch = clamp(this.pitch + dy, -Math.PI / 2, Math.PI / 2)
  }

  zoom(factor: number) { this.map?.zoom(factor) }

  /** The nearest star to where somebody points, in metres from the seat, or only the cloud to turn it by. */
  hit(at: Vector3, ahead: Vector3, touch?: Vector3) {
    const { map, root } = this
    if (!this.root.visible || !map) return null
    AHEAD.copy(ahead)
    if (this.screen) AHEAD.set(ahead.x + ahead.z * this.bounds.x, ahead.y + ahead.z * this.bounds.y, ahead.z).normalize()
    const turn = Q.copy(root.quaternion).multiply(this.cloud.quaternion).invert(), size = root.scale.x
    AHEAD.applyQuaternion(turn)
    const inside = !!touch && touch.distanceTo(root.position) < size * 1.02
    // A fingertip inside the cloud picks what it touches, and points like a hand outside when there is nothing.
    return (inside ? this.seek(map, turn, size, touch, true) : null) ?? this.seek(map, turn, size, at, false)
  }

  private seek(map: StarMap, turn: Quaternion, size: number, at: Vector3, direct: boolean) {
    const { root } = this, from = ORIGIN.subVectors(at, root.position).applyQuaternion(FLIP.copy(turn)).divideScalar(size)
    const { place } = map.stars, { centre, range } = map
    // Ten pixels on a screen, a good degree for a hand, and two centimetres for a fingertip.
    const reach = direct ? 0.02 / size : this.screen ? 0.02 : 0.024
    let star: number | undefined, least = 1, deep = 0
    const test = (i: number, x: number, y: number, z: number) => {
      const dx = (x - centre.x) / range - from.x, dy = (y - centre.y) / range - from.y, dz = (z - centre.z) / range - from.z
      const along = direct ? 1 : dx * AHEAD.x + dy * AHEAD.y + dz * AHEAD.z
      if (along <= 0) return
      const miss = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - (direct ? 0 : along * along))) / along / reach
      // Between two that are equally close, take the brighter.
      const score = miss + (i === SUN ? 0 : clamp(map.stars.absolute[i]!, -2, 14) * 0.015)
      if (miss < 1 && score < least) { least = score; star = i; deep = along }
    }
    for (const i of this.near) test(i, place[3 * i]!, place[3 * i + 1]!, place[3 * i + 2]!)
    if (centre.length() < range) test(SUN, 0, 0, 0)
    if (direct && star === undefined) return null
    // Two hands point at once in a headset. One that finds nothing leaves the other's star alone.
    if (star !== undefined || this.screen) this.pointed = star
    const point = new Vector3()
    if (star !== undefined) map.stars.at(star, point).sub(centre).divideScalar(range)
    else {
      const along = -from.dot(AHEAD), aside = Math.sqrt(Math.max(0, from.lengthSq() - along * along))
      if (along <= 0 || aside > 1) return null
      point.copy(from).addScaledVector(AHEAD, deep = along - Math.sqrt(1 - aside * aside))
    }
    point.applyQuaternion(FLIP.copy(turn).invert()).multiplyScalar(size).add(root.position)
    return { point, direct, range: direct ? 0 : deep * size, star }
  }

  /** Pick the star, and bring it to the middle the second time. */
  tap(ship: Ship, { star }: { star?: number }) {
    if (star === undefined || !ship.atlas) return
    if (ship.atlas.selected === star) ship.atlas.show(star)
    else ship.atlas.pick(star)
  }

  private load({ count, place, kelvin, absolute, hosts, seen }: StarCatalogue) {
    const look = new Float32Array(4 * count)
    for (let i = 0; i < count; i++) look.set([kelvin[i]! / 1000, absolute[i]!, hosts[i]!, seen[i]!], 4 * i)
    const g = new BufferGeometry().setAttribute('position', new BufferAttribute(place, 3)).setAttribute('aLook', new BufferAttribute(look, 4))
    this.stars = new Points(g, paint({
      uniforms: { ...this.shared, uScale: this.scale, uFilter: { value: 0 } },
      vertexShader: SHIFT + `attribute vec4 aLook; uniform vec3 uCentre; uniform float uRange, uScale, uFilter; varying vec3 vColor;
        vec3 shade(float t) {
          return t < 5.8 ? mix(vec3(1., .20, .05), vec3(1., .82, .50), smoothstep(2., 5.8, t)) : mix(vec3(1., .82, .50), vec3(.34, .58, 1.), smoothstep(5.8, 10.5, t));
        }
        void main() {
          vec3 p = (position - uCentre) / uRange;
          float r = length(p);
          bool hidden = r > 1. || uFilter > .5 && uFilter < 1.5 && aLook.z < .5 || uFilter > 1.5 && (uFilter > 2.5 || aLook.w >= 6.5);
          if (hidden) { gl_Position = vec4(2., 2., 2., 1.); gl_PointSize = 0.; return; }
          vec4 eye = modelViewMatrix * vec4(p, 1.);
          gl_Position = projectionMatrix * eye; ${PLACE}
          // Faint stars matter close by. In a wide view they only make a haze.
          float crowd = smoothstep(30., 700., uRange), haze = smoothstep(250., 4000., uRange), bright = clamp((15. - aLook.y) / 17., 0., 1.);
          float size = mix(6. + 11. * bright * bright, 2.4 + 5. * bright * bright, crowd);
          // Nearer ones stand out from those behind.
          float front = 1. + .45 * (eye.z - modelViewMatrix[3].z) / length(modelViewMatrix[0].xyz);
          gl_PointSize = max(2., size * uScale * (.75 + .35 * front));
          vColor = shade(aLook.x) * mix(.75 + 1.5 * bright, .08 + .85 * bright * bright, crowd) * mix(1., .13, haze) * front * smoothstep(1., .9, r);
        }`,
      fragmentShader: `varying vec3 vColor;
        void main() {
          float r = length(gl_PointCoord * 2. - 1.);
          if (r > 1.) discard;
          gl_FragColor = vec4(vColor * exp(-r * r * 5.) + dot(vColor, vec3(.34)) * exp(-r * r * 30.) * .7, 1.);
        }`,
      ...additive, ...over,
    }))
    this.stars.renderOrder = 48
    this.stars.frustumCulled = false
    blend(this.stars.material, this.headset)
    this.cloud.add(this.stars)
  }

  private follow({ stars, visited, leads }: StarMap) {
    const list = [...visited, ...leads], at = new Float32Array(3 * list.length)
    list.forEach((i, k) => at.set(stars.place.subarray(3 * i, 3 * i + 3), 3 * k))
    this.trail.geometry.dispose()
    this.trail.geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(at, 3)).setAttribute('aLead', new BufferAttribute(Float32Array.from(list, (_, k) => +(k >= visited.size)), 1))
    this.trail.visible = !!list.length
  }

  update(ship: Ship, vr: boolean, dt: number) {
    const map = ship.atlas
    this.root.visible = !!map
    if (!map) {
      this.map = undefined
      return
    }
    this.headset = vr
    if (map !== this.map) {
      if (!this.stars) this.load(map.stars)
      this.follow(map)
      this.map = map
      this.since = 1
      this.pointed = undefined
    }
    map.step(dt)
    // A mouse stays where it is between its moves, and a hand points anew every frame.
    if (map.selected !== this.picked) this.since = 1
    map.hovered = this.pointed
    this.picked = map.selected
    if (vr) this.pointed = undefined
    this.screen = !vr
    const { root, bounds, shared } = this, { centre, range, here, selected } = map
    if (vr) {
      this.offset.set(0, 0)
      root.position.set(0, 0.06, -0.78)
      root.scale.setScalar(0.31)
    } else {
      const f = Math.tan(34 * DEG2RAD)
      this.offset.set(bounds.x * innerHeight / innerWidth / f, bounds.y / f)
      root.position.set(0, 0, -0.68)
      root.scale.setScalar(bounds.radius * 0.68 / Math.hypot(1, bounds.radius))
    }
    root.quaternion.setFromUnitVectors(Z, V.copy(root.position).negate().normalize())
    // The disc of the Milky Way lies flat, and everything turns with it.
    this.cloud.quaternion.setFromAxisAngle(V.set(1, 0, 0), this.pitch).multiply(Q.setFromAxisAngle(UP, this.yaw)).multiply(Q.setFromUnitVectors(GALAXY.pole, UP))
    shared.uCentre.value.copy(centre)
    shared.uRange.value = range
    this.backing.material.uniforms.uScreen!.value = vr ? 0 : 1
    this.stars!.material.uniforms.uFilter!.value = map.filter === 'All stars' ? 0 : map.filter === 'With planets' ? 1 : map.filter === 'Naked eye' ? 2 : 3
    const disc = this.disc.material.uniforms, step = pace(range)
    disc.uStep!.value = step
    disc.uFlat!.value.set(centre.dot(INWARD), centre.dot(ACROSS))

    const spot = (i: number, out: Vector3) => map.stars.at(i, out).sub(centre).divideScalar(range)
    const marks = this.marks.geometry.attributes.position as BufferAttribute, kinds = this.marks.geometry.attributes.aKind as BufferAttribute
    ;[SUN, here, selected, map.hovered].forEach((star, i) => {
      const on = star !== undefined && spot(star, V).length() <= 1 && !(i === 0 && here === SUN) && !(i === 3 && star === selected)
      if (on) marks.setXYZ(i, V.x, V.y, V.z)
      kinds.setY(i, +on)
    })
    marks.needsUpdate = kinds.needsUpdate = true
    this.marks.material.uniforms.uTime!.value += dt
    this.draw(spot, map)

    this.since += dt
    if (this.since > 0.3) {
      this.since = 0
      this.survey(map)
    }
    this.named.forEach(({ star }, i) => this.tags.place(i, star < SUN ? V.copy(INWARD).multiplyScalar(step * (-1 - star) / range) : spot(star, V)))
    const { hovered } = map, tip = hovered !== undefined && hovered !== selected && spot(hovered, V).length() <= 1
    this.tip.write(tip ? [{ text: map.stars.name(hovered) + ' · ' + light(map.trip(hovered)), color: '#ffffff' }] : [])
    if (tip) this.tip.place(0, V)
    this.tags.tall = this.tip.tall = vr ? 0.0145 : 20 / innerHeight * Math.tan(34 * DEG2RAD)
    this.describe(map, vr)
  }

  /** The way there, and how far the two ends are from the disc. */
  private draw(spot: (i: number, out: Vector3) => Vector3, { here, selected }: StarMap) {
    const { position, aTone } = this.lines.geometry.attributes as Record<string, BufferAttribute>
    const line = (i: number, from: Vector3, to: Vector3, tone: readonly [number, number, number], dashes: number) => {
      // Keep to what is inside the sphere.
      const way = V.subVectors(to, from), a = way.lengthSq(), b = from.dot(way), c = from.lengthSq() - 1, root = Math.sqrt(Math.max(0, b * b - a * c))
      const start = a ? clamp((-b - root) / a, 0, 1) : 0, end = a ? clamp((-b + root) / a, 0, 1) : 0
      for (const [k, s] of [start, end].entries()) {
        W.copy(from).addScaledVector(way, s)
        position!.setXYZ(2 * i + k, W.x, W.y, W.z)
        aTone!.setXYZW(2 * i + k, ...tone, dashes ? s * dashes + 0.4 : 0.5)
      }
    }
    spot(here, A)
    spot(selected, B)
    line(0, A, B, [0.55, 0.33, 0.14], Math.min(60, A.distanceTo(B) * 26))
    line(1, B, V.copy(B).addScaledVector(GALAXY.pole, -B.dot(GALAXY.pole)).clone(), [0.34, 0.2, 0.09], 0)
    line(2, A, V.copy(A).addScaledVector(GALAXY.pole, -A.dot(GALAXY.pole)).clone(), [0.04, 0.24, 0.22], 0)
    position!.needsUpdate = aTone!.needsUpdate = true
  }

  /** Find what is in sight, and name the best known of it where there is room. */
  private survey(map: StarMap) {
    const { stars, centre, range, here, selected } = map, { place, absolute } = stars, limit = range * range, near: number[] = []
    const offers: { star: number; score: number }[] = [], had = new Set(this.named.map(({ star }) => star))
    for (let i = 0; i < stars.count; i++) {
      const dx = place[3 * i]! - centre.x, dy = place[3 * i + 1]! - centre.y, dz = place[3 * i + 2]! - centre.z, d = dx * dx + dy * dy + dz * dz
      if (d > limit || !map.shows(i)) continue
      near.push(i)
      if (i === selected || i === here || d > limit * 0.85) continue
      const score = stars.seen[i]! * 0.5 + stars.absolute[i]! * 0.25 + 5 * Math.sqrt(d) / range - (stars.hosts[i] ? 1.5 : 0) - (map.leads.has(i) ? 30 : map.visited.has(i) ? 3 : 0) + (/\d/.test(stars.names[i]!) ? 4 : 0) - (had.has(i) ? 1.5 : 0)
      if (offers.length < 60 || score < offers[59]!.score) {
        offers.push({ star: i, score })
        offers.sort((a, b) => a.score - b.score)
        if (offers.length > 60) offers.length = 60
      }
    }
    // Among so many that the faint ones run together, only the brighter ones can be pointed at.
    this.near = near.length > CROWD ? near.sort((a, b) => absolute[a]! - absolute[b]!).slice(0, CROWD) : near
    const chosen: { star: number; text: string }[] = [], boxes: { x: number; y: number; w: number }[] = []
    const row = this.screen ? 40 / innerHeight * Math.tan(34 * DEG2RAD) * 0.68 / this.root.scale.x : 0.075
    const offer = (star: number, text: string, must = false) => {
      if (chosen.length >= LABELS) return
      if (star < SUN) V.copy(INWARD).multiplyScalar(pace(range) * (-1 - star) / range)
      else stars.at(star, V).sub(centre).divideScalar(range)
      if (V.length() > 1) return
      V.applyQuaternion(this.cloud.quaternion)
      const box = { x: V.x, y: V.y, w: text.length * row * 0.36 }
      if (!must && boxes.some((o) => Math.abs(o.y - box.y) < row && box.x < o.x + o.w && o.x < box.x + box.w)) return
      boxes.push(box)
      chosen.push({ star, text })
    }
    offer(selected, stars.name(selected) + (selected === here ? '' : ' · ' + light(map.trip(selected))), true)
    if (here !== selected) offer(here, here === SUN ? 'You are here · the Sun' : 'You are here')
    if (here !== SUN && selected !== SUN) offer(SUN, 'The Sun')
    const step = pace(range)
    for (let k = 1; k * step < range * 0.97 && k < 4; k++) offer(SUN - k, (k * step).toLocaleString('en') + ' ly')
    for (const { star } of offers) offer(star, stars.name(star))
    this.named = chosen
    this.tags.write(chosen.map(({ star, text }) => ({ text, color: star < SUN ? '#5d93ad' : star === selected ? EMBER : star === here ? '#7ff5e0' : star === SUN ? '#ffdf9a' : '#c6d6e2' })))
  }

  /** In a headset the facts hang under the map. A page has room for them beside it. */
  private describe(map: StarMap, vr: boolean) {
    if (this.caption) this.caption.mesh.visible = vr
    if (!vr) return
    if (!this.caption) {
      this.caption = new Board(this.renderer, 1040, 194, 2.1)
      this.caption.mesh.position.set(0, -1.25, 0)
      this.caption.mesh.renderOrder = 51
      this.root.add(this.caption.mesh)
    }
    const { stars, selected, here } = map, board = this.caption
    const hands = this.renderer.xr.getSession()?.inputSources[0]?.hand
    const title = stars.name(selected) + (selected === here ? '   /   You are here' : '   /   ' + light(map.trip(selected)) + ' away')
    const info = ['Worlds: ' + (selected === SUN ? '8' : worldCount(stars.system(selected)).toLowerCase()), map.leads.has(selected) ? 'A lead points here' : map.visited.has(selected) ? 'You have been here' : light(map.range) + ' to the edge'].join('    ·    ')
    const hint = hands ? 'Pull to turn   ·   Pinch to pick   ·   Zoom on the left' : 'Trigger to pick   ·   Right stick turns   ·   Left stick zooms'
    board.write(title + info + hint, () => {
      board.line(title, 30, 42, 48, EMBER, 980)
      board.line(info, 30, 103, 42, INK, 980)
      board.line(hint, 30, 157, 36, SOFT, 980)
      board.ground()
    })
  }
}
