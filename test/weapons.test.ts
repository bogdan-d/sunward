import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { saveBlock } from '../src/sim/flight-save.ts'
import { Ship } from '../src/sim/ship.ts'
import { SLUG_SPEED, TUBES } from '../src/sim/weapons.ts'
import { World } from '../src/sim/world.ts'

function flight(home: 'earth' | 'sun' = 'earth') {
  const world = new World()
  world.update(9800, true)
  const ship = new Ship(world, home)
  ship.setArcade(true)
  return ship
}

function fly(ship: Ship, seconds: number, fps = 60) {
  for (let i = 0; i < Math.round(seconds * fps); i++) ship.step(1 / fps)
}

test('drill follows the starting orbit at 100×, waits for the pilot, and uses a separate practice shield', () => {
  const ship = flight(), control = flight(), guns = ship.weapons
  ship.rate = control.rate = 100
  guns.toggleDrill()
  fly(ship, 6, 20)
  expect(guns.guard).toBe(100)
  expect(guns.bolts).toHaveLength(0)
  expect(guns.lock).toBe(guns.drones[0]!)
  guns.fire(true)
  guns.fire(false)
  fly(ship, 18, 20)
  fly(control, 24, 20)
  expect(guns.result).toBe('Shields down')
  expect(guns.stats.received).toBe(100)
  expect(ship.systems.shield).toBe(1)
  expect(ship.systems.hull).toBe(1)
  expect(ship.rate).toBe(100)
  expect(ship.position.distanceTo(control.position)).toBeLessThan(1e-6)
  guns.toggleDrill()
  expect(guns.guard).toBe(100)
  expect(guns.remaining).toBe(3)
  expect(guns.bolts).toHaveLength(0)
})

test('the laser strips shields, then a guided missile follows its target after the pilot turns away', () => {
  const ship = flight(), guns = ship.weapons
  guns.toggleDrill()
  const lead = guns.drones[0]!
  guns.fire(true)
  fly(ship, 0.5)
  expect(lead.shield).toBe(0)
  expect(lead.hull).toBeGreaterThan(90)
  guns.fire(false)
  guns.select('Missiles')
  guns.fire(true)
  guns.fire(false)
  ship.step(0.01)
  ship.steer(0, 0.7)
  fly(ship, 0.2)
  expect(guns.lock).toBeUndefined()
  expect(lead.hull).toBeGreaterThan(0)
  fly(ship, 1)
  expect(guns.launches).toBe(1)
  expect(lead.hull).toBe(0)
  expect(guns.remaining).toBe(2)
})

test('a tap throws one slug, holding repeats, and a slug cannot skip a drone in one frame', () => {
  for (const fps of [10, 72]) {
    const ship = flight(), guns = ship.weapons
    guns.select('Railgun')
    guns.toggleDrill()
    guns.fire(true)
    guns.fire(false)
    fly(ship, 1, fps)
    expect(guns.stats.weapons.Railgun).toEqual({ fired: 1, hits: 1 })
    expect(guns.drones[0]!.shield).toBe(26)
    // Part of a slug always gets through the shield.
    expect(guns.drones[0]!.hull).toBeCloseTo(100 - 62 * 0.3)
    expect(guns.bolts.some(b => b.kind === 'Railgun')).toBe(false)
    guns.fire(true)
    fly(ship, 1.05, fps)
    expect(guns.slugs).toBeGreaterThanOrEqual(3)
  }
})

test('the pilot can dodge an inbound shot and face a drone without changing navigation target', () => {
  const ship = flight(), guns = ship.weapons, destination = ship.target
  guns.toggleDrill()
  guns.fire(true)
  guns.fire(false)
  fly(ship, 2)
  expect(guns.bolts.some(b => b.kind === 'Return fire')).toBe(true)
  ship.thrust.x = 1
  fly(ship, 0.5)
  ship.thrust.x = 0
  ship.faceTarget()
  fly(ship, 0.8)
  expect(guns.guard).toBe(100)
  expect(guns.lock).toBeDefined()
  expect(ship.target).toBe(destination)
})

test('pause releases the trigger, changing weapons cannot bypass cooling, and jumping clears combat', () => {
  const ship = flight(), guns = ship.weapons
  guns.toggleDrill()
  guns.fire(true)
  fly(ship, 3.6)
  expect(guns.hot).toBe(true)
  guns.select('Railgun')
  guns.fire(true)
  fly(ship, 0.3)
  expect(guns.slugs).toBe(0)
  ship.paused = true
  const heat = guns.heat
  fly(ship, 1)
  expect(guns.heat).toBe(heat)
  ship.paused = false
  fly(ship, 3)
  expect(guns.hot).toBe(false)
  expect(guns.slugs).toBe(0)
  guns.fire(true)
  fly(ship, 0.05)
  ship.jump()
  expect(guns.drill).toBe(false)
  expect(guns.selected).toBeNull()
  expect(guns.bolts).toHaveLength(0)
  fly(ship, 2.5)
  expect(guns.slugs).toBe(1)
})

test('Kestrel holds fire across the mothership and can turn to engage the deployed drones', () => {
  const ship = flight(), guns = ship.weapons
  ship.launch()
  guns.toggleDrill()
  guns.fire(true)
  fly(ship, 0.25)
  expect(guns.blockedBy).toBe('Asteria')
  expect(guns.heat).toBe(0)
  ship.faceTarget()
  fly(ship, 1)
  expect(guns.beaming).toBe(true)
  expect(guns.lock?.hull).toBeLessThan(100)
  expect(ship.carrier.hull).toBe(1)
})

test('the Vesta field loses only the intercepted rock and the real Vesta is unchanged', () => {
  const ship = flight(), guns = ship.weapons
  ship.flyField()
  fly(ship, 2.2)
  const field = ship.field!, radius = field.host.body.radius
  const active = field.rocks.filter(r => r.radius).length
  guns.select('Laser')
  guns.fire(true)
  fly(ship, 0.1)
  const rock = guns.lock!
  expect(rock.hull).toBePositive()
  // It is 68 km away, far out of focus.
  expect(guns.status).toBe('Unfocused')
  rock.hull = 5
  fly(ship, 1)
  expect(rock.radius).toBe(0)
  expect(field.rocks.filter(r => r.radius)).toHaveLength(active - 1)
  expect(field.host.body.radius).toBe(radius)
})

test('a duel replaces the drones and preserves navigation, time rate and ship health on defeat', () => {
  const ship = flight(), guns = ship.weapons, destination = ship.target
  ship.rate = 100
  guns.toggleDrill()
  guns.select('Missiles')
  guns.fire(true)
  fly(ship, 0.1)
  guns.toggleDrill('fighter')
  fly(ship, 4)
  expect(guns.drones).toHaveLength(0)
  expect(guns.bolts).toHaveLength(0)
  expect(guns.lock).toBe(guns.fighter!)
  expect(guns.guard).toBe(100)
  expect(saveBlock(ship)).toBeTruthy()
  guns.fire(true)
  guns.fire(false)
  fly(ship, 30, 20)
  expect(guns.result).toBe('Shields down')
  expect(ship.target).toBe(destination)
  expect(ship.rate).toBe(100)
  expect(ship.systems.hull).toBe(1)
  expect(ship.systems.shield).toBe(1)
  guns.toggleDrill('fighter')
  expect(guns.guard).toBe(100)
  expect(guns.result).toBe('')
  guns.safe()
  expect(saveBlock(ship)).toBe('')
  expect(guns.bearing).toBeUndefined()
})

test('a pilot tracking Shrike can destroy it and clear incoming fire', () => {
  const ship = flight(), guns = ship.weapons
  guns.toggleDrill('fighter')
  guns.fire(true)
  for (let frame = 0; frame < 60 * 15 && !guns.result; frame++) {
    if (frame % 20 === 0) ship.faceTarget()
    if (!guns.fighter!.shield) guns.select('Missiles')
    ship.step(1 / 60)
  }
  expect(guns.result).toBe('Duel won')
  expect(guns.stats.dealt).toBeCloseTo(390)
  expect(guns.explosions).toBe(1)
  expect(guns.bolts).toHaveLength(0)
  expect(guns.target).toBeUndefined()
  expect(guns.beaming).toBe(false)
})

test('fighter difficulty changes reaction and lead without changing the ships', () => {
  const first: number[] = []
  for (const level of ['Cadet', 'Standard', 'Veteran'] as const) {
    const ship = flight(), guns = ship.weapons
    guns.difficulty = level
    guns.toggleDrill('fighter')
    guns.cycleDifficulty()
    expect(guns.fighter!.difficulty).toBe(level)
    expect(guns.fighter!.shield + guns.fighter!.hull).toBe(390)
    ship.thrust.x = 1
    guns.fire(true)
    guns.fire(false)
    for (let i = 0; i < 216 && !guns.bolts.length; i++) ship.step(1 / 72)
    expect(guns.bolts[0]?.kind).toBe('Enemy rocket')
    first.push(guns.time)
    fly(ship, 1.5, 72)
    expect(guns.guard).toBe(level === 'Cadet' ? 100 : 80)
  }
  expect(first[0]!).toBeGreaterThan(first[1]!)
  expect(first[1]!).toBeGreaterThan(first[2]!)
})

test('laser accuracy measures time on target across frame rates and excludes standby and pause', () => {
  const ship = flight(), guns = ship.weapons
  guns.toggleDrill('fighter')
  fly(ship, 2)
  guns.fire(true)
  fly(ship, 0.5, 72)
  ship.paused = true
  fly(ship, 1)
  ship.paused = false
  ship.steer(0, 0.9)
  guns.fire(true)
  fly(ship, 0.5, 10)
  expect(guns.stats.seconds).toBeCloseTo(1)
  expect(guns.stats.weapons.Laser.fired).toBeCloseTo(1)
  expect(guns.stats.weapons.Laser.hits).toBeCloseTo(0.5)
  expect(guns.stats.dealt).toBeCloseTo(67.5)
})

test('a missile scores once across a group, caps damage at remaining health and freezes the report until retry', () => {
  const ship = flight(), guns = ship.weapons
  guns.toggleDrill()
  for (const d of guns.drones) {
    d.at.copy(guns.drones[0]!.at)
    d.hull = 12
    d.shield = 0
  }
  guns.select('Missiles')
  guns.fire(true)
  guns.fire(false)
  ship.step(1 / 60)
  guns.select('Railgun')
  fly(ship, 1)
  expect(guns.result).toBe('Drill complete')
  expect(guns.stats.dealt).toBe(36)
  expect(guns.stats.weapons.Missiles).toEqual({ fired: 1, hits: 1 })
  expect(guns.stats.weapons.Railgun.hits).toBe(0)
  const elapsed = guns.stats.seconds
  expect(elapsed).toBeLessThan(1)
  fly(ship, 2)
  expect(guns.stats.seconds).toBe(elapsed)
  guns.toggleDrill()
  expect(guns.stats.seconds).toBe(0)
  expect(guns.stats.dealt).toBe(0)
  expect(guns.stats.weapons.Missiles.fired).toBe(0)
  expect(guns.launches).toBe(1)
})

test('Shrike leads a steady strafe, but changing course after launch dodges the shot', () => {
  for (const dodge of [false, true]) {
    const ship = flight(), guns = ship.weapons
    ship.thrust.x = 1
    guns.toggleDrill('fighter')
    guns.fire(true)
    guns.fire(false)
    for (let i = 0; i < 180 && !guns.bolts.length; i++) ship.step(1 / 60)
    expect(guns.bolts[0]?.kind).toBe('Enemy rocket')
    expect(guns.threat).toBe(guns.bolts[0]!)
    const eta = guns.timeToImpact
    expect(eta).toBeGreaterThan(0.25)
    if (dodge) ship.thrust.x = -1
    fly(ship, 0.25)
    if (dodge) {
      expect(guns.threat).toBeUndefined()
      expect(guns.bolts[0]?.kind).toBe('Enemy rocket')
    } else expect(guns.timeToImpact).toBeCloseTo(eta - 0.25, 1)
    fly(ship, 1.55)
    expect(guns.hits).toBe(dodge ? 0 : 1)
  }
})

test('only live collision courses warn, and a hit stays on the correct side as the pilot turns', () => {
  const ship = flight(), guns = ship.weapons
  ship.attitude.identity()
  guns.toggleDrill()
  const shot = (at: Vector3, velocity: Vector3, life = 3) => {
    const bolt = { kind: 'Enemy rocket' as const, at, velocity, life }
    guns.bolts.push(bolt)
    return bolt
  }
  shot(new Vector3(0, 0, 0.5), new Vector3(0, 0, 1)) // receding
  shot(new Vector3(0.26, 0, 0.5), new Vector3(0, 0, -1)) // misses
  shot(new Vector3(0, 0, -2), new Vector3(0, 0, 1), 0.3) // expires
  ship.step(0.1)
  expect(guns.threat).toBeUndefined()
  const near = shot(new Vector3(-1, 0, 0), new Vector3(1, 0, 0))
  shot(new Vector3(0, 0, 2), new Vector3(0, 0, -1))
  ship.step(0.1)
  expect(guns.threat).toBe(near)
  expect(guns.timeToImpact).toBeCloseTo(0.65, 8)
  expect(guns.warning.x).toBeCloseTo(-1)
  ship.paused = true
  fly(ship, 1)
  expect(guns.timeToImpact).toBeCloseTo(0.65, 8)
  ship.paused = false
  fly(ship, 0.7, 10)
  expect(guns.hits).toBe(1)
  expect(guns.warning.x).toBeCloseTo(-1)
  ship.steer(0, Math.PI / 2)
  ship.step(0.1)
  expect(guns.warning.z).toBeCloseTo(-1)
  fly(ship, 0.4)
  expect(guns.warning.x).toBeCloseTo(-1)
  guns.safe()
  expect(guns.warning.length()).toBe(0)
  expect(guns.threat).toBeUndefined()
  expect(guns.timeToImpact).toBe(Infinity)
})

test('Shrike can pass behind the pilot in a 100× solar orbit and a single VR turn gives control back', () => {
  const ship = flight('sun'), guns = ship.weapons
  ship.setArcade(false)
  ship.rate = 100
  const bow = new Vector3(0, 0, -1).applyQuaternion(ship.attitude)
  guns.toggleDrill('fighter')
  guns.fire(true)
  guns.fire(false)
  for (let i = 0; i < 200 && !guns.bolts.some(b => b.at.dot(bow) < 0); i++) ship.step(1 / 20)
  expect(guns.bolts.some(b => b.at.dot(bow) < 0)).toBe(true)
  expect(guns.lock).toBeUndefined()
  ship.setArcade(true)
  ship.faceTarget()
  for (let i = 0; i < 72 * 4 && ship.arcade.facing; i++) ship.step(1 / 72, true)
  expect(ship.arcade.facing).toBe(false)
  expect(guns.lock).toBe(guns.fighter!)
  expect(ship.rate).toBe(100)
})

test('a wounded Shrike withdraws, recovers only shields, and stops recharging when hit', () => {
  const ship = flight(), guns = ship.weapons
  guns.toggleDrill('fighter')
  const fighter = guns.fighter!, initial = fighter.at.length()
  guns.fire(true)
  fly(ship, 0.75)
  ship.faceTarget()
  fly(ship, 0.65)
  guns.fire(false)
  const damagedHull = fighter.hull
  expect(fighter.shield).toBe(0)
  fly(ship, 3.2)
  const far = fighter.at.length(), recovered = fighter.shield
  expect(far).toBeGreaterThan(initial)
  expect(recovered).toBePositive()
  expect(fighter.hull).toBe(damagedHull)
  ship.faceTarget()
  fly(ship, 0.2)
  guns.fire(true)
  guns.fire(false)
  fly(ship, 0.3)
  const stopped = fighter.shield
  expect(stopped).toBeLessThan(recovered)
  fly(ship, 1)
  expect(fighter.shield).toBe(stopped)
  fly(ship, 3)
  expect(fighter.at.length()).toBeLessThan(far)
})

test('a squadron holds formation until challenged and staggers shots from both sides', () => {
  const ship = flight(), guns = ship.weapons
  guns.fighterCount = 3
  guns.toggleDrill('fighter')
  const [lead, left, right] = guns.fighters
  ship.thrust.z = 1
  fly(ship, 10, 20)
  ship.thrust.z = 0
  fly(ship, 2)
  expect(guns.bolts).toHaveLength(0)
  expect(lead!.at.distanceTo(left!.at)).toBeGreaterThan(1)
  expect(lead!.at.distanceTo(right!.at)).toBeGreaterThan(1)
  const axis = new Vector3(1, 0, 0).applyQuaternion(ship.attitude)
  const shots = new Set<typeof guns.bolts[number]>(), launches: number[] = [], sides: number[] = []
  guns.fire(true)
  guns.fire(false)
  for (let i = 0; i < 5 * 72; i++) {
    ship.step(1 / 72, true)
    for (const b of guns.bolts) if (!shots.has(b)) {
      shots.add(b)
      launches.push(guns.stats.seconds)
      sides.push(b.at.dot(axis))
    }
  }
  expect(launches.length).toBeGreaterThanOrEqual(3)
  expect(launches[1]! - launches[0]!).toBeGreaterThan(0.5)
  expect(launches[2]! - launches[1]!).toBeGreaterThan(0.5)
  expect(Math.min(...sides)).toBeLessThan(-1)
  expect(Math.max(...sides)).toBeGreaterThan(1)
})

test('a wingmate intercepts the laser aimed at a recharging fighter without stealing the pin', () => {
  const ship = flight(), guns = ship.weapons
  guns.fighterCount = 2
  guns.toggleDrill('fighter')
  const lead = guns.fighters[0]!, escort = guns.fighters[1]!
  guns.toggleTracking()
  guns.fire(true)
  fly(ship, 1.3)
  guns.fire(false)
  fly(ship, 2.7)
  expect(lead.tactic).toBe('Recharging')
  expect(escort.tactic).toBe('Covering')
  expect(guns.screenedBy).toBe(escort)
  const recovering = lead.shield, covering = escort.shield
  guns.fire(true)
  fly(ship, 0.15)
  expect(escort.shield).toBeLessThan(covering)
  expect(lead.shield).toBeGreaterThan(recovering)
  expect(guns.pinned).toBe(lead)
  guns.nextTarget()
  expect(guns.pinned).toBe(escort)
  expect(guns.screenedBy).toBeUndefined()
})

test('fighter numbers survive a breakup and the battle ends only after the last kill', () => {
  const ship = flight(), guns = ship.weapons, destination = ship.target
  guns.fighterCount = 3
  guns.toggleDrill('fighter')
  for (const f of guns.fighters) { f.shield = 0; f.hull = 0.5 }
  function finishTarget() {
    ship.faceTarget()
    fly(ship, 0.5)
    guns.fire(true)
    ship.step(1 / 60)
    guns.release()
  }
  guns.nextTarget()
  expect(guns.enemyName).toBe('Shrike 02')
  finishTarget()
  expect(guns.remaining).toBe(2)
  expect(guns.pinned).toBeUndefined()
  expect(guns.wreckage.some(w => w.slot === 1 && w.attitude.equals(guns.fighters[1]!.attitude))).toBe(true)
  const name = guns.enemyName
  guns.nextTarget()
  expect([name, guns.enemyName].sort()).toEqual(['Shrike 01', 'Shrike 03'])
  finishTarget()
  expect(guns.remaining).toBe(1)
  expect(guns.result).toBe('')
  finishTarget()
  expect(guns.result).toBe('Squadron down')
  expect(guns.bolts).toHaveLength(0)
  expect(guns.enemy).toBeUndefined()
  expect(ship.target).toBe(destination)
  guns.toggleDrill('fighter')
  expect(guns.remaining).toBe(3)
  expect(guns.stats.dealt).toBe(0)
})

test('a boosted strafe cannot drag a manual VR turn past half a revolution', () => {
  const ship = flight(), guns = ship.weapons
  ship.arcade.speed = 4
  guns.toggleDrill('fighter')
  guns.fire(true)
  guns.fire(false)
  fly(ship, 2.1)
  ship.thrust.x = -1
  ship.boost = true
  ship.faceTarget()
  let travel = 0
  const previous = ship.attitude.clone()
  for (let i = 0; i < 72 * 4; i++) {
    ship.step(1 / 72, true)
    travel += ship.attitude.angleTo(previous)
    previous.copy(ship.attitude)
  }
  expect(travel).toBeGreaterThan(0.1)
  expect(travel).toBeLessThanOrEqual(Math.PI + 1e-5)
  expect(ship.arcade.facing).toBe(false)
})

test('a pinned drone survives a rear pass, skips dead targets and never retargets navigation', () => {
  const ship = flight(), guns = ship.weapons, destination = ship.target
  ship.rate = 100
  guns.toggleDrill()
  guns.nextTarget()
  const second = guns.drones[1]!
  ship.step(1 / 60)
  expect(guns.target).toBe(second)
  expect(guns.lock).toBeUndefined() // another drone is directly on the bow
  ship.steer(0, Math.PI)
  guns.select('Missiles')
  fly(ship, 0.3)
  expect(guns.bearing).toBe(second.at)
  expect(guns.lock).toBeUndefined()
  ship.faceTarget()
  fly(ship, 1)
  expect(guns.lock).toBe(second)
  guns.select('Laser')
  guns.toggleTracking()
  guns.fire(true)
  fly(ship, 2.2)
  expect(second.hull).toBe(0)
  expect(guns.tracking).toBe(false)
  expect(guns.pinned).toBeUndefined()
  guns.nextTarget()
  expect(guns.pinned).toBe(guns.drones[2]!)
  guns.nextTarget()
  expect(guns.pinned).toBe(guns.drones[0]!)
  guns.togglePin()
  expect(guns.pinned).toBeUndefined()
  expect(ship.target).toBe(destination)
  expect(ship.rate).toBe(100)
})

test('a slug carries the ship’s motion, so the lead follows the relative motion', () => {
  const ship = flight(), guns = ship.weapons
  guns.toggleDrill('fighter')
  const fighter = guns.fighter!
  guns.togglePin()
  guns.fire(true)
  guns.fire(false)
  ship.thrust.x = 1
  fly(ship, 0.55)
  guns.select('Railgun')
  ship.faceTarget()
  fly(ship, 0.35)
  guns.fire(true)
  ship.step(1 / 72)
  const shot = guns.bolts.find(b => b.kind === 'Railgun')!
  const lead = guns.lead!, time = lead.length() / SLUG_SPEED
  expect(lead.distanceTo(fighter.at)).toBeGreaterThan(0.01)
  const drift = fighter.velocity.clone().sub(ship.arcade.velocity)
  expect(fighter.at.clone().addScaledVector(drift, time).distanceTo(lead)).toBeLessThan(1e-8)
  expect(shot.velocity.clone().sub(ship.arcade.velocity).multiplyScalar(time).distanceTo(lead)).toBeLessThan(1e-8)
  const radial = fighter.at.clone().normalize()
  expect(guns.rangeRate).toBeCloseTo(fighter.velocity.clone().sub(ship.arcade.velocity).dot(radial), 8)
  const shield = fighter.shield
  fly(ship, 0.4, 20)
  expect(fighter.shield).toBeLessThan(shield)
  guns.safe()
  expect(guns.lead).toBeUndefined()
})

test('Arcade tracking respects the wrist menu and a rear target, caps VR turns and yields to steering', () => {
  const ship = flight(), guns = ship.weapons
  guns.toggleDrill()
  guns.nextTarget()
  const start = ship.attitude.clone()
  guns.toggleTracking()
  ship.wristMenu = true
  ship.step(0.1, true)
  expect(ship.attitude.equals(start)).toBe(true)
  ship.wristMenu = false
  ship.step(0.1, true)
  expect(start.angleTo(ship.attitude)).toBeGreaterThan(0)
  expect(start.angleTo(ship.attitude)).toBeLessThan(0.04)
  ship.turn.y = -1
  ship.step(0.1, true)
  expect(guns.tracking).toBe(false)
  expect(guns.target).toBe(guns.drones[1]!)
  ship.turn.y = 0
  ship.steer(0, Math.PI)
  const aft = ship.attitude.clone()
  guns.toggleTracking()
  fly(ship, 1)
  expect(ship.attitude.equals(aft)).toBe(true)
  ship.setArcade(false)
  guns.toggleTracking()
  expect(guns.tracking).toBe(false)
})

test('four missiles leave in a ripple, then the tubes reload one at a time', () => {
  const ship = flight(), guns = ship.weapons
  guns.select('Missiles')
  guns.fire(true)
  fly(ship, 1.6)
  expect(guns.launches).toBe(TUBES)
  expect(guns.tubes).toBe(0)
  fly(ship, 0.2)
  expect(guns.launches).toBe(TUBES)
  expect(guns.status).toStartWith('Loading')
  guns.fire(false)
  fly(ship, 2.2)
  expect(guns.tubes).toBe(1)
  fly(ship, 6.5)
  expect(guns.tubes).toBe(TUBES)
})

test('a guided missile runs down a strafing Shrike at any frame rate', () => {
  for (const fps of [20, 72]) {
    const ship = flight(), guns = ship.weapons
    guns.toggleDrill('fighter')
    guns.select('Missiles')
    ship.thrust.x = 1
    guns.fire(true)
    guns.fire(false)
    const { fighter } = guns
    fly(ship, 2, fps)
    expect(fighter!.shield).toBeLessThan(150)
    expect(guns.stats.weapons.Missiles).toEqual({ fired: 1, hits: 1 })
  }
})

test('the laser spreads beyond its focus and cuts deeper while it stays on bare hull', () => {
  const burn = (range: number, seconds: number, shield: number) => {
    const ship = flight(), guns = ship.weapons
    guns.toggleDrill()
    const [drone] = guns.drones
    guns.drones.length = 1
    drone!.at.setLength(range)
    drone!.shield = shield
    guns.fire(true)
    // The first frame closes the range to a drone that has joined the fight.
    ship.step(1 / 60)
    const before = guns.stats.dealt
    drone!.at.setLength(range)
    ship.step(1 / 60)
    const first = guns.stats.dealt - before
    if (seconds) fly(ship, seconds)
    const last = guns.stats.dealt
    ship.step(1 / 60)
    return { first, last: guns.stats.dealt - last }
  }
  expect(burn(50, 0, 60).first / burn(20, 0, 60).first).toBeCloseTo(0.25, 1)
  const cut = burn(4, 0.6, 0)
  expect(cut.last).toBeGreaterThan(1.4 * cut.first)
})

test('the laser and a missile blast shoot down rockets, a slow drone round gets through', () => {
  const ship = flight(), guns = ship.weapons
  ship.attitude.identity()
  guns.select('Laser')
  const rocket = (kind: 'Enemy rocket' | 'Return fire') =>
    guns.bolts.push({ kind, at: new Vector3(0.05, 0, -3), velocity: new Vector3(0, 0, 3), life: 3 })
  rocket('Enemy rocket')
  guns.fire(true)
  fly(ship, 0.1)
  expect(guns.status).toBe('Intercepting')
  fly(ship, 1.2)
  expect(guns.intercepts).toBe(1)
  expect(guns.hits).toBe(0)
  rocket('Return fire')
  fly(ship, 1.2)
  expect(guns.hits).toBe(1)
})

test('a crippled Shrike turns and accelerates more slowly', () => {
  const speed = (hull: number) => {
    const ship = flight(), guns = ship.weapons
    guns.toggleDrill('fighter')
    guns.fighter!.hull = hull
    guns.fire(true)
    guns.fire(false)
    fly(ship, 0.1)
    return guns.fighter!.velocity.length()
  }
  expect(speed(60)).toBeLessThan(0.8 * speed(240))
})
