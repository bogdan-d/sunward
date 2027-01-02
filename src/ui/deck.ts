import { Quaternion, Vector3 } from 'three'
import type { App } from '../app.ts'
import type { Ship } from '../sim/ship.ts'
import type { Contact, Control } from '../view/armrests.ts'
import type { Hand } from '../view/headset.ts'
import type { Panel } from './panel.ts'

interface Grab extends Contact {
  origin: Vector3
  grip: boolean
  detent: number
  untwist?: Quaternion
  turning?: boolean
}

export const pulse = ({ gamepad }: XRInputSource, strength: number, ms: number) =>
  void gamepad?.hapticActuators?.[0]?.pulse?.(strength, ms)?.catch(() => {})

const tip = new Vector3(), twist = new Quaternion()
function handle(hand: Hand, contact: Contact) {
  if (hand.wrist && (contact.control === 'Throttle' || contact.control === 'Joystick')) return tip.copy(hand.wrist)
  return contact.direct ? tip.copy(hand.touch) : tip.copy(hand.at).addScaledVector(hand.ahead, contact.range)
}

function deflection(delta: number, dead = 0.008, travel = 0.073) {
  return Math.sign(delta) * Math.max(0, Math.min(1, (Math.abs(delta) - dead) / travel))
}

export function enabled(ship: Ship, key: Control) {
  switch (key) {
    case 'Land': return ship.landed ? !ship.systems.offline && !ship.jumpTime : ship.available('Land')
    case 'Face target': case 'Approach': return ship.available(key)
    case 'Orbit': return ship.available('Enter orbit')
    case 'Jump': return ship.canJump
    case 'Previous target': case 'Next target': return !ship.jumpTime
    case 'Warp': return ship.canWarp
    case 'Balance shields': return !ship.paused && ship.weapons.balanceStatus === 'Ready'
    case 'Landing gear': return ship.canToggleGear
    case 'Rotation assist': return !ship.manualArcade || !ship.paused
    case 'Dampeners': case 'Boost': case 'Brake': return !ship.jumpTime && !ship.secured && !ship.impact && !ship.systems.offline
    case 'Headlights': return !ship.systems.lost
    default: return true
  }
}

/** One capture per input source, released even when tracking disappears between events. */
export function deckInput(app: App, menu: Panel) {
  const { stage } = app, { headset } = stage
  const grabs = new Map<XRInputSource, Grab>(), touched = new Map<XRInputSource, Control>()
  // A cancelled gesture must not turn into lift, brake or boost while the same button is still down.
  const consumed = new WeakMap<XRInputSource, boolean>()
  let snapped = false
  function reset() {
    grabs.clear()
    touched.clear()
    snapped = false
    if (stage.vessel) {
      stage.vessel.arms.hover = stage.vessel.chart.hover = null
      stage.vessel.arms.held.clear()
    }
  }

  function hit(hand: Hand) {
    const { vessel } = stage
    if (!app.ship || app.ship.external || app.ship.walker || app.ship.interior || !vessel) return null
    if (app.ship.surveying) {
      const touch = vessel.hologram.hit(hand.at, hand.ahead, hand.touch)
      return touch && { control: 'Globe' as const, ...touch }
    }
    if (!app.ship.controls || app.ship.planning) return null
    const arm = vessel.arms.hit(hand.at, hand.ahead, hand.touch)
    if (menu.open) return arm?.control === 'Menu' ? arm : null
    const panel = vessel.chartHit(hand.at, hand.ahead, hand.touch)
    if (arm?.direct || !panel) return arm
    return panel.direct || !arm || panel.range < arm.range ? panel : arm
  }

  function press(ship: Ship, contact: Contact) {
    const { control } = contact
    if (!enabled(ship, control)) return
    if (control !== 'Globe') stage.vessel?.audio.click(contact.point)
    if (control === 'Globe') {
      stage.vessel?.hologram.tap(ship, contact)
    } else if (control === '−' || control === '+') {
      const by = control === '+' ? 5 : -5
      if (ship.drive.active) ship.drive.adjust(by)
      else if (ship.manualArcade) stage.vessel!.inputs.pace(ship, Math.sign(by))
      else ship.adjustPower(by)
    } else if (control === 'Balance shields') ship.weapons.balanceShields()
    else if (control === 'Warp') ship.toggleWarp()
    else if (control === 'Orbit') ship.command('Enter orbit')
    else if (control === 'Next target' || control === 'Previous target') ship.select(control === 'Next target' ? 1 : -1)
    else if (control === 'Face target' || control === 'Approach') ship.command(control)
    else if (control === 'Land') ship.landed ? ship.liftOff() : ship.command('Land')
    else if (control === 'Jump') ship.jump()
    else if (control === 'Take control') ship.takeControl()
    else if (control === 'Dampeners') ship.setAssist(ship.assist === 'damp' ? 'coast' : 'damp')
    else if (control === 'Rotation assist' && ship.manualArcade) ship.levelFlight()
    else if (control === 'Rotation assist') ship.rotationAssist = !ship.rotationAssist
    else if (control === 'Landing gear') ship.toggleGear()
    else if (control === 'Headlights') ship.headlights = !ship.headlights
    else if (control === 'Menu') menu.show(!menu.open)
    else if (control === 'Chart') {
      ship.chart = true
      ship.chartClose = !ship.chartClose
    } else if (control !== 'Throttle' && control !== 'Joystick' && control !== 'Brake' && control !== 'Boost') ship.lab.press(control)
  }

  function begin(hand: Hand, contact: Contact, grip: boolean) {
    const { source } = hand, { control } = contact, { ship } = app
    if (!ship || grabs.has(source)) return
    const lever = control === 'Throttle' || control === 'Joystick'
    if (grip && control !== 'Globe' && (!lever || !contact.direct)) return
    consumed.set(source, grip)
    if (!enabled(ship, control) || [...grabs.values()].some(g => g.control === control)) return
    const untwist = control === 'Joystick' ? hand.grip?.clone().invert() : undefined
    grabs.set(source, { ...contact, origin: handle(hand, contact).clone(), grip, detent: 0, untwist })
    if (ship.golf && !grip) stage.vessel?.golf.press(stage.vessel.golf.hit(hand.at, hand.ahead))
    else if (!grip && !touched.has(source) && !(source.hand && control === 'Globe')) press(ship, contact)
    if (grip && lever) stage.vessel?.audio.click(contact.point)
    if (source.hand && contact.direct && control !== 'Globe') touched.set(source, control)
    pulse(source, 0.5, 23)
  }

  /** The probe flies when the trigger or the pinch that pulled it is let go, but not when tracking is lost. */
  function release(source: XRInputSource) {
    if (app.ship?.golf && grabs.get(source)?.grip === false) stage.vessel?.golf.let()
  }

  // Commit a pinch only once we know it wasn't a drag or a tracking interruption.
  function pinch(source: XRInputSource) {
    const grab = grabs.get(source)
    if (app.ship?.surveying && grab?.control === 'Globe' && !grab.turning && !touched.has(source)) press(app.ship, grab)
  }

  function end(source: XRInputSource, grip: boolean) {
    if (grabs.get(source)?.grip === grip) {
      grabs.delete(source)
      if (!grip) stage.vessel?.golf.drop()
    }
    if (consumed.get(source) === grip) consumed.delete(source)
  }

  function apply(ship: Ship) {
    const { hands } = headset
    const arms = stage.vessel!.arms, { held } = arms
    held.clear()
    if ((grabs.size || touched.size) && (ship.external || ship.walker || ship.interior || !ship.surveying && (!ship.controls || ship.planning))) reset()
    for (const [source, grab] of grabs) {
      if ((grab.control === 'Globe') !== !!ship.surveying || menu.open && !ship.surveying && grab.control !== 'Menu' ||
        !hands.some(h => h.source === source)) grabs.delete(source)
    }
    for (const source of touched.keys()) if (!hands.some((h) => h.source === source)) touched.delete(source)
    for (const hand of hands) {
      const { source } = hand
      const grab = grabs.get(source)
      if (!grab) {
        if (!source.hand) continue
        const direct = hit(hand)
        if (!direct?.direct) touched.delete(source)
        else if (direct.control !== 'Throttle' && direct.control !== 'Joystick') {
          if (!touched.has(source)) {
            touched.set(source, direct.control)
            press(ship, direct)
          }
          if (touched.get(source) === direct.control && enabled(ship, direct.control)) held.add(direct.control)
        }
        continue
      }
      held.add(grab.control)
      const offset = handle(hand, grab).sub(grab.origin)
      if (ship.golf && !grab.grip) stage.vessel?.golf.drag(stage.vessel.golf.hit(hand.at, hand.ahead))
      else if (grab.control === 'Globe' && (grab.grip || source.hand)) {
        if (!grab.grip && !grab.turning && offset.lengthSq() < 0.012 ** 2) continue
        grab.turning = true
        stage.vessel?.hologram.rotate(offset.x * 5, -offset.y * 5)
        grab.origin.add(offset)
      } else if (grab.control === 'Throttle') {
        ship.thrust.z = deflection(offset.z)
        // A wider detent on the secondary axes lets a fore-aft burn stay straight.
        ship.thrust.x = deflection(offset.x, 0.025, 0.075) || ship.thrust.x
        ship.thrust.y = deflection(offset.y, 0.025, 0.075) || ship.thrust.y
        const step = Math.round(4 * ship.thrust.z)
        if (step !== grab.detent) pulse(source, 0.24, 12)
        grab.detent = step
      } else if (grab.control === 'Joystick' && !ship.docking?.manual) {
        ship.turn.x = -deflection(offset.z)
        ship.turn.y = -deflection(offset.x)
        if (grab.untwist && hand.grip && !ship.manualArcade) {
          twist.multiplyQuaternions(hand.grip, grab.untwist)
          // Project the relative rotation onto the stick's upright axis, taking the shorter arc.
          const angle = 2 * Math.atan2(twist.w < 0 ? -twist.y : twist.y, Math.abs(twist.w))
          ship.turn.z = deflection(angle, 0.10, 0.50) || ship.turn.z
        }
      }
    }
    if (held.has('Brake') && enabled(ship, 'Brake')) ship.brake = true
    if (held.has('Boost') && enabled(ship, 'Boost')) ship.boost = true
    const turn = ship.interior?.turn ?? ship.turn
    if (held.has('Joystick')) arms.deflection.copy(turn)
    if (!ship.walker && !ship.interior && stage.vessel!.inputs.settings.inverted) turn.x *= -1
    if (ship.snapTurns && !ship.inspecting) {
      if (Math.abs(turn.y) < 0.25) snapped = false
      if (!snapped && Math.abs(turn.y) > 0.65) {
        const yaw = Math.sign(turn.y) * Math.PI / 6
        if (ship.interior) ship.interior.look(yaw, 0)
        else ship.steer(0, yaw)
        snapped = true
      }
      turn.y = 0
    }
    if (ship.manualArcade && !ship.interior) {
      turn.x *= Math.sqrt(Math.abs(turn.x))
      turn.y *= Math.sqrt(Math.abs(turn.y))
      turn.clampLength(0, 1).multiplyScalar(1.15 * ship.sensitivity)
    } else turn.multiplyScalar(0.64 * ship.sensitivity)
  }
  return { hit, begin, release, pinch, end, reset, apply, grabs, consumed }
}
