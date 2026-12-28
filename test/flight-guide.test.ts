import { expect, test } from 'bun:test'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'
import { FlightControls } from '../src/ui/flight-controls.ts'
import { FlightGuide } from '../src/ui/flight-guide.ts'

function flight() {
  const world = new World()
  world.update(9856.5, true)
  const ship = new Ship(world, 'moon')
  ship.rate = 100
  const inputs = new FlightControls(false), guide = new FlightGuide(inputs)
  function fly(frames: number) {
    for (let i = 0; i < frames; i++) {
      ship.step(0.05)
      guide.tick(ship, 0.05, 'keyboard')
    }
  }
  return { ship, inputs, guide, fly }
}

test('reassigning a flight key swaps occupied actions and frees unused keys without shadowing jump', () => {
  const inputs = new FlightControls(false)
  inputs.bind('w', 's')
  expect(inputs.resolve('w')).toBe('s')
  expect(inputs.resolve('s')).toBe('w')
  inputs.bind('w', '3')
  inputs.bind('w', 'g')
  expect(inputs.resolve('3')).toBe('w')
  expect(inputs.resolve('s')).toBe('')
  expect(inputs.resolve('g')).toBe('g')
  inputs.resetKeys()
  expect(inputs.resolve('w')).toBe('w')
  expect(inputs.resolve('3')).toBe('3')
})

test('the first burn requires thrust, respects pause and uses the assigned key in its prompt', () => {
  const { ship, inputs, guide, fly } = flight()
  inputs.bind('w', '3')
  guide.start('First flight', ship)
  ship.steer(0, 0.2)
  fly(1)
  expect(guide.text).toContain('3')
  ship.power = 0
  ship.thrust.z = -1
  fly(12)
  expect(guide.cue).toBe('Throttle')
  ship.power = 25
  fly(2)
  ship.paused = true
  fly(12)
  expect(guide.index).toBe(1)
  ship.paused = false
  fly(8)
  ship.thrust.z = 0
  fly(18)
  expect(guide.cue).toBe('Brake')
  ship.brake = true
  fly(1)
  ship.brake = false
  fly(1)
  expect(guide.complete).toBe(true)
  expect(ship.rate).toBe(100)
})

test('guidance follows an interrupted lunar descent and keeps the pilot in a hover until they choose to leave', () => {
  const { ship, guide, fly } = flight()
  ship.command('Land')
  guide.start('Landing', ship)
  fly(1)
  expect(guide.index).toBe(2)
  ship.takeControl()
  fly(1)
  expect(guide.cue).toBe('Land')
  ship.command('Land')
  for (let i = 0; i < 1000 && !ship.landed; i++) fly(1)
  expect(ship.landed).toBe(true)
  expect(guide.complete).toBe(false)
  ship.liftOff()
  for (let i = 0; i < 50 && !guide.complete; i++) fly(1)
  expect(guide.complete).toBe(true)
  guide.start('Navigation', ship)
  fly(5)
  expect(guide.cue).toBe('Jump')
  expect(ship.hovering).toBe(true)
  expect(ship.jumpTime).toBe(0)
  expect(ship.rate).toBe(100)
  ship.jump()
  fly(45)
  expect(guide.cue).toBe('Next target')
  ship.select(1)
  fly(1)
  expect(guide.cue).toBe('Face target')
  ship.command('Face target')
  const order = ship.autopilot
  fly(1)
  guide.stop()
  expect(ship.autopilot).toBe(order)
})
