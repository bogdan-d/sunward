import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import type { BodyId } from '../src/data/bodies.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { LANCES, MELTDOWN, obstruction } from '../src/sim/nightforge.ts'
import { Ship } from '../src/sim/ship.ts'
import { LANCE } from '../src/sim/weapons.ts'
import { World } from '../src/sim/world.ts'

function pilot(at: BodyId = 'mars', arcade = true) {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, at), { forge } = ship
  ship.arcade.enabled = arcade
  const fly = (seconds: number, until = () => false) => {
    let t = 0
    for (; t < seconds && !until(); t += .1) ship.step(.1)
    return t
  }
  const summon = (id: BodyId) => {
    ship.target = world.get(id)
    forge.summon()
    fly(2.2)
  }
  return { ship, world, forge, fly, summon }
}

test('any world in between blocks the beam, and one behind the target does not', () => {
  const { world } = pilot()
  const moon = world.get('moon'), earth = world.get('earth')
  const beyond = moon.position.clone().sub(earth.position)
  expect(obstruction(world, earth.position.clone().sub(beyond), moon)).toBe(earth)
  expect(obstruction(world, earth.position.clone().addScaledVector(beyond, 1.5), moon)).toBeUndefined()
})

test('the station takes a clear post, breaks the world and leaves the pilot beside the debris', () => {
  for (const arcade of [true, false]) {
    const { ship, world, forge, fly, summon } = pilot('mars', arcade)
    summon('earth')
    expect(forge.station!.gap(ship)).toBeLessThan(400)
    expect(forge.block('Nightforge')).toBe('')
    const start = world.get('earth').position.clone()
    forge.fire('Nightforge')
    const seconds = fly(30, () => !!forge.wreck)
    const { charge, burn } = LANCES.Nightforge
    expect(seconds).toBeCloseTo(charge + burn + MELTDOWN, 0)
    expect(world.get('earth').exists).toBe(false)
    expect(world.get('moon').exists).toBe(true)
    expect(ship.host.exists && ship.target.exists).toBe(true)
    expect(forge.wreck!.position.distanceTo(start)).toBeLessThan(1000)
    const near = forge.wreck!.range(ship)
    fly(20)
    // Coasting or in Arcade, the pilot keeps station with the cloud rather than with the Sun.
    expect(Math.abs(forge.wreck!.range(ship) - near)).toBeLessThan(500)
    // The engines still answer. Arcade crosses the debris in seconds, then stops beside it.
    const from = ship.position.clone().sub(forge.wreck!.position)
    ship.thrust.z = -1
    fly(4)
    ship.thrust.z = 0
    fly(4)
    const moved = ship.position.clone().sub(forge.wreck!.position).distanceTo(from)
    expect(moved).toBeGreaterThan(arcade ? 6378 : .05)
    const stopped = forge.wreck!.range(ship)
    fly(5)
    if (arcade) expect(Math.abs(forge.wreck!.range(ship) - stopped)).toBeLessThan(500)
  }
})

test('the ship lance takes longer, waits for the bow and cools when interrupted', () => {
  const { ship, world, forge, fly } = pilot('mars')
  ship.command(null)
  forge.fire('Asteria')
  fly(8, () => forge.firing)
  fly(4)
  const { heat } = forge.wound!
  expect(heat).toBeGreaterThan(.1)
  expect(heat).toBeLessThan(.4)
  // Look away: the beam stops and the core loses heat. Looking back resumes the same shot.
  ship.attitude.multiply(ship.attitude.clone().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI))
  fly(2)
  expect(forge.firing).toBe(false)
  expect(forge.wound!.heat).toBeLessThan(heat)
  ship.faceTarget()
  const seconds = fly(40, () => !!forge.wreck)
  expect(seconds).toBeGreaterThan(LANCES.Nightforge.burn * 2)
  expect(world.get('mars').exists).toBe(false)
})

test('a world drifting into the line holds fire', () => {
  const { ship, world, forge, summon } = pilot()
  summon('earth')
  ship.target = world.get('sun')
  const station = forge.station!, sun = world.get('sun')
  // Put Earth squarely between the station and the Sun.
  const away = world.get('earth').position.clone().sub(sun.position).setLength(30000)
  station.moor(world, away)
  expect(forge.block('Nightforge')).toContain('Earth blocks')
  forge.fire('Nightforge')
  expect(forge.shot).toBeUndefined()
})

test('the Sun can be destroyed and the flight carries on', () => {
  const { ship, world, forge, fly, summon } = pilot()
  summon('sun')
  forge.fire('Nightforge')
  fly(30, () => !!forge.wreck)
  expect(world.get('sun').exists).toBe(false)
  fly(5)
  expect(ship.position.toArray().every(Number.isFinite)).toBe(true)
  expect(ship.destinations.length).toBeGreaterThan(5)
  ship.lab.run('Reset flight')
  expect(world.get('sun').exists).toBe(true)
  expect(ship.forge.active).toBe(false)
})

test('a pilot standing on the target cannot destroy it, and a black hole swallows the beam', () => {
  const { ship, forge } = pilot('moon')
  Object.defineProperty(ship, 'landed', { value: true })
  expect(forge.block('Nightforge')).toBe('Leave Moon first.')
  const other = pilot()
  other.ship.lab.run('Replace Sun')
  expect(other.forge.block('Asteria')).toContain('swallow')
})

test('a save keeps the station on post and the destroyed world gone', () => {
  const { ship, forge, fly, summon } = pilot()
  summon('mars')
  forge.fire('Nightforge')
  expect(() => saveFlight(ship)).toThrow()
  fly(30, () => !!forge.wreck)
  ship.paused = true
  const restored = resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  expect(restored.world.get('mars').exists).toBe(false)
  expect(restored.forge.station!.position.distanceTo(forge.station!.position)).toBeLessThan(1)
})

const reload = (ship: Ship) => {
  ship.paused = true
  return resumeFlight(new World(), readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
}

test('a station that outlives its world can still be docked with, saved and restored', () => {
  const { ship, forge, fly, summon } = pilot()
  summon('earth')
  forge.fire('Nightforge')
  fly(30, () => !!forge.wreck)
  const aurora = ship.traffic.find(c => c.name === 'Aurora')!
  ship.track(aurora)
  ship.jump(aurora)
  fly(3)
  ship.dock(aurora)
  fly(120, () => !!ship.moored)
  expect(ship.moored).toBe(aurora)
  const restored = reload(ship)
  expect(restored.moored?.name).toBe('Aurora')
  expect(restored.traffic.filter(c => !c.lost).length).toBe(ship.traffic.filter(c => !c.lost).length)
})

test('losing Jupiter after The Last Light leaves the save readable', () => {
  const { ship, forge, fly, summon } = pilot()
  ship.missions.light.start(ship)
  fly(3)
  summon('jupiter')
  forge.fire('Nightforge')
  fly(30, () => !!forge.wreck)
  const restored = reload(ship)
  expect(restored.world.get('jupiter').exists).toBe(false)
  expect(restored.missions.light.port?.name).toBe('Faraday')
})

test('a wormhole that loses either mouth lets the ship out beside the other', () => {
  for (const lost of ['earth', 'saturn'] as const) {
    const { ship, forge, fly, summon } = pilot()
    summon(lost)
    forge.fire('Nightforge')
    fly(3)
    ship.openWormhole('earth')
    fly(30, () => !!forge.wreck)
    fly(3)
    expect(ship.impact).toBeNull()
    expect(ship.wormhole).toBeUndefined()
    expect(ship.jumpTime).toBe(0)
    const refuge = ship.world.get(lost === 'earth' ? 'saturn' : 'earth')
    expect(ship.position.distanceTo(refuge.position)).toBeLessThan(10 * refuge.body.radius)
  }
})

test('the ship lance fires from its own key or as an armed weapon, says why it cannot, and stays out of battles', () => {
  const { ship, world, forge, fly } = pilot('mars'), guns = ship.weapons
  ship.target = world.get('mars')
  forge.trigger()
  expect(forge.shot?.source).toBe('Asteria')
  forge.trigger()
  expect(forge.shot).toBeUndefined()

  guns.select(LANCE)
  // Waiting is not news, so ship warnings keep the status line.
  expect(forge.status).toBe('')
  expect(guns.status).toContain('Ready')
  guns.fire(true)
  fly(3)
  // Holding the trigger is one press.
  expect(forge.firing).toBe(true)
  expect(guns.stats.weapons.Laser.fired).toBe(0)
  guns.fire(false)
  fly(.2)
  expect(forge.firing).toBe(true)
  guns.fire(true)
  guns.fire(false)
  fly(.2)
  expect(forge.shot).toBeUndefined()

  // Safing or switching weapons puts the lance out with them.
  for (const change of [() => guns.safe(), () => guns.cycle()]) {
    guns.select(LANCE)
    guns.fire(true)
    guns.fire(false)
    fly(3)
    expect(forge.firing).toBe(true)
    change()
    expect(forge.shot).toBeUndefined()
  }

  guns.toggleDrill()
  expect(guns.selected).toBe('Laser')
  guns.select(LANCE)
  for (let i = 0; i < 4; i++) {
    guns.cycle()
    expect(guns.selected).not.toBe(LANCE)
  }
  forge.trigger()
  expect(forge.shot).toBeUndefined()
  expect(forge.status).toContain('End combat training first.')
  guns.safe()
  fly(3.2)
  expect(forge.status).not.toContain('training')
})

test('the lance turns the bow to its world even while the pilot tracks a station', () => {
  const { ship, world, forge, fly } = pilot('earth'), earth = world.get('earth')
  const station = ship.traffic.find(t => t.host === earth)!
  ship.target = earth
  ship.contact = station
  // Beside the station, with Earth square to the line between them.
  const up = station.position.clone().sub(earth.position)
  ship.position.copy(station.position).add(new Vector3(0, 1, 0).cross(up).setLength(5000))
  ship.velocity.copy(station.velocity)
  ship.attitude.setFromUnitVectors(new Vector3(0, 0, -1), up.normalize())
  forge.trigger()
  fly(8)
  expect(forge.firing).toBe(true)
  expect(ship.contact).toBe(station)
})
