import type { App } from '../app.ts'
import { body } from '../data/bodies.ts'
import { blastForecast } from '../sim/hazards.ts'
import type { Ship } from '../sim/ship.ts'
import type { Interior } from '../sim/interior.ts'
import { percent } from '../sim/systems.ts'
import { lagoon, polar, tripBlock, type Trip } from '../sim/expeditions.ts'
import { canFlyPass, type Pass } from '../sim/weather.ts'
import { crossTo, starBlock, type System, systemHere } from '../sim/neighbours.ts'
import { saveBlock, saveFlight } from '../sim/flight-save.ts'
import { Race, raceBlock, type Track } from '../sim/race.ts'
import { Dive, diveBlock, type DiveSite } from '../sim/dive.ts'
import { bestDive, bestRun, keepDive, keepRun, settings } from './race-records.ts'
import { distance, duration } from './dom.ts'

const number = new Intl.NumberFormat('en', { maximumSignificantDigits: 3 })
const value = (n: number) => n > 0 && n < 0.001 ? n.toExponential(1) : number.format(n)

export const CROSSINGS = [
  { title: 'Earth to Saturn', from: 'earth', guided: true },
  { title: 'Saturn to Earth', from: 'saturn', guided: true },
  { title: 'Fly in at Earth', from: 'earth', guided: false },
  { title: 'Fly in at Saturn', from: 'saturn', guided: false },
] as const

export function wormholeHint(ship: Ship) {
  if (ship.wormhole?.active) return 'Pause to look around or skip ahead to arrive in orbit.'
  if (ship.canFaceWormhole) return 'Choose Face wormhole, then thrust forward to cross. Steer to interrupt the turn.'
  if (!ship.canOpenWormhole) return 'Finish the jump or drill, turn off Rocket only and undock. Both planets must still exist.'
  return 'The first two routes fly for you. Choose Fly in to steer through the opening yourself. Turn back to return.'
}

export const endCrossing = (ship: Ship) => ship.wormhole?.active ? 'Skip to arrival' : 'Close wormhole'

/** Acquire the destination heights before a low jump. In normal flight it
 * would be unsafe to replace the ground beneath a ship below 35 km. */
export async function flyPass(app: App, pass: Pass | Trip) {
  const { ship } = app, vessel = app.stage.vessel
  if (!ship || !vessel || ship.preparing || ('site' in pass ? tripBlock(ship, pass) : !canFlyPass(ship, pass))) return
  const request = ship.preparing = { route: pass, controller: new AbortController() }
  try {
    const here = ship.ground?.host.body.id === pass.id ? ship.ground.heights : undefined
    if (pass.id === 'europa') await vessel.prepareEuropa()
    if (pass === lagoon) await vessel.prepareTitan()
    if (pass === polar) await vessel.prepareCrater()
    if (pass.title === 'The Lost Expedition') await vessel.prepareJezero()
    const map = pass.id === 'earth' || pass.id === 'mars' || pass.id === 'moon' ? here ?? await vessel.landscape.restoreMap(body(pass.id), request.controller) : undefined
    if (app.ship === ship && ship.preparing === request) {
      ship.flyPass(pass, map)
      return !!ship.jumpTime
    }
  } catch {
    if (app.ship === ship && ship.preparing === request) app.notice('Terrain unavailable. Try the flight again when connected.')
  } finally {
    if (ship.preparing === request) ship.preparing = undefined
  }
}

/** To another star, or from one to the next. The flight at home waits as it is. */
export function crossOver(app: App, system: System) {
  const { ship } = app
  if (!ship || crossingBlock(ship)) return
  // Going on from another star does not change what waits at home.
  ship.home ??= JSON.stringify(saveFlight(ship))
  crossTo(ship, system)
}

/** Why the ship cannot set out. What waits at home has to be fit to be saved. */
export const crossingBlock = (ship: Ship) => starBlock(ship) || (!ship.home ? saveBlock(ship) : systemHere(ship.world) ? '' : 'Another flight still waits. Return to it or give it up first.')

/** Back to the flight that was left at home, to the minute. */
export function comeHome(app: App) {
  const { ship } = app
  if (!ship || starBlock(ship)) return
  const { home } = ship
  ship.cross('the Sun', () => {
    if (!home) {
      // A flight that was saved out here by itself. The jump is over where the pilot is concerned.
      ship.jumpTime = 0
      return ship.lab.run('Reset flight')
    }
    const failed = () => { if (app.ship === ship) ship.lab.say('No connection home · Try again later') }
    void app.loadFlight(JSON.parse(home)).then((done) => { if (done) app.ship!.paused = false; else failed() }, failed)
  })
}

/** Load the ground if the track has any, and go to the start line against the best run so far. */
export async function startRace(app: App, track: Track) {
  const { ship } = app, vessel = app.stage.vessel, { level } = settings
  if (!ship || !vessel || ship.preparing || raceBlock(ship, track)) return
  const request = ship.preparing = { route: track, controller: new AbortController() }
  try {
    const { world } = track, here = ship.race?.track === track ? ship.race.heights : ship.ground?.host.body.id === world ? ship.ground.heights : undefined
    const heights = track.id === 'ice' ? undefined : here ?? await vessel.landscape.restoreMap(body(world), request.controller)
    if (app.ship !== ship || ship.preparing !== request || raceBlock(ship, track)) return
    ship.preparing = undefined
    const race = new Race(track, level, heights, bestRun(track, level), ship.world.get(world))
    race.onFinish = (run) => { if (run) keepRun(track, level, run) }
    ship.enter(race)
  } catch {
    if (app.ship === ship && ship.preparing === request) app.notice('Terrain unavailable. Try again when connected.')
  } finally {
    if (ship.preparing === request) ship.preparing = undefined
  }
}

export function startDive(app: App, site: DiveSite) {
  const { ship } = app, { level } = settings
  if (!ship || ship.preparing || diveBlock(ship, site)) return
  const dive = new Dive(site, level, bestDive(site, level))
  dive.onFinish = (score) => keepDive(site, level, score)
  ship.enter(dive)
}

export function weatherLabel(ship: Ship) {
  const id = ship.weatherWorld
  return id === 'mars' ? 'Mars dust' : id === 'titan' ? 'Titan rain' : 'Earth storms'
}

const door = (opening: number) => opening === 1 ? 'open' : opening ? 'moving' : 'closed'
export function airlockStatus(v: Interior) {
  return v.airlock.status + ' pressure · Inner ' + door(v.door) + ' · Outer ' + door(v.airlock.outer)
}

export function passHint(ship: Ship) {
  if (ship.systems.simulation) return 'Earth entry is unassisted. Use 1×. Lethal radiation at the Red Spot. Switch to Exploration for that pass.'
  return ship.arcadeMode
    ? 'Arcade holds position. Earth reentry starts a glide. Steer or brake to take over.'
    : 'Earth reentry is unassisted. Use 1× and brake before impact.'
}

export function flightConditions(ship: Ship) {
  if (ship.preparing) return 'Surveying terrain · ' + ship.preparing.route.title
  if (ship.arcade.entering) return 'Earth reentry · Steer or brake to take control'
  if (ship.systems.space.plasma > .1) return 'Plasma · ' + value(ship.systems.space.heating / 1000) + ' kW/m²'
  return ''
}

export function braking(ship: Ship) {
  if (ship.systems.offline) return 'Drives offline'
  if (ship.arcade.active) return 'Auto brake · Release to stop'
  const range = ship.stoppingDistance
  return Number.isFinite(range) ? 'Brake ≈ ' + distance(range) : 'Too little fuel to stop'
}

export const arrival = (s: number) => !s ? 'Passed' : !Number.isFinite(s) ? 'No intercept' : s < 600 ? Math.ceil(s) + ' s' : duration(s)

export function blastStatus(ship: Ship) {
  const forecast = !ship.drive.active && blastForecast(ship)
  if (!forecast || !Number.isFinite(forecast.eta)) return ''
  return forecast.flash ? 'Flash in ' + arrival(forecast.flash) : 'Shock in ' + arrival(forecast.shock)
}

export function systemHint(ship: Ship) {
  if (ship.systems.maintenance.fault) {
    if (ship.moored) return 'Choose Repair and recharge in Ops → Traffic.'
    if (ship.mothership) return 'Dock at a station for repairs. If you return to Asteria, dock her at a station to service both craft.'
    if (ship.field && ship.field.nearest < 30) return 'Choose Clear practice field at the helm before starting a spacewalk.'
    return ship.systems.maintenance.circuit.powered ? 'Take the lift to the airlock and service the panel beside the hatch.' :
      'Take the aft lift to Engineering for diagnostics or dock at a station for repairs.'
  }
  if (ship.rockets) return 'No warp or jumps. Use burns for transfers. Land to refuel.'
  if (ship.finiteFuel) return ship.mothership ? 'Refuel on the ground or dock to transfer fuel.' : 'Land to refuel. Coasting uses no fuel.'
  return ship.systems.simulation ? 'Power and cooling are finite. Coast to recharge.' : 'Unlimited power and protection. Try the practice field at Vesta.'
}

/** The bridge and the two versions of the menu share the same units. */
export function telemetry({ systems: s, field }: Ship) {
  const { space } = s
  const rows: [string, string][] = []
  if (s.tank.limited) rows.push(
    ['Fuel', value(s.tank.fuel) + ' t'], ['Δv left', value(s.tank.budget) + ' km/s'],
  )
  if (s.simulation) rows.push(
    ['Hull', percent(s.hull)], ['Shield', s.maintenance.fault === 'shields' ? 'Fault' : s.shields ? percent(s.shield) : 'Off'],
    ['Power', percent(s.energy)], ['Generation', (s.generation * 100).toFixed(1) + '%/s'],
    ['Demand', (s.draw * 100).toFixed(1) + '%/s'], ['Temperature', Math.round(s.kelvin) + ' K'],
    ['Cooling', s.maintenance.fault === 'cooling' ? 'Passive only' : Math.round(s.coolingRate / 1000) + ' kW/m²'],
  )
  rows.push(['Irradiance', value(space.flux / 1000) + ' kW/m²'], ['Tidal stress', value(space.tides) + ' g'])
  if (space.density) rows.push(['Airspeed', value(space.airspeed) + ' m/s'], ['Dynamic p.', value(space.pressure / 1000) + ' kPa'],
    ['Entry heat', value(space.heating / 1000) + ' kW/m²'])
  if (field && Number.isFinite(field.nearest)) rows.push(['Closest rock', distance(Math.max(0, field.nearest))])
  return rows
}
