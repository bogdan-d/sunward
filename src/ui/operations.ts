import type { App } from '../app.ts'
import { waveLabel } from '../sim/battle.ts'
import { utToDate } from '../sim/clock.ts'
import type { Plot } from '../sim/defense.ts'
import type { PulseTrain } from '../sim/echoes.ts'
import { trips, tripBlock, fieldKeys, iceCamp, jezero, lagoon, polar } from '../sim/expeditions.ts'
import { galleryFinds } from '../sim/gallery.ts'
import { ringBlock } from '../sim/ring-ice.ts'
import { PASSES, WEATHER, canFlyPass } from '../sim/weather.ts'
import { isHole, massLabel, SOLAR_GM } from '../sim/experiment.ts'
import { blastForecast } from '../sim/hazards.ts'
import { EXPEDITIONS, FIELD_RADIUS, RESCUES } from '../sim/missions.ts'
import { LiftRide } from '../sim/orbital-ring.ts'
import { LIGHT_SPEED } from '../sim/relativity.ts'
import { diveBlock, DIVES } from '../sim/dive.ts'
import { clock, PENALTY, raceBlock, type Track, TRACKS } from '../sim/race.ts'
import { CAPACITY, SECTORS } from '../sim/shields.ts'
import type { Ship } from '../sim/ship.ts'
import type { Scan } from '../sim/survey.ts'
import { percent } from '../sim/systems.ts'
import { type Arm, LANCE, WEAPONS } from '../sim/weapons.ts'
import { orbitalPage } from './orbital-kit.ts'
import { Journal } from './journal.ts'
import { BattleSetup } from './battle-setup.ts'
import { debrief } from './debrief.ts'
import { records } from './survival-records.ts'
import { bestDive, bestRun, nextLevel, settings as race_ } from './race-records.ts'
import { openStars } from './star-map.ts'
import { KIND_NAMES, KINDS, type Wonder, WONDERS } from '../sim/creation.ts'
import { beginAgain, BEYOND, CHARTS, decide, type Ending, ENDINGS, GATE_STAR, SITES } from '../sim/beyond.ts'
import { discoveries, noteHere, rename } from '../sim/discoveries.ts'
import { loadStars } from '../view/catalogue.ts'
import { keepDiscoveries } from './discovery-log.ts'
import { openGolf } from './golf.ts'
import { comeHome, crossingBlock, crossOver, startDive, startRace } from './systems.ts'
import { starBlock, journey, lightYears, planetHere, sunFrom, type System, systemHere, SYSTEMS } from '../sim/neighbours.ts'
import { landable } from '../sim/elevation.ts'
import { day, distance, h, mark, number } from './dom.ts'
import { arrival, flyPass, systemHint } from './systems.ts'
import { recoilReport } from './stellar.ts'

/** `dismiss` closes the menu, and `'page'` only on a screen: in a headset it stays beside what was opened. */
interface Control { text: string; value?: string; press: () => void; on?: boolean; dismiss?: boolean | 'page' }
export interface Page {
  journal?: boolean
  title: string
  readout: string
  tip: string
  entries: Control[]
  actions: Control[]
  labels?: [string, string]
  input?: { value: string; placeholder: string; limit: number; change: (value: string) => void }
  dial?: { bearing: number; dish: number; strength: number; previous?: number }
  pulses?: PulseTrain[]
  plot?: Plot
  stats?: [string, string][]
}

function lastLight(ship: Ship): Page {
  const light = ship.missions.light, { port } = light
  const entries: Control[] = [], actions: Control[] = []
  let readout = 'Jupiter · Emergency channel 09'
  let tip = '“Faraday calling any ship in range. We’re losing altitude.” Seven minutes of flight time from arrival. Pause flight to stop the clock.'
  if (port) {
    readout = light.status
    tip = port.lost ? 'The carrier went silent over Jupiter. Replay the call to try a different course.' : light.objective
    if (ship.moored === port) {
      entries.push({ text: 'Leave seat', press: () => ship.changeSeat(), dismiss: true })
      actions.push({ text: 'Undock', press: () => ship.undock() })
      tip = light.safe || light.evacuated ? light.objective : 'Take the aft lift to Airlock, cycle out and enter the station. ' + light.objective
      if (ship.systems.simulation && !light.safe && ship.rate !== 1) {
        tip = `Belt warning · At ${ship.rate}× you have ${90 / ship.rate} real seconds of shielding after separation. Set flight to 1× before undocking.`
      }
    } else if (light.evacuated) {
      tip = ship.host.body.id === 'jupiter' ? 'All five crew members are aboard. Leave the radiation belts for Callisto.' : 'The crew is clear of Jupiter. Replay the call for a new attempt.'
    } else if (light.active) {
      if (ship.jumpTime) tip = 'Approaching Jupiter. Dock at Faraday as soon as the jump ends.'
      else if (ship.docking?.target === port) {
        const { meet, manual, phase } = ship.docking
        tip = manual ? 'Centre the port on the docking scope, then advance slowly to engage the collar.' :
          meet ? phase + ' · Rendezvous holds position. Select Dock at Faraday when in range.' : phase + ' · Stand by for capture.'
        if (meet && ship.canDock(port)) actions.push({ text: 'Dock at Faraday', press: () => ship.dock(port) })
        actions.push({ text: meet ? 'Abort rendezvous' : 'Abort docking', press: () => ship.takeControl() })
      } else if (ship.canDock(port)) {
        actions.push({ text: 'Dock at Faraday', press: () => ship.dock(port) })
        tip = 'Match the station’s fall. Leave your seat once docking is complete.'
      } else if (ship.canJump && !ship.mothership) {
        actions.push({ text: 'Jump to Faraday', press: () => { ship.track(port); ship.jump(port) } })
        tip = 'Return to the station before it breaks up.'
      } else tip = 'Return to Asteria and undock to reach Faraday.'
    }
  }
  if ((!light.active || light.evacuated) && (!ship.moored || ship.moored !== port)) {
    const reason = light.block(ship)
    if (reason) tip = reason
    else if (!ship.jumpTime && ship.rate === 1) actions.push({ text: port ? 'Replay and jump' : 'Answer and jump', press: () => light.start(ship) })
  }
  if (light.screen > 0 && !ship.moored && !ship.jumpTime && ship.host.body.id === 'jupiter') {
    if (!ship.mothership && ship.canJump && (!light.active || light.evacuated || light.screen < 90)) entries.push({ text: 'Jump to Callisto', press: () => { ship.target = ship.world.get('callisto'); ship.jump() } })
    const warning = light.departure(ship)
    if (warning) readout = warning
    else if (ship.systems.simulation && light.screen === 90) tip += ' Radiation screen active within 15 km.'
  }
  if (ship.rate !== 1 && !ship.drive.active) actions.push({ text: 'Set flight to 1×', press: () => ship.rate = 1 })
  if (ship.paused) actions.push({ text: 'Resume flight', press: () => ship.paused = false })
  return { title: 'The Last Light · Fiction', entries, actions, readout, tip, labels: ['Emergency channel', 'Response'] }
}

function traffic(ship: Ship): Page {
  const { contact, docking, moored } = ship
  if (moored) {
    if (moored === ship.missions.light.port && !ship.missions.light.safe) return lastLight(ship)
    const s = ship.systems
    const actions: Control[] = [
      { text: 'Refuel', press: () => ship.refuel() },
      { text: 'Repair and recharge', press: () => ship.service() },
      { text: 'Undock', press: () => ship.undock() },
    ]
    if (!ship.mothership) actions.unshift({ text: 'Leave seat', press: () => ship.changeSeat(), dismiss: true })
    return { title: 'Docked · ' + moored.name, entries: [], actions,
      readout: 'Fuel ' + percent(s.tank.fraction) + ' · Hull ' + percent(s.hull) + ' · Power ' + percent(s.energy),
      tip: ship.missions.receipt || (ship.mothership ? 'Return in Asteria to visit the station on foot.' :
        'Leave your seat and take the aft lift to the Airlock. Cycle out to enter the pressurized docking spine.') }
  }
  const lift = ship.ride ? undefined : LiftRide.near(ship)
  const entries = ship.traffic.filter(c => !c.lost).map(c => ({
    text: c.name + ' · ' + c.host.body.name, on: c === contact, press: () => ship.track(c),
  }))
  const actions: Control[] = []
  let title = contact ? contact.name + ' · ' + contact.role : 'Orbital traffic'
  let readout = 'Track a station or spacecraft.'
  let tip = 'The amber marker points to your selection. Use Rendezvous near the same world.'
  if (contact) {
    const v = contact.speed(ship)
    readout = distance(contact.range(ship)) + '  ·  ' + (v >= 1 ? v.toFixed(2) + ' km/s' : (v * 1000).toFixed(1) + ' m/s') + ' relative'
    tip = ship.landed ? 'Lift off to start a rendezvous.' : !ship.canMeet(contact)
      ? 'Rendezvous requires both craft near the same world with engines online.' : 'Rendezvous approaches under thrust and holds ' + distance(contact.standoff) + ' astern.'
    const active = docking?.target === contact
    if (active) {
      actions.push({ text: docking.meet ? 'Abort rendezvous' : 'Abort docking', press: () => ship.takeControl() })
      tip = docking.phase + ' · ' + contact.name
    } else if (ship.canMeet(contact)) actions.push({ text: 'Rendezvous', press: () => ship.rendezvous(contact) })
    if ((!active || docking.meet) && ship.canDock(contact)) {
      actions.push({ text: 'Dock at station', press: () => ship.dock(contact) })
      if (ship.canHandFly(contact)) actions.push({ text: 'Manual docking', press: () => ship.dock(contact, true) })
    }
    if (!ship.rockets && !ship.jumpTime && !active) actions.push({ text: contact.role === 'Station' ? 'Jump to station' : 'Jump to craft', press: () => ship.jump(contact) })
    actions.push({ text: 'Stop tracking', press: () => ship.track() })
    const m = ship.missions, rescue = m.rescue
    if (rescue?.name === contact.name) {
      if (m.stage === 'Return') {
        title = rescue.crew + ' crew aboard'
        tip = 'Transfer complete. Dock at ' + rescue.port + ' to deliver the crew.'
        const base = ship.traffic.find(c => c.name === rescue.port && !c.lost)
        if (base) actions.unshift({ text: 'Track ' + base.name, press: () => ship.track(base) })
      } else if (m.stage === 'Expired') {
        title = m.objective
        tip = 'The rescue window closed. End the call in Missions to try again.'
      } else {
        title = m.objective
        tip = m.stage === 'Transfer' ? 'Maintain separation and matched velocity until the lock completes.'
          : 'Reach 70–160 m and stay below 1 m/s relative speed. Use Rendezvous to hold position.'
        if (m.stage === 'Intercept' && m.canTransfer(ship)) actions.unshift({ text: 'Transfer crew', press: () => m.transfer(ship) })
      }
    }
  }
  if (ship.ride) {
    title = 'Riding a lift'
    readout = distance(ship.ride.height) + ' above the sea'
    tip = 'Look around. Touch the controls to take over.'
  } else if (lift && !docking) actions.push({ text: lift.down ? 'Ride a lift down' : 'Ride a lift up', press: () => ship.rideLift(), dismiss: true })
  return { entries, actions, title, readout, tip }
}

function report(scan: Scan): Page['stats'] {
  const { latitude, longitude, gravity, bar, escape, flux, kelvin, radius } = scan
  const coordinate = (n: number, hemispheres: string) => Math.abs(n).toFixed(2) + '° ' + hemispheres[n < 0 ? 1 : 0]
  return [
    ['Latitude', coordinate(latitude, 'NS')], ['Longitude', coordinate(longitude, 'EW')],
    ['Gravity', gravity ? number(gravity) + ' m/s²' : 'Unknown'], ['Escape', escape ? number(escape) + ' km/s' : 'Unknown'],
    ['Mean temp.', number(kelvin) + ' K'], ['Air', bar ? number(bar) + ' bar' : 'Vacuum'],
    ['Radius', distance(radius)], ['Irradiance', number(flux) + ' W/m²'],
  ]
}

const studies = ['Black hole', 'Formation', 'Recoil', 'Exchange'] as const
type Study = typeof studies[number]

function physics(ship: Ship, study: Study, cycle: () => void, monitor: () => void): Page {
  if (ship.jumpTime) return { title: 'Flight physics', readout: 'Arriving…', tip: '', entries: [], actions: [] }
  const page = study === 'Exchange' ? exchangeStudy(ship) : study === 'Recoil' ? recoilStudy(ship, monitor)
    : study === 'Formation' ? formationStudy(ship) : blackHoleStudy(ship)
  const gravity = ship.world.sandbox?.gravity ?? 'Newtonian'
  page.entries.unshift({ text: 'Gravity · ' + gravity, press: () => ship.lab.cycleGravity() })
  page.entries.push({ text: 'Reset flight', press: () => ship.lab.run('Reset flight') })
  page.actions.unshift({ text: 'Study · ' + study, press: cycle })
  return page
}

function exchangeStudy(ship: Ship): Page {
  const { lab, world } = ship
  const entries: Control[] = [], actions: Control[] = [
    { text: 'Donor · ' + lab.donor + ' Suns', press: () => { lab.donor = lab.donor === 1.25 ? 0.8 : 1.25 } },
    { text: 'Fill · ' + lab.lobeFill + '%', press: () => lab.cycleFill() },
    { text: 'Mass transfer', press: () => lab.run('Mass transfer') },
  ]
  const pair = world.sandbox?.binary
  if (!pair) return {
    title: 'Mass transfer', readout: 'Lyra and the Sun · 0.03 AU apart', entries, actions,
    tip: 'Start a fresh flight above a close pair. Compare a donor that fills 112% of its Roche lobe with one at 92%.',
  }
  const { donor, receiver, flowing, fill, period } = pair
  if (ship.available('Face target')) for (const body of [donor, receiver]) {
    const target = world.get(body.id)
    entries.push({ text: 'Face ' + body.name, on: ship.target === target && ship.autopilot?.command === 'Face target',
      press: () => { ship.target = target; ship.command('Face target') } })
  }
  const mass = (gm: number) => (gm / SOLAR_GM).toFixed(4) + ' M☉'
  return {
    title: flowing ? 'Gas transfer' : 'No transfer', entries, actions,
    readout: flowing ? donor.name + ' → ' + receiver.name : donor.name + ' and ' + receiver.name,
    stats: [
      ['Donor', mass(donor.gm)], ['Receiver', mass(receiver.gm)],
      ['Lobe fill', (100 * fill).toFixed(2) + '%'], ['Transferred', mass(Math.max(0, -(donor.stellar?.exchange ?? 0)))],
      ['Separation', distance(donor.p.distanceTo(receiver.p))], ['Period', (period / 3600).toFixed(2) + ' h'],
    ],
    tip: 'At 100× watch the period change. M☉ means solar masses. Donor and fill apply to the next flight.',
  }
}

function recoilStudy(ship: Ship, monitor: () => void): Page {
  const { lab, world } = ship
  const entries: Control[] = [], actions: Control[] = []
  const pair = recoilReport(world)
  actions.push(
    { text: 'Star · ' + lab.progenitor + ' Suns', press: () => { lab.progenitor = lab.progenitor === 12 ? 30 : 12 } },
    { text: 'Kick · ' + lab.kick + ' km/s', press: () => lab.cycleKick() },
    { text: 'Binary recoil', press: () => lab.run('Binary recoil') },
  )
  if (!pair) return {
    title: 'Binary recoil', readout: 'Vesper and the Sun · 0.12 AU apart', entries, actions,
    tip: 'Start a fresh flight above a supernova. Compare a −150 km/s kick with zero. Use Exploration for protection from the blast.',
  }
  const { core, speed, kick, status, orbit } = pair
  const target = world.get(core.id)
  if (ship.available('Face target')) entries.push({ text: 'Face remnant',
    on: ship.target === target && ship.autopilot?.command === 'Face target',
    press: () => { ship.target = target; ship.command('Face target') } })
  entries.push({ text: 'Blast monitor', press: monitor })
  return {
    title: status, readout: (isHole(core) ? 'Black hole' : 'Neutron star') + ' · ' + kick + ' km/s kick', entries, actions,
    stats: [
      ['Relative', speed.toFixed(1) + ' km/s'], ['Escape', orbit.escape.toFixed(1) + ' km/s'],
      ['Separation', distance(target.position.distanceTo(world.get(orbit.host.id).position))], ['Eccentricity', orbit.e.toFixed(3)],
      ['Closest', distance(orbit.near)], ['Remnant', massLabel(core.gm)],
    ],
    tip: 'Try 100×. A negative kick opposes the orbital motion. The star and kick controls apply to the next flight.',
  }
}

function formationStudy(ship: Ship): Page {
  const { lab, world } = ship
  const entries: Control[] = [], actions: Control[] = []
  const disk = world.sandbox?.formation, growth = world.sandbox?.growth, target = ship.target.body
  actions.push(
    { text: 'Side speed · ' + lab.diskSpeed + '%', press: () => lab.cycleDiskSpeed() },
    { text: 'Planet formation', press: () => lab.run('Planet formation') },
  )
  if (growth && ship.available('Face target')) entries.push({ text: 'Face target',
    on: ship.autopilot?.command === 'Face target', press: () => ship.command('Face target') })
  if (!disk || !growth) return { title: 'Planet formation', readout: '10 rocky embryos · 5 close approaches',
    entries, actions, tip: 'Start a fresh flight beside Ember and Flint. Try 15% of escape speed for a merger, then repeat at 80%.' }
  return {
    title: 'Planet formation · ' + growth.count + ' bodies', entries, actions,
    readout: 'Initial side speed · ' + disk.stirring + '% of escape speed',
    stats: [
      ['Disk mass', massLabel(growth.gm)], ['Largest', growth.largest?.name ?? '—'],
      ['Target', target.name], ['Radius', distance(target.radius)],
      ['Mass', massLabel(target.gm ?? 0)], ['Gravity', number(1000 * (target.gm ?? 0) / target.radius ** 2) + ' m/s²'],
    ],
    tip: 'Try 100×. Open Science to scan Ember before and after the approach. Side speed applies to the next flight.',
  }
}

function blackHoleStudy(ship: Ship): Page {
  const { lab, reference } = ship
  const gravity = ship.world.sandbox?.gravity ?? 'Newtonian'
  const entries: Control[] = [], actions: Control[] = []
  if (isHole(reference.body) && !ship.impact && !ship.secured && !ship.systems.offline) {
    entries.push({ text: 'Face hole', on: ship.target === reference && ship.autopilot?.command === 'Face target',
      press: () => { ship.target = reference; ship.command('Face target') } })
  }
  actions.push(
    { text: 'Side speed · ' + lab.sideSpeed.toFixed(3) + ' c', press: () => lab.cycleSpeed() },
    { text: 'Relativistic pass', press: () => lab.run('Relativistic pass') },
    { text: 'Newtonian pass', press: () => lab.run('Newtonian pass') },
  )
  if (!isHole(reference.body)) return {
    title: 'Black hole approach', readout: '500,000 Suns · Start at 12 horizon radii', entries, actions,
    tip: 'Each pass starts a fresh flight. Try both models at 0.162 c. The Gravity control changes the current flight in place.',
  }
  const { hit, course, radius, p, v, compact } = ship.navigation
  const speed = ship.arcade.active ? ship.arcade.velocity.length() : compact ? compact.speed : v.length()
  const units = (km: number) => number(km / radius) + ' Rₛ'
  const captured = ship.impact === reference
  const title = captured ? 'Horizon crossed' : ship.drive.active ? 'In warp' : ship.arcade.active ? 'Arcade flight' : isFinite(hit) ? 'Plunge · ' + arrival(hit)
    : course?.inbound ? 'Approaching' : 'Receding'
  return {
    title, readout: number(reference.body.gm! / SOLAR_GM) + ' Suns · ' + gravity,
    entries, actions, stats: [
      ['Range', units(p.length())], ['Closest', ship.arcade.active || !course ? '—' : course.near < radius ? 'Inside' : units(course.near)],
      ['Horizon', distance(radius)], [ship.arcade.active ? 'Arcade speed' : compact ? 'Local speed' : 'Speed', captured || speed == null ? '—' : (speed / LIGHT_SPEED).toFixed(3) + ' c'],
    ],
    tip: 'Rₛ is the horizon radius. Distances are from the centre. ' + (captured ? 'Choose a new pass to try again.'
      : 'Try 10×. Side speed applies to the next pass.'),
  }
}

function combat(ship: Ship, setup: BattleSetup): Page {
  const guns = ship.weapons, run = guns.survival, custom = guns.custom, shields = guns.shields
  // A keyboard shortcut can launch a regular drill while the editor is open.
  if (guns.drill && !custom) setup.open = false
  if (setup.open) return setup.read(ship)
  const block = ship.paused ? 'Resume flight to arm weapons.' : guns.block
  const entries: Control[] = block ? [] : (guns.drill ? WEAPONS : [...WEAPONS, LANCE] as const).map((text: Arm) => ({ text, on: guns.selected === text, press: () => guns.select(text) }))
  const actions: Control[] = []
  if (!block && guns.enemy && !guns.result) {
    entries.push({ text: guns.pinned ? 'Release target' : 'Lock target', on: !!guns.pinned, press: () => guns.togglePin() })
    if (guns.remaining > 1) entries.push({ text: 'Next target', press: () => guns.nextTarget() })
    if (ship.manualArcade && !ship.autopilot && !ship.burn)
      entries.push({ text: 'Tracking assist', on: guns.tracking, press: () => guns.toggleTracking() })
  }
  if (!block && (!guns.drill || custom)) {
    if (shields && !guns.result) actions.push({
      text: 'Balance shields', value: guns.balanceStatus, press: () => guns.balanceShields(),
    })
    if (custom && !ship.battleBlock(custom.site)) actions.push({
      text: 'Retry battle', press: () => ship.flyBattle(custom), dismiss: true,
    })
    actions.push({ text: custom ? 'Edit battle' : 'Custom battle', press: () => setup.edit(ship) })
  }
  if (!custom && ship.canAmbush && (!guns.drill || guns.ambush && guns.result)) {
    if (!run) actions.push({
      text: guns.ambush ? 'Retry ambush' : 'Asteroid ambush', press: () => ship.flyAmbush(), dismiss: true,
    })
    actions.push({ text: run ? 'Retry Vesta' : 'Vesta · 3 waves', press: () => ship.flyAmbush(3), dismiss: true })
  }
  if (!custom && !block && !guns.drillBlock && !run && !guns.ambush) {
    const active = guns.fighters.length, drones = guns.drones.length > 0
    actions.push({
      text: drones ? guns.result ? 'Retry drill' : 'End drill' : 'Start drone drill',
      press: () => guns.toggleDrill(), dismiss: !drones || !!guns.result,
    })
    if (!active || guns.result) (guns.drill ? actions : entries).push(
      { text: 'Difficulty · ' + guns.difficulty, press: () => guns.cycleDifficulty() },
      { text: 'Fighters · ' + guns.fighterCount, press: () => guns.cycleFighters() },
    )
    const mode = guns.fighterCount === 1 ? 'duel' : 'squadron'
    actions.push({
      text: active === guns.fighterCount ? (guns.result ? 'Retry ' : 'End ') + mode
        : guns.fighterCount === 1 ? 'Duel Shrike' : 'Fight squadron',
      press: () => guns.toggleDrill('fighter'), dismiss: !active || !!guns.result,
    })
  }
  if (!block && !guns.drillBlock && !guns.drill) actions.push({
    text: 'Survival · ' + guns.survivalMode,
    press: () => { guns.survivalMode = guns.survivalMode === '5 waves' ? 'Endless' : '5 waves' },
  })
  if (!custom && !block && !guns.drillBlock && !guns.ambush && (!guns.drill || run && guns.result)) actions.push({
    text: run ? 'Retry survival' : 'Start survival',
    press: () => guns.toggleDrill('survival'), dismiss: true,
  })
  if (guns.selected) (guns.drill ? actions : entries).push({ text: 'Safe weapons', press: () => guns.safe() })
  const best = records[run?.mode ?? guns.survivalMode], vesta = records.Vesta
  const record = !best ? 'Custom scores stay out of survival records' : (run && guns.result && best.newScore ? 'New best ' : 'Best ') + best.score + ' pts · Wave ' +
    best.wave + ' · Streak ' + best.streak + (best.saved ? '' : ' · Session only')
  if (guns.result) {
    const report = debrief(guns)
    if (run) return {
      entries, actions, title: (run.mode === 'Vesta' ? 'Vesta · ' : '') + report.title + ' · ' + run.score + '\u00a0pts', readout: report.readout,
      stats: [
        ['Kills', run.kills + ' · +' + run.killPoints], ['Top streak', run.bestStreak + ' · +' + run.streakPoints],
        ['Accuracy', percent(run.accuracy) + ' · +' + run.accuracyPoints],
        guns.ambush ? ['Clean waves', run.cleanWaves + ' · +' + run.cleanPoints] : ['Time', '+' + run.timePoints],
        [guns.healthLabel, '+' + run.guardPoints], ...report.stats,
      ],
      tip: record + '. ' + (block || guns.drillBlock || (guns.ambush ? 'Each wave cleared without hitting a rock earns 50 points.'
        : guns.healthLabel + ' points add up across waves. Weapons show use and accuracy.')),
    }
    return {
      ...report, entries, actions,
      tip: block || guns.drillBlock || (custom ? ship.battleBlock(custom.site) || 'Retry the same battle or edit the setup. Safe weapons ends training.'
        : guns.ambush ? 'Retry with fresh cover or safe weapons to clear the field and stay at Vesta.'
        : 'Weapon use and accuracy. The laser counts time on target. Each missile or slug counts once.'),
    }
  }
  const levels = shields ? SECTORS.map(side => side + ' ' + percent(shields.charge[side] / CAPACITY)).join(' · ') : ''
  if (run?.recovery && run.next) return {
    title: run.progress + ' clear', entries, actions,
    readout: waveLabel(run.next) + ' in ' + run.recoverySeconds + ' s',
    stats: [[guns.healthLabel, guns.guard + '%'], ['Kills', String(run.kills)], ['Score', run.score + ' pts'], ['Streak', String(run.streak)]],
    tip: block || (shields ? levels + '. Close to resume. ' + (run.repairRate ? 'Hull repairs at ' + run.repairRate + ' points per second.' : 'No hull repairs this break.')
      : custom ? 'Close the menu to resume. ' + (run.repairRate ? 'Guard recovers ' + run.repairRate + ' points per second.' : 'No guard recovery before this wave.')
      : guns.ambush ? 'Close the menu to resume. Avoid rocks during repairs. A collision counts against the next wave.'
      : 'Guard recovers ' + run.repairRate + ' points per second. The next wave attacks automatically.'),
  }
  const info = guns.selected === 'Laser' ? 'Strips shields and burns deeper the longer it stays on bare hull. Weakens beyond 25 km. Point at a rocket to shoot it down.'
    : guns.selected === 'Missiles' ? 'Launch with green brackets for a guided shot. Four tubes, each reloads in two seconds. Best against bare hull.'
    : guns.selected === 'Railgun' ? 'Aim at the cyan diamond to lead a moving target. Slugs punch part of their damage through shields.'
    : guns.selected === LANCE ? 'Fire once to light it, again to put it out. Destroys the navigation target.'
    : guns.survivalMode === 'Endless' ? 'After wave 5, Veterans fire faster and you recover less guard between waves.'
    : ship.canAmbush ? 'Both asteroid fights jump to Vesta. Choose a single ambush at your difficulty or three waves from Cadet to Veteran.'
    : 'Fire first to begin. In survival, chain kills without taking a hit to earn bonus points.'
  const left = guns.fighters.length > 1 ? guns.remaining + ' left · ' : ''
  return {
    title: run ? (custom ? 'Custom · ' : guns.ambush ? 'Vesta · ' : '') + run.progress + ' · ' + run.current.difficulty
      : custom ? 'Custom battle · ' + custom.waves[0].difficulty
      : guns.ambush ? 'Asteroid ambush · ' + guns.difficulty
      : (guns.selected || 'Weapons safe') + (guns.fighters.length ? ' · ' + guns.difficulty : ''), entries, actions,
    readout: guns.selected === LANCE ? guns.status : guns.enemy ? guns.enemyName + ' · ' + guns.enemy.at.length().toFixed(2) + ' km · ' + left + guns.healthLabel + ' ' + guns.guard + '%'
      : !guns.drill && best?.wave ? record : 'Training targets and Vesta field rocks only',
    stats: run ? [['Score', run.score + ' pts'], ['Streak', String(run.streak)]]
      : guns.selected === LANCE ? undefined : guns.selected ? [['Status', guns.status], ['Heat', percent(guns.heat)]]
      : ship.canAmbush && vesta.wave ? [['Vesta best', vesta.score + ' pts'], ['Wave / streak', vesta.wave + ' / ' + vesta.streak]] : undefined,
    tip: block || (shields ? levels + '. Close to resume. ' + (guns.waitingForShot ? 'Fire first to start the battle.' : 'Turn to let a damaged shield recharge.')
      : custom ? 'Close the menu to resume. ' + (guns.waitingForShot ? 'Fire first to start the battle.' : info)
      : guns.ambush ? 'Close the menu to resume. A collision costs 15 guard.' +
      (run ? ' Clear the wave without hitting a rock for 50 extra points.' : '') : '')
      || guns.selected !== LANCE && guns.drillBlock || guns.coverHint || (guns.screenedBy ? 'A wingmate is covering your target. Strafe for a clear shot or switch to the escort.'
      : guns.tracking ? 'Assist follows near the bow. Steer to take over. Green brackets mean on target.' : info),
  }
}

const pages = ['Traffic', 'Science', 'Missions', 'Signal', 'Events', 'Physics', 'Combat'] as const

export class Operations {
  constructor(private readonly app: App) { keepDiscoveries() }
  private journal?: Journal
  private sciencePage?: 'trips' | 'lab' | 'orbit' | 'saturn'
  private page: typeof pages[number] = 'Traffic'
  private selected?: Scan
  private monitor = false
  private evidence = false
  private light = false
  private expedition?: 'visitor' | 'ice' | 'lost' | 'dark' | 'echoes' | 'defense'
  private repair = false
  private forge = false
  private races = false
  private dives = false
  private stars = false
  private star: System = SYSTEMS[1]!
  private study?: Study
  private readonly setup = new BattleSetup()

  read(ship: Ship) {
    const tabs = pages.map(text => ({ text, on: this.page === text, press: () => {
      this.page = text
      this.monitor = false
      this.evidence = false
      this.light = false
      this.expedition = undefined
      this.journal = undefined
      this.sciencePage = undefined
      this.repair = false
      this.forge = false
      this.races = this.dives = this.stars = false
      this.setup.open = false
    } }))
    const content = this.page === 'Events' ? this.events(ship) : this.page === 'Signal' ? this.adventure(ship) : this.page === 'Science' ? this.science(ship) : this.page === 'Missions' ? this.missions(ship)
      : this.page === 'Physics' ? this.physics(ship) : this.page === 'Combat' ? this.combat(ship) : traffic(ship)
    return { ...content, tabs, page: this.page }
  }

  private combat(ship: Ship): Page {
    if (this.forge) {
      const page = ship.forge.page()
      return { ...page, actions: [...page.actions, { text: 'Back to combat', press: () => this.forge = false }] }
    }
    const page = combat(ship, this.setup)
    if (!this.setup.open && !ship.weapons.drill) page.actions.push({
      text: 'Nightforge', on: ship.forge.active, press: () => { this.forge = true },
    })
    return page
  }

  private events(ship: Ship): Page {
    const { events } = ship, { active, frequency } = events
    const entries: Control[] = []
    if (active) {
      if (active.deferred) entries.push({ text: 'Resume event', press: () => events.resume() })
      else {
        const station = events.obscuredStation
        if (station && ship.canJump && !ship.paused) entries.push({ text: 'Jump to ' + station.name, dismiss: true, press: () => {
          if (events.obscuredStation === station) { ship.track(station); ship.jump(station) }
        } })
        else if (ship.canFaceEvent && !station) entries.push({ text: 'Face source', dismiss: true, press: () => ship.faceTarget('event') })
        for (const text of events.actions) entries.push({ text, press: () => {
          if (events.active !== active) return
          events.use(text)
          if (ship.missions.rescue) this.page = 'Missions'
        } })
        entries.push({ text: 'Defer', press: () => events.defer() })
      }
      entries.push({ text: 'Ignore', press: () => { if (events.active === active) events.ignore() } })
    } else if (events.canListen) entries.push({ text: 'Listen now', press: () => events.listen() })
    const actions: Control[] = (['Off', 'Rare', 'Normal', 'Frequent'] as const).map(text => ({
      text, on: frequency === text, press: () => events.setFrequency(text),
    }))
    return { title: events.title, readout: events.readout, tip: events.tip, entries, actions }
  }

  private echoes(ship: Ship): Page {
    const { echoes, ice } = ship
    const entries: Control[] = echoes.actions.map(text => ({ text, press: () => echoes.use(text) }))
    const actions: Control[] = []
    let { readout, tip } = echoes
    if (echoes.decoded && !echoes.inspected) {
      const block = ringBlock(ship)
      if (block) tip = block
      else if (!ice?.tracking) entries.push({ text: 'Follow signal', dismiss: true, press: () => ship.visitRings(true) })
      else {
        readout = ice.guidance(ship)
        const leg = ice.nextLeg
        tip = 'Pass the first pair, then steer left. Stop about 60 m from the pulse, facing it. Leave your seat and take the lift to Airlock.'
        if (ship.paused) tip = 'Resume flight to continue through the ice.'
        else if (ship.arcade.leg) entries.push({ text: 'Brake', press: () => ship.stop() })
        else if (ship.manualArcade) {
          if (leg) {
            entries.push({ text: leg.name, dismiss: true, press: () => ship.crossGap() })
            tip = 'Pilot between the boulders or fly one assisted leg at a time. Reopen Ops for the next leg. Thrust or brake to take over.'
          } else if (ice.rangeToSignal > 90) tip = 'Outside the safe approach. Steer between the ice manually or restart the passage for assistance.'
          entries.push({ text: 'Face signal', dismiss: true, press: () => ship.faceTarget('signal') })
        }
        actions.push({ text: 'Restart passage', dismiss: true, press: () => ship.visitRings(true) })
      }
    }
    if (ice?.tracking && !ringBlock(ship)) actions.push({ text: 'Return to orbit', dismiss: true, press: () => {
      ship.target = ship.world.get('saturn')
      ship.jump()
    } })
    if (echoes.choice) actions.push({ text: 'Replay signal', press: () => {
      ship.voyage.preserve(ship, 'echoes')
      if (ice) ice.tracking = false
      echoes.reset()
    } })
    actions.push({ text: 'Back to signal', press: () => this.expedition = undefined })
    return { title: 'Echoes of Saturn · Fiction', labels: ['Receiver', 'Expedition'], readout, tip, entries, actions, pulses: echoes.pulses }
  }

  private adventure(ship: Ship): Page {
    const { signal, story } = ship.missions
    if (this.expedition === 'echoes') return this.echoes(ship)
    if (this.expedition === 'defense') {
      const page = ship.defense.page(ship)
      return { ...page, title: 'Planetary defense · Fiction', labels: ship.defense.active ? ['Asteroid', 'Mission'] : ['Warning time', 'Survey'],
        actions: [...page.actions, { text: 'Back to signal', press: () => this.expedition = undefined }] }
    }
    if (this.expedition === 'visitor') {
      const page = ship.visitor.page(ship)
      const log = ship.samples.visitorLog
      if (ship.visitor.locked && ship.samples.cargo?.core.world === 'visitor') {
        page.tip = 'Core aboard. Run the analyser on the science deck or in Ops → Science → Science lab.'
      } else if (log && !ship.visitor.active) {
        page.tip = log
      }
      return { ...page, title: 'The Visitor · Fiction', labels: ['Tracking', 'Encounter'],
        actions: [...page.actions, { text: 'Back to signal', press: () => this.expedition = undefined }] }
    }
    if (this.expedition === 'dark') {
      const survey = ship.umbra
      const block = ship.preparing ? 'Wait for the terrain survey.' : tripBlock(ship, polar)
      return {
        title: 'The Dark Side · Fiction', labels: ['South pole', 'Receiver'],
        readout: block || (survey.choice ? 'Survey complete' : survey.status),
        tip: survey.log,
        entries: ship.preparing ? [{ text: 'Cancel flight request', press: () => ship.cancelPass() }]
          : block ? [] : [{ text: survey.instruments.length ? 'Return to crater' : 'Visit crater', dismiss: true, press: () => void flyPass(this.app, polar) }],
        actions: [{ text: 'Back to signal', press: () => this.expedition = undefined }],
      }
    }
    if (this.expedition === 'lost') {
      const { lost } = ship
      const block = ship.preparing ? 'Wait for the terrain survey.' : tripBlock(ship, jezero)
      const entries: Control[] = []
      const deciding = lost.stage === 'recovered'
      if (deciding) entries.push(
        { text: 'Relay call', press: () => lost.decide('relay') },
        { text: 'Seal channel', press: () => lost.decide('seal') },
      )
      else if (ship.preparing) entries.push({ text: 'Cancel flight request', press: () => ship.cancelPass() })
      else if (!block) entries.push({
        text: lost.finished ? 'Replay expedition' : lost.stage === 'trail' ? 'Follow crawler' : 'Return to Jezero',
        dismiss: true, press: () => void flyPass(this.app, jezero),
      })
      return {
        title: 'The Lost Expedition · Fiction', labels: ['Jezero', 'Receiver'],
        readout: deciding ? 'Recovered tape' : block || (lost.finished ? 'Case closed' : 'Mars · Saffron colony'),
        tip: lost.log, entries, actions: [{ text: 'Back to signal', press: () => this.expedition = undefined }],
      }
    }
    if (this.expedition === 'ice') {
      const survey = ship.europa
      const block = ship.preparing ? 'Wait for the terrain survey.' : tripBlock(ship, iceCamp)
      return {
        title: 'Beneath Europa · Fiction', labels: ['Ice station', 'Receiver'],
        readout: survey.record ? block || 'Dive log · Recovered' : survey.ready ? 'Shaft open' : survey.scans ? 'Survey in progress' : 'Europa · Ice station 06',
        tip: survey.log || block || 'A moving echo under the ice. Read the two gauges, drill when the ice slackens and take the sub down. Bring the recording back through the shaft.',
        entries: ship.preparing ? [{ text: 'Cancel flight request', press: () => ship.cancelPass() }]
          : block ? [] : [{ text: survey.scans ? 'Return to camp' : 'Visit ice camp', dismiss: true, press: () => void flyPass(this.app, iceCamp) }],
        actions: [{ text: 'Back to signal', press: () => this.expedition = undefined }],
      }
    }
    if (this.light) {
      const page = lastLight(ship)
      page.entries.push({ text: 'Back to signal', press: () => this.light = false })
      return page
    }
    if (this.evidence) {
      const file = story.page(null)
      return {
        ...file, labels: ['Evidence', 'Receiver'],
        entries: file.actions.map(text => ({ text, press: () => {
          if (text === 'Restart') ship.voyage.preserve(ship, 'freighter')
          story.use(text, null)
        } })),
        actions: [{ text: 'Back to signal', press: () => this.evidence = false }],
      }
    }
    const radio = signal.page(ship)
    return {
      ...radio, title: 'The Silent Freighter · Fiction',
      actions: [...radio.actions, ...(signal.located ? [{ text: 'Evidence log', press: () => this.evidence = true }] : []),
        { text: 'Planetary defense', on: ship.defense.active, press: () => this.expedition = 'defense' },
        { text: 'The Last Light', on: ship.missions.light.active, press: () => this.light = true },
        { text: 'Beneath Europa', on: !!ship.europa.record, press: () => this.expedition = 'ice' },
        { text: 'The Lost Expedition', on: ship.lost.finished, press: () => this.expedition = 'lost' },
        { text: 'The Dark Side', on: !!ship.umbra.choice, press: () => this.expedition = 'dark' },
        { text: 'The Visitor', on: ship.visitor.active || !!ship.samples.visitorLog, press: () => this.expedition = 'visitor' },
        { text: 'Echoes of Saturn', on: ship.echoes.decoded, press: () => this.expedition = 'echoes' }],
    }
  }

  private physics(ship: Ship) {
    const sim = ship.world.sandbox
    const study = this.study ?? (sim?.formation ? 'Formation' : sim?.binary ? 'Exchange' : sim?.blasts.some(m => m.blast?.launch) ? 'Recoil' : 'Black hole')
    return physics(ship, study, () => { this.study = studies[(studies.indexOf(study) + 1) % studies.length] },
      () => { this.page = 'Science'; this.monitor = true })
  }

  private place?: string
  private naming?: string
  private logbook = false

  /** What was found out there, what is still missing, and where to look next. */
  private discoveries(ship: Ship): Page {
    const { stars, worlds, landed, read, kinds, wonders } = discoveries.totals, map = discoveries.catalogue
    const open = (id: string) => () => void openStars(this.app).then(() => { const i = ship.atlas?.stars.index(id); if (i !== undefined) ship.atlas!.pick(i, true) })
    // Names need the map. Fetch it the first time somebody looks.
    if (!map && discoveries.leads.length) void loadStars().catch(() => {})
    const entries: Control[] = map ? discoveries.leads.slice(-7).reverse().flatMap((id) => { const i = map.index(id); return i === undefined ? [] : [{ text: map.name(i), dismiss: 'page' as const, press: open(id) }] }) : []
    const missing = KINDS.filter((kind) => !kinds.has(kind)).map((kind) => KIND_NAMES[kind].toLowerCase()), rare = (Object.keys(WONDERS) as Wonder[]).filter((w) => w !== 'ruins' || wonders.has(w))
    return { title: 'Discoveries', labels: ['Leads', 'Navigation'], entries, readout: worlds ? kinds.size + ' of ' + KINDS.length + ' kinds of world · ' + wonders.size + ' of ' + rare.length + ' wonders' : 'Nothing yet',
      actions: [{ text: 'Star map', dismiss: 'page', press: () => void openStars(this.app) }, ...(read || discoveries.story.gate ? [{ text: 'The Other Side', press: () => { this.tale = true } }] : []), { text: 'Back', press: () => { this.logbook = false } }],
      stats: [['Stars', String(stars)], ['Worlds', String(worlds)], ['Landed on', String(landed)], ['Markers', String(read)]],
      tip: !worlds ? 'Jump to a star and fly to its worlds. The ship scans each one that you face from nearby.'
        : (wonders.size ? 'Found: ' + rare.filter((w) => wonders.has(w)).map((w) => WONDERS[w].title.toLowerCase()).join(', ') + '. ' : '') + (missing.length ? 'Not seen yet: ' + missing.join(', ') + '.' : 'You have seen every kind of world.') }
  }

  private tale = false
  /** The story of the stones, what was read so far, and the decision at its end. */
  private story(ship: Ship): Page {
    const { story, totals: { read } } = discoveries, { gate } = ship.beyond, here = systemHere(ship.world)?.id === BEYOND.id, entries: Control[] = [], actions: Control[] = []
    if (story.end) entries.push({ text: 'Begin again', press: () => beginAgain(ship) })
    else if (here && story.sites.includes(4)) for (const ending of Object.keys(ENDINGS) as Ending[]) entries.push({ text: ENDINGS[ending].act, press: () => decide(ending, ship) })
    if (gate && !ship.jumpTime) {
      if (ship.canJump) actions.push({ text: 'Jump to the gate', dismiss: true, press: () => { ship.jump(gate); ship.beyond.tracking = true } })
      if (ship.manualArcade) actions.push({ text: 'Face the gate', dismiss: true, press: () => { ship.beyond.tracking = true; ship.faceTarget() } })
    }
    actions.push({ text: 'Back', press: () => { this.tale = false } })
    const last = story.sites.at(-1)
    return { title: story.end ? ENDINGS[story.end].title : 'The Other Side', labels: [story.end ? 'Story' : 'Decide', 'Gate'], entries, actions, stats: [['Charts', String(read)], ['Sites', story.sites.length + ' of 3']],
      readout: last !== undefined ? SITES[last]!.title : story.gate ? 'The gate at ' + GATE_STAR : read + ' of ' + CHARTS + ' charts',
      tip: story.end ? ENDINGS[story.end].text : last !== undefined ? SITES[last]!.text : here ? 'Radar finds ruins on three of these worlds. Scan them, and land where the walls are.' : gate ? 'Fly through the ring. What you left at home waits for you.' : story.gate ? 'The lines on three charts cross at ' + GATE_STAR + ', 15 light years from the Sun.' : 'Some worlds have an echo from the ground. Each stone carries a chart, and the charts belong together.' }
  }

  private neighbours(ship: Ship): Page {
    const here = systemHere(ship.world)
    // However the ship came here, show where it is. On the other side that is the story, until the pilot has found their way.
    if (here?.id !== this.place) { this.place = here?.id; this.stars = !here && this.stars; this.tale = here?.id === BEYOND.id && !discoveries.story.sites.length && !discoveries.story.end }
    if (this.tale) return this.story(ship)
    if (this.logbook) return this.discoveries(ship)
    const home: Control = { text: 'Return to the Sun', dismiss: true, press: () => comeHome(this.app) }, block = crossingBlock(ship), years = (x: number) => x.toFixed(1) + ' years'
    if (here && !this.stars) {
      const planet = planetHere(ship.world, ship.target.body.id), { body } = ship.target, note = noteHere(ship.world, body), actions: Control[] = []
      const naming = note && this.naming !== undefined ? this.naming : undefined
      if (naming !== undefined) return { title: 'Name this world', labels: ['', 'Name'], entries: [], readout: planet!.name, tip: 'The name stays in your log and on the star map.',
        input: { value: naming, placeholder: 'Name of the world', limit: 24, change: (text) => { this.naming = text.slice(0, 24) } },
        actions: [{ text: 'Keep the name', press: () => { rename(ship.world, body, this.naming ?? ''); this.naming = undefined } }, { text: 'Cancel', press: () => { this.naming = undefined } }] }
      this.naming = undefined
      const worlds = ship.world.states.filter(({ exists, body }) => exists && body.system), at = worlds.indexOf(ship.target)
      const step = (by: number) => () => { ship.target = worlds[(at + by + worlds.length) % worlds.length]! }
      const entries: Control[] = worlds.length > 1 ? [{ text: 'Next world', press: step(1) }, { text: 'Previous world', press: step(-1) }] : []
      if (!ship.jumpTime && ship.canJump) entries.push({ text: 'Jump to ' + ship.target.body.name, dismiss: true, press: () => ship.jump() })
      if (note) entries.push({ text: 'Name it', press: () => { this.naming = note.name ?? '' } })
      if (here.id !== BEYOND.id) entries.push({ text: 'Discoveries', press: () => { this.logbook = true } })
      if (ship.beyond.gate || here.id === BEYOND.id) entries.push({ text: 'The Other Side', press: () => { this.tale = true } })
      const { show } = this.app.stage
      if (here.id !== BEYOND.id) actions.push({ text: 'Constellations', on: show.constellations, press: () => { show.constellations = !show.constellations } })
      if (ship.manualArcade) actions.push({ text: 'Face the Sun', dismiss: true, press: () => ship.faceTarget('home') })
      if (here.id !== BEYOND.id) actions.push({ text: 'Star map', dismiss: 'page', press: () => void openStars(this.app) })
      if (!block) actions.push(home)
      const star = here.second?.name === ship.target.body.name ? here.second : ship.target.body.id === 'sun' ? here : undefined
      const measured = !planet?.found || planet.weight === 'true' ? '' : planet.weight === 'guess' ? ', estimated' : ' at least', size = !planet?.found || planet.measured ? '' : ', estimated'
      return { title: ship.target.body.name, labels: ['System', 'Navigation'], entries, actions, readout: note && body.world && discoveries.calls(body.world) ? note.wonder === 'ruins' ? 'Land at the Ruins and find the stone in the middle.' : 'Land at the Echo and walk up to what stands there.' : here.name + ' · ' + lightYears(here).toFixed(1) + ' light years from home',
        stats: planet ? [['Mass', number(planet.mass) + ' Earths' + measured], ['Radius', number(planet.size) + ' Earths' + size], [planet.around === undefined ? 'Year' : 'Month', number(planet.days) + ' days'],
          ['Kind', note ? KIND_NAMES[planet.kind] : 'Not scanned'], ...(note || planet.found ? [[planet.found ? 'Without air' : 'Ground', Math.round((planet.found ? planet.kelvin : planet.ground ?? planet.kelvin) - 273.15) + ' °C'] as [string, string]] : []), ['Found', planet.found ? String(planet.found) : note ? 'By you' : '—']]
          : star && [['Mass', number(star.mass) + ' Suns'], ['Radius', number(star.size) + ' Suns'], ['Surface', number(star.kelvin) + ' K'], ['The Sun there', sunFrom(here) < 6 ? 'Magnitude ' + sunFrom(here).toFixed(1) : 'Telescope only']],
        tip: planet ? (note?.wonder ? WONDERS[note.wonder].text + ' ' : '') + (note || planet.found ? planet.about : 'Jump there or face it from nearby, and the ship scans it.') + (planet.found ? ' Its surface is imagined.' : note ? ' Real telescopes have found no planet here, so this one is invented.' : '') + (note && landable(ship.target) ? ' You can land on it.' : '') : block && !ship.jumpTime ? block : here.about }
    }
    if (!here && ship.home) return { title: 'A flight waits', labels: ['Flight', 'Missions'], readout: 'Left when you set out for another star', stats: undefined,
      entries: starBlock(ship) ? [] : [{ ...home, text: 'Return to it' }, { text: 'Give it up', press: () => { ship.home = undefined } }],
      actions: [{ text: 'Back to missions', press: () => this.stars = false }], tip: starBlock(ship) || 'Return to it as you left it, or give it up to set out from here.' }
    const favourites = SYSTEMS.filter(({ id }) => ['proxima', 'barnard', 'teegarden', 'trappist'].includes(id))
    const { star } = this, trip = journey(star)
    const entries: Control[] = [{ text: 'Open star map', press: () => void openStars(this.app), dismiss: 'page' }, ...favourites.map((system) => ({ text: system.name, on: star === system, press: () => { this.star = system } }))], actions: Control[] = []
    if (!block && star !== here) actions.push({ text: 'Jump there', dismiss: true, press: () => { this.stars = false; crossOver(this.app, star) } })
    actions.push({ text: 'Surprise me', dismiss: 'page', press: () => void openStars(this.app).then(() => ship.atlas?.surprise(Math.random())) })
    actions.push({ text: 'Discoveries', press: () => { this.logbook = true } })
    actions.push({ text: here ? 'Back to ' + here.name : 'Back to missions', press: () => this.stars = false })
    return { title: star.name, labels: ['Stars', 'Navigation'], entries, actions, readout: lightYears(star).toFixed(1) + ' light years · ' + (star.planets.length ? star.planets.length + (star.planets.length > 1 ? ' planets' : ' planet') + ' known' : 'No planets known'),
      stats: [['Light takes', years(lightYears(star))], ['The Sun there', sunFrom(star) < 6 ? 'Magnitude ' + sunFrom(star).toFixed(1) : 'Telescope only'], ['At 1 g, aboard', years(trip.aboard)], ['At 1 g, at home', years(trip.home)]],
      tip: block && !ship.jumpTime ? block : star.about + ' The star map has 21,000 more.' }
  }

  private racing(ship: Ship): Page {
    const { race } = ship, entries: Control[] = [], actions: Control[] = []
    // Stay with the races once one is over.
    if (race) this.races = true
    const back = { text: 'Back to missions', press: () => { this.races = false; ship.race = undefined } }
    const level = { text: 'Level · ' + race_.level, press: nextLevel }
    const again = (track: Track) => () => void startRace(this.app, track)
    if (race) {
      const { track } = race, block = raceBlock(ship, track), best = bestRun(track, race.level)
      if (!block && !ship.jumpTime) entries.push({ text: 'Restart', dismiss: true, press: again(track) })
      if (race.over) {
        entries.push({ ...level })
        actions.push({ text: 'Other tracks', press: () => { ship.race = undefined; this.races = true } })
      }
      actions.push(race.over ? back : { text: 'Leave race', press: () => { ship.race = undefined; this.races = true } })
      const gap = race.gap
      return { title: track.title + ' · ' + race.level, labels: ['Race', 'Track'], entries, actions,
        readout: block && !ship.jumpTime ? block : race.status.replace(track.title + ' · ', ''),
        stats: [['Time', clock(race.total)], ['Best', best ? clock(best.time) : '—'], ['Missed', race.missed.size + ' · +' + race.penalty + ' s'], ['Gap', gap === undefined ? '—' : (gap < 0 ? '−' : '+') + Math.abs(gap).toFixed(1) + ' s']],
        tip: race.over ? race.record ? 'This run is your ghost from now on.' : 'The ghost keeps the better run.'
          : 'Fly through every gate. A gate you miss costs ' + PENALTY + ' seconds. Boost drains, and clean gates fill it up again.' }
    }
    for (const track of TRACKS) {
      const best = bestRun(track, race_.level)
      if (!raceBlock(ship, track)) entries.push({ text: track.title + ' · ' + (best ? clock(best.time) : 'No time yet'), dismiss: true, press: again(track) })
    }
    actions.push(level, back)
    const block = TRACKS.map((track) => raceBlock(ship, track)).find((text) => text)
    return { title: 'Races', labels: ['Tracks', 'Settings'], entries, actions, readout: entries.length ? 'Three tracks · ' + race_.level : 'Not now',
      tip: ship.preparing ? 'Surveying the track…' : !entries.length && block ? block : 'Over the mountains of the Moon, in and out of the canyons of Mars and through the ice of Saturn’s rings, against the ghost of your best run.' }
  }

  private diving(ship: Ship): Page {
    const { dive } = ship, entries: Control[] = [], actions: Control[] = [], points = (n: number) => n.toLocaleString('en')
    if (dive) this.dives = true
    const back = { text: 'Back to missions', press: () => { this.dives = false; ship.dive = undefined } }, level = { text: 'Level · ' + race_.level, press: nextLevel }
    if (dive) {
      const { site } = dive, block = ship.jumpTime ? '' : diveBlock(ship, site)
      if (!block && !ship.jumpTime) entries.push({ text: 'Dive again', dismiss: true, press: () => startDive(this.app, site) })
      if (dive.over) entries.push({ ...level })
      actions.push({ text: dive.over ? 'Other dives' : 'Leave dive', press: () => { ship.dive = undefined } })
      if (dive.over) actions.push(back)
      return { title: site.title + ' · ' + dive.level, labels: ['Dive', 'More'], entries, actions, readout: block || dive.status.replace(site.title + ' · ', ''),
        stats: [['Safe', points(dive.stowed)], ['Aboard', points(dive.hold)], ['Hull', Math.round(100 - 100 * dive.strain) + '%'], ['Best', bestDive(site, dive.level) ? points(bestDive(site, dive.level)) : '—']],
        tip: dive.over ? dive.lost ? 'What was aboard is lost with the hull. Climb out a little earlier.' : 'Only what you carried above the safe line counts.'
          : 'Deeper finds are worth more, and one soon after another counts up to five times. Above ' + points(site.top) + ' km they are safe, and the hull recovers.' }
    }
    for (const site of DIVES) if (!diveBlock(ship, site)) entries.push({ text: site.title + ' · ' + ship.world.get(site.world).body.name + (bestDive(site, race_.level) ? ' · ' + points(bestDive(site, race_.level)) : ''), dismiss: true, press: () => startDive(this.app, site) })
    actions.push(level, back)
    return { title: 'Danger dives', labels: ['Dives', 'Settings'], entries, actions, readout: entries.length ? 'Five dives · ' + race_.level : 'Not now',
      tip: entries.length ? 'A hundred seconds to bring up as much as you can. The deeper you go, the more it is worth and the faster the hull wears down.' : diveBlock(ship, DIVES[0]) }
  }

  private missions(ship: Ship): Page {
    const { missions } = ship, { active, stage, completed } = missions
    const actions: Control[] = [], entries: Control[] = []
    const maintenance = ship.systems.maintenance
    if (!maintenance.fault) this.repair = false
    if (this.repair) {
      const readout = maintenance.circuit.powered ? maintenance.page('Panel').readout : 'Diagnostic required'
      entries.push({ text: 'Back to missions', press: () => this.repair = false })
      if (ship.moored) actions.push({ text: 'Repair and recharge', press: () => ship.service() })
      else if (!ship.mothership && !ship.jumpTime && !ship.approaching) {
        if (ship.field) actions.push({ text: 'Clear practice field', press: () => ship.flyField() })
        actions.push({ text: 'Leave seat', press: () => ship.changeSeat(), dismiss: true })
      } else actions.push({ text: 'Find station', press: () => this.page = 'Traffic' })
      return { title: ship.name + ' · ' + maintenance.status, readout, tip: systemHint(ship),
        entries, actions, labels: ['Maintenance', 'Next step'] }
    }
    if (this.races || ship.race) return this.racing(ship)
    if (this.dives || ship.dive) return this.diving(ship)
    if (this.stars || systemHere(ship.world)) return this.neighbours(ship)
    if (maintenance.fault) entries.push({ text: 'Repair · ' + maintenance.status, press: () => this.repair = true })
    if (!ship.mothership && ship.shuttle.maintenance.fault) {
      entries.push({ text: 'Kestrel · ' + ship.shuttle.maintenance.status, press: () => this.page = 'Traffic' })
    }
    if (!active) {
      for (const job of EXPEDITIONS) {
        if (ship.jumpTime || !missions.available(ship, job)) continue
        entries.push({ text: job.name + ' · ' + ship.world.get(job.id).body.name, on: completed.has(job.name), press: () => missions.accept(ship, job) })
      }
      for (const job of RESCUES) {
        if (ship.jumpTime || !missions.available(ship, job)) continue
        actions.push({ text: 'SOS · ' + job.name + ' · ' + ship.world.get(job.id).body.name, on: completed.has(job.name), press: () => missions.accept(ship, job) })
      }
      if (ship.world.get('saturn').exists || missions.story.scanned) {
        entries.push({ text: 'The Silent Freighter', on: missions.story.complete, press: () => {
          this.page = 'Signal'
          this.evidence = missions.story.complete
        } })
      }
      actions.push({ text: 'Races', press: () => this.races = true }, { text: 'Danger dives', press: () => this.dives = true }, { text: 'Gravity golf', dismiss: 'page', press: () => openGolf(this.app) })
      entries.push({ text: 'Nearby stars', press: () => this.stars = true })
      return { title: missions.receipt || 'Flight assignments', readout: completed.size + Number(missions.story.complete) + ' of ' + (EXPEDITIONS.length + RESCUES.length + 1) + ' completed',
        tip: ship.jumpTime ? 'Arriving…' : 'Expeditions need a scan and a surface beacon. Choosing an SOS starts a three-hour rescue window in flight time.',
        entries, actions, labels: ['Expeditions', 'Rescues and games'] }
    }

    const { name, port, id } = active, world = ship.world.get(id)
    const title = name + ' · ' + world.body.name
    let readout = missions.objective, tip = ''
    actions.push({ text: 'End mission', press: () => missions.end() })
    if (ship.jumpTime) tip = 'Arriving…'
    else if (stage === 'Expired') tip = 'Life support ran out. End the call to choose another mission.'
    else if (!missions.available(ship, active)) tip = 'Contact lost. End this mission to choose another.'
    else if (ship.moored) {
      entries.push({ text: 'Undock', press: () => ship.undock() })
      tip = 'Undock to continue your flight.'
    } else if (stage === 'Return') {
      const base = ship.traffic.find(p => p.name === port)!
      entries.push({ text: 'Track ' + port, press: () => { ship.track(base); this.page = 'Traffic' } })
      tip = 'crew' in active ? active.crew + ' crew aboard. Dock at ' + port + ' to get them to safety.'
        : 'Beacon confirmed. ' + (ship.landed ? 'Lift off and dock' : 'Dock') + ' at ' + port + ' to deliver the data.'
    } else if ('crew' in active) {
      const craft = ship.traffic.find(c => c.name === name)!
      entries.push({ text: 'Track ' + name, press: () => {
        if (ship.contact !== craft) ship.track(craft)
        this.page = 'Traffic'
      } })
      tip = active.crew + ' stranded aboard ' + name + '. Match velocity 70–160 m away and transfer the crew before life support runs out.'
    } else {
      if (ship.target !== world) entries.push({ text: 'Target ' + world.body.name, press: () => { ship.target = world } })
      if (stage === 'Scan') {
        entries.push({ text: 'Open scanner', press: () => {
          ship.target = world
          this.selected = undefined
          this.page = 'Science'
        } })
        tip = 'Fly to ' + world.body.name + ' and make a fresh orbital scan. Return here for the landing site.'
      } else {
        if (ship.landed && ship.ground?.host === world) {
          const gap = missions.range(world, ship.ground.local)
          readout = distance(gap) + ' from ' + name
          tip = gap <= FIELD_RADIUS ? 'Walk outside and plant a beacon. For an optional core sample, open Field kit.' : 'Move within ' + FIELD_RADIUS + ' km of the site before planting a beacon.'
        } else {
          if (ship.target === world && ship.canPlan) entries.push({ text: 'Plan landing', press: () => {
            ship.planLanding()
            ship.planner?.pick(active.local, name)
          } })
          tip = 'Land within ' + FIELD_RADIUS + ' km of ' + name + '. Find level ground if needed, then plant a beacon.'
        }
      }
    }
    const core = ship.samples.records.findIndex(c => c.site === name && c.world === id)
    if ('local' in active && core >= 0) {
      readout += ' · Core analysed'
      entries.push({ text: 'View core', press: () => {
        this.page = 'Science'
        this.journal = new Journal(core)
      } })
    }
    return { title, readout, tip, entries, actions }
  }

  private fieldTrips(ship: Ship): Page {
    const { preparing, finds } = ship
    const entries: Control[] = [], actions: Control[] = []
    const blocked = trips.every(t => tripBlock(ship, t)) ? tripBlock(ship, trips[0]!) : ''
    const canyon = PASSES.find(p => p.title === 'Valles Marineris')
    if (preparing) actions.push({ text: 'Cancel flight request', press: () => ship.cancelPass() })
    else {
      for (const route of trips) {
        if (tripBlock(ship, route)) continue
        const list = route.id === 'moon' ? entries : actions
        list.push({ text: route.title, on: finds.has(route.site.key), dismiss: true, press: () => void flyPass(this.app, route) })
      }
      if (canyon && canFlyPass(ship, canyon)) actions.push({
        text: canyon.title, dismiss: true, press: () => void flyPass(this.app, canyon),
      })
      if (ship.landed) actions.push({ text: 'Walk outside', dismiss: true, press: () => ship.walk(0) })
    }
    actions.push({ text: 'Back to scanner', press: () => this.sciencePage = undefined })
    return {
      title: 'Field trips', labels: ['Moon', 'Mars'], entries, actions,
      readout: preparing ? 'Surveying · ' + preparing.route.title : 'Field log · ' + finds.size + ' / ' + (fieldKeys.length + galleryFinds.length),
      tip: blocked || 'Start on foot. Follow the amber compass arrow. Use your light after dark. Marius and Jezero are fictional. Valles starts in flight. Fly west toward the pin in a dust storm at 1×.',
    }
  }

  private science(ship: Ship): Page {
    if (this.journal) return this.journal.read(ship, () => {
      this.journal = undefined
      this.sciencePage = undefined
    })
    if (this.sciencePage === 'saturn') {
      const entries: Control[] = [], actions: Control[] = []
      const block = ship.preparing ? 'Preparing the shore.' : ringBlock(ship)
      if (!block) {
        entries.push({ text: ship.ice ? 'Restart passage' : 'Enter rings', dismiss: true, press: () => ship.visitRings() })
        if (ship.ice) entries.push({ text: 'Return to orbit', dismiss: true, press: () => {
          ship.target = ship.world.get('saturn')
          ship.jump()
        } })
      }
      const lake = tripBlock(ship, lagoon)
      if (!ship.preparing && !lake) actions.push({ text: lagoon.title, dismiss: true, press: () => void flyPass(this.app, lagoon) })
      actions.push({ text: 'Rain · ' + ship.weather.titan, press: () => {
        ship.weather.titan = WEATHER[(WEATHER.indexOf(ship.weather.titan) + 1) % WEATHER.length]!
      } }, { text: 'Back to scanner', press: () => this.sciencePage = undefined })
      return { title: 'Saturn & Titan', readout: (ship.ice?.status ?? 'Ring passage') + ' · ' + ship.titan.status,
        entries, actions, labels: ['Saturn', 'Titan'],
        tip: block || lake || 'Steer between the ice. Brake for a spacewalk. Impacts damage the ship in Simulation. On Titan drive into the lake to dive. Sample air, lake and deep liquid.' }
    }
    if (this.sciencePage === 'trips') return this.fieldTrips(ship)
    if (this.sciencePage === 'orbit') return orbitalPage(ship.orbital, () => this.sciencePage = undefined)
    if (this.sciencePage === 'lab') {
      const { title, readout, tip, actions } = ship.samples.page
      const entries: Control[] = actions.map(text => ({ text, press: () => ship.samples.use(text) }))
      if (!ship.mothership && !ship.jumpTime && !ship.approaching) entries.push({
        text: 'Visit lab', dismiss: true, press: () => {
          ship.changeSeat()
          const room = ship.interior
          if (!room) return
          room.deck = 'Science lab'
          room.position.set(0, .32, 1.06)
          room.angles.set(this.app.stage.headset.on ? 0 : -.11, 0, 0)
        },
      })
      return { title, readout, tip, entries, labels: ['Asteria', 'Science'], actions: [
        { text: 'Journal', press: () => this.journal = new Journal() },
        { text: 'Back to scanner', press: () => this.sciencePage = undefined },
      ] }
    }
    const { survey, target } = ship, { log, active } = survey
    const { name, id } = target.body
    const forecast = blastForecast(ship)
    if (!forecast || active) this.monitor = false
    if (forecast && this.monitor) {
      const { blast, range, shock, flash, flux } = forecast
      return {
        title: 'Blast monitor · ' + forecast.name,
        readout: 'Range · ' + distance(range) + (blast.launch ? ' from shell centre' : ' from the remnant'),
        tip: 'Flight time at your current relative velocity. The flash heats the hull first. Gas can hit later, even while docked.',
        stats: [
          ['Flash', ship.drive.active ? 'In warp' : arrival(flash)], ['Shock', ship.drive.active ? 'In warp' : arrival(shock)],
          ['Gas speed', number(blast.speed) + ' km/s'], ['Worlds hit', String(blast.reached?.length ?? 0)],
          ['Flash flux', (flux > 1e5 ? flux.toExponential(2) : number(flux)) + ' W/m²'], ['Shields', ship.systems.simulation ? ship.systems.protected ? percent(ship.systems.shield) : 'Down' : 'Unlimited'],
        ],
        entries: [{ text: 'World scanner', press: () => { this.monitor = false } }], actions: [],
      }
    }
    if (active || this.selected && log.get(this.selected.id) !== this.selected) this.selected = undefined
    const scan = this.selected ?? log.get(id)
    const entries: Control[] = [], actions: Control[] = []
    actions.push({ text: 'Journal', press: () => this.journal = new Journal() },
      { text: 'Field trips', press: () => this.sciencePage = 'trips' },
      { text: 'Saturn & Titan', press: () => this.sciencePage = 'saturn' })
    entries.push({ text: 'Orbital kit', press: () => this.sciencePage = 'orbit' },
      { text: 'Science lab', press: () => this.sciencePage = 'lab' })
    const reason = survey.signal(ship)
    if (active) entries.push({ text: 'Cancel scan', press: () => survey.cancel() })
    else if (!reason) entries.push({ text: 'Scan ' + name, press: () => survey.start() })
    if (ship.available('Face target')) entries.push({ text: 'Aim scanner', on: ship.autopilot?.command === 'Face target', press: () => ship.command('Face target') })
    if (scan?.id === id && ship.canPlan && !active) entries.push({ text: 'Plan at scan', press: () => {
      ship.planLanding()
      ship.planner?.locate(scan.latitude, scan.longitude, 'Scan')
    } })
    if (!active && log.size && (!scan || log.size > 1)) actions.push({ text: scan ? 'Next report' : 'Last report', press: () => {
      const reports = [...log.values()].reverse()
      this.selected = reports[scan ? (reports.indexOf(scan) + 1) % reports.length : 0]
    } })
    if (scan && scan.id !== id && ship.world.get(scan.id).exists && !ship.jumpTime) actions.push({
      text: 'Target ' + scan.name, press: () => { ship.target = ship.world.get(scan.id); this.selected = undefined },
    })
    if (forecast && !active) {
      const row = entries.length < actions.length ? entries : actions
      row.push({ text: 'Blast monitor', press: () => { this.monitor = true } })
    }
    const title = active ? 'Scanning ' + name + ' · ' + Math.floor(survey.progress * 100) + '%'
      : scan ? scan.name + ' · ' + day(utToDate(scan.ut)) : 'Scanner · ' + name
    const readout = 'Target · ' + name + ' · ' + distance(ship.position.distanceTo(target.position)) + ' from centre'
    const field = ship.missions.active?.id === id && ship.missions.stage === 'Beacon'
    if (field && !active) actions.unshift({ text: 'Mission site', press: () => { this.page = 'Missions' } })
    const tip = ship.paused ? 'Flight on hold. Resume to scan.' : field && !active ? 'Scan complete. Open Mission site to plan the landing.' : reason || (active ? 'Hold the target in the beam.' :
      'Keep the bow aimed at the world for three seconds. A new scan replaces its last report.')
    return { title, readout, tip, entries, actions, stats: scan && !active ? report(scan) : undefined }
  }
}

/** Keep both traces on the same clock, including missing returns. */
export function drawPulses(c: CanvasRenderingContext2D, pulses: PulseTrain[]) {
  c.save()
  c.fillStyle = '#041523'
  c.fillRect(0, 0, 520, 158)
  c.textAlign = 'center'
  c.font = '500 21px system-ui'
  const count = Math.max(...pulses.flatMap(row => row.ticks))
  for (let tick = 1; tick <= count; tick++) {
    const x = 81 + (tick - .5) * 430 / count
    c.fillStyle = '#214356'
    c.fillRect(x - 1, 10, 2, 106)
    c.fillStyle = '#bfd6e2'
    c.fillText(String(tick), x, 144)
  }
  pulses.forEach(({ label, ticks }, index) => {
    const y = pulses.length === 1 ? 84 : 52 + 58 * index
    c.fillStyle = index ? '#ffb971' : '#68e2ff'
    c.fillText(label, 41, y - 6)
    c.fillRect(81, y, 430, 2)
    for (const tick of ticks) {
      const x = 81 + (tick - .5) * 430 / count
      c.fillRect(x - 5, y - 36, 10, 36)
    }
  })
  c.restore()
}

/** The same instrument is printed on the wrist panel and the desktop receiver. */
export function drawReceiver(c: CanvasRenderingContext2D, dial: NonNullable<Page['dial']>) {
  c.save()
  const { bearing, dish, strength, previous } = dial
  const rad = Math.PI / 180
  c.fillStyle = '#041523'
  c.fillRect(0, 0, 520, 158)
  c.translate(88, 79)
  for (let i = 0; i < 36; i++) {
    c.fillStyle = i % 3 ? '#32637b' : '#9dd2df'
    c.fillRect(-1, -70, 2, i % 3 ? 5 : 10)
    c.rotate(10 * rad)
  }
  c.rotate(dish * rad)
  c.fillStyle = '#49d5ff38'
  c.beginPath()
  c.moveTo(0, 0)
  c.arc(0, 0, 62, -104 * rad, -76 * rad)
  c.fill()
  c.fillStyle = '#68e2ff'
  c.fillRect(-2, -69, 4, 69)
  c.rotate((bearing - dish) * rad)
  c.fillStyle = '#ffb971'
  c.beginPath()
  c.arc(0, -54, 7, 0, Math.PI * 2)
  c.fill()
  c.rotate(-bearing * rad)
  c.font = '500 22px system-ui'
  c.textBaseline = 'middle'
  c.textAlign = 'left'
  c.fillText('Carrier', 100, -42)
  c.fillStyle = '#8edffd'
  c.fillText('Dish', 228, -42)
  c.fillStyle = '#cbdae4'
  c.fillText(previous === undefined ? 'No fix' : 'Fix 1', 339, -42)
  for (let i = 0; i < 30; i++) {
    c.fillStyle = (i + 1) * 100 <= strength * 30 ? strength >= 90 ? '#87ebcd' : '#ffae65' : '#16364b'
    c.fillRect(100 + i * 10.4, -11, 7, 28)
  }
  c.font = '500 25px system-ui'
  for (const [i, angle] of [bearing, dish, previous].entries()) {
    c.fillStyle = ['#ffb971', '#8edffd', '#cbdae4'][i]!
    c.fillText(angle === undefined ? '—' : Math.round(angle) % 360 + '°', [100, 228, 339][i]!, 47)
  }
  c.restore()
}

/** Earth seen along the asteroid's path. What crosses inside the ring hits, as gravity pulls it in. */
export function drawPlot(c: CanvasRenderingContext2D, { reach, marks }: Plot) {
  const X = 176, Y = 79, colors = { untouched: '#9db3c0', plan: '#68e2ff', piece: '#ffb971', course: '#ffb971' }
  const far = Math.max(2.2, ...marks.filter(({ kind }) => kind !== 'piece').map(({ x, y }) => Math.max(Math.abs(x) * 0.48, Math.abs(y))))
  const scale = 68 / Math.min(far, 6)
  c.save()
  c.fillStyle = '#041523'
  c.fillRect(0, 0, 520, 158)
  c.fillStyle = '#1d5d86'
  c.beginPath()
  c.arc(X, Y, scale, 0, 2 * Math.PI)
  c.fill()
  c.strokeStyle = '#ff8a6a'
  c.lineWidth = 2
  c.setLineDash([7, 5])
  c.beginPath()
  c.arc(X, Y, scale * reach, 0, 2 * Math.PI)
  c.stroke()
  c.setLineDash([])
  const dot = (x: number, y: number, kind: Plot['marks'][number]['kind']) => {
    c.strokeStyle = c.fillStyle = colors[kind]
    c.lineWidth = 3
    c.beginPath()
    c.arc(x, y, kind === 'piece' ? 3 : 7, 0, 2 * Math.PI)
    if (kind === 'plan') c.stroke()
    else c.fill()
  }
  for (const { x, y, kind } of marks) {
    const px = X + x * scale, py = Y - y * scale
    if (px > 8 && px < 344 && py > 8 && py < 150) dot(px, py, kind)
    else if (kind !== 'piece') {
      // Off the chart. Point to where it went.
      const length = Math.max(Math.abs(px - X) / 160, Math.abs(py - Y) / 66), ex = X + (px - X) / length, ey = Y + (py - Y) / length, turn = Math.atan2(py - Y, px - X)
      c.fillStyle = colors[kind]
      c.beginPath()
      for (const [angle, size] of [[0, 9], [2.5, 9], [-2.5, 9]] as const) c.lineTo(ex + size * Math.cos(turn + angle), ey + size * Math.sin(turn + angle))
      c.fill()
    }
  }
  c.font = '500 20px system-ui'
  c.textBaseline = 'middle'
  const shown = new Set(marks.map(({ kind }) => kind)), names = [['untouched', 'Untouched'], ['course', shown.has('piece') ? 'Pieces' : 'Now'], ['plan', 'Impactor']] as const
  names.filter(([kind]) => shown.has(kind)).forEach(([kind, name], i) => {
    dot(368, 30 + 34 * i, kind)
    c.fillStyle = '#cbdae4'
    c.fillText(name, 388, 31 + 34 * i)
  })
  c.fillStyle = '#ff8a6a'
  c.fillText('Ring · Hits', 358, 134)
  c.restore()
}

export function operationsMenu(app: App, close: () => void) {
  const ops = new Operations(app), tabs = h('nav', { class: 'ops-tabs' }), stats = h('dl', { class: 'ops-stats' })
  const dial = h('canvas', { width: 520, height: 158, hidden: true, style: 'width:100%;margin-top:8px' })
  const heading = h('output'), readout = h('p'), tip = h('p')
  const entries = h('fieldset'), actions = h('fieldset')
  const name = h('input', { class: 'preset-name', type: 'text', hidden: true, autocomplete: 'off', attr: { 'aria-label': 'Preset name' } })
  const element = h('aside', { class: 'helm orders', hidden: true, attr: { 'aria-label': 'Operations' } }, tabs, heading, readout, dial, stats, name, entries, actions, tip)
  name.onkeydown = e => {
    e.stopPropagation()
    if (e.isComposing || e.repeat) return
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault()
      actions.querySelector<HTMLButtonElement>(e.key === 'Enter' ? 'button:first-of-type' : 'button:last-of-type')?.click()
    }
  }
  let next = 0
  function controls(section: HTMLElement, legend: string, buttons: Control[]) {
    const labels = JSON.stringify([legend, ...buttons.map(b => b.text)])
    if (section.dataset.items !== labels) {
      section.dataset.items = labels
      section.hidden = !buttons.length
      section.replaceChildren(...(legend ? [h('legend', {}, legend)] : []), ...buttons.map(b =>
        b.value ? h('button', { class: 'ops-choice' }, b.text, h('span')) : h('button', { attr: { 'aria-label': b.text } }, b.text)))
    }
    buttons.forEach((b, i) => {
      const row = section.children[i + (legend ? 1 : 0)] as HTMLButtonElement
      if (b.value && row.lastElementChild?.textContent !== b.value) {
        row.lastElementChild!.textContent = b.value
        row.setAttribute('aria-label', b.text + ' · ' + b.value)
      }
      row.classList.toggle('ops-launch', legend === 'Launch' && !!b.dismiss)
      row.onclick = () => {
        b.press()
        if (b.dismiss || app.ship?.docking?.manual || app.ship?.surveying) close()
        // A second click may come before the next telemetry refresh. Retarget the controls now.
        refresh()
        if (element.classList.contains('journal')) element.scrollTop = 0
      }
      mark(row, !!b.on)
    })
  }
  function refresh() {
    next = 0
    tick()
  }
  function tick() {
    if (element.hidden || !app.ship || performance.now() < next) return
    next = performance.now() + 120
    const menu = ops.read(app.ship)
    if (element.classList.toggle('journal', !!menu.journal)) {
      if (readout.nextSibling !== tip) readout.after(tip)
    } else if (element.lastChild !== tip) element.append(tip)
    dial.hidden = !menu.dial && !menu.pulses && !menu.plot
    const key = menu.readout + menu.dial?.previous + (menu.plot?.marks.map(({ x, y }) => x.toFixed(2) + y.toFixed(2)).join() ?? '')
    if (!dial.hidden && dial.dataset.key !== key) {
      if (menu.dial) drawReceiver(dial.getContext('2d')!, menu.dial)
      if (menu.pulses) drawPulses(dial.getContext('2d')!, menu.pulses)
      if (menu.plot) drawPlot(dial.getContext('2d')!, menu.plot)
      dial.dataset.key = key
    }
    if (heading.value !== menu.title) heading.value = menu.title
    if (readout.textContent !== menu.readout) readout.textContent = menu.readout
    if (tip.textContent !== menu.tip) tip.textContent = menu.tip
    const data = menu.stats?.join() ?? ''
    if (stats.dataset.values !== data) {
      stats.dataset.values = data
      stats.hidden = !data
      stats.replaceChildren(...(menu.stats ?? []).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))
    }
    controls(tabs, '', menu.tabs)
    const labels = {
      Traffic: ['Orbital traffic', app.ship.moored ? 'Station services' : 'Navigation'],
      Science: ['Instrument', 'Science log'],
      Missions: app.ship.missions.active ? ['Objective', 'Assignment'] : ['Expeditions', 'Rescues'],
      Signal: ['Receiver', 'Expedition'],
      Events: ['Local channel', 'Event frequency'],
      Physics: ['Current flight', 'New encounter'],
      Combat: [app.ship.weapons.drill ? 'Weapons & targeting' : 'Weapons & settings', 'Training'],
    } as const
    const [left, right] = menu.labels ?? labels[menu.page]
    controls(entries, left, menu.entries)
    controls(actions, right, menu.actions)
    const input = menu.input
    if (input) {
      const focus = name.hidden
      name.hidden = false
      name.maxLength = input.limit
      name.placeholder = input.placeholder
      if (name.value !== input.value) name.value = input.value
      name.oninput = () => input.change(name.value)
      if (focus) { name.focus(); name.select() }
    } else name.hidden = true
  }
  return { element, tick, refresh }
}
