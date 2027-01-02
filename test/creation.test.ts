import { expect, test } from 'bun:test'
import { Vector3 } from 'three'
import { lookOf } from '../src/data/looks.ts'
import { bake, type Creation, KINDS, madeOf, survey } from '../src/sim/creation.ts'
import { groundRadius, Heights, landable, submerged } from '../src/sim/elevation.ts'
import { surfaceMotion } from '../src/sim/hazards.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { guest } from '../src/sim/experiment.ts'
import { invent } from '../src/sim/genesis.ts'
import { crossTo, type System, systemHere } from '../src/sim/neighbours.ts'
import { Ship } from '../src/sim/ship.ts'
import { Site } from '../src/sim/site.ts'
import { StarCatalogue } from '../src/sim/star-map.ts'
import { AU, World } from '../src/sim/world.ts'

const list = await Bun.file('public/data/starmap.json').json(), open = async () => new StarCatalogue(await Bun.file('public/data/starmap.bin').arrayBuffer(), list)
const stars = await open()
const system = (name: string) => stars.system(stars.find(name)[0]!)
function visit(system: System) {
  const world = new World()
  world.update(9862, true)
  const ship = new Ship(world, 'earth')
  ship.arcade.enabled = true
  crossTo(ship, system)
  for (let i = 0; i < 160; i++) ship.step(1 / 72)
  return { world, ship }
}
const alone = Array.from({ length: stars.count }, (_, i) => i).filter((i) => !stars.hosts[i])
const at = (lat: number, lon: number) => new Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon))

test('the same star always gets the same worlds, and only stars without known planets get any', async () => {
  const again = await open()
  for (const i of [alone[3]!, alone[400]!, alone[9000]!]) expect(again.system(i)).toEqual(stars.system(i))
  expect(system('Kepler-186').planets.every(({ found }) => found)).toBeTrue()
  const keid = system('Keid')
  expect(keid.planets.length).toBeGreaterThan(1)
  expect(keid.planets.every(({ found }) => !found)).toBeTrue()
  expect(keid.planets[0]!.name).toBe('Keid I')
})

test('invented systems are sound: clear of their star, bound, and in order of distance', () => {
  let worlds = 0
  for (const i of alone) {
    const { size, kind, second, planets } = stars.system(i), paths = planets.filter(({ around }) => around === undefined)
    worlds += planets.length
    expect(planets.length).toBeLessThanOrEqual(10)
    for (const [k, p] of planets.entries()) {
      expect(p.e).toBeLessThan(.25)
      expect(p.mass > 0 && p.size > 0 && p.days > 0).toBeTrue()
      if (p.around === undefined) expect(p.a * (1 - p.e), stars.name(i) + kind).toBeGreaterThan(size * .00465 * 1.5)
      else {
        const host = planets[p.around]!
        expect(p.around).toBeLessThan(k)
        expect(p.size).toBeLessThan(host.size)
        // Inside a quarter of the planet's reach, and outside the planet
        expect(p.a).toBeLessThan(.25 * host.a * Math.cbrt(host.mass / 332946 / stars.mass[i]! / 3))
        expect(p.a * 23455).toBeGreaterThan(host.size * 2.5)
      }
    }
    for (let k = 1; k < paths.length; k++) expect(paths[k]!.a * (1 - paths[k]!.e)).toBeGreaterThan(paths[k - 1]!.a * .99)
    if (second && paths.length) expect(paths.at(-1)!.a < second.a * .25 || paths[0]!.a > second.a * 2.5, stars.name(i)).toBeTrue()
  }
  expect(worlds).toBeGreaterThan(40000)
})

test('their planets and moons stay where they are for a year', () => {
  for (const name of ['61 Cygni', 'Keid', 'Tau Ceti', 'Chi¹ Orionis', 'Groombridge 1830', 'Gliese 380']) {
    const there = system(name), { world } = visit(there), count = world.states.filter(({ exists }) => exists).length
    expect(count).toBe(1 + there.planets.length + +!!there.second)
    const start = world.ut
    for (let day = 20; day <= 365; day += 20) world.update(start + day, true)
    for (const planet of there.planets) {
      const state = world.states.find(({ exists, body }) => exists && body.name === planet.name)!
      expect(state, planet.name).toBeDefined()
      const host = planet.around === undefined ? undefined : world.states.find(({ body }) => body.name === there.planets[planet.around!]!.name)!
      if (host) {
        expect(state.body.parent, planet.name).toBe(host.body.id)
        expect(state.position.distanceTo(host.position) / AU / planet.a).toBeWithin(.8, 1.2)
      }
    }
  }
})

test('every kind of world draws itself, whole or in strips, and the same each time', () => {
  for (const [i, kind] of KINDS.entries()) {
    const world: Creation = { seed: 977 * i + 5, kind, rise: .002, noon: 1, star: 4000 }, { color, relief, clouds } = bake(world, 64), bytes = (...parts: Uint8ClampedArray<ArrayBuffer>[]) => Buffer.concat(parts.map((p) => new Uint8Array(p.buffer))), low = bake({ ...world }, 64, 0, 16), high = bake({ ...world }, 64, 16, 32)
    expect(bytes(low.color, high.color).equals(bytes(color)), kind).toBeTrue()
    if (relief) expect(bytes(low.relief!, high.relief!).equals(bytes(relief)), kind).toBeTrue()
    if (clouds) expect(bytes(low.clouds!, high.clouds!).equals(bytes(clouds)), kind).toBeTrue()
    const light = color.reduce((sum, v, k) => k % 4 === 3 ? sum : sum + v, 0) / (color.length * .75)
    expect(light, kind).toBeWithin(12, 245)
    expect(madeOf(world).look.color).toMatch(/^#[0-9a-f]{6}$/)
  }
})

test('the ground under the ship is the one seen from space, with open sea where the map has it', () => {
  const { world, ship } = visit(system('Keid')), state = world.states.find(({ body }) => body.world?.kind === 'living')!, { body } = state, made = madeOf(body.world!)
  ship.target = state
  const heights = new Heights(survey(body.world!, body.radius, 720)), km = body.world!.rise * body.radius
  let sea = 0
  for (let i = 0; i < 600; i++) {
    const p = at(Math.asin(2 * (i * .618 % 1) - 1) * .95, i * 2.4), h = made.height(p.x, p.y, p.z) * km
    // The sea may drop off steeply at the edge of the ice.
    expect(Math.abs(Math.max(-1, heights.at(p)) - Math.max(-1, h))).toBeLessThan(km * .3)
    if (Math.abs(h) < 1 || h < 0 && made.height(p.x, p.y, p.z + .02) >= 0) continue
    expect(submerged(body, p, heights)).toBe(h < 0)
    if (h < 0) { sea++; expect(groundRadius(body, p, heights)).toBe(body.radius) }
    else expect(groundRadius(body, p, heights)).toBeGreaterThan(body.radius + h * .4)
  }
  expect(sea).toBeWithin(60, 540)
  const wet = new Site(state, new Vector3(1, 0, 0), at(0, 0), heights)
  for (let i = 0; i < 400 && !wet.ground.water; i++) wet.pick(at(Math.sin(i), i))
  expect(wet.hazard).toBe('Open water')
})

test('the far side of an eyeball world is ice that bears a ship, and its near side is open', () => {
  const { world } = visit(system('Proxima Cen')), { body } = world.states.find(({ body }) => body.name === 'Proxima b')!, heights = new Heights(survey(body.world!, body.radius, 720)), { noon } = body.world!
  let wet = 0, ice = 0
  for (let i = 0; i < 400; i++) {
    const lat = Math.sin(i * 7) * .6, lon = Math.cos(i * 3) * .7
    wet += +submerged(body, at(lat, noon! + lon), heights)
    ice += +submerged(body, at(lat, noon! + Math.PI + lon), heights)
  }
  expect(wet).toBeGreaterThan(60)
  expect(ice).toBe(0)
})

test('worlds stay as warm as they were made, and one can stay landed on lava', () => {
  for (const [name, kind] of [['Keid', 'living'], ['61 Cygni', 'lava'], ['Procyon', 'lava'], ['Tau Ceti', 'desert'], ['Tau Ceti', 'clouded'], ['TRAPPIST-1', 'eyeball']] as const) {
    const there = system(name), { world } = visit(there), planet = there.planets.find((p) => p.kind === kind)!, state = world.states.find(({ body }) => body.name === planet.name)!, before = state.body.temperature!
    expect(before).toBeCloseTo(state.body.world!.warm!.kelvin, 3)
    expect(landable(state)).toBeTrue()
    for (const day of [1, 30, 300]) {
      world.update(9862 + day, true)
      expect(state.body.temperature! / before, name + kind).toBeWithin(.93, 1.07)
      expect(landable(state)).toBeTrue()
    }
    expect(state.body.environment).toBeUndefined()
  }
})

/** Hold the ship over a place on the ground of a world at another star. */
function over(star: string, name: string, height: number, wanted: (h: number, i: number) => boolean) {
  const { world, ship } = visit(system(star)), state = world.states.find(({ body }) => body.name === name)!, heights = new Heights(survey(state.body.world!, state.body.radius))
  ship.arcade.enabled = false
  ship.target = state
  ship.jump()
  while (ship.jumpTime) ship.step(1 / 72)
  let up = at(.3, .7)
  for (let i = 0; !wanted(heights.at(up), i); i++) { expect(i).toBeLessThan(500); up = at(.9 * Math.sin(i), .7 + .37 * i) }
  const ground = ship.ground!, out = up.clone().applyQuaternion(state.spin)
  ground.heights = heights
  ship.position.copy(state.position).addScaledVector(out, ground.radius(up) + height)
  surfaceMotion(world, state, out.multiplyScalar(ground.radius(up) + height), ship.velocity)
  ground.sample(ship)
  return { ship, state, up, ground }
}

test('the autopilot sets down on planets that race around their star, at every frame rate', () => {
  for (const rate of [72, 120, 240, 500]) for (const [star, name] of [['TRAPPIST-1', 'TRAPPIST-1 b'], ['Keid', 'Keid III']] as const) {
    const { ship } = over(star, name, .2, (h) => name === 'TRAPPIST-1 b' || h > .1)
    ship.command('Land')
    for (let i = 0; i < 90 * rate && !ship.landed; i++) ship.step(1 / rate)
    expect(ship.landed, name + ' at ' + rate + ' Hz').toBeTrue()
  }
})

test('the ground keeps still under a ship, also where a far companion pulls at the star', () => {
  for (const star of ['Keid', 'Alpha Centauri', 'TRAPPIST-1']) for (const rate of [72, 240, 500]) {
    const { ship, state } = over(star, star === 'Keid' ? 'Keid III' : star === 'TRAPPIST-1' ? 'TRAPPIST-1 b' : 'Alpha Centauri IV', 1, () => true), { world } = ship
    ship.setAssist('hold')
    for (let i = 0; i < rate; i++) ship.step(1 / rate)
    const local = () => ship.position.clone().sub(state.position).applyQuaternion(state.spin.clone().invert()), from = local(), said = new Vector3(), motion = new Vector3()
    for (let i = 0; i < 2 * rate; i++) {
      ship.step(1 / rate)
      surfaceMotion(world, state, ship.position.clone().sub(state.position), motion)
      said.add(ship.velocity.clone().sub(motion).applyQuaternion(state.spin.clone().invert()).divideScalar(rate))
    }
    // In metres per second
    expect(local().sub(from).sub(said).length() * 500, star + ' at ' + rate + ' Hz').toBeLessThan(.06)
  }
})

test('the autopilot sets down on the ice of a frozen sea and not far away on land', () => {
  const { ship, state, up } = over('TRAPPIST-1', 'TRAPPIST-1 e', .1, (h) => h > .005 && h < .02)
  ship.command('Land')
  for (let i = 0; i < 90 * 72 && !ship.landed; i++) ship.step(1 / 72)
  expect(ship.landed).toBeTrue()
  expect(ship.ground!.local.angleTo(up) * state.body.radius).toBeLessThan(2)
})

test('hot deserts have no ice at their poles', () => {
  const pole = (kelvin: number, seed: number) => { const out = [0, 0, 0], m = madeOf({ seed, kind: 'desert', rise: .002, warm: { kelvin, flux: 1 } }); m.paint(0, 1, 0, m.height(0, 1, 0), 0, out as never); return out }
  let icy = 0
  for (let seed = 1; seed < 20; seed++) if (Math.min(...pole(220, seed)) > 215) { icy++; expect(Math.min(...pole(480, seed))).toBeLessThan(215) }
  expect(icy).toBeGreaterThan(5)
})

test('a copy of an invented world is the same world', () => {
  const { world } = visit(system('Keid')), { body } = world.states.find(({ body }) => body.world?.kind === 'living')!
  expect(guest(world, body)!.world).toEqual(body.world!)
})

test('two worlds of a kind and size have different ground', () => {
  const body = (seed: number) => ({ id: 'guest0' as const, kind: 'guest' as const, name: 'X', radius: 3000, gm: 2e4, template: 'mars' as const, system: 's1', world: { seed, kind: 'desert' as const, rise: .002 } })
  const p = at(.3, .7)
  expect(groundRadius(body(1), p)).not.toBe(groundRadius(body(2), p))
  expect(lookOf(body(1))!.color).not.toBe(lookOf(body(2))!.color)
})

test('giants have no ground, and lava can be stood on until it is all melt', () => {
  const state = (kind: Creation['kind'], temperature: number) => ({ exists: true, body: { id: 'guest0', kind: 'guest', name: 'X', radius: 3000, gm: 2e4, temperature, world: { seed: 1, kind, rise: .002 } } }) as never
  expect([landable(state('giant', 100)), landable(state('ice', 60)), landable(state('hot', 1400))]).toEqual([false, false, false])
  expect([landable(state('lava', 1500)), landable(state('lava', 2100)), landable(state('haze', 90)), landable(state('clouded', 700))]).toEqual([true, false, true, true])
})

test('the eye of a world that never turns looks at its star, now and much later', () => {
  const { world } = visit(system('Proxima Cen')), state = world.states.find(({ body }) => body.name === 'Proxima b')!
  for (const later of [0, 3, 50, 200]) {
    world.update(9862 + later, true)
    const star = world.get('sun').position.clone().sub(state.position).normalize().applyQuaternion(state.spin.clone().invert()), { noon } = state.body.world!
    expect(star.angleTo(at(0, noon!)) * 57.3).toBeLessThan(3)
  }
})

test('a flight that has landed on an invented world comes back to the same ground', () => {
  const { world, ship } = visit(system('Keid')), state = world.states.find(({ body }) => body.world?.kind === 'living')!
  ship.target = state
  ship.jump()
  for (let i = 0; i < 160; i++) ship.step(1 / 72)
  ship.ground!.heights = new Heights(survey(state.body.world!, state.body.radius))
  const file = readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))), next = new World()
  expect([...file.grids]).toEqual([state.body.id])
  const again = resumeFlight(next, file, new Map([[state.body.id, ship.ground!.heights!]]))
  expect(next.get(state.body.id).body.world).toEqual(state.body.world!)
  expect(systemHere(next)).toBe(system('Keid'))
  expect(again.position.distanceTo(ship.position)).toBeLessThan(1e-3)
})

test('no star is too odd for planets of its own', () => {
  for (const kind of ['dwarf', 'giant', 'white', 'brown', 'neutron'] as const) for (let seed = 0; seed < 200; seed++) {
    const list = invent({ name: 'X', seed: seed * 7919, kind, mass: [.1, 1, 8][seed % 3]!, size: kind === 'giant' ? 300 : kind === 'white' ? .01 : 1, kelvin: 2500 + seed * 100 }, 10)
    for (const { a, mass, kelvin, world } of list) expect(Number.isFinite(a * mass * kelvin * world.rise)).toBeTrue()
  }
})
