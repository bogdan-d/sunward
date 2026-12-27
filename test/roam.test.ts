import { expect, test } from 'bun:test'
import { Quaternion, Vector3 } from 'three'
import { body } from '../src/data/bodies.ts'
import { AU, World } from '../src/sim/world.ts'
import { Roam } from '../src/view/roam.ts'
import { Scale } from '../src/view/scale.ts'

const ahead = new Quaternion()

test('flight follows the view and slows near a surface at both model and real sizes', () => {
  const view = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
  const fly = (size: number, fps: number) => {
    const earth = { body: body('earth'), at: new Vector3(100, 0, 0), size }
    const flight = new Roam(new Vector3(100 + 10 * size, 0, 0), 'earth', new World(), [earth])
    flight.input.z = -1
    const travel = () => {
      const start = flight.position.clone()
      for (let i = 0; i < fps; i++) flight.move(1 / fps, view, 1000, false)
      return (start.x - flight.position.x) / size
    }
    const first = travel(), second = travel()
    expect(first).toBeGreaterThan(4)
    expect(second).toBeWithin(1, first / 2)
    expect(flight.position.z).toBeCloseTo(0, 8)
    return first + second
  }
  expect(fly(1.4, 30)).toBeCloseTo(fly(0.0043, 120), 1)
})

test('a boosted approach stops above the surface and leaves room to skim sideways', () => {
  const earth = { body: body('earth'), at: new Vector3(), size: 1 }
  const flight = new Roam(new Vector3(0, 0, 50), null, new World(), [earth])
  flight.speed = 4
  flight.boost = true
  flight.input.z = -1
  for (let i = 0; i < 20; i++) flight.move(0.1, ahead, 1000, false)
  expect(flight.position.z).toBeWithin(1.03, 1.2)
  flight.stop()
  flight.input.x = 1
  flight.move(0.1, ahead, 1000, false)
  expect(flight.position.x).toBeGreaterThan(0)
  flight.stop()
  const here = flight.position.clone()
  earth.at.x = 30
  flight.move(0.1, ahead, 1000, false)
  expect(flight.position).toEqual(here)
})

test('changing scale keeps the same close-up or the same distance from the Sun in open space', () => {
  const scale = new Scale()
  const sun = { body: body('sun'), at: new Vector3(), size: scale.radius(body('sun')) }
  const earth = { body: body('earth'), at: new Vector3(scale.distance(sun.body, AU), 0, 0), size: scale.radius(body('earth')) }
  const offset = new Vector3(2, 1, -3)
  const flight = new Roam(earth.at.clone().addScaledVector(offset, earth.size), null, new World(), [sun, earth])
  const rescale = (value: number) => flight.rescale(scale, () => {
    scale.realism = value
    sun.size = scale.radius(sun.body)
    earth.size = scale.radius(earth.body)
    earth.at.x = scale.distance(sun.body, AU)
  })
  rescale(1)
  expect(flight.position.clone().sub(earth.at).divideScalar(earth.size).distanceTo(offset)).toBeLessThan(1e-8)
  flight.position.set(0, 0, scale.distance(sun.body, 30 * AU))
  rescale(0)
  expect(scale.km(sun.body, flight.position.z) / AU).toBeCloseTo(30, 8)
  flight.position.set(0, 0, scale.distance(sun.body, AU))
  rescale(1)
  expect(scale.km(sun.body, flight.position.z) / AU).toBeCloseTo(1, 8)
})
