import { BoxGeometry, BufferAttribute, type BufferGeometry, CapsuleGeometry, CatmullRomCurve3, Color, CylinderGeometry, LatheGeometry, Matrix4, Quaternion, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { terrain } from '../sim/shore.ts'

const { cos, PI, sin } = Math
const ink = 0x131a20, steel = 0x59656c, pale = 0xc9c5b8, orange = 0xd2622a, rubber = 0x1b1c1e, brass = 0x9a6b38
const amber = 0xffa242, teal = 0x4fe0d0, warm = 0xffcf8a, red = 0xff3d1e

/** How the shader treats a part: painted, lit by itself, blinking, a headlamp, or painted and inside the cabin. */
const PAINT = 0, GLOW = 1, BLINK = 2, LENS = 3, INSIDE = 4

type Point = [x: number, y: number, z: number]
const up = new Vector3(0, 1, 0), along = new Matrix4(), lean = new Quaternion()

/** Collects parts into one draw. `coat` holds a colour and one of the kinds above. */
class Kit {
  private readonly parts: BufferGeometry[] = []
  private readonly pose = new Matrix4()

  /** Everything after this stands here, turned about the vertical. */
  stand(x: number, y: number, z: number, turn = 0) { this.pose.makeRotationY(turn).setPosition(x, y, z) }

  add(shape: BufferGeometry, tint: number, kind = PAINT) {
    const g = shape.index ? shape.toNonIndexed() : shape, c = new Color(tint), n = g.getAttribute('position').count, coat = new Float32Array(n * 4)
    for (let i = 0; i < n; i++) coat.set([c.r, c.g, c.b, kind], i * 4)
    g.deleteAttribute('uv')
    this.parts.push(g.applyMatrix4(this.pose).setAttribute('coat', new BufferAttribute(coat, 4)))
  }
  box(tint: number, [x, y, z]: Point, [w, h, d]: Point, kind = PAINT, roll = 0, pitch = 0) {
    this.add(new BoxGeometry(w, h, d).rotateZ(roll).rotateX(pitch).translate(x, y, z), tint, kind)
  }
  /** Upright and round, from its foot. */
  post(tint: number, [x, y, z]: Point, r: number, h: number, kind = PAINT, top = r, sides = 12) {
    this.add(new CylinderGeometry(top, r, h, sides).translate(x, y + h / 2, z), tint, kind)
  }
  rod(tint: number, a: Point, b: Point, r: number, kind = PAINT) {
    const from = new Vector3(...a), way = new Vector3(...b).sub(from), long = way.length()
    along.makeRotationFromQuaternion(lean.setFromUnitVectors(up, way.normalize())).setPosition(from)
    this.add(new CylinderGeometry(r, r, long, 7).translate(0, long / 2, 0).applyMatrix4(along), tint, kind)
  }
  ring(tint: number, [x, y, z]: Point, r: number, tube: number, kind = PAINT, stretch = 1, sides = 40) {
    this.add(new TorusGeometry(r, tube, 7, sides).rotateX(PI / 2).scale(1, 1, stretch).translate(x, y, z), tint, kind)
  }
  done() {
    const g = mergeGeometries(this.parts)
    for (const part of this.parts) part.dispose()
    return g
  }
}

/** The landing station: the arch the craft starts under, two huts, a pad and a long pier to the right of the course. */
export function station() {
  const kit = new Kit(), base = 1.75

  kit.stand(0, terrain(0, 9), 9)
  for (const s of [-1, 1]) {
    kit.box(ink, [s * 4.1, 0.12, 0], [1.5, 0.5, 3.4])
    for (const z of [-1, 1]) kit.rod(pale, [s * 4.3, 0.2, z * 1.3], [s * 3.7, 4.5, z * 0.35], 0.15)
    kit.box(orange, [s * 3.95, 2.5, 0], [0.5, 1.5, 0.95], PAINT, s * 0.13)
    kit.box(steel, [s * 3.6, 4.45, 0], [0.7, 0.5, 1.2])
    kit.box(amber, [s * 3.32, 2.6, -0.52], [0.09, 2.2, 0.05], GLOW, s * 0.13)
    kit.post(ink, [s * 2.2, 4.0, 0], 0.09, 0.6)
    kit.post(steel, [s * 2.2, 3.75, 0], 0.2, 0.3, PAINT, 0.13)
  }
  kit.box(pale, [0, 4.72, 0], [7.9, 0.42, 0.9])
  kit.box(ink, [0, 4.42, 0], [6.4, 0.2, 0.62])
  kit.box(warm, [0, 4.3, -0.18], [5.6, 0.05, 0.12], GLOW)
  kit.box(orange, [0, 4.72, -0.47], [2.4, 0.3, 0.05])
  kit.add(new CylinderGeometry(0.42, 0.42, 1.5, 16).rotateZ(PI / 2).translate(0, 5.25, 0), steel)

  /** A pressure hull on its side, on short legs. */
  const hut = (x: number, z: number, turn: number, r: number, long: number, tint: number) => {
    kit.stand(x, base, z, turn)
    const y = r + 0.55
    kit.add(new CapsuleGeometry(r, long, 7, 20).rotateX(PI / 2).translate(0, y, 0), pale)
    for (const t of [-0.5, -0.17, 0.17, 0.5]) kit.add(new TorusGeometry(r + 0.03, 0.09, 6, 28).translate(0, y, t * long), ink)
    kit.add(new CylinderGeometry(r + 0.035, r + 0.035, long * 0.12, 28, 1, true).rotateX(PI / 2).translate(0, y, long * 0.335), tint)
    for (const s of [-1, 1]) for (const t of [-0.36, 0, 0.36]) {
      kit.box(steel, [s * r * 0.62, 0.6, t * long], [0.22, 1.5, 0.3], PAINT, -s * 0.3)
      kit.box(ink, [s * r * 0.9, y + r * 0.43, t * long * 0.93], [0.1, 0.72, 1.5], PAINT, s * 0.45)
      kit.box(warm, [s * r * 0.918, y + r * 0.43, t * long * 0.93], [0.1, 0.5, 1.26], GLOW, s * 0.45)
    }
    return y
  }
  const top = hut(14, 22, -0.5, 1.9, 8.4, orange) + 1.9
  kit.post(steel, [0, top - 0.2, 2], 0.5, 0.5)
  kit.post(brass, [0, top, -2.2], 0.32, 1)
  const roof = hut(3, 33, PI / 2, 2, 9.4, brass) + 2
  kit.post(steel, [0, roof - 0.2, 2.6], 0.09, 6, PAINT, 0.05)
  kit.post(red, [0, roof + 5.8, 2.6], 0.12, 0.22, BLINK)
  kit.add(new SphereGeometry(1.5, 20, 6, 0, 2 * PI, 0, 1.05).scale(1, 0.55, 1).rotateX(PI + 0.9).translate(0, roof + 1.6, -1.8), pale)
  kit.rod(steel, [0, roof - 0.2, -1.8], [0, roof + 1, -1.8], 0.12)
  // the passage between them
  kit.stand(0, 0, 0)
  kit.rod(steel, [8.4, base + 1.7, 32], [12.2, base + 1.7, 26.6], 0.95)

  // A small ascent craft waits on the pad.
  kit.stand(-13, base, 20, -0.4)
  kit.add(new CylinderGeometry(5.6, 5.1, 0.32, 8).rotateY(PI / 8).translate(0, 1.18, 0), steel)
  kit.ring(amber, [0, 1.36, 0], 4.5, 0.04, GLOW)
  kit.ring(pale, [0, 1.35, 0], 3.1, 0.07)
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) / 8 * 2 * PI
    kit.rod(ink, [4.7 * cos(a), 1.1, 4.7 * sin(a)], [5.2 * cos(a), -0.3, 5.2 * sin(a)], 0.13)
    if (i % 2) kit.post(teal, [5.25 * cos(a), 1.33, 5.25 * sin(a)], 0.09, 0.18, GLOW)
  }
  kit.add(new LatheGeometry([[0, 5.5], [0.45, 5.2], [1.05, 4.2], [1.38, 3.1], [1.42, 2.5], [1.1, 2.2], [0.7, 2.1], [0.95, 1.7]].map(([x, y]) => new Vector2(x, y)).reverse(), 20), pale)
  kit.ring(orange, [0, 2.9, 0], 1.42, 0.07)
  kit.box(ink, [0, 4.1, 0.92], [0.72, 0.5, 0.34], PAINT, 0, -0.42)
  for (let i = 0; i < 4; i++) {
    const a = (i + 0.5) / 4 * 2 * PI
    kit.rod(steel, [1.2 * cos(a), 2.9, 1.2 * sin(a)], [2.5 * cos(a), 1.4, 2.5 * sin(a)], 0.08)
    kit.post(ink, [2.5 * cos(a), 1.34, 2.5 * sin(a)], 0.32, 0.09)
    kit.add(new SphereGeometry(0.46, 12, 8).translate(1.25 * cos(a + PI / 4), 2.4, 1.25 * sin(a + PI / 4)), brass)
  }

  pier(kit)
  kit.box(steel, [0, 1.02, 0], [2.7, 0.14, 33.4])
  for (const side of [-1, 1]) {
    kit.box(ink, [side * 1.38, 0.96, 0], [0.16, 0.34, 33.6])
    kit.box(teal, [side * 1.38, 1.15, 0], [0.05, 0.04, 33.2], GLOW)
  }
  for (let z = -16; z <= 16; z += 4) {
    kit.box(rubber, [0, 1.1, z + 2], [2.5, 0.025, 0.12])
    // The lake cuts the piles at its surface. What stands below it is in `piles`.
    for (const side of [-1, 1]) {
      const foot = Math.max(0, ground(side * 1.15, z) - 0.6)
      kit.post(ink, [side * 1.15, foot, z], 0.13, 1 - foot)
    }
    if (z % 8 || z < -8) continue
    kit.post(ink, [1.28, 1.05, z], 0.055, 2.5, PAINT, 0.04)
    kit.box(ink, [1.05, 3.55, z], [0.6, 0.07, 0.2])
    kit.box(warm, [0.98, 3.49, z], [0.42, 0.05, 0.14], GLOW)
  }
  for (const side of [-1, 1]) kit.rod(steel, [side * 0.7, 1, -15.6], [0, 4.6, -15.6], 0.07)
  kit.post(orange, [0, 4.4, -15.6], 0.3, 0.5)
  kit.post(amber, [0, 4.9, -15.6], 0.2, 0.42, BLINK)
  kit.post(ink, [0, 5.32, -15.6], 0.26, 0.1)
  kit.box(orange, [-0.6, 1.5, 12], [0.9, 0.8, 1.2])
  kit.box(pale, [0.5, 1.42, 13.4], [1, 0.66, 0.8])

  // Low lamps lead down the beach.
  for (const [i, z] of [3.4, -2.4, -8.2].entries()) for (const side of [-1, 1]) {
    const x = side * (3.7 + 0.5 * i)
    kit.stand(x, terrain(x, z), z)
    kit.post(ink, [0, -0.2, 0], 0.13, 0.62, PAINT, 0.09)
    kit.post(side < 0 ? teal : amber, [0, 0.42, 0], 0.085, 0.12, GLOW)
    kit.post(steel, [0, 0.54, 0], 0.12, 0.05)
  }
  return kit.done()
}

const pier = (kit: Kit) => kit.stand(14, 0, -14.5, -0.18)
/** The ground at a place given by how far it is across and along the pier. */
const ground = (x: number, z: number) => terrain(14 + x * cos(0.18) - z * sin(0.18), -14.5 + z * cos(0.18) + x * sin(0.18))

/** The pier below the surface, braced so closely that nothing the size of the craft gets through. */
export function piles() {
  const kit = new Kit()
  pier(kit)
  for (let z = -16; z < 4; z += 4) for (const side of [-1, 1]) {
    const x = side * 1.15, foot = ground(x, z) - 0.6, next = ground(x, z + 4)
    if (foot >= 0) continue
    kit.post(steel, [x, foot, z], 0.13, -foot)
    kit.post(brass, [x, foot, z], 0.3, 0.9)
    for (let y = -1.2; y > foot + 1; y -= 3.2) {
      kit.rod(steel, [x, y, z], [x, Math.max(y - 1.6, next), z + 4], 0.045)
      kit.rod(steel, [x, Math.max(y - 1.6, foot), z], [x, Math.min(-0.2, y), z + 4], 0.045)
      if (side < 0) kit.rod(steel, [-1.15, y, z], [1.15, y, z], 0.05)
    }
  }
  return kit.done()
}

/** Where the cabin's ribs run: from the sill to the hatch, bowed outwards. */
const rib = (a: number, t: number, r = 1): Vector3 => {
  const e = -0.5 + 1.62 * t, wide = 1.2 * cos(e * 0.93) * r
  return new Vector3(sin(a) * wide, 1.05 * sin(e) * r, -cos(a) * wide * 1.12)
}
const RIBS = [0.66, 1.72, 2.62].flatMap(a => [a, -a])

/** The submersible around the pilot's eyes, which are at the origin. Ahead is -z. The window goes nearly all the way round. */
export function cabin() {
  const kit = new Kit()
  kit.stand(0, 0, 0)
  for (const a of RIBS) {
    const wide = a < 2 && a > -2 ? 0.021 : 0.03
    kit.add(new TubeGeometry(new CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => rib(a, i / 8 * 0.83))), 22, wide, 7), steel, INSIDE)
    kit.add(new TubeGeometry(new CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => rib(a, i / 8 * 0.83, 0.975))), 22, wide * 0.45, 6), ink, INSIDE)
  }
  // hatch, sill and the tub below it
  const [hub, sill] = [rib(0, 0.83), rib(0, 0)]
  kit.ring(steel, [0, hub.y, 0], -hub.z / 1.12, 0.036, INSIDE, 1.12)
  kit.ring(brass, [0, hub.y - 0.036, 0], -hub.z / 1.12 - 0.02, 0.007, INSIDE, 1.12)
  const w = -sill.z / 1.12
  kit.ring(steel, [0, sill.y, 0], w, 0.042, INSIDE, 1.12, 64)
  kit.ring(teal, [0, sill.y - 0.052, 0], w - 0.045, 0.0035, GLOW, 1.12, 64)
  const tub = new LatheGeometry(([[0.01, -1.24], [0.62, -1.24], [0.8, -1.16], [0.93, -0.92], [0.9, -0.72], [0.985, -0.6], [w - 0.01, sill.y - 0.02]] as const).map(([x, y]) => new Vector2(x, y)), 56).scale(1, 1, 1.12)
  kit.add(tub, ink, INSIDE)
  // A low desk ahead, with a few quiet gauges, and a lever to each side.
  for (const a of [-0.36, 0, 0.36]) {
    kit.stand(0, 0, 0, a)
    kit.box(steel, [0, -0.66, -0.99], [0.3, 0.014, 0.17], INSIDE, 0, 0.55)
    kit.box(ink, [0, -0.652, -0.985], [0.27, 0.014, 0.135], INSIDE, 0, 0.55)
    for (let i = 0; i < 9; i++) kit.box(i % 4 === 2 ? amber : teal, [-0.1 + 0.025 * i, -0.645, -0.985], [0.005, 0.005, 0.018 + 0.05 * ((i * 5 + 2 + 3 * a) % 4) / 4], GLOW, 0, 0.55)
  }
  for (const s of [-1, 1]) {
    kit.stand(s * 0.58, -0.78, -0.32)
    kit.box(steel, [0, 0, 0], [0.14, 0.06, 0.5], INSIDE)
    kit.rod(steel, [0, 0.02, -0.16], [0, 0.17, -0.2], 0.014, INSIDE)
    kit.add(new SphereGeometry(0.031, 12, 8).translate(0, 0.18, -0.203), orange, INSIDE)
    kit.box(amber, [0, 0.032, 0.06], [0.07, 0.008, 0.012], GLOW)
  }

  // Outside: a short bow with the lamps, and a float with a track on either side.
  kit.stand(0, 0, 0)
  const deck = new BoxGeometry(1.5, 0.34, 1.75, 1, 1, 6).translate(0, -0.94, -2.12), at = deck.getAttribute('position')
  for (let i = 0; i < at.count; i++) {
    const t = Math.max(0, (-1.25 - at.getZ(i)) / 1.75)
    at.setXYZ(i, at.getX(i) * (1 - 0.42 * t * t), at.getY(i) - 0.2 * t * t, at.getZ(i))
  }
  deck.computeVertexNormals()
  kit.add(deck, pale)
  kit.box(orange, [0, -0.772, -1.75], [0.34, 0.012, 0.7])
  kit.ring(steel, [0, -0.88, -2.72], 0.13, 0.024)
  for (const s of [-1, 1]) {
    kit.rod(ink, [s * 0.5, -0.84, -2.02], [s * 0.7, -0.74, -2.08], 0.022)
    kit.add(new CylinderGeometry(0.075, 0.05, 0.15, 16).rotateX(-PI / 2).translate(s * 0.74, -0.72, -2.1), ink)
    kit.add(new TorusGeometry(0.076, 0.009, 6, 20).translate(s * 0.74, -0.72, -2.17), brass)
    kit.add(new CylinderGeometry(0.066, 0.066, 0.012, 16).rotateX(PI / 2).translate(s * 0.74, -0.72, -2.178), warm, LENS)
    kit.add(new CapsuleGeometry(0.3, 3.5, 6, 14).rotateX(PI / 2).scale(1, 0.92, 1).translate(s * 1.72, -1.3, -0.3), pale)
    kit.box(orange, [s * 1.72, -1.025, -0.6], [0.2, 0.012, 2.3])
    kit.add(new CapsuleGeometry(0.33, 2.9, 4, 14).rotateX(PI / 2).scale(0.72, 0.62, 1).translate(s * 1.72, -1.45, -0.2), rubber)
    for (const z of [-1.2, 0.9]) kit.rod(steel, [s * 0.9, -0.95, z], [s * 1.6, -1.15, z], 0.055)
    kit.box(s < 0 ? red : teal, [s * 1.72, -1.02, -1.92], [0.05, 0.05, 0.05], GLOW)
  }
  return kit.done()
}
