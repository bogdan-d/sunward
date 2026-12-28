import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import type { App } from '../src/app.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'
import { deckInput } from '../src/ui/deck.ts'
import type { Panel } from '../src/ui/panel.ts'

test('a pinched throttle follows wrist motion and stays released after a tracking gap', () => {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, 'moon')
  const hand = {
    source: { hand: {} } as XRInputSource, at: new Vector3(), ahead: new Vector3(0, 0, -1),
    wrist: new Vector3(), touch: new Vector3(-0.355, -0.289, -0.324),
  }
  const headset = { hands: [hand] }
  const vessel = { arms: { held: new Set(), hit: () => null }, inputs: { settings: {} }, audio: { click() {} }, chartHit: () => null }
  const app = { ship, stage: { headset, vessel } } as unknown as App
  const deck = deckInput(app, { open: false } as Panel)
  deck.begin(hand, { control: 'Throttle', direct: true, range: 0, point: hand.touch.clone() }, false)

  hand.touch.y -= 0.09
  deck.apply(ship)
  expect(ship.thrust.length()).toBe(0)
  hand.wrist.set(0.01, 0.01, -0.1)
  deck.apply(ship)
  expect(ship.thrust.toArray()).toEqual([0, 0, -1])

  headset.hands.pop()
  ship.thrust.setScalar(0)
  deck.apply(ship)
  headset.hands.push(hand)
  deck.apply(ship)
  expect(ship.thrust.length()).toBe(0)
  expect(vessel.arms.held.size).toBe(0)
})
