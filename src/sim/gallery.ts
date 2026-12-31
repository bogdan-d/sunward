import { Euler, MathUtils, Quaternion, Vector3 } from 'three'

export type GalleryKind = 'tube' | 'cave' | 'habitat'

// One square is four metres across. The last row is the entrance, looking up the plan.
const plans = {
  tube: [
    '####.C#',
    '####.##',
    '#....##',
    '#.##..B',
    '#....##',
    '###.###',
    '#A..###',
    '###.###',
    '###S###',
  ],
  cave: [
    '#B..###',
    '##.##C#',
    '#.....#',
    '#.##..#',
    '#..#.##',
    '##...A#',
    '###.###',
    '###S###',
  ],
  habitat: [
    '#B.#.C#',
    '##...##',
    '##.#.##',
    '#....##',
    '#A#..##',
    '###.###',
    '###S###',
  ],
}

const records = {
  tube: [
    ['tube-ledge', 'Scan ledge', 'Two shelves of basalt trace the high stands of a lava stream. The lower one still carries a lip of black glass.'],
    ['tube-drops', 'Scan drips', 'Stone droplets hang from the overhang. The tips cooled in place as the last of the lava drained away.'],
    ['tube-crust', 'Scan crust', 'Ropes of basalt curl around a fallen block. Follow the folds and you can trace the direction of flow.'],
  ],
  cave: [
    ['cave-beds', 'Scan layers', 'Fine red beds tilt beneath a flat cap of rock. Something cut across the older layers before the cap formed.'],
    ['cave-vein', 'Scan vein', 'A pale vein splits into hairline cracks. The spectrum shows hydrated sulfate along both branches.'],
    ['cave-ice', 'Scan frost', 'A thin crust of water ice clings to the shaded recess. A few centimetres beyond the rim the rock is dry.'],
  ],
  habitat: [
    ['habitat-farm', 'Search trays', 'Dry roots still grip the mesh. The drip lines end in plugs of white salt.'],
    ['habitat-bunks', 'Search bunks', 'A strip of tape inside the lower bunk holds a pressed leaf. Its veins have stained the fabric green.'],
    ['habitat-cores', 'Search rack', 'The sleeves hold cores of red sandstone. Pencil marks on the caps record depth in half-metre steps.'],
  ],
} as const

export const galleryFinds: readonly string[] = Object.values(records).flatMap(rows => rows.map(row => row[0]))

export const halfTile = 2
// Leave space for the fittings on a wall and a little head movement in a headset.
const radius = 0.9
type Point = { x: number, z: number }
type Wall = Point & { nx: number, nz: number }
type Tile = Point & { edges: Wall[] }
type Site = Point & { key: string, label: string, note: string, wall: Wall }

function layout(kind: GalleryKind) {
  const plan = plans[kind], tiles: Tile[] = [], sites: Site[] = []
  const start = plan.at(-1)!.indexOf('S')
  for (const [j, row] of plan.entries()) for (let i = 0; i < row.length; i++) {
    if (row[i] === '#') continue
    const x = (i - start) * 2 * halfTile, z = (j + 1 - plan.length) * 2 * halfTile
    const edges: Wall[] = []
    tiles.push({ x, z, edges })
    // Normals face into the room. Mount each find on the first solid wall of its alcove.
    for (const [nx, nz] of [[0, 1], [1, 0], [-1, 0], [0, -1]] as const) {
      if ((plan[j - nz]?.[i - nx] ?? '#') !== '#') continue
      edges.push({ x: x - nx * halfTile, z: z - nz * halfTile, nx, nz })
    }
    const mark = 'ABC'.indexOf(row[i]!)
    if (mark >= 0) {
      const wall = edges[0]!
      const [key, label, note] = records[kind][mark]!
      sites[mark] = { x: wall.x + wall.nx * 0.54, z: wall.z + wall.nz * 0.54, wall, key, label, note }
    }
  }
  return { tiles, walls: tiles.flatMap(tile => tile.edges), sites }
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)

export class Gallery {
  readonly position = new Vector3(0, 1.68, 0)
  readonly attitude = new Quaternion()
  readonly plan
  private readonly angles = new Euler(0, 0, 0, 'YXZ')

  constructor(readonly kind: GalleryKind, readonly found: Set<string>) {
    this.plan = layout(kind)
  }

  look(pitch: number, yaw: number) {
    this.angles.x = MathUtils.clamp(this.angles.x + pitch, -1.55, 1.55)
    this.angles.y += yaw
    this.attitude.setFromEuler(this.angles)
  }

  step(dt: number, x: number, forward: number, boost: boolean) {
    if (!x && !forward) return
    const stride = dt * (boost ? 3.8 : 1.65) / Math.max(1, Math.hypot(x, forward))
    const c = Math.cos(this.angles.y), s = Math.sin(this.angles.y)
    const steps = Math.ceil(stride / 0.2)
    const p = this.position
    for (let i = 0; i < steps; i++) {
      p.x += (x * c - forward * s) * stride / steps
      p.z -= (x * s + forward * c) * stride / steps
      // Push the suit off the nearest point of each wall, sliding around exposed ends as well.
      for (const w of this.plan.walls) {
        const dx = p.x - w.x, dz = p.z - w.z
        const u = dx - (w.nz ? MathUtils.clamp(dx, -halfTile, halfTile) : 0)
        const v = dz - (w.nx ? MathUtils.clamp(dz, -halfTile, halfTile) : 0)
        const d2 = u * u + v * v
        if (d2 >= radius * radius) continue
        const push = radius / Math.sqrt(d2) - 1
        p.x += u * push
        p.z += v * push
      }
    }
  }

  private get nearby() { return this.plan.sites.find(site => distance(this.position, site) <= 2.2) }

  use() {
    const site = this.nearby
    if (site) this.found.add(site.key)
  }

  get action() {
    const site = this.nearby
    return site && !this.found.has(site.key) ? site.label : ''
  }

  get status() {
    const { sites } = this.plan
    let n = 0
    for (const site of sites) if (this.found.has(site.key)) n++
    return n + '/' + sites.length + (n === sites.length ? ' · Survey complete' : ' · Find amber lights')
  }

  get note() {
    const site = this.nearby
    return site && this.found.has(site.key) ? site.note : ''
  }
}
