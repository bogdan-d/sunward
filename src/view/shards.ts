import { BufferAttribute, BufferGeometry, IcosahedronGeometry, Vector3 } from 'three'

/** How deep the broken crust reaches, as a share of the radius. */
const FLOOR = .7

export interface Fracture {
  position: Float32Array<ArrayBuffer>
  normal: Float32Array<ArrayBuffer>
  chunk: Float32Array<ArrayBuffer>
  plate: Float32Array<ArrayBuffer>
  kind: Float32Array<ArrayBuffer>
  /** which way each chunk lies, and where its run of vertices starts, with the end of the last one added */
  middles: Float32Array<ArrayBuffer>
  starts: Uint32Array<ArrayBuffer>
}

/**
 * A sphere broken into plates, each of which holds a few smaller chunks. Both levels follow the triangles of one fine
 * mesh, so every edge is ragged and neighbouring pieces fit exactly until they part.
 */
export function fracture(detail: number, plates: number, chunks: number): Fracture {
  let seed = 7919
  const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296
  const scatter = (count: number) => Array.from({ length: count }, (_, i) => {
    const y = 1 - 2 * (i + .5) / count, a = i * 2.39996 + .8 * random(), r = Math.sqrt(1 - y * y)
    return new Vector3(r * Math.cos(a), y, r * Math.sin(a)).addScaledVector(new Vector3(random() - .5, random() - .5, random() - .5), 1.5 / Math.sqrt(count)).normalize()
  })
  const nearest = (p: Vector3, from: Vector3[]) => {
    let best = 0, score = -2
    from.forEach((q, i) => { const d = p.dot(q); if (d > score) { score = d; best = i } })
    return best
  }
  const large = scatter(plates), small = scatter(chunks), parent = small.map(p => nearest(p, large))
  const grid = new IcosahedronGeometry(1, detail).getAttribute('position'), points: Vector3[] = []
  const wobble = (p: Vector3) => {
    // The same corner is stored once for each face around it. Its place decides how far it moves.
    const n = (a: number) => { const x = Math.sin(p.x * 127.1 * a + p.y * 311.7 + p.z * 74.7 * a) * 4375.5; return x - Math.floor(x) - .5 }
    return p.add(new Vector3(n(1), n(1.31), n(1.73)).multiplyScalar(.8 / detail)).normalize()
  }
  for (let i = 0; i < grid.count; i++) {
    const p = new Vector3().fromBufferAttribute(grid, i)
    points.push(wobble(p.set(+p.x.toFixed(4), +p.y.toFixed(4), +p.z.toFixed(4))))
  }
  const faces = Array.from({ length: points.length / 3 }, (_, f) => [points[3 * f]!, points[3 * f + 1]!, points[3 * f + 2]!] as const)
  const owner = faces.map(([a, b, c]) => nearest(a.clone().add(b).add(c).normalize(), small))
  const name = (p: Vector3) => p.toArray().map(x => Math.round(x * 5000)).join()
  const edges = new Map<string, number>()
  faces.forEach((face, f) => face.forEach((p, k) => edges.set(name(p) + '|' + name(face[(k + 1) % 3]!), owner[f]!)))

  // Collect the triangles chunk by chunk, so that a chunk is one run of vertices and can be drawn in any order.
  const runs = small.map(() => ({ position: [] as number[], normal: [] as number[], kind: [] as number[] }))
  const flat = new Vector3(), side = new Vector3()
  const push = (id: number, corners: [Vector3, boolean][], smooth: boolean) => {
    const at = corners.map(([p, top]) => top ? p : under(id, p))
    flat.subVectors(at[1]!, at[0]!).cross(side.subVectors(at[2]!, at[0]!)).normalize()
    corners.forEach(([p], i) => {
      const { position, normal, kind } = runs[id]!
      position.push(...at[i]!.toArray())
      normal.push(...(smooth ? p : flat).toArray())
      kind.push(smooth ? 1 : 0, (id * .61803) % 1)
    })
  }
  // Undersides taper to a ragged keel, so a piece is a wedge of crust rather than a block.
  const depth = small.map(() => FLOOR + .16 * random())
  const under = (id: number, p: Vector3) => {
    const middle = small[id]!, reach = Math.acos(Math.min(1, p.dot(middle))) * Math.sqrt(chunks) / 2
    const rough = Math.sin(p.x * 23 + id) * Math.sin(p.y * 19 - id) * Math.sin(p.z * 21)
    return p.clone().lerp(middle, .45).normalize().multiplyScalar(Math.min(.95, depth[id]! + .16 * Math.min(1, reach) ** 2 + .05 * rough))
  }
  faces.forEach((face, f) => {
    const id = owner[f]!, [a, b, c] = face
    push(id, [[a, true], [b, true], [c, true]], true)
    push(id, [[c, false], [b, false], [a, false]], false)
    face.forEach((p, k) => {
      const q = face[(k + 1) % 3]!
      if (edges.get(name(q) + '|' + name(p)) === id) return
      push(id, [[p, true], [p, false], [q, true]], false)
      push(id, [[q, true], [p, false], [q, false]], false)
    })
  })
  const starts = new Uint32Array(small.length + 1)
  runs.forEach((run, id) => starts[id + 1] = starts[id]! + run.position.length / 3)
  const total = starts[small.length]!
  const chunk = new Float32Array(3 * total), plate = new Float32Array(3 * total)
  runs.forEach((_, id) => {
    for (let i = starts[id]!; i < starts[id + 1]!; i++) {
      small[id]!.toArray(chunk, 3 * i)
      large[parent[id]!]!.toArray(plate, 3 * i)
    }
  })
  return {
    position: new Float32Array(runs.flatMap(r => r.position)), normal: new Float32Array(runs.flatMap(r => r.normal)),
    kind: new Float32Array(runs.flatMap(r => r.kind)), chunk, plate, starts, middles: new Float32Array(small.flatMap(p => p.toArray())),
  }
}

/** The pieces as one mesh, with a way to put the far ones first. */
export function pieces({ position, normal, chunk, plate, kind, middles, starts }: Fracture) {
  const geometry = new BufferGeometry(), count = middles.length / 3
  for (const [key, data, size] of [['position', position, 3], ['normal', normal, 3], ['chunk', chunk, 3], ['plate', plate, 3], ['kind', kind, 2]] as const)
    geometry.setAttribute(key, new BufferAttribute(data, size))
  const index = new Uint32Array(starts[count]!)
  geometry.setIndex(new BufferAttribute(index, 1))
  const order = Array.from({ length: count }, (_, i) => i), depths = new Float32Array(count), last = new Vector3()
  /**
   * Draw the far side first. The pieces fly apart along these same directions, so the order holds until the view turns.
   * A headset's depth buffer is too coarse at this range to sort them by itself.
   */
  function sort(eye: Vector3) {
    if (last.dot(eye) > .995) return
    last.copy(eye)
    for (let i = 0; i < count; i++) depths[i] = middles[3 * i]! * eye.x + middles[3 * i + 1]! * eye.y + middles[3 * i + 2]! * eye.z
    order.sort((a, b) => depths[a]! - depths[b]!)
    let i = 0
    for (const id of order) for (let v = starts[id]!; v < starts[id + 1]!; v++) index[i++] = v
    geometry.index!.needsUpdate = true
  }
  sort(new Vector3(0, 0, 1))
  return { geometry, sort }
}
