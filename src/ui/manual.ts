import type { App } from '../app.ts'
import { FINGERS, h, mark } from './dom.ts'
import { arcadeAxes, axes, axisKeys, type Axis } from './flight-controls.ts'
import { lessons } from './flight-guide.ts'
import { flightKey } from './input.ts'

/** One reference for both the pilot's chosen keys and the instructions shown in flight. */
export function flightManual(app: App, closePanels: () => void) {
  const vessel = () => app.stage.vessel!
  const help = h('div', { class: 'sheet flight-help', attr: { id: 'flight-help', popover: 'auto', role: 'dialog', 'aria-label': 'Flight controls' } })
  // Return keyboard control to the ship so Space can't reopen the menu.
  const resume = () => help.parentElement?.focus()
  const close = () => { help.hidePopover(); resume() }
  const button = (text: string, click: () => void) => h('button', { on: { click } }, text)
  const dismiss = button('×', close)
  dismiss.setAttribute('aria-label', 'Close controls')
  const intro = h('p', { class: 'flight-hint' })
  const title = h('strong'), text = h('span'), progress = h('i', { attr: { 'aria-hidden': 'true' } })
  const skip = button('Skip', () => { vessel().guide.skip(); resume() })
  const stop = button('End', () => { vessel().guide.stop(); resume() })
  skip.setAttribute('aria-label', 'Skip step')
  stop.setAttribute('aria-label', 'End lesson')
  const strip = h('div', { class: 'flight-lesson', hidden: true },
    h('div', { attr: { role: 'status', 'aria-atomic': 'true' } }, h('div', {}, title, progress), text), skip, stop)

  const current = button('End lesson', () => { vessel().guide.stop(); close() })
  const learn = h('div', { class: 'flight-lessons' },
    ...lessons.map(l => h('button', { on: { click: () => { vessel().guide.start(l.title, app.ship!); close() } } },
      h('strong', {}, l.title), h('span', {}, l.detail), h('span', {}, 'Start'))),
    current, h('p', {}, 'Practice in your current flight. Each prompt advances as you fly. Ending a lesson leaves the ship on its current course.'))

  const change = (key: 'tips' | 'inverted' | 'vibration') => {
    const { inputs } = vessel()
    inputs.adjust({ [key]: !inputs.settings[key] })
    refresh()
  }
  const toggle = (label: string, key: 'tips' | 'inverted' | 'vibration') =>
    h('button', { attr: { 'aria-label': label }, on: { click: () => change(key) } }, label)
  const tips = toggle('Flight tips', 'tips'), invert = toggle('Invert pitch', 'inverted')
  const rumble = toggle('Vibration', 'vibration')
  const speed = h('input', { type: 'range', min: '25', max: '200', step: '25', attr: { 'aria-label': 'Turn speed' } })
  const rate = h('span', { attr: { 'aria-hidden': 'true' } })
  speed.oninput = () => {
    if (!app.ship) return
    app.ship.sensitivity = speed.valueAsNumber / 100
    vessel().inputs.adjust({ sensitivity: app.ship.sensitivity })
    refresh()
  }
  const settings = h('div', { class: 'flight-settings' },
    h('label', {}, 'Turn speed', rate, speed), invert, rumble, tips,
    h('p', {}, 'Pitch inversion applies to mouse and stick steering. Flight tips appear briefly when the ship changes modes.'))
  const status = h('p', { attr: { role: 'status' } })
  const persistence = h('p', {}, 'Storage unavailable. Settings apply to this visit only.')
  let capture: Axis | null = null
  let arcade = false, locked = false
  const bindings = axisKeys.map(axis => {
    const b = button('', () => {
      capture = capture === axis ? null : axis
      status.textContent = capture ? 'Press a key for ' + (arcade ? arcadeAxes : axes)[axis].toLowerCase() + '. Esc cancels.' : ''
      refresh()
    })
    return b
  })
  const reset = button('Restore default keys', () => {
    capture = null
    vessel().inputs.resetKeys()
    status.textContent = 'Default flight keys restored.'
    refresh()
  })
  const remap = h('div', {}, h('p', {}, 'Select an action, then press a key. A shared key swaps the two actions.'),
    h('div', { class: 'flight-bindings' }, ...bindings), status, reset)
  const reference = h('dl')
  const about = h('div', {}, reference,
    h('p', {}, 'Amber marks the target. Cyan shows the direction of travel. The pink cross points opposite your motion.'),
    h('p', {}, 'On foot, walk with W A S D, run with Shift, jump with Space and use F for the lamp.'),
    h('p', {}, 'Ops → Events receives local calls. Follow the green diamond, defer the call or ignore it. Choose Off for uninterrupted flight.'),
    h('p', {}, 'Choose The Visitor in Ops → Signal to try a tethered expedition. Match the spin, head out through the airlock and use the anchor within two metres of the rock.'),
    h('p', {}, 'On foot, open Field kit for a scout or a core drill. Collect a sample, board Asteria and open Ops → Science → Science lab. In orbit, deploy instruments from Orbital kit. Review your readings in Journal.'),
    h('p', {}, 'Start a field trip in Ops → Science. Press Enter to inspect a find or go inside. B or Esc returns outside, then boards the ship.'),
    h('p', {}, 'Ops → Science → Saturn & Titan opens a ring passage and a lake expedition. Brake before a spacewalk. On Titan drive off the shore, use Enter to sample, Space to dive or surface, and Q and E to change depth.'),
    h('p', {}, 'Start Beneath Europa in Ops → Signal. Use Enter to work the drill or send a sonar pulse. Space selects the second action, Q dives and E rises. Return through the shaft to keep the recording.'),
    h('p', {}, 'After landing, use G to deploy Lynx and G again to enter. Drive with W A S D. Shift increases speed, Space brakes, V changes view and R sets the rover upright. Stop before pressing G to step out.'),
    h('p', {}, 'Flight starts in real time. Your original timeline resumes when you leave.'))
  const pages = [learn, settings, remap, about]
  const tabs = ['Lessons', 'Steering', 'Keys', 'Reference'].map((name, i) => button(name, () => open(i)))
  function open(i: number) {
    capture = null
    status.textContent = ''
    pages.forEach((page, j) => { page.hidden = i !== j; mark(tabs[j]!, i === j) })
    help.scrollTop = 0
    refresh()
  }
  help.append(h('header', {}, h('strong', {}, 'Flight controls'), dismiss), h('nav', {}, ...tabs), ...pages, persistence)
  help.addEventListener('beforetoggle', e => {
    capture = null
    if (e.newState !== 'open') return
    closePanels()
    open(0)
  })
  window.addEventListener('keydown', e => {
    if (!capture || !help.matches(':popover-open') || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key !== 'Tab') e.preventDefault()
    if (e.repeat) return
    const cancel = e.key === 'Escape' || e.key === 'Tab'
    status.textContent = cancel ? '' : vessel().inputs.bind(capture, flightKey(e), arcade)
    capture = null
    refresh()
  }, true)

  function refresh() {
    const { inputs, guide } = vessel(), { settings } = inputs
    arcade = !!app.ship?.manualArcade
    locked = !!document.pointerLockElement
    const key = (k: Axis) => inputs.label(k)
    const keys = (...list: Axis[]) => list.map(key).join(' ')
    current.hidden = !guide.lesson
    persistence.hidden = inputs.saved
    invert.setAttribute('aria-pressed', String(settings.inverted))
    tips.setAttribute('aria-pressed', String(settings.tips))
    rumble.setAttribute('aria-pressed', String(settings.vibration))
    speed.valueAsNumber = Math.round(app.ship!.sensitivity * 100)
    rate.textContent = speed.value + '%'
    speed.setAttribute('aria-valuetext', rate.textContent)
    if (!remap.hidden) axisKeys.forEach((axis, i) => {
      const b = bindings[i]!
      b.setAttribute('aria-description', 'Current key ' + key(axis))
      const label = (arcade ? arcadeAxes : axes)[axis]
      b.setAttribute('aria-label', 'Change key for ' + label.toLowerCase())
      b.replaceChildren(label, h('kbd', {}, capture === axis ? '…' : key(axis)))
      mark(b, capture === axis)
    })
    intro.textContent = FINGERS ? 'Drag to steer   ·   Hold Thrust to accelerate   ·   Ops → Combat'
      : arcade ? (locked ? 'Esc releases mouse' : 'Click sky to steer') + '   ·   ' + keys('w', 'a', 's', 'd') + ' move   ·   ' +
        key(' ') + ' boost   ·   ' + key('x') + ' brake   ·   ' + key('z') + ' face target   ·   ' + app.ship!.arcade.speed + '×   ·   Ops → Combat'
      : keys('w', 'a', 's', 'd') + ' to thrust   ·   Drag to steer   ·   ' + key('shift') + ' to boost   ·   ' + key(' ') + ' to brake   ·   Controls for lessons'
    if (!about.hidden) reference.replaceChildren(...[
      [keys('w', 's'), 'Forward / reverse'], [keys('a', 'd'), 'Strafe'], [keys('q', 'e'), 'Descend / rise'],
      [keys('arrowup', 'arrowdown'), 'Pitch'], [keys('arrowleft', 'arrowright'), 'Turn'],
      ...(arcade ? [
        ['Mouse', 'Click sky to steer, Esc releases. Drag also works in the cockpit.'],
        [key(' '), 'Tap to dodge, hold to boost'], [key('shift'), 'Dodge or boost with a movement key'],
        [key('x'), 'Brake · also right mouse while captured'],
        [key('z'), 'Face target · also Tab while captured'], ['R', 'Level the ship with the local horizon'],
        ['− =', 'Adaptive speed · also cockpit scroll'],
        ['Gamepad', 'Left stick moves, right turns, triggers lower / raise, A boosts, B brakes, LB faces target.'],
        ['Gamepad', 'X cycles weapons and the ship lance, RB fires, Y toggles drones, D-pad up toggles fighters.'],
        ['D-pad', 'Left locks or releases a target, right selects the next, down toggles tracking assist.'],
        ['Helm', 'Switch to Orbital for free coasting and roll. Warp, hover and manual docking use orbital controls.'],
      ] : [
        [keys('z', 'x'), 'Roll'], [key('shift'), 'Boost while thrusting'], [key(' '), 'Cut warp and brake'], ['− +', 'Engine power'],
        ['Drag', 'Steer or orbit the chase camera'], ['Shift + drag', 'Look around the bridge'], ['R', 'Rotation assist'],
      ]),
      ['Ops', 'Combat → Custom battle sets the location, opponents and start. Edit waves to mix drones and fighters or save the setup in Presets. Custom steering keys take priority over weapon shortcuts.'],
      ['1 2 3', 'Laser, railgun, missiles'],
      ['\x60', 'Fire or stop the ship lance at your navigation target. It breaks a whole world. The key is left of 1.'],
      [inputs.fireKey.toUpperCase(), arcade ? 'Hold to fire, or use left mouse while steering is captured.' : 'Hold to fire along the bow.'],
      ['4', 'Start, end or retry the drone drill. Strafe to dodge return fire.'],
      ['5', 'Start, end or retry fighter combat. In Ops → Combat, choose 1–3 fighters or jump into an asteroid ambush at Vesta.'],
      ['6 / 7', 'Lock or release an enemy / select the next one. Aim the railgun at the cyan diamond.'],
      ...(arcade ? [['8', 'Tracking assist follows near the bow. Steer to take over.']] : []),
      ['9', 'Start, end or retry survival. During a multi-wave custom battle or Vesta · 3 waves, use 9 or gamepad View to end or retry that run.'],
      ['B', 'In Tactical battles, balance the four shields. The command recharges in six seconds.'],
      ['0', 'Safe weapons and end training'],
      ['Scroll', 'Zoom in chase view'], ['C', 'Center view'], ['M', 'Star chart or tactical radar while armed'], ['N', 'Navigation instruments'], ['I', 'Inertial dampeners'],
      ['K', 'Hold position'], ['O', 'Stabilize orbit'], ['[ ]', 'Change target'], ['F', 'Warp · ' + keys('w', 's') + ' for speed'],
      ['G', 'Jump into orbit or recover'], ['V', 'Cockpit / chase'], ['T', 'Flight time · 1× / 10× / 100×'],
      ['P', 'Pause flight'], ['Esc', 'Exit ship'], ['Enter', 'Leave seat / return to helm'], ['H', 'Headlights'],
      ['Ops → Signal', 'Sweep the dish and record bearings from two listening points. Use the Evidence log to review your investigation.'],
      ['Airlock', 'Take the aft lift, choose Cycle out and walk through the open hatch. Cycle in to stay aboard.'],
      ['The Last Light', 'Choose Ops → Signal → The Last Light in Asteria. The timer follows flight time. Dock, leave your seat and cycle out to board.'],
      ['Station', 'Dock Asteria and cycle out to the docking spine. Approach the crew for services or take the transfer lift to the rotating habitat.'],
      ['Hull', 'G grabs or releases a nearby rail. Move to pull along it. Space pushes off. M attaches or releases magnetic boots. Follow the gold tether home.'],
      ['Spacewalk', 'WASD to move, Q/E to descend or rise, Shift for speed. Drag or use arrows to look, Z/C to roll. Turn off Stabilize to coast.'],
      ['Suit', 'Space brakes relative to Asteria. F toggles the light. R guides you back to the hatch.'],
      ['Repair', 'Start a drill or check a fault in Engineering. Outside, face the airlock. Click a tool on the right, then the service panel on the left. X stows the tool.'],
      ['L', 'Lower / retract landing gear'], ['B', 'Walk outside / board ship'], ['U', 'Lift off into a hover'],
    ].flatMap(([k, label]) => [h('dt', {}, k!), h('dd', {}, label!)]))
  }

  let previous = ''
  let lastSpeed = 0
  function tick(busy: boolean) {
    const { guide, inputs } = vessel()
    if (arcade !== !!app.ship?.manualArcade || locked !== !!document.pointerLockElement || lastSpeed !== app.ship!.arcade.speed) {
      lastSpeed = app.ship!.arcade.speed
      refresh()
    }
    const hide = !guide.text || !!app.ship?.planning || !!app.ship?.surveying
    if (strip.hidden !== hide) strip.hidden = hide
    const hideIntro = busy || !inputs.settings.tips || !!app.ship?.weapons.armed || !!app.ship?.wormhole?.active
    if (intro.hidden !== hideIntro) intro.hidden = hideIntro
    if (hide) return
    const content = guide.heading + guide.text
    if (content === previous) return
    previous = content
    title.textContent = guide.heading
    text.textContent = guide.text
    skip.hidden = !guide.canSkip
    stop.hidden = !guide.lesson
    progress.replaceChildren(...Array.from({ length: guide.total }, (_, i) =>
      h('i', { class: i < guide.index ? 'done' : i === guide.index ? 'current' : '' })))
  }
  return { help, intro, strip, tick, refresh }
}
