import { AdditiveBlending, BufferAttribute, CylinderGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, SphereGeometry, Vector3 } from 'three'
import type { App } from '../app.ts'
import type { BodyId } from '../data/bodies.ts'
import { toneOf } from '../data/looks.ts'
import { LOCK, RIM } from '../sim/rover.ts'
import type { Control } from '../sim/interior.ts'
import type { Ship } from '../sim/ship.ts'
import { LANCE, type Weapons } from '../sim/weapons.ts'
import type { Hand } from '../view/headset.ts'
import { paint } from '../view/paint.ts'
import type { Contact } from '../view/armrests.ts'
import { deckInput, pulse } from './deck.ts'
import { Board, INK } from './board.ts'
import { flightControls } from './flight-controls.ts'
import { worldAt } from './input.ts'
import type { Button, Panel } from './panel.ts'
import { planetNames } from './planetNames.ts'
import { throwInVR } from './throwInVR.ts'
import { WorldDrag } from './world-drag.ts'

/** How far a ray shows when it meets nothing, metres. */
const REACH = 2.5
/** How far it shows when it steers a ship, metres. From here its end covers what the hand points at, although the eye is elsewhere. */
const SIGHT = 40
/** Radians by which one may miss a world, as hands tremble. */
const SLACK = { near: 0.03, large: 0.12, close: 0.015 }
/** Radians to turn for every metre that the far end of a held ray moves: about what keeps the near side of a world under it. */
const TURN = 2.6
/** How far a pinched hand has to pull before that means turning, metres at the far end of its ray. */
const PULL = 0.12
/** Seconds a pinch has to last to fly the ship. A shorter one opens the menu. */
const HOLD = 0.22

type ToolTarget = { tool: string; hand: 'left' | 'right' }
type Target = { button: Button } | { world: BodyId } | { station: Control } | { talk: string } | ToolTarget | { deck: Contact } | { map: { u: number; v: number } } | null
interface Held {
  /** what it was pointing at when it was pressed */
  target: Target
  /** Grip position in free roam, otherwise the end of the pointing ray. */
  from: Vector3
  end: Vector3
  pulling: boolean
  seconds: number
}

/**
 * What the hands of someone with a headset do. The trigger, or a pinch, goes to what they point at or presses it. The grip, or
 * a pinch that pulls, takes hold of the scene. Two hands change its size.
 */
export function hands(app: App, menu: Panel) {
  const { stage } = app, { rig, headset, renderer } = stage, { xr } = renderer, { home } = headset.seat
  const held = new Map<XRInputSource, Held>()
  const drag = new WorldDrag(headset.seat)
  let roaming = rig.roam
  let piloting = false
  const names = planetNames(app)
  const throwing = throwInVR(app, pointed)
  let down = new Set<string>(), lead = 0, apart = 0, across = 0
  let zoomed = false
  /** the hand that flies the ship from behind, towards where it points */
  let pilotHand: Hand | undefined
  let flown: ReturnType<typeof survey>

  const rays = [0, 1].map(() => {
    const beam = new Mesh(new CylinderGeometry(0.0009, 0.0009, 1, 6, 1, true).translate(0, 0.5, 0).rotateX(-Math.PI / 2), new MeshBasicMaterial({ vertexColors: true, blending: AdditiveBlending, transparent: true, depthWrite: false, depthTest: false }))
    // it fades out towards its end
    const { position } = beam.geometry.attributes
    beam.geometry.setAttribute('color', new BufferAttribute(new Float32Array(Array.from({ length: position!.count }, (_, i) => [1, 1, 1].map((c) => c * (position!.getZ(i) < -0.5 ? 0.12 : 0.75))).flat()), 3))
    const grip = new Mesh(new SphereGeometry(0.008, 24, 16), new MeshBasicMaterial({ color: '#d9d4cc' }))
    const dot = new Mesh(new SphereGeometry(1, 12, 8), new MeshBasicMaterial({ depthTest: false, depthWrite: false, transparent: true }))
    beam.renderOrder = menu.mesh.renderOrder + 2
    dot.renderOrder = beam.renderOrder + 1
    const group = new Group()
    group.add(beam, grip)
    home.add(group, dot)
    return { group, beam, dot, on: null as Target }
  })
  // a ring around the world being pointed at, and its name
  const ring = new Mesh(new PlaneGeometry(2, 2), paint({
    vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 vAt; void main() { float r = length(vAt), w = fwidth(r); gl_FragColor = vec4(vec3(1.0, 0.62, 0.30) * 0.9 * (1.0 - smoothstep(w, 2.0 * w, abs(r - 0.94))), 1.0); }',
    blending: AdditiveBlending, transparent: true, depthTest: false, depthWrite: false,
  }))
  ring.renderOrder = 99
  const tag = new Board(renderer, 560, 88, 1)
  tag.mesh.geometry.translate(0.5, 0, 0)
  home.add(ring, tag.mesh)

  const deck = deckInput(app, menu)
  const menuTriggers = new WeakSet<XRInputSource>()
  let armed = false
  let nextRumble = 0, lastWarning: Weapons['warningSource']
  let pilot = app.ship, seat = app.ship?.interior, eva = seat?.eva, shuttle = app.ship?.mothership, neutral = false
  const stop = () => {
    if (app.ship?.interior) app.ship.interior.stop()
    else app.ship?.stop()
  }
  const wheel = new Map<XRInputSource, { angle: number; steer: number }>()
  let rail: XRInputSource | undefined
  // A grip can stay down across several trigger presses.
  const toolPress = new Map<XRInputSource, ToolTarget>()
  let toolGrip: XRInputSource | undefined
  let menuWasOpen = false

  function toolHand({ source }: Hand) {
    const tools = app.ship?.interior?.tools, side = source.handedness
    if (!tools?.active || menu.open || !headset.visible || app.ship?.paused || source === rail || side === 'none') return
    if (!tools.held || tools.hand === side) return side
  }

  let toolMissing = 0
  function resetTools() {
    toolMissing = 0
    toolPress.clear()
    toolGrip = undefined
    const tools = app.ship?.interior?.tools
    if (tools?.held) tools.stow()
  }

  function trackTools(dt: number) {
    const tools = app.ship?.interior?.tools
    for (const source of toolPress.keys()) {
      const hand = headset.hands.find(h => h.source === source)
      if (!hand || !toolHand(hand)) toolPress.delete(source)
    }
    if (!tools?.held) { toolGrip = undefined; toolMissing = 0; return }
    if (toolGrip?.handedness !== tools.hand) toolGrip = undefined
    const hand = headset.hands.find(h => toolGrip ? h.source === toolGrip : h.source.handedness === tools.hand)
    // A latched tool survives a brief tracking gap. A grip relies on a continuous squeeze.
    if (!hand) {
      toolMissing += dt
      if (toolGrip || toolMissing > 1) resetTools()
      return
    }
    toolMissing = 0
    if (toolHand(hand)) tools.point(hand.at, hand.ahead)
  }

  function resetRail() {
    app.ship?.interior?.suit.holds.reset()
    rail = undefined
  }

  function releaseRail(source: XRInputSource, deliberate: boolean) {
    if (source !== rail) return
    const holds = app.ship?.interior?.suit.holds
    if (holds?.tracked) {
      if (deliberate && !menu.open && headset.visible && !app.ship?.paused) holds.toggle()
      else holds.reset()
    }
    rail = undefined
  }

  function trackRail() {
    const v = app.ship?.interior
    // Drop a physical grip on opening the menu, but allow a subsequent Grab rail menu action.
    const opening = menu.open && !menuWasOpen
    menuWasOpen = menu.open
    if (!v?.eva || opening && rail || v.ship.paused || !headset.visible) return resetRail()
    if (rail) {
      const hand = headset.hands.find(h => h.source === rail)
      if (!hand || !v.suit.holds.tracked) releaseRail(rail, false)
      else v.suit.holds.track(hand.wrist ?? hand.touch)
    }
  }

  function rim(hand: Hand) {
    const ship = app.ship, column = stage.vessel?.landscape.steeringColumn
    if (!ship?.grabWheel || !ship.driving || ship.driving.chase || ship.walker?.map || menu.open || !column) return
    const p = column.worldToLocal(home.localToWorld(V.copy(hand.touch)))
    const r = Math.hypot(p.x, p.y)
    if (r < 0.055 || Math.hypot(r - RIM, p.z) > (wheel.has(hand.source) ? 0.32 : 0.115)) return
    return Math.atan2(-p.y, p.x)
  }
  function grab(hand: Hand) {
    const v = app.ship?.interior
    if (v?.tools.held && v.tools.hand === hand.source.handedness) return false
    if (!menu.open && !neutral && v?.suit.holds.grab(hand.touch, hand.wrist)) {
      // The newest grip takes the load. Keep the old squeeze consumed until its button comes up.
      rail = hand.source
      if (!rail.hand) deck.consumed.set(rail, true)
      pulse(rail, .4, 22)
      return true
    }
    const angle = rim(hand)
    if (angle === undefined) return false
    wheel.set(hand.source, { angle, steer: app.ship!.driving!.helm })
    pulse(hand.source, 0.35, 18)
    return true
  }
  function steerWheel() {
    let total = 0
    for (const [source, held] of wheel) {
      const hand = headset.hands.find(h => h.source === source)
      const angle = hand && rim(hand)
      if (angle === undefined) { wheel.delete(source); continue }
      const d = angle - held.angle
      held.angle = angle
      held.steer = Math.max(-1, Math.min(1, held.steer + Math.atan2(Math.sin(d), Math.cos(d)) / LOCK))
      total += held.steer
    }
    return wheel.size ? total / wheel.size : undefined
  }
  const anchor = (hand: Hand) => rig.roam && !hand.source.hand ? hand.touch : V.copy(hand.at).addScaledVector(hand.ahead, 1.2)

  function resetPull() {
    held.clear()
    apart = 0
    drag.stop()
  }

  /** What a hand points at, and how far away that is. */
  function pointed({ at, ahead }: Hand) {
    home.updateMatrixWorld()
    const from = V.copy(at).applyMatrix4(home.matrixWorld), way = W.copy(ahead).transformDirection(home.matrixWorld)
    return names.at(from, way) ?? worldAt(app, SLACK, (d) => {
      const range = T.subVectors(d.rel, from).length()
      return { away: T.angleTo(way), radius: Math.asin(Math.min(1, d.size / range)) }
    })
  }

  function aim(hand: Hand): { target: Target; range: number; spot?: boolean } {
    const { at, ahead } = hand
    const hit = menu.hit(at, ahead, hand.source)
    if (hit) return { target: hit.button && { button: hit.button }, range: hit.range }
    if (headset.watching) return { target: null, range: REACH }
    if (app.ship) {
      if (app.ship.planning) return { target: null, range: REACH }
      if (app.ship.interior && !menu.open) {
        const side = toolHand(hand)
        if (side) {
          const tool = app.ship.interior.tools.pick(at, ahead)
          if (tool) return { target: { tool: tool.key, hand: side }, range: tool.range }
        }
        const visitor = app.ship.interior, crew = visitor.station.near
        if (crew) {
          const to = V.set(crew.x, 0, crew.z).sub(visitor.position).sub(W.copy(at).applyEuler(visitor.angles))
          const ray = W.copy(ahead).applyEuler(visitor.angles)
          const range = to.dot(ray)
          if (range > 0) {
            to.addScaledVector(ray, -range)
            if (Math.hypot(to.x, to.z) < .41 && Math.abs(to.y) < .7) return { target: { talk: crew.id }, range }
          }
        }
        const hit = visitor.pick(at, ahead)
        return { target: hit ?? null, range: hit?.range ?? REACH }
      }
      if (app.ship.walker?.map) {
        const map = stage.vessel?.fieldMap.hit(at, ahead)
        return { target: map ? { map } : null, range: map?.range ?? REACH }
      }
      if (app.ship.chase) return { target: null, range: app.ship.inspecting ? REACH : SIGHT }
      const touch = deck.grabs.get(hand.source) ?? deck.hit(hand)
      return touch ? { target: { deck: touch }, range: touch.range } : { target: null, range: REACH }
    }
    if (throwing.source) return { target: null, range: REACH }
    if (survey()) return { target: null, range: SIGHT }
    if (app.aiming) {
      const range = throwing.range(hand)
      return { target: null, range: range ?? REACH, spot: range !== null }
    }
    const world = pointed(hand)
    // the ring shows what is meant; the ray need not reach that far
    return { target: world && (world !== app.focus || app.wide) ? { world } : null, range: REACH }
  }

  function press(target: Target, source: XRInputSource) {
    if (!target) return
    if ('button' in target) {
      if (throwing.source) throwing.end(throwing.source, false)
      menu.press(target.button, source.handedness === 'none' ? undefined : source.handedness)
    } else if ('talk' in target) menu.show(true)
    else if ('station' in target) app.ship?.interior?.use(target.station)
    else if ('map' in target) app.ship?.walker?.map?.pick(target.map.u, target.map.v)
    else if ('world' in target) void app.visit(target.world)
  }

  xr.addEventListener('sessionstart', () => {
    const session = xr.getSession()!, find = (e: XRInputSourceEvent) => headset.hands.find((h) => h.source === e.inputSource)
    down = new Set()
    deck.reset()
    resetPull()
    if (app.ship) stage.vessel!.inputs.seat(app.ship)
    menu.show(!app.ship || !!app.ship.interior || !!app.ship.planning)
    const hold = (hand: Hand, target: Target, pulling: boolean) => {
      drag.stop()
      const start = anchor(hand)
      held.set(hand.source, { target, from: start.clone(), end: start.clone(), pulling, seconds: 0 })
    }
    session.addEventListener('selectstart', (e) => {
      const hand = find(e)
      if (!hand || throwing.source === hand.source || session.visibilityState !== 'visible') return
      const { target, range, spot } = aim(hand)
      // A menu action can hide the panel on selectstart, before the trigger comes back up.
      if (menu.open && !hand.source.hand) menuTriggers.add(hand.source)
      const { walker } = app.ship ?? {}
      if (target && 'tool' in target) {
        toolPress.set(hand.source, target)
        pulse(hand.source, .4, 20)
        return
      }
      if (hand.source.hand && grab(hand)) return
      if (walker && !walker.vehicle && !walker.map && !menu.open && !hand.source.hand && hand.source.handedness === 'right') {
        if (walker.action) app.ship?.interact()
        else walker.binoculars()
        return
      }
      if (target && 'deck' in target) {
        menuTriggers.add(hand.source)
        return deck.begin(hand, target.deck, false)
      }
      if (hand.source.hand && hand.source.handedness === 'right' && app.ship?.weapons.selected && !app.ship.interior && !menu.open && !target) {
        app.ship.weapons.fire(true, 'pinch')
        return
      }
      if (spot) {
        resetPull()
        pulse(hand.source, 0.4, 20)
        throwing.begin(hand, range)
        return
      }
      if (target) pulse(hand.source, 0.5, 20)
      if (hand.source.hand) hold(hand, target, false)
      else press(target, hand.source) // at once, as the finger is sure of itself
    })
    // a pinch counts once it is over, as it may yet turn into a pull; if the hand is lost, only its end is announced
    session.addEventListener('select', (e) => {
      const target = toolPress.get(e.inputSource)
      if (target) {
        toolPress.delete(e.inputSource)
        const hand = find(e)
        if (hand && same(target, aim(hand).target)) app.ship?.interior?.tools.use(target.tool, target.hand)
        return
      }
      if (e.inputSource.hand) releaseRail(e.inputSource, true)
      deck.release(e.inputSource)
      if (e.inputSource.hand) deck.pinch(e.inputSource)
      if (throwing.source === e.inputSource) {
        pulse(e.inputSource, 0.6, 32)
        return throwing.end(e.inputSource, true)
      }
      const h = e.inputSource.hand && held.get(e.inputSource)
      if (h && !h.pulling) {
        const walker = app.ship?.walker
        if (walker && walker.magnification > 1) {
          if (e.inputSource.handedness === 'left') walker.cycleZoom()
          else walker.binoculars()
        } else if ((app.ship || survey()) && !h.target) menu.show(!menu.open)
        else press(h.target, e.inputSource)
      }
    })
    session.addEventListener('selectend', (e) => {
      toolPress.delete(e.inputSource)
      if (e.inputSource.hand) releaseRail(e.inputSource, false)
      if (e.inputSource.hand && e.inputSource.handedness === 'right') app.ship?.weapons.fire(false, 'pinch')
      if (e.inputSource.hand) wheel.delete(e.inputSource)
      deck.end(e.inputSource, false)
      throwing.end(e.inputSource, false)
      if (e.inputSource.hand) held.delete(e.inputSource)
    })
    session.addEventListener('squeezestart', (e) => {
      const hand = find(e)
      if (!hand || session.visibilityState !== 'visible') return
      if (hand.source.hand && app.ship?.interior?.eva) return
      if (app.ship) {
        const tools = app.ship.interior?.tools
        if (tools?.active && !tools.held && !neutral) {
          const { target } = aim(hand)
          if (target && 'tool' in target && target.tool.startsWith('Take ')) {
            tools.use(target.tool, target.hand)
            if (tools.held && tools.hand === target.hand) {
              toolGrip = hand.source
              deck.consumed.set(toolGrip, true)
              pulse(toolGrip, .4, 22)
            }
            return
          }
        }
        if (grab(hand)) return
        const handle = deck.hit(hand)
        if (handle) deck.begin(hand, handle, true)
      } else if (!throwing.source && !survey()) hold(hand, null, true)
    })
    // A cancelled squeeze (e.g. lost tracking) sends only squeezeend.
    session.addEventListener('squeeze', (e) => {
      if (!e.inputSource.hand) releaseRail(e.inputSource, true)
      if (rig.roam && held.size === 1 && held.delete(e.inputSource)) drag.release()
    })
    session.addEventListener('squeezeend', (e) => {
      if (toolGrip === e.inputSource) {
        const tools = app.ship?.interior?.tools
        if (tools?.held && tools.hand === toolGrip.handedness) tools.stow()
        toolGrip = undefined
      }
      if (!e.inputSource.hand) releaseRail(e.inputSource, false)
      wheel.delete(e.inputSource)
      deck.end(e.inputSource, true)
      if (held.delete(e.inputSource)) drag.stop()
    })
    session.addEventListener('visibilitychange', () => {
      if (session.visibilityState === 'visible') return
      resetTools()
      resetRail()
      rig.roam?.stop()
      rest()
      stop()
      stage.vessel?.audio.silence(true)
      app.score?.silence()
      wheel.clear()
      deck.reset()
      resetPull()
      if (throwing.source) throwing.end(throwing.source, false)
    })
    session.addEventListener('end', () => {
      if (app.ship?.walker?.polar) app.ship.walker.polar.headYaw = 0
      resetTools()
      resetRail()
      resetPull()
      wheel.clear()
      stop()
      if (app.ship) app.ship.prefersChase = false
      if (app.encounter) app.encounter.local.craft = undefined
      deck.reset()
      if (throwing.source) throwing.end(throwing.source, false)
      if (app.aiming) void app.aim(null)
      stage.hovered = null
    })
  })

  /** Turn, translate or scale the scene with whatever holds it. */
  function pull(dt: number) {
    if (headset.watching) return
    let first: Hand | undefined, second: Hand | undefined
    for (const source of held.keys()) {
      const hand = headset.hands.find(h => h.source === source)
      if (!hand) {
        held.delete(source)
        drag.stop()
      } else if (!first) first = hand
      else second = hand
    }
    if (!first) {
      apart = 0
      if (rig.roam) drag.coast(rig.roam, dt)
      return
    }
    if (second) {
      held.forEach(h => h.pulling = true)
      const between = V.subVectors(second.at, first.at), distance = Math.max(0.03, between.length()), angle = Math.atan2(between.x, between.z)
      if (apart) {
        rig.zoom(apart / distance)
        rig.turn(((angle - across + 3 * Math.PI) % (2 * Math.PI)) - Math.PI, 0)
      }
      apart = distance
      across = angle
      return
    }
    const h = held.get(first.source)!, now = anchor(first), moved = W.subVectors(now, h.end)
    h.end.copy(now)
    // Re-anchor the remaining grip after a two-hand zoom.
    if (apart) { apart = 0; return }
    if (!h.pulling && now.distanceTo(h.from) <= PULL) return
    h.pulling = true
    if (rig.roam && !first.source.hand) drag.pull(rig.roam, moved, dt)
    else rig.turn(moved.x * TURN, -moved.y * TURN)
  }

  /** Asteria on a visit to an encounter, seen from behind. */
  const survey = () => app.encounter?.local.craft

  function rest() {
    const craft = survey()
    if (!craft) return
    craft.course = undefined
    craft.pitch = craft.yaw = 0
  }

  /** Take the helm of a survey in the view chosen last, and remember another one. */
  function takeHelm() {
    const visit = app.encounter, { settings } = flightControls()
    if (visit?.local.helm) {
      if (visit.local.craft === undefined) visit.seat(settings.chase)
      else if (!!visit.local.craft !== settings.chase) flightControls().adjust({ chase: !!visit.local.craft })
    }
    if (flown === survey()) return
    flown = survey()
    // Grips and triggers that are still down mean something else in the other view.
    resetPull()
    rig.roam?.stop()
    for (const { source } of headset.hands) menuTriggers.add(source)
  }

  /** Fly the ship from behind to where a hand points, as long as it holds the trigger or a pinch. */
  function point(ship: Ship, hand: Hand, power: number) {
    pilotHand = hand
    const course = ship.course = hand.ahead.clone().applyQuaternion(ship.view)
    // in warp the stick sets the speed
    if (!ship.drive.active) ship.thrust.copy(course).applyQuaternion(Q.copy(ship.attitude).invert()).multiplyScalar(power)
  }

  /** A held pinch, unless it began on something. */
  function pinching(dt: number) {
    let found: Hand | undefined
    for (const [source, h] of held) {
      if (!source.hand || h.target) continue
      const hand = headset.hands.find(at => at.source === source)
      if (hand && (h.seconds += dt) >= HOLD) {
        h.pulling = true
        found ??= hand
      }
    }
    return found
  }

  let untracked = 0
  function sticks(dt: number) {
    let x = 0, y = 0, lift = 0
    let firing = false
    let pitch = 0, yaw = 0, roll = 0, boost = false, brake = false
    const { ship } = app
    const now = new Set<string>(), { hands } = headset
    const weapons = !!ship?.weapons.selected && !ship.interior
    const swap = !!ship && !ship.walker && !ship.interior && !ship.surveying && !ship.planning && stage.vessel!.inputs.settings.swapSticks
    const steering = steerWheel()
    pilotHand = undefined
    if (ship) ship.course = undefined
    const craft = survey()
    const pointing = !headset.watching && (!!craft && !menu.open || !!ship?.chase && !menu.open && !ship.paused && !ship.inspecting && !ship.docking?.manual && !ship.secured)
    let guide = pointing ? pinching(dt) : undefined, power = 1
    if (!ship && !craft && !headset.watching && hands.length && hands.every((h) => h.source.hand)) menu.show(true) // they have no button to bring it back with
    // the first two axes are for touchpads, which these controllers do not have
    for (const source of xr.getSession()!.inputSources) {
      const { gamepad, handedness, hand } = source
      if (!gamepad || hand) continue
      if (headset.watching) {
        if (gamepad.buttons[4]?.pressed) now.add(`${handedness} 4`)
        menuTriggers.add(source) // a trigger that is still down afterwards should not fly the ship
        continue
      }
      const tracked = hands.find(h => h.source === source)
      if (!tracked) {
        // The emergency button still works with a missing controller pose.
        if (ship?.interior?.eva && gamepad.buttons[5]?.pressed) now.add(`${handedness} 5`)
        if (ship && gamepad.buttons[0]?.value) menuTriggers.add(source)
        continue
      }
      if (ship) {
        const capture = deck.grabs.get(source)
        const right = handedness === 'right'
        if (right !== swap) {
          const vertical = -stick(gamepad.axes[3] ?? 0)
          const across = -stick(gamepad.axes[2] ?? 0)
          const clicked = gamepad.buttons[3]?.pressed
          if ((ship.interior?.eva || ship.interior?.station.floating) && !clicked) lift = vertical
          else pitch = vertical
          if (clicked && (ship.interior?.eva || !ship.walker && !ship.manualArcade)) roll = across
          else yaw = across
          if (clicked) now.add('right stick')
        } else {
          x = stick(gamepad.axes[2] ?? 0)
          y = stick(gamepad.axes[3] ?? 0)
          if (gamepad.buttons[3]?.pressed) now.add('left stick')
        }
        if (right) boost = !deck.consumed.get(source) && !wheel.has(source) && !!gamepad.buttons[1]?.pressed
        else {
          brake = !deck.consumed.get(source) && !wheel.has(source) && !!gamepad.buttons[1]?.pressed
          if (steering !== undefined && gamepad.buttons[0]?.pressed) brake = true
        }
        const trigger = stick(gamepad.buttons[0]?.value ?? 0)
        if (!trigger) menuTriggers.delete(source)
        else if (ship.interior || menu.open || !headset.visible || ship.paused || ship.inspecting || right && armed !== weapons ||
          capture || deck.consumed.has(source) || deck.hit(tracked)) menuTriggers.add(source)
        else if (!menuTriggers.has(source)) {
          if (right && weapons) firing = trigger > 0.2
          else if (pointing) {
            if (!guide || trigger > power) { guide = tracked; power = trigger }
          }
          else lift += (right ? 1 : -1) * trigger
        }
        if (right && weapons && !menu.open && gamepad.buttons[4]?.pressed) lift += 1
      } else if (craft) {
        const trigger = stick(gamepad.buttons[0]?.value ?? 0)
        if (!trigger) menuTriggers.delete(source)
        else if (!pointing || !headset.visible) menuTriggers.add(source)
        else if (!menuTriggers.has(source) && (!guide || trigger > power)) { guide = tracked; power = trigger }
        const right = handedness === 'right'
        if (right) boost = !!gamepad.buttons[1]?.pressed
        if (right !== flightControls().settings.swapSticks) {
          yaw = -stick(gamepad.axes[2] ?? 0)
          pitch = -stick(gamepad.axes[3] ?? 0)
        } else {
          x = stick(gamepad.axes[2] ?? 0)
          y = stick(gamepad.axes[3] ?? 0)
        }
      } else if (handedness === 'right') {
        yaw = stick(gamepad.axes[2] ?? 0)
        pitch = -stick(gamepad.axes[3] ?? 0)
      } else {
        x = stick(gamepad.axes[2] ?? 0)
        y = stick(gamepad.axes[3] ?? 0)
      }
      for (const i of [4, 5]) if (gamepad.buttons[i]?.pressed) now.add(`${handedness} ${i}`)
    }
    armed = weapons
    untracked = ship?.interior?.eva && !hands.length && headset.visible && !ship.paused ? untracked + dt : 0
    if (untracked >= 4) ship?.interior?.suit.recall()
    if (ship && !headset.visible) { down = now; return stop() }
    for (const key of now) if (!down.has(key)) {
      if (headset.watching) {
        menu.show(!menu.open)
        continue
      }
      if (ship?.interior) {
        const v = ship.interior
        if (key.endsWith('4')) menu.show(!menu.open)
        else if (v.eva && key === 'left stick') v.use('Helmet light')
        else if (v.eva && key.endsWith('5')) { v.use('Return to hatch'); menu.show(ship.paused) }
        else if (key.endsWith('5') && !v.seatBlocked) { ship.changeSeat(); menu.show(false) }
      } else if (ship?.walker?.map) {
        if (key.endsWith('4')) menu.show(!menu.open)
        else if (key.endsWith('5')) { ship.toggleMap(); menu.show(false) }
      } else if (ship?.planning) {
        if (key.endsWith('5')) ship.finishBurn(false)
        else if (key.endsWith('4')) menu.show(true)
      } else if (ship?.surveying) {
        if (key.endsWith('4')) menu.show(!menu.open)
        else if (key.endsWith('5')) ship.closeSurvey()
      } else if (ship && !ship.walker && key === 'left 5') {
        stage.vessel!.inputs.switchView(ship)
        // A trigger that is still down means something else in the other view.
        for (const { source } of hands) menuTriggers.add(source)
        guide = undefined
        lift = 0
      }
      else if (weapons && (key === 'right 4' || key === 'right 5')) {
        if (!menu.open && key === 'right 5') ship!.weapons.cycle()
      } else if (ship?.manualArcade && menu.open && key.endsWith('stick')) continue
      else if (key === 'left stick' && ship?.weapons.drill) {
        if (!menu.open) ship.weapons.nextTarget()
      }
      else if (key === 'left stick' && ship?.weapons.selected === LANCE) {
        if (!menu.open) ship.select(1)
      }
      else if (key === 'left stick') {
        if (ship?.driving) ship.driving.lights = !ship.driving.lights
        else if (ship?.walker) ship.suit.lamp = !ship.suit.lamp
        else ship?.toggleWarp()
      } else if (key === 'right stick' && (ship?.walker?.sub || ship?.walker?.polar) && !menu.open) ship.interact(true)
      else if (key === 'right stick' && ship?.driving) ship.roverView()
      else if (key === 'right stick' && ship?.manualArcade) ship.faceTarget()
      else if (key === 'right stick') ship?.hop()
      else if (key.endsWith('4')) menu.show(!menu.open)
      else if (ship?.walker && ship.walker.magnification > 1) ship.walker.binoculars()
      else if (ship?.walker) ship.walk()
      else if (ship) { void app.pilot(); menu.show(true) }
      else if (key === 'left 5' && app.encounter?.local.helm) {
        app.encounter.seat(!craft)
      }
      else if (app.encounter || app.roaming && app.guided) {
        if (app.roaming) void app.toggleRoam()
        else app.leaveEncounter()
        menu.show(true)
      }
      else void app.overview()
    }
    down = now
    if (ship) {
      ship.wristMenu = menu.open
      if (ship.interior || menu.open || ship.paused || ship.inspecting) ship.weapons.release()
      else {
        ship.weapons.fire(firing, 'controller')
        if (!hands.some(h => h.source.hand && h.source.handedness === 'right')) ship.weapons.fire(false, 'pinch')
      }
      if (ship !== pilot) stage.vessel!.inputs.seat(ship)
      if (ship !== pilot || ship.interior !== seat || ship.interior?.eva !== eva || ship.mothership !== shuttle) {
        neutral = !!seat || !!ship.interior || shuttle !== ship.mothership || !!pilot && ship !== pilot
        pilot = ship
        shuttle = ship.mothership
        seat = ship.interior
        eva = seat?.eva
        seat?.stop()
        deck.reset()
      }
      if (neutral) {
        if (x || y || lift || yaw || pitch || roll || brake || boost) return
        neutral = false
      }
      if (ship.interior) {
        const v = ship.interior
        if (menu.open || v.eva && ship.paused) {
          neutral = v.eva || v.station.aboard
          return v.stop()
        }
        const gaze = V.set(0, 0, -1).applyQuaternion(headset.orientation)
        const angle = Math.atan2(-gaze.x, -gaze.z)
        v.move.set(x * Math.cos(angle) + y * Math.sin(angle), v.eva || v.station.floating ? lift : 0, y * Math.cos(angle) - x * Math.sin(angle))
        v.turn.set(v.eva ? pitch : 0, yaw, v.eva ? roll : 0)
        v.fast = boost
        if (v.eva || v.station.floating) v.suit.brake = brake
        deck.apply(ship)
        return
      }
      if (ship.walker && (ship.walker.map || ship.walker.magnification > 1)) {
        if (Math.abs(pitch) < 0.25) zoomed = false
        if (!zoomed && Math.abs(pitch) > 0.65) {
          ship.walker.zoom(pitch)
          zoomed = true
        }
        if (ship.walker.map) return
      } else zoomed = false
      if (ship.planning) return deck.reset()
      if (ship.docking?.manual) {
        if (menu.open) ship.thrust.setScalar(0)
        else ship.thrust.set(x, Math.max(-1, Math.min(1, lift + pitch)), y)
        ship.turn.setScalar(0)
        ship.brake = brake
        ship.boost = boost
        deck.apply(ship)
        return
      }
      if (ship.golf) {
        if (yaw || pitch) ship.golf.nudge(-yaw * dt * 0.5, pitch * dt * 0.4)
        deck.apply(ship)
        return
      }
      if (ship.surveying) {
        stage.vessel?.hologram.rotate(-yaw * dt * 1.7, -pitch * dt * 1.7)
        if (y) stage.vessel?.hologram.zoom(Math.exp(y * dt * 2.2))
        deck.apply(ship)
        return
      }
      if (ship.external && ship.inspecting) {
        ship.look(yaw * dt, pitch * dt, Math.exp(y * dt))
        x = y = pitch = yaw = roll = 0
      }
      if (ship.manualArcade && (menu.open || ship.paused || ship.inspecting)) {
        x = y = lift = pitch = yaw = 0
        brake = boost = false
      }
      if (ship.driving) {
        if (menu.open) return ship.stop()
        ship.thrust.set(steering ?? x, 0, y)
        ship.turn.set(0, yaw, 0)
      } else if (ship.walker) {
        const gaze = V.set(0, 0, -1).applyQuaternion(headset.orientation)
        const angle = Math.atan2(-gaze.x, -gaze.z)
        if (ship.walker.polar) ship.walker.polar.headYaw = angle
        if ((ship.walker.sub || ship.walker.rift || ship.walker.polar || ship.walker.scout) && (menu.open || ship.paused)) return ship.stop()
        ship.thrust.set(x * Math.cos(angle) + y * Math.sin(angle), ship.walker.flying ? pitch : 0, y * Math.cos(angle) - x * Math.sin(angle))
        ship.turn.set(0, yaw, 0)
      } else {
        ship.thrust.set(x, lift, y)
        ship.turn.set(pitch, yaw, roll)
        if (guide) point(ship, guide, power)
      }
      ship.boost = boost
      ship.brake = brake
      deck.apply(ship)
      return
    }
    if (throwing.source || !headset.visible) return
    if (craft !== survey()) return // they have just left it
    if (craft && rig.roam) {
      const { settings } = flightControls(), { input } = rig.roam
      craft.sensitivity = settings.sensitivity
      craft.pitch = gentle(settings.inverted ? -pitch : pitch) * 1.15 * craft.sensitivity
      craft.yaw = gentle(yaw) * 1.15 * craft.sensitivity
      craft.course = guide?.ahead.clone().applyQuaternion(craft.tail.attitude)
      pilotHand = guide
      if (craft.course) input.copy(craft.course).multiplyScalar(power)
      else input.set(x, 0, boost && !x && !y ? -1 : y).applyQuaternion(craft.hull)
      rig.roam.boost = boost
      return
    }
    const turn = dt * Math.PI / 3
    if (rig.roam) {
      rig.roam.input.set(x, pitch, y)
      if (yaw) rig.turn(yaw * turn, 0)
      return
    }
    if (x) rig.slide(x * dt * .5)
    if (y) rig.zoom(Math.exp(y * dt))
    if (yaw || pitch) rig.turn(-yaw * turn, pitch * turn)
  }

  /** Show the rays, and light up what they are on. */
  function show() {
    names.tick()
    const shot = throwing.tick()
    rays.forEach((ray, i) => {
      const { group, beam, dot } = ray, hand = headset.hands[i]
      group.visible = dot.visible = false
      if (!hand || (app.ship?.walker?.magnification ?? 1) > 1) return void (ray.on = null)
      const casting = shot?.source === hand.source
      const { target: on, range, spot } = casting || !app.ship && !survey() && held.get(hand.source)?.pulling
        ? { target: null, range: casting ? shot.range : REACH, spot: casting } : aim(hand)
      const side = toolHand(hand), tool = on && 'tool' in on
      const aiming = tool || side && app.ship?.interior?.tools.held
      if (rim(hand) !== undefined || !menu.open && !aiming && (rail === hand.source || app.ship?.interior?.suit.holds.near(hand.touch))) {
        dot.visible = true
        dot.position.copy(hand.touch)
        dot.material.color.set(rail === hand.source || wheel.has(hand.source) ? '#ffad4d' : '#81e7ff')
        dot.scale.setScalar(0.012)
        ray.on = null
        return
      }
      const contact = on && 'deck' in on ? on.deck : null
      const visitor = app.ship?.interior
      const station = visitor?.atLab || visitor?.station.near || visitor?.controls && (!visitor.eva || visitor.boarding || visitor.nearVisitor || visitor.nearRelay)
      const flying = pilotHand?.source === hand.source
      group.visible = !contact?.direct && (!app.ship || menu.open || !!app.ship.chase && !app.ship.inspecting || !!app.ship.walker?.map || !!station || !!contact || !!side)
      group.position.copy(hand.at)
      group.quaternion.setFromUnitVectors(AHEAD, hand.ahead)
      beam.scale.set(1, 1, range)
      dot.visible = !!spot || range !== REACH || !!tool || !!(app.ship && hand.source.hand)
      dot.material.color.set(spot && app.draft ? toneOf(app.draft) : tool ? '#81e7ff' : flying ? '#ffae5d' : contact ? stage.vessel?.arms.held.has(contact.control) ? '#ffae5d' : '#81e7ff' : INK)
      if (contact?.direct || (!group.visible && hand.source.hand)) dot.position.copy(hand.touch)
      else dot.position.copy(hand.at).addScaledVector(hand.ahead, range)
      dot.scale.setScalar((spot ? 0.009 : 0.005) * dot.position.distanceTo(headset.face))
      if (on && !same(on, ray.on)) {
        lead = i
        pulse(hand.source, 0.15, 8)
      }
      ray.on = on
    })
    // the hand that found something last goes first
    const targets = [rays[lead]!.on, rays[1 - lead]!.on].flatMap((t) => t ?? [])
    menu.mark(targets.flatMap((t) => ('button' in t ? [t.button] : []))[0] ?? null)
    stage.hovered = shot?.aim.plan?.target.id ?? targets.flatMap((t) => ('world' in t ? [t.world] : []))[0] ?? null
    ring.visible = tag.mesh.visible = stage.hovered !== null
    if (app.ship && stage.vessel) {
      const target = targets.flatMap((t) => 'deck' in t ? [t.deck] : [])[0]
      stage.vessel.arms.hover = target?.control ?? null
      stage.vessel.chart.hover = target?.control ?? null
      if (!target || target.control === 'Globe' || stage.vessel.arms.held.has(target.control)) return
      const name = typeof target.control === 'string' ? target.control : target.control.body.name
      tag.write(name, (ink) => {
        tag.line(name, 24, 46, 50, INK, 512)
        tag.ground(Math.min(tag.width, ink.measureText(name).width + 48), 88, 20)
      })
      tag.mesh.visible = true
      // Keep the label level in the seat, including when flying upside down.
      tag.mesh.quaternion.copy(headset.orientation)
      const offset = target.point.x > 0.2 ? -0.10 : -0.035
      tag.mesh.position.copy(target.point).add(V.set(offset, 0.068, 0).applyQuaternion(headset.orientation))
      tag.mesh.scale.setScalar(0.20)
      return
    }
    if (!stage.hovered) return
    const d = stage.get(stage.hovered), { name } = d.body
    home.worldToLocal(ring.position.copy(d.rel))
    const range = ring.position.distanceTo(headset.face), size = Math.max((d.size / headset.seat.metre) * 1.12, range * 0.018) / 0.94
    ring.scale.setScalar(size)
    ring.lookAt(home.localToWorld(V.copy(headset.face)))
    if (names.has(stage.hovered)) return void (tag.mesh.visible = false)
    tag.write(name, (ink) => {
      tag.line(name, 24, 46, 50, INK, 512)
      tag.ground(Math.min(tag.width, ink.measureText(name).width + 48), 88, 20)
    })
    const wide = range * 0.3 // whatever the distance, its letters are the same size to the eye
    tag.mesh.quaternion.copy(ring.quaternion)
    tag.mesh.scale.setScalar(wide)
    tag.mesh.position.copy(ring.position).add(V.set(size * 0.75 + range * 0.01, size * 0.75 + range * 0.02, 0).applyQuaternion(ring.quaternion))
  }

  function suspend() {
    toolPress.clear()
    if (toolGrip) resetTools()
    resetRail()
    deck.reset()
    wheel.clear()
    resetPull()
    rig.roam?.stop()
    rest()
    const ship = app.ship
    if (ship) {
      ship.wristMenu = true
      ship.weapons.release()
      ship.thrust.setScalar(0)
      ship.turn.setScalar(0)
      ship.course = undefined
      ship.boost = ship.brake = false
      ship.interior?.stop()
    }
  }

  function feedback(dt: number) {
    const { ship } = app, { vessel } = stage
    if (!ship || !vessel?.vibration || ship.paused || menu.open || !headset.visible) {
      // The wrist menu freezes the hit flash. Don't replay that impact on resume.
      lastWarning = ship?.weapons.hit ? ship.weapons.hits : undefined
      return
    }
    const guns = ship.weapons, warning = guns.warningSource
    if (guns.hit && warning === lastWarning) return
    if (warning !== lastWarning) nextRumble = 0
    lastWarning = warning
    const visitor = ship.interior
    const motor = visitor?.eva ? visitor.suit.returning :
      visitor && visitor.airlock.outer > 0 && visitor.airlock.outer < 1
    const rumble = motor ? .28 : vessel.rumble
    if (!warning && rumble <= 0.06) return
    if ((nextRumble -= dt) > 0) return
    nextRumble = warning ? guns.warningInterval : 0.14
    const pair = headset.hands.length === 2 && !headset.hands.some(h => h.source.hand)
    for (const { source } of headset.hands) {
      if (source.hand) continue
      if (warning) {
        const side = source.handedness === 'left' ? -1 : 1
        const weight = pair ? Math.max(0, Math.min(1, 0.62 + side * guns.warning.x)) : 1
        if (!weight) continue
        if (!guns.hit) pulse(source, weight * 0.35, 45)
        else if (guns.shieldHit) pulse(source, weight * 0.54, 75)
        else if (guns.shields) pulse(source, weight * 0.95, 160)
        else pulse(source, weight * 0.74, 110)
      } else pulse(source, 0.04 + 0.19 * rumble, 36 + 34 * rumble)
    }
  }

  return {
    suspend,
    get casting() { return !!throwing.source },
    tick(dt: number) {
      if (piloting !== !!app.ship || roaming !== rig.roam) {
        piloting = !!app.ship
        roaming = rig.roam
        if (piloting || app.encounter?.local.helm) menu.show(false)
        deck.reset()
        resetPull()
      }
      takeHelm()
      if (headset.aligning) return suspend()
      sticks(dt)
      trackRail()
      trackTools(dt)
      feedback(dt)
      if (!throwing.source && !app.ship && !survey()) pull(dt)
    },
    show,
  }
}

function same(a: NonNullable<Target>, b: Target) {
  if (!b) return false
  if ('deck' in a) return 'deck' in b && a.deck.control === b.deck.control
  if ('world' in a) return 'world' in b && a.world === b.world
  if ('talk' in a) return 'talk' in b && a.talk === b.talk
  if ('station' in a) return 'station' in b && a.station === b.station
  if ('tool' in a) return 'tool' in b && a.tool === b.tool && a.hand === b.hand
  if ('map' in a) return 'map' in b
  return 'button' in b && a.button.text === b.button.text && a.button.y === b.button.y
}

const AHEAD = new Vector3(0, 0, -1), Q = new Quaternion(), V = new Vector3(), W = new Vector3(), T = new Vector3()
const gentle = (axis: number) => axis * Math.sqrt(Math.abs(axis))
const stick = (axis: number) => Math.sign(axis) * Math.max(0, (Math.abs(axis) - 0.15) / 0.85)
