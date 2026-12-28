import { describe, expect, test } from 'bun:test'
import { PerspectiveCamera, Vector3, type BufferGeometry } from 'three'
import { Ball, ROUND, Sight } from '../src/view/ball.ts'
import { shape } from '../src/view/shape.ts'

/** Surface, and whether every triangle faces outwards. */
function measure(g: BufferGeometry) {
  const index = g.index!, corner = (i: number) => new Vector3().fromBufferAttribute(g.getAttribute('position'), index.getX(i))
  let area = 0, outwards = true
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [corner(i), corner(i + 1), corner(i + 2)], n = b.clone().sub(a).cross(c.clone().sub(a))
    area += n.length() / 2
    outwards &&= n.dot(a) > 0
  }
  return { area, outwards, triangles: index.count / 3 }
}

describe('a ball', () => {
  test('is whole however few triangles it is made of, and has fewer the smaller it is on screen', () => {
    let last = Infinity
    for (const [pixels, short] of [[2000, 0.001], [500, 0.004], [100, 0.015], [30, 0.06], [5, 0.06], [1, 0.15]] as const) {
      const { area, outwards, triangles } = measure(ROUND.at(pixels))
      expect(area).toBeWithin(4 * Math.PI * (1 - short), 4 * Math.PI)
      expect(outwards).toBeTrue()
      expect(triangles).toBeLessThan(last)
      last = triangles
    }
    expect(last).toBeLessThan(100)
  })

  test('keeps its corners close enough together to show the hills of a rugged one', () => {
    const rugged = new Ball(undefined, true)
    for (const pixels of [40, 100, 200]) expect(measure(rugged.at(pixels)).triangles).toBeGreaterThan(measure(ROUND.at(pixels)).triangles)
  })
})

test('a world with the same radius everywhere has the normals of a sphere', () => {
  const { position, normal } = shape(new Uint16Array(256 * 129).fill(32768))
  for (let i = 0; i < position.length; i++) if (Math.abs(position[i]! - normal[i]!) > 0.002) throw new Error(`corner ${i / 3} leans`)
})

describe('what is in sight', () => {
  const sight = new Sight(), left = new PerspectiveCamera(90, 1), right = new PerspectiveCamera(90, 1)
  left.position.set(-1, 0, 0)
  right.position.set(1, 0, 0)
  for (const c of [left, right]) c.updateMatrixWorld()
  sight.look([left, right])

  test('is what either eye sees, as soon as an edge of it shows', () => {
    expect(sight.has(new Vector3(0, 0, -10), 1)).toBeTrue()
    expect(sight.has(new Vector3(0, 0, 10), 1)).toBeFalse()
    expect(sight.has(new Vector3(-10.9, 0, -10), 0.01)).toBeTrue() // only the left eye
    expect(sight.has(new Vector3(12.3, 0, -10), 0.5)).toBeFalse()
    expect(sight.has(new Vector3(12.3, 0, -10), 1)).toBeTrue()
  })

  test('is anything one stands in', () => expect(sight.has(new Vector3(0, 0, 5), 20)).toBeTrue())
})
