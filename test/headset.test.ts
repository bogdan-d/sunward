import { describe, expect, test } from 'bun:test'
import { Euler, Group, Matrix4, Mesh, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { HandMenu } from '../src/ui/hand-menu.ts'
import { trackEye } from '../src/view/eye.ts'
import type { Hand } from '../src/view/headset.ts'
import { Pace } from '../src/view/pace.ts'
import { Seat } from '../src/view/seat.ts'

const pose = (at: Vector3, yaw: number, pitch = 0) => new Matrix4().compose(at, new Quaternion().setFromEuler(new Euler(pitch, yaw, 0, 'YXZ')), new Vector3(1, 1, 1))
const position = (m: Matrix4) => new Vector3().setFromMatrixPosition(m)

describe('someone with a headset', () => {
  // standing somewhere in the room, turned away from its front, looking down a little
  const head = pose(new Vector3(0.7, 1.6, -0.4), 2.1, -0.3)
  const from = new Vector3().setFromSphericalCoords(20, Math.PI / 2 - 0.3, 0.8), radius = 4
  const seat = new Seat()
  seat.settle(head)
  seat.stand(from, radius)

  test('starts where the app would look from, facing the world in focus', () => {
    const eye = seat.place(head.clone())
    expect(position(eye).distanceTo(from)).toBeLessThan(1e-6)
    const ahead = new Vector3(0, 0, -1).transformDirection(eye).setY(0).normalize()
    expect(ahead.dot(from.clone().setY(0).normalize())).toBeCloseTo(-1, 6)
  })

  test('sees it about an arm’s length away and moves around it in metres', () => {
    expect(from.length() / seat.metre).toBeCloseTo(1.2, 6)
    const step = new Vector3(0.1, 0, 0).applyEuler(new Euler(0, 2.1, 0)) // to their right
    const moved = position(seat.place(pose(new Vector3(0.7, 1.6, -0.4).add(step), 2.1))).sub(from)
    expect(moved.length()).toBeCloseTo(0.1 * seat.metre, 6)
    expect(moved.normalize().dot(new Vector3(0, 1, 0).cross(from).normalize())).toBeCloseTo(1, 6)
  })

  test('can glance aside or lean without the next world moving, but not turn away or walk off', () => {
    const at = new Vector3(0.7, 1.6, -0.4)
    for (const turn of [1.1, -1.1]) expect(seat.strayed(pose(at, 2.1 + turn, 0.4))).toBeFalse()
    expect(seat.strayed(pose(at.clone().add(new Vector3(0.3, -0.5, 0.2)), 2.1))).toBeFalse()
    expect(seat.strayed(pose(at, 2.1 + Math.PI))).toBeTrue()
    expect(seat.strayed(pose(at.clone().add(new Vector3(1, 0, 0)), 2.1))).toBeTrue()
  })

  test('has eyes that do not grow with the scene', () => {
    const [x, y, z] = [new Vector3(), new Vector3(), new Vector3()]
    seat.place(head.clone()).extractBasis(x, y, z)
    for (const axis of [x, y, z]) expect(axis.length()).toBeCloseTo(1, 9)
  })

  test('never has a surface in their face, however large the world', () => {
    for (const reach of [1.05, 1.2, 2, 5, 400]) {
      seat.stand(new Vector3(0, 0, reach * radius), radius)
      expect((seat.home.position.length() - radius) / seat.metre).toBeGreaterThan(0.599)
    }
  })

  test('need not crane their neck when the app looks from straight above or below: the model leans instead', () => {
    for (const y of [1, -1]) {
      const eye = new Vector3(0.01, y * 20, 0.01)
      seat.stand(eye, radius)
      expect(seat.home.position.distanceTo(eye)).toBeLessThan(1e-9)
      const world = seat.home.worldToLocal(new Vector3())
      expect(Math.atan2(-world.y, -world.z)).toBeWithin(0.09, 0.51)
      expect(world.x).toBeCloseTo(0, 6)
    }
  })
})

test('the menu follows the wrist through a pinch and stays readable as the wearer leans', () => {
  const mesh = new Group(), menu = new HandMenu(mesh)
  const face = new Vector3(), wrist = new Vector3(-0.25, -0.36, -0.42)
  const hand = (handedness: XRHandedness): Hand => ({
    source: { handedness } as XRInputSource, at: new Vector3(), ahead: new Vector3(0, 0, -1), touch: wrist.clone(),
  })
  const left = { ...hand('left'), wrist }, right = hand('right')
  const hands = [right, left]
  menu.follow(hands, face, 1 / 72)
  const before = mesh.position.clone(), size = mesh.scale.x / before.length()
  left.touch.y += 0.07
  menu.follow(hands, face, 1 / 72)
  expect(mesh.position.distanceTo(before)).toBeLessThan(1e-6)

  wrist.add(new Vector3(0.1, 0.12, -0.26))
  face.set(0.12, 0.06, -0.1)
  menu.follow(hands, face, 1 / 72)
  expect(mesh.position.y).toBeWithin(before.y, before.y + 0.06)
  for (let i = 0; i < 36; i++) menu.follow(hands, face, 1 / 72)
  expect(mesh.position.y - before.y).toBeCloseTo(0.12, 4)
  const normal = new Vector3(0, 0, 1).applyQuaternion(mesh.quaternion)
  expect(normal.dot(face.clone().sub(mesh.position).normalize())).toBeCloseTo(1, 6)
  expect(mesh.scale.x / mesh.position.distanceTo(face)).toBeCloseTo(size, 6)
  menu.follow([right], face, 0.08)
  expect(menu.holder).toBe(left.source)
  for (let i = 0; i < 8; i++) menu.follow([right], face, 0.05)
  expect(menu.holder).toBeUndefined()
})

test('each eye sees a world from its own place, measured in the size of that world', () => {
  const world = new Group(), part = new Mesh(), eye = new Vector3(), camera = new PerspectiveCamera()
  world.add(part)
  world.position.set(10, -2, 3)
  world.scale.setScalar(4)
  trackEye(world, eye)
  for (const x of [12, 14]) {
    camera.position.set(x, 0, 3)
    camera.updateMatrixWorld()
    part.onBeforeRender(null!, null!, camera, null!, null!, null!)
    expect(eye.toArray()).toEqual([(x - 10) / 4, 0.5, 0])
  }
})

/**
 * A display that shows a frame every 1/hertz seconds, and a chip that takes `full` seconds for one at full quality. It
 * waits for the display before it starts on the next, or works `ahead`, and then a frame slightly too heavy is not always late.
 */
function play(pace: Pace, full: number, seconds: number, { ahead = false, stall = (_: number): number => 0, hertz = 72 } = {}) {
  let beat = 0, done = 0, changes = 0, coarsest = Infinity, late = 0, n = 0
  while (beat < seconds * hertz) {
    const before = pace.quality, work = (full * pace.quality ** 2 + stall(beat / hertz)) * hertz
    done = Math.max(done, ahead ? beat - 1 : beat) + work
    const next = Math.max(beat + 1, Math.ceil(done - 1e-6))
    pace.frame((next - beat + 0.08 * Math.sin(n++ * 1.7)) / hertz, hertz) // give or take a little, as in life
    if (next > beat + 1) late++
    if (!ahead) done = next
    beat = next
    if (pace.quality !== before) changes++
    coarsest = Math.min(coarsest, pace.quality)
  }
  return { changes, coarsest, late }
}

describe('the pace of a headset', () => {
  test('a light picture is drawn in full', () => {
    const pace = new Pace()
    play(pace, 0.010, 10)
    expect(pace.quality).toBe(1)
    expect(pace.last?.rate).toBeCloseTo(72, 0)
  })

  for (const ahead of [false, true])
    for (const full of [0.016, 0.025, 0.045])
      test(`one of ${full * 1000} ms is soon drawn as finely as time allows, and stays that way${ahead ? ', by a chip that works ahead' : ''}`, () => {
        const pace = new Pace(), best = Math.sqrt(1 / 72 / full)
        expect(play(pace, full, 6, { ahead }).late).toBeLessThan(35)
        // now and then it tries for more, which must neither show nor be felt for long
        const minute = play(pace, full, 60, { ahead })
        expect(minute.coarsest).toBeWithin(best * 0.86, best * 1.07)
        expect(minute.late).toBeLessThan(35)
        expect(minute.changes).toBeLessThan(9)
      })

  test('one that is only just too heavy, so that a few frames a second are late, loses a step and no more', () => {
    for (let full = 0.0142; full < 0.0149; full += 0.0001) {
      const pace = new Pace()
      expect(play(pace, full, 10, { ahead: true }).coarsest).toBeGreaterThan(0.9)
      expect(play(pace, full, 60, { ahead: true }).late).toBeLessThan(100)
    }
  })

  test('a hopelessly heavy one is drawn coarsely, but never beyond recognition', () => {
    const pace = new Pace()
    expect(play(pace, 0.1, 60).coarsest).toBe(0.5)
    expect(pace.quality).toBe(0.5)
  })

  test('if fewer pixels bring no more frames, it goes back to sharp ones and stays there', () => {
    const pace = new Pace()
    play(pace, 0.001, 8, { stall: () => 0.02 })
    expect(pace.quality).toBe(1)
    const minute = play(pace, 0.001, 60, { stall: () => 0.02 })
    expect(minute.changes).toBeLessThan(9)
    expect(pace.last?.rate).toBeCloseTo(36, 0)
  })

  test('a coarse picture that comes late once after a trip is not held against the next', () => {
    const pace = new Pace()
    play(pace, 0.1, 10)
    pace.restart()
    play(pace, 0.001, 0.2, { stall: () => 0.02 })
    play(pace, 0.001, 18)
    expect(pace.quality).toBe(1)
  })

  test('frames held up by a map that arrives do not count', () => {
    const pace = new Pace()
    for (let i = 0; i < 400; i++) {
      if (i % 8 === 0) pace.excuse(2)
      pace.frame((i % 8 < 2 ? 4 : 1) / 72, 72)
    }
    expect(pace.quality).toBe(1)
  })

  test('one late frame a second is let pass, as something else may be holding it up', () => {
    const pace = new Pace()
    let next = 0
    expect(play(pace, 0.010, 60, { stall: (t) => (t >= next ? (next++, 0.014) : 0) })).toEqual({ changes: 0, coarsest: 1, late: 60 })
  })

  test('it tells what it measured, not what it is about to try', () => {
    const pace = new Pace()
    for (let i = 0; i < 6; i++) pace.frame(2 / 72, 72)
    expect(pace.last?.rate).toBeCloseTo(36, 6)
    expect(pace.last?.quality).toBe(1)
    expect(pace.quality).toBeLessThan(0.7)
  })

  test('maps that arrive one after another are not taken for a heavy picture', () => {
    const pace = new Pace(), arrivals = [2, 2.15, 2.3, 2.45]
    play(pace, 0.010, 12, { stall: (t) => (t >= arrivals[0]! ? (arrivals.shift(), 0.08) : 0) })
    expect(pace.quality).toBe(1)
  })

  test('nor is trouble that comes and goes', () => {
    const pace = new Pace()
    play(pace, 0.010, 10, { stall: (t) => (t > 5 && t < 5.5 ? 0.03 : 0) })
    expect(pace.quality).toBeGreaterThan(0.8)
    play(pace, 0.010, 10)
    expect(pace.quality).toBe(1)
  })

  test('a picture that has become lighter is drawn finely again', () => {
    const pace = new Pace()
    play(pace, 0.045, 60) // a world held close, or a chip that has yet to speed up
    play(pace, 0.010, 45)
    expect(pace.quality).toBe(1)
  })

  test('one that has become heavier is not late for long', () => {
    const pace = new Pace()
    play(pace, 0.010, 10)
    expect(play(pace, 0.045, 20).late).toBeLessThan(35)
    expect(pace.quality).toBeWithin(0.49, 0.557)
  })

  test('the next world gets a fresh chance', () => {
    const pace = new Pace()
    play(pace, 0.025, 6)
    pace.restart()
    play(pace, 0.010, 5)
    expect(pace.quality).toBe(1)
  })
})
