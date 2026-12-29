import { expect, test } from 'bun:test'
import { Quaternion, Vector3 } from 'three'
import { body } from '../src/data/bodies.ts'
import { AU, World } from '../src/sim/world.ts'
import { WorldDrag } from '../src/ui/world-drag.ts'
import { Roam } from '../src/view/roam.ts'
import { Scale } from '../src/view/scale.ts'
import { Seat } from '../src/view/seat.ts'

const ahead = new Quaternion()

test('a grip pulls the world in seat metres and a flick keeps its direction through a turn', () => {
  const seat = new Seat()
  seat.stand(new Vector3(12, 0, 0), 0)
  const flight = new Roam(new Vector3(), null, new World(), [])
  const drag = new WorldDrag(seat)
  const hand = new Vector3(0.1, -0.05, 0.2)
  const expected = hand.clone().applyQuaternion(seat.home.quaternion).multiplyScalar(-seat.metre)
  for (let i = 0; i < 18; i++) drag.pull(flight, hand.clone().divideScalar(18), 1 / 72)
  expect(flight.position.distanceTo(expected)).toBeLessThan(1e-8)
  drag.release()
  seat.stand(new Vector3(0, 0, 12), 0)
  drag.coast(flight, 0.1)
  expect(flight.position.length()).toBeGreaterThan(expected.length())
  expect(flight.position.angleTo(expected)).toBeCloseTo(0, 6)
  drag.pull(flight, new Vector3(), 1 / 72)
  drag.release()
  const stopped = flight.position.clone()
  drag.coast(flight, 0.1)
  expect(flight.position).toEqual(stopped)
})

test('coasting depends on release speed, not frame rate or total drag distance', () => {
  const seat = new Seat(), drag = new WorldDrag(seat)
  const drift = (fps: number, seconds: number, rest = false) => {
    const flight = new Roam(new Vector3(), null, new World(), [])
    const step = new Vector3(0, 0, 0.2 / (fps * seconds))
    for (let i = 0; i < fps * seconds; i++) drag.pull(flight, step, 1 / fps)
    if (rest) for (let i = 0; i < fps / 4; i++) drag.pull(flight, new Vector3(), 1 / fps)
    drag.release()
    const z = flight.position.z
    for (let i = 0; i < fps * 2; i++) drag.coast(flight, 1 / fps)
    const end = flight.position.z
    drag.coast(flight, 0.1)
    expect(flight.position.z).toBe(end)
    return z - end
  }
  const fast = drift(72, 0.25)
  expect(fast).toBeGreaterThan(0.1)
  expect(drift(36, 0.25)).toBeCloseTo(fast, 3)
  expect(drift(120, 0.25)).toBeCloseTo(fast, 3)
  expect(drift(72, 0.5)).toBeCloseTo(fast / 2, 2)
  expect(drift(72, 0.25, true)).toBe(0)
})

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
