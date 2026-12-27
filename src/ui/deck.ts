import { Vector3 } from 'three'
import type { App } from '../app.ts'
import type { Ship } from '../sim/ship.ts'
import type { Contact, Control } from '../view/armrests.ts'
import type { Hand } from '../view/headset.ts'
import type { Panel } from './panel.ts'

interface Grab extends Contact {
  origin: Vector3
  grip: boolean
  detent: number
}

export const pulse = ({ gamepad }: XRInputSource, strength: number, ms: number) =>
  void gamepad?.hapticActuators?.[0]?.pulse?.(strength, ms)?.catch(() => {})

const tip = new Vector3()
function handle(hand: Hand, contact: Contact) {
  return contact.direct ? tip.copy(hand.touch) : tip.copy(hand.at).addScaledVector(hand.ahead, contact.range)
}

function deflection(delta: number) {
  return Math.sign(delta) * Math.max(0, Math.min(1, (Math.abs(delta) - 0.008) / 0.073))
}

/** One capture per input source, released even when tracking disappears between events. */
export function deckInput(app: App, menu: Panel) {
  const { stage } = app, { headset } = stage
  const grabs = new Map<XRInputSource, Grab>(), touched = new Set<XRInputSource>()
  let snapped = false
  function reset() {
    grabs.clear()
    touched.clear()
    snapped = false
    if (stage.vessel) stage.vessel.arms.hover = null
  }

  function hit(hand: Hand) {
    const { vessel } = stage
    if (!app.ship?.controls || app.ship.external || app.ship.walker || !vessel) return null
    const arm = vessel.arms.hit(hand.at, hand.ahead, hand.touch)
    const panel = vessel.chartHit(hand.at, hand.ahead, hand.touch)
    return arm?.direct || !panel ? arm : panel
  }

  function press(ship: Ship, control: Control) {
    if (control === '−' || control === '+') {
      const by = control === '+' ? 5 : -5
      if (ship.drive.active) ship.drive.adjust(by)
      else ship.adjustPower(by)
    } else if (control === 'Warp') ship.toggleWarp()
    else if (control === 'Orbit') ship.command('Enter orbit')
    else if (control === 'Menu') menu.show(!menu.open)
    else if (control === 'Chart') {
      ship.chart = true
      ship.chartClose = !ship.chartClose
    } else if (control !== 'Throttle' && control !== 'Joystick') ship.lab.press(control)
  }

  function begin(hand: Hand, contact: Contact, grip: boolean) {
    const { source } = hand, { control } = contact, { ship } = app
    if (!ship || grabs.has(source)) return
    const lever = control === 'Throttle' || control === 'Joystick'
    if (grip && (!lever || !contact.direct)) return
    if (lever && [...grabs.values()].some((g) => g.control === control)) return
    grabs.set(source, { ...contact, origin: handle(hand, contact).clone(), grip, detent: 0 })
    if (!touched.has(source)) press(ship, control)
    pulse(source, 0.5, 23)
  }

  function end(source: XRInputSource, grip: boolean) {
    if (grabs.get(source)?.grip === grip) grabs.delete(source)
  }

  function apply(ship: Ship) {
    const { hands } = headset
    if ((ship.external || !ship.controls || ship.walker) && (grabs.size || touched.size)) reset()
    for (const source of grabs.keys()) if (!hands.some((h) => h.source === source)) grabs.delete(source)
    for (const source of touched) if (!hands.some((h) => h.source === source)) touched.delete(source)
    for (const hand of hands) {
      const { source } = hand
      const grab = grabs.get(source)
      if (!grab) {
        if (!source.hand) continue
        const direct = hit(hand)
        if (!direct?.direct) touched.delete(source)
        else if (!touched.has(source) && direct.control !== 'Throttle' && direct.control !== 'Joystick') {
          touched.add(source)
          press(ship, direct.control)
        }
        continue
      }
      const offset = handle(hand, grab).sub(grab.origin)
      if (grab.control === 'Throttle') {
        ship.thrust.z = deflection(offset.z)
        const step = Math.round(4 * ship.thrust.z)
        if (step !== grab.detent) pulse(source, 0.24, 12)
        grab.detent = step
      } else if (grab.control === 'Joystick') {
        ship.turn.x = -deflection(offset.z)
        ship.turn.y = -deflection(offset.x)
      }
    }
    if (ship.snapTurns && !ship.inspecting) {
      if (Math.abs(ship.turn.y) < 0.25) snapped = false
      if (!snapped && Math.abs(ship.turn.y) > 0.65) {
        ship.steer(0, Math.sign(ship.turn.y) * Math.PI / 6)
        snapped = true
      }
      ship.turn.y = 0
    }
    ship.turn.multiplyScalar(0.64 * ship.sensitivity)
  }
  return { hit, begin, end, reset, apply, grabs }
}
