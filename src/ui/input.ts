import { Quaternion, Vector3 } from 'three'
import type { App } from '../app.ts'
import type { BodyId } from '../data/bodies.ts'
import { WEAPONS } from '../sim/weapons.ts'
import { golfKey } from './golf.ts'
import { startDive, startRace } from './systems.ts'
import { DRAG } from '../view/camera.ts'
import type { Drawn } from '../view/stage.ts'

function arcadeControls(app: App) {
  const ship = app.ship
  return ship?.arcadeMode && !ship.interior && !ship.secured && !ship.impact && !ship.docking?.manual &&
    !ship.paused && !ship.surveying && !ship.planning && !app.stage.headset.on && !document.querySelector(':popover-open')
}

/** Mouse, touch and trackpad on the picture itself. */
export function pointer(app: App, canvas: HTMLCanvasElement, field: HTMLElement, nameAt: (x: number, y: number) => BodyId | null) {
  const { stage } = app
  const { rig } = stage
  const down = new Map<number, { x: number; y: number; right: boolean }>()
  const under = (x: number, y: number, near: number) => nameAt(x, y) ?? worldAt(app, { near, large: 40, close: 5 }, (d) => ({ away: Math.hypot(d.x - x, d.y - y), radius: d.pixels }))
  const origin = new Vector3(), ray = new Vector3(), inverse = new Quaternion()
  function targetAt(e: PointerEvent) {
    const { ship } = app, { camera } = rig
    if (!ship || ship.external || ship.walker || !stage.vessel) return null
    ray.set(2 * e.clientX / stage.width - 1, 1 - 2 * e.clientY / stage.height, 0.5).unproject(camera)
    if (ship.interior) {
      ray.sub(camera.position).normalize().applyQuaternion(inverse.copy(ship.view).invert())
      const tools = ship.interior.tools
      if (tools.active) {
        const hit = tools.point(origin, ray)
        if (hit) return { tool: hit.key }
      }
      return ship.interior.pick(origin, ray)
    }
    ray.sub(camera.position).normalize().applyQuaternion(inverse.copy(ship.attitude).invert())
    if (ship.surveying) return stage.vessel.hologram.hit(origin, ray)
    const hit = stage.vessel.chartHit(origin, ray)
    stage.vessel.chart.hover = hit?.control ?? null
    return hit
  }
  let moved = 0, spread = 0
  let trail: { t: number; dx: number; dy: number }[] = []
  /** radians per pixel */
  const grip = () => DRAG / stage.height
  let skipMotion = false, wheelAt = -Infinity
  document.addEventListener('pointerlockchange', () => {
    skipMotion = document.pointerLockElement === canvas
    down.clear()
  })
  canvas.addEventListener('mousemove', e => {
    if (document.pointerLockElement !== canvas || !arcadeControls(app)) return
    const { movementX: x, movementY: y } = e
    if (skipMotion || Math.abs(x) > innerWidth / 3 || Math.abs(y) > innerHeight / 3) {
      skipMotion = false
      return
    }
    const speed = 0.0019 * app.ship!.sensitivity
    app.ship!.steer((stage.vessel!.inputs.settings.inverted ? y : -y) * speed, -x * speed)
  })

  const onTable = (e: PointerEvent) => {
    targetAt(e)
    return stage.vessel!.golf.hit(origin, ray)
  }
  const begin = (e: PointerEvent) => {
    const right = e.button === 2
    if (document.pointerLockElement === canvas || right && app.ship && !app.ship.golf) return
    // Gecko reserves Shift + right-click. Let the mousedown safeguard clear held keys.
    if (right && e.shiftKey && navigator.userAgent.includes('Gecko/')) return
    if (right) e.preventDefault()
    canvas.setPointerCapture(e.pointerId)
    down.set(e.pointerId, { x: e.clientX, y: e.clientY, right })
    if (down.size === 1) moved = 0
    // A second finger breaks the pull off.
    if (app.ship?.golf && !right) stage.vessel?.golf.press(down.size === 1 ? onTable(e) : null)
    trail = []
    spread = 0
    if (!app.ship) rig.hold(true)
  }
  canvas.addEventListener('pointerdown', begin)
  field.addEventListener('pointerdown', e => {
    if (e.button === 2) begin(e)
  })
  const suppressMenu = (e: MouseEvent) => { if (!app.ship || app.ship.golf) e.preventDefault() }
  canvas.addEventListener('contextmenu', suppressMenu)
  field.addEventListener('contextmenu', suppressMenu)
  canvas.addEventListener('pointermove', (e) => {
    if (document.pointerLockElement === canvas) return
    const p = down.get(e.pointerId)
    if (!p) {
      if (!app.ship && e.pointerType === 'mouse') stage.hovered = under(e.clientX, e.clientY, 10)
      canvas.style.cursor = (app.ship ? targetAt(e) : stage.hovered) ? 'pointer' : 'grab'
      return
    }
    const [dx, dy] = [e.clientX - p.x, e.clientY - p.y]
    p.x = e.clientX
    p.y = e.clientY
    if (app.ship?.golf && stage.vessel?.golf.pulling) return stage.vessel.golf.drag(onTable(e))
    if (p.right && app.ship && !app.ship.golf) return
    if (app.ship && down.size === 1) {
      moved += Math.hypot(dx, dy)
      if (app.ship.surveying) {
        const unit = 3.4 / Math.min(stage.width, stage.height)
        if (moved > 5) stage.vessel?.hologram.rotate(dx * unit, dy * unit)
      } else if (app.ship.interior || app.ship.external || (e.shiftKey && !app.ship.walker && !app.ship.manualArcade)) app.ship.look(-dx * grip(), -dy * grip())
      else {
        const { walker, sensitivity } = app.ship
        const speed = grip() * (walker ? 1 / walker.magnification : sensitivity) / 2
        const invert = !walker && stage.vessel!.inputs.settings.inverted
        app.ship.steer((invert ? dy : -dy) * speed, -dx * speed)
      }
      return
    }
    if (down.size === 1) {
      moved += Math.hypot(dx, dy)
      if (moved > 5) canvas.style.cursor = 'grabbing'
      // When aiming a throw, keep the orbital plane below the camera.
      rig.turn(dx * grip(), app.aiming ? 0 : dy * grip())
      if (p.right) return
      trail.push({ t: e.timeStamp, dx, dy })
      if (trail.length > 12) trail.shift()
    } else {
      moved = 99
      const [a, b] = [...down.values()]
      const now = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      if (spread && now) {
        if (app.ship?.surveying) stage.vessel?.hologram.zoom(spread / now)
        else if (app.ship?.external) app.ship.look(0, 0, spread / now)
        else if (!app.ship) rig.zoom(spread / now)
      }
      spread = now
    }
  })
  const up = (e: PointerEvent) => {
    const p = down.get(e.pointerId)
    if (!p) return
    down.delete(e.pointerId)
    spread = 0
    if (app.ship?.golf) {
      if (e.type === 'pointerup') stage.vessel?.golf.let()
      else stage.vessel?.golf.drop()
      return
    }
    if (down.size) return
    // Right-drag is for precise turns. Releasing it never flings the view or picks a world.
    if (p.right || e.button === 2 || e.type !== 'pointerup') {
      if (!app.ship) rig.release(0, 0)
      canvas.style.cursor = ''
      return
    }
    if (app.ship) {
      const hit = moved <= 5 && targetAt(e)
      if (hit && 'tool' in hit) app.ship.interior?.tools.use(hit.tool, 'right')
      else if (hit && 'station' in hit) app.ship.interior?.use(hit.station)
      else if (hit && 'point' in hit && app.ship.surveying) stage.vessel?.hologram.tap(app.ship, hit)
      else if (hit && 'control' in hit) {
        if (hit.control === 'Balance shields') app.ship.weapons.balanceShields()
        else app.ship.lab.press(hit.control)
      }
      else if (moved <= 5 && e.button === 0 && e.pointerType === 'mouse' && arcadeControls(app)) {
        // A denied capture leaves drag steering available.
        app.ship.centerView()
        canvas.requestPointerLock?.()?.catch(() => {})
      }
      return
    }
    const recent = trail.filter((s) => e.timeStamp - s.t < 90)
    const span = recent.length > 1 ? Math.max(16, e.timeStamp - recent[0]!.t) / 1000 : 0
    const sum = (k: 'dx' | 'dy') => recent.reduce((total, s) => total + s[k], 0)
    rig.release(span ? (sum('dx') / span) * grip() : 0, span ? (sum('dy') / span) * grip() : 0)
    canvas.style.cursor = ''
    if (moved <= 5) {
      const id = under(e.clientX, e.clientY, e.pointerType === 'mouse' ? 10 : 22)
      if (id && (id !== app.focus || app.wide)) void app.visit(id)
    }
  }
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('pointercancel', up)
  canvas.addEventListener('lostpointercapture', up)
  canvas.addEventListener('pointerleave', () => (stage.hovered = null))
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault()
    const pixels = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1)
    const zoom = Math.exp(Math.max(-240, Math.min(240, pixels)) * (e.ctrlKey ? 0.009 : 0.0016))
    if (app.ship?.surveying) stage.vessel?.hologram.zoom(zoom)
    else if (app.ship?.walker) app.ship.walker.zoom(-pixels)
    else if (app.ship?.external) app.ship.look(0, 0, zoom)
    else if (pixels && app.ship?.manualArcade && arcadeControls(app) && e.timeStamp - wheelAt > 110) {
      wheelAt = e.timeStamp
      stage.vessel!.inputs.pace(app.ship!, pixels > 0 ? -1 : 1)
    }
    else if (!app.ship) rig.zoom(zoom)
  }, { passive: false })
}

/**
 * The world being pointed at: `aim` says by how much one points past its middle, and its radius in the same measure. One may
 * be `near` it, but only `close` if there is a `large` one behind it.
 */
export function worldAt(app: App, slack: { near: number; large: number; close: number }, aim: (d: Drawn) => { away: number; radius: number }): BodyId | null {
  const { stage } = app
  let under: { id: BodyId; radius: number } | null = null
  let near: { id: BodyId; past: number } | null = null
  for (const d of stage.drawn) {
    if (!d.visible || (d.body.parent && !stage.isOpen(d.body.parent))) continue
    const { away, radius } = aim(d), past = away - radius
    if (past <= 0) {
      if (!under || radius < under.radius) under = { id: d.body.id, radius }
    } else if (past < slack.near && (!near || past < near.past)) near = { id: d.body.id, past }
  }
  // a tiny moon in front of a large planet can still be picked, by pointing right at it
  return near && (!under || (under.radius > slack.large && near.past < slack.close)) ? near.id : (under?.id ?? null)
}

const NUMBERS: BodyId[] = ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto']

// On a shifted number or punctuation key, keyup can report a different character.
const unshifted: Record<string, string> = { Comma: ',', Period: '.', Slash: '/', Quote: "'", Semicolon: ';', Backquote: '\x60' }
export const flightKey = (e: KeyboardEvent) => /^Digit[0-9]$/.test(e.code) ? e.code.slice(-1) : unshifted[e.code] ?? e.key.toLowerCase()

export interface KeyHooks {
  find: () => void
  quiet: () => void
  throttle: (faster: boolean) => void
  menuKey: (key: string) => boolean
}

export function keyboard(app: App, hooks: KeyHooks) {
  const { rig } = app.stage
  const held = new Set<string>()
  const suitMode = () => app.ship?.walker?.scout ? app.ship.paused ? 'paused' : 'drone'
    : app.ship?.interior?.eva ? app.ship.paused ? 'paused' : 'active' : null
  let pilot = app.ship, interior = app.ship?.interior, eva = suitMode()
  const checkSeat = () => {
    if (pilot === app.ship && interior === app.ship?.interior) {
      if (eva === suitMode()) return
      // Walking through a hatch with W held must not start a thruster burn.
      interior?.stop()
      if (app.ship?.walker?.scout) app.ship.stop()
    }
    pilot = app.ship
    interior = app.ship?.interior
    eva = suitMode()
    held.clear()
    mouseBrake = false
  }
  let steering = rig.roam
  let mouseBrake = false, spaceBoost = false, xBrake = false, turnStarted = 0
  const turning = () => held.has('arrowleft') || held.has('arrowright') || held.has('arrowup') || held.has('arrowdown')
  const steer = (pad?: Gamepad) => {
    const axis = (plus: string, minus: string) => Number(held.has(plus)) - Number(held.has(minus))
    const ship = app.ship
    if (ship) {
      if (ship.surveying || ship.planning || ship.walker?.map) { held.clear(); return }
      if (ship.interior) {
        const v = ship.interior
        v.move.set(axis('d', 'a'), v.eva || v.station.floating ? axis('e', 'q') : 0, axis('s', 'w'))
        v.turn.set(axis('arrowup', 'arrowdown'), axis('arrowleft', 'arrowright'), v.eva ? axis('z', 'c') : 0)
        v.fast = held.has('shift')
        if (v.eva || v.station.floating) v.suit.brake = held.has(' ')
        return
      }
      ship.thrust.set(axis('d', 'a'), axis('e', 'q'), axis('s', 'w'))
      ship.turn.set(axis('arrowup', 'arrowdown'), axis('arrowleft', 'arrowright'), ship.manualArcade ? 0 :
        Number(held.has('z')) - Number(held.has('x') && !xBrake))
      // Latch pedal meanings on key-down. A warp brake must stay a brake when the drive cuts.
      ship.brake = mouseBrake || held.has('x') && xBrake || held.has(' ') && !spaceBoost
      ship.boost = held.has('shift') && (!ship.manualArcade || !!ship.thrust.lengthSq()) || held.has(' ') && spaceBoost && ship.manualArcade
      if (ship.manualArcade) {
        const ramp = Math.min(1, (performance.now() - turnStarted) / 340)
        ship.turn.clampLength(0, 1).multiplyScalar(0.65 + ramp * 1.95)
      }
      if (pad) {
        ship.thrust.x += analog(pad.axes[0])
        ship.thrust.z += analog(pad.axes[1])
        ship.thrust.y += (pad.buttons[7]?.value ?? 0) - (pad.buttons[6]?.value ?? 0)
        const max = ship.manualArcade ? 2.6 : 1
        ship.turn.y -= analog(pad.axes[2]) * max
        ship.turn.x += analog(pad.axes[3]) * max * (app.stage.vessel!.inputs.settings.inverted ? 1 : -1)
        ship.turn.clampLength(0, max)
        ship.boost ||= !!pad.buttons[0]?.pressed
        ship.brake ||= !!pad.buttons[1]?.pressed
      }
      if (!ship.walker) ship.turn.multiplyScalar(ship.sensitivity)
      return
    }
    if (!steering) return
    steering.input.set(axis('d', 'a'), axis('e', 'q'), axis('s', 'w'))
    steering.boost = held.has('shift')
  }
  const stop = () => {
    held.clear()
    mouseBrake = false
    if (document.pointerLockElement) document.exitPointerLock()
    steering = null
    rig.roam?.stop()
    if (app.ship?.interior) app.ship.interior.stop()
    else if (!app.ship?.surveying && !app.ship?.planning) app.ship?.stop()
  }
  window.addEventListener('blur', stop)
  document.addEventListener('visibilitychange', stop)
  document.addEventListener('beforetoggle', (e) => {
    if (app.ship && (e.target as HTMLElement).id === 'flight-help') {
      // Reading the manual releases pedals and keys without cancelling the flight plan.
      held.clear()
      app.ship.weapons.release()
      steer()
    } else stop()
  }, true)
  // The browser menu can take the key release without blurring the window.
  document.addEventListener('contextmenu', e => {
    if (document.pointerLockElement) e.preventDefault()
    else if (!e.defaultPrevented) stop()
  })
  // Firefox skips contextmenu on Shift + right-click, including while boosting.
  document.addEventListener('mousedown', (e) => {
    if (e.button === 0 && document.pointerLockElement && arcadeControls(app)) app.ship!.weapons.fire(true, 'mouse')
    if (e.button !== 2) return
    if (document.pointerLockElement && arcadeControls(app)) {
      mouseBrake = true
      steer()
    } else stop()
  }, true)
  document.addEventListener('mouseup', e => {
    if (e.button === 0) app.ship?.weapons.fire(false, 'mouse')
    if (e.button === 2 && mouseBrake) { mouseBrake = false; steer() }
  })
  document.addEventListener('pointerlockchange', () => {
    if (!document.pointerLockElement) {
      held.clear()
      mouseBrake = false
      app.ship?.weapons.release()
      if (app.ship && !app.stage.headset.on) steer()
    }
  })
  document.addEventListener('focusin', (e) => {
    const el = e.target as HTMLElement
    if (el.matches('input') && !el.closest('#flight-help')) stop()
  })
  const command = (e: KeyboardEvent) => app.ship && !app.ship.walker && !app.ship.interior
    ? app.stage.vessel!.inputs.resolve(flightKey(e)) : e.key.toLowerCase()
  document.addEventListener('keyup', (e) => {
    checkSeat()
    if (['y', 'end'].includes(flightKey(e))) app.ship?.weapons.fire(false, 'key')
    if (held.delete(command(e))) {
      steer()
      if (!held.size) steering = null
    }
  })
  // someone who clicks with a mouse expects the space bar to pause, not to press that button again
  document.addEventListener('click', (e) => {
    if (e.detail > 0) (e.target as HTMLElement).closest<HTMLElement>('button, input[type=range]')?.blur()
  })
  document.addEventListener('keydown', (e) => {
    const el = e.target as HTMLElement
    if (document.querySelector('.diagnostics:popover-open, .discover:popover-open')) return
    if (app.editing || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || el.matches('input[type=search], input[type=datetime-local]')) return
    let key = e.key.toLowerCase()
    if (el.matches('input[type=range]') && /^(arrow|home|end|page)/.test(key)) return // sliders have their own use for these
    const { ship } = app
    if (ship) {
      if (ship.planning) {
        if (key === 'escape') {
          ship.finishBurn(false)
          e.preventDefault()
        }
        return
      }
      if (ship.walker?.map) {
        if (app.stage.headset.on) return
        if (key === 'escape' || key === 'm' && !el.matches('input, select')) {
          if (!e.repeat) ship.toggleMap()
        } else if (el.matches('input, select')) return
        else if (['=', '+', '-'].includes(key)) ship.walker.zoom(key === '-' ? -1 : 1)
        else return
        return e.preventDefault()
      }
      if (ship.surveying) {
        if (key === 'escape') ship.closeSurvey()
        else if (ship.golf) return golfKey(ship.golf, e, el)
        else if (!el.matches('select, input') && ['=', '+', '-'].includes(key)) app.stage.vessel?.hologram.zoom(key === '-' ? 1.4 : 1 / 1.4)
        else if (!el.matches('select, input') && key.startsWith('arrow')) {
          const step = e.shiftKey ? 0.02 : Math.PI / 12
          app.stage.vessel?.hologram.rotate(key === 'arrowright' ? -step : key === 'arrowleft' ? step : 0,
            key === 'arrowup' ? step : key === 'arrowdown' ? -step : 0)
          e.preventDefault()
        }
        return
      }
      if (document.querySelector(':popover-open') || el.matches('select') || app.stage.headset.on) return
      if (key === 'escape' && document.pointerLockElement) {
        document.exitPointerLock()
        return e.preventDefault()
      }
      if ((key === ' ' || key === 'enter') && el.matches('button')) return
      if (e.repeat) return e.preventDefault()
      key = command(e)
      checkSeat()
      if (key === 'enter' && !ship.walker || key === 'escape' && ship.interior) {
        if (ship.interior?.seatBlocked) return e.preventDefault()
        held.clear()
        ship.changeSeat()
      } else if (ship.interior) {
        const v = ship.interior
        if (key === 'p') { ship.paused = !ship.paused; checkSeat() }
        else if (v.eva && key === 'r') { held.clear(); v.use('Return to hatch') }
        else if (v.eva && key === 'g') v.use('Grab rail')
        else if (v.eva && key === 'm') v.use('Mag boots')
        else if (v.eva && key === ' ' && v.suit.holds.active) v.use('Push off')
        else if (v.eva && key === 'f') v.use('Helmet light')
        else if (v.eva && key === 'x') v.tools.stow()
        else if (/^(?:[wasd]|arrow(up|down|left|right)|shift)$/.test(key) || v.eva && /^[qezc ]$/.test(key) || v.station.floating && /^[qe ]$/.test(key)) {
          if (eva !== 'paused') { held.add(key); steer() }
        }
        else return
      } else if (ship.landed && key === 'g') {
        if (ship.roverAction) { held.clear(); ship.useRover() }
      }
      else if (ship.driving && key === 'v') ship.roverView()
      else if (ship.driving && key === 'c') ship.driving.centerView()
      else if (ship.driving && key === 'r') { held.clear(); ship.recoverRover() }
      else if (ship.walker?.lake && (key === 'enter' || key === ' ')) ship.interact(key === ' ')
      else if (ship.walker?.polar && (key === 'enter' || key === ' ')) {
        if (ship.paused) return e.preventDefault()
        held.clear()
        ship.interact(key === ' ')
      }
      else if (ship.walker?.dive && (key === 'enter' || key === ' ')) {
        if (!ship.walker.dive.submerged || ship.walker.dive.dock) { held.clear(); ship.stop() }
        ship.interact(key === ' ')
      }
      else if (ship.walker && key === 'enter') { held.clear(); ship.stop(); ship.interact() }
      else if (ship.walker && !ship.walker.gallery && !ship.walker.scout && key === 'm') { held.clear(); ship.toggleMap() }
      else if (ship.walker && (key === 'z' || key === 'escape' && ship.walker.magnification > 1)) ship.walker.binoculars()
      else if (ship.walker && ['=', '+', '-'].includes(key)) ship.walker.zoom(key === '-' ? -1 : 1)
      else if (ship.walker && !ship.walker.gallery && !ship.walker.scout && key === 'e') ship.walker.plant()
      else if (ship.walker && !ship.driving && key === ' ') ship.hop()
      else if (ship.driving && (key === 'f' || key === 'h')) ship.driving.lights = !ship.driving.lights
      else if (ship.walker && key === 'f') ship.suit.lamp = !ship.suit.lamp
      else if (ship.walker && key === 'v') ship.suit.visor = !ship.suit.visor
      else if (ship.walker && key === 'r') ship.suit.reflections = !ship.suit.reflections
      else if (ship.manualArcade && (key === 'z' || key === 'tab' && !!document.pointerLockElement)) ship.faceTarget()
      else if (/^(?:[wasdqezx ]|arrow(up|down|left|right)|shift)$/.test(key)) {
        if (ship.walker?.scout && ship.paused) return e.preventDefault()
        if (key === ' ') spaceBoost = ship.manualArcade
        if (key === 'x') xBrake = ship.manualArcade
        if (key.startsWith('arrow') && !turning()) turnStarted = performance.now()
        held.add(key)
        steer()
        if (ship.manualArcade && ship.boost && (key === 'shift' || key === ' ')) ship.arcade.dodge(ship)
      } else if (key === 'b' && !ship.walker && ship.weapons.shields) ship.weapons.balanceShields()
      else if (key === 'b' || (ship.walker && key === 'escape')) {
        if (!ship.driving || ship.driving.canExit) { held.clear(); ship.walk() }
      }
      else if (key === 'p') ship.paused = !ship.paused
      else if (key === 'h') ship.headlights = !ship.headlights
      else if (ship.walker && key !== 'j') return
      else if (/^[123]$/.test(key)) ship.weapons.select(WEAPONS[Number(key) - 1]!)
      else if (key === '4') ship.weapons.toggleDrill()
      else if (key === '5') ship.weapons.toggleDrill('fighter')
      else if (key === '6') ship.weapons.togglePin()
      else if (key === '7') ship.weapons.nextTarget()
      else if (key === '8') ship.weapons.toggleTracking()
      else if (key === '9') ship.weapons.toggleDrill('survival')
      else if (key === '0') ship.weapons.safe()
      else if (key === app.stage.vessel!.inputs.fireKey) ship.weapons.fire(true, 'key')
      else if (key === '\x60') ship.forge.trigger()
      else if (key === 'l') ship.toggleGear()
      else if (key === 'u') ship.liftOff()
      else if (key === 'v') ship.external = !ship.external
      else if (key === 'g') ship.jump()
      else if (key === 'f') ship.toggleWarp()
      else if (key === '-' || key === '+' || key === '=') {
        if (ship.manualArcade) app.stage.vessel!.inputs.pace(ship, key === '-' ? -1 : 1)
        else ship.adjustPower(key === '-' ? -5 : 5)
      }
      else if (key === 'm') ship.chart = !ship.chart
      else if (key === 'c') ship.centerView()
      else if (key === 'n') ship.instruments = !ship.instruments
      else if (key === 'r' && ship.race && !ship.jumpTime) void startRace(app, ship.race.track)
      else if (key === 'r' && ship.dive && !ship.jumpTime) startDive(app, ship.dive.site)
      else if (key === 'r' && ship.manualArcade) ship.levelFlight()
      else if (key === 'r') ship.rotationAssist = !ship.rotationAssist
      else if (key === 'i') ship.setAssist(ship.assist === 'damp' ? 'coast' : 'damp')
      else if (key === 'k') ship.setAssist(ship.assist === 'hold' ? 'coast' : 'hold')
      else if (key === 'o') ship.setAssist(ship.assist === 'orbit' ? 'coast' : 'orbit')
      else if (key === 't') ship.cycleRate()
      else if (key === '[' || key === ']') ship.select(key === ']' ? 1 : -1)
      else if (key === 'escape' || key === 'j') { stop(); void app.pilot() }
      else return
    } else if (key === 'j' && !app.aiming) {
      if (!e.repeat) {
        stop()
        document.querySelector<HTMLElement>(':popover-open')?.hidePopover()
        void app.pilot()
      }
    } else if (key === 'f' && !app.aiming) {
      if (!e.repeat) {
        document.querySelector<HTMLElement>(':popover-open')?.hidePopover()
        void app.toggleRoam()
      }
    } else if (rig.roam && /^(?:[wasdqe]|shift)$/.test(key) && !document.querySelector(':popover-open')) {
      if (e.repeat) return
      if (steering !== rig.roam) {
        held.clear()
        steering = rig.roam
      }
      held.add(key)
      steer()
    } else if (key === ' ' && !el.matches('button, input[type=checkbox]')) app.pause()
    else if (key === ',' || key === '.') app.shift(key === '.' ? 1 : -1)
    else if (app.encounter && (/^[0-9t/]$/.test(key) || key === 'home' || (app.roaming && (key === '[' || key === ']')))) return
    else if (key === '[' || key === ']') app.neighbour(key === ']' ? 1 : -1)
    else if (/^[0-9]$/.test(key)) void app.visit(NUMBERS[Number(key)]!)
    else if (key === '/') hooks.find()
    else if (key === 'h') hooks.quiet()
    else if (key === 't') app.tour(!app.touring)
    else if (key === 'escape' && document.body.hasAttribute('data-quiet')) hooks.quiet()
    else if (key === 'escape' && (app.encounter || app.roaming && app.guided) && !document.querySelector(':popover-open')) {
      if (app.roaming) void app.toggleRoam()
      else app.leaveEncounter()
    }
    else if (key === 'escape' && app.aiming) void app.aim(null)
    else if (key === 'enter' && app.aiming && app.tool === 'add' && !el.matches('button')) app.toss()
    else if (key === 'home' || (key === 'escape' && !document.querySelector(':popover-open'))) void (app.telescope ? app.visit(app.focus) : app.overview())
    else if (key === '+' || key === '=' || key === '-') {
      if (rig.roam) hooks.throttle(key !== '-')
      else rig.zoom(key === '-' ? 1.18 : 0.85)
    }
    else if (key.startsWith('arrow')) {
      const step = rig.roam ? -0.08 : 0.08
      rig.turn(key === 'arrowleft' ? step : key === 'arrowright' ? -step : 0, key === 'arrowup' ? step : key === 'arrowdown' ? -step : 0)
    } else if (e.repeat || (app.encounter && key !== 'p') || !hooks.menuKey(key)) return
    e.preventDefault()
  })
  let usingPad = false, facing = false, firing = false, cycling = false, drill = false, duel = false
  let tracking = false, pinning = false, nextTarget = false, survival = false
  let padReady = false
  function poll() {
    checkSeat()
    const { ship } = app
    const flying = arcadeControls(app)
    if (document.pointerLockElement && !flying) document.exitPointerLock()
    let pad: Gamepad | undefined
    if (flying && document.hasFocus() && !ship?.jumpTime) {
      try { pad = navigator.getGamepads?.().find(p => p?.connected && p.mapping === 'standard') ?? undefined }
      catch { /* Embedded pages can disallow gamepads. */ }
    }
    const face = !!pad?.buttons[4]?.pressed
    if (face && !facing) ship!.faceTarget()
    facing = face
    const cycle = !!pad?.buttons[2]?.pressed, start = !!pad?.buttons[3]?.pressed
    const fire = !!pad?.buttons[5]?.pressed, challenge = !!pad?.buttons[12]?.pressed
    const view = !!pad?.buttons[8]?.pressed
    const track = !!pad?.buttons[13]?.pressed, pin = !!pad?.buttons[14]?.pressed, next = !!pad?.buttons[15]?.pressed
    // Reconnecting a pad or refocusing a tab is not a new press.
    if (!pad || !cycle && !start && !fire && !challenge && !track && !pin && !next && !view) padReady = !!pad
    if (padReady && cycle && !cycling) ship!.weapons.cycle()
    if (padReady && start && !drill) ship!.weapons.toggleDrill()
    if (padReady && challenge && !duel) ship!.weapons.toggleDrill('fighter')
    if (padReady && view && !survival) ship!.weapons.toggleDrill('survival')
    if (padReady && track && !tracking) ship!.weapons.toggleTracking()
    if (padReady && pin && !pinning) ship!.weapons.togglePin()
    if (padReady && next && !nextTarget) ship!.weapons.nextTarget()
    if (fire !== firing) ship?.weapons.fire(padReady && fire, 'gamepad')
    cycling = cycle
    drill = start
    duel = challenge
    survival = view
    tracking = track
    pinning = pin
    nextTarget = next
    firing = fire
    const moving = !!pad && (pad.axes.some(a => Math.abs(a) > 0.14) || [0, 1, 6, 7].some(i => pad!.buttons[i]?.pressed))
    if (usingPad || moving || flying && ship?.manualArcade && turning()) {
      if (ship && !ship.interior && !ship.walker) steer(moving ? pad : undefined)
    }
    usingPad = moving
  }
  return { stop, poll }
}

const analog = (v = 0) => Math.sign(v) * (Math.max(0, Math.abs(v) - 0.14) / 0.86) ** 1.6
