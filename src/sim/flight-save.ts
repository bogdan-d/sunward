import { Quaternion, Vector3 } from 'three'
import { body, isBodyId, type BodyId } from '../data/bodies.ts'
import { readFrame } from './archive.ts'
import { COMMANDS } from './autopilot.ts'
import { Burn } from './burn.ts'
import { speeds } from './arcade.ts'
import { Climb } from './climb.ts'
import { EARLIEST, LATEST } from './clock.ts'
import { type Heights, landable } from './elevation.ts'
import { fieldKeys } from './expeditions.ts'
import { galleryFinds } from './gallery.ts'
import { placeRover } from './parked-rover.ts'
import type { Rover } from './rover.ts'
import { Sandbox } from './sandbox.ts'
import { RingIce } from './ring-ice.ts'
import { Ship } from './ship.ts'
import { hasGrid, Site } from './site.ts'
import { Surface } from './surface.ts'
import { SurfaceLog } from './surface-nav.ts'
import type { Systems } from './systems.ts'
import { canOrbit } from './propulsion.ts'
import { stray } from './traffic.ts'
import { Vessel } from './vessel.ts'
import { World } from './world.ts'
import { WEATHER } from './weather.ts'
import { PORTS, routeOpen, Wormhole } from './wormhole.ts'

function reserves(s: Systems) {
  const { simulation, shield, energy, hull, kelvin, cutout } = s
  return { simulation, ...s.switches, shield, energy, hull, kelvin, cutout, fuel: s.tank.fuel, maintenance: s.maintenance.save() }
}

function pose(s: Ship | Vessel) {
  return { host: s.host.body.id, p: s.position.toArray(), v: s.velocity.toArray(), q: s.attitude.toArray() }
}

export function saveBlock(ship: Ship) {
  if (ship.impact || ship.systems.lost) return 'Recover the craft before saving.'
  if (!ship.host.exists || !ship.target.exists) return 'Wait for the flight computer to update the navigation reference.'
  if (ship.jumpTime || ship.drive.active) return 'Finish the jump or exit warp first.'
  if (ship.interior || ship.walker || ship.planner || ship.planning) return 'Return to the helm first.'
  if (ship.visitor.approaching) return 'Finish matching the visitor before saving.'
  if (ship.missions.signal.approaching) return 'Finish matching drift before saving.'
  if (ship.forge.busy) return 'Wait for the lance to finish.'
  if (ship.defense.busy) return 'Wait for the work on ' + ship.defense.body!.name + ' to finish.'
  if (ship.field) return 'Clear the practice field first.'
  if (ship.weapons.drill) return 'End combat training before saving.'
  return ''
}

function vehicle({ centre, attitude, charge, lights, chase }: Rover) {
  return { centre: centre.toArray(), attitude: attitude.toArray(), charge, lights, chase }
}

function exploration(ship: Ship) {
  const { suit, weather, steadyRover, grabWheel, snapTurns, vignette, sensitivity } = ship
  const { left, staying } = ship.lynx
  const rover = left ? undefined : ship.ground?.rover
  return {
    suit: { ...suit }, marsDust: weather.mars, earth: weather.earth, titan: weather.titan, steadyRover, grabWheel, snapTurns, vignette, sensitivity,
    rover: rover && { ...vehicle(rover), staying },
    left: left && { ...vehicle(left), id: left.ground.host.body.id },
    finds: [...ship.finds],
    logs: [...ship.logs].filter(([s]) => s.exists).map(([s, log]) => {
      // Losing a world or resetting on foot leaves Lynx on the chart. A resumed log starts without it.
      const marks = log.marks.filter(m => m.kind !== 'rover'), target = marks.findIndex(m => m === log.target)
      return {
        id: s.body.id,
        target: target < 0 ? undefined : target,
        marks: marks.filter(m => m.kind !== 'landmark').map(m => ({ kind: m.kind, name: m.name, source: m.source, local: m.local.toArray() })),
      }
    }),
  }
}

export function saveFlight(ship: Ship) {
  const block = saveBlock(ship)
  if (block) throw new Error(block)
  const { world, ground, site, mothership, docking, burn, power, rate, assist, gear,
    headlights, landingLights, rotationAssist, external, finiteFuel, rockets } = ship
  return {
    version: 1, saved: Date.now(), title: ship.name + ' · ' + ship.reference.body.name,
    ut: world.ut, climb: world.climb?.choices, frame: world.sandbox?.snapshot(), origin: ship.lab.origin, exploration: exploration(ship),
    wormhole: ship.wormhole?.snapshot(),
    ...pose(ship), target: ship.target.body.id, pinned: ship.pinned?.body.id,
    angular: ship.angular.toArray(), hold: ship.holdOffset.toArray(), clearance: ship.clearance,
    power, rate, assist, gear, headlights, landingLights, rotationAssist, external, finiteFuel, rockets,
    arcade: { enabled: ship.arcade.enabled, speed: ship.arcade.speed, active: ship.arcade.active && ship.manualArcade, pitch: ship.arcade.pitch },
    level: ship.drive.level, carrier: reserves(ship.carrier), shuttle: reserves(ship.shuttle),
    mother: mothership && { ...pose(mothership), lost: mothership.lost },
    traffic: ship.traffic.map(craft => ({ name: craft.name, ...pose(craft), lost: craft.lost })),
    contact: ship.contact?.name, port: docking?.target.name, moored: ship.moored?.name,
    survey: { log: [...ship.survey.log.values()], exposure: ship.survey.active ? ship.survey.progress : undefined },
    missions: ship.missions.save(), lastLight: ship.missions.light.snapshot(), europa: ship.europa.snapshot(), lake: ship.titan.snapshot(), lost: ship.lost.snapshot(),
    umbra: ship.umbra.snapshot(), voyage: ship.voyage.snapshot(), samples: ship.samples.snapshot(),
    orbital: ship.orbital.snapshot(), scouting: ship.scouting.snapshot(), events: ship.events.snapshot(),
    echoes: ship.echoes.save(),
    ice: ship.ice && { ...pose(ship.ice), tracking: ship.ice.tracking, time: ship.ice.time, broken: ship.ice.rocks.flatMap((r, i) => r.broken ? [i] : []) },
    visitor: ship.visitor.save(),
    // A world moved by gravity ends the mission, also while the flight is paused.
    home: ship.home,
    defense: world.sandbox ? undefined : ship.defense.save(),
    forge: ship.forge.save(),
    adventure: { signal: ship.missions.signal.save(), story: ship.missions.story.save() },
    command: ship.autopilot?.command, docking: docking?.mode,
    burn: burn && { delay: burn.delay, remaining: burn.remaining.toArray(), acceleration: burn.acceleration },
    ground: ground && { id: ground.host.body.id, grid: !!ground.heights, parked: ground.parked?.toArray(), local: ground.local.toArray() },
    site: site && { id: site.host.body.id, grid: !!site.ground.heights, name: site.name, local: site.local.toArray(), sun: site.sun.toArray() },
  }
}
type Save = ReturnType<typeof saveFlight>

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid flight save.')
}
const bounded = (x: number, min: number, max: number) => Number.isFinite(x) && x >= min && x <= max
const vector = (a: number[]) => Array.isArray(a) && a.length === 3 && a.every(x => bounded(x, -1e28, 1e28))
const unit = (a: number[]) => Array.isArray(a) && a.every(Number.isFinite) && Math.abs(Math.hypot(...a) - 1) < 1e-5
const flags = (...values: boolean[]) => values.every(x => typeof x === 'boolean')

function position(body: Ship | Vessel, { p, v, q }: ReturnType<typeof pose>) {
  check(vector(p) && vector(v) && q.length === 4 && unit(q))
  body.position.fromArray(p)
  body.velocity.fromArray(v)
  body.attitude.fromArray(q)
}

function replenish(s: Systems, data: ReturnType<typeof reserves>) {
  const { simulation, shields, cooling, shield, energy, hull, kelvin, cutout, fuel } = data
  check(flags(simulation, shields, cooling, cutout) && [shield, energy, hull].every(x => bounded(x, 0, 1)))
  check(bounded(kelvin, 295, 1800) && bounded(fuel, 0, s.tank.capacity))
  Object.assign(s, { simulation, shields, cooling, shield, energy, hull, kelvin, cutout })
  if (data.maintenance !== undefined) check(s.maintenance.restore(data.maintenance))
  s.tank.fuel = fuel
}

function restoreVehicle(ground: Surface, { centre, attitude, lights, charge, chase }: ReturnType<typeof vehicle>) {
  check(flags(lights, chase) && bounded(charge, 0, 1))
  check(vector(centre) && Math.hypot(...centre) > 0 && attitude.length === 4 && unit(attitude))
  return placeRover(ground, {
    centre: new Vector3().fromArray(centre), attitude: new Quaternion().fromArray(attitude), lights, charge, chase,
  })
}

function restoreExploration(ship: Ship, data: ReturnType<typeof exploration>) {
  const { suit, marsDust, steadyRover, grabWheel, snapTurns, vignette, sensitivity, rover, left, logs } = data
  const { visor, reflections, lamp, steady, reserve = false } = suit
  check(flags(visor, reflections, lamp, steady, reserve, steadyRover, grabWheel, snapTurns, vignette))
  const { earth = 'Local', titan = 'Local' } = data
  check([marsDust, earth, titan].every(mode => WEATHER.includes(mode)) && bounded(sensitivity, 0.25, 2))
  if (data.finds !== undefined) {
    check(Array.isArray(data.finds) && data.finds.length <= fieldKeys.length + galleryFinds.length)
    for (const key of data.finds) {
      check((fieldKeys.includes(key) || galleryFinds.includes(key)) && !ship.finds.has(key))
      ship.finds.add(key)
    }
  }
  Object.assign(ship.suit, { visor, reflections, lamp, steady, reserve })
  Object.assign(ship, { steadyRover, grabWheel, snapTurns, vignette, sensitivity })
  Object.assign(ship.weather, { mars: marsDust, earth, titan })
  if (rover) {
    const { staying = false } = rover
    check(ship.ground?.parked && !ship.mothership && !left && flags(staying))
    ship.ground.rover = restoreVehicle(ship.ground, rover)
    ship.lynx.staying = staying
  }
  if (left) {
    check(isBodyId(left.id))
    ship.lynx.left = restoreVehicle(new Surface(ship.world.get(left.id)), left)
    ship.lynx.meet()
  }
  check(Array.isArray(logs) && logs.length <= ship.world.states.length)
  for (const { id, target, marks } of logs) {
    check(isBodyId(id) && Array.isArray(marks))
    const { body } = ship.world.get(id), log = new SurfaceLog(body)
    for (const { kind, local, name, source } of marks) {
      check((kind === 'beacon' || kind === 'waypoint') && vector(local) && unit(local) && typeof name === 'string' && name.length <= 24)
      check(source === undefined || kind === 'waypoint' && (source === 'scan' || source === 'station') &&
        !log.marks.some(m => m.source === source))
      const marker = log.add(kind, new Vector3().fromArray(local))
      marker.name = name
      marker.source = source
    }
    if (target !== undefined) {
      // The echo of a marker is only there for a pilot who has found it.
      check(Number.isInteger(target) && (log.marks[target] || body.world))
      log.target = log.marks[target]
    }
    ship.logs.set(ship.world.get(id), log)
  }
}

/** Resolve every reference against the restored world. Never trust a body ID as a file path. */
export function readFlight(raw: unknown) {
  const data = raw as Save
  const { origin, power, rate, assist, gear, headlights, landingLights, rotationAssist, external, finiteFuel, rockets } = data
  check(data.version === 1 && bounded(data.ut, EARLIEST, LATEST) && bounded(origin.start, EARLIEST, LATEST))
  check(isBodyId(origin.home) && isBodyId(data.host) && isBodyId(data.target) && [1, 10, 100].includes(rate))
  check(['coast', 'damp', 'hold', 'orbit'].includes(assist) && bounded(power, 0, 100) && bounded(data.level, 0, 100))
  check(flags(gear, headlights, landingLights, rotationAssist, external, finiteFuel, rockets) && (!rockets || finiteFuel))
  if (data.climb) {
    const { window, steered, patient = false, cracked = EARLIEST } = data.climb
    check(flags(window, steered, patient) && bounded(cracked, EARLIEST, LATEST))
  }
  if (data.wormhole !== undefined) {
    const { from, near, far } = data.wormhole
    check(PORTS.includes(from) && vector(near) && unit(near) && vector(far) && unit(far))
  }
  if (data.arcade !== undefined) {
    const { enabled, active, speed } = data.arcade
    check(flags(enabled, active) && speeds.some(n => n === speed))
    check(bounded(data.arcade.pitch, -Math.PI / 2, Math.PI / 2))
    if (active) check(enabled && !finiteFuel && (!data.command || data.command === 'Face target') && !data.docking && !data.burn && assist === 'coast')
  }
  check(vector(data.angular) && vector(data.hold) && bounded(data.clearance, -1e11, 1e28))
  const frame = data.frame && readFrame(data.frame), grids = new Set<BodyId>(), at = (id: BodyId) => frame?.layout.bodies.find((b) => b.id === id) ?? body(id)
  for (const point of [data.ground, data.site]) {
    if (!point) continue
    check(isBodyId(point.id) && vector(point.local) && unit(point.local) && flags(point.grid))
    if (point.grid) { check(hasGrid(at(point.id))); grids.add(point.id) }
  }
  const departure = origin.frame && readFrame(origin.frame)
  check((!frame || frame.ut === data.ut) && (!departure || departure.ut === origin.start))
  return { data, grids, frame, departure }
}

/** Install only after the required terrain has loaded. Roll back the old physical world on any invalid state. */
export function resumeFlight(world: World, file: ReturnType<typeof readFlight>, maps = new Map<BodyId, Heights>()) {
  const { data: d, grids, frame, departure } = file
  for (const id of grids) check(maps.has(id))
  const previous = world.sandbox, ut = world.ut, { climb } = world
  const at = (id: BodyId) => {
    check(isBodyId(id) && world.get(id).exists)
    return world.get(id)
  }
  try {
    world.sandbox = null
    world.climb = d.climb ? new Climb(d.climb) : null
    world.update(d.ut, true)
    if (frame) {
      world.sandbox = new Sandbox(world)
      world.sandbox.restore(frame)
      world.update(d.ut, true)
    }
    const ship = new Ship(world, at(d.host).body.id, { home: d.origin.home, start: d.origin.start, frame: departure })
    ship.finiteFuel = d.finiteFuel
    ship.rockets = d.rockets
    replenish(ship.carrier, d.carrier)
    replenish(ship.shuttle, d.shuttle)
    if (d.mother) {
      check(flags(d.mother.lost) && isBodyId(d.mother.host))
      ship.mothership = new Vessel('Asteria', world.get(d.mother.host))
      ship.mothership.lost = d.mother.lost
      position(ship.mothership, d.mother)
    }
    ship.target = at(d.target)
    if (d.umbra !== undefined) check(ship.umbra.load(d.umbra))
    if (d.lost !== undefined) check(ship.lost.load(d.lost))
    if (d.lake !== undefined) check(ship.titan.load(d.lake))
    if (d.europa !== undefined) check(ship.europa.load(d.europa))
    if (d.lastLight !== undefined) {
      check(d.lastLight && Array.isArray(d.traffic))
      const ports = d.traffic.filter(p => p.name === 'Faraday')
      check(ports.length === 1)
      // Without Jupiter, Faraday drifts on beside whichever world pulls hardest.
      if (world.get('jupiter').exists) check(ports[0]!.host === 'jupiter' && (ports[0]!.lost || at('jupiter').body.gm))
      check(ship.missions.light.load(ship, d.lastLight, ports[0]!.lost))
    }
    if (d.traffic) {
      check(Array.isArray(d.traffic))
      for (const item of d.traffic) {
        check(flags(item.lost))
        let craft = ship.traffic.find(c => c.name === item.name)
        if (!craft && !item.lost) {
          check(canOrbit(at(item.host)))
          craft = stray(item.name, world, at(item.host))
          if (craft) ship.traffic.push(craft)
        }
        if (!craft) continue
        craft.lost = item.lost
        if (!item.lost) craft.host = at(item.host)
        position(craft, item)
      }
      ship.contact = ship.traffic.find(c => c.name === d.contact && !c.lost)
      if (d.moored) {
        check(ship.contact?.role === 'Station' && ship.contact.name === d.moored && !d.ground?.parked && !d.burn && !d.command && !d.docking)
        ship.moored = ship.contact
      }
    }
    ship.pinned = d.pinned ? at(d.pinned) : null
    position(ship, d)
    if (ship.moored) check(ship.moored.offset(ship).length() < 0.01 && ship.moored.speed(ship) < 1e-6)
    ship.holdOffset.fromArray(d.hold)
    ship.power = d.power
    ship.rate = d.rate
    ship.assist = d.assist
    ship.gear = d.gear
    ship.headlights = d.headlights
    ship.landingLights = d.landingLights
    ship.rotationAssist = d.rotationAssist
    if (d.wormhole) {
      check(routeOpen(world))
      ship.wormhole = new Wormhole(world, d.wormhole.from, false, d.wormhole)
    }
    ship.external = d.external
    ship.drive.level = d.level
    ship.bodyClearance = d.clearance
    ship.ground = null
    if (d.site) {
      const { id, local, sun, name, grid } = d.site
      check(landable(at(id)) && vector(sun) && typeof name === 'string' && name.length <= 160)
      ship.site = new Site(at(id), new Vector3().fromArray(sun), new Vector3().fromArray(local), grid ? maps.get(id) : undefined, name)
      ship.site.searching = false
    }
    if (d.ground) {
      const { id, grid, local, parked } = d.ground
      check(landable(at(id)))
      const ground = ship.ground = new Surface(at(id), ship.hullMetres / 17.5)
      if (grid) ground.heights = maps.get(id)
      ground.sample(ship)
      if (parked) {
        check(d.gear && parked.length === 4 && unit(parked))
        ground.local.fromArray(local)
        ground.parked = new Quaternion().fromArray(parked)
        ground.follow(ship, 0)
      }
    }
    if (d.exploration) restoreExploration(ship, d.exploration)
    // Older slots keep their orbital controls. Resume a manual arcade flight at rest.
    if (d.arcade) {
      ship.arcade.enabled = d.arcade.enabled
      ship.arcade.speed = d.arcade.speed
      if (d.arcade.active) check(ship.manualArcade)
      ship.arcade.active = d.arcade.active
    }
    if (d.missions) ship.missions.restore(d.missions)
    if (d.survey) {
      const { log, exposure } = d.survey
      check(Array.isArray(log) && log.length <= world.states.length)
      for (const scan of log) {
        check(isBodyId(scan.id) && typeof scan.name === 'string' && scan.name.length <= 96)
        // Watching an asteroid's impact again takes the date back past a scan.
        check(bounded(scan.ut, EARLIEST, LATEST) && bounded(scan.latitude, -90, 90) && bounded(scan.longitude, -180, 180))
        check([scan.radius, scan.flux, scan.bar, scan.kelvin].every(n => Number.isFinite(n) && n >= 0))
        for (const n of [scan.gravity, scan.escape]) check(n === undefined || Number.isFinite(n) && n >= 0)
        ship.survey.log.set(scan.id, scan)
      }
      if (exposure !== undefined) {
        check(bounded(exposure, 0, 1))
        ship.survey.start()
        ship.survey.progress = exposure
      }
    }
    if (d.home !== undefined) {
      check(typeof d.home === 'string' && d.home.length < 4e6)
      ship.home = d.home
    }
    if (d.defense !== undefined) check(ship.defense.restore(ship, d.defense))
    if (d.burn) {
      const { delay, remaining, acceleration } = d.burn
      check(bounded(delay, 0, 31557600) && vector(remaining) && bounded(acceleration, 1e-12, 2))
      ship.burn = new Burn(delay, new Vector3().fromArray(remaining), acceleration)
    } else if (d.docking) {
      const { body } = ship.defense
      const port = d.port && d.port === body?.name ? body : d.port && d.port !== 'Asteria' ? ship.traffic.find(c => c.name === d.port) : ship.mothership
      check(port && ['Manual', 'Dock', 'Rendezvous'].includes(d.docking))
      if (d.docking === 'Rendezvous') ship.rendezvous(port)
      else ship.dock(port, d.docking === 'Manual')
    } else if (d.command) {
      check(d.command === 'Lift off' || COMMANDS.includes(d.command))
      // Older flights could target the exact spot where field equipment now stands.
      // Keep guidance engaged even if there is no suitable pad near the old pin.
      if (d.command === 'Land' && ship.site?.hazard === 'Occupied site') {
        ship.site.nearby()
        if (ship.site.noMatch) ship.site = null
        ship.lab.say('Occupied site · Landing diverted')
      }
      ship.command(d.command)
    }
    if (d.adventure !== undefined) {
      check(ship.missions.signal.restore(ship, d.adventure.signal))
      check(ship.missions.story.restore(d.adventure.story))
    }
    if (d.echoes !== undefined) check(ship.echoes.restore(d.echoes))
    if (d.ice !== undefined) {
      check(d.ice.tracking === undefined || d.ice.tracking === false || d.ice.tracking === true && ship.echoes.decoded)
      const field = new RingIce(ship, d.ice.tracking)
      check(d.ice.host === 'saturn' && field.host.exists && field.host === ship.host && !ship.mothership &&
        !ship.secured && bounded(d.ice.time, 0, 1e9) && Array.isArray(d.ice.broken) && d.ice.broken.length <= field.rocks.length)
      position(field, d.ice)
      check(field.range(ship) <= 1)
      for (const i of d.ice.broken) {
        check(Number.isInteger(i) && field.rocks[i] && !field.rocks[i]!.broken)
        field.rocks[i]!.broken = true
      }
      field.time = d.ice.time
      field.sweep(ship, 0)
      ship.ice = field
    }
    if (d.visitor !== undefined) check(ship.visitor.restore(ship, d.visitor))
    if (d.forge !== undefined) check(ship.forge.load(d.forge))
    if (d.orbital !== undefined) check(ship.orbital.load(d.orbital))
    if (d.scouting !== undefined) check(ship.scouting.load(d.scouting))
    if (d.samples !== undefined) check(ship.samples.load(d.samples))
    if (d.voyage !== undefined) check(ship.voyage.load(d.voyage))
    if (d.events !== undefined) check(ship.events.load(d.events))
    ship.voyage.observe(ship)
    ship.angular.fromArray(d.angular)
    if (d.arcade) ship.arcade.pitch = d.arcade.pitch
    ship.paused = true
    previous?.dispose()
    return ship
  } catch (e) {
    world.sandbox?.dispose()
    world.sandbox = previous
    world.climb = climb
    world.update(ut, true)
    throw e
  }
}
