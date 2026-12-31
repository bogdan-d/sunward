import type { App } from '../app.ts'
import type { Ship } from '../sim/ship.ts'
import { distance, FINGERS, h } from './dom.ts'
import { surfaceMap } from './surface-map.ts'
import './suit.css'

export function suitControls(app: App) {
  function toggle(key: keyof Ship['suit'], label: string, title: string) {
    return h('button', { title, on: { click: () => {
      const suit = app.ship?.suit
      if (suit) suit[key] = !suit[key]
    } } }, label)
  }
  const lamp = toggle('lamp', 'Light', 'Helmet flashlight · F')
  const visor = toggle('visor', 'Helmet display', 'Show visor and instruments · V')
  const reflections = toggle('reflections', 'Visor reflections', 'Reflections on the glass · R')
  const steady = toggle('steady', 'Steady footing', 'Short hops, extra grip and a stable view on landing')
  const jump = h('button', { title: 'Jump · Space', on: { click: () => app.ship?.hop() } }, 'Jump')
  const pause = h('button', { title: 'Pause or resume · P', on: { click: () => {
    if (app.ship) app.ship.paused = !app.ship.paused
  } } })
  const subHelp = h('p', {}, FINGERS ? 'Drag to steer. Hold Ahead or Back, tap Dive or Rise to set ballast.' :
    'WASD moves. Drag or use arrows to steer. Q dives, E rises. Enter uses the instrument. Space selects the second action.')
  const menu = h('div', { class: 'sheet suit-settings', attr: { id: 'suit-settings', popover: 'auto' } },
    visor, reflections, steady, subHelp,
    h('p', {}, 'Steady footing adds grip, shortens jumps and smooths landings.'),
    h('p', {}, 'Asteria carries Lynx. Deploy it from the bridge or 30–90 m from Asteria. Enter within 6 m. Board Asteria to retrieve it.'),
    h('p', {}, FINGERS ? 'Drag to look. Hold Walk or Back to move. Hold Run with either to go faster.'
      : 'Drag or use arrows to look. Walk with W A S D, hold Shift to run. Space jumps and F switches the light.'), pause)
  const map = surfaceMap(app)
  const rover = h('button', { title: 'Deploy or enter rover · G', on: { click: () => app.ship?.useRover() } })
  const location = h('span')
  const plant = h('button', { title: 'Plant a beacon · E', on: { click: () => app.ship?.walker?.plant() } }, 'Beacon')
  const scope = h('button', { title: 'Binoculars · Z', on: { click: () => app.ship?.walker?.binoculars() } }, 'Binoculars')
  const less = h('button', { title: 'Lower magnification · −', on: { click: () => app.ship?.walker?.zoom(-1) } }, '−')
  const more = h('button', { title: 'Higher magnification · +', on: { click: () => app.ship?.walker?.zoom(1) } }, '+')
  const drill = h('button', { on: { click: () => { app.ship?.samples.deploy(); kit.hidePopover() } } }, 'Deploy drill')
  const launch = h('button', { on: { click: () => { app.ship?.walker?.launchScout(); kit.hidePopover() } } }, 'Launch drone')
  const station = h('button', { on: { click: () => { app.ship?.walker?.instrument(); kit.hidePopover() } } })
  const inventory = h('p')
  const kit = h('div', { class: 'sheet suit-settings', attr: { id: 'field-kit', popover: 'auto' } },
    launch, h('p', {}, FINGERS ? 'Drag to steer. Hold Ahead or Back. Tap Rise or Lower. Scan the cyan ring to set your compass.'
      : 'WASD to fly, E to rise, Q to descend. Enter scans the cyan ring. B recalls the drone.'),
    station, h('p', {}, 'Leave a station to measure sunlight, gravity and pressure. Return here to retrieve it.'),
    drill, inventory, h('p', {}, 'Collect a core within 4 m. Board the ship and choose Ops → Science → Science lab.'))
  const science = h('button', { attr: { popovertarget: kit.id } }, 'Field kit')
  const tools = h('div', {}, location,
    h('button', { title: 'Surface map · M', on: { click: () => app.ship?.toggleMap() } }, 'Map'),
    plant, science, less, scope, more)
  const board = h('button', { title: 'Return · B or Esc', on: { click: () => app.ship?.walk() } }, 'Board ship')
  const inspect = h('button', { title: 'Interact · Enter', on: { click: () => app.ship?.interact() } })
  const other = h('button', { title: 'Second action · Space', on: { click: () => app.ship?.interact(true) } })
  function lift(sign: number) {
    const walker = app.ship?.walker
    if (walker?.scout) walker.scout.lift(3 * sign)
    else if (walker?.rift) walker.rift.lift(sign)
    else walker?.sub?.ballast(-5 * sign)
  }
  const rise = h('button', { title: 'Rise · E', on: { click: () => lift(1) } }, 'Rise')
  const dive = h('button', { title: 'Descend · Q', on: { click: () => lift(-1) } }, 'Dive')
  const reading = h('output')
  const field = h('section', { class: 'field-reading', hidden: true }, inspect, other, reading)
  const bar = h('div', { class: 'suit-bar', hidden: true },
    tools, h('div', {}, rover, jump, rise, dive, lamp,
      h('button', { attr: { popovertarget: menu.id } }, 'Suit'),
      board), menu, kit, field)
  const camera = h('button', { title: 'Change driving view · V', on: { click: () => app.ship?.roverView() } })
  const lights = h('button', { title: 'Rover headlights · F', on: { click: () => {
    const r = app.ship?.driving
    if (r) r.lights = !r.lights
  } } }, 'Lights')
  const audio = h('button', { title: 'Rover sound', on: { click: () => void app.stage.vessel?.audio.toggle() } }, 'Sound')
  const exit = h('button', { title: 'Exit when stopped · G', on: { click: () => app.ship?.useRover() } })
  const drive = h('div', { class: 'suit-bar rover-bar', hidden: true },
    h('div', {}, h('span', {}, 'Lynx'),
      h('button', { title: 'Surface map · M', on: { click: () => app.ship?.toggleMap() } }, 'Map'),
      camera,
      h('button', { title: 'Recenter view · C', on: { click: () => app.ship?.driving?.centerView() } }, 'Center')),
    h('div', {}, lights, audio,
      h('button', { title: 'Set upright · R', on: { click: () => app.ship?.recoverRover() } }, 'Recover'), exit))

  function tick(ship: Ship) {
    const { walker, suit, paused } = ship
    map.tick(walker)
    const vehicle = ship.driving
    if (bar.hidden !== (!walker || !!vehicle)) {
      bar.hidden = !walker || !!vehicle
      if (bar.hidden && menu.matches(':popover-open')) menu.hidePopover()
    }
    if (drive.hidden === !!vehicle) drive.hidden = !vehicle
    if (!walker?.inField && kit.matches(':popover-open')) kit.hidePopover()
    if (!walker) return
    const action = ship.roverAction
    if (vehicle) {
      const view = vehicle.chase ? 'Driver view' : 'Chase view'
      if (camera.textContent !== view) camera.textContent = view
      const tip = action ?? (vehicle.tipped ? 'Overturned' : vehicle.contacts ? 'Brake to exit' : 'Airborne')
      if (exit.textContent !== tip) exit.textContent = tip
      if (exit.disabled === !!action) exit.disabled = !action
      if (lights.ariaPressed !== String(vehicle.lights)) lights.ariaPressed = String(vehicle.lights)
      if (audio.ariaPressed !== String(app.stage.vessel?.audio.enabled)) audio.ariaPressed = String(app.stage.vessel?.audio.enabled)
      return
    }
    if (science.hidden === walker.inField) science.hidden = !walker.inField
    if (kit.matches(':popover-open')) {
      drill.hidden = !!ship.samples.cargo
      drill.disabled = launch.disabled = station.disabled = !walker.ready
      const instrument = walker.instrumentAction
      station.hidden = !instrument
      if (station.textContent !== instrument) station.textContent = instrument
      const info = ship.samples.status
      if (inventory.textContent !== info) inventory.textContent = info
    }
    const { gallery } = walker
    const sub = !!walker.sub?.submerged
    if (subHelp.hidden === sub) subHelp.hidden = !sub
    if (rise.hidden === !!walker.flying) rise.hidden = dive.hidden = !walker.flying
    const down = sub ? 'Dive' : 'Lower'
    if (dive.textContent !== down) dive.textContent = down
    const alternate = walker.alternate
    if (other.hidden === !!alternate) other.hidden = !alternate
    if (other.textContent !== alternate) other.textContent = alternate
    if (inspect.disabled !== paused) inspect.disabled = other.disabled = rise.disabled = dive.disabled = paused
    const prompt = walker.action
    if (inspect.textContent !== prompt) inspect.textContent = prompt
    if (inspect.hidden === !!prompt) inspect.hidden = !prompt
    const report = (walker.note || gallery?.status || '') + (walker.polar?.matching && alternate && !FINGERS ? ' · Space cycles' : walker.lake && alternate && !FINGERS ? ' · Space · ' + alternate : '')
    if (reading.textContent !== report) reading.textContent = report
    if (field.hidden === !!(prompt || report)) field.hidden = !prompt && !report
    const back = walker.returnLabel
    if (board.textContent !== back) board.textContent = back
    const remote = !!gallery || !!walker.scout
    if (tools.hidden !== remote) tools.hidden = jump.hidden = remote
    if (rover.hidden === !!action) rover.hidden = !action
    if (action && rover.textContent !== action) rover.textContent = action
    const text = suit.visor || walker.magnification > 1 ? walker.ground.host.body.name : distance(walker.distance) + ' to ship'
    if (location.textContent !== text) location.textContent = text
    const zoom = walker.magnification, label = zoom === 1 ? 'Binoculars' : 'Exit ' + zoom + '×'
    if (scope.textContent !== label) {
      scope.textContent = label
      less.hidden = more.hidden = zoom === 1
      less.disabled = zoom === 2
      more.disabled = zoom === 8
    }
    if (plant.disabled === walker.grounded) plant.disabled = !walker.grounded
    const blocked = !walker.grounded || paused
    if (jump.disabled !== blocked) jump.disabled = blocked
    if (reflections.disabled !== !suit.visor) reflections.disabled = !suit.visor
    const state = paused ? 'Resume' : 'Pause'
    if (pause.textContent !== state) pause.textContent = state
    for (const [button, on] of [[visor, suit.visor], [reflections, suit.reflections], [steady, suit.steady], [lamp, suit.lamp]] as const) {
      if (button.ariaPressed !== String(on)) button.ariaPressed = String(on)
    }
  }
  less.hidden = more.hidden = true
  return { bar, drive, map: map.element, tick }
}
