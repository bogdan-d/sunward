import { BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Euler, ExtrudeGeometry, IcosahedronGeometry, LatheGeometry, Matrix4, PlaneGeometry, Quaternion, Shape, SphereGeometry, TorusGeometry, Vector2, Vector3 } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import type { FieldSite } from '../sim/expeditions.ts'

/** How the shared shader treats a surface. Rock keeps brightness, openness to the sky and bedding in its colour. */
export const FINISH = { paint: 0, foil: 1, lamp: 2, rock: 3, dark: 4, cell: 5, metal: 6, glass: 7 } as const
type Coat = readonly [color: number, finish: number]
type Point = readonly [x: number, y: number, z: number]

const { paint, foil, metal } = FINISH
const pearl: Coat = [0xd8dbd6, paint], white: Coat = [0xeeeae0, paint], navy: Coat = [0x1c2f47, paint], graphite: Coat = [0x353b42, paint]
const saffron: Coat = [0xe39a1f, paint], rust: Coat = [0x8d4324, paint], rubber: Coat = [0x17191d, paint], cloth: Coat = [0xcfc8b8, paint]
const gold: Coat = [0xe2a23a, foil], amber: Coat = [0xb8651f, foil], silver: Coat = [0xc4c9cf, foil], inconel: Coat = [0x2a2826, foil]
const steel: Coat = [0x8e979f, metal], brass: Coat = [0xc08b45, metal], scorched: Coat = [0x3a332e, metal]
const cell: Coat = [0x17294f, FINISH.cell], glass: Coat = [0x0b1118, FINISH.glass], dark: Coat = [0, FINISH.dark]
const lamp: Coat = [0xffffff, FINISH.lamp]

/** Rigid pieces share the pose of the hardware. A pair of coordinates rests a piece on the ground there, and drape bends it to the ground. */
type Stand = 'rigid' | 'drape' | readonly [x: number, z: number]
/** Shapes are only made as they are packed, so that a large site does not hold up a frame. */
export interface Piece { readonly make: () => BufferGeometry; readonly stand: Stand; readonly color: Color; readonly finish: number }
export interface Print { readonly x: number; readonly z: number; readonly yaw: number; readonly kind: 'boot' | 'trench' }

const up = new Vector3(0, 1, 0), matrix = new Matrix4(), turn = new Quaternion(), one = new Vector3(1, 1, 1)
const from = new Vector3(), to = new Vector3(), mid = new Vector3()

function generator(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
}

function lattice(x: number, y: number, z: number) {
  let n = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  return ((n ^ (n >>> 15)) >>> 0) / 2147483648 - 1
}
const curve = (t: number) => t * t * (3 - 2 * t)
const mix = (a: number, b: number, t: number) => a + (b - a) * t
/** Smooth value noise from −1 to 1, only to shape rock. */
function lump(x: number, y: number, z: number) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), u = curve(x - i), v = curve(y - j), w = curve(z - k)
  const edge = (b: number, c: number) => mix(lattice(i, b, c), lattice(i + 1, b, c), u)
  return mix(mix(edge(j, k), edge(j + 1, k), v), mix(edge(j, k + 1), edge(j + 1, k + 1), v), w)
}

/** A workshop in metres: +X east, +Y up, +Z south, with the foot of the hardware at the origin. */
class Kit {
  readonly pieces: Piece[] = []
  readonly lamps: { at: Vector3; stand: Stand; strength: number }[] = []
  readonly prints: Print[] = []
  private stand: Stand = 'rigid'
  private frame = new Matrix4()

  add(make: () => BufferGeometry, [color, finish]: Coat) {
    const { frame, stand } = this
    this.pieces.push({ make: () => make().applyMatrix4(frame), stand, color: new Color(color), finish })
  }

  /** Draw in a frame of its own. */
  at([x, y, z]: Point, yaw: number, draw: () => void, pitch = 0, roll = 0) {
    const before = this.frame
    const local = new Matrix4().makeRotationFromEuler(new Euler(pitch, yaw, roll, 'YXZ'))
    this.frame = before.clone().multiply(local.setPosition(x, y, z))
    draw()
    this.frame = before
  }

  /** Stand something on the terrain, away from the hardware. */
  ground(x: number, z: number, yaw: number, draw: () => void) {
    this.stand = [x, z]
    this.at([x, 0, z], yaw, draw)
    this.stand = 'rigid'
  }

  drape(make: () => BufferGeometry, coat: Coat) {
    this.stand = 'drape'
    this.add(make, coat)
    this.stand = 'rigid'
  }

  box(c: Coat, x: number, y: number, z: number, w: number, h: number, d: number, yaw = 0, pitch = 0, roll = 0) {
    this.add(() => new BoxGeometry(w, h, d).rotateZ(roll).rotateX(pitch).rotateY(yaw).translate(x, y, z), c)
  }

  shell(c: Coat, x: number, y: number, z: number, w: number, h: number, d: number, r: number, pitch = 0) {
    this.add(() => new RoundedBoxGeometry(w, h, d, 1, r).rotateX(pitch).translate(x, y, z), c)
  }

  rod(c: Coat, r: number, a: Point, b: Point, sides = 6, tip = r) {
    this.add(() => {
      from.set(...a)
      mid.subVectors(to.set(...b), from)
      const length = mid.length()
      turn.setFromUnitVectors(up, mid.normalize())
      return new CylinderGeometry(tip, r, length, sides).applyMatrix4(matrix.compose(from.add(to).multiplyScalar(0.5), turn, one))
    }, c)
  }

  drum(c: Coat, r: number, y: number, h: number, x = 0, z = 0, sides = 20, top = r) {
    this.add(() => new CylinderGeometry(top, r, h, sides).translate(x, y + h / 2, z), c)
  }

  /** A turned part, listed as radius and height from the axis outwards. */
  lathe(c: Coat, profile: readonly (readonly [number, number])[], x = 0, y = 0, z = 0, sides = 20) {
    this.add(() => new LatheGeometry(profile.map(p => new Vector2(...p)), sides).translate(x, y, z), c)
  }

  ring(c: Coat, r: number, thick: number, [x, y, z]: Point, pitch = Math.PI / 2, sides = 24) {
    this.add(() => new TorusGeometry(r, thick, 5, sides).rotateX(pitch).translate(x, y, z), c)
  }

  light(x: number, y: number, z: number, strength = 1) {
    this.lamps.push({ at: new Vector3(x, y, z).applyMatrix4(this.frame), stand: this.stand, strength })
  }

  /** A marker lamp on a short stake. */
  stake(x: number, z: number, strength = 0) {
    this.ground(x, z, 0, () => {
      this.rod(steel, 0.022, [0, -0.3, 0], [0, 0.78, 0], 5)
      this.drum(navy, 0.062, 0.76, 0.05, 0, 0, 8)
      this.drum(lamp, 0.046, 0.81, 0.1, 0, 0, 8)
      this.drum(navy, 0.07, 0.91, 0.025, 0, 0, 8, 0.03)
      if (strength) this.light(0, 0.95, 0, strength)
    })
  }

  /** Boot prints between the given places. */
  walk(points: readonly (readonly [number, number])[], seed = 1) {
    const random = generator(seed)
    let side = 1
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1]!, [bx, bz] = points[i]!
      const length = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bx - ax, bz - az)
      for (let d = 0; d < length; d += 0.52 + random() * 0.22) {
        side = -side
        const off = side * (0.13 + random() * 0.07), t = d / length
        this.prints.push({
          kind: 'boot', yaw: yaw + side * 0.12 + (random() - 0.5) * 0.3,
          x: mix(ax, bx, t) + Math.cos(yaw) * off, z: mix(az, bz, t) - Math.sin(yaw) * off,
        })
      }
    }
  }

  /** Cut flat facets into a rounded stone. */
  boulder(x: number, z: number, size: number, seed: number, { flat = 0.75, sink = 0.3, bright = 1, beds = 0.2, detail = 1, open = 1 } = {}) {
    this.ground(x, z, 0, () => this.add(() => {
      const random = generator(seed * 7919 + 13)
      const round = new IcosahedronGeometry(1, detail)
      round.deleteAttribute('uv')
      round.deleteAttribute('normal')
      const g = mergeVertices(round), p = g.getAttribute('position') as BufferAttribute
      round.dispose()
      const cuts = Array.from({ length: 11 }, () => ({
        normal: new Vector3(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1).normalize(), depth: 0.52 + random() * 0.36,
      }))
      for (let i = 0; i < p.count; i++) {
        from.fromBufferAttribute(p, i)
        for (const { normal, depth } of cuts) from.addScaledVector(normal, -Math.max(0, from.dot(normal) - depth))
        p.setXYZ(i, from.x, from.y, from.z)
      }
      g.scale(size * (0.85 + random() * 0.5), size * flat, size * (0.85 + random() * 0.4)).rotateY(random() * 6.3).rotateX((random() - 0.5) * 0.5)
      g.computeVertexNormals()
      const tint = new Float32Array(p.count * 4), glow = bright * (0.82 + random() * 0.3)
      for (let i = 0; i < p.count; i++) tint.set([glow, open, beds, FINISH.rock], i * 4)
      return g.setAttribute('tint', new BufferAttribute(tint, 4)).translate(0, size * flat * (1 - sink) * 0.7, 0)
    }, dark))
  }

  /** Loose sand banked against something. */
  drift(x: number, z: number, w: number, h: number, d: number, yaw = 0) {
    this.drape(() => {
      const g = new PlaneGeometry(2, 2, 14, 14).rotateX(-Math.PI / 2), p = g.getAttribute('position'), tint = new Float32Array(p.count * 4)
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i), v = p.getZ(i), r = Math.min(1, Math.hypot(u, v)), wave = 1 + 0.35 * lump(u * 2 + x, 1, v * 2 + z)
        p.setY(i, (0.5 + 0.5 * Math.cos(r * Math.PI)) * h * wave - 0.05)
        tint.set([1, 1, 0, FINISH.rock], i * 4)
      }
      g.scale(w * 1.35, 1, d * 1.35).rotateY(yaw).translate(x, 0, z).computeVertexNormals()
      return g.setAttribute('tint', new BufferAttribute(tint, 4))
    }, dark)
  }
}

interface Outcrop {
  /** Half-width and height of the opening, and of the crag around it. */
  mouth: readonly [number, number]
  crest: readonly [number, number]
  /** Where the lip stands, how far the throat runs in, and how far the crag runs back. */
  lip: number
  throat: number
  back: number
  /** 0 for a broad vault, 1 for a pointed cleft. */
  cleft: number
  bend: number
  rough: number
  beds: number
  bright: number
  seed: number
}

/**
 * A crag with a hollow in it, as a single sheet: from the dark end of the throat out to the lip, up the face, over the crest
 * and down behind. The terrain is the floor.
 */
function outcrop(o: Outcrop) {
  const across = 54, deep = 9, face = 7, rear = 11, rows = deep + face + rear
  const position: number[] = [], tint: number[] = [], index: number[] = []
  const [mw, mh] = o.mouth, [cw, ch] = o.crest
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i <= across; i++) {
      const a = Math.PI * i / across, cos = -Math.cos(a), sin = Math.sin(a)
      // The opening is an arch or a cleft. The crag has steep flanks and a blunt top.
      const arch = mix(sin ** 0.62, 1 - Math.abs(cos) ** 1.5, o.cleft), crag = sin ** 0.7
      let x, y, z, open = 1, outside = 0
      if (j < deep) {
        const s = j / (deep - 1)
        const shut = j ? 1 : 0.02
        x = cos * mw * (0.55 + 0.45 * s) * shut + o.bend * (1 - s) ** 2
        y = arch * mh * (0.5 + 0.5 * s) * shut - 0.8 * (1 - arch) ** 6
        z = o.lip - o.throat * (1 - s) - (j ? 0 : 0.1)
        open = s ** 2.4
      } else if (j < deep + face) {
        const t = (j - deep + 1) / face
        x = cos * mix(mw, cw, t)
        y = mix(arch * mh, crag * ch, t ** 0.85) - 0.8 * (1 - crag) ** 6
        z = o.lip + 0.65 * Math.sin(t * 2.6) - 1.7 * t * t
        outside = t
      } else {
        const t = (j - deep - face + 1) / rear
        x = cos * cw * (1 + 0.16 * Math.sin(Math.PI * t)) * (1 - 0.42 * t ** 3)
        y = crag * ch * Math.max(0, Math.cos(t * Math.PI / 2)) ** 0.7 - 0.8 * (1 - crag) ** 6 - 1.3 * t * t
        z = o.lip - 1.5 - o.back * t
        outside = 1
      }
      const s = o.seed, big = lump(x * 0.31 + s, y * 0.31, z * 0.31), small = lump(x * 0.9, y * 0.9 + s, z * 0.9), chip = lump(x * 2.3, y * 2.3, z * 2.3 + s)
      // Harder beds stand proud of the softer rock between them.
      const bed = y * 0.92 + 0.5 * big, ledge = o.beds * (0.2 * Math.sin(bed * 6.283) + 0.09 * Math.sin(bed * 12.566 + 0.8)) * outside
      const push = o.rough * (big * 1.15 * outside + small * (0.24 + 0.32 * outside) + chip * 0.17) * (j ? 1 : 0) + ledge * 0.9
      const skirt = 0.24 * (1 - crag) ** 3 * outside
      x += cos * (push + skirt * cw)
      y += Math.max(0, sin) * push * (outside < 1 ? 0.55 : 0.9)
      if (j >= deep) z += (j < deep + face ? 1 : -(j - deep - face) / rear) * (push + ledge + skirt * 3)
      position.push(x, y, z)
      tint.push(o.bright * (1 + 0.18 * small), open, o.beds, FINISH.rock)
      if (j && i) {
        const d = j * (across + 1) + i, c = d - 1, b = d - across - 1
        index.push(b - 1, c, b, b, c, d)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setAttribute('tint', new BufferAttribute(new Float32Array(tint), 4))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

function octagon(half: number, corner: number, depth: number) {
  const s = new Shape(), c = half - corner
  const points = [[c, half], [half, c], [half, -c], [c, -half], [-c, -half], [-half, -c], [-half, c], [-c, half]] as const
  points.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y))
  return { points, solid: new ExtrudeGeometry(s, { depth, bevelEnabled: false }).rotateX(-Math.PI / 2) }
}

function flag(kit: Kit, x: number, z: number, yaw: number, state: 'flying' | 'hanging' | 'fallen') {
  kit.ground(x, z, yaw, () => {
    const fly = state === 'hanging' ? 0.34 : 1.35
    const sheet = new PlaneGeometry(fly, 0.85, 14, 5), p = sheet.getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / fly + 0.5
      p.setZ(i, 0.05 * Math.sin(u * 15) * (state === 'hanging' ? 1.4 : 0.35) + 0.025 * Math.sin(u * 31 + p.getY(i) * 5))
    }
    sheet.computeVertexNormals()
    kit.at([0, state === 'fallen' ? 0.06 : 0, 0], 0, () => {
      kit.rod(steel, 0.016, [0, -0.2, 0], [0, 2.15, 0], 6)
      if (state !== 'hanging') kit.rod(steel, 0.01, [0, 2.12, 0], [1.4, 2.12, 0], 5)
      kit.add(() => sheet.translate(fly / 2 + 0.02, 1.68, 0), cloth)
    }, state === 'fallen' ? 1.53 : 0)
  })
}

function tripod(kit: Kit, height: number, spread: number) {
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094 + 0.4
    kit.rod(steel, 0.014, [Math.cos(a) * spread, -0.05, Math.sin(a) * spread], [0, height, 0], 5)
  }
}

/** The laser reflector is still in use, so keep its face clean and tilted to the Earth. */
function reflector(kit: Kit, x: number, z: number, columns: number, yaw: number) {
  kit.ground(x, z, yaw, () => {
    const w = columns * 0.115
    kit.box(steel, 0, 0.07, 0, w + 0.05, 0.05, 0.56)
    for (const s of [-1, 1]) kit.rod(steel, 0.012, [s * w * 0.42, 0.08, -0.24], [s * w * 0.42, 0.34, -0.17], 5)
    kit.at([0, 0.24, 0], 0, () => {
      kit.box(pearl, 0, 0, 0, w, 0.07, 0.5)
      for (let i = 0; i < columns; i++) for (let j = 0; j < 4; j++) kit.add(() => new CylinderGeometry(0.043, 0.043, 0.016, 6).translate((i - (columns - 1) / 2) * 0.115, 0.042, (j - 1.5) * 0.12), glass)
    }, 0.5)
  })
}

/** Central station, nuclear generator and one experiment on their ribbon cables. */
function alsep(kit: Kit, x: number, z: number) {
  kit.ground(x, z, 0.3, () => {
    kit.box(gold, 0, 0.2, 0, 0.62, 0.3, 0.55)
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.rod(steel, 0.01, [sx * 0.3, 0.3, sz * 0.27], [sx * 0.3, 0.72, sz * 0.27], 4)
    kit.box(silver, 0, 0.74, 0, 0.7, 0.035, 0.62)
    kit.rod(steel, 0.014, [0.2, 0.75, 0.1], [0.24, 1.35, 0.15], 5)
    kit.drum(white, 0.024, 1.35, 0.55, 0.24, 0.15, 8)
  })
  kit.ground(x + 1.9, z + 0.7, 0, () => {
    kit.drum(graphite, 0.19, 0.08, 0.46, 0, 0, 12)
    for (let i = 0; i < 8; i++) kit.box(steel, Math.cos(i * 0.785) * 0.27, 0.31, Math.sin(i * 0.785) * 0.27, 0.17, 0.44, 0.012, -i * 0.785)
    kit.box(pearl, 0, 0.03, 0, 0.6, 0.05, 0.6)
  })
  kit.ground(x - 1.7, z + 0.9, 0.7, () => {
    kit.drum(silver, 0.46, 0.0, 0.035, 0, 0, 16)
    kit.drum(gold, 0.14, 0.03, 0.24, 0, 0, 12, 0.11)
  })
  for (const [dx, dz] of [[1.9, 0.7], [-1.7, 0.9]] as const) {
    kit.drape(() => new BoxGeometry(Math.hypot(dx, dz), 0.012, 0.05, 6).rotateY(-Math.atan2(dz, dx)).translate(x + dx / 2, 0.018, z + dz / 2), brass)
  }
}

/** The folding electric rover left behind by Apollo 15, with its wire wheels and umbrella dish. */
function moonRover(kit: Kit, x: number, z: number, yaw: number) {
  kit.ground(x, z, yaw, () => {
    kit.box(graphite, 0, 0.48, 0, 1.05, 0.07, 2.9)
    kit.box(silver, 0, 0.56, -1.15, 0.95, 0.17, 0.62)
    kit.box(gold, 0, 0.62, 1.12, 1.02, 0.32, 0.52)
    kit.box(pearl, 0, 0.98, 1.27, 0.95, 0.62, 0.06)
    for (const s of [-1, 1]) {
      kit.box(cloth, s * 0.28, 0.78, 0.36, 0.44, 0.05, 0.44)
      kit.box(cloth, s * 0.28, 1.05, 0.6, 0.44, 0.52, 0.04, 0, 0.2)
      kit.box(steel, s * 0.28, 0.61, 0.36, 0.36, 0.28, 0.32)
      for (const wz of [-1.14, 1.14]) {
        kit.add(() => new TorusGeometry(0.34, 0.065, 6, 20).rotateY(Math.PI / 2).translate(s * 0.92, 0.4, wz), steel)
        kit.add(() => new CylinderGeometry(0.29, 0.29, 0.035, 14).rotateZ(Math.PI / 2).translate(s * 0.92, 0.4, wz), graphite)
        kit.add(() => new CylinderGeometry(0.09, 0.09, 0.24, 8).rotateZ(Math.PI / 2).translate(s * 0.86, 0.4, wz), steel)
        kit.rod(steel, 0.026, [s * 0.45, 0.47, wz], [s * 0.86, 0.4, wz], 5)
        kit.add(() => new CylinderGeometry(0.5, 0.5, 0.21, 9, 1, true, Math.PI / 2 - 0.95, 1.9).rotateZ(Math.PI / 2).translate(s * 0.92, 0.4, wz), rust)
      }
    }
    kit.box(graphite, 0, 0.95, -0.42, 0.24, 0.3, 0.11, 0, -0.3)
    kit.rod(steel, 0.016, [0, 0.55, -0.4], [0, 0.95, -0.42], 5)
    kit.box(gold, 0.36, 0.8, -1.35, 0.2, 0.2, 0.24)
    kit.rod(steel, 0.017, [-0.3, 0.6, -1.35], [-0.3, 1.95, -1.35], 6)
    kit.at([-0.3, 2.05, -1.35], 0.5, () => {
      kit.lathe(brass, [[0.02, 0], [0.26, 0.05], [0.48, 0.2]], 0, 0, 0, 14)
      kit.rod(steel, 0.01, [0, 0, 0], [0, 0.38, 0], 5)
    }, 0.65)
  })
}

/** Descent stage of the lunar module, as it was left after launch. The ladder faces south. */
function lander(kit: Kit, key: string) {
  const random = generator(key.length * 97 + key.charCodeAt(key.length - 1))
  const low = 1.5, high = 3.08, half = 2.08
  const { points, solid } = octagon(half, 1.02, high - low)
  kit.add(() => solid.translate(0, low, 0), inconel)
  kit.add(() => octagon(half + 0.06, 1.02, 0.07).solid.translate(0, high, 0), scorched)
  kit.add(() => octagon(half + 0.09, 1.04, 0.06).solid.translate(0, low - 0.03, 0), silver)
  const wraps = [gold, gold, amber, gold, inconel, amber, gold, silver] as const
  points.forEach(([x, y], i) => {
    const [u, v] = points[(i + 1) % 8]!
    const ax = x, az = -y, dx = u - x, dz = y - v, length = Math.hypot(dx, dz)
    const yaw = Math.atan2(-dz, dx), nx = -dz / length, nz = dx / length, columns = 3
    const outward = Math.sign(nx * (ax + dx / 2) + nz * (az + dz / 2))
    const cx = ax + dx / 2, cz = az + dz / 2
    // The south-east bay held the experiments. Its cover still hangs open.
    const bay = cx > 1 && cz > 1
    for (let a = 0; a < columns; a++) for (let b = 0; b < 2; b++) {
      if (bay && a !== (dx > 0 ? 2 : 0)) continue
      const t = (a + 0.5) / columns, off = outward * (0.035 + random() * 0.03)
      const quilt = b && !(i & 1) && a === 1 ? inconel : wraps[Math.floor(random() * wraps.length)]!
      kit.box(quilt, ax + dx * t + nx * off, low + 0.4 + b * 0.77, az + dz * t + nz * off, length / columns * 0.985, 0.76, 0.05, yaw, (random() - 0.5) * 0.05, (random() - 0.5) * 0.018)
    }
    kit.box(steel, ax + nx * outward * 0.05, low + 0.79, az + nz * outward * 0.05, 0.055, 1.57, 0.055, yaw)
  })
  kit.at([half - 0.51, low, half - 0.51], Math.PI / 4, () => {
    kit.box(dark, -0.12, 0.8, 0.02, 0.98, 1.42, 0.1)
    kit.box(silver, -0.12, 0.62, 0.17, 0.94, 0.03, 0.32)
    kit.box(silver, -0.12, 0.09, 0.17, 0.98, 0.03, 0.34)
    kit.box(pearl, -0.36, 0.83, 0.17, 0.32, 0.36, 0.27)
    kit.box(gold, 0.09, 0.79, 0.17, 0.36, 0.28, 0.26)
    kit.drum(graphite, 0.13, 0.11, 0.4, -0.38, 0.17, 12)
    kit.box(steel, 0.05, 0.27, 0.17, 0.4, 0.3, 0.24)
    kit.box(gold, -0.12, 1.5, 0.42, 0.98, 0.04, 0.8, 0, -0.24)
    for (const s of [-1, 1]) kit.rod(steel, 0.012, [-0.12 + s * 0.44, 0.75, 0.06], [-0.12 + s * 0.44, 1.6, 0.76], 5)
  })
  // The other front bay lowered a work table with the television camera.
  kit.at([-half + 0.51, low, half - 0.51], -Math.PI / 4, () => {
    kit.box(silver, 0, 0.16, 0.42, 1.0, 0.07, 0.76, 0, 0.13)
    kit.box(gold, -0.2, 0.32, 0.4, 0.38, 0.26, 0.36, 0, 0.13)
    kit.box(cloth, 0.27, 0.25, 0.42, 0.28, 0.13, 0.4, 0, 0.13)
    for (const s of [-1, 1]) kit.rod(steel, 0.011, [s * 0.47, 0.13, 0.74], [s * 0.47, 0.95, 0.05], 5)
  })
  // The upper stage left through here: blast marks, separated fittings, cut umbilicals and torn blanket.
  kit.drum(graphite, 1.02, high + 0.05, 0.05, 0, 0, 24)
  kit.drum(scorched, 0.58, high + 0.08, 0.05, 0, 0, 20)
  kit.ring(steel, 1.02, 0.03, [0, high + 0.1, 0])
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2, x = Math.cos(a) * 1.42, z = Math.sin(a) * 1.42
    kit.drum(steel, 0.11, high + 0.05, 0.13, x, z, 10, 0.07)
    kit.drum(brass, 0.04, high + 0.17, 0.06, x, z, 8)
    kit.at([Math.cos(a + 0.785) * 1.36, high + 0.09, Math.sin(a + 0.785) * 1.36], -a - 0.785, () => {
      kit.add(() => new SphereGeometry(0.44, 16, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.28, 1), inconel)
      kit.box(amber, 0.5, 0.02, 0.4, 0.3, 0.012, 0.34, random(), 0.5, 0.35)
    })
  }
  for (let i = 0; i < 5; i++) kit.rod(rubber, 0.018, [0.72 + i * 0.05, high + 0.1, -0.5 + i * 0.06], [0.76 + i * 0.09, high + 0.3 + random() * 0.18, -0.6 + i * 0.1], 5)
  kit.lathe(scorched, [[0.2, 1.68], [0.2, 1.5], [0.36, 1.2], [0.54, 0.85], [0.68, 0.5], [0.71, 0.5], [0.57, 0.87], [0.39, 1.24], [0.24, 1.52]], 0, 0, 0, 28)
  kit.ring(steel, 0.7, 0.018, [0, 0.5, 0], Math.PI / 2, 28)
  for (const y of [0.9, 1.22]) kit.ring(scorched, y > 1 ? 0.39 : 0.56, 0.014, [0, y, 0], Math.PI / 2, 28)

  for (let i = 0; i < 4; i++) kit.at([0, 0, 0], i * Math.PI / 2, () => {
    kit.rod(gold, 0.105, [0, 2.95, 2.34], [0, 1.56, 3.38], 10)
    kit.rod(silver, 0.07, [0, 1.6, 3.35], [0, 0.24, 4.37], 10)
    kit.add(() => new TorusGeometry(0.1, 0.028, 5, 12).rotateX(Math.PI / 2 - 0.64).translate(0, 1.56, 3.38), steel)
    for (const s of [-1, 1]) {
      kit.rod(gold, 0.052, [s * 0.98, 1.6, 2.08], [0, 1.34, 3.54], 7)
      kit.rod(amber, 0.04, [s * 0.92, 3.02, 2.06], [0, 2.95, 2.4], 6)
      kit.rod(silver, 0.026, [s * 0.5, 2.98, 2.1], [0, 1.98, 3.06], 5)
      kit.rod(steel, 0.022, [s * 0.98, 1.6, 2.08], [s * 0.5, 2.98, 2.1], 5)
    }
    kit.lathe(gold, [[0, 0], [0.27, 0.01], [0.44, 0.1], [0.475, 0.19], [0.455, 0.2], [0.41, 0.13], [0.25, 0.07], [0, 0.07]], 0, -0.04, 4.4, 24)
    kit.drum(steel, 0.12, 0.02, 0.2, 0, 4.4, 10, 0.07)
    if (i) {
      kit.rod(steel, 0.011, [0.06, 0.08, 4.84], [0.13, 0.05, 5.35], 5)
      kit.rod(steel, 0.011, [0.13, 0.05, 5.35], [0.5, 0.02, 5.9], 5)
      return
    }
    // The ladder and porch stay with this half of the ship.
    const along = (t: number) => [mix(3.1, 0.98, t), mix(2.42, 3.98, t)] as const
    for (const s of [-1, 1]) {
      const [y0, z0] = along(0), [y1, z1] = along(1)
      kit.rod(steel, 0.021, [s * 0.21, y0, z0 + 0.19], [s * 0.21, y1, z1 + 0.19], 6)
      kit.rod(steel, 0.014, [s * 0.37, high + 0.12, 2.0], [s * 0.37, high + 0.62, 2.35], 5)
      kit.rod(steel, 0.014, [s * 0.37, high + 0.62, 2.35], [s * 0.37, high + 0.1, 2.92], 5)
    }
    for (let r = 0; r < 9; r++) {
      const [y, z] = along(r / 8)
      kit.rod(steel, 0.018, [-0.21, y, z + 0.19], [0.21, y, z + 0.19], 5)
    }
    const [y, z] = along(0.44)
    kit.box([0xdfe3e6, metal], 0, y, z + 0.215, 0.25, 0.2, 0.012, 0, -0.93)
    kit.box(silver, 0, high + 0.06, 2.45, 0.78, 0.045, 0.98)
    for (let i = 0; i < 7; i++) kit.box(graphite, 0, high + 0.088, 2.05 + i * 0.13, 0.7, 0.012, 0.026)
  })
  // Today's survey markers are the only lamps at the historic sites.
  kit.stake(-2.9, 6.6, 0.45)

  const step: [number, number] = [0.25, 5.1]
  if (key === 'apollo11') {
    reflector(kit, 7.6, 4.3, 5, 0.5)
    kit.ground(8.4, 7.1, 0.2, () => {
      kit.box(steel, 0, 0.08, 0, 0.7, 0.07, 0.6)
      kit.drum(gold, 0.17, 0.1, 0.33, 0, 0, 14, 0.14)
      for (const s of [-1, 1]) kit.box(cell, s * 0.42, 0.39, 0, 0.6, 0.025, 0.72, 0, 0, s * -0.72)
      kit.rod(steel, 0.012, [0, 0.43, -0.16], [0, 1.0, -0.2], 5)
      kit.drum(white, 0.03, 0.98, 0.22, 0, -0.2, 8)
    })
    kit.ground(-8.2, 7.6, 0.8, () => {
      tripod(kit, 1.25, 0.42)
      kit.box(white, 0, 1.36, 0, 0.17, 0.2, 0.33)
      kit.add(() => new CylinderGeometry(0.045, 0.055, 0.14, 10).rotateX(Math.PI / 2).translate(0, 1.36, -0.22), graphite)
    })
    flag(kit, -5.9, 6.3, 0.5, 'fallen')
    kit.walk([step, [2.6, 6.3], [6.7, 4.9], [7.7, 6.6]], 3)
    kit.walk([step, [-2.2, 7.1], [-5.4, 6.9], [-7.6, 7.8]], 4)
    kit.walk([[1.2, 6.2], [0.4, 8.6], [-3.1, 9.4], [-7.6, 8.4]], 5)
  } else if (key === 'apollo12') {
    alsep(kit, 7.4, 6.6)
    kit.ground(-7.4, 5.2, 0.5, () => {
      tripod(kit, 1.5, 0.75)
      kit.at([0, 1.62, 0], 0, () => {
        const dish: [number, number][] = [[0.05, 0], [0.5, 0.05], [1.0, 0.24], [1.45, 0.55]]
        kit.lathe(brass, dish, 0, 0, 0, 18)
        for (let i = 0; i < 9; i++) kit.at([0, 0, 0], i * 0.698, () => {
          for (let j = 1; j < dish.length; j++) kit.rod(steel, 0.01, [0, dish[j - 1]![1] - 0.012, dish[j - 1]![0]], [0, dish[j]![1] - 0.012, dish[j]![0]], 4)
        })
        kit.rod(steel, 0.02, [0, 0, 0], [0, 0.95, 0], 6)
        kit.drum(white, 0.09, 0.9, 0.16, 0, 0, 10, 0.05)
      }, 0.42)
    })
    flag(kit, -4.7, 7.5, 0.3, 'hanging')
    kit.walk([step, [2.7, 6.7], [6.2, 7.4], [7.1, 7.6]], 7)
    kit.walk([step, [-2.4, 6.9], [-6.2, 6.1]], 8)
    // The bearing from here to the older lander is south-east.
    kit.walk([[1.1, 5.9], [2.8, 9.2], [6.0, 12.6]], 9)
  } else {
    alsep(kit, -7.6, 5.4)
    reflector(kit, -6.1, 8.6, 9, -0.35)
    moonRover(kit, 7.7, 5.7, -0.75)
    flag(kit, 4.1, 8.2, -0.4, 'flying')
    kit.walk([step, [2.6, 6.4], [6.4, 6.5]], 11)
    kit.walk([step, [-2.4, 7.0], [-5.9, 6.4], [-6.2, 7.9]], 12)
    kit.walk([[2.2, 6.4], [3.7, 7.8]], 13)
  }
}

/** Surveyor 3: a tubular tripod with a mast. The camera is missing because the Apollo 12 crew cut it off. */
function surveyor(kit: Kit) {
  const spoke = (a: number, r: number, y: number): Point => [Math.sin(a) * r, y, Math.cos(a) * r]
  const legs = [0.62, 0.62 + 2.094, 0.62 + 4.189]
  legs.forEach((a, i) => {
    const next = legs[(i + 1) % 3]!, foot = spoke(a, 1.88, 0.2)
    kit.rod(white, 0.034, spoke(a, 0.95, 0.72), spoke(next, 0.95, 0.72), 7)
    kit.rod(white, 0.034, spoke(a, 0.72, 1.3), spoke(next, 0.72, 1.3), 7)
    kit.rod(white, 0.03, spoke(a, 0.95, 0.72), spoke(a, 0.72, 1.3), 7)
    kit.rod(white, 0.022, spoke(a, 0.95, 0.72), spoke(next, 0.72, 1.3), 6)
    kit.rod(white, 0.024, spoke(a, 0.72, 1.3), [0, 1.82, 0], 6)
    kit.rod(steel, 0.043, spoke(a, 0.95, 0.78), foot, 8)
    kit.rod(white, 0.026, spoke(a, 0.74, 1.28), spoke(a, 1.55, 0.42), 7)
    kit.lathe(silver, [[0, 0], [0.13, 0.0], [0.2, 0.09], [0.15, 0.13], [0, 0.13]], foot[0], -0.03, foot[2], 14)
    kit.drum(graphite, 0.08, 0.08, 0.13, foot[0], foot[2], 10, 0.05)
    // Crushable block, vernier engine and its tank.
    const b = spoke(a, 0.9, 0.4)
    kit.drum(silver, 0.1, 0.44, 0.17, b[0], b[2], 10)
    const e = spoke(a + 1.047, 0.62, 0.4)
    kit.lathe(scorched, [[0.04, 0.24], [0.06, 0.16], [0.13, 0], [0.12, 0]], e[0], 0.36, e[2], 12)
    const t = spoke(a + 0.6, 0.66, 0.92)
    kit.add(() => new SphereGeometry(0.16, 14, 8).translate(t[0], t[1], t[2]), i ? silver : gold)
  })
  for (const s of [-1, 1]) kit.at([s * 0.42, 1.04, -0.12], s * 0.35, () => {
    kit.shell(white, 0, 0, 0, 0.4, 0.5, 0.52, 0.03)
    kit.box(silver, 0, 0.27, 0, 0.42, 0.03, 0.54)
    for (let i = 0; i < 5; i++) kit.box(graphite, s * 0.205, 0, -0.18 + i * 0.09, 0.012, 0.36, 0.022)
  })
  kit.add(() => new SphereGeometry(0.19, 14, 9).translate(0.05, 0.92, 0.42), gold)
  kit.rod(white, 0.04, [0, 0.9, 0], [0, 3.05, 0], 9)
  // Solar panel and flat antenna, still at different angles on the mast.
  kit.at([0.18, 3.02, 0], 0.5, () => {
    kit.box(steel, 0.02, 0, -0.03, 1.12, 0.92, 0.03)
    kit.box(cell, 0.02, 0, 0, 1.08, 0.88, 0.03)
    kit.rod(steel, 0.02, [-0.5, 0, -0.05], [0.5, 0, -0.05], 5)
  }, -0.62)
  kit.at([-0.32, 2.62, 0.16], -0.3, () => {
    kit.box(pearl, 0, 0, 0, 0.92, 0.92, 0.05)
    for (let i = 0; i < 5; i++) kit.box(graphite, 0, -0.34 + i * 0.17, 0.028, 0.86, 0.02, 0.008)
  }, -0.34, 0.22)
  for (const s of [-1, 1]) {
    const tip: Point = [s * 1.62, 1.92, -0.8]
    kit.rod(white, 0.016, [s * 0.55, 1.28, -0.4], tip, 5)
    kit.add(() => new CylinderGeometry(0.02, 0.1, 0.22, 10).translate(...tip), white)
  }
  // Camera mount, with cut tubes.
  kit.box(steel, -0.45, 1.36, 0.56, 0.24, 0.035, 0.24, 0.4)
  for (let i = 0; i < 3; i++) kit.rod(i ? steel : white, 0.013, [-0.52 + i * 0.07, 1.36, 0.6], [-0.53 + i * 0.08, 1.49 + i * 0.035, 0.63], 5)
  // Soil scoop and its trenches.
  const elbow: Point = [0.3, 1.02, 1.32], wrist: Point = [0.46, 0.17, 1.95]
  for (const s of [-1, 1]) {
    kit.rod(steel, 0.014, [0.12 + s * 0.06, 0.9, 0.72], [elbow[0] + s * 0.05, elbow[1], elbow[2]], 5)
    kit.rod(steel, 0.014, [elbow[0] + s * 0.05, elbow[1], elbow[2]], [wrist[0] + s * 0.03, wrist[1], wrist[2]], 5)
  }
  kit.rod(steel, 0.018, [elbow[0] - 0.09, elbow[1], elbow[2]], [elbow[0] + 0.09, elbow[1], elbow[2]], 6)
  kit.box([0x4a78a8, paint], wrist[0] + 0.02, 0.13, wrist[2] + 0.06, 0.09, 0.09, 0.2, 0.25, 0.3)
  for (let i = 0; i < 4; i++) kit.prints.push({ kind: 'trench', x: -0.35 + i * 0.32, z: 2.25 + (i % 2) * 0.22, yaw: 0.12 * i - 0.2 })
  kit.stake(-2.5, 2.9, 0.4)
  kit.walk([[-1.8, 6.6], [-1.3, 3.6], [-0.9, 2.3]], 21)
  kit.walk([[-1.1, 2.7], [1.4, 3.1], [2.5, 1.3], [2.3, -1.6]], 22)
}

/** Echo, a fictional radar prospector. One leg gave way, and it settled with its eye turned to the opening in the north. */
function echo(kit: Kit) {
  kit.at([0, -0.14, 0], 0.2, () => {
    kit.drum(navy, 0.72, 0.82, 0.5, 0, 0, 6)
    kit.drum(brass, 0.75, 0.94, 0.045, 0, 0, 6)
    kit.drum(brass, 0.75, 1.18, 0.045, 0, 0, 6)
    kit.drum(pearl, 0.66, 1.32, 0.2, 0, 0, 6, 0.46)
    kit.drum(graphite, 0.5, 0.66, 0.17, 0, 0, 12, 0.64)
    kit.drum(gold, 0.3, 0.5, 0.18, 0, 0, 12)
    for (let i = 0; i < 6; i++) {
      const a = (i + 0.5) * Math.PI / 3, r = 0.63
      kit.at([Math.sin(a) * r, 1.06, Math.cos(a) * r], a, () => {
        kit.box(i % 2 ? gold : pearl, 0, 0, 0.012, 0.5, 0.17, 0.03)
        if (i % 2) for (let j = 0; j < 4; j++) kit.box(graphite, -0.17 + j * 0.11, 0, 0.032, 0.03, 0.12, 0.01)
      })
    }
    for (let i = 0; i < 4; i++) kit.at([0, 0, 0], Math.PI / 4 + i * Math.PI / 2, () => {
      const bent = i === 0, foot: Point = bent ? [0.22, 0.42, 1.62] : [0, 0.08, 1.62]
      kit.rod(steel, 0.045, [0, 1.14, 0.62], bent ? [0.1, 0.92, 1.2] : [0, 0.66, 1.12], 8)
      kit.rod(brass, 0.034, bent ? [0.1, 0.92, 1.2] : [0, 0.66, 1.12], foot, 8)
      for (const s of [-1, 1]) kit.rod(steel, 0.022, [s * 0.26, 0.82, 0.52], bent ? [0.1, 0.9, 1.16] : [0, 0.64, 1.14], 6)
      kit.lathe(pearl, [[0, 0], [0.16, 0], [0.24, 0.07], [0.22, 0.09], [0, 0.06]], foot[0], foot[1] - 0.09, foot[2], 14)
      // Four petals of cells around the shoulder. The one above the bad leg has folded down.
      kit.at([0, 1.34, 0.56], 0, () => {
        kit.box(steel, 0, 0, 0.46, 0.7, 0.025, 0.86)
        kit.box(cell, 0, 0.02, 0.46, 0.66, 0.025, 0.82)
        kit.box(brass, 0, 0.012, 0.03, 0.5, 0.05, 0.05)
      }, i === 0 ? 0.62 : -0.24 - i * 0.05)
    })
    kit.rod(pearl, 0.06, [0, 1.5, 0], [0, 1.92, 0], 10)
    kit.at([0, 2.02, 0], Math.PI - 0.12, () => {
      kit.shell(pearl, 0, 0, 0, 0.46, 0.27, 0.34, 0.06)
      kit.box(navy, 0, 0, 0.165, 0.38, 0.18, 0.03)
      for (let i = 0; i < 5; i++) kit.box(graphite, -0.14 + i * 0.07, 0, -0.172, 0.03, 0.15, 0.012)
      kit.box(brass, 0, 0.142, 0, 0.3, 0.012, 0.2)
      kit.add(() => new CylinderGeometry(0.075, 0.085, 0.09, 16).rotateX(Math.PI / 2).translate(-0.09, 0, 0.2), graphite)
      kit.add(() => new SphereGeometry(0.065, 14, 8).translate(-0.09, 0, 0.22), glass)
      kit.add(() => new CylinderGeometry(0.03, 0.03, 0.03, 10).rotateX(Math.PI / 2).translate(0.09, 0, 0.19), lamp)
    }, 0.16)
    kit.at([0.42, 1.52, 0.12], 0.9, () => {
      kit.rod(steel, 0.022, [0, 0, 0], [0.12, 0.5, 0], 6)
      kit.at([0.16, 0.6, 0], 0.4, () => {
        kit.lathe(pearl, [[0.03, 0], [0.24, 0.035], [0.42, 0.15], [0.43, 0.15], [0.24, 0.02]], 0, 0, 0, 22)
        kit.rod(steel, 0.01, [0, 0, 0], [0, 0.28, 0], 5)
        kit.drum(brass, 0.035, 0.26, 0.05, 0, 0, 8)
      }, 1.0)
    })
    // Ground radar aerials, one crumpled.
    kit.rod(steel, 0.014, [-0.6, 0.72, -0.2], [-2.1, 0.62, -0.7], 5)
    kit.rod(steel, 0.014, [-2.1, 0.62, -0.7], [-2.4, 0.28, -0.3], 5)
    kit.rod(steel, 0.014, [0.5, 0.72, -0.4], [2.0, 0.85, -1.2], 5)
    for (let i = 1; i < 4; i++) kit.rod(brass, 0.009, [0.5 + i * 0.42, 0.72 + i * 0.036 - 0.17, -0.4 - i * 0.22], [0.5 + i * 0.42, 0.72 + i * 0.036 + 0.17, -0.4 - i * 0.22], 4)
    // Its beacon still runs, on the side that faces visitors from the south.
    kit.box(graphite, 0, 1.43, 0.56, 0.3, 0.12, 0.05, 0, -0.5)
    kit.box(lamp, 0, 1.44, 0.59, 0.22, 0.045, 0.03, 0, -0.5)
    kit.light(0, 1.5, 1.2, 0.4)
  }, 0.09, 0.09)
  kit.boulder(1.5, 1.35, 0.36, 5, { bright: 0.62 })
  kit.boulder(-1.9, 2.1, 0.24, 8, { bright: 0.62 })
  for (let i = 0; i < 6; i++) kit.prints.push({ kind: 'trench', x: 1.25 + i * 0.12, z: 1.75 + i * 0.3, yaw: 0.38 })
}

/** An abandoned pressurised crawler. Its wheels have the gauge of the tracks behind it. The bow points down −Z. */
function crawler(kit: Kit) {
  const wheel = (x: number, y: number, z: number, lean: number) => kit.at([x, y, z], 0, () => {
    const drum = (c: Coat, r: number, w: number, sides: number) => kit.add(() => new CylinderGeometry(r, r, w, sides).rotateZ(Math.PI / 2), c)
    drum(rubber, 0.5, 0.36, 22)
    drum(steel, 0.35, 0.38, 14)
    drum(rust, 0.15, 0.42, 10)
    for (let i = 0; i < 6; i++) kit.box(navy, 0, Math.cos(i * 1.047) * 0.24, Math.sin(i * 1.047) * 0.24, 0.392, 0.1, 0.12, 0, i * 1.047)
    for (let i = 0; i < 14; i++) {
      const t = i * Math.PI / 7
      kit.box(graphite, 0, Math.cos(t) * 0.51, Math.sin(t) * 0.51, 0.37, 0.05, 0.07, 0, t)
    }
  }, 0, lean)
  for (const z of [-1.8, 0, 1.8]) for (const s of [-1, 1]) {
    const broken = z < 0 && s < 0
    wheel(s * (broken ? 1.3 : 1.08), broken ? 0.33 : 0.46, z, broken ? 0.62 : 0)
    kit.rod(steel, 0.055, [s * 0.6, 0.78, z + 0.45], [s * 0.92, broken ? 0.4 : 0.5, z], 7)
    kit.rod(brass, 0.036, [s * 0.66, 1.1, z], [s * 0.88, broken ? 0.42 : 0.56, z], 6)
  }
  kit.at([0, 0.02, 0], 0, () => {
    kit.shell(graphite, 0, 0.72, 0, 1.42, 0.3, 4.9, 0.08)
    kit.shell(pearl, 0, 1.52, -0.72, 1.92, 1.42, 2.95, 0.3)
    kit.shell(saffron, 0, 1.12, -0.72, 1.96, 0.24, 2.7, 0.07)
    // Wide canopy, one pane crazed and patched.
    kit.shell(navy, 0, 1.68, -2.0, 1.72, 0.86, 0.62, 0.16, -0.24)
    for (const s of [-1, 1]) {
      kit.box(glass, s * 0.4, 1.73, -2.3, 0.74, 0.62, 0.03, 0, -0.24)
      kit.box(steel, s * 0.83, 1.72, -2.28, 0.05, 0.7, 0.05, 0, -0.24)
      kit.box(glass, s * 0.968, 1.74, -1.42, 0.02, 0.44, 0.62)
      kit.shell(steel, s * 0.56, 0.82, -2.46, 0.34, 0.2, 0.14, 0.05)
      kit.box(glass, s * 0.56, 0.82, -2.54, 0.27, 0.13, 0.02)
      kit.box(steel, s * 1.06, 1.02, 0, 0.34, 0.05, 4.7)
      for (let i = 0; i < 7; i++) kit.box(graphite, s * 0.972, 1.75, -0.6 + i * 0.13, 0.02, 0.36, 0.06)
    }
    kit.box(steel, 0, 1.73, -2.31, 0.05, 0.68, 0.05, 0, -0.24)
    for (const s of [-1, 1]) {
      // Panel joints, a grab rail, lockers and jerrycans along the sides.
      for (const z of [-1.76, -0.98]) kit.box(graphite, s * 0.963, 1.6, z, 0.012, 0.92, 0.014)
      kit.box(graphite, s * 0.963, 1.32, -0.72, 0.012, 0.014, 2.3)
      kit.rod(brass, 0.02, [s * 1.0, 2.1, -1.75], [s * 1.0, 2.1, -0.1], 6)
      for (const z of [-1.7, -0.92, -0.15]) kit.rod(brass, 0.014, [s * 0.94, 2.1, z], [s * 1.0, 2.1, z], 5)
      kit.shell(steel, s * 1.08, 1.19, s < 0 ? -0.95 : -0.35, 0.2, 0.3, 0.72, 0.03)
      kit.box(brass, s * 1.19, 1.24, s < 0 ? -0.95 : -0.35, 0.02, 0.05, 0.12)
      for (let i = 0; i < 2; i++) kit.shell(i ? pearl : saffron, s * 1.1, 1.22, 1.15 + i * 0.27, 0.17, 0.36, 0.23, 0.03)
      kit.shell(graphite, s * 0.62, 2.18, -2.02, 0.26, 0.14, 0.12, 0.03)
      kit.box(glass, s * 0.62, 2.18, -2.085, 0.2, 0.09, 0.012)
    }
    kit.box(cloth, 0.52, 1.62, -2.35, 0.3, 0.05, 0.015, 0, -0.24, 0.7)
    kit.box(cloth, 0.52, 1.62, -2.352, 0.3, 0.05, 0.015, 0, -0.24, -0.7)
    // The hatch in the port side has been left ajar.
    kit.box(dark, -0.965, 1.44, 0.24, 0.02, 1.06, 0.62)
    kit.at([-0.98, 1.44, 0.56], 0.72, () => {
      kit.shell(saffron, -0.05, 0, -0.32, 0.08, 1.08, 0.62, 0.03)
      kit.box(glass, -0.095, 0.24, -0.32, 0.015, 0.3, 0.34)
      kit.box(steel, -0.1, -0.12, -0.52, 0.04, 0.2, 0.04)
    })
    for (let i = 0; i < 3; i++) kit.box(steel, -1.14, 0.34 + i * 0.25, 0.24, 0.26, 0.035, 0.56)
    // Work deck: battery boxes, sample rack, a flat array and a slack arm.
    kit.box(graphite, 0, 0.92, 1.72, 1.72, 0.1, 1.46)
    kit.shell(saffron, -0.48, 1.18, 1.35, 0.7, 0.44, 0.6, 0.05)
    kit.shell(pearl, 0.44, 1.16, 1.3, 0.76, 0.4, 0.5, 0.05)
    for (let i = 0; i < 6; i++) kit.drum(i % 2 ? steel : brass, 0.055, 0.96, 0.44, 0.16 + i * 0.13, 1.86, 8)
    kit.box(steel, 0.48, 1.24, 1.86, 0.9, 0.03, 0.18)
    kit.box(steel, 0, 2.27, -0.66, 1.6, 0.04, 2.2)
    for (let i = 0; i < 2; i++) kit.box(cell, 0, 2.3, -1.2 + i * 1.08, 1.54, 0.03, 1.02)
    kit.at([-0.62, 1.42, 1.96], 0.4, () => {
      kit.drum(steel, 0.12, -0.45, 0.4, 0, 0, 10)
      kit.rod(saffron, 0.06, [0, -0.05, 0], [0.12, 0.72, 0.42], 8)
      kit.rod(saffron, 0.05, [0.12, 0.72, 0.42], [0.2, -0.42, 1.2], 8)
      kit.add(() => new SphereGeometry(0.09, 10, 7).translate(0.12, 0.72, 0.42), steel)
      for (const s of [-1, 1]) kit.rod(steel, 0.02, [0.2 + s * 0.02, -0.42, 1.2], [0.2 + s * 0.1, -0.66, 1.26], 5)
    })
    kit.rod(steel, 0.02, [0.78, 1.5, 0.62], [0.8, 2.75, 0.6], 6)
    kit.rod(steel, 0.016, [0.8, 2.75, 0.6], [1.22, 3.0, 0.42], 5)
    kit.at([0.8, 2.72, 0.6], 0.6, () => kit.lathe(pearl, [[0.02, 0], [0.2, 0.03], [0.34, 0.12], [0.2, 0.02]], 0, 0, 0, 18), 1.35)
    kit.box(lamp, 0, 1.26, 2.47, 0.24, 0.05, 0.03)
    for (const s of [-1, 1]) kit.box(rust, s * 0.7, 1.0, 2.46, 0.2, 0.1, 0.03)
    kit.light(0, 1.35, 2.95, 0.5)
  }, 0.025, 0.045)
  kit.drift(-1.5, -0.9, 0.95, 0.5, 2.0, 0.15)
  kit.drift(0.4, -2.9, 1.7, 0.42, 0.8, -0.15)
  kit.drift(1.5, 1.4, 0.55, 0.26, 1.1, -0.1)
}

/** Saffron: a hub with a crew wing, a broken greenhouse and an airlock on the south side. */
function habitat(kit: Kit) {
  const floor = 0.16
  kit.drum(graphite, 3.0, -2.2, 2.4, 0, 0, 28)
  kit.drum(pearl, 3.14, floor, 2.75, 0, 0, 28)
  kit.drum(saffron, 3.18, floor + 1.94, 0.24, 0, 0, 28)
  kit.drum(steel, 3.22, floor, 0.12, 0, 0, 28)
  kit.drum(steel, 3.22, floor + 2.7, 0.1, 0, 0, 28)
  kit.add(() => new SphereGeometry(3.12, 28, 7, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.4, 1).translate(0, floor + 2.76, 0), pearl)
  for (let i = 0; i < 14; i++) kit.at([0, 0, 0], (i + 0.5) * Math.PI / 7, () => {
    kit.box(steel, 0, floor + 1.36, 3.15, 0.1, 2.7, 0.09)
    let y = floor + 2.8, z = 3.1
    for (let j = 1; j <= 4; j++) {
      const a = j * 0.33, y1 = floor + 2.78 + Math.sin(a) * 1.27, z1 = Math.cos(a) * 3.15
      kit.rod(steel, 0.035, [0, y, z], [0, y1, z1], 4)
      y = y1; z = z1
    }
  })
  for (const a of [0.67, 1.12, 2.02, 2.47, 3.81, 5.16, 5.61]) kit.at([0, 0, 0], a, () => {
    kit.shell(steel, 0, floor + 1.35, 3.13, 0.72, 0.62, 0.12, 0.05)
    kit.box(glass, 0, floor + 1.35, 3.2, 0.54, 0.44, 0.02)
  })
  kit.drum(steel, 0.62, floor + 3.92, 0.34, 0, 0, 12)
  kit.drum(glass, 0.5, floor + 4.26, 0.32, 0, 0, 12, 0.42)
  kit.drum(graphite, 0.46, floor + 4.58, 0.07, 0, 0, 12, 0.3)
  kit.drum(lamp, 0.07, floor + 4.65, 0.12, 0, 0, 8)

  // Airlock. The handwheel is the mechanical release.
  kit.shell(pearl, 0, floor + 1.2, 4.3, 2.36, 2.42, 3.2, 0.24)
  kit.box(graphite, 0, -0.75, 4.35, 2.1, 1.9, 3.0)
  for (const z of [3.3, 4.2, 5.1]) kit.shell(saffron, 0, floor + 1.21, z, 2.48, 2.54, 0.16, 0.07)
  kit.shell(graphite, 0, floor + 1.16, 5.84, 1.92, 2.2, 0.2, 0.09)
  kit.box(dark, 0, floor + 1.1, 5.93, 1.36, 1.98, 0.04)
  kit.shell(steel, 0, floor + 1.08, 5.96, 1.22, 1.86, 0.09, 0.04)
  kit.shell(saffron, 0, floor + 0.98, 5.99, 1.04, 0.62, 0.07, 0.03)
  kit.ring(brass, 0.21, 0.024, [0, floor + 1.0, 6.11], 0, 24)
  for (let i = 0; i < 3; i++) kit.box(brass, 0, floor + 1.0, 6.1, 0.4, 0.03, 0.022, 0, 0, i * 1.047)
  kit.add(() => new CylinderGeometry(0.05, 0.05, 0.12, 10).rotateX(Math.PI / 2).translate(0, floor + 1.0, 6.07), steel)
  kit.add(() => new CylinderGeometry(0.21, 0.21, 0.07, 18).rotateX(Math.PI / 2).translate(0, floor + 1.62, 5.99), steel)
  kit.add(() => new CylinderGeometry(0.16, 0.16, 0.08, 18).rotateX(Math.PI / 2).translate(0, floor + 1.62, 5.995), glass)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) kit.box(i % 2 ? graphite : saffron, s * 0.83, floor + 0.36 + i * 0.36, 5.95, 0.14, 0.35, 0.03, 0, 0, s * 0.5)
    kit.box(steel, s * 0.56, floor + 0.5 + (s > 0 ? 0.9 : 0), 6.01, 0.1, 0.24, 0.05)
    kit.rod(brass, 0.024, [s * 1.12, floor + 0.1, 6.65], [s * 1.12, floor + 1.02, 6.65], 6)
    kit.rod(brass, 0.024, [s * 1.12, floor + 1.02, 6.65], [s * 1.06, floor + 1.14, 5.86], 6)
  }
  kit.box(navy, 1.03, floor + 1.25, 5.92, 0.22, 0.34, 0.07)
  kit.box(lamp, 1.03, floor + 1.32, 5.96, 0.12, 0.04, 0.015)
  kit.shell(steel, 0, floor + 2.32, 6.02, 1.5, 0.12, 0.44, 0.04)
  kit.box(lamp, 0, floor + 2.24, 6.12, 0.92, 0.035, 0.08)
  kit.light(0, floor + 2.05, 6.55, 1)
  kit.box(graphite, 0, floor - 0.6, 6.3, 2.4, 1.2, 0.95)
  for (let i = 0; i < 6; i++) kit.box(steel, 0, floor + 0.012, 5.96 + i * 0.145, 2.3, 0.03, 0.05)

  // Crew wing in the west.
  const wing = (c: Coat, r: number, x: number, w: number, sides = 22) => kit.add(() => new CylinderGeometry(r, r, w, sides).rotateZ(Math.PI / 2).translate(x, floor + 1.4, 0), c)
  wing(pearl, 1.36, -4.7, 3.7)
  for (let i = 0; i < 4; i++) wing(i % 3 ? steel : saffron, 1.4, -3.4 - i * 0.98, 0.13)
  kit.add(() => new SphereGeometry(1.36, 20, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.42, 1).rotateZ(Math.PI / 2).translate(-6.54, floor + 1.4, 0), pearl)
  for (const x of [-3.9, -5.7]) {
    kit.box(graphite, x, -0.55, 0, 0.4, 2.1, 1.7)
    for (const s of [-1, 1]) {
      kit.at([x + 0.1, floor + 1.55, s * 1.33], s > 0 ? 0 : Math.PI, () => {
        kit.shell(steel, 0, 0, 0, 0.66, 0.5, 0.14, 0.05)
        kit.box(glass, 0, 0, 0.075, 0.5, 0.35, 0.02)
      })
      kit.rod(brass, 0.03, [x - 0.4, floor + 0.32, s * 0.98], [x + 0.9, floor + 0.32, s * 0.98], 6)
    }
  }
  // Greenhouse in the east. Several panes are gone, and its beds are dry.
  kit.box(graphite, 4.95, -0.55, 0, 4.1, 1.75, 2.86)
  kit.box(steel, 4.95, floor + 0.22, 0, 4.16, 0.1, 2.94)
  const hoop = (j: number): readonly [number, number] => [floor + 0.25 + Math.sin(j * Math.PI / 6) * 1.62, Math.cos(j * Math.PI / 6) * 1.42]
  const missing = new Set([3, 8, 9, 13, 16, 21])
  for (let i = 0; i <= 4; i++) {
    const x = 3.0 + i * 0.99
    for (let j = 0; j < 6; j++) {
      const [y, z] = hoop(j), [v, w] = hoop(j + 1)
      kit.rod(white, 0.034, [x, y, z], [x, v, w], 5)
      if (i === 4) continue
      kit.rod(white, 0.022, [x, y, z], [x + 0.99, y, z], 4)
      if (!missing.has(i * 6 + j)) kit.box(glass, x + 0.495, (y + v) / 2, (z + w) / 2, 0.93, 0.02, Math.hypot(v - y, w - z) * 0.95, 0, Math.atan2(y - v, w - z))
    }
  }
  const random = generator(31)
  for (const z of [-0.72, 0, 0.72]) {
    kit.box(rust, 4.95, floor + 0.42, z, 3.5, 0.26, 0.42)
    for (let i = 0; i < 7; i++) {
      const x = 3.5 + i * 0.48, lean = (random() - 0.5) * 0.4
      kit.rod([0x6d5a38, paint], 0.014, [x, floor + 0.55, z], [x + lean, floor + 0.85 + random() * 0.3, z + lean * 0.6], 4)
    }
  }
  kit.box(pearl, 6.98, floor + 0.7, 0, 0.1, 0.9, 1.5)

  // Services behind the hub.
  for (const x of [-1.5, 0.1]) {
    kit.drum(steel, 0.66, -0.4, 0.8, x, -4.4, 16)
    kit.add(() => new SphereGeometry(0.72, 18, 12).scale(1, 1.5, 1).translate(x, floor + 1.35, -4.4), x < 0 ? white : saffron)
    kit.rod(brass, 0.04, [x, floor + 0.6, -3.7], [x, floor + 0.6, -3.0], 7)
  }
  kit.rod(steel, 0.07, [3.3, -0.6, -3.5], [3.3, 6.7, -3.5], 8, 0.045)
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094 + 0.5
    kit.rod(steel, 0.012, [3.3, 4.6, -3.5], [3.3 + Math.cos(a) * 1.7, -0.2, -3.5 + Math.sin(a) * 1.7], 4)
  }
  kit.at([3.3, 5.7, -3.4], 0.6, () => {
    kit.lathe(pearl, [[0.05, 0], [0.45, 0.06], [0.82, 0.26], [0.84, 0.25], [0.45, 0.03]], 0, 0, 0, 24)
    kit.rod(steel, 0.018, [0, 0, 0], [0, 0.55, 0], 5)
  }, 1.12)
  kit.drum(lamp, 0.06, 6.7, 0.12, 3.3, -3.5, 8)
  // Stores left outside, and an array that the wind has knocked over.
  for (const [x, z, w, h, yaw, c] of [[2.35, 5.3, 0.9, 0.62, 0.2, saffron], [2.5, 5.36, 0.62, 0.44, -0.3, pearl], [3.3, 4.6, 0.8, 0.7, 0.5, navy]] as const)
    kit.ground(x, z, yaw, () => {
      const y = c === pearl ? 0.84 : h / 2
      kit.shell(c, 0, y, 0, w, h, w * 0.75, 0.05)
      for (const s of [-1, 1]) kit.box(graphite, s * w * 0.3, y, 0, 0.05, h + 0.02, w * 0.76)
    })
  for (let i = 0; i < 3; i++) kit.ground(-9.6 + i * 2.5, 6.6 + i * 0.45, 0.18, () => {
    const fallen = i === 1
    if (!fallen) {
      kit.rod(steel, 0.05, [0, -0.3, 0], [0, 1.1, 0], 7)
      kit.rod(steel, 0.024, [-0.7, -0.1, -0.5], [0, 0.95, 0], 5)
    }
    kit.at([0, fallen ? 0.16 : 1.16, 0], fallen ? 0.5 : 0, () => {
      kit.box(steel, 0, -0.03, 0, 2.05, 0.05, 1.3)
      kit.box(cell, 0, 0.005, 0, 1.98, 0.035, 1.23)
    }, fallen ? 0.07 : 0.5, fallen ? 0.1 : 0)
  })
  kit.drift(-5.0, 1.45, 2.4, 0.62, 0.9)
  kit.drift(-2.2, 3.3, 1.2, 0.48, 1.0, 0.5)
  kit.drift(5.0, -1.8, 2.7, 0.8, 1.0)
  kit.drift(2.9, 2.5, 1.1, 0.36, 0.9, -0.6)
  kit.stake(-1.7, 8.4, 0.5)
  kit.stake(1.7, 8.4, 0.5)
}

/** A broad basalt vault where the roof of a lava tube has fallen in. */
function lavaTube(kit: Kit) {
  kit.drape(() => outcrop({ mouth: [3.5, 3.0], crest: [7.4, 4.5], lip: 5.7, throat: 8.2, back: 10.5, cleft: 0, bend: -2.3, rough: 0.8, beds: 0.95, bright: 0.56, seed: 11 }), dark)
  const stone = { bright: 0.6, beds: 0.6 }
  // Slabs of the fallen roof lie in front of the opening.
  kit.boulder(-4.7, 7.7, 1.5, 3, { ...stone, flat: 0.42, detail: 2 })
  kit.boulder(4.9, 7.3, 1.25, 9, { ...stone, flat: 0.5, detail: 2 })
  kit.boulder(-6.8, 5.6, 1.35, 14, { ...stone, detail: 2 })
  kit.boulder(6.9, 4.7, 1.15, 6, { ...stone, detail: 2 })
  for (const [x, z, size, seed] of [[-2.9, 8.8, 0.52, 21], [3.4, 8.9, 0.42, 22], [-5.9, 9.3, 0.6, 23], [6.3, 8.7, 0.7, 24],
    [-8.4, 1.2, 0.95, 27], [8.5, 0.2, 1.05, 28], [-7.6, -3.4, 0.8, 29], [7.3, -4.1, 0.9, 30], [1.7, 9.9, 0.24, 31], [-3.9, 10.6, 0.3, 32]] as const) kit.boulder(x, z, size, seed, stone)
  kit.boulder(-2.7, 4.1, 0.45, 25, { ...stone, open: 0.3 })
  kit.boulder(2.8, 3.2, 0.55, 26, { ...stone, open: 0.2 })
  kit.stake(-2.25, 10.4)
  kit.stake(2.05, 10.4)
  kit.stake(-2.4, 7.1, 0.75)
  kit.stake(2.35, 7.1, 0.75)
  kit.stake(-2.2, 2.7)
  kit.stake(1.2, 0.8, 0.35)
  // Survey winch, with a line running into the dark.
  kit.ground(-1.35, 6.2, 0.2, () => {
    for (const s of [-1, 1]) {
      kit.rod(steel, 0.03, [s * 0.42, -0.1, 0.4], [s * 0.3, 0.72, 0], 6)
      kit.rod(steel, 0.03, [s * 0.42, -0.1, -0.4], [s * 0.3, 0.72, 0], 6)
    }
    kit.add(() => new CylinderGeometry(0.17, 0.17, 0.52, 14).rotateZ(Math.PI / 2).translate(0, 0.66, 0), saffron)
    for (const s of [-1, 1]) kit.add(() => new CylinderGeometry(0.24, 0.24, 0.03, 16).rotateZ(Math.PI / 2).translate(s * 0.26, 0.66, 0), navy)
  })
  kit.drape(() => new BoxGeometry(0.025, 0.025, 8.6, 1, 1, 14).rotateY(0.13).translate(-0.7, 0.04, 1.7), saffron)
  kit.walk([[0.3, 15], [0.2, 11], [-0.3, 7.6], [0.3, 4.2], [-0.4, 0.2]], 41)
}

/** A tall cleft in bedded red rock. */
function cave(kit: Kit) {
  kit.drape(() => outcrop({ mouth: [1.75, 4.5], crest: [6.4, 7.4], lip: 5.2, throat: 7.6, back: 9.5, cleft: 0.8, bend: 1.9, rough: 1.05, beds: 1, bright: 0.98, seed: 37 }), dark)
  const stone = { bright: 0.95, beds: 1 }
  kit.boulder(-3.9, 6.7, 1.35, 41, { ...stone, flat: 1.5, detail: 2 })
  kit.boulder(3.7, 6.5, 1.1, 42, { ...stone, flat: 1.15, detail: 2 })
  kit.boulder(-6.4, 4.4, 1.7, 43, { ...stone, flat: 1.1, detail: 2 })
  kit.boulder(6.3, 4.2, 1.45, 44, { ...stone, flat: 0.95, detail: 2 })
  for (const [x, z, size, seed] of [[-2.3, 7.9, 0.46, 51], [2.6, 8.2, 0.36, 52], [-5.4, 7.7, 0.7, 53], [5.2, 7.4, 0.6, 54], [7.7, 0.8, 1.1, 55], [-7.8, 0.4, 1.2, 56],
    [-6.6, -4.2, 0.9, 57], [6.2, -4.5, 1, 58], [-3.4, 9.6, 0.28, 59], [3.9, 9.9, 0.32, 60]] as const) kit.boulder(x, z, size, seed, stone)
  kit.drift(-2.1, 5.9, 1.3, 0.42, 1.5, 0.2)
  kit.stake(-1.75, 9.4, 0.5)
  kit.stake(1.7, 8.7)
  kit.stake(-1.15, 4.4, 0.75)
  kit.stake(0.85, 0.9, 0.6)
  // A camp made at the entrance: stores, a dead work light and a marker for anyone following the tracks.
  kit.ground(2.35, 7.1, -0.35, () => {
    kit.shell(saffron, 0, 0.3, 0, 0.92, 0.58, 0.66, 0.05)
    kit.shell(pearl, 0.06, 0.78, 0.02, 0.6, 0.38, 0.5, 0.05)
    for (const s of [-1, 1]) kit.box(graphite, s * 0.3, 0.3, 0, 0.05, 0.6, 0.68)
  })
  kit.ground(-2.6, 8.7, 0.5, () => {
    tripod(kit, 1.7, 0.5)
    kit.at([0, 1.8, 0], 2.7, () => {
      kit.shell(navy, 0, 0, 0, 0.5, 0.3, 0.12, 0.04)
      kit.box(glass, 0, 0, 0.065, 0.42, 0.22, 0.015)
    }, 0.25)
  })
  kit.ground(3.4, 9.0, 0, () => {
    kit.rod(steel, 0.02, [0, -0.3, 0], [0.12, 2.3, 0], 6)
    const pennant = new PlaneGeometry(0.72, 0.42, 9, 3), p = pennant.getAttribute('position')
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / 0.72 + 0.5
      p.setXYZ(i, p.getX(i), p.getY(i) * (1 - 0.75 * u) - u * u * 0.3, 0.07 * Math.sin(u * 9))
    }
    pennant.computeVertexNormals()
    kit.add(() => pennant.translate(0.47, 2.02, 0), saffron)
  })
}

export interface Model extends Pick<Kit, 'pieces' | 'lamps' | 'prints'> {
  /** Radius in metres over which the hardware rests on the ground, and whether it leans with the slope. */
  footprint: number
  leans: boolean
  /** How much dust has settled on it. */
  grime: number
}

export function model({ key, kind }: FieldSite): Model {
  const kit = new Kit(), { pieces, lamps, prints } = kit
  switch (kind) {
    case 'lander': lander(kit, key); return { pieces, lamps, prints, footprint: 4.4, leans: true, grime: 0.12 }
    case 'probe':
      if (key === 'surveyor') surveyor(kit)
      else echo(kit)
      return { pieces, lamps, prints, footprint: 1.9, leans: true, grime: 0.22 }
    case 'rover': crawler(kit); return { pieces, lamps, prints, footprint: 2.2, leans: true, grime: 0.72 }
    case 'habitat': habitat(kit); return { pieces, lamps, prints, footprint: 5.5, leans: false, grime: 0.6 }
    case 'tube': lavaTube(kit); return { pieces, lamps, prints, footprint: 6, leans: false, grime: 0.2 }
    case 'cave': cave(kit); return { pieces, lamps, prints, footprint: 6, leans: false, grime: 0.5 }
  }
}
