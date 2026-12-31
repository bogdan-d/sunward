import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group, IcosahedronGeometry, Matrix4, Mesh, PlaneGeometry, Vector3 } from 'three'
import { halfTile, Gallery, type GalleryKind } from '../sim/gallery.ts'
import { noiseGlsl } from './noise.ts'
import { paint } from './paint.ts'

const shadow = 0x222736, steel = 0x666d76, ivory = 0xcac1ab, oxide = 0xbc5026, brass = 0xd69550
const blue = 0x77deff, amber = 0xffae42, basalt = 0x686b78, ochre = 0xb25b3c
const cube = new BoxGeometry(), chip = new IcosahedronGeometry(1), drum = new CylinderGeometry(1, 1, 1, 8)
const width = halfTile * 2

// One opaque draw. Work in a wall's own frame, +Z into the room. Finish -1 is bare rock,
// 0 paint, 1 a guide light, 2 and up the three individually addressable survey lights.
function batch() {
  const positions: number[] = [], tints: number[] = []
  const lights: { at: Vector3, color: Color }[] = []
  const frame = new Matrix4(), pose = new Matrix4(), p = new Vector3(), color = new Color()
  let seed = 937
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296

  function place(x: number, z: number, nx = 0, nz = 1) {
    frame.set(nz, 0, nx, x, 0, 1, 0, 0, -nx, 0, nz, z, 0, 0, 0, 1)
  }

  function add(shape: BufferGeometry, tint: number, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0, finish = 0) {
    pose.makeRotationZ(roll).scale(p.set(w, h, d)).setPosition(x, y, z).premultiply(frame)
    color.setHex(tint)
    const points = shape.getAttribute('position'), index = shape.index
    for (let i = 0, count = index?.count ?? points.count; i < count; i++) {
      p.fromBufferAttribute(points, index ? index.getX(i) : i).applyMatrix4(pose)
      positions.push(p.x, p.y, p.z)
      tints.push(color.r, color.g, color.b, finish)
    }
  }

  function light(tint: number, power: number, x: number, y: number, z: number) {
    lights.push({ at: new Vector3(x, y, z).applyMatrix4(frame), color: new Color(tint).multiplyScalar(power) })
  }

  // Bake the pools of light once. Only the helmet spot moves, even in stereo.
  function* geometry() {
    const g = new BufferGeometry()
    const points = new Float32BufferAttribute(positions, 3)
    g.setAttribute('position', points)
    yield
    g.setAttribute('tint', new Float32BufferAttribute(tints, 4))
    yield
    g.computeVertexNormals()
    yield
    const normals = g.getAttribute('normal'), n = new Vector3(), ray = new Vector3()
    const spill = new Float32BufferAttribute(points.count * 3, 3)
    for (let i = 0; i < points.count; i++) {
      if (i % 1024 === 0) yield
      p.fromBufferAttribute(points, i)
      n.fromBufferAttribute(normals, i)
      const fill = 0.065 + 0.025 * n.y
      let r = fill * 0.63, green = fill * 0.77, b = fill
      for (const { at, color } of lights) {
        ray.subVectors(at, p)
        const d2 = ray.lengthSq()
        if (d2 >= 36) continue
        const power = (0.12 + Math.max(0, n.dot(ray)) / Math.sqrt(d2 + 0.02)) * (1 - d2 / 36) / (0.48 + d2)
        r += power * color.r
        green += power * color.g
        b += power * color.b
      }
      spill.setXYZ(i, r, green, b)
    }
    g.setAttribute('spill', spill)
    return g
  }

  return { place, add, light, geometry, random }
}

type Kit = ReturnType<typeof batch>
type Wall = Gallery['plan']['walls'][number]

/** The floor, vault and walls share samples along every edge, including the turns of a passage. */
function* cavern(kit: Kit, gallery: Gallery) {
  const { add, place, random } = kit, moon = gallery.kind === 'tube'
  const { tiles, walls } = gallery.plan
  const rock = moon ? basalt : ochre
  const grid = new PlaneGeometry(width, width, 8, 8)
  const points = grid.getAttribute('position'), uv = grid.getAttribute('uv')
  const wave = (x: number, z: number) => Math.sin(2.4 * x + z) * Math.cos(1.7 * z - x) + 0.42 * Math.sin(23 * x + z * 35)
  const floor = (x: number, z: number) => 0.047 * wave(x, z)
  function vault(x: number, z: number) {
    let d = 16
    for (const w of walls) {
      const dx = Math.max(0, Math.abs(x - w.x) - Math.abs(w.nz) * halfTile)
      const dz = Math.max(0, Math.abs(z - w.z) - Math.abs(w.nx) * halfTile)
      d = Math.min(d, dx * dx + dz * dz)
    }
    return 2.85 + 0.24 * wave(x, z) + (moon ? 1.35 : 1.9) * Math.sqrt(Math.sqrt(d)) * (1 + 0.21 * Math.sin(x + z * 0.4))
  }
  for (const { x, z } of tiles) {
    yield
    place(x, z)
    for (const ceiling of [false, true]) {
      for (let i = 0; i < points.count; i++) {
        const u = width * (uv.getX(i) - 0.5), v = width * (uv.getY(i) - 0.5) * (ceiling ? 1 : -1)
        points.setXYZ(i, u, (ceiling ? vault : floor)(x + u, z + v), v)
      }
      add(grid, ceiling ? rock : moon ? 0x77747a : 0xb97350, 0, 0, 0, 1, 1, 1, 0, -1)
    }
    for (let i = 0; i < 10; i++) {
      const r = 0.025 + 0.14 * random() ** 2
      add(chip, rock, width * (random() - 0.5), 0.015, width * (random() - 0.5), r, r * 0.57, r * 0.77, random(), -1)
    }
  }
  for (const { x, z, nx, nz } of walls) {
    yield
    place(x, z, nx, nz)
    for (let i = 0; i < points.count; i++) {
      const u = width * (uv.getX(i) - 0.5), t = uv.getY(i)
      const a = x + nz * u, b = z - nx * u
      const y = floor(a, b) * (1 - t) + vault(a, b) * t
      const bevel = 4 * t * (1 - t) * (1 - (u / halfTile) ** 4)
      points.setXYZ(i, u, y, bevel * (0.17 * wave(u + x - z, y) - 0.08))
    }
    add(grid, rock, 0, 0, 0, 1, 1, 1, 0, -1)
    // Blunt columnar fractures on the Moon, tilted beds and fallen slabs on Mars.
    const dip = 0.09 * Math.cos(x + z)
    for (let i = 0; i < 7; i++) {
      const r = random()
      if (moon) add(drum, i % 2 ? rock : 0x51515f, (i - 3) * 0.56, 1.3, -0.21, 0.34 + 0.15 * r, 3 + r, 0.43 + 0.17 * r, 0.1 * (r - 0.5), -1)
      else add(chip, i % 3 ? rock : 0xcd8350, 0, i * 0.46, -0.09, 2.4, 0.24 + 0.27 * r, 0.4 + 0.19 * r, dip, -1)
      add(chip, rock, (i - 3) * 0.56, 0.02, 0.15, 0.26 + random() * 0.4, 0.12 + r * 0.68, 0.25 + 0.31 * r, r, -1)
    }
    for (let i = 0; i < 3; i++) {
      const u = (i - 1) * 1.27
      add(chip, rock, u, 3.11 + 0.26 * random(), 0.23, 0.98, 0.62 + 0.42 * random(), 0.8 + random() * 0.65, dip, -1)
    }
  }
}

function outcrop({ add, random }: Kit, moon: boolean, index: number) {
  if (moon && index === 0) {
    for (const y of [0.85, 1.54]) {
      add(chip, basalt, 0, y, 0, 1.9, 0.23, 0.75, 0, -1)
      add(chip, 0x35384b, 0, y + 0.08, 0.28, 1.67, 0.12, 0.51)
    }
  } else if (moon && index === 1) {
    add(chip, basalt, 0, 2.34, 0, 1.8, 0.43, 0.95, 0, -1)
    for (let i = -6; i <= 6; i++) {
      const h = 0.28 + random() * 0.76
      add(chip, 0x434259, i * 0.17, 2.18 - h / 2, 0.53, 0.085, h * 0.69, 0.11, 0.06, -1)
    }
  } else if (moon) {
    for (let i = 0; i < 11; i++) add(chip, i % 2 ? basalt : 0x454451, 0, 0.32 + i * 0.109, 0.35, 1.53, 0.14, 0.33, 0.34 * Math.sin(i * 0.34), -1)
    add(chip, 0x454451, -0.62, 0.52, 0.38, 0.49, 0.78, 0.32, 0.54, -1)
  } else if (index === 0) {
    for (let i = 0; i < 12; i++) add(chip, [ochre, 0xf2bd85, 0x894435][i % 3]!, 0, 0.12 + 0.13 * i, 0.31, 1.5, 0.15, 0.34, -0.21, -1)
    add(chip, 0x8e5240, 0, 1.95, 0.28, 1.77, 0.17, 0.45, 0, -1)
  } else if (index === 1) {
    add(chip, 0x6a3730, 0, 1.33, 0.18, 1.52, 1.75, 0.48, 0, -1)
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
      const t = i * 0.31
      add(chip, 0xffedcd, s * (0.29 * t + 0.05 * (i % 2)), 0.52 + t, 0.6 - 0.12 * (t - 0.8) ** 2, 0.055, 0.29, 0.065, -s * (i % 2 ? 0.48 : 0.1))
    }
  } else {
    for (let i = 0; i < 45; i++) {
      const r = 0.06 + random() * 0.18
      add(chip, i % 3 ? 0xb4e6f4 : ivory, random() * 2.2 - 1.1, 0.21 + random() * 0.9, 0.44, r, r * 1.71, r * 0.88, random())
    }
  }
}

function* moduleShell({ add, place, light, random }: Kit, gallery: Gallery) {
  for (const { x, z } of gallery.plan.tiles) {
    yield
    place(x, z)
    add(cube, shadow, 0, -0.07, 0, width, 0.1, width)
    add(cube, steel, 0, 3.19, 0, width, 0.1, width)
    for (const side of [-1, 1]) {
      for (let j = -1.5; j < 2; j++) add(cube, 0x525662, side, -0.02, j, 1.965, 0.04, 0.98)
      add(cube, shadow, side * 0.83, 3.08, 0, 0.42, 0.14, width)
      add(cube, steel, side * 0.53, 3.02, 0, 0.09, 0.15, width)
      add(cube, 0x323340, side * 0.83, 2.99, 0, 0.26, 0.06, 3.62)
    }
    const side = random() > 0.5 ? 1 : -1
    add(cube, blue, side * 0.83, 2.95, 0, 0.14, 0.035, 2.97, 0, 1)
    light(0xacd6ff, 2.1, side * 0.83, 2.73, 0)
    // Rust-coloured drifts across the floor seams.
    for (let i = 0; i < 5; i++) add(chip, ochre, 3.6 * random() - 1.8, -0.04, 3.6 * random() - 1.8, 0.26 + random(), 0.05 + 0.05 * random(), 0.23 + 0.37 * random(), 0, -1)
  }

  for (const { x, z, nx, nz } of gallery.plan.walls) {
    yield
    place(x, z, nx, nz)
    add(cube, shadow, 0, 1.55, -0.06, width, 3.28, 0.12)
    for (const side of [-1, 1]) {
      add(cube, ivory, side * 0.97, 1.55, 0.02, 1.9, 2.86, 0.06)
      add(cube, steel, side * 1.89, 1.57, 0.09, 0.14, 3.14, 0.22)
      add(cube, shadow, side * 1.89, 1.59, 0.18, 0.06, 2.55, 0.07)
      add(cube, oxide, side * 1.89, 1.59, 0.22, 0.09, 0.37, 0.025)
    }
    add(cube, oxide, 0, 2.18, 0.052, 3.64, 0.18, 0.018)
    add(cube, shadow, 0, 0.21, 0.065, 3.64, 0.25, 0.12)
    add(cube, steel, 0, 2.93, 0.19, 3.68, 0.38, 0.38)
    add(cube, shadow, 0, 2.77, 0.38, 3.68, 0.12, 0.08)
    for (let i = 0; i < 6; i++) add(cube, shadow, -1.35, 0.48 + i * 0.057, 0.058, 0.51, 0.03, 0.02)
    if (random() < 0.34) {
      // A loose conduit still caught at both ends.
      for (let i = -5; i <= 5; i++) add(cube, shadow, i * 0.28, 2.17 + i * i * 0.021, 0.28, 0.39, 0.046, 0.046, Math.atan(0.15 * i))
    }
  }
}

function furniture({ add, random }: Kit, index: number) {
  add(cube, shadow, 0, 1.32, 0.13, 2.33, 2.52, 0.16)
  for (const s of [-1, 1]) add(cube, steel, s * 1.12, 1.3, 0.32, 0.09, 2.6, 0.58)
  for (const y of [0.35, 1.43, 2.51]) {
    add(cube, steel, 0, y, 0.36, 2.32, 0.09, 0.64)
    add(cube, brass, 0, y, 0.69, 2.29, 0.03, 0.02)
    if (y > 2) break
    if (index === 0) {
      add(cube, oxide, 0, y + 0.15, 0.42, 2.11, 0.22, 0.46)
      add(cube, shadow, 0, y + 0.27, 0.43, 2.04, 0.026, 0.38)
      for (let i = -5; i <= 5; i++) {
        const h = 0.18 + random() * 0.46
        add(cube, brass, i * 0.18, y + 0.26 + h / 2, 0.52, 0.018, h, 0.02, 0.31 * (random() - 0.5))
        add(chip, 0xa99953, i * 0.18 + 0.04, y + 0.21 + h, 0.52, 0.041, 0.12, 0.052, -0.82)
      }
      add(cube, ivory, 0, y + 0.95, 0.43, 2, 0.041, 0.05)
    } else if (index === 1) {
      if (y === .35) {
        // A pressed leaf taped to the lower bunk, in reach of the aisle.
        add(cube, 0xcda879, .55, y + .14, .72, .29, .21, .012, -.08)
        add(chip, 0x7e5432, .54, y + .14, .736, .104, .055, .007, .42)
        add(cube, 0xf2bc72, .53, y + .136, .745, .235, .006, .004, .42)
        for (const side of [-1, 1]) add(cube, 0xd5d4ba, .55 + side * .14, y + .135, .737, .05, .13, .008, -.16)
      }
      add(cube, ivory, 0, y + 0.13, 0.41, 2.07, 0.16, 0.55)
      add(cube, 0x517072, -0.38, y + 0.21, 0.42, 1.31, 0.07, 0.59)
      add(cube, ivory, 0.78, y + 0.29, 0.42, 0.43, 0.17, 0.52, 0.14)
      for (let i = 0; i < 4; i++) add(cube, 0x40515a, -0.43 + i * 0.34, y + 0.22, 0.42, 0.036, 0.064, 0.6)
    } else {
      for (let i = -4; i <= 4; i++) {
        if (random() < 0.21) continue
        add(drum, i % 2 ? ochre : 0xe9a76d, i * 0.224, y + 0.52, 0.47, 0.09, 0.88, 0.09)
        for (const offset of [0.11, 0.93]) add(drum, steel, i * 0.224, y + offset, 0.47, 0.1, 0.12, 0.1)
        add(cube, ivory, i * 0.224, y + 0.76, 0.56, 0.12, 0.088, 0.018)
      }
      add(cube, steel, 0, y + 0.32, 0.62, 2.23, 0.088, 0.04)
    }
  }
}

/** A landmark behind the player, where the surface route joins the interior. */
function entrance({ place, add, light }: Kit, hab: boolean) {
  place(0, halfTile, 0, -1)
  if (hab) {
    add(cube, shadow, 0, 1.32, 0.19, 2.23, 2.64, 0.16)
    for (const s of [-1, 1]) {
      add(cube, steel, s * 0.45, 1.21, 0.29, 0.88, 2.42, 0.09)
      add(cube, oxide, s * 0.45, 1.86, 0.35, 0.88, 0.17, 0.05)
      add(cube, brass, s * 0.21, 1.23, 0.42, 0.075, 0.39, 0.15)
    }
    add(cube, blue, 0, 2.54, 0.32, 1.32, 0.05, 0.08, 0, 1)
  } else {
    for (const s of [-1, 1]) add(drum, brass, s * 0.37, 2.2, 0.55, 0.049, 4.5, 0.049)
    for (let i = 0; i < 14; i++) add(drum, steel, 0, 0.23 + i * 0.3, 0.55, 0.036, 0.78, 0.036, Math.PI / 2)
    add(cube, blue, 0, 3.06, 0.58, 0.76, 0.06, 0.06, 0, 1)
  }
  light(0xe4f6ff, 3.2, 0, 2.53, 0.94)
}

function* model(gallery: Gallery) {
  const kit = batch(), { add, place, light } = kit
  const { sites, tiles } = gallery.plan
  const hab = gallery.kind === 'habitat'
  if (hab) yield* moduleShell(kit, gallery)
  else yield* cavern(kit, gallery)
  entrance(kit, hab)

  function beacon(w: Wall, index: number) {
    place(w.x, w.z, w.nx, w.nz)
    const find = index >= 0, x = find ? 1.31 : 0, y = find ? 1.45 : 0.94
    const z = hab ? 0.22 : 0.54, tint = find ? amber : blue
    add(cube, shadow, x, y, z / 2, 0.19, 0.81, z + 0.07)
    for (const side of [-1, 1]) add(cube, steel, x, y + side * 0.36, z, 0.22, 0.078, 0.21)
    add(cube, tint, x, y, z + 0.08, 0.14, 0.57, 0.12, 0, 2 + index)
    light(tint, find ? 3.7 : 1.65, x, y, z + 0.42)
  }

  for (const [i, site] of sites.entries()) {
    yield
    beacon(site.wall, i)
    if (hab) furniture(kit, i)
    else outcrop(kit, gallery.kind === 'tube', i)
  }
  if (!hab) for (const [i, { edges, z }] of tiles.entries()) {
    if (!z || !edges.length || sites.some(s => edges.includes(s.wall))) continue
    beacon(edges[i % edges.length]!, -1)
  }
  return yield* kit.geometry()
}

/** Bake the nearest interior a few tiles at a time as the pilot approaches.
 * Keep just one ready for repeat visits, including its uploaded GPU buffers. */
export class GalleryCache {
  private kind?: GalleryKind
  private building?: ReturnType<typeof model>
  private scene?: GalleryView

  show(parent: Group, gallery: Gallery | undefined, entrance: GalleryKind | undefined, lamp: boolean, dt: number) {
    const kind = gallery?.kind ?? entrance
    if (this.scene) this.scene.root.visible = !!gallery
    if (!kind) return
    if (kind !== this.kind) {
      this.clear()
      this.kind = kind
      this.building = model(gallery ?? new Gallery(kind, new Set()))
    }
    if (this.building) {
      const until = performance.now() + 1.5
      do {
        const part = this.building.next()
        if (part.done) {
          this.scene = new GalleryView(part.value)
          this.building = undefined
          this.scene.root.visible = !!gallery
          parent.add(this.scene.root)
          break
        }
      } while (gallery || performance.now() < until)
    }
    if (!gallery || !this.scene) return
    const { root } = this.scene
    root.quaternion.copy(gallery.attitude).invert()
    root.position.copy(gallery.position).negate().applyQuaternion(root.quaternion)
    this.scene.update(gallery, lamp, dt)
  }

  clear() {
    this.scene?.root.removeFromParent()
    this.scene?.dispose()
    this.kind = this.building = this.scene = undefined
  }
}

class GalleryView {
  readonly root = new Group()
  private readonly uniforms = { lamp: { value: false }, time: { value: 0 }, logged: { value: new Vector3() } }
  private readonly mesh: Mesh<BufferGeometry, ReturnType<typeof paint>>

  constructor(geometry: BufferGeometry) {
    this.mesh = new Mesh(geometry, paint({
      uniforms: this.uniforms,
      vertexShader: `
        attribute vec4 tint;
        attribute vec3 spill;
        uniform vec3 logged;
        uniform float time;
        varying vec4 coat;
        varying vec3 at, ray, face, light;
        void main() {
          at = position;
          coat = tint;
          vec4 view = modelViewMatrix * vec4(at, 1.);
          ray = view.xyz / length(modelViewMatrix[0].xyz);
          face = normalize(normalMatrix * normal);
          light = spill;
          if (tint.w > 1.5) {
            float done = logged[int(tint.w) - 2];
            coat.rgb = mix(tint.rgb * (2.1 + .6*sin(time*3.)), vec3(.12,.95,.55), done);
          }
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: noiseGlsl + `
        uniform bool lamp;
        varying vec4 coat;
        varying vec3 at, ray, face, light;
        void main() {
          vec3 surface = coat.rgb;
          if (coat.w > .5) {
            gl_FragColor = vec4(surface * 1.8, 1.);
            return;
          }
          float stone = step(coat.w,-.5);
          float detail = noise(at*vec3(2.,5.,2.)) + .44*noise(at*21.);
          float bed = sin(at.y*26. + detail*2. + at.z*.65 + at.x*.41);
          surface *= 1. + (.11 + .54*stone)*detail + stone*.14*bed;
          float d2 = dot(ray,ray);
          vec3 V = -ray * inversesqrt(max(d2,.001));
          float diffuse = max(0.,dot(normalize(face),V));
          float beam = lamp ? (.09 + 2.3*smoothstep(.86,.985,V.z))/(1.+.045*d2) : 0.;
          vec3 shine = vec3(.84,.93,1.)*beam;
          vec3 color = surface*(light + shine*diffuse) + shine * (.062-.044*stone)*pow(diffuse,28.);
          gl_FragColor = vec4(color,1.);
        }`,
    }))
    this.root.add(this.mesh)
  }

  update(gallery: Gallery, lamp: boolean, dt: number) {
    const u = this.uniforms
    u.time.value += dt
    u.lamp.value = lamp
    for (let i = 0; i < gallery.plan.sites.length; i++) u.logged.value.setComponent(i, +gallery.found.has(gallery.plan.sites[i]!.key))
  }

  dispose() {
    this.root.remove(this.mesh)
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
