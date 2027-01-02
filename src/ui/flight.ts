import type { App } from '../app.ts'
import { LAB } from '../sim/flightlab.ts'
import { FLYBY } from '../sim/flyby.ts'
import type { Control, Interior } from '../sim/interior.ts'
import { COMMANDS } from '../sim/autopilot.ts'
import { G } from '../sim/propulsion.ts'
import { speeds } from '../sim/arcade.ts'
import { warpSpeed } from '../sim/warp.ts'
import { airlockStatus, blastStatus, braking, CROSSINGS, endCrossing, flightConditions, flyPass, passHint, systemHint, telemetry, weatherLabel, wormholeHint } from './systems.ts'
import { canFlyPass, PASSES } from '../sim/weather.ts'
import { burnEditor, burnStatus } from './burn.ts'
import { landingPicker } from './sites.ts'
import { starPicker } from './star-map.ts'
import { golfTable } from './golf.ts'
import { type FlightSaves, saveMenu } from './flight-saves.ts'
import { operationsMenu } from './operations.ts'
import { suitControls } from './suit.ts'
import { flightManual } from './manual.ts'
import { directions, portGuide } from '../view/instruments.ts'
import { distance, FINGERS, h, mark } from './dom.ts'

function spacewalkHint(v: Interior) {
  if (!v.eva) return v.location === 'Airlock' && v.airlock.departing && v.airlock.outer === 1 ?
    v.station.linked ? 'Walk through the pressurized link to ' + v.ship.moored!.name + ' · Cycle in to seal the hatch' :
      v.airlock.unsafe ? 'Back away from the hatch to let it close' : 'Walk through the hatch to start a spacewalk · Cycle in to stay aboard' : ''
  if (v.ship.paused) return 'Resume flight to continue your spacewalk'
  if (v.suit.returning) return 'Returning to Asteria · The airlock will pressurize automatically'
  if (v.suit.holds.active) return FINGERS ? 'Move to pull along the rail · Push off to drift' : 'WASD pull along rail · G release · Space push off'
  if (v.suit.boots.active) return FINGERS ? 'Walk along the hull · Tap Mag boots to detach' : 'WASD walk · M detach · G grab rail · R return'
  if (v.suit.drifting) return FINGERS ? 'Drifting · Brake to stop' : 'Drifting · Space to brake · G grab rail · M magnetic boots'
  if (!v.disabled('Grab rail')) return FINGERS ? 'Rail in reach · Grab rail to hold on' : 'G grab rail · M magnetic boots · R return'
  if (!v.disabled('Mag boots')) return FINGERS ? 'Mag boots can attach here' : 'M attach boots · WASD move · Q/E down/up · R return'
  if (FINGERS) return v.suit.stable ? 'Drag to look · Turn off Stabilize to coast' : 'Drag to look · Release to coast'
  return 'WASD move · Q/E down/up · Drag or arrows to look · Z/C roll · Shift fast · Space brake · R return · F light'
}

/** Screen controls. The headset has the same commands on the left panel. */
export function flight(app: App, vr: HTMLButtonElement, diagnostics: () => void, saves: FlightSaves) {
  const target = h('select', { attr: { 'aria-label': 'Navigation target' } })
  target.onchange = () => {
    const { ship } = app
    const to = ship?.destinations.find((s) => s.body.id === target.value)
    if (ship && to && !ship.jumpTime) ship.target = to
    target.blur()
  }
  const action = (name: string, key: string, click: () => void) => h('button', { title: key, on: { click } }, name)
  const jump = action('Jump', 'Jump into orbit · G', () => app.ship?.jump())
  const warp = action('Warp', 'Manual warp · F', () => app.ship?.toggleWarp())
  const rate = action('1×', 'Flight time · T', () => app.ship?.cycleRate())
  const view = action('Chase', 'Switch camera · V', () => { if (app.ship) app.ship.external = !app.ship.external })
  const pause = action('Pause', 'Pause flight · P', () => { if (app.ship) app.ship.paused = !app.ship.paused })
  const leave = action('Exit ship', 'Leave ship · Esc', () => void app.pilot())
  const wear = action('Enter VR', 'Enter VR', () => vr.click())
  const sound = action('Bridge sound', 'Toggle bridge sound', () => void app.stage.vessel?.audio.toggle())
  const vibration = action('Vibration', 'Toggle engine rumble, pulsing lights and directional combat cues', () => {
    const vessel = app.stage.vessel!
    vessel.vibration = !vessel.vibration
  })
  const computer = action('Computer voice', 'Toggle spoken announcements', () => {
    const audio = app.stage.vessel?.audio
    if (audio) audio.computer = !audio.computer
  })
  const volume = h('input', { type: 'range', min: '0', max: '100', attr: { 'aria-label': 'Bridge volume' } })
  volume.oninput = () => {
    const audio = app.stage.vessel?.audio
    if (audio) audio.volume = volume.valueAsNumber / 100
  }
  const audioState = h('output')
  const mode = (arcade: boolean) => {
    if (app.ship) app.stage.vessel!.inputs.mode(app.ship, arcade)
  }
  const arcade = action('Arcade', 'Adaptive speed and automatic braking', () => mode(true))
  const orbital = action('Orbital', 'Fly with thrust, inertia and gravity', () => mode(false))
  const modeHint = h('p')
  const gears = speeds.map((speed, i) => action(speed + '×', 'Set flight speed to ' + speed + '×', () => {
    if (app.ship) app.stage.vessel!.inputs.setSpeed(app.ship, i)
  }))
  const face = action('Face target', 'Turn toward the selected target', () => { app.ship?.faceTarget(); show() })
  const level = action('Level horizon', 'Fly level over the local world · R', () => { app.ship?.levelFlight(); show() })
  const paceControls = h('fieldset', {}, h('legend', {}, 'Flight speed'), h('div', { class: 'ops-tabs' }, ...gears), face, level)
  const thrust = h('input', { type: 'range', min: '0', max: '100', attr: { 'aria-label': 'Engine power' } })
  thrust.oninput = () => { if (app.ship) app.ship.power = thrust.valueAsNumber }
  const setting = h('output')
  const limit = h('input', { type: 'range', min: '0', max: '100', attr: { 'aria-label': 'Warp speed' } })
  limit.oninput = () => { if (app.ship) app.ship.drive.level = limit.valueAsNumber }
  const cruise = h('output')
  const chart = action('Star chart', 'Toggle the holographic map · M', () => { if (app.ship) app.ship.chart = !app.ship.chart })
  const center = action('Center view', 'Reset the camera · C', () => app.ship?.centerView())
  const leaveSeat = action('Leave seat', 'Explore Asteria · Enter', () => app.ship?.changeSeat())
  const launch = action('Launch Kestrel', 'Leave Asteria coasting and fly the survey shuttle', () => { app.ship?.launch(); show(helm) })
  const homeJump = action('Jump near Asteria', 'Match the carrier 220 m aft', () => {
    const ship = app.ship
    if (ship?.mothership) ship.jump(ship.mothership)
  })
  const dock = action('Dock with Asteria', 'Automatic final approach within 15 km and below 250 m/s', () => {
    if (app.ship?.docking && !app.ship.docking.meet) app.ship.takeControl()
    else app.ship?.dock()
  })
  const meet = action('Rendezvous', 'Approach Asteria under thrust and hold 220 m aft', () => {
    if (app.ship?.docking?.meet) app.ship.takeControl()
    else app.ship?.rendezvous()
  })
  const manual = action('Manual docking', 'Approach from within 500 m behind Asteria at under 10 m/s', () => {
    app.ship?.dock(undefined, true)
    if (app.ship?.docking?.manual) show(helm)
  })
  const shuttleInfo = h('output')
  const hangar = h('fieldset', {}, h('legend', {}, 'Shuttle bay'), launch, meet, dock, manual, homeJump, shuttleInfo)
  const instruments = action('Instruments', 'Show navigation instruments · N', () => { if (app.ship) app.ship.instruments = !app.ship.instruments })
  const rotation = action('Rotation assist', 'Stabilize turns · R', () => { if (app.ship) app.ship.rotationAssist = !app.ship.rotationAssist })
  const modes = (['coast', 'damp', 'hold', 'orbit'] as const).map((mode, i) => {
    const button = action(['Coast', 'Dampeners', 'Hold position', 'Stabilize orbit'][i]!, ['Free flight', 'Match velocity on release · I', 'Keep this offset · K', 'Circularize here · O'][i]!,
      () => mode === 'coast' && app.ship?.arcadeMode ? app.ship.takeControl() : app.ship?.setAssist(mode))
    return { mode, button }
  })
  const frame = action('', 'Use the strongest local gravity', () => app.ship?.setReference(null))
  const pin = action('', 'Use the navigation target as a fixed reference', () => { if (app.ship) app.ship.setReference(app.ship.target) })
  const brakeReadout = h('output')
  const helm = h('aside', { class: 'helm', hidden: true, attr: { 'aria-label': 'Helm' } },
    h('div', { class: 'flight-mode' }, h('div', { class: 'ops-tabs' }, arcade, orbital), modeHint),
    paceControls,
    leaveSeat, hangar,
    h('label', {}, 'Engine power', setting, thrust),
    h('label', {}, 'Warp speed', cruise, limit),
    h('fieldset', {}, h('legend', {}, 'Flight assist'), rotation, ...modes.map(({ button }) => button)),
    h('fieldset', {}, h('legend', {}, 'Reference world'), frame, pin), h('fieldset', {}, h('legend', {}, 'Bridge'), instruments, chart, center), brakeReadout,
    h('fieldset', {}, h('legend', {}, 'Feedback'), vibration, sound, computer, h('label', {}, 'Volume', audioState, volume)),
    action('VR diagnostics', 'Record performance or review the last session', () => diagnostics()))
  const commands = COMMANDS.map((order) => ({ order, button: action(order, order, () => {
    app.ship?.command(order)
    if (order === 'Land' || order === 'Face target' && app.stage.vessel?.guide.lesson === 'Navigation') show(orders)
  }) }))
  const cancel = action('Take control', 'Disengage autopilot', () => {
    app.ship?.takeControl()
    if (app.stage.vessel?.guide.lesson) show(orders)
  })
  const progress = h('output')
  const gear = action('Landing gear', 'Extend or retract the landing gear · L', () => app.ship?.toggleGear())
  const hover = action('Hover', 'Use thrusters to match the surface below 30 km', () => app.ship?.hover())
  const picker = landingPicker(app), atlas = starPicker(app), golf = golfTable(app)
  const editor = burnEditor(app)
  const plan = action('Plan burn', 'Preview and schedule a change of orbit', () => {
    const ship = app.ship
    if (ship?.burn) ship.takeControl()
    else { ship?.planBurn(); show(orders) }
  })
  const selectSite = action('Landing site', 'Pick a point on the globe', () => {
    app.ship?.planLanding()
    show(orders)
  })
  const approach = h('p'), travel = h('p')
  const orders = h('aside', { class: 'helm orders', hidden: true, attr: { 'aria-label': 'Autopilot' } },
    progress, h('fieldset', {}, h('legend', {}, 'Flight plan'), plan, ...commands.map(({ button }) => button)),
    cancel, travel,
    h('fieldset', {}, h('legend', {}, 'Surface'), selectSite, gear, hover), approach)
  const explore = action('Exploration', 'Unlimited power and hull', () => app.ship?.systems.mode(false))
  const simulate = action('Simulation', 'Enable heat, power drain and damage', () => app.ship?.systems.mode(true))
  const rocket = action('Rocket only', 'Use finite propellant and mass-dependent thrust. Disable warp and jumps.', () => {
    if (app.ship) app.ship.rockets = !app.ship.rockets
  })
  const fuel = action('Finite fuel', 'Use propellant for thrust and braking', () => {
    if (app.ship) app.ship.finiteFuel = !app.ship.finiteFuel
  })
  const refill = action('Refuel', 'Replenish tanks from a surface supply', () => app.ship?.refuel())
  const transfer = action('Refuel Kestrel', 'Transfer fuel from Asteria to its shuttle', () => app.ship?.refuelShuttle())
  const shields = action('Shields', 'Protect against radiation and impacts', () => {
    const s = app.ship?.systems
    if (s) s.shields = !s.shields
  })
  const cooling = action('Active cooling', 'Use reactor power to pump heat away', () => {
    const s = app.ship?.systems
    if (s) s.cooling = !s.cooling
  })
  const headlights = action('Headlights', 'Forward beams · H', () => { if (app.ship) app.ship.headlights = !app.ship.headlights })
  const landingLights = action('Landing lights', 'Downward lamps when the gear is deployed', () => { if (app.ship) app.ship.landingLights = !app.ship.landingLights })
  const weather = action('Weather', 'Cycle local weather, clear skies and storm', () => app.ship?.cycleWeather())
  const routes = PASSES.map(pass => action(pass.title, 'Jump to ' + pass.id + ' · ' + distance(pass.height), () => {
    show(systems)
    void flyPass(app, pass)
  }))
  const flightHelp = h('p')
  const flights = h('fieldset', { hidden: true },
    h('legend', {}, 'Choose a flight'), ...routes, flightHelp)
  const crossings = CROSSINGS.map(({ title, from, guided }) => action(title, guided ? 'Guided crossing' : 'Fly through the wormhole yourself', () => {
    if (!app.ship?.canOpenWormhole) return
    app.ship.openWormhole(from, guided)
    show()
  }))
  const end = action('Close wormhole', 'End this route', () => { app.ship?.finishWormhole(); show() })
  const align = action('Face wormhole', 'Turn toward the nearby opening without thrusting', () => { app.ship?.faceTarget('wormhole'); show() })
  const wormholeHelp = h('p')
  const wormholes = h('fieldset', { hidden: true }, h('legend', {}, 'Wormhole routes'), ...crossings, align, end, wormholeHelp)
  const wormholeMenu = action('Wormholes', 'Open a fictional passage between Earth and Saturn', () => {
    flights.hidden = true
    weatherMenu.setAttribute('aria-expanded', 'false')
    wormholes.hidden = !wormholes.hidden
    wormholeMenu.setAttribute('aria-expanded', String(!wormholes.hidden))
  })
  const weatherMenu = action('Weather flights', 'Jump to an atmospheric flight', () => {
    if (app.ship?.preparing) return app.ship.cancelPass()
    wormholes.hidden = true
    wormholeMenu.setAttribute('aria-expanded', 'false')
    flights.hidden = !flights.hidden
    weatherMenu.setAttribute('aria-expanded', String(!flights.hidden))
  })
  const field = action('Vesta fly-through', 'Jump into a practice asteroid field', () => app.ship?.flyField())
  const summary = h('output'), sensors = h('dl'), description = h('p')
  const systems = h('aside', { class: 'helm orders engineering', hidden: true, attr: { 'aria-label': 'Ship systems' } },
    summary, h('fieldset', {}, h('legend', {}, 'Explore'), weatherMenu, wormholeMenu, weather), flights, wormholes,
    h('fieldset', {}, h('legend', {}, 'Flight mode'), explore, simulate, fuel, rocket, refill, transfer), description, sensors,
    h('fieldset', {}, h('legend', {}, 'Surface'), headlights, landingLights),
    h('fieldset', {}, h('legend', {}, 'Engineering'), shields, cooling, field))
  const trials = LAB.map((key) => action(key, key, () => {
    const ship = app.ship
    if (!ship) return
    ship.lab.run(key)
    if (key !== 'Hole mass') show(lab)
  }))
  const flyby = FLYBY.map(field => action(field, field, () => app.ship?.lab.setup.cycle(field)))
  const lab = h('aside', { class: 'helm orders', hidden: true, attr: { 'aria-label': 'Flight lab' } },
    h('fieldset', {}, h('legend', {}, 'Current flight'), ...trials.slice(0, 3)),
    h('p', {}, 'Replace the Sun or fire an asteroid at your navigation target.'),
    h('fieldset', {}, h('legend', {}, 'Gravity assist'), ...flyby, trials.at(-2)!,
      h('p', {}, 'Starts a new pass at the selected world. Compare speeds at equal distances before and after the turn.')),
    h('fieldset', {}, h('legend', {}, 'New encounter'), ...trials.slice(3, -2)),
    h('p', {}, 'Each encounter starts fresh. Reset returns to your departure.'), trials.at(-1)!)
  const files = saveMenu(saves), ops = operationsMenu(app, () => show(ops.element))
  function show(panel?: HTMLElement) {
    const open = panel?.hidden
    if (app.ship) app.ship.flightMenu = !!open
    if (open && panel === files.element) saves.open()
    for (const [page, button] of [[helm, toggle], [orders, auto], [systems, engineering], [lab, experiments], [files.element, saved], [ops.element, operations]] as const) {
      page.hidden = page !== panel || !open
      mark(button, !page.hidden)
    }
    if (open && panel === ops.element) ops.refresh()
  }
  const toggle = action('Helm', 'Flight mode, speed and assists', () => show(helm))
  const auto = action('Autopilot', 'Choose a flight plan', () => show(orders))
  const experiments = action('Lab', 'Experiment in flight', () => show(lab))
  const saved = action('Saves', 'Save or restore a flight on this device', () => show(files.element))
  const operations = action('Ops', 'Traffic, science, missions, signals, events, physics and combat', () => show(ops.element))
  const engineering = action('Systems', 'Ship systems and environmental sensors', () => show(systems))
  const handbook = flightManual(app, () => show())
  handbook.help.addEventListener('beforetoggle', e => {
    if (app.ship) app.ship.flightMenu = e.newState === 'open'
  })
  const status = h('div', { class: 'flight-status', attr: { role: 'status' } })
  const craft = h('span', {}, 'Asteria')
  const bar = h('div', { class: 'flight-bar' },
      h('div', {}, craft, target, jump, warp, rate, auto, experiments, saved),
      h('div', {}, toggle, engineering, operations, view, pause, h('button', { attr: { popovertarget: 'flight-help' } }, 'Controls'), wear, leave))
  const guidance = h('output', { class: 'site-guidance', hidden: true, attr: { 'aria-live': 'off' } })
  const site = h('span')
  const walk = action('Walk outside', 'Go outside · B', () => app.ship?.walk())
  const rover = action('Deploy rover', 'Deploy or retrieve the rover · G', () => app.ship?.useRover())
  const stay = action('Leave Lynx here', 'Choose whether Lynx stays here on departure', () => app.ship?.lynx.stay())
  const lift = action('Lift off', 'Lift off into a hover · U', () => app.ship?.liftOff())
  const surface = h('div', { class: 'flight-site', hidden: true }, site, walk, rover, stay, lift)
  const suit = suitControls(app)
  const room = h('span', {}, 'Bridge')
  const cabinPause = action('Pause flight', 'Pause or resume the flight · P', () => { if (app.ship) app.ship.paused = !app.ship.paused })
  const takeSeat = action('Take seat', 'Return to the helm · Enter', () => {
    if (app.ship?.interior && !app.ship.interior.seatBlocked) app.ship.changeSeat()
  })
  const readout = h('output', { class: 'eva-readout', hidden: true, attr: { 'aria-live': 'off' } })
  const hint = h('p', { class: 'eva-hint', hidden: true })
  let controls: readonly Control[] | undefined
  const stops = h('div', { hidden: true })
  const fieldTitle = h('strong'), fieldNote = h('p'), fieldActions = h('div')
  const fieldPanel = h('section', { class: 'field-console', hidden: true }, fieldTitle, fieldNote, fieldActions)
  const cabin = h('div', { class: 'suit-bar aboard-bar', hidden: true },
    h('div', {}, room, cabinPause, takeSeat), readout, stops, hint, fieldPanel)
  const element = h('section', { class: 'flight', hidden: true, tabIndex: -1, attr: { 'aria-label': 'Flight deck' } },
    bar, helm, orders, systems, lab, files.element, ops.element, handbook.help, handbook.intro, handbook.strip, status, surface, cabin, suit.bar, suit.drive, suit.map, guidance, picker.element, atlas.element, golf.element, editor.element)
  let touch: HTMLButtonElement[] | undefined
  let fire: HTMLButtonElement | undefined
  let jets: HTMLDivElement | undefined
  if (FINGERS) {
    const press = (label: string, drive: (on: boolean) => void) => {
      const button = h('button', {}, label)
      button.onpointerdown = (e) => { button.setPointerCapture(e.pointerId); drive(true) }
      button.onlostpointercapture = () => drive(false)
      return button
    }
    touch = [
      press('Thrust', (on) => {
        if (app.ship?.interior?.eva) return
        if (app.ship?.interior) app.ship.interior.move.z = on ? -1 : 0
        else if (app.ship) app.ship.thrust.z = on ? -1 : 0
      }),
      press('Boost', (on) => {
        if (app.ship?.interior?.eva) return
        if (app.ship?.interior) app.ship.interior.fast = on
        else if (app.ship) app.ship.boost = on
      }),
      press('Brake', (on) => {
        const ship = app.ship
        if (ship?.interior?.eva) return
        if (ship?.interior) ship.interior.move.z = on ? 1 : 0
        else if (ship?.walker) ship.thrust.z = on ? 1 : 0
        else if (ship) ship.brake = on
      }),
    ]
    const jet = (label: string, axis: 'x' | 'y' | 'z' | 'roll', sign: number) => press(label, on => {
      const v = app.ship?.interior
      if (!v || on && !v.eva && !v.station.aboard) return
      const vector = axis === 'roll' ? v.turn : v.move
      const key = axis === 'roll' ? 'z' : axis
      if (on || vector[key] === sign) vector[key] = on ? sign : 0
    })
    jets = h('div', { class: 'flight-touch eva-pad', hidden: true },
      h('div', {}, jet('Down', 'y', -1), jet('Fwd', 'z', -1), jet('Up', 'y', 1),
        jet('Left', 'x', -1), jet('Back', 'z', 1), jet('Right', 'x', 1)),
      h('div', {}, jet('Roll ↶', 'roll', 1), jet('Roll ↷', 'roll', -1),
        press('Fast', on => { if (app.ship?.interior) app.ship.interior.fast = on }),
        press('Brake', on => { if (app.ship?.interior) app.ship.interior.suit.brake = on })))
    element.append(jets)
    const trim = (label: string, axis: 'x' | 'y' | 'z', sign: number) => press(label, on => {
      const ship = app.ship
      if (ship?.docking?.manual && (on || ship.thrust[axis] === sign)) ship.thrust[axis] = on ? sign : 0
    })
    element.append(h('div', { class: 'flight-touch docking-pad' },
      h('div', {}, trim('Up', 'y', 1), trim('Left', 'x', -1), trim('Right', 'x', 1), trim('Down', 'y', -1)),
      h('div', {}, trim('Advance', 'z', -1), trim('Retreat', 'z', 1))))
    const pedal = (label: string, axis: 'x' | 'z', sign: number) => press(label, on => {
      const ship = app.ship
      if (ship?.driving && (on || ship.thrust[axis] === sign)) ship.thrust[axis] = on ? sign : 0
    })
    fire = press('Fire', on => { if (!on || !app.ship?.interior) app.ship?.weapons.fire(on, 'touch') })
    fire.className = 'fire'
    element.append(h('div', { class: 'flight-touch' }, ...touch, fire),
      h('div', { class: 'flight-touch pedals' },
        h('div', {}, pedal('Left', 'x', -1), pedal('Right', 'x', 1)),
        h('div', {}, press('Brake', on => { if (app.ship?.driving) app.ship.brake = on }),
          pedal('Reverse', 'z', 1), pedal('Drive', 'z', -1))))
  }

  let nextDisplay = 0, nextGuide = 0, revision = -1
  let current = app.world.sandbox
  function listTargets() {
    if (!app.ship) return
    current = app.world.sandbox
    revision = current?.revision ?? 0
    target.replaceChildren(...app.ship.destinations.map(({ body }) => h('option', { value: body.id }, body.name)))
  }
  function tick() {
    const { ship } = app
    if (!ship) return
    picker.tick()
    atlas.tick()
    golf.tick()
    editor.tick()
    files.tick()
    ops.tick()
    if (fire) {
      fire.hidden = !!ship.interior || !ship.weapons.selected
      fire.disabled = ship.weapons.holdingFire
    }
    if (ship.surveying || ship.planning) return handbook.tick(true)
    element.classList.toggle('docking', !!ship.docking?.manual)
    const walking = !!ship.walker || !!ship.interior
    const station = ship.interior?.station
    const flying = station?.aboard || !!ship.interior?.eva && !ship.paused && !ship.interior.suit.returning
    if (jets && jets.hidden === flying) jets.hidden = !flying
    if (touch) {
      element.classList.toggle('spacewalk', !!ship.interior?.eva || !!station?.aboard)
      jets?.classList.toggle('on-station', !!station?.aboard)
      jets?.classList.toggle('on-foot', !!station?.aboard && !station.floating)
    }
    if (touch) element.classList.toggle('wide-cockpit', !walking && app.stage.rig.camera.fov > 69)
    if (cabin.hidden === !!ship.interior) cabin.hidden = !ship.interior
    if (ship.interior) {
      const visitor = ship.interior
      cabin.classList.toggle('on-station', visitor.station.aboard && !FINGERS)
      const { location, destination, inLift } = visitor
      const label = destination ? 'To ' + destination : location === 'Bridge' ? 'Bridge · Lift aft' : location
      if (room.textContent !== label) room.textContent = label
      if (takeSeat.hidden !== visitor.seatBlocked) takeSeat.hidden = visitor.seatBlocked
      const lock = location === 'Airlock'
      const info = visitor.eva ? visitor.suit.status : lock ? airlockStatus(visitor) : ''
      if (readout.value !== info) readout.value = info
      if (readout.hidden === !!info) readout.hidden = !info
      const page = visitor.field
      fieldPanel.hidden = !page
      if (page) {
        const title = visitor.station.aboard && !visitor.station.near ? ship.moored!.name : page.title
        const heading = title + ' · ' + page.readout
        if (fieldTitle.textContent !== heading) fieldTitle.textContent = heading
        if (fieldNote.textContent !== page.tip) fieldNote.textContent = page.tip
        const actions = page.actions.join('|')
        if (actions !== fieldActions.dataset.actions) {
          fieldActions.dataset.actions = actions
          fieldActions.replaceChildren(...page.actions.map(key => action(key, key, () => app.ship?.interior?.interact(key))))
        }
      }
      const tip = !FINGERS && visitor.station.aboard ? visitor.station.floating ?
        'WASD move · Q/E down/up · Space brake · Shift fast' : 'WASD walk · Drag or arrows to look · Shift run' :
        page && (FINGERS || !visitor.tools.active && !visitor.nearVisitor && !visitor.nearRelay) ? '' : spacewalkHint(visitor)
      if (hint.textContent !== tip) hint.textContent = tip
      if (hint.hidden === !!tip) hint.hidden = !tip
      if (controls !== visitor.controls) {
        controls = visitor.controls
        stops.hidden = !controls
        stops.replaceChildren(...(controls ?? []).map(key => action(key, inLift ? 'Lift to ' + key : key, () => app.ship?.interior?.use(key))))
      }
      controls?.forEach((key, i) => {
        const b = stops.children[i] as HTMLButtonElement, blocked = visitor.disabled(key)
        if (b.disabled !== blocked) b.disabled = blocked
        const active = visitor.active(key)
        if (key === 'Helmet light' || key === 'Stabilize' || key === 'Mag boots' || key === 'Grab rail' || key === 'Follow hull') {
          if (b.getAttribute('aria-pressed') !== String(active)) b.setAttribute('aria-pressed', String(active))
        } else if (b.hasAttribute('aria-current') !== active) mark(b, active)
      })
      const state = ship.paused ? 'Resume flight' : 'Pause flight'
      if (cabinPause.textContent !== state) cabinPause.textContent = state
    }
    if (leaveSeat.disabled !== !!ship.jumpTime) leaveSeat.disabled = !!ship.jumpTime
    if (craft.textContent !== ship.name) craft.textContent = ship.name
    suit.tick(ship)
    if (bar.hidden !== walking) {
      bar.hidden = walking
      for (const page of [helm, orders, systems, lab, files.element, ops.element]) if (!page.hidden) show(page)
    }
    if (touch) {
      const labels = ship.walker?.flying || ship.walker?.lake ? ['Ahead', 'Boost', 'Back'] : walking ? ['Walk', 'Run', 'Back'] : ['Thrust', 'Boost', 'Brake']
      if (touch[0]!.textContent !== labels[0]) touch.forEach((b, i) => b.textContent = labels[i]!)
    }
    const showGuide = !walking && !!ship.waypoint && !ship.autopilot && !ship.docking && !ship.jumpTime && !ship.paused
    if (guidance.hidden === showGuide) guidance.hidden = !showGuide
    if (showGuide && performance.now() >= nextGuide) {
      nextGuide = performance.now() + 150
      const { height, vertical, lateral } = ship.ground!
      const drift = height < 30 ? '   ·   ' + (Math.round(vertical * 10000) / 10).toFixed(1) + ' m/s vertical   ·   ' + (lateral * 1000).toFixed(1) + ' m/s drift' : ''
      const { name, hazard } = ship.site!
      guidance.classList.toggle('caution', !!hazard)
      guidance.value = (hazard || name || 'Site') + '   ·   ' + directions(ship) + '\n' + distance(Math.max(0, height)) + ' above ground' + drift
    }
    handbook.tick(showGuide || ship.secured || walking || !!ship.docking)
    const aboard = ship.landed && !walking
    if (surface.hidden === aboard) surface.hidden = !aboard
    if (aboard) {
      const text = 'Landed on ' + ship.reference.body.name
      if (site.textContent !== text) site.textContent = text
      if (rover.textContent !== ship.roverAction) rover.textContent = ship.roverAction ?? ''
      rover.hidden = !ship.roverAction
      stay.hidden = !ship.lynx.canStay
      const policy = ship.lynx.staying ? 'Stow on departure' : 'Leave Lynx here'
      if (stay.textContent !== policy) stay.textContent = policy
      if (lift.disabled !== ship.systems.offline) lift.disabled = ship.systems.offline
    }
    if (current !== app.world.sandbox || revision !== (current?.revision ?? 0)) listTargets()
    if (!lab.hidden) {
      const assist = ship.lab.label('Gravity assist')
      if (trials.at(-2)!.textContent !== assist) trials.at(-2)!.textContent = assist
      flyby.forEach((b, i) => {
        const label = ship.lab.setup.label(FLYBY[i]!)
        if (b.textContent !== label) b.textContent = label
      })
      const text = ship.lab.label('Hole mass')
      if (trials[0]!.textContent !== text) trials[0]!.textContent = text
      const disabled = !!ship.jumpTime
      if (trials[0]!.disabled !== disabled) for (const button of trials) button.disabled = disabled
    }
    if (wear.hidden !== vr.hidden) wear.hidden = vr.hidden
    if (target.value !== ship.target.body.id) target.value = ship.target.body.id
    if (target.disabled !== !!ship.jumpTime) target.disabled = !!ship.jumpTime
    const { drive, systems: s } = ship
    const lock = ship.rockets || !!ship.moored
    if (jump.hidden !== lock) jump.hidden = warp.hidden = lock
    if (jump.disabled !== !!ship.jumpTime) jump.disabled = !!ship.jumpTime
    if (warp.disabled !== (s.offline || ship.landed)) warp.disabled = s.offline || ship.landed
    const pace = drive.active ? '1×' : ship.rate + '×'
    if (rate.textContent !== pace) rate.textContent = pace
    if (rate.disabled !== drive.active) rate.disabled = drive.active
    const landing = ship.autopilot?.command === 'Land'
    const recovery = ship.rockets ? 'Reset flight in Lab' : 'Jump to return to orbit'
    const light = ship.missions.light, warning = light.departure(ship)
    const incoming = !walking && ship.events.alert
    const state = ship.paused ? (ship.interior ? '' : warning || 'Flight paused') : ship.wormhole?.active ? ship.wormhole.status : ship.jumpTime ? 'Jump   /   ' + ship.jumpingTo : ship.impact ? 'Contact with ' + ship.impact.body.name + ' · ' + recovery : ship.notice ? ship.notice : s.warning || s.offline ? s.status : ship.lab.message ||
      (!ship.interior && ship.ice && (ship.ice.tracking ? ship.ice.guidance(ship) + ' · ' + ship.ice.status : ship.ice.status)) ||
      (ship.visitor.approaching ? 'Matching the visitor · Steer to abort' : ship.visitor.locked && !ship.interior ?
        ship.samples.cargo ? 'Holding · Ops → Science → Science lab' : 'Holding · Leave seat and take lift to Airlock' : '') ||
      (ship.missions.signal.approaching ? 'Matching drift · Steer to abort' : ship.missions.signal.locked && !ship.interior ?
        'Holding near Vesper · Leave the helm to explore · Ops → Signal for evidence' : '') ||
      (light.active && ship.moored === light.port && !ship.interior ? light.status + (light.evacuated ? ' · All aboard · Undock in Ops' : ' · Leave seat and take lift to Airlock') : '') ||
      (ship.moored && !ship.interior ? ship.missions.receipt || 'Docked · ' + ship.moored.name + (ship.mothership ? ' · Ops for services' : ' · Leave seat and take the lift to Airlock') : '') ||
      (ship.docking?.manual ? portGuide(ship) : ship.docking ? ship.docking.phase + ' · ' + ship.docking.target.name + ' · ' + distance(ship.docking.target.range(ship)) : '') ||
      (warning && !ship.interior ? warning + ' · Ops → Signal → The Last Light' : '') ||
      (light.active && ship.contact === light.port && !ship.interior ? light.status + ' · Ops → Signal → The Last Light' : '') ||
      (ship.burn ? burnStatus(ship.burn) : '') ||
      (ship.mothership?.lost ? 'Asteria lost · Reset flight in Lab' : '') ||
      (landing && ship.rate === 1 && (ship.ground?.height ?? Infinity) > 100 ? 'Landing on ' + ship.target.body.name + ' · Try 10× or 100×' : blastStatus(ship) || flightConditions(ship)) ||
      incoming ||
      (s.maintenance.fault && !ship.interior ? s.maintenance.status + ' · See Systems' : '') ||
      (ship.lost.stage === 'recovered' && !ship.walker && !ship.interior && ship.landed && ship.host.body.id === 'mars' ? 'Tape ready · Ops → Signal → The Lost Expedition' : '') || ship.forge.readiness
    const warpLabel = drive.active ? 'Drop warp' : 'Warp'
    if (warp.textContent !== warpLabel) warp.textContent = warpLabel
    if (status.textContent !== state) status.textContent = state
    status.classList.toggle('event', !!incoming && incoming === state || !!ship.notice && state === ship.notice || light.screen > 0 && ship.host.body.id === 'jupiter' || !!s.maintenance.fault || ship.holding || !!ship.moored || !!ship.docking || !!ship.burn || !!ship.lab.message && state === ship.lab.message || state.startsWith('Landing on') || !!state && state === flightConditions(ship))
    const camera = ship.external ? 'Cockpit' : 'Chase', time = ship.paused ? 'Resume' : 'Pause'
    if (view.textContent !== camera) view.textContent = camera
    if (pause.textContent !== time) pause.textContent = time
    if (!systems.hidden && performance.now() >= nextDisplay) {
      nextDisplay = performance.now() + 150
      mark(explore, !s.simulation)
      mark(simulate, s.simulation)
      mark(fuel, ship.finiteFuel)
      mark(rocket, ship.rockets)
      rocket.disabled = !!ship.jumpTime
      fuel.disabled = ship.rockets
      refill.hidden = !ship.finiteFuel || !ship.secured
      transfer.hidden = !ship.canTransferFuel || ship.secured
      mark(headlights, ship.headlights)
      mark(landingLights, ship.landingLights)
      const id = ship.weatherWorld
      weatherMenu.textContent = ship.preparing ? 'Cancel flight request' : 'Weather flights'
      weather.hidden = !id
      if (id) weather.textContent = weatherLabel(ship) + ' · ' + ship.weather[id]
      routes.forEach((b, i) => { b.disabled = !!ship.preparing || !canFlyPass(ship, PASSES[i]!) })
      crossings.forEach(b => { b.disabled = !ship.canOpenWormhole })
      align.hidden = !ship.canFaceWormhole
      end.hidden = !ship.wormhole || !!ship.jumpTime && !ship.wormhole.active
      end.textContent = endCrossing(ship)
      if (wormholeHelp.textContent !== wormholeHint(ship)) wormholeHelp.textContent = wormholeHint(ship)
      if (flightHelp.textContent !== passHint(ship)) flightHelp.textContent = passHint(ship)
      mark(shields, s.shields)
      mark(cooling, s.cooling)
      shields.disabled = s.maintenance.fault === 'shields'
      cooling.disabled = s.maintenance.fault === 'cooling'
      shields.hidden = cooling.hidden = !s.simulation
      field.disabled = !!ship.jumpTime || !ship.world.get('vesta').exists
      field.hidden = lock && !ship.field
      field.parentElement!.hidden = !s.simulation && field.hidden
      field.textContent = ship.field ? 'Clear practice field' : 'Vesta fly-through'
      summary.value = s.status
      description.textContent = systemHint(ship)
      const readings = telemetry(ship)
      if (sensors.children.length !== readings.length * 2) sensors.replaceChildren(...readings.flatMap(() => [h('dt'), h('dd')]))
      readings.flat().forEach((value, i) => {
        const cell = sensors.children[i]!
        if (cell.textContent !== value) cell.textContent = value
      })
    }
    if (!orders.hidden && performance.now() >= nextDisplay) {
      nextDisplay = performance.now() + 100
      plan.disabled = !ship.canBurn && !ship.burn
      travel.textContent = ship.moored ? 'Undock in Ops to fly.' : ship.rockets ? 'Rocket only. Automatic transfers stay local. Plan burns for distant worlds.' : 'Long trips use warp. Steer, thrust or brake to take control.'
      plan.textContent = ship.burn ? 'Cancel burn' : 'Plan burn'
      const reading = ship.burn ? burnStatus(ship.burn) : ship.autopilot ? ship.autopilot.phase + ' · ' + ship.autopilot.goal.body.name
        : ship.assist === 'hold' || ship.assist === 'orbit' ? (ship.assist === 'hold' ? 'Holding · ' : 'Orbit · ') + ship.reference.body.name : 'Target · ' + ship.target.body.name
      if (progress.value !== reading) progress.value = reading
      mark(gear, ship.gear)
      mark(hover, ship.hovering)
      hover.textContent = ship.arcadeMode && ship.hovering ? 'Resume Arcade' : 'Hover'
      gear.disabled = !!ship.impact || !!ship.jumpTime || ship.secured || drive.active
      hover.disabled = gear.disabled || s.offline || !ship.ground || ship.ground.height >= 30
      selectSite.disabled = !ship.canPlan
      const tip = ship.landed ? 'Walk outside or lift off to resume flight.'
        : ship.site ? (ship.site.name || 'Pinned site') + ' · ' + ship.site.status + '. Open Landing site to change it.'
        : ship.available('Land') ? 'Land deploys the gear. Below 30 km use Hover. Settle on dry ground below 3 m/s with less than 2 m/s of drift.'
        : 'For automatic landing choose a solid, round world such as the Moon or Mars.'
      if (approach.textContent !== tip) approach.textContent = tip
      for (const { order, button } of commands) {
        mark(button, ship.autopilot?.command === order || (order === 'Hold position' && ship.assist === 'hold'))
        const disabled = !ship.available(order)
        if (button.disabled !== disabled) button.disabled = disabled
      }
    }
    if (!helm.hidden && performance.now() >= nextDisplay) {
      nextDisplay = performance.now() + 100
      arcade.disabled = ship.finiteFuel || ship.systems.simulation
      mark(arcade, ship.arcadeMode)
      mark(orbital, !ship.arcadeMode)
      paceControls.hidden = !ship.arcadeMode
      face.disabled = level.disabled = !ship.manualArcade || ship.paused
      gears.forEach((b, i) => mark(b, speeds[i] === ship.arcade.speed))
      const hint = arcade.disabled ? 'Turn off limited fuel and simulation for Arcade.'
        : ship.arcadeMode ? 'Speed adapts to nearby objects. Release to slow down.' : 'Thrust changes your orbit. Release to coast.'
      if (modeHint.textContent !== hint) modeHint.textContent = hint
      thrust.parentElement!.hidden = rotation.hidden = ship.arcadeMode
      const home = ship.mothership
      leaveSeat.hidden = launch.hidden = !!home
      meet.hidden = dock.hidden = !home
      homeJump.hidden = !home || lock
      limit.parentElement!.hidden = lock
      manual.hidden = !home || !!ship.docking?.manual
      launch.disabled = !!ship.launchBlock
      if (home) {
        homeJump.disabled = !!ship.jumpTime || home.lost
        manual.disabled = !ship.canHandFly(home)
        const meeting = !!ship.docking?.meet
        meet.disabled = !meeting && !ship.canMeet(home)
        const approach = meeting ? 'Abort rendezvous' : 'Rendezvous'
        if (meet.textContent !== approach) meet.textContent = approach
        dock.disabled = (!ship.docking || meeting) && !ship.canDock(home)
        const label = ship.docking && !meeting ? 'Abort docking' : 'Dock with Asteria'
        if (dock.textContent !== label) dock.textContent = label
      }
      const info = !home ? [ship.launchBlock, ship.shuttle.maintenance.fault && 'Kestrel · ' + ship.shuttle.maintenance.status].filter(Boolean).join(' · ') : home.lost ? 'Asteria lost · Reset flight in Lab' :
        distance(home.range(ship)) + ' · ' + (home.speed(ship) * 1000).toFixed(1) + ' m/s relative'
      if (shuttleInfo.value !== info) shuttleInfo.value = info
      if (thrust.valueAsNumber !== ship.power) thrust.valueAsNumber = ship.power
      limit.valueAsNumber = Math.round(drive.level)
      cruise.value = warpSpeed(drive.requested)
      const g = (ship.acceleration / G).toFixed(2) + ' g'
      if (setting.value !== g) setting.value = g
      mark(rotation, ship.rotationAssist)
      mark(instruments, ship.instruments)
      const mapName = ship.weapons.armed ? 'Tactical radar' : 'Star chart'
      if (chart.textContent !== mapName) chart.textContent = mapName
      mark(chart, ship.chart)
      const audio = app.stage.vessel!.audio
      mark(vibration, app.stage.vessel!.vibration)
      mark(sound, audio.enabled)
      mark(computer, audio.computer)
      if (audioState.value !== audio.status) audioState.value = audio.status
      if (volume.valueAsNumber !== Math.round(audio.volume * 100)) volume.valueAsNumber = Math.round(audio.volume * 100)
      for (const { mode, button } of modes) {
        if (mode === 'coast') button.textContent = ship.arcadeMode ? 'Manual flight' : 'Coast'
        mark(button, !ship.autopilot && !ship.docking && !ship.burn && ship.assist === mode)
      }
      mark(frame, !ship.pinned)
      mark(pin, ship.pinned === ship.target)
      const name = ship.pinned ? 'Unpin ' + ship.pinned.body.name : 'Auto · ' + ship.reference.body.name
      const to = 'Pin ' + ship.target.body.name
      if (frame.textContent !== name) frame.textContent = name
      if (pin.textContent !== to) pin.textContent = to
      const stop = braking(ship)
      if (brakeReadout.value !== stop) brakeReadout.value = stop
    }
  }
  function update() {
    element.hidden = !app.ship
    if (!files.element.hidden) show(files.element)
    if (!app.ship) return handbook.help.hidePopover()
    handbook.refresh()
    listTargets()
    tick()
  }
  return { element, update, tick }
}
