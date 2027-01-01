import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { body } from '../src/data/bodies.ts'
import { AXES, banded, bandsAt, Climb, COLLECTOR_KELVIN, coverage, FULL, kardashev, power, RADIUS, TODAY, TYPE_ONE, TYPE_TWO, whenCovered, WINDOW } from '../src/sim/climb.ts'
import { CELL, Collectors, DEEP, lot, ROW } from '../src/sim/collectors.ts'
import { besideRing, PORTS, RING, RingPort } from '../src/sim/orbital-ring.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { sourcesAt } from '../src/sim/light.ts'
import { Sandbox } from '../src/sim/sandbox.ts'
import { Ship } from '../src/sim/ship.ts'
import { World } from '../src/sim/world.ts'

const at = (ut: number, climb = new Climb()) => {
  const world = new World()
  world.climb = climb
  world.update(ut, true)
  return world
}

test('sixty years lead from today through Type I to the whole Sun, without a step on the way', () => {
  expect([TODAY, TYPE_ONE, TYPE_TWO].map(kardashev).map((k) => +k.toFixed(3))).toEqual([.73, 1, 2])
  expect(power(TYPE_TWO)).toBeCloseTo(FULL * 3.828e26, -24)
  for (const t of [TODAY, TYPE_ONE, TYPE_TWO]) expect(power(t + 1e-3) / power(t - 1e-3)).toBeCloseTo(1, 4)
  expect(coverage(whenCovered(.5))).toBeCloseTo(.5, 6)
  // Half of all the work falls into about the last year.
  expect(TYPE_TWO - whenCovered(.5)).toBeGreaterThan(300)
  expect(TYPE_TWO - whenCovered(.5)).toBeLessThan(500)
})

test('rings are laid one after another, each growing along its circle', () => {
  const arcs = (year: number) => bandsAt(TODAY + (year - 2027) * 365.25).map((b) => b.arc)
  expect(arcs(2047).every((a) => a === 0)).toBeTrue()
  expect(arcs(2050)[0]).toBeWithin(.2, .5)
  expect(arcs(2050)[1]).toBe(0)
  expect(arcs(2062).map((a) => a === 1 ? 'done' : a ? 'begun' : 'none')).toEqual(['done', 'done', 'done', 'done', 'begun', 'begun', 'none', 'none', 'none'])
  // The end of an unfinished ring is where its angle runs out.
  const [across, along] = AXES[0]!, on = (turn: number) => across.clone().multiplyScalar(Math.cos(turn)).addScaledVector(along, Math.sin(turn))
  const ut = TODAY + 23 * 365.25, end = arcs(2050)[0]! * 2 * Math.PI
  expect([banded(bandsAt(ut), on(end - .02)), banded(bandsAt(ut), on(end + .02)), banded(bandsAt(ut), on(end + .02), .05), banded(bandsAt(ut), on(end - .02), -.05)]).toEqual([true, false, true, false])
})

test('the widths of the bands add up to the share of the sky that is captured', () => {
  const p = new Vector3(), n = 20_000
  for (const share of [.12, .3, .5, .8]) {
    const ut = whenCovered(share)
    let hit = 0
    // A different spread of places from the one the widths were worked out with.
    for (let i = 0; i < n; i++) {
      const y = 2 * ((i * .7548776662) % 1) - 1, a = 2 * Math.PI * ((i * .5698402910) % 1), r = Math.sqrt(1 - y * y)
      if (banded(bandsAt(ut), p.set(r * Math.cos(a), y, r * Math.sin(a)))) hit++
    }
    // The thin threads of the youngest bands add a little.
    expect(hit / n).toBeGreaterThan(share / FULL - .01)
    expect(hit / n).toBeLessThan(share / FULL + .06)
  }
})

test('the finished swarm darkens every planet but Earth, whose daylight can be taken away too', () => {
  const world = at(TYPE_TWO), light = (id: 'earth' | 'moon' | 'mars' | 'jupiter' | 'mercury') => sourcesAt(world, world.get(id).position)[0]!.intensity
  expect(light('earth')).toBe(1)
  expect(light('moon')).toBe(1)
  expect(light('mercury')).toBeCloseTo(1 - FULL, 6)
  expect(light('jupiter')).toBeCloseTo(1 - FULL, 6)
  // On this very day Mars stands within 3° of the line from the Sun through Earth, in the same shaft of light.
  expect(light('mars')).toBe(1)
  // The gap is only as wide as it claims to be, and closer to the Sun than the swarm nothing changes.
  const beside = world.get('earth').position.clone().applyAxisAngle(new Vector3(0, 1, 0), WINDOW * 1.05)
  expect(sourcesAt(world, beside)[0]!.intensity).toBeCloseTo(1 - FULL, 6)
  expect(sourcesAt(world, beside.setLength(RADIUS * .9))[0]!.intensity).toBe(1)
  world.climb = new Climb({ window: false })
  expect(light('earth')).toBeCloseTo(1 - FULL, 6)
})

test('Earth freezes only when both daylight and the waste heat pass it by', () => {
  const celsius = (window: boolean, steered: boolean, years: number) => new Climb({ window, steered }).earth(TYPE_TWO + years * 365.25) - 273.15
  expect(celsius(true, true, 50)).toBeCloseTo(15, 0)
  expect(celsius(false, true, 3)).toBeLessThan(-40)
  // All the captured power leaves the swarm as infrared, so a dark Earth stays warm and a lit one gets twice the heat.
  expect(celsius(false, false, 50)).toBeGreaterThan(25)
  expect(celsius(true, false, 50)).toBeGreaterThan(70)
  // Radiating the Sun's output from a sphere of this size takes about this temperature.
  expect(COLLECTOR_KELVIN).toBeCloseTo(278.6 * Math.SQRT2 / Math.sqrt(.25), -1)
})

function aboard(ut = TYPE_TWO) {
  const world = at(ut), ship = new Ship(world, 'earth'), sun = world.get('sun')
  const out = new Vector3(1, 0, 0), ahead = new Vector3(0, 0, -1)
  ship.arrive(sun, out.multiplyScalar(RADIUS - 400), ahead.multiplyScalar(Math.sqrt(body('sun').gm! / RADIUS)))
  ship.arcade.enabled = true
  return { world, ship }
}

/** Where the ship is over the honeycomb, in cells. */
const over = (ship: Ship) => {
  const { anchor, phase, east, north } = ship.collectors, d = ship.position.clone().sub(anchor!.position)
  return [d.dot(east) / CELL + phase.x, d.dot(north) / CELL + phase.y] as const
}

test('a ship that stops among the collectors stays beside the same one as they circle the Sun', () => {
  const { ship } = aboard()
  ship.step(1 / 72)
  ship.arcade.hold()
  ship.step(1 / 72)
  const [x, y] = over(ship), height = ship.collectors.height(ship), start = ship.position.clone()
  ship.rate = 100
  for (let i = 0; i < 720; i++) ship.step(1 / 72)
  expect(ship.position.distanceTo(start)).toBeGreaterThan(50_000)
  expect(Math.hypot(over(ship)[0] - x, over(ship)[1] - y)).toBeLessThan(.01)
  expect(Math.abs(ship.collectors.height(ship) - height)).toBeLessThan(1)
})

/** Fly straight away from the Sun for some seconds, from a place over the honeycomb. */
function outward(x: number, y: number, seconds = 12) {
  const { world, ship } = aboard()
  ship.step(1 / 72)
  const { east, north } = ship.collectors
  ship.position.addScaledVector(east, x * CELL).addScaledVector(north, y * CELL)
  ship.step(1 / 72)
  ship.attitude.setFromUnitVectors(new Vector3(0, 0, -1), ship.collectors.out.clone())
  ship.thrust.set(0, 0, -1)
  for (let i = 0; i < 72 * seconds; i++) ship.step(1 / 72)
  return { world, ship, height: ship.collectors.height(ship) }
}

test('mirrors stop a ship, and it gets to the dark side through a gap', () => {
  const held: boolean[] = []
  for (let i = 0; i < 24; i++) {
    const x = .37 * i, y = .61 * (i % 7), { ship, height } = outward(x, y, 8)
    // Which cell that is over, as the shaders see it.
    const [cx, cy] = over(ship), below = Math.floor(cy / ROW), mirror = [below, below + 1].some((row) => {
      const odd = ((row % 2) + 2) % 2, column = 2 * Math.round(cx - odd / 2) + odd, u = Math.abs(cx - column / 2), v = Math.abs(cy - row * ROW)
      return Math.max(u, .5 * u + ROW * v) < .476 && lot(column, row) < Collectors.fill(1)
    })
    held.push(mirror)
    if (mirror) expect(height).toBeCloseTo(-DEEP, 1)
    else expect(height).toBeGreaterThan(200)
  }
  expect(held.filter(Boolean).length).toBeWithin(12, 24)
  // An empty cell, found the way the picture finds it.
  let gap: [number, number] | undefined
  const { ship } = aboard()
  ship.step(1 / 72)
  const [px, py] = over(ship)
  for (let r = 0; r < 30 && !gap; r++) for (let c = r % 2; c < 60 && !gap; c += 2) if (lot(c, r) >= Collectors.fill(1)) gap = [c / 2 - px, r * ROW - py]
  expect(outward(...gap!).height).toBeGreaterThan(200)
})

test('a hull that coasts into a mirror is thrown back and damaged', () => {
  const { ship } = aboard()
  ship.step(1 / 72)
  ship.setArcade(false)
  ship.systems.mode(true)
  ship.velocity.copy(ship.collectors.anchor!.velocity).addScaledVector(ship.collectors.out, 30)
  const shield = ship.systems.shield
  for (let i = 0; i < 72 * 30; i++) ship.step(1 / 72)
  expect(ship.collectors.height(ship)).toBeLessThan(0)
  expect(ship.systems.shield + ship.systems.hull).toBeLessThan(shield + 1)
})

test('nobody is held up where there are no mirrors', () => {
  // Over the pole of the first ring there is nothing yet in 2050, nor in the gap for Earth once all is finished.
  const above = aboard(TODAY + 23 * 365.25), clear = (s: Ship, d: Vector3) => {
    s.position.copy(d.normalize().multiplyScalar(RADIUS - 400))
    s.step(1 / 72)
    return [s.collectors.anchor, s.collectors.gap(s)]
  }
  expect(clear(above.ship, new Vector3(0, 1, 0))).toEqual([undefined, Infinity])
  const gap = aboard()
  expect(clear(gap.ship, gap.world.get('earth').position.clone())).toEqual([undefined, Infinity])
})

test('the heat of the swarm replaces the light it takes, except where it is steered away', () => {
  const world = at(TYPE_TWO + 3650, new Climb({ window: false })), share = (id: 'earth' | 'jupiter') => world.climb!.irradiance(world, world.get(id).position)
  expect(share('jupiter')).toBeCloseTo(1, 6)
  expect(share('earth')).toBeCloseTo(1 - FULL, 6)
  world.climb = new Climb({ steered: false })
  expect(share('earth')).toBeCloseTo(1 + FULL, 6)
})

test('lab encounters leave the timeline and resetting the flight returns to it', () => {
  const { world, ship } = aboard(), { climb } = world
  ship.lab.run('Planet formation')
  expect(world.climb).toBeNull()
  ship.lab.run('Reset flight')
  expect(world.climb).toBe(climb)
})

test('flying far along the swarm never makes the honeycomb jump', () => {
  const { ship } = aboard()
  ship.step(1 / 72)
  ship.thrust.set(1, 0, 0)
  let last = over(ship), anchor = ship.collectors.anchor!.position.clone(), moved = 0
  ship.arcade.speed = 4
  ship.boost = true
  for (let i = 0; i < 72 * 90; i++) {
    ship.step(1 / 72)
    const now = over(ship), step = Math.hypot(...now.map((v, k) => {
      const d = Math.abs(v - last[k]!), wrap = k ? 4096 * Math.sqrt(3) / 2 : 4096
      return Math.min(d, Math.abs(d - wrap))
    }))
    moved = Math.max(moved, step)
    last = now
    if (step > 1) break
  }
  expect(ship.position.distanceTo(anchor)).toBeGreaterThan(60_000)
  expect(moved).toBeLessThan(1)
})

test('a flight among the collectors comes back with the swarm and the choices about Earth', () => {
  const { world, ship } = aboard()
  world.climb = new Climb({ window: false })
  ship.step(1 / 72)
  const raw = JSON.parse(JSON.stringify(saveFlight(ship)))
  const other = new World(), copy = resumeFlight(other, readFlight(raw))
  expect([other.climb?.choices.window, other.climb?.choices.steered]).toEqual([false, true])
  copy.paused = false
  copy.step(1 / 72)
  expect(copy.collectors.anchor).toBeDefined()
  // Flights saved before there was a swarm open without one.
  delete raw.climb
  resumeFlight(other, readFlight(raw))
  expect(other.climb).toBeNull()
})

test('a slower pace or a broken Mercury moves the same stages to other dates', () => {
  const year = (climb: Climb, stage: number) => 2027 + (climb.when(stage) - TODAY) / 365.25
  const patient = new Climb({ patient: true }), cracked = new Climb({ cracked: TYPE_ONE })
  expect([TODAY, TYPE_ONE, TYPE_TWO].map((s) => Math.round(year(patient, s)))).toEqual([2027, 2127, 2327])
  // Forty years of work take two thirds of the time when nobody has to dig.
  expect(year(cracked, TYPE_TWO)).toBeCloseTo(2047 + 40 / 1.5, 1)
  for (const climb of [patient, cracked, patient.with({ cracked: patient.when(TYPE_ONE + 3000) })]) {
    for (const stage of [TODAY - 500, TODAY + 900, TYPE_ONE + 2000, TYPE_ONE + 9000, TYPE_TWO]) expect(climb.stage(climb.when(stage))).toBeCloseTo(stage, 5)
    expect(climb.coverage(climb.when(TYPE_TWO))).toBeCloseTo(FULL, 6)
    // Whatever the pace, Earth freezes in years, not in stages.
    expect(climb.with({ window: false }).earth(climb.when(TYPE_TWO) + 5 * 365.25)).toBeLessThan(230)
  }
})

test('changing the pace keeps Mercury broken at the same point of the story', () => {
  const broken = new Climb({ cracked: TYPE_ONE + 5000 })
  for (const [from, to] of [[broken, true], [broken.with({ patient: true }), false]] as const) {
    const next = from.with({ patient: to })
    expect(next.stage(next.choices.cracked!)).toBeCloseTo(from.stage(from.choices.cracked!), 5)
    for (const stage of [TYPE_ONE, TYPE_ONE + 4990, TYPE_ONE + 5010, TYPE_TWO]) expect(!!next.mercury(next.when(stage))).toBe(!!from.mercury(from.when(stage)))
  }
  expect(broken.with({ window: false }).choices.cracked).toBe(TYPE_ONE + 5000)
  expect(broken.with({ cracked: undefined }).choices.cracked).toBeUndefined()
  // Breaking it long before there is anyone to use the pieces changes nothing about today.
  expect(new Climb({ cracked: TODAY - 40_000 }).when(TODAY)).toBe(TODAY)
})

test('Mercury shrinks as the swarm grows, and the world shows what is left', () => {
  const world = at(whenCovered(.5)), { body: half } = world.get('mercury')
  expect(half.gm! / body('mercury').gm!).toBeCloseTo(.51, 2)
  expect(half.radius / body('mercury').radius).toBeCloseTo(Math.cbrt(.51), 2)
  world.update(TYPE_TWO, true)
  expect(world.climb!.remains(world.ut)).toBeCloseTo(.03, 6)
  world.climb = null
  world.update(TYPE_TWO, true)
  expect(world.get('mercury').body).toBe(body('mercury'))
  world.climb = new Climb({ cracked: TYPE_ONE })
  world.update(TYPE_ONE + 1, true)
  expect(world.get('mercury').exists).toBeFalse()
  world.update(TYPE_ONE - 1, true)
  expect(world.get('mercury').exists).toBeTrue()
})

test('breaking up Mercury in flight speeds up the timeline, and the flight can be saved', () => {
  const { world, ship } = aboard(TYPE_ONE + 3000), before = world.climb!.when(TYPE_TWO)
  for (let i = 0; i < 10; i++) ship.step(1 / 72)
  ship.shatter(world.get('mars'))
  expect(world.climb!.choices.cracked).toBeUndefined()
  ship.shatter(world.get('mercury'))
  expect(world.climb!.choices.cracked).toBe(world.ut)
  expect(world.climb!.when(TYPE_TWO)).toBeLessThan(before - 5 * 365)
  const raw = JSON.parse(JSON.stringify(saveFlight(ship))), other = new World()
  resumeFlight(other, readFlight(raw))
  expect(other.climb!.choices).toEqual(world.climb!.choices)
  raw.climb.cracked = 'soon'
  expect(() => readFlight(raw)).toThrow()
  // The flight set out before that happened, so a reset after loading it brings back a whole Mercury for good.
  const loaded = resumeFlight(other, readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  loaded.lab.run('Reset flight')
  expect(other.climb!.choices.cracked).toBeUndefined()
})

test('gravity takes over a mined Mercury as it is', () => {
  const world = at(TYPE_TWO + 50), left = world.climb!.mercury(world.ut)!
  world.states[3]!.lag = 1 // as while years fly by, when the sandbox looks up exact places for itself
  const sim = new Sandbox(world)
  expect(sim.find('mercury')!.radius).toBeCloseTo(left.radius, 6)
  expect(sim.find('mercury')!.gm).toBeCloseTo(left.gm!, 6)
  world.climb = new Climb({ cracked: TYPE_ONE })
  world.update(world.ut, true)
  expect(new Sandbox(world).has('mercury')).toBeFalse()
})

test('decades can fly by without the worlds whirling, and end up in their true places', () => {
  const world = at(TODAY + 1000), beat = 1 / 72, v = new Vector3(), last = new Map<string, Vector3>()
  const seen = () => (['earth', 'mercury', 'moon'] as const).map((id) => {
    const p = world.get(id).position.clone()
    if (id === 'moon') p.sub(world.get('earth').position)
    const turned = last.has(id) ? last.get(id)!.angleTo(p) * 180 / Math.PI / beat : 0
    last.set(id, p)
    return turned
  })
  const before = world.get('earth').spin.clone()
  world.beat = beat
  let ut = world.ut, most = 0, least = Infinity, whirl = 0
  for (let i = 0; i < 400; i++) {
    world.update(ut += 182.6 * beat, false, true)
    const spin = world.get('earth').spin.clone(), moved = seen()
    if (i > 1) {
      most = Math.max(most, ...moved)
      least = Math.min(least, ...moved)
      whirl = Math.max(whirl, spin.angleTo(before) * 180 / Math.PI / beat)
    }
    before.copy(spin)
  }
  // 18° a second on average, and half as much again for Mercury where its orbit brings it closest to the Sun.
  expect(most).toBeLessThan(30)
  expect(least).toBeGreaterThan(8)
  expect(whirl).toBeWithin(10, 30)
  // Slow down to real time and give them a few seconds to catch up.
  for (let i = 0; i < 72 * 6; i++) world.update(ut += beat / 86400, false, true)
  const truth = new World()
  truth.update(ut, true)
  for (const id of ['earth', 'mercury', 'moon'] as const) expect(v.subVectors(world.get(id).position, truth.get(id).position).length()).toBeLessThan(2000)
  expect(world.get('earth').spin.angleTo(truth.get('earth').spin)).toBeLessThan(.001)
})

test('a ship that stops beside the ring turns with it and does not race past', () => {
  const world = at(TYPE_ONE), ship = new Ship(world, 'earth'), earth = world.get('earth')
  const out = new Vector3(1, 0, 0).applyQuaternion(earth.spin), north = new Vector3(0, 1, 0).applyQuaternion(earth.spin)
  ship.arrive(earth, earth.position.clone().addScaledVector(out, earth.body.radius + RING.altitude + 30).addScaledVector(north, 30), world.motion('earth'))
  ship.arcade.enabled = true
  ship.arcade.hold()
  ship.step(1 / 72)
  const start = besideRing(ship)!
  ship.rate = 100
  for (let i = 0; i < 720; i++) ship.step(1 / 72)
  const end = besideRing(ship)!
  expect(Math.abs(end.along - start.along) * 46_000).toBeLessThan(.1)
  expect(end.up).toBeCloseTo(start.up, 1)
  ship.rate = 1
  ship.thrust.set(0, 0, -1)
  for (let i = 0; i < 72; i++) ship.step(1 / 72)
  expect(ship.arcade.velocity.length()).toBeLessThan(120)
})

/** Hovering over the ring at a lift, a little to the north. */
function besideLift(up: number, north: number, lift = 0) {
  const world = at(TYPE_ONE), ship = new Ship(world, 'earth'), earth = world.get('earth'), a = lift / RING.lifts * 2 * Math.PI
  const out = new Vector3(Math.cos(a), 0, -Math.sin(a)).applyQuaternion(earth.spin), pole = new Vector3(0, 1, 0).applyQuaternion(earth.spin)
  ship.arrive(earth, earth.position.clone().addScaledVector(out, earth.body.radius + RING.altitude + up).addScaledVector(pole, north), world.motion('earth'))
  ship.arcade.enabled = true
  ship.arcade.hold()
  ship.step(1 / 72)
  return { world, ship, out, pole }
}

test('the ring around Earth is solid from every side', () => {
  for (const [up, north] of [[40, 0], [-40, 3], [0, 60], [0, -60]] as const) {
    const { ship, out, pole } = besideLift(up, north, 1.5)
    ship.attitude.setFromUnitVectors(new Vector3(0, 0, -1), out.multiplyScalar(-up).addScaledVector(pole, -north).normalize())
    ship.thrust.set(0, 0, -1)
    for (let i = 0; i < 72 * 20; i++) ship.step(1 / 72)
    const here = besideRing(ship)!
    expect(Math.abs(here.up) > RING.thick / 2 || Math.abs(here.north) > RING.half).toBeTrue()
    // Still on the side it came from, right at the wall.
    expect(Math.sign(up || north)).toBe(Math.sign(up ? here.up : here.north))
  }
})

test('ships dock at a station on the ring, which stays over its lift', () => {
  const { world, ship } = besideLift(14, 2, PORTS[0][1]), port = ship.traffic.find((c) => c instanceof RingPort)!
  expect(port.name).toBe('Halo')
  ship.setArcade(false)
  ship.velocity.copy(port.velocity)
  ship.dock(port)
  expect(ship.docking).toBeDefined()
  for (let i = 0; i < 72 * 1200 && !ship.moored; i++) ship.step(1 / 72)
  expect(ship.moored).toBe(port)
  ship.rate = 100
  for (let i = 0; i < 720; i++) ship.step(1 / 72)
  const local = port.position.clone().sub(world.get('earth').position).applyQuaternion(world.get('earth').spin.clone().invert())
  expect(Math.atan2(-local.z, local.x)).toBeCloseTo(0, 6)
  expect(ship.position.distanceTo(port.position)).toBeLessThan(.2)
  // Before the ring is there, so are its stations.
  expect(new Ship(at(TODAY + 365), 'earth').traffic.some((c) => c instanceof RingPort)).toBeFalse()
})

test('a lift leads down to the sea and up again, and lets go at a touch', () => {
  const { world, ship } = besideLift(20, 30), earth = world.get('earth'), height = () => ship.position.distanceTo(earth.position) - earth.body.radius
  ship.rideLift()
  let fastest = 0, last = height()
  for (let i = 0; i < 72 * 51; i++) {
    ship.step(1 / 72)
    fastest = Math.max(fastest, Math.abs(height() - last) * 72)
    last = height()
  }
  expect(ship.ride).toBeUndefined()
  expect(height()).toBeWithin(.7, 2)
  // Nothing jumps on the way.
  expect(fastest).toBeLessThan(70)
  ship.rideLift()
  expect(ship.ride!.down).toBeFalse()
  for (let i = 0; i < 72 * 20; i++) ship.step(1 / 72)
  expect(height()).toBeGreaterThan(50)
  ship.thrust.set(0, 0, -1)
  ship.step(1 / 72)
  expect(ship.ride).toBeUndefined()
})

test('a lift can be taken from a hold or after undocking, and a jump ends the ride', () => {
  const { ship } = besideLift(14, 2), port = ship.traffic.find((c) => c instanceof RingPort)!
  ship.setAssist('hold')
  ship.rideLift()
  for (let i = 0; i < 72 * 20; i++) ship.step(1 / 72)
  expect(besideRing(ship)!.up).toBeLessThan(-50)
  ship.target = ship.world.get('mars')
  ship.jump()
  for (let i = 0; i < 72 * 3; i++) ship.step(1 / 72)
  expect(ship.ride).toBeUndefined()
  ship.target = ship.world.get('earth')
  ship.jump(port)
  for (let i = 0; i < 72 * 3; i++) ship.step(1 / 72)
  ship.dock(port)
  for (let i = 0; i < 72 * 1200 && !ship.moored; i++) ship.step(1 / 72)
  expect(ship.moored).toBe(port)
  ship.undock()
  ship.rideLift()
  for (let i = 0; i < 72 * 20; i++) ship.step(1 / 72)
  expect(besideRing(ship)!.up).toBeLessThan(-50)
})

test('a lift goes around the ring on the side it was boarded from and ends above it', () => {
  for (const [up, north] of [[0, -60], [6, 0], [12, -5], [0, 60], [-9, 3]] as const) {
    const { ship } = besideLift(up, north), side = north < 0 ? -1 : 1
    const check = () => {
      const here = besideRing(ship)!
      expect(Math.abs(here.up) > RING.thick / 2 || Math.abs(here.north) > RING.half).toBeTrue()
    }
    for (const down of [true, false]) {
      ship.rideLift()
      expect(ship.ride!.down).toBe(down)
      while (ship.ride) { ship.step(1 / 72); check() }
    }
    const here = besideRing(ship)!
    expect(here.up).toBeCloseTo(13, 1)
    expect(here.north * side).toBeCloseTo(RING.half + 4, 1)
  }
})

test('a ship stays beside a ring station after a jump and after undocking, whoever flies it', () => {
  for (const arcade of [true, false]) {
    const { ship } = besideLift(14, 2), port = ship.traffic.find((c) => c instanceof RingPort)!
    ship.setArcade(arcade)
    ship.jump(port)
    for (let i = 0; i < 72 * 120; i++) ship.step(1 / 72)
    expect(ship.position.distanceTo(port.position)).toBeLessThan(.3)
    ship.dock(port)
    for (let i = 0; i < 72 * 1200 && !ship.moored; i++) ship.step(1 / 72)
    expect(ship.moored).toBe(port)
    ship.undock()
    for (let i = 0; i < 72 * 120; i++) ship.step(1 / 72)
    expect(ship.position.distanceTo(port.position)).toBeWithin(.15, .3)
  }
})

test('the way to a ring station leads around the ring', () => {
  for (const [up, north, lift] of [[-12, 0, 0], [-12, -6, .05], [-250, 24, .1], [6, 0, .2]] as const) {
    const { world, ship } = besideLift(up, north, lift), port = ship.traffic.find((c) => c instanceof RingPort)!, hull = ship.systems.hull
    ship.setArcade(false)
    ship.velocity.copy(world.motion('earth'))
    ship.rendezvous(port)
    for (let i = 0; i < 72 * 900 && ship.docking && ship.docking.phase !== 'On station'; i++) ship.step(1 / 72)
    expect(ship.docking?.phase).toBe('On station')
    expect(ship.systems.hull).toBe(hull)
  }
})

test('the ring stops a ship that coasts into it', () => {
  for (const [up, north] of [[40, 0], [-40, 3], [0, 60]] as const) {
    const { world, ship, out, pole } = besideLift(up, north, 1.5)
    ship.setArcade(false)
    ship.velocity.copy(world.motion('earth')).addScaledVector(out, -up / 10).addScaledVector(pole, -north / 10)
    for (let i = 0; i < 72 * 15; i++) ship.step(1 / 72)
    const here = besideRing(ship)!
    expect(Math.abs(here.up) > RING.thick / 2 || Math.abs(here.north) > RING.half).toBeTrue()
    expect(Math.sign(up || north)).toBe(Math.sign(up ? here.up : here.north))
  }
})

test('a ship docked at a ring station stays where it is when Earth breaks up', () => {
  const { world, ship } = besideLift(14, 2), port = ship.traffic.find((c) => c instanceof RingPort)!, earth = world.get('earth').position.clone()
  ship.setArcade(false)
  ship.velocity.copy(port.velocity)
  ship.dock(port)
  for (let i = 0; i < 72 * 1200 && !ship.moored; i++) ship.step(1 / 72)
  expect(ship.moored).toBe(port)
  ship.shatter(world.get('earth'))
  for (let i = 0; i < 20; i++) ship.step(1 / 72)
  expect(ship.position.distanceTo(earth)).toBeLessThan(100_000)
  expect(ship.impact).toBeNull()
})

test('mirrors hold a flight along them and a fast one at 100×', () => {
  const sunward = (height: number) => {
    const { world, ship } = aboard(TYPE_TWO + 50), { out } = ship.collectors
    ship.step(1 / 72)
    const anchor = ship.collectors.anchor!
    ship.position.copy(anchor.position).addScaledVector(out, height)
    ship.velocity.copy(anchor.velocity)
    return { world, ship }
  }
  {
    // Nose a little down, along the mirrors and over the seams between them.
    const { ship } = sunward(-20), { east, out } = ship.collectors
    ship.arcade.enabled = true
    ship.arcade.hold()
    ship.attitude.setFromUnitVectors(new Vector3(0, 0, -1), east.clone().addScaledVector(out, .12).normalize())
    ship.thrust.set(0, 0, -1)
    let halted = 0
    for (let i = 0; i < 72 * 30; i++) {
      const before = ship.position.clone().sub(ship.collectors.anchor!.position)
      ship.step(1 / 72)
      const moved = ship.position.clone().sub(ship.collectors.anchor!.position).sub(before).dot(ship.collectors.east)
      if (i > 72 && Math.abs(moved) < .05) halted++
    }
    expect(halted).toBeLessThan(5)
  }
  let held = 0
  for (let i = 0; i < 12; i++) {
    const { ship } = sunward(-60), { out, anchor, east } = ship.collectors
    ship.setArcade(false)
    ship.rate = 100
    ship.position.addScaledVector(east, 370 * i)
    ship.velocity.copy(anchor!.velocity).addScaledVector(out, 30)
    for (let k = 0; k < 40; k++) ship.step(1 / 72)
    if (ship.collectors.height(ship) < 0) held++
  }
  expect(held).toBeGreaterThan(9)
})
