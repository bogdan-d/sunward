import { Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three'
import type { App } from '../app.ts'
import { type Body, type BodyId } from '../data/bodies.ts'
import { INSIDES } from '../data/insides.ts'
import { LOOKS } from '../data/looks.ts'
import { discoveryPanel } from './discovery-panel.ts'
import { guide } from './event.ts'
import { GEARS, utToDate } from '../sim/clock.ts'
import { nextGravity } from '../sim/relativity.ts'
import { Board, EMBER, INK, sidePanel, SOFT } from './board.ts'
import { HandMenu } from './hand-menu.ts'
import { day, distance } from './dom.ts'
import { LAB } from '../sim/flightlab.ts'
import { lessons } from './flight-guide.ts'
import { FLYBY } from '../sim/flyby.ts'
import { COMMANDS } from '../sim/autopilot.ts'
import { AXES } from '../sim/burn.ts'
import { burnStatus } from './burn.ts'
import type { FlightSaves } from './flight-saves.ts'
import { drawPlot, drawPulses, drawReceiver, Operations, type Page } from './operations.ts'
import { G } from '../sim/propulsion.ts'
import { warpSpeed } from '../sim/warp.ts'
import { collapsedSun, guest, horizon, isHole, massLabel, openLongitude, orbitAround, PRESETS, relativeVelocity } from '../sim/experiment.ts'
import { AU } from '../sim/world.ts'
import { defaults, SCENARIOS, YEAR, type Scenario } from '../sim/scenarios.ts'
import { initialTemperature, starTemperature } from '../sim/thermal.ts'
import { adjustEnvironment, dryPressure, environmentFor } from '../sim/environment.ts'
import { GROUPS } from './worlds.ts'
import { elapsed } from './timeline.ts'
import { OVERLAYS } from '../view/observations.ts'
import { trackFor } from '../sim/stellar.ts'
import { stellarActions } from './stellar.ts'
import { airlockStatus, braking, CROSSINGS, endCrossing, flyPass, passHint, systemHint, telemetry, weatherLabel, wormholeHint } from './systems.ts'
import { canFlyPass, PASSES } from '../sim/weather.ts'
import { climateReadings } from './environment.ts'
import { planetOrRock } from '../sim/experiment.ts'
import { impactPanel } from './impact-panel.ts'
import { ANSWERS, type HeadsetTour } from '../view/headset-tour.ts'
import { FILTERS, type StarMap, SUN } from '../sim/star-map.ts'
import { light } from '../view/star-map.ts'
import { HOLES, LEVEL_NAMES } from '../sim/golf.ts'
import { nextLabel } from './golf.ts'
import { goThere, jumpHold, starFacts, worldsKnown } from './star-map.ts'

interface Button {
  x: number
  y: number
  w: number
  text: string
  card?: { image: HTMLImageElement; caption: string }
  hint?: string
  on?: boolean
  disabled?: boolean
  press: (hand?: 'left' | 'right') => void
}

/** Pixels, 29 to a degree. Whatever can be pressed is two and a half degrees high, which a hand can hit. */
const WIDTH = 1000, ROW = 74, PAD = 34, FOOT = 2 * ROW + 24, HEIGHT = 15 * ROW + FOOT + 40
/** Metres. */
const WIDE = 0.52
const height = (b: Button) => b.card ? 2 * ROW : ROW
const PAGES = ['Worlds', 'Discover', 'Experiment', 'Replay', 'View'] as const

// Keep text entry inside the headset. Each letter gets at least a full row's hit area.
function nameKeys(input: NonNullable<Page['input']>, top: number, list: Button[]) {
  const width = WIDTH - 2 * PAD
  const row = (n: number, labels: string[], press: (key: string) => void) => {
    const w = width / labels.length
    labels.forEach((text, i) => list.push({ x: PAD + i * w, w, y: top + n * ROW, text, press: () => press(text) }))
  }
  const { value, change } = input
  const rows = ['1234567890', 'QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM-']
  rows.forEach((letters, i) => row(i + 2, [...letters], key => change(value + key)))
  row(6, ['Clear', 'Space', 'Backspace'], key => {
    change(key === 'Clear' ? '' : key === 'Space' ? value + ' ' : [...value].slice(0, -1).join(''))
  })
}

/** The menu of a headset: the page's list of worlds, its moments, its switches and its clock, on a panel to the left. */
export function panel(app: App, saves: FlightSaves, tour: HeadsetTour) {
  const { headset, renderer } = app.stage, { clock } = app
  // The hand can bring the menu directly over the instruments or the other sign.
  const board = new Board(renderer, WIDTH, HEIGHT, WIDE, 'rgb(8 8 10 / 0.96)')
  board.mesh.renderOrder = 102
  const forward = sidePanel(board, 0.98)
  const mount = new HandMenu(board.mesh)
  headset.seat.home.add(board.mesh)
  // the date changes all the time, so it has a small board of its own
  const date = new Board(renderer, WIDTH, ROW, WIDE)
  date.mesh.position.set(0, (WIDE / WIDTH) * (FOOT - ROW / 2 - HEIGHT / 2), 0.001)
  date.mesh.renderOrder = board.mesh.renderOrder + 1
  const glow = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ transparent: true, opacity: 0.14, depthTest: false, depthWrite: false }))
  glow.renderOrder = date.mesh.renderOrder
  board.mesh.add(date.mesh, glow)

  let page: (typeof PAGES)[number] = 'Worlds', open = '', here: BodyId | null | undefined, buttons: Button[] = [], ticks = 0

  const go = (b: Body, x: number, y: number, w: number): Button => ({ x, y, w, text: b.name, on: !app.wide && b.id === app.focus, press: () => void app.visit(b.id) })
  let kit = false
  let changing = false, confirming: BodyId | null = null, offset = 0
  const discover = discoveryPanel(app, board, PAD, ROW)
  let gallery: ReturnType<typeof discover.layout> | undefined
  const scenariosPerPage = 11
  let tuning: BodyId | null = null
  let scenario: Scenario | null = null, values: number[] = [], replacing = false
  const choose = (preset: Scenario) => {
    scenario = preset
    offset = Math.floor(SCENARIOS.indexOf(preset) / scenariosPerPage) * scenariosPerPage
    values = app.scenario?.preset === preset && YEAR.options.includes(app.scenario.values[0]!) ? app.scenario.values.slice() : defaults(preset)
    replacing = false
  }
  let host: BodyId = 'sun', radii = 8
  const active = () => app.world.states.filter((s) => s.exists).map((s) => s.body)
  let editingMoon = false
  const subject = () => app.world.get(editingMoon && app.world.get('moon').exists ? 'moon' : app.wide && app.world.get('earth').exists ? 'earth' : app.focus).body
  let precision: ReturnType<typeof impactPanel> | undefined
  const clear = () => { changing = editingMoon = false; tuning = null; confirming = null; offset = 0; scenario = null; precision = undefined }
  const afterLaunch = () => { clear(); page = 'Replay' }

  const tabs = ['Flight', 'Helm', 'Autopilot', 'Systems', 'Ops', 'Lab', 'Seat', 'Saves'] as const
  let shipPage: typeof tabs[number] = 'Flight'
  let routes: 'weather' | 'wormhole' | undefined
  const operations = new Operations(app)
  let ops: ReturnType<Operations['read']> | undefined
  let markerPage = 0
  let searching = false
  const starSearch = (map: StarMap): NonNullable<Page['input']> => ({ value: map.query.toUpperCase(), placeholder: 'Name of a star', limit: 24, change: (text) => { map.query = text.slice(0, 24) } })

  function lay(): Button[] {
    if (precision && (page !== 'Experiment' || !precision.active())) precision = undefined
    gallery = undefined
    ops = undefined
    const pages = PAGES.filter((p) => p !== 'Replay' || app.history)
    if (page === 'Replay' && !app.history) page = 'Experiment'
    const tab = (WIDTH - 2 * PAD) / pages.length
    const list: Button[] = pages.map((text, i) => ({ x: PAD + i * tab, y: 14, w: tab, text, on: text === page, press: () => {
      if (app.encounter && text !== 'Discover' && text !== 'View') app.leaveEncounter()
      if (text !== 'Experiment' && app.aiming) void app.aim(null)
      clear()
      page = text
      if (text === 'Discover') discover.openGuide()
    } }))
    const top = 14 + ROW + 12, half = (WIDTH - 2 * PAD) / 2, left = PAD, right = PAD + half
    const column = (x: number, w: number, items: (Omit<Button, 'x' | 'y' | 'w'> | null)[]) => items.forEach((b, i) => b && list.push({ ...b, x, w, y: top + i * ROW }))
    const ship = app.ship
    if (tour.running) {
      list.length = 0
      const wide = WIDTH - 2 * PAD, row = (i: number, text: string, press: () => void, on = false) => list.push({ x: PAD, y: top + (i + 3) * ROW, w: wide, text, on, press })
      if (tour.phase === 'done') row(0, 'Leave VR and see the report', () => { tour.finish(); headset.leave() }, true), row(1, 'Stay here', () => tour.finish())
      else {
        if (tour.phase === 'asking') ANSWERS.forEach((text, i) => row(i, text, () => tour.answer(text)))
        row(6, tour.phase === 'asking' ? 'Show it again' : 'Skip this scene', () => tour.phase === 'asking' ? tour.repeat() : tour.skip())
        row(7, 'End the tour', () => tour.finish())
      }
      return list
    }
    const { recorder } = headset
    const record = { text: recorder.label, on: recorder.active, press: () => recorder.toggle(headset.mixed) }
    const check = { text: 'Headset tour', press: () => startTour(app, tour) }
    const follow = { text: 'Follow left hand', on: mount.enabled, press: () => mount.enabled = !mount.enabled }
    if (!ship?.walker?.inField) kit = false
    if (ship) {
      const worlds = ship.destinations, audio = app.stage.vessel!.audio
      if (offset >= worlds.length) offset = 0
      list.length = 0
      const plan = ship.planning
      if (plan) {
        const change = (sign: number) => AXES.map(axis => ({
          text: (sign > 0 ? '+ ' : '− ') + axis,
          hint: sign > 0 ? (+plan.values[axis].toFixed(2)) + (axis === 'Delay' ? ' s' : ' m/s') : '',
          press: () => plan.set(axis, plan.values[axis] + sign * plan.step),
        }))
        column(left, half, [...change(-1), null,
          { text: 'Step size', hint: String(plan.step), press: () => plan.cycle() },
          null, { text: 'Cancel', press: () => ship.finishBurn(false) }])
        column(right, half, [...change(1), null,
          plan.blocked ? null : { text: 'Circularize', press: () => plan.circularize() },
          null, plan.ready ? { text: 'Schedule burn', on: true, press: () => ship.finishBurn(true) } : null])
        return list
      }
      const seat = { text: ship.interior ? 'Take seat' : 'Leave seat', press: () => {
        if (ship.interior?.seatBlocked) return
        ship.changeSeat()
        board.mesh.visible = false
      } }
      if (ship.interior) {
        const visitor = ship.interior
        const field = visitor.field
        const home = visitor.station.linked && !visitor.airlock.sealed && !headset.hands.some(h =>
          h.source.handedness === 'left' && !h.source.hand && h.source.gamepad) ?
          { text: 'Return to ship', press: () => visitor.station.returnToShip() } : visitor.seatBlocked ? null : seat
        if (field) column(left, half, field.actions.map(text => ({ text, press: hand => visitor.interact(text, hand) })))
        if (visitor.controls) column(right, half, visitor.controls.map(key => ({
          text: key, on: visitor.active(key), disabled: visitor.disabled(key),
          hint: key === 'Launch Kestrel' ? ship.launchBlock || (visitor.aperture < 1 ? 'Open doors' : '') :
            (key === 'Shields' || key === 'Active cooling') && visitor.disabled(key) ? ship.systems.simulation ? 'Repair required' : 'Simulation only' : '',
          press: () => { visitor.use(key); if (visitor.inLift || !ship.interior || key === 'Return to hatch' && !ship.paused) board.mesh.visible = false },
        })))
        if (field) {
          column(left, half, [null, null, null, null, home,
            { text: ship.paused ? 'Resume flight' : 'Pause flight', press: () => ship.paused = !ship.paused },
            { text: 'Recenter', press: () => headset.recenter() },
            { text: 'Leave VR', press: () => headset.leave() }])
          return list
        }
        column(left, half, [
          home,
          { text: 'Recenter', press: () => headset.recenter() },
          { text: 'Snap turns  ·  30°', on: ship.snapTurns, press: () => ship.snapTurns = !ship.snapTurns },
          { text: 'Motion vignette', on: ship.vignette, press: () => ship.vignette = !ship.vignette },
          { text: ship.paused ? 'Resume flight' : 'Pause flight', press: () => ship.paused = !ship.paused },
          { text: 'Bridge sound', on: audio.enabled, hint: audio.status, press: () => void audio.toggle() },
          record,
          { text: 'Leave VR', press: () => headset.leave() },
        ])
        return list
      }
      const { golf } = ship
      if (golf) {
        column(left, half, [
          { text: nextLabel(golf), on: golf.done[golf.hole], press: () => golf.next() },
          { text: 'Play again', press: () => golf.again() },
          ...LEVEL_NAMES.map((text) => ({ text, on: golf.level === text, press: () => golf.set(text) })),
          { text: 'Close', press: () => ship.closeSurvey() },
        ])
        column(right, half, HOLES.map(({ name }, i) => ({ text: i + 1 + '  ' + name + (golf.done[i] ? '  ·  ' + golf.strokes[i] : ''), on: golf.hole === i, press: () => golf.go(i) })))
        return list
      }
      const map = ship.atlas
      if (!map) searching = false
      if (map) {
        if (searching) {
          nameKeys(starSearch(map), top, list)
          const found = map.results.slice(0, 5).map((i) => ({ text: map.stars.name(i) + ' · ' + light(map.trip(i)), press: () => { map.pick(i, true); map.query = ''; searching = false } }))
          ;[...found, { text: 'Back to the map', press: () => { searching = false } }].forEach((b, i) => list.push({ ...b, x: left + half * (i % 2), w: half, y: top + (7 + Math.floor(i / 2)) * ROW }))
          return list
        }
        column(left, half, [
          jumpHold(app, map) ? null : { text: map.selected === SUN ? 'Return to the Sun' : 'Jump there', on: true, press: () => { board.mesh.visible = false; goThere(app, map) } },
          { text: 'Search', press: () => { searching = true } },
          { text: 'Centre', press: () => map.show(map.selected) },
          { text: 'Surprise me', press: () => map.surprise(Math.random()) },
          { text: 'My position', press: () => map.pick(map.here, true) },
          { text: 'Zoom in', press: () => map.zoom(0.6) },
          { text: 'Zoom out', press: () => map.zoom(1 / 0.6) },
          { text: 'Close map', press: () => ship.closeSurvey() },
        ])
        column(right, half, FILTERS.map((text) => ({ text, on: map.filter === text, press: () => { map.filter = text } })))
        return list
      }
      const site = ship.planner
      if (site) {
        const facing = (side: number) => app.stage.vessel!.globe.rotate(side, 0)
        column(left, half, [
          site.hazard ? null : { text: 'Land here', on: true, press: () => ship.finishPlan('Land') },
          site.searching ? null : { text: 'Guide me', press: () => ship.finishPlan('Guide') },
          site.canSearch ? { text: 'Find level ground', press: () => site.nearby() } : null,
          { text: 'Automatic site', press: () => ship.finishPlan('Automatic') },
          { text: 'Cancel', press: () => ship.finishPlan('Cancel') },
          { text: 'Center pin', press: () => app.stage.vessel!.globe.center() },
          { text: 'Turn globe 180°', press: () => facing(Math.PI) },
          { text: 'North pole', press: () => site.locate(90, 0) },
          { text: 'South pole', press: () => site.locate(-90, 0) },
          site.sun.lengthSq() ? { text: 'Day side', press: () => site.pick(site.sun) } : null,
          ship.ground?.host === site.host ? { text: 'Below ship', press: () => site.pick(ship.ground!.local) } : null,
        ])
        column(right, half, site.places.map(([name, lat, lon]) => ({
          text: name, on: site.name === name, press: () => site.locate(lat, lon, name),
        })))
        return list
      }
      const lights = [
        { text: 'Headlights', on: ship.headlights, press: () => ship.headlights = !ship.headlights },
        { text: 'Landing lights', on: ship.landingLights, press: () => ship.landingLights = !ship.landingLights },
        ship.weatherWorld ? { text: weatherLabel(ship), hint: ship.weather[ship.weatherWorld], press: () => ship.cycleWeather() } : null,
      ]
      const rover = ship.roverAction ? { text: ship.roverAction, press: () => { ship.useRover(); board.mesh.visible = false } } : null
      if (ship.walker) {
        const { suit, walker } = ship, { map, log } = walker
        const plant = walker.grounded ? { text: 'Plant beacon', press: () => walker.plant() } : null
        if (map) {
          const count = 10
          if (markerPage >= log.marks.length) markerPage = 0
          column(left, half, [
            { text: 'Close map', press: () => { ship.toggleMap(); board.mesh.visible = false } },
            map.closest ? null : { text: 'Zoom in', press: () => map.zoom(1) },
            map.widest ? null : { text: 'Zoom out', press: () => map.zoom(-1) },
            map.cursor ? { text: 'Save waypoint', press: () => map.save() } :
              log.target?.source === 'scan' ? { text: 'Keep scan', press: () => log.keepScan() } : null,
            plant,
            map.cursor ? { text: 'Cancel pin', press: () => map.cursor = undefined }
            : log.editable
              ? { text: 'Remove marker', press: () => log.remove() } : null,
            { text: ship.name + ' · home', on: !log.target && !map.cursor, press: () => map.select() },
            log.marks.length > count ? { text: 'More markers', press: () => markerPage += count } : null,
          ])
          column(right, half, log.marks.slice(markerPage, markerPage + count).map(mark => ({
            text: mark.name, on: !map.cursor && log.target === mark, press: () => map.select(mark),
          })))
          return list
        }
        const vehicle = ship.driving
        column(left, half, [
          vehicle ? rover : { text: walker.returnLabel, press: () => { ship.walk(); shipPage = 'Flight' } },
          ...(!vehicle && !walker.gallery ? lights : []),
          { text: 'Recenter', press: () => { vehicle?.centerView(); headset.recenter() } },
          { text: 'Snap turns  ·  30°', on: ship.snapTurns, press: () => ship.snapTurns = !ship.snapTurns },
          { text: 'Motion vignette', on: ship.vignette, press: () => ship.vignette = !ship.vignette },
          { text: ship.paused ? 'Resume' : 'Pause', press: () => ship.paused = !ship.paused },
          record,
          { text: 'Leave VR', press: () => headset.leave() },
        ])
        const chart = { text: 'Surface map', press: () => { markerPage = 0; ship.toggleMap() } }
        const fieldAction = walker.action ? { text: walker.action, press: () => { ship.interact(); board.mesh.visible = false } } : null
        const dive = walker.sub
        column(right, half, kit ? [
          { text: 'Back to suit', press: () => kit = false },
          { text: 'Launch drone', disabled: !walker.ready, press: () => {
            walker.launchScout()
            kit = board.mesh.visible = false
          } },
          walker.instrumentAction ? { text: walker.instrumentAction, disabled: !walker.ready, press: () => {
            walker.instrument()
            kit = board.mesh.visible = false
          } } : null,
          !ship.samples.cargo ? { text: 'Deploy drill', disabled: !walker.ready, press: () => {
            ship.samples.deploy()
            kit = board.mesh.visible = false
          } } : { text: ship.samples.status, disabled: true, press: () => {} },
          fieldAction,
        ] : walker.scout ? [
          fieldAction,
          { text: 'Rise 3 m', disabled: ship.paused, press: () => walker.scout?.lift(3) },
          { text: 'Lower 3 m', disabled: ship.paused, press: () => walker.scout?.lift(-3) },
        ] : walker.gallery ? [
          fieldAction,
          walker.alternate ? { text: walker.alternate, press: () => { ship.interact(true); board.mesh.visible = false } } : null,
          ...(walker.rift?.drone && !ship.paused ? [
            { text: 'Rise 1 m', press: () => walker.rift?.lift(1) },
            { text: 'Lower 1 m', press: () => walker.rift?.lift(-1) },
          ] : []),
          ...(dive?.submerged && !ship.paused ? [
            { text: 'Rise 5 m', press: () => dive.ballast(-5) },
            { text: 'Dive 5 m', press: () => dive.ballast(5) },
          ] : []),
          { text: 'Flashlight', on: suit.lamp, press: () => suit.lamp = !suit.lamp },
          { text: 'Helmet display', on: suit.visor, press: () => suit.visor = !suit.visor },
        ] : vehicle ? [
          { text: vehicle.chase ? 'Driver view' : 'Chase view', press: () => { ship.roverView(); board.mesh.visible = false } },
          chart,
          { text: 'Rover lights', on: vehicle.lights, press: () => vehicle.lights = !vehicle.lights },
          { text: 'Rover sound', on: audio.enabled, hint: audio.status, press: () => void audio.toggle() },
          { text: 'Level horizon', on: ship.steadyRover, press: () => ship.steadyRover = !ship.steadyRover },
          { text: 'Grab wheel', on: ship.grabWheel, press: () => ship.grabWheel = !ship.grabWheel },
          plant,
          { text: 'Recover rover', press: () => { ship.recoverRover(); board.mesh.visible = false } },
        ] : [
          fieldAction ?? rover,
          walker.inField ? { text: 'Field kit', press: () => kit = true } : null,
          { text: 'Jump', press: () => ship.hop() },
          { text: 'Flashlight', on: suit.lamp, press: () => suit.lamp = !suit.lamp },
          { text: 'Helmet display', on: suit.visor, press: () => suit.visor = !suit.visor },
          { text: 'Visor reflections', on: suit.reflections, press: () => suit.reflections = !suit.reflections },
          { text: 'Steady footing', on: suit.steady, press: () => suit.steady = !suit.steady },
          chart,
          plant,
          { text: 'Binoculars', press: () => { walker.binoculars(); board.mesh.visible = false } },
        ])
        return list
      }
      const walk = { text: 'Walk outside', press: () => { ship.walk(0); board.mesh.visible = false } }
      const lift = { text: 'Lift off', press: () => ship.liftOff() }
      const carrier = ship.mothership
      const { inputs } = app.stage.vessel!
      const lock = ship.rockets || !!ship.moored
      const shuttle = carrier ? carrier.lost ? null : ship.docking && !ship.docking.meet ? { text: 'Abort docking', press: () => ship.takeControl() }
        : ship.canDock(carrier) ? { text: 'Dock with Asteria', hint: distance(carrier.range(ship)), press: () => ship.dock() }
        : lock ? null : { text: 'Jump near Asteria', press: () => ship.jump(carrier) } : seat
      const gear = ship.jumpTime || ship.impact || ship.drive.active || ship.moored ? null : { text: 'Landing gear', on: ship.gear, press: () => ship.toggleGear() }
      const hover = ship.ground && ship.ground.height < 30 && !ship.systems.offline && gear
        ? { text: ship.arcadeMode && ship.hovering ? 'Resume Arcade' : 'Hover', on: ship.hovering, press: () => ship.hover() } : null
      const w = (WIDTH - 2 * PAD) / tabs.length
      tabs.forEach((text, i) => list.push({ x: left + i * w, w, y: 14, text, on: shipPage === text, press: () => {
        shipPage = text
        routes = undefined
        if (text === 'Saves') saves.open()
      } }))
      if (shipPage === 'Ops') {
        ops = operations.read(ship)
        const w = 2 * half / ops.tabs.length
        ops.tabs.forEach((b, i) => list.push({ ...b, x: left + i * w, w, y: top }))
        const controls = (items: Page['entries']) => items.map(b => ({
          ...b, text: b.value ? b.text + ' · ' + b.value : b.text, press: () => {
            b.press()
            if (b.dismiss === true || ship.docking?.manual) board.mesh.visible = false
          },
        }))
        if (ops.input) {
          nameKeys(ops.input, top, list)
          controls(ops.actions).forEach((b, i) => list.push({ ...b, x: left + half * i, w: half, y: top + 7 * ROW }))
        } else {
          column(left, half, [null, ...controls(ops.entries)])
          column(right, half, [null, ...controls(ops.actions)])
        }
        return list
      }
      if (shipPage === 'Saves') {
        column(left, half, saves.slots.map(({ n, title }, i) => ({
          text: n + '   ·   ' + title, on: saves.selected === i, press: () => saves.open(i),
        })))
        column(right, half, saves.actions.map(a => a.disabled ? null : a))
        if (ship.paused) list.push({ x: left, y: top + 9 * ROW, w: half, text: 'Resume flight',
          press: () => { ship.paused = false; board.mesh.visible = false } })
        return list
      }
      if (shipPage === 'Systems') {
        const s = ship.systems
        if (routes === 'wormhole') {
          column(left, half, [
            { text: '‹ Systems', press: () => routes = undefined },
            ...CROSSINGS.map(({ title, from, guided }) => ship.canOpenWormhole ? { text: title, press: () => {
              ship.openWormhole(from, guided)
              routes = undefined
              board.mesh.visible = false
            } } : null),
            ship.canFaceWormhole ? { text: 'Face wormhole', press: () => {
              ship.faceTarget('wormhole')
              routes = undefined
              board.mesh.visible = false
            } } : null,
            ship.wormhole && (!ship.jumpTime || ship.wormhole.active) ? { text: endCrossing(ship), press: () => {
              ship.finishWormhole()
              routes = undefined
              board.mesh.visible = false
            } } : null,
          ])
          return list
        }
        if (routes === 'weather') {
          column(left, half, [
            { text: '‹ Systems', press: () => routes = undefined },
            ship.preparing ? { text: 'Cancel flight request', press: () => ship.cancelPass() } : null,
            ...PASSES.map(p => !ship.preparing && canFlyPass(ship, p) ? { text: p.title, press: async () => {
              if (await flyPass(app, p) && app.ship === ship && shipPage === 'Systems' && routes === 'weather') {
                routes = undefined
                board.mesh.visible = false
              }
            } } : null),
          ])
          return list
        }
        column(left, half, [
          { text: 'Exploration', on: !s.simulation, press: () => s.mode(false) },
          { text: 'Simulation', on: s.simulation, press: () => s.mode(true) },
          ship.rockets ? null : { text: 'Finite fuel', on: ship.finiteFuel, press: () => ship.finiteFuel = !ship.finiteFuel },
          ship.jumpTime ? null : { text: 'Rocket only', on: ship.rockets, press: () => ship.rockets = !ship.rockets },
          ship.finiteFuel && ship.secured ? { text: 'Refuel', press: () => ship.refuel() }
            : ship.canTransferFuel ? { text: 'Refuel Kestrel', press: () => ship.refuelShuttle() } : null,
          ...lights,
          ship.preparing ? { text: 'Cancel flight request', press: () => ship.cancelPass() } :
            ship.canJump && !ship.weapons.drill ? { text: 'Weather flights', press: () => routes = 'weather' } : null,
          { text: 'Wormholes', press: () => routes = 'wormhole' },
          s.simulation ? { text: 'Shields', disabled: s.maintenance.fault === 'shields', on: s.shields, press: () => s.shields = !s.shields } : null,
          s.simulation ? { text: 'Active cooling', disabled: s.maintenance.fault === 'cooling', on: s.cooling, press: () => s.cooling = !s.cooling } : null,
          ship.world.get('vesta').exists && (!lock || ship.field) ? { text: ship.field ? 'Clear practice field' : 'Vesta fly-through', press: () => ship.flyField() } : null,
          s.lost && !ship.rockets ? { text: 'Recover in orbit', press: () => ship.jump() } : null,
        ].filter(b => b !== null))
        return list
      }
      if (shipPage === 'Lab') {
        const action = (key: typeof LAB[number]) => ({
          text: ship.lab.label(key), press: () => { ship.lab.run(key); if (key !== 'Hole mass') offset = 0 },
        })
        const setup = ship.lab.setup
        column(left, half, [...LAB.slice(0, 3).map(action),
          ...FLYBY.map(key => ({ text: setup.label(key), press: () => setup.cycle(key) })), action('Gravity assist'),
          ...LAB.slice(3, -2).map(action), action('Reset flight')])
      } else if (shipPage === 'Seat') {
        const { guide } = app.stage.vessel!
        const speed = (by: number) => {
          ship.sensitivity = Math.max(0.25, Math.min(2, ship.sensitivity + by))
          inputs.adjust({ sensitivity: ship.sensitivity })
        }
        column(left, half, [
          { text: 'Recenter seat', press: () => { ship.centerView(); headset.recenter() } },
          { text: 'Armrest controls', on: ship.controls, press: () => ship.controls = !ship.controls },
          ship.controls ? { text: 'Chart in reach', on: ship.chartClose, press: () => { ship.chart = true; ship.chartClose = !ship.chartClose } } : null,
          ship.jumpTime ? null : shuttle,
          { text: 'Slower turns', press: () => speed(-0.25) },
          { text: 'Faster turns', hint: ship.sensitivity * 100 + '%', press: () => speed(0.25) },
          { text: 'Snap turns  ·  30°', on: ship.snapTurns, press: () => ship.snapTurns = !ship.snapTurns },
          { text: 'Motion vignette', on: ship.vignette, press: () => ship.vignette = !ship.vignette },
          { text: 'Vibration', on: app.stage.vessel!.vibration, press: () => {
            const vessel = app.stage.vessel!
            vessel.vibration = !vessel.vibration
          } },
          record,
          { text: 'Bridge sound', on: audio.enabled, hint: audio.status, press: () => void audio.toggle() },
          { text: 'Computer voice', on: audio.computer, press: () => audio.computer = !audio.computer },
          { text: '−  Volume', press: () => audio.volume = Math.max(0, audio.volume - 0.1) },
          { text: '+  Volume', hint: Math.round(audio.volume * 100) + '%', press: () => audio.volume = Math.min(1, audio.volume + 0.1) },
        ])
        const settings = inputs.settings
        column(right, half, [null,
          ...lessons.map(l => ({
            text: l.title, on: guide.lesson === l.title, press: () => { guide.start(l.title, ship); board.mesh.visible = false },
          })),
          guide.canSkip ? { text: 'Skip step', press: () => { guide.skip(); board.mesh.visible = false } } : null,
          guide.lesson ? { text: 'End lesson', press: () => guide.stop() } : null,
          { text: 'Flight tips', on: settings.tips, press: () => inputs.adjust({ tips: !settings.tips }) },
          { text: 'Invert pitch', on: settings.inverted, press: () => inputs.adjust({ inverted: !settings.inverted }) },
          { text: 'Swap sticks', on: settings.swapSticks, press: () => inputs.adjust({ swapSticks: !settings.swapSticks }) },
          follow,
        ])
        return list
      } else if (shipPage === 'Autopilot') column(left, half, ship.landed ? [walk, rover,
        ship.lynx.canStay ? { text: ship.lynx.staying ? 'Stow on departure' : 'Leave Lynx here', press: () => ship.lynx.stay() } : null,
        lift] : [
        ship.burn ? { text: 'Cancel burn', press: () => ship.takeControl() } :
          ship.canBurn ? { text: 'Plan burn', press: () => ship.planBurn() } : null,
        ship.canPlan ? { text: 'Landing site', on: !!ship.site, press: () => ship.planLanding() } : null,
        ...COMMANDS.map((order) => ship.available(order) ? {
          text: order, on: ship.autopilot?.command === order || (order === 'Hold position' && ship.assist === 'hold'),
          press: () => ship.command(order),
        } : null),
        { text: 'Take control', press: () => ship.takeControl() },
        hover,
      ])
      else if (shipPage === 'Helm') column(left, half, [
        ship.finiteFuel || ship.systems.simulation
          ? { text: 'Rotation assist', on: ship.rotationAssist, press: () => ship.rotationAssist = !ship.rotationAssist }
          : { text: 'Arcade flight', on: ship.arcadeMode, press: () => inputs.mode(ship, !ship.arcadeMode) },
        ship.arcadeMode ? { text: '−  Flight speed', press: () => inputs.pace(ship, -1) }
          : { text: '−  Power', press: () => ship.adjustPower(-5) },
        ship.arcadeMode ? { text: '+  Flight speed', hint: ship.arcade.speed + '×', press: () => inputs.pace(ship, 1) }
          : { text: '+  Power', hint: (ship.acceleration / G).toFixed(1) + ' g', press: () => ship.adjustPower(5) },
        carrier ? shuttle : ship.launchBlock ? null : { text: 'Launch Kestrel', press: () => { ship.launch(); board.mesh.visible = false } },
        { text: ship.arcadeMode ? 'Manual flight' : 'Coast', on: ship.assist === 'coast', press: () => ship.takeControl() },
        { text: 'Dampeners', on: ship.assist === 'damp', press: () => ship.setAssist('damp') },
        { text: 'Hold position', on: ship.assist === 'hold', press: () => ship.setAssist('hold') },
        { text: 'Stabilize orbit', on: ship.assist === 'orbit', press: () => ship.setAssist('orbit') },
        ship.docking?.meet ? { text: 'Abort rendezvous', press: () => ship.takeControl() }
          : carrier && ship.canMeet(carrier) ? { text: 'Rendezvous', press: () => ship.rendezvous() } : null,
        { text: 'Auto reference', on: !ship.pinned, press: () => ship.setReference(null) },
        { text: 'Pin ' + ship.target.body.name, on: ship.pinned === ship.target, press: () => ship.setReference(ship.target) },
        lock ? null : { text: '−  Warp speed', press: () => ship.drive.adjust(-5) },
        lock ? null : { text: '+  Warp speed', hint: warpSpeed(ship.drive.requested), press: () => ship.drive.adjust(5) },
        !ship.docking?.manual && carrier && ship.canHandFly(carrier) ? { text: 'Manual docking', press: () => {
          ship.dock(carrier, true); board.mesh.visible = false
        } } : null,
      ])
      else column(left, half, [
        { text: ship.external ? 'Cockpit view' : 'Chase view', press: () => inputs.switchView(ship) },
        ship.moored ? { text: 'Station services', press: () => shipPage = 'Ops' } : lock ? null
          : { text: ship.impact || ship.systems.lost ? 'Recover in orbit' : 'Jump to target', on: !!ship.jumpTime, press: () => ship.jump() },
        ship.landed ? walk : lock ? null : { text: ship.drive.active ? 'Drop warp' : 'Manual warp', on: ship.drive.active, press: () => ship.toggleWarp() },
        { text: ship.paused ? 'Resume flight' : 'Pause flight', press: () => ship.paused = !ship.paused },
        ship.drive.active ? null : { text: 'Flight time   ' + ship.rate + '×  ›', press: () => ship.cycleRate() },
        ship.external
          ? { text: 'Inspect hull', on: ship.inspecting, press: () => { if (ship.inspecting) ship.centerView(); else ship.inspecting = true } }
          : { text: 'Instruments', on: ship.instruments, press: () => ship.instruments = !ship.instruments },
        { text: 'Previous target', press: () => ship.select(-1) },
        { text: 'Next target', press: () => ship.select(1) },
        ship.external && !ship.weapons.armed ? null : {
          text: ship.weapons.armed && (ship.external || !ship.chartClose || !ship.controls) ? 'Tactical radar' : 'Star chart',
          on: ship.chart, press: () => { ship.chart = !ship.chart; ship.chartClose = false },
        },
        { text: 'Exit ship', press: () => void app.pilot() },
        { text: headset.mixed ? 'Leave mixed reality' : 'Leave VR', press: () => headset.leave() },
        ship.landed ? lift : gear, ship.landed ? rover : hover,
        ship.jumpTime ? null : shuttle,
      ])
      column(right, half, [
        ...worlds.slice(offset, offset + 12).map((s) => ({
          text: s.body.name, on: ship.target === s, press: () => { if (!ship.jumpTime) ship.target = s },
        })),
        ...(worlds.length > 12 ? [{ text: 'More targets…', press: () => offset += 12 }] : []),
        shipPage !== 'Helm' || ship.finiteFuel || ship.systems.simulation ? null :
          ship.arcadeMode ? ship.manualArcade ? { text: 'Level horizon', press: () => { ship.levelFlight(); board.mesh.visible = false } } : null
          : { text: 'Rotation assist', on: ship.rotationAssist, press: () => ship.rotationAssist = !ship.rotationAssist },
      ])
      return list
    }
    if (page === 'Worlds') {
      const worlds = active()
      const groups = GROUPS.map(({ name, members }) => ({ name, list: worlds.filter(members) })).filter((g) => g.list.length)
      const other = worlds.filter((b) => b.kind === 'moon' && (!b.parent || app.world.get(b.parent).body.kind !== 'planet'))
      if (other.length) groups.push({ name: 'Other moons', list: other })
      // show what belongs to the world in view, until something else is asked for
      const now = app.wide ? null : app.focus
      if (now !== here) {
        confirming = null
        here = now
        open = (now && (groups.find((g) => g.list.some((b) => b.id === now))?.name ?? app.world.get(now).body.parent ?? now)) || groups[0]?.name || ''
        offset = 0
      }
      const systems = worlds.filter((b) => b.kind === 'star' || b.kind === 'planet')
      column(left, half, [
        { text: 'Solar System', on: app.wide && !app.roaming, press: () => void app.overview() },
        ...systems.map((b) => go(b, 0, 0, 0)),
        ...groups.slice(0, 14 - 1 - systems.length).map(({ name }) => ({ text: name, on: open === name, press: () => { open = name; offset = 0 } })),
      ])
      const inside = groups.find((g) => g.name === open)?.list ?? worlds.filter((b) => b.kind === 'moon' && b.parent === open)
      if (offset >= inside.length) offset = 0
      column(right, half, [
        ...inside.slice(offset, offset + 12).map((b) => go(b, 0, 0, 0)),
        inside.length > 12 ? { text: 'More…', press: () => { offset = offset + 12 >= inside.length ? 0 : offset + 12 } } : null,
        groups.length + systems.length > 13 ? { text: 'Other moons', press: () => { open = 'Other moons'; offset = 0 } } : null,
      ])
    } else if (page === 'Discover') {
      gallery = discover.layout(guide(app, preset => { page = 'Experiment'; choose(preset) }, () => {
        clear()
        page = 'Experiment'
        changing = true
        editingMoon = !!app.trial?.eclipse
        host = subject().parent ?? 'sun'
      }))
      list.push(...gallery.buttons)
    } else if (page === 'Experiment' && precision) {
      column(left, half, precision.left())
      column(right, half, precision.right())
    } else if (page === 'Experiment' && scenario) {
      const preset = scenario
      column(left, half, [
        { text: '‹ Experiment', press: clear },
        ...SCENARIOS.slice(offset, offset + scenariosPerPage).map((s) => ({ text: s.name, on: s === preset, press: () => choose(s) })),
        offset ? { text: '‹ Earlier scenarios', press: () => { offset -= scenariosPerPage } } : null,
        offset + scenariosPerPage < SCENARIOS.length ? { text: 'More scenarios ›', press: () => { offset += scenariosPerPage } } : null,
      ])
      const parameters = [YEAR, ...preset.parameters]
      const keep = app.canCompare(values[0]!)
      column(right, half, [
        ...Array(6).fill(null),
        ...parameters.map(({ label, unit, options }, i) => ({
          text: `${label} · ${values[i]}${unit && ' ' + unit}  ›`, press: () => {
            values[i] = options[(options.indexOf(values[i]!) + 1) % options.length]!
            replacing = false
          },
        })),
        { text: 'Reset to defaults', press: () => { values = defaults(preset); replacing = false } },
        { text: keep ? 'Start as a new run' : replacing ? 'Replace all runs?' : 'Start scenario', on: true, press: () => {
          if (app.history && !keep && !replacing) { replacing = true; return }
          clear()
          page = 'Discover'
          discover.openGuide()
          void app.startScenario(preset, values)
        } },
      ])
    } else if (page === 'Experiment') {
      const focus = subject(), draft = app.draft
      const select = (b: Body) => {
        host = app.wide ? 'sun' : app.focus
        radii = 8
        clear()
        void app.aim(b)
      }
      const edit = changing && !draft && app.world.get(focus.id).exists
      const b = edit ? focus : draft
      const starTrack = edit && trackFor(focus)
      const env = b && (edit || app.tool === 'add') && environmentFor(b)
      column(left, half, [
        ...PRESETS.map((preset) => {
          const object = guest(app.world, preset)
          return object && { text: preset.name, on: draft?.name === object.name, press: () => select(object) }
        }),
        app.world.get(focus.id).exists ? { text: `Change ${focus.name}`, on: !!edit, press: () => {
          if (app.aiming) void app.aim(null)
          changing = !edit
          tuning = null
          confirming = null
          host = focus.parent ?? 'sun'
        } } : null,
        app.world.sandbox && !draft ? { text: 'Put everything back', press: () => { clear(); app.restore() } } : null,
        b && (starTrack || env) ? { text: starTrack ? 'Stellar evolution' : 'Atmosphere and water', on: tuning === b.id,
          press: () => { tuning = tuning === b.id ? null : b.id } } : null,
      ])
      if (!edit && !draft) {
        const last = app.impactRetry
        if (last) list.push({ x: right, y: top + 8 * ROW, w: half, text: 'Repeat impact',
          press: () => { precision = impactPanel(app, last.object, clear, afterLaunch, last) } })
        list.push({ x: right, y: top + 5 * ROW, w: half, text: 'Scenarios', press: () => choose(app.scenario?.preset ?? SCENARIOS[0]!) })
        if (app.scenario || app.origin) list.push({ x: right, y: top + 7 * ROW, w: half, text: 'Show guide', press: () => {
          if (!app.guided) app.showStudy()
          page = 'Discover'
          discover.openGuide()
        } })
        const gravity = app.world.sandbox?.gravity ?? 'Newtonian'
        list.push({ x: right, y: top + 6 * ROW, w: half, text: 'Gravity · ' + gravity,
          press: () => app.apply({ kind: 'gravity', model: nextGravity(gravity) }) })
      } else if (starTrack && tuning === focus.id) {
        column(right, half, [null, ...stellarActions(focus, starTrack, (a) => app.apply(a)), { text: '‹ Back', press: () => { tuning = null } }])
      } else if (env && b && tuning === b.id) {
        const cycle = (label: string, key: 'pressure' | 'co2' | 'water', current: number, unit: string, options: number[]) => {
          const next = options.find((x) => x > current * 1.001) ?? 0
          return { text: `${label} · ${+current.toPrecision(3)} ${unit}  ›`, press: () => {
            const environment = adjustEnvironment(b, b, { [key]: next })
            if (edit) app.apply({ kind: 'edit', id: b.id, values: { gm: b.gm, radius: b.radius, environment } })
            else b.environment = environment
          } }
        }
        column(right, half, [null,
          cycle('Dry air', 'pressure', dryPressure(b, env), 'bar', [0.006, 0.1, 0.5, 1, 2, 5, 10, 92]),
          cycle('Dry CO₂', 'co2', env.co2 * 100, '%', [0.042, 0.1, 1, 10, 50, 95, 100]),
          cycle('Total water', 'water', env.water / 1000, 'm', [1, 20, 100, 500, 1000, 2600, 5000]),
          { text: '‹ Back', press: () => { tuning = null } }])
      } else if (b && (edit || app.tool === 'add')) {
        const adjust = (property: 'gm' | 'radius', factor: number) => {
          const value = (b[property] ?? 1) * factor
          const values = { gm: b.gm, radius: b.radius, [property]: value }
          if (isHole(b)) values.radius = horizon(values.gm ?? 0)
          if (values.radius < 0.001 || values.radius > 1e9 || (values.gm ?? 0) > 1.327e14) return
          if (edit) app.apply({ kind: 'edit', id: b.id, values })
          else Object.assign(b, values, { environment: adjustEnvironment(b, values) })
        }
        const hosts = active().filter((o) => o.id !== b.id && o.gm && o.kind !== 'moon' && o.kind !== 'asteroid')
        const around = hosts.find((o) => o.id === host) ?? hosts[0]
        const copy = edit && guest(app.world, b)
        const hole = edit && b.id === 'sun' && collapsedSun(app.world)
        const star = starTemperature(b) != null
        const presets = star ? [1400, 3200, 4500, 5772, 8000, 12000, 30000] : [100, 200, 250, 288, 350, 500, 1000, 1800, 2500]
        const current = Math.round(initialTemperature(b) ?? 0)
        const temperature = presets.find((t) => t > current) ?? presets[0]!
        const changeHeat = () => {
          if (edit) app.apply({ kind: 'edit', id: b.id, values: { gm: b.gm, radius: b.radius, temperature } })
          else b.temperature = temperature
        }
        column(right, half, [
          null,
          { text: 'Double mass', press: () => adjust('gm', 2) },
          { text: 'Halve mass', press: () => adjust('gm', 0.5) },
          !isHole(b) ? { text: 'Double radius', press: () => adjust('radius', 2) } : null,
          !isHole(b) ? { text: 'Halve radius', press: () => adjust('radius', 0.5) } : null,
          ...(!isHole(b) && b.kind !== 'craft' ? [{ text: `Set to ${temperature} K  ›`, press: changeHeat }] : []),
          around ? { text: `Host · ${around.name}  ›`, press: () => { host = hosts[(hosts.indexOf(around) + 1) % hosts.length]!.id } } : null,
          around ? { text: `Distance · ${around.id === 'sun' ? radii / 8 + ' AU' : radii + ' radii'}  ›`, press: () => { radii = radii >= 128 ? 4 : radii * 2 } } : null,
          around ? { text: 'Place in circular orbit', press: () => {
            app.holdSample()
            const distance = Math.max(around.id === 'sun' ? radii / 8 * AU : radii * around.radius, 2 * (around.radius + b.radius))
            const longitude = openLongitude(app.world, around.id, b, distance)
            const { at, velocity } = orbitAround(app.world, around.id, b, distance, longitude, 0)
            if (edit) app.apply({ kind: 'move', id: b.id, at, velocity })
            else app.launch(b.id, at, velocity)
          } } : null,
          app.canAssist ? { text: 'Aim assist', on: app.aimAssist, press: () => { app.aimAssist = !app.aimAssist } } : null,
          ...(app.canAssist && active().some(planetOrRock) ? [{ text: 'Plan impact', press: () => {
            precision = impactPanel(app, b, clear, afterLaunch)
          } }] : []),
          edit ? { text: 'Move by hand', press: () => void app.aim(b, 'move') } : null,
          edit ? { text: 'Push by hand', press: () => void app.aim(b, 'push') } : null,
          ...(edit && b.id !== (app.world.sandbox?.centreId ?? 'sun') ? [{ text: 'Stop orbital motion', press: () => {
            app.holdSample()
            app.apply({ kind: 'push', id: b.id, delta: relativeVelocity(app.world, b).negate() })
          } }] : []),
          ...(!edit && isHole(b) && app.world.get('sun').exists ? [{ text: 'Tear apart the Sun', press: () => app.disruptSun() }] : []),
          ...(app.canSkimEarth ? [{ text: 'Close orbit around Earth', press: () => app.skimEarth() }] : []),
          ...(app.canExplodeStar ? [{ text: 'Nearby supernova', press: () => app.nearbySupernova() }] : []),
          copy ? { text: 'Duplicate', press: () => select(copy) } : null,
          ...(hole ? [{ text: 'Replace with black hole', press: () => { clear(); app.apply({ kind: 'collapse', id: 'sun', object: hole }) } }] : []),
          edit ? { text: confirming === b.id ? `Remove ${b.name}?` : 'Remove', press: () => {
            if (confirming !== b.id) { confirming = b.id; return }
            clear()
            app.apply({ kind: 'remove', id: b.id })
          } } : null,
        ])
      }
    } else if (page === 'Replay') {
      const history = app.history!, show = app.stage.observations.show
      const move = (n: number) => app.seek(history.cursor + n)
      const step = Math.max(1, Math.round(history.last / 10))
      column(left, half, [
        app.impactAction() ?? null,
        { text: 'Restart', press: () => app.seek(history.setup) },
        { text: 'Latest', press: () => app.seek(history.last) },
        { text: 'Back 10%', press: () => move(-step) },
        { text: 'Ahead 10%', press: () => move(step) },
        { text: 'Previous sample', press: () => move(-1) },
        { text: 'Next sample', press: () => move(1) },
        { text: 'Quarter speed', on: app.slow, press: () => app.slow = !app.slow },
        { text: 'Branch here', press: () => { app.branch(); offset = 0 } },
        ...Object.entries(OVERLAYS).map(([name, text]) => {
          const key = name as keyof typeof OVERLAYS
          return { text, on: show[key], press: () => show[key] = !show[key] }
        }),
      ])
      const runs = history.runIds
      const comparisons = [null, 'sky', ...runs.filter((id) => id !== history.run)] as const
      column(right, half, [
        { text: `Run ${history.run} of ${runs.length}${runs.length > 1 ? '  ›' : ''}`, press: () => {
          offset = 0
          app.switchRun(history.run % runs.length + 1)
        } },
        { text: `Compare · ${history.comparisonName}  ›`, on: !!history.comparison, press: () => {
          history.comparison = comparisons[(comparisons.indexOf(history.comparison) + 1) % comparisons.length]!
          app.onChange()
        } },
      ])
      const events = []
      for (let i = history.last; i >= 0; i--) {
        const f = history.frames[i]!
        for (const e of f.events) events.push({ index: i, e, when: elapsed(f.ut - history.start) })
      }
      if (offset >= events.length) offset = 0
      const visible = events.slice(offset, offset + 5)
      visible.forEach(({ index, e, when }, k) => {
        const press = () => app.seek(index, e.focus)
        const watch = e.contact ? () => void app.watchImpact(index) : press
        const on = history.cursor === index
        list.push({ x: right, w: half, y: top + (2 * k + 2) * ROW, text: when, press, on })
        list.push({ x: right, w: half, y: top + (2 * k + 3) * ROW, text: e.contact ? 'Watch · ' + e.text : e.text, press: watch, on })
      })
      if (events.length > 5) list.push({ x: right, w: half, y: top + 12 * ROW, text: 'More events…', press: () => { offset += 5 } })
    } else if (app.encounter) {
      const { roam } = app.stage.rig
      const { actions } = guide(app)!
      column(left, half, [
        follow, record, { text: headset.mixed ? 'Leave mixed reality' : 'Leave VR', press: () => headset.leave() },
        ...[.5, 1, 2].map(speed => roam && { text: `Fly at ${speed}×`, on: roam.speed === speed, press: () => roam.speed = speed }),
        roam && { text: 'Face target', press: () => app.stage.rig.faceCentre() },
        { text: 'Show guide', press: () => { page = 'Discover'; discover.openGuide() } },
        ...actions.slice(14),
      ])
      column(right, half, actions.slice(0, 14))
    } else {
      const { show, scale, planets } = app.stage, { focus } = app, under = LOOKS[focus]?.surface
      const toggle = (text: string, key: keyof typeof show) => ({ text, on: show[key], press: () => (show[key] = !show[key]) })
      column(left, half, [
        toggle('Orbits', 'orbits'), toggle('Names', 'names'), toggle('Asteroids', 'asteroids'), headset.mixed ? null : toggle('Constellations', 'constellations'), toggle('Earth’s clouds', 'clouds'), null,
        { text: 'Sizes as a model', on: scale.realism < 0.02, press: () => app.morphTo(0) },
        { text: 'Real sizes', on: scale.realism > 0.98, press: () => app.morphTo(1) }, null, record, check,
        { text: headset.mixed ? 'Leave mixed reality' : 'Leave VR', press: () => headset.leave() },
      ])
      column(right, half, [
        { text: 'Tour', on: app.touring, press: () => app.tour(!app.touring) },
        { text: app.roaming ? 'Exit free roam' : 'Free roam', on: app.roaming, press: () => void app.toggleRoam() },
        { text: 'Pilot ship', press: () => { clear(); shipPage = 'Flight'; void app.pilot() } },
        !app.wide && !app.stage.panorama && INSIDES[focus] && !app.world.get(focus).body.stellar ? { text: 'Look inside', on: app.opened, press: () => app.lookInside(!app.opened) } : null,
        !app.wide && under && planets.has(focus) && !app.opened ? { text: under.label, on: app.unveiled, press: () => app.unveil(!app.unveiled) } : null,
        app.world.sandbox ? { text: 'Back to the real courses', press: () => app.restore() } : null,
        app.world.climb && !app.moment ? { text: 'Guide to The Climb', press: () => { app.showClimb(); page = 'Discover'; discover.openGuide() } } : null,
        app.world.climb && !app.moment ? { text: 'Leave The Climb', press: () => app.restore() } : null,
        follow,
        ...[0.5, 1, 2].map((speed) => {
          const roam = app.stage.rig.roam
          return roam && { text: `Fly at ${speed}×`, on: roam.speed === speed, press: () => (roam.speed = speed) }
        }),
      ])
    }
    const quarter = (WIDTH - 2 * PAD) / 4, y = HEIGHT - ROW - 14
    if (app.aiming) {
      if (app.tool === 'add' && !precision) list.push({ x: left, y, w: half, text: 'Throw for me', press: () => app.toss() })
      list.push({ x: right, y, w: half, text: app.tool === 'add' ? 'Cancel throw' : 'Cancel', press: () => void app.aim(null) })
      return list
    }
    const visit = app.encounter?.clock
    const keys: [string, () => void][] = [['Slower', () => app.shift(-1)], [(visit ?? clock).paused ? 'Play' : 'Pause', () => app.pause()], ['Faster', () => app.shift(1)], visit ? ['Reverse', () => { visit.rate *= -1; visit.play() }] : ['Now', () => app.backToNow()]]
    keys.forEach(([text, press], i) => list.push({ x: PAD + i * quarter, y, w: quarter, text, press }))
    return list
  }

  function draw() {
    buttons = lay()
    const object = !app.ship && page === 'Experiment' ? (app.draft ?? (changing ? subject() : null)) : null
    const mass = object && massLabel(object.gm ?? 0)
    const climate = object && tuning === object.id ? climateReadings(object) : []
    const site = app.ship?.planner, map = app.ship?.atlas, keys = map && searching ? starSearch(map) : ops?.input
    const location = site ? Math.abs(site.latitude).toFixed(4) + (site.latitude < 0 ? '° S' : '° N')
      + '     ' + Math.abs(site.longitude).toFixed(4) + (site.longitude < 0 ? '° W' : '° E') : ''
    const systems = app.ship && !app.ship.walker && !app.ship.interior && !site && shipPage === 'Systems' ? telemetry(app.ship) : null
    const launch = shipPage === 'Helm' && app.ship?.arcade.active && !app.ship.mothership ? app.ship.launchBlock : ''
    if (tour.running) return board.write('tour ' + tour.phase + tour.index, () => {
      const { stop, stops, index, phase } = tour
      board.line(stop ? `Headset tour   ${index + 1} of ${stops.length}` : 'Headset tour', PAD + 22, 52, 40, EMBER)
      board.line(stop?.name ?? 'That was the last one', PAD + 22, 128, 52, INK, WIDTH - 2 * PAD)
      board.paragraph(phase === 'asking' ? 'How was it? Pick what fits best.' : phase === 'done' ? 'Your report is ready on the page.' : 'Close this menu and look around slowly. It starts measuring again.', PAD + 22, 176, 36, SOFT, WIDTH - 2 * PAD - 44)
      for (const { text, x, y, on } of buttons) board.line(text, x + 22, y + ROW / 2, 44, on ? EMBER : INK)
      board.ground()
    })
    const field = app.ship?.interior?.field
    const walker = app.ship?.walker
    const report = walker?.dive?.report(headset.orientation) || walker?.rift?.report(headset.orientation) || walker?.note || walker?.gallery?.status || walker?.action || ''
    const helpY = () => Math.max(...buttons.map(b => b.y)) + ROW + 12
    const room = ops ? ops.title + ops.readout + ops.tip + ops.stats?.join() + ops.input?.value : app.ship?.interior?.location ?? (shipPage === 'Saves' && app.ship ? saves.current.time + saves.note : launch)
    const lock = app.ship?.interior?.location === 'Airlock' ? airlockStatus(app.ship.interior) : ''
    board.write((map ? map.selected + map.query + jumpHold(app, map) : '') + (precision?.key() ?? '') + (gallery?.key ?? '') + room + lock + report + (field ? field.title + field.readout + field.tip : '') + location + (site?.status ?? '') + (app.ship?.lab.message ?? '') + (systems ? systems.join() + app.ship!.systems.status : '') + (app.ship?.reference.body.id ?? '') + (app.ship?.target.body.id ?? '') + (app.ship?.autopilot?.phase ?? '') + mass + '\n' + climate.join('\n') + '\n' + buttons.map((b) => `${b.x} ${b.y} ${b.text} ${b.on} ${b.disabled} ${b.hint ?? ''} ${b.card ? b.card.caption + b.card.image.complete : ''}`).join('\n'), (ink) => {
      if (app.ship?.planning) {
        ink.fillStyle = '#071523'
        ink.fillRect(0, 0, WIDTH, HEIGHT)
      }
      ink.fillStyle = 'rgb(245 242 238 / 0.16)'
      for (const y of [14 + ROW + 5, HEIGHT - FOOT]) ink.fillRect(PAD, y, WIDTH - 2 * PAD, 2)
      gallery?.draw()
      for (const { x, y, w, text, on, hint, card, disabled } of buttons) {
        const middle = y + (card ? ROW : ROW / 2)
        if (keys && y >= 100 + 2 * ROW) {
          ink.fillStyle = '#193348'
          ink.fillRect(x + 4, y + 4, w - 8, ROW - 8)
          ink.textAlign = 'center'
          board.line(text, x + w / 2, middle, 38, INK, w - 20)
          ink.textAlign = 'left'
          continue
        }
        if (on) {
          ink.fillStyle = EMBER
          ink.fillRect(x, y + 16, 6, (card ? 2 * ROW : ROW) - 32)
        }
        if (card) {
          if (card.image.complete && card.image.naturalWidth) ink.drawImage(card.image, x + 20, middle - 54, 192, 108)
          board.line(text, x + 236, middle - 23, 39, on ? EMBER : INK, w - 252)
          board.line(card.caption, x + 236, middle + 25, 32, SOFT, w - 252)
          continue
        }
        if (hint) board.line(hint, x + 296, middle, 34, SOFT, w - 308)
        board.line(text, x + 22, middle, 40, on ? EMBER : disabled ? '#8c939b' : INK, w - 34)
      }
      climate.forEach(([label, value], i) => {
        const y = 100 + (6.25 + i * 0.9) * ROW
        board.line(label, WIDTH / 2 + 22, y, 34, SOFT, 200)
        board.line(value, WIDTH / 2 + 236, y, 34, INK, 200)
      })
      if (app.ship) {
        if (app.ship.planning) {
          board.line('Plan a burn   /   ' + app.ship.reference.body.name, PAD + 22, 52, 40, EMBER)
          board.paragraph('Prograde adds speed along the orbit, radial pushes out and normal tilts the orbit. Use minus to reverse direction. The preview assumes an instant burn and one gravity source. In flight, thrust takes time and other bodies pull too.', PAD + 22, 100 + 8.5 * ROW, 35, SOFT, 883)
          return board.ground()
        }
        if (app.ship.interior) {
          if (field) {
            board.line(field.title, PAD + 22, 52, 40, EMBER)
            board.paragraph(field.readout, PAD + 22, 100 + 9.1 * ROW, 35, INK, 885)
            board.paragraph(field.tip, PAD + 22, 100 + 10.5 * ROW, 33, SOFT, 885)
            return board.ground()
          }
          board.line('Asteria    /    ' + room, PAD + 22, 52, 40, EMBER)
          const v = app.ship.interior
          if (lock) board.paragraph(lock, PAD + 22, 100 + 10 * ROW, 40, INK)
          const tip = v.eva ? app.ship.paused ? 'Resume flight to continue your spacewalk.' : 'Use Mag boots near the plating. Grip a rail and pull. B or Y brings you home.' :
            v.station.linked ? 'Cycle out connects to the station without venting. Step back inside and cycle in before returning to the helm.' :
            lock ? 'Cycle out opens the hatch. Cancel cycle reverses it while the doors are moving or pressure changes.' :
            v.inLift ? 'Choose a deck and turn around when the doors open.' :
            v.location === 'Shuttle bay' ? 'Walk around the rails to inspect Kestrel or use the control panel to your left.' :
            v.controls ? 'Simulation enables heat, damage and power limits. Switching modes restores reserves.' : 'Follow the blue floor lights through the aft doors to the lift.'
          if (v.eva) board.paragraph(tip, PAD + 22, 100 + 9.5 * ROW, 35, SOFT, 885)
          else board.paragraph(tip, WIDTH / 2 + 22, 100 + 6 * ROW, 35, SOFT, 413)
          return board.ground()
        }
        if (map) {
          board.line('Star map   /   ' + map.stars.name(map.selected), PAD + 22, 52, 40, EMBER, WIDTH - 2 * PAD - 44)
          if (keys) {
            board.line(keys.value ? keys.value + '│' : keys.placeholder, PAD + 22, 100 + 1.5 * ROW, 41, keys.value ? EMBER : SOFT, 880)
            return board.ground()
          }
          starFacts(map).forEach(([key, value], i) => {
            board.line(key, WIDTH / 2 + 22, 100 + (4.45 + i * 0.62) * ROW, 34, SOFT, 190)
            board.line(value, WIDTH / 2 + 215, 100 + (4.45 + i * 0.62) * ROW, 34, INK, 220)
          })
          const end = board.paragraph(map.stars.about(map.selected), PAD + 22, 100 + 8.7 * ROW, 35, INK, 885)
          const worlds = map.selected === SUN ? [] : worldsKnown(map)
          if (worlds.length) board.paragraph(worlds.map(({ name, text }) => name + ', ' + text.toLowerCase()).join('. ') + '.', PAD + 22, end + 8, 33, SOFT, 885)
          board.line(jumpHold(app, map) || ([...renderer.xr.getSession()?.inputSources ?? []].some((s) => s.hand) ? 'Close map puts it away' : 'B or Y closes the map'), PAD + 22, HEIGHT - ROW - 14, 36, SOFT, WIDTH - 2 * PAD - 38)
          return board.ground()
        }
        if (site) {
          board.line('Landing site   /   ' + site.host.body.name, PAD + 22, 52, 40, EMBER)
          board.line(site.noMatch ? 'No level ground within 25 km' : location, PAD + 22, HEIGHT - ROW - 14, 36, SOFT)
          board.paragraph(site.hazard === 'Occupied site' ? 'Occupied site. Find level ground nearby to leave room for the ship.'
            : 'Choose a point on the globe. Turn with the grip or right stick. Guide me marks the approach for manual flight. B or Y cancels.', PAD + 22, helpY(), 35, SOFT, 885)
          return board.ground()
        }
        if (app.ship.walker) {
          const { map } = app.ship.walker
          board.line((map ? 'Map · ' : app.ship.walker.sub?.submerged ? 'Submarine · ' : 'Surface · ') + app.ship.reference.body.name, PAD + 22, 52, 40, EMBER)
          if (map) {
            board.paragraph('Pick a point on the map to check its elevation and save a waypoint. Choose a marker to follow it.', PAD + 22, helpY(), 34, SOFT, 885)
            board.line('Flight on hold', PAD + 22, HEIGHT - ROW - 14, 36, SOFT)
            return board.ground()
          }
          if (report || kit) {
            board.paragraph(kit ? 'Scan terrain by drone, leave a station or drill a core. Collect it within 4 m and take it to Science lab.' : report, PAD + 22, helpY(), 32, SOFT, WIDTH - 2 * PAD - 44)
            return board.ground()
          }
          board.paragraph(app.ship.driving ? 'Click the left stick for headlights and the right for the chase camera.' : 'Click the left stick for light and the right to jump. Right trigger toggles binoculars with the menu hidden.', PAD + 22, helpY(), 34, SOFT, 885)
        }
        if (ops) {
          if (ops.input) {
            const { value, placeholder, limit } = ops.input
            board.line(value ? value + '│' : placeholder, PAD + 22, 100 + 1.5 * ROW, 41, value ? EMBER : SOFT, 710)
            board.line(value.length + ' / ' + limit, WIDTH - 186, 100 + 1.5 * ROW, 33, SOFT)
          }
          if (ops.pulses) {
            ink.save()
            ink.translate(PAD + 22, 100 + 5.2 * ROW)
            ink.scale(1.62, 1.62)
            drawPulses(ink, ops.pulses)
            ink.restore()
          }
          if (ops.dial) {
            ink.save()
            ink.translate(PAD + 22, 100 + 6.05 * ROW)
            // The right column also carries the adventure list.
            ink.scale(.84, .84)
            drawReceiver(ink, ops.dial)
            ink.restore()
          }
          const below = ops.actions.length + 1.1
          if (ops.plot) {
            ink.save()
            ink.translate(WIDTH / 2 + 8, 100 + below * ROW)
            ink.scale(.84, .84)
            drawPlot(ink, ops.plot)
            ink.restore()
          }
          // Fit the scan report between the last control and the fixed title on row nine.
          const last = Math.max(3, ops.entries.length, ops.actions.length, ops.plot ? below + 133 / ROW - .6 : 0) + .5
          const spacing = Math.min(1, (9 - last) / (Math.ceil((ops.stats?.length ?? 0) / 2) + 1))
          ops.stats?.forEach(([key, value], i) => {
            const x = PAD + 22 + (i % 2) * (WIDTH / 2 - PAD), y = 100 + (last + (1 + Math.floor(i / 2)) * spacing) * ROW
            board.line(key, x, y, 34, SOFT, 178)
            board.line(value, x + 191, y, 36, INK, 236)
          })
          // A ninth button reaches down beside them.
          const room = ops.actions.length > 8 ? WIDTH / 2 - PAD - 40 : 864
          board.line(ops.title, PAD + 22, 100 + (ops.actions.length > 7 ? 9.35 : 9) * ROW, 41, EMBER, room)
          board.line(ops.readout, PAD + 22, 100 + 10 * ROW, 38, INK, room)
          board.paragraph(ops.tip, PAD + 22, 100 + 10.8 * ROW, 35, SOFT, 875)
          return board.ground()
        }
        if (shipPage === 'Saves' && !app.ship.walker) {
          board.line(saves.current.time, PAD + 22, 100 + 4 * ROW, 37, INK)
          board.paragraph(saves.note, PAD + 22, 100 + 5.2 * ROW, 36, SOFT, 875)
          return board.ground()
        }
        if (shipPage === 'Seat' && !app.ship.walker) {
          const x = WIDTH / 2 + 22, { settings, saved } = app.stage.vessel!.inputs
          board.line('Flight lessons', x, 100 + ROW / 2, 36, EMBER)
          board.paragraph((settings.swapSticks ? 'Right stick moves. Left steers.' : 'Left stick moves. Right steers.') +
            ' Lessons use your current flight.' + (saved ? '' : ' Settings last for this visit.'), x, 100 + ROW * 10.5, 34, SOFT, 415)
        }
        if (systems) {
          const spacing = Math.min(ROW, (HEIGHT - FOOT - 100) / systems.length)
          systems.forEach(([key, value], i) => {
            const y = 100 + (i + 0.5) * spacing
            board.line(key, WIDTH / 2 + 20, y, 34, SOFT, 200)
            board.line(value, WIDTH / 2 + 230, y, 34, INK, 225)
          })
          const hint = routes === 'wormhole' ? wormholeHint(app.ship) : routes ? passHint(app.ship) : systemHint(app.ship)
          const below = buttons.at(-1)!.y + ROW + 4
          if (below + 80 <= HEIGHT - FOOT) board.paragraph(hint, PAD + 22, below, 32, SOFT, 410)
        }
        const note = app.ship.preparing ? 'Surveying terrain · ' + app.ship.preparing.route.title
          : app.ship.walker ? 'On foot' : systems ? app.ship.systems.status : app.ship.burn ? burnStatus(app.ship.burn)
          : app.ship.docking ? app.ship.docking.phase + ' · ' + app.ship.docking.target.name + ' · ' + distance(app.ship.docking.target.range(app.ship)) : app.ship.lab.message ||
          (shipPage === 'Lab' ? 'Fire at target · Encounters start fresh' : shipPage === 'Helm' ? app.ship.finiteFuel || app.ship.systems.simulation
            ? 'Orbital · Turn off fuel limits and simulation for Arcade' : launch ? 'Kestrel · ' + launch : 'Frame · ' + app.ship.reference.body.name
          : app.ship.autopilot ? app.ship.autopilot.phase + ' · ' + app.ship.autopilot.goal.body.name : 'Target · ' + app.ship.target.body.name)
        board.line(note, PAD + 22, HEIGHT - ROW - 14, 36, SOFT, WIDTH - 2 * PAD - 38)
      } else if (precision) precision.draw(board)
      else if (scenario) {
        const x = WIDTH / 2 + 22, room = WIDTH / 2 - 2 * PAD
        board.paragraph(scenario.description, x, 114, 35, INK, room)
        board.line('Try ' + GEARS[scenario.gear]!.name.toLowerCase(), x, 100 + ROW * 5.4, 36, EMBER, room)
      } else if (mass) board.line(mass, WIDTH / 2 + 22, 100 + ROW / 2, 38, SOFT, WIDTH / 2 - 2 * PAD)
      else if (page === 'Experiment') {
        const x = WIDTH / 2 + 22
        board.paragraph('Choose an object to throw or put in orbit. To change an existing world, visit it first.', x, 114, 38, SOFT, WIDTH / 2 - 2 * PAD)
      }
      board.ground()
    })
  }

  const at = new Vector3(), way = new Vector3(), turn = new Quaternion()
  let piloting = false, asked = false
  let lastMoment = app.moment
  let lastEncounter: typeof app.encounter
  let note = '', until = 0
  return {
    notify(message: string) {
      note = message
      until = performance.now() + 6000
    },
    mesh: board.mesh,
    height: HEIGHT,
    buttons: () => buttons,
    get open() {
      return board.mesh.visible
    },
    show(on: boolean) {
      if (on && app.ship?.walker) app.ship.walker.magnification = 1
      if (on && !board.mesh.visible) ticks = 0
      board.mesh.visible = on
    },
    /** Where a ray meets it, metres along, and what is there to press. */
    hit(from: Vector3, ahead: Vector3, source?: XRInputSource): { range: number; button: Button | null } | null {
      const m = board.mesh
      if (!m.visible || source && source === mount.holder) return null
      turn.copy(m.quaternion).invert()
      at.copy(from).sub(m.position).applyQuaternion(turn)
      way.copy(ahead).applyQuaternion(turn)
      if (at.z <= 0 || way.z >= 0) return null
      const range = -at.z / way.z
      at.addScaledVector(way, range)
      const pixels = WIDTH / (WIDE * m.scale.x)
      const x = WIDTH / 2 + at.x * pixels, y = HEIGHT / 2 - at.y * pixels
      if (x < 0 || y < 0 || x > WIDTH || y > HEIGHT) return null
      return { range, button: buttons.find((b) => !b.disabled && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + height(b)) ?? null }
    },
    /** Light up what is being pointed at. */
    mark(b: Button | null) {
      glow.visible = !!b
      if (!b) return
      const s = WIDE / WIDTH
      glow.scale.set(b.w * s, height(b) * s, 1)
      glow.position.set((b.x + b.w / 2 - WIDTH / 2) * s, (HEIGHT / 2 - b.y - height(b) / 2) * s, 0.0005)
    },
    press(b: Button, hand?: 'left' | 'right') {
      b.press(hand)
      draw()
    },
    tick(dt: number, casting: boolean) {
      const held = !!mount.holder, planning = !!app.ship?.planning
      // Park the menu during a throw so either hand can reach Cancel.
      if (board.mesh.visible && mount.enabled && !planning && !casting && headset.visible && !headset.aligning)
        mount.follow(headset.hands, headset.face, dt)
      else mount.holder = undefined
      const asking = tour.phase === 'asking' || tour.phase === 'done'
      if (!mount.holder) forward(planning, held || asked && !asking)
      asked = asking
      if (asked) {
        // Nobody should have to look for the questions.
        mount.holder = undefined
        board.mesh.position.set(0, -0.06, -0.85)
        board.mesh.rotation.set(-0.06, 0, 0)
        board.mesh.scale.setScalar(1)
      }
      if (!board.mesh.visible || (piloting === !!app.ship && lastEncounter === app.encounter && lastMoment === app.moment && ticks++ % 8)) return
      if (app.encounter && lastEncounter !== app.encounter) {
        page = 'Discover'
        discover.openGuide()
      }
      lastEncounter = app.encounter
      lastMoment = app.moment
      piloting = !!app.ship
      draw()
      const { name } = GEARS[Math.abs(clock.gear)]!
      const speed = app.findingEvent ? 'seeking event' : clock.travelling ? 'travelling' : clock.paused ? 'paused' : clock.gear < 0 ? `${name}, backwards` : name.toLowerCase()
      const dateText = page === 'Replay' && app.history ? elapsed(clock.ut - app.history.start) : day(utToDate(clock.ut))
      const when = performance.now() < until ? note : app.encounter ? app.encounter.clock.status : app.ship ? app.ship.paused ? 'Paused' : app.ship.missions.light.active && app.ship.contact === app.ship.missions.light.port ? app.ship.missions.light.status : app.ship.walker ? distance(app.ship.walker.distance) + ' from ' + app.ship.name
        : app.ship.surveying || app.ship.planning ? 'Flight on hold' : app.ship.landed ? 'Landed on ' + app.ship.reference.body.name : app.ship.systems.offline ? 'Drives offline' : app.ship.drive.active ? 'Warp   ' + warpSpeed(app.ship.drive.speed)
        : 'Flight   ' + app.ship.rate + '×  ·  ' + braking(app.ship) : `${dateText}, ${speed}${app.slow ? ' · ¼×' : ''}`
      const how = `${headset.rate} fps, ${Math.round(headset.share * 100)}%, ${Math.round(headset.work)} ms`
      date.write(when + how + headset.recorder.active, () => {
        const recording = headset.recorder.active
        if (recording) date.line('● REC', PAD + 22, ROW / 2, 30, EMBER, 110)
        date.line(when, PAD + (recording ? 146 : 22), ROW / 2, 36, SOFT, WIDTH - (recording ? 504 : 380))
        date.line(how, WIDTH - PAD - 270, ROW / 2, 30, SOFT, 270)
      })
    },
  }
}

export function startTour(app: App, tour: HeadsetTour) {
  if (app.busy) app.notice(app.busy)
  else tour.start()
}

export type Panel = ReturnType<typeof panel>
export type { Button }
