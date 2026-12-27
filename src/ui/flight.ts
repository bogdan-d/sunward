import type { App } from '../app.ts'
import { G } from '../sim/propulsion.ts'
import { distance, FINGERS, h, mark } from './dom.ts'

/** Screen controls. The headset has the same commands on the left panel. */
export function flight(app: App, vr: HTMLButtonElement) {
  const target = h('select', { attr: { 'aria-label': 'Navigation target' } })
  target.onchange = () => {
    const { ship } = app
    const to = ship?.destinations.find((s) => s.body.id === target.value)
    if (ship && to && !ship.warp) ship.target = to
    target.blur()
  }
  const action = (name: string, key: string, click: () => void) => h('button', { title: key, on: { click } }, name)
  const jump = action('Warp', 'Jump into orbit · G', () => app.ship?.jump())
  const rate = action('1×', 'Flight time · T', () => app.ship?.cycleRate())
  const view = action('Chase', 'Switch camera · V', () => { if (app.ship) app.ship.external = !app.ship.external })
  const pause = action('Pause', 'Pause flight · P', () => { if (app.ship) app.ship.paused = !app.ship.paused })
  const leave = action('Exit ship', 'Leave ship · Esc', () => void app.pilot())
  const wear = action('Enter VR', 'Enter VR', () => vr.click())
  const thrust = h('input', { type: 'range', min: '0', max: '100', attr: { 'aria-label': 'Engine power' } })
  thrust.oninput = () => { if (app.ship) app.ship.power = thrust.valueAsNumber }
  const setting = h('output')
  const rotation = action('Rotation assist', 'Stabilize turns · R', () => { if (app.ship) app.ship.rotationAssist = !app.ship.rotationAssist })
  const modes = (['coast', 'damp', 'hold', 'orbit'] as const).map((mode, i) => {
    const button = action(['Coast', 'Dampeners', 'Hold position', 'Stabilize orbit'][i]!, ['Free flight', 'Match velocity on release · I', 'Keep this offset · K', 'Circularize here · O'][i]!, () => app.ship?.setAssist(mode))
    return { mode, button }
  })
  const frame = action('', 'Use the strongest local gravity', () => app.ship?.setReference(null))
  const pin = action('', 'Use the navigation target as a fixed reference', () => { if (app.ship) app.ship.setReference(app.ship.target) })
  const braking = h('output')
  const helm = h('aside', { class: 'helm', hidden: true, attr: { 'aria-label': 'Helm' } },
    h('label', {}, 'Engine power', setting, thrust),
    h('fieldset', {}, h('legend', {}, 'Flight assist'), rotation, ...modes.map(({ button }) => button)),
    h('fieldset', {}, h('legend', {}, 'Reference world'), frame, pin), braking)
  const toggle = action('Helm', 'Power and flight assist', () => { helm.hidden = !helm.hidden; mark(toggle, !helm.hidden) })
  const help = h('div', { class: 'sheet flight-help', attr: { id: 'flight-help', popover: 'auto' } },
    h('strong', {}, 'Flight controls'),
    h('dl', {}, ...[
      ['W S', 'Thrust forward / back'], ['A D', 'Strafe'], ['Q E', 'Descend / rise'], ['Drag or arrows', 'Steer'], ['Z X', 'Roll'],
      ['− +', 'Engine power'], ['R', 'Rotation assist'], ['I', 'Inertial dampeners'], ['K', 'Hold position'], ['O', 'Stabilize orbit'],
      ['Shift', 'Boost while thrusting'], ['Space', 'Brake relative to the world under Speed'], ['[ ]', 'Change target'], ['G', 'Warp into orbit'], ['V', 'Cockpit / chase'], ['T', 'Flight time · 1× / 10× / 100×'], ['P', 'Pause flight'], ['Esc', 'Exit ship'],
    ].flatMap(([key, label]) => [h('dt', {}, key!), h('dd', {}, label!)])),
    h('p', {}, 'Release thrust to coast. Amber marks your target. The cyan circle shows the direction of travel when in view. Warp also recovers the ship after an impact.'),
    h('p', {}, 'Flight starts in real time. Your original timeline resumes when you leave.'))
  const status = h('div', { class: 'flight-status', attr: { role: 'status' } })
  const hint = h('p', { class: 'flight-hint' }, FINGERS ? 'Drag to steer • Hold thrust to accelerate' : 'W A S D to thrust   ·   Drag to steer   ·   Shift to boost   ·   Space to brake')
  const element = h('section', { class: 'flight', hidden: true, attr: { 'aria-label': 'Flight deck' } },
    h('div', { class: 'flight-bar' },
      h('div', {}, h('span', {}, 'Navigation'), target, jump, rate),
      h('div', {}, toggle, view, pause, h('button', { attr: { popovertarget: 'flight-help' } }, 'Controls'), wear, leave)),
    helm, help, hint, status)
  if (FINGERS) {
    const press = (label: string, drive: (on: boolean) => void) => {
      const button = h('button', {}, label)
      button.onpointerdown = (e) => { button.setPointerCapture(e.pointerId); drive(true) }
      button.onlostpointercapture = () => drive(false)
      return button
    }
    element.append(h('div', { class: 'flight-touch' },
      press('Thrust', (on) => { if (app.ship) app.ship.thrust.z = on ? -1 : 0 }),
      press('Boost', (on) => { if (app.ship) app.ship.boost = on }),
      press('Brake', (on) => { if (app.ship) app.ship.brake = on })))
  }

  let nextDisplay = 0
  function tick() {
    const { ship } = app
    if (!ship) return
    if (wear.hidden !== vr.hidden) wear.hidden = vr.hidden
    if (target.value !== ship.target.body.id) target.value = ship.target.body.id
    if (target.disabled !== !!ship.warp) target.disabled = jump.disabled = !!ship.warp
    if (rate.textContent !== ship.rate + '×') rate.textContent = ship.rate + '×'
    const state = ship.paused ? 'Flight paused' : ship.warp ? 'Warp   /   ' + ship.target.body.name : ship.impact ? 'Contact with ' + ship.impact.body.name + ' · Warp to return to orbit' : ''
    if (status.textContent !== state) status.textContent = state
    const camera = ship.external ? 'Cockpit' : 'Chase', time = ship.paused ? 'Resume' : 'Pause'
    if (view.textContent !== camera) view.textContent = camera
    if (pause.textContent !== time) pause.textContent = time
    if (!helm.hidden && performance.now() >= nextDisplay) {
      nextDisplay = performance.now() + 100
      if (thrust.valueAsNumber !== ship.power) thrust.valueAsNumber = ship.power
      const g = (ship.acceleration / G).toFixed(2) + ' g'
      if (setting.value !== g) setting.value = g
      mark(rotation, ship.rotationAssist)
      for (const { mode, button } of modes) mark(button, ship.assist === mode)
      mark(frame, !ship.pinned)
      mark(pin, ship.pinned === ship.target)
      const name = ship.pinned ? 'Unpin ' + ship.pinned.body.name : 'Auto · ' + ship.reference.body.name
      const to = 'Pin ' + ship.target.body.name
      if (frame.textContent !== name) frame.textContent = name
      if (pin.textContent !== to) pin.textContent = to
      const stop = 'Full brake ≈ ' + distance(ship.stoppingDistance)
      if (braking.value !== stop) braking.value = stop
    }
  }
  function update() {
    element.hidden = !app.ship
    if (!app.ship) return help.hidePopover()
    target.replaceChildren(...app.ship.destinations.map(({ body }) => h('option', { value: body.id }, body.name)))
    tick()
  }
  return { element, update, tick }
}
