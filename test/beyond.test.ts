import { beforeEach, expect, test } from 'bun:test'
import { InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three'
import { beginAgain, BEYOND, beyondNow, CHARTS, chartsSay, decide, Gate, GATE_STAR, REACH, SITES } from '../src/sim/beyond.ts'
import { discoveries, Discoveries, markerSpot } from '../src/sim/discoveries.ts'
import { axes, keepOut, ruinsOf } from '../src/sim/ruins.ts'
import { Heights, landable } from '../src/sim/elevation.ts'
import { surfaceMotion } from '../src/sim/hazards.ts'
import { Site } from '../src/sim/site.ts'
import { coordinates, SurfaceLog } from '../src/sim/surface-nav.ts'
import { readFlight, resumeFlight, saveFlight } from '../src/sim/flight-save.ts'
import { crossTo, type System, systemHere } from '../src/sim/neighbours.ts'
import { Ship } from '../src/sim/ship.ts'
import { GALAXY, StarCatalogue } from '../src/sim/star-map.ts'
import { madeOf, survey } from '../src/sim/creation.ts'
import { Rover } from '../src/sim/rover.ts'
import { World } from '../src/sim/world.ts'

const stars = discoveries.catalogue = new StarCatalogue(await Bun.file('public/data/starmap.bin').arrayBuffer(), await Bun.file('public/data/starmap.json').json())
const gateStar = stars.system(stars.find(GATE_STAR)[0]!)
function visit(system: System) {
  const world = new World()
  world.update(9862, true)
  const ship = new Ship(world, 'earth')
  ship.arcade.enabled = true
  crossTo(ship, system)
  run(ship, 2.3)
  return { world, ship }
}
const run = (ship: Ship, seconds: number) => { for (let i = 0; i < 72 * seconds; i++) ship.step(1 / 72) }
/** Straight through the ring at walking pace. */
function thread(ship: Ship, outside = false) {
  const gate = ship.beyond.gate!
  ship.jump(gate)
  run(ship, 2.5)
  ship.external = outside
  const ahead = new Vector3(0, 0, -1).applyQuaternion(gate.attitude)
  for (const d of [.6, .2, -.2]) {
    ship.position.copy(gate.position).addScaledVector(ahead, -d)
    ship.beyond.step(ship)
  }
  expect(ship.jumpTime).toBeGreaterThan(0)
  run(ship, 2.5)
}
beforeEach(() => {
  discoveries.stars.clear()
  discoveries.leads.length = 0
  Object.assign(discoveries.story, { gate: undefined, sites: [], end: undefined })
  beyondNow()
})

test('the star of the gate is a real one that burnt out and has no planets', () => {
  expect(gateStar.kind).toBe('white')
  expect(gateStar.planets).toHaveLength(0)
  expect(stars.away(stars.find(GATE_STAR)[0]!)).toBeWithin(14, 16)
})

test('three charts show where the gate is, and not before', () => {
  expect(visit(gateStar).ship.beyond.gate).toBeUndefined()
  for (let i = 0; i < CHARTS; i++) {
    discoveries.scan('x' + i, 0, { seed: i, kind: 'desert', rise: .001, wonder: 'marker' })
    discoveries.mark('x' + i, 0, 'read')
    const text = chartsSay(stars)
    expect(text.includes(GATE_STAR)).toBe(i === CHARTS - 1)
  }
  expect(discoveries.story.gate).toBeTrue()
  const { ship } = visit(gateStar)
  expect(ship.beyond.gate).toBeInstanceOf(Gate)
  expect(ship.charting.status).toContain('no chart')
})

test('the ring leads to the other side and back, and only through its opening', () => {
  discoveries.story.gate = true
  const { world, ship } = visit(gateStar), gate = ship.beyond.gate!
  // Past the ring, nothing happens.
  const ahead = new Vector3(0, 0, -1).applyQuaternion(gate.attitude), aside = new Vector3(1.5, 0, 0).applyQuaternion(gate.attitude)
  for (const d of [.5, -.5]) { ship.position.copy(gate.position).addScaledVector(ahead, -d).add(aside); ship.beyond.step(ship) }
  expect(ship.jumpTime).toBe(0)
  thread(ship)
  expect(systemHere(world)).toBe(BEYOND)
  expect(ship.host.body.name).toBe('Reach')
  const there = ship.beyond.gate!
  expect(ship.position.distanceTo(there.position)).toBeWithin(1, 60)
  // The Milky Way is ahead.
  const galaxy = new Vector3(0, 0, -1).applyQuaternion(ship.attitude)
  expect(galaxy.length()).toBeCloseTo(1, 6)
  thread(ship)
  expect(systemHere(world)?.id).toBe(gateStar.id)
})

test('the worlds beyond keep their courses, and the three sites stand on ground that one can land on', () => {
  const { world } = visit(BEYOND)
  for (let day = 30; day <= 900; day += 30) world.update(9862 + day, true)
  expect(world.states.filter(({ exists }) => exists)).toHaveLength(1 + BEYOND.planets.length)
  for (const i of Object.keys(SITES).map(Number)) {
    const state = world.get(('guest' + i) as never)
    expect(state.body.name).toBe(BEYOND.planets[i]!.name)
    expect(state.body.world!.wonder).toBe('ruins')
    expect(landable(state)).toBeTrue()
  }
})

test('the stone in the ruins speaks, and the last site asks for a decision that lasts', () => {
  const { world, ship } = visit(BEYOND)
  for (const i of [1, 2, 4]) {
    ship.target = world.get(('guest' + i) as never)
    ship.jump()
    run(ship, 7)
    expect(discoveries.hears(ship.target.body.world!)).toBeTrue()
    const walker = { up: markerSpot(ship.target.body.world!).clone(), said: '', say(text: string) { this.said = text } }
    ship.ground!.walker = walker as never
    ship.charting.step(ship, 1 / 72)
    expect(walker.said).toBe(SITES[i]!.text)
    ship.ground!.walker = null
  }
  expect(discoveries.story.sites).toEqual([1, 2, 4])
  decide('sow', ship)
  run(ship, 3)
  const reach = world.get(('guest' + REACH) as never)
  expect(reach.body.world!.kind).toBe('living')
  expect(reach.body.template).toBe('earth')
  // It is still so on the next visit, and after the log was stored.
  const log = new Discoveries()
  log.load(JSON.parse(JSON.stringify(discoveries.save())))
  expect(log.story).toEqual({ gate: false, sites: [1, 2, 4], end: 'sow' })
  expect(visit(beyondNow()).world.get(('guest' + REACH) as never).body.world!.kind).toBe('living')
  beginAgain(ship)
  expect(beyondNow()).toBe(BEYOND)
  run(ship, 3)
  expect(reach.body.world!.kind).toBe('desert')
  expect(discoveries.story.sites).toEqual([])
})

test('nobody walks through the walls, and the square in the middle is open', () => {
  const { world } = visit(BEYOND)
  for (const i of [1, 2, 4]) {
    const { body } = world.get(('guest' + i) as never), made = body.world!, spot = markerSpot(made), east = new Vector3(), north = new Vector3()
    axes(spot, east, north)
    const at = (x: number, z: number) => spot.clone().addScaledVector(east, x / 1000 / body.radius).addScaledVector(north, z / 1000 / body.radius).normalize()
    expect(ruinsOf(made)!.length).toBeGreaterThan(20)
    let walls = 0
    for (const { x, z, shape, tall } of ruinsOf(made)!) {
      if (shape === 2 || tall < 1.2) continue
      walls++
      const p = at(x, z)
      for (let k = 0; k < 6 && keepOut(made, spot, p, body.radius, .5); k++);
      expect(p.distanceTo(at(x, z)) * body.radius * 1000).toBeGreaterThan(.7)
    }
    expect(walls).toBeGreaterThan(8)
    for (const [x, z] of [[0, 9], [3, 8], [0, 0]] as const) expect(keepOut(made, spot, at(x, z), body.radius, .5)).toBeFalse()
  }
})

test('the other endings: a chart full of wonders, or a gate that stays dark', () => {
  const there = visit(BEYOND).ship
  decide('chart', there)
  expect(discoveries.leads.length).toBeGreaterThan(100)
  for (const id of discoveries.leads) expect(stars.away(stars.index(id)!)).toBeLessThan(60)
  beginAgain(there)
  discoveries.story.gate = true
  decide('rest', there)
  const { ship } = visit(gateStar), gate = ship.beyond.gate!, ahead = new Vector3(0, 0, -1).applyQuaternion(gate.attitude)
  for (const d of [.5, -.5]) { ship.position.copy(gate.position).addScaledVector(ahead, -d); ship.beyond.step(ship) }
  expect(ship.jumpTime).toBe(0)
})

test('a flight on the other side can be saved and goes on from there', () => {
  const { ship } = visit(BEYOND), next = new World()
  const again = resumeFlight(next, readFlight(JSON.parse(JSON.stringify(saveFlight(ship)))))
  expect(systemHere(next)).toBe(BEYOND)
  again.paused = false
  again.step(1 / 72)
  expect(again.beyond.gate).toBeInstanceOf(Gate)
})

test('the ship slows down beside the ring', () => {
  discoveries.story.gate = true
  for (const rate of [30, 72, 144]) {
    const { ship } = visit(gateStar), gate = ship.beyond.gate!
    ship.jump(gate)
    run(ship, 2.5)
    for (let i = 0; i < rate; i++) { ship.thrust.set(1, 0, 0); ship.step(1 / rate) }
    expect(ship.position.distanceTo(gate.position), rate + ' fps').toBeWithin(3, 60)
  }
})

test('the last stone speaks again after beginning again, and after the pilot has walked away', () => {
  const { world, ship } = visit(BEYOND)
  ship.target = world.get('guest4' as never)
  ship.jump()
  run(ship, 7)
  const spot = markerSpot(ship.target.body.world!), walker = { up: spot.clone(), said: '', say(text: string) { this.said = text } }, hear = () => { walker.said = ''; ship.charting.step(ship, 1 / 72); return walker.said }
  ship.ground!.walker = walker as never
  expect(hear()).toBe(SITES[4]!.text)
  expect(hear()).toBe('')
  decide('rest', ship)
  beginAgain(ship)
  expect(hear()).toBe(SITES[4]!.text)
  expect(discoveries.story.sites).toEqual([4])
  walker.up.copy(spot).addScaledVector(new Vector3(0, 1, 0), .03 / ship.target.body.radius).normalize()
  hear()
  walker.up.copy(spot)
  expect(hear()).toBe(SITES[4]!.text)
})

test('the domes stay where they are when the desert turns green, and on dry land', () => {
  const { world, ship } = visit(BEYOND), id = ('guest' + REACH) as never, before = markerSpot(world.get(id).body.world!).clone()
  decide('sow', ship)
  run(ship, 3)
  const green = world.get(id).body.world!, after = markerSpot(green)
  expect(green.kind).toBe('living')
  expect(after.distanceTo(before)).toBeLessThan(1e-9)
  expect(madeOf(green).height(after.x, after.y, after.z)).toBeGreaterThan(.02)
  expect(markerSpot(visit(beyondNow()).world.get(id).body.world!).distanceTo(before)).toBeLessThan(1e-9)
})

test('walls stop the rover, and are drawn where they stop it', async () => {
  // What the page would know about its screen
  Object.assign(globalThis, { matchMedia: () => ({ matches: false }) })
  const { ruins } = await import('../src/view/ruins.ts')
  const { world, ship } = visit(BEYOND)
  for (const i of [1, 2, 4]) {
    ship.target = world.get(('guest' + i) as never)
    ship.jump()
    run(ship, 3)
    const { body } = ship.target, made = body.world!, spot = markerSpot(made), east = new Vector3(), north = new Vector3(), ground = ship.ground!
    axes(spot, east, north)
    const view = ruins({}), anchor = spot.clone().multiplyScalar(ground.radius(spot)), pieces = ruinsOf(made)!, matrix = new Matrix4(), turn = new Quaternion()
    view.update(ground, anchor, anchor)
    const count = [0, 0, 0], meshes = view.root.children.filter((o): o is InstancedMesh => o instanceof InstancedMesh)
    for (const { shape, turn: own, lean } of pieces) {
      const mesh = meshes[shape]!
      mesh.getMatrixAt(count[shape]!++, matrix)
      if (own || lean) continue
      matrix.decompose(new Vector3(), turn, new Vector3())
      expect(new Vector3(1, 0, 0).applyQuaternion(turn).angleTo(east)).toBeLessThan(.02)
    }
    if (i !== 1) continue
    const at = spot.clone().addScaledVector(east, -.12 / body.radius).addScaledVector(north, .045 / body.radius).normalize(), rover = new Rover(ground, { at, heading: spot.clone().sub(at).normalize() })
    ground.walker = { up: rover.up.clone(), vehicle: rover, say() {} } as never
    for (let k = 0; k < 72 * 20; k++) {
      rover.step(1 / 72, .7, 0, false)
      ship.walker!.up.copy(rover.up)
      ship.charting.step(ship, 1 / 72)
      const inside = rover.centre.clone().normalize()
      expect(keepOut(made, spot, inside, body.radius, .9)).toBeFalse()
    }
    ground.walker = null
  }
})

test('a log that already has the charts knows the gate', () => {
  const log = new Discoveries()
  for (let i = 0; i < CHARTS; i++) { log.scan('x' + i, 0, { seed: i, kind: 'desert', rise: .001, wonder: 'marker' }); log.mark('x' + i, 0, 'read') }
  const { story: _, ...old } = log.save(), next = new Discoveries()
  next.load(JSON.parse(JSON.stringify(old)))
  expect(next.story.gate).toBeTrue()
})

test('a pilot who wakes the seeds on Reach sees it turn green from orbit, and turn back', () => {
  for (const landed of [true, false]) {
    const { world, ship } = visit(BEYOND), reach = world.get(('guest' + REACH) as never)
    ship.target = reach
    ship.jump()
    run(ship, 7)
    const ground = ship.ground!, { radius } = reach.body, site = new Site(reach, new Vector3(1, 0, 0), new Vector3(0, 0, 1)), [, lat, lon] = site.places.find(([name]) => name === 'Ruins')!, up = coordinates(lat, lon), out = up.clone().applyQuaternion(reach.spin)
    ground.heights = new Heights(survey(reach.body.world!, radius, 720))
    ship.position.copy(reach.position).addScaledVector(out, ground.radius(up) + .07)
    surfaceMotion(world, reach, out.multiplyScalar(ground.radius(up) + .07), ship.velocity)
    ground.sample(ship)
    ship.arcade.hold()
    if (landed) {
      ship.command('Land')
      for (let i = 0; i < 72 * 90 && !ship.landed; i++) ship.step(1 / 72)
      expect(ship.landed).toBeTrue()
    }
    for (const [change, kind] of [[() => decide('sow', ship), 'living'], [() => beginAgain(ship), 'desert']] as const) {
      change()
      // The ground does not move under the ship. It leaves first, if it is down there.
      if (kind === 'living') { expect(ship.jumpTime).toBeGreaterThan(0); expect(reach.body.world!.kind).toBe('desert') }
      run(ship, 5)
      expect([ship.jumpTime, ship.impact, ship.landed]).toEqual([0, null, false])
      expect(reach.body.world!.kind).toBe(kind)
      expect(ship.altitude).toBeGreaterThan(radius * .4)
      expect(ship.ground?.heights).toBeUndefined()
    }
  }
})

test('a saved flight knows what became of Reach, also if it was saved before', () => {
  for (const [change, kind] of [[(ship: Ship) => decide('sow', ship), 'living'], [(ship: Ship) => beginAgain(ship), 'desert']] as const) {
    if (kind === 'desert') { discoveries.story.end = 'sow'; beyondNow() }
    const { ship } = visit(beyondNow()), load = () => { const world = new World(); return { world, ship: resumeFlight(world, readFlight(JSON.parse(JSON.stringify(saveFlight(ship))))) } }
    load()
    change(ship)
    run(ship, 3)
    expect(ship.world.get(('guest' + REACH) as never).body.world!.kind).toBe(kind)
    expect(load().world.get(('guest' + REACH) as never).body.world!.kind).toBe(kind)
  }
})

test('a landing that is under way looks for another place on the new ground', () => {
  const { world, ship } = visit(BEYOND), reach = world.get(('guest' + REACH) as never)
  ship.arcade.enabled = false
  ship.target = reach
  ship.jump()
  run(ship, 7)
  ship.ground!.heights = new Heights(survey(reach.body.world!, reach.body.radius, 720))
  ship.command('Land')
  run(ship, 1)
  const before = ship.autopilot
  decide('sow', ship)
  run(ship, 3)
  expect(reach.body.world!.kind).toBe('living')
  expect(ship.autopilot?.command).toBe('Land')
  expect(ship.autopilot).not.toBe(before)
  ship.ground!.heights = new Heights(survey(reach.body.world!, reach.body.radius, 720))
  ship.rate = 10
  for (let i = 0; i < 72 * 400 && !ship.landed && !ship.impact; i++) ship.step(1 / 72)
  expect([ship.landed, ship.impact, ship.ground!.water]).toEqual([true, null, false])
})

test('a pinned reference does not hide that the ship is close to the ground of Reach', () => {
  const { world, ship } = visit(BEYOND), reach = world.get(('guest' + REACH) as never)
  ship.target = reach
  ship.jump()
  run(ship, 3)
  const out = ship.position.clone().sub(reach.position).normalize()
  ship.position.copy(reach.position).addScaledVector(out, reach.body.radius + 30)
  surfaceMotion(world, reach, out.multiplyScalar(reach.body.radius + 30), ship.velocity)
  ship.arcade.hold()
  ship.step(1 / 72)
  ship.setReference(world.get('guest3' as never))
  decide('sow', ship)
  expect(ship.jumpTime).toBeGreaterThan(0)
  run(ship, 5)
  expect([ship.impact, reach.body.world!.kind]).toEqual([null, 'living'])
})

test('the gate opens on the Milky Way, and the view from outside is kept on the way through', () => {
  discoveries.story.gate = true
  const { ship } = visit(gateStar)
  thread(ship, true)
  expect(ship.external).toBeTrue()
  expect(ship.charting.status).toContain('Ruins on three worlds')
  const nose = new Vector3(0, 0, -1).applyQuaternion(ship.attitude), home = new Vector3(...BEYOND.way).multiplyScalar(BEYOND.parsecs * 3.26156)
  expect(nose.angleTo(GALAXY.middle.clone().sub(home)) * 57.3).toBeWithin(3, 12)
})

test('the compass leads to what was found until it is read', () => {
  const { world, ship } = visit(BEYOND)
  ship.target = world.get('guest1' as never)
  ship.jump()
  run(ship, 7)
  const log = new SurfaceLog(ship.target.body)
  expect(log.target?.name).toBe('Ruins')
  ship.logs.set(ship.ground!.host, log)
  ship.ground!.walker = { up: markerSpot(ship.target.body.world!).clone(), say() {} } as never
  ship.charting.step(ship, 1 / 72)
  expect(discoveries.story.sites).toEqual([1])
  expect(log.target).toBeUndefined()
  ship.ground!.walker = null
  expect(new SurfaceLog(ship.target.body).target).toBeUndefined()
  expect(new SurfaceLog(world.get('guest5' as never).body).target).toBeUndefined()
})
