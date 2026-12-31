import { Euler, MathUtils, Vector3 } from 'three'
import { breach, instrumentHit } from './boarding.ts'
import { station as instrumentAt } from './investigation.ts'
import { LAB_ACTIONS, type LabAction } from './samples.ts'
import { hullDistance } from './plating.ts'
import { RELAY_RADIUS } from './ring-ice.ts'
import type { Ship } from './ship.ts'
import { Airlock, BOW, collar, HATCH, Spacewalk, TETHER_LENGTH } from './spacewalk.ts'
import { Station } from './station.ts'
import { VISITOR_RANGE } from './visitor.ts'
import { CRUST, VEIN, visitorDistance } from './visitor-shape.ts'
import { Tools } from './tools.ts'

const vertical = new Vector3(0, 1, 0), step = new Vector3()
const { clamp, smoothstep } = MathUtils

export const DECKS = ['Bridge', 'Observation', 'Engineering', 'Shuttle bay', 'Airlock', 'Science lab'] as const
export type Deck = typeof DECKS[number]
export const POWER = ['Simulation', 'Shields', 'Active cooling'] as const
export const BAY = ['Bay doors', 'Work lights', 'Launch Kestrel'] as const
export const LOCK_CONTROLS = ['Cycle out', 'Cycle in', 'Cancel cycle'] as const
const SUIT = ['Return to hatch', 'Helmet light', 'Stabilize', 'Grab rail', 'Push off', 'Mag boots', 'Follow hull', 'Reel in', 'Pay out'] as const
const INSPECTIONS = ['Set anchor', 'Chip blue seam', 'Chip copper crust', 'Inspect relay', 'Scan panel', 'Open panel', 'Read log', 'Take recorder', 'Scan object'] as const
const DIAGNOSTICS = ['Shield drill', 'Cooling drill', 'Scan panel', 'Open panel', 'Trace A', 'Trace B', 'Reconnect'] as const
function fieldControl(key: string): key is LabAction | typeof DIAGNOSTICS[number] | typeof INSPECTIONS[number] {
  return LAB_ACTIONS.some(action => action === key) || DIAGNOSTICS.some(action => action === key) || INSPECTIONS.some(action => action === key)
}
export type Control = LabAction | typeof DIAGNOSTICS[number] | typeof INSPECTIONS[number] | Deck | typeof POWER[number] | typeof BAY[number] | typeof LOCK_CONTROLS[number] | typeof SUIT[number]
export const DOOR = 2.62, LIFT = 6.4
export const LIFT_PANEL = { x: 0, z: 8.82, y: 0.1, width: 1.24, height: 1.23, top: 0.21, row: 0.164 }
export const CONSOLE = { ...LIFT_PANEL, row: 0.19, height: 1.04, z: -1.7, y: -0.07 }
export const ASSAY_PANEL = { ...CONSOLE, top: .808 }
export const DIAGNOSTIC_PANEL = { ...CONSOLE, x: 1.52, top: .65, row: .18 }
export const LOCK_PANEL = { x: 1.36, y: .07, z: -3.4, width: .57, height: 1.04, top: .22, row: .25 }
export const HANGAR = { ...CONSOLE, x: -2.35 }
const origin = new Vector3(), ray = new Vector3()
// At matched spin the object is fixed on the ship’s axis, 60 metres from the helm.
const rock = new Vector3(0, 0, BOW - VISITOR_RANGE), probe = new Vector3(), pole = new Vector3(0, 0, 1)

/** Metres relative to the captain's seated eye. Movement follows the deck, even in a banked turn. */
export class Interior {
  readonly position = new Vector3(0.86, 0.32, 0.59)
  readonly angles = new Euler(0, 0.32, 0, 'YXZ')
  readonly move = new Vector3()
  readonly turn = new Vector3()
  fast = false
  deck: Deck = 'Bridge'
  door = 0
  gate = 0
  lights = true
  open = false
  aperture = 0
  readonly airlock = new Airlock(this)
  readonly suit = new Spacewalk(this)
  readonly station = new Station(this)
  readonly tools = new Tools(this)
  eva = false
  destination?: Deck
  private transit = 0
  private readonly local = new Vector3()

  constructor(readonly ship: Ship) {}

  get boarding() { return this.eva && this.ship.missions.signal.locked }

  clearance(point: Vector3, normal?: Vector3) {
    const hull = hullDistance(point, normal, this.boarding)
    if (this.ship.ice) return this.ship.ice.suitGap(this.ship, point, hull, normal)
    if (this.ship.visitor.locked && point.z < hull - 12) {
      const phase = this.ship.visitor.phase
      probe.subVectors(point, rock).applyAxisAngle(pole, -phase)
      const gap = visitorDistance(probe)
      if (gap < hull) {
        if (normal) {
          visitorDistance(probe, normal)
          normal.applyAxisAngle(pole, phase)
        }
        return gap
      }
    }
    return hull
  }

  get nearVisitor() { return this.eva && this.ship.visitor.locked && this.position.z < -12 }
  get nearRelay() { return this.eva && this.ship.ice?.tracking && this.suit.distance > 3 }

  private get relay() {
    if (!this.nearRelay || this.suit.returning || this.ship.paused) return
    const { ice, echoes } = this.ship
    const to = ice!.fromHatch(this.ship, probe)
    const reachable = to.distanceTo(collar) <= TETHER_LENGTH + RELAY_RADIUS + 3
    to.sub(this.position)
    const gap = Math.max(0, to.length() - RELAY_RADIUS)
    const close = gap <= 3
    const tip = echoes.inspected ? 'Recording sealed. Return to hatch, then open Ops → Signal → Echoes of Saturn at the helm.'
      : close ? 'Inspect the relay to recover its recording.'
      : !reachable ? 'Out of tether range. Return to the helm and approach the signal.'
      : 'Follow the pulse. Move within 3 m to inspect the relay.'
    return { title: 'Echoes of Saturn', readout: gap.toFixed(1) + ' m to relay', tip,
      actions: close && !echoes.inspected ? ['Inspect relay'] : [] }
  }

  get anchored() { return this.nearVisitor && this.suit.boots.active }

  pull(dt: number) {
    // At a few million kilograms the pull is tiny, even near the surface.
    probe.subVectors(rock, this.position)
    const gravity = .0004 / Math.max(25, probe.lengthSq())
    this.suit.velocity.addScaledVector(probe.normalize(), gravity * dt)
  }

  private get outcrop() {
    if (!this.nearVisitor || this.suit.returning || this.ship.paused) return
    const p = probe.subVectors(this.position, rock).applyAxisAngle(pole, -this.ship.visitor.phase)
    const gap = visitorDistance(p)
    const vein = p.distanceTo(VEIN), crust = p.distanceTo(CRUST)
    const readout = this.anchored ? 'Anchored' : gap.toFixed(1) + ' m to surface'
    const actions: string[] = []
    const { cargo } = this.ship.samples
    let tip = 'Approach the blue seam or copper crust. Set an anchor within 2 m of the surface.'
    if (cargo) tip = cargo.core.world === 'visitor' ? 'Core sealed. Return to hatch and take the lift to Science lab.' : 'Canister full. Clear it in the science lab before sampling.'
    else if (this.anchored) {
      tip = 'Traverse with the movement controls. Blue seam ' + vein.toFixed(1) + ' m · Copper crust ' + crust.toFixed(1) + ' m.'
      if (vein < 3) actions.push('Chip blue seam')
      if (crust < 3) actions.push('Chip copper crust')
      if (actions.length) tip = 'One core fits in the case. Sample here or traverse to the other outcrop.'
    }
    if (this.anchored) actions.push('Release anchor')
    else if (gap <= 2) actions.push('Set anchor')
    return { title: 'The Visitor', readout, tip, actions }
  }

  get atLab() { return this.deck === 'Science lab' && this.position.z < 1.5 }

  get field() {
    if (this.atLab) return this.ship.samples.page
    if (this.station.aboard) return this.station.page
    if (this.boarding && !this.suit.returning && this.position.z < -17) {
      const p = this.local.subVectors(this.position, breach)
      const hold = p.z < -16
      if (Math.abs(p.x) < (hold ? 5 : 2.4) && Math.abs(p.y) < (hold ? 3.4 : 2.2) && p.z > -27)
        return this.ship.missions.story.page(p)
    }
    const relay = this.relay
    if (relay?.actions.length) return relay
    return this.outcrop ?? this.tools.page ?? relay
  }

  interact(key: string, hand?: Tools['hand']): void {
    if (!this.field?.actions.includes(key)) return
    if (this.atLab) return this.ship.samples.use(key)
    if (key === 'Inspect relay') return this.ship.echoes.inspect()
    if (key === 'Set anchor' || key === 'Release anchor') return this.use('Mag boots')
    if (key === 'Chip blue seam') return this.ship.samples.chip('Blue seam', VEIN)
    if (key === 'Chip copper crust') return this.ship.samples.chip('Copper crust', CRUST)
    if (this.station.aboard) return this.station.use(key)
    if (this.boarding && this.position.z < -17 && key !== 'Stow tool') this.ship.missions.story.use(key, this.local)
    else this.tools.use(key, hand)
  }

  get inLift() { return !this.eva && this.position.z >= LIFT + 0.4 }
  get location() { return this.station.aboard ? this.station.room : this.eva ? 'Spacewalk' : this.inLift ? 'Lift' : this.position.z > DOOR ? 'Passage' : this.deck }
  get seatBlocked() { return this.eva || !this.airlock.sealed }
  get originZ() { return this.deck === 'Airlock' ? BOW : 0 }

  get controls(): readonly Control[] | undefined {
    if (this.station.aboard) return
    if (this.eva) return SUIT
    if (this.location === 'Airlock') return LOCK_CONTROLS
    if (this.inLift) return DECKS
    if (this.position.z < 1.5 && this.deck === 'Engineering') return POWER
    if (this.location === 'Shuttle bay') return BAY
  }

  active(control: Control) {
    const s = this.ship.systems
    switch (control) {
      case 'Cycle out': return this.airlock.departing
      case 'Cycle in': return !this.airlock.departing && this.airlock.cycling
      case 'Return to hatch': return this.suit.returning
      case 'Helmet light': return this.suit.lamp
      case 'Stabilize': return this.suit.stable
      case 'Mag boots': return this.suit.boots.active
      case 'Follow hull': return this.suit.boots.active && this.suit.boots.follow
      case 'Grab rail': return this.suit.holds.active
      case 'Simulation': return s.simulation
      case 'Shields': return s.simulation && s.shields
      case 'Active cooling': return s.simulation && s.cooling
      case 'Bay doors': return this.open
      case 'Work lights': return this.lights
      case 'Launch Kestrel': return false
      default: return this.deck === control
    }
  }

  disabled(control: Control) {
    const fault = this.ship.systems.maintenance.fault
    if (control === 'Shields' && fault === 'shields' || control === 'Active cooling' && fault === 'cooling') return true
    switch (control) {
      case 'Cycle out': return !this.airlock.sealed || !!this.airlock.block
      case 'Cycle in': return this.airlock.outer !== 1 || this.position.z < HATCH + .45
      case 'Cancel cycle': return !this.airlock.canCancel || !this.airlock.departing && !!this.airlock.block
      case 'Return to hatch': return this.suit.returning
      case 'Grab rail': return this.ship.paused || this.suit.returning || !(this.suit.holds.active || this.suit.holds.available)
      case 'Push off': return this.ship.paused || !this.suit.holds.active
      case 'Follow hull': return !this.suit.boots.active
      case 'Mag boots': return this.ship.paused || this.suit.returning || !(this.suit.boots.active || this.suit.boots.available)
      case 'Reel in': return this.suit.returning || this.suit.atLimit(false)
      case 'Pay out': return this.suit.returning || this.suit.atLimit(true)
    }
    if (control === 'Launch Kestrel') return this.aperture !== 1 || !this.open || !!this.ship.launchBlock
    return !!this.destination || control === this.deck ||
      ((control === 'Shields' || control === 'Active cooling') && !this.ship.systems.simulation)
  }

  use(control: Control) {
    if (fieldControl(control)) return this.interact(control)
    if (!this.controls?.includes(control) || this.disabled(control)) return
    const s = this.ship.systems
    switch (control) {
      case 'Cycle out': this.airlock.cycle(true); break
      case 'Cycle in': this.airlock.cycle(false); break
      case 'Cancel cycle': this.airlock.cycle(!this.airlock.departing, true); break
      case 'Return to hatch': this.suit.recall(); break
      case 'Helmet light': this.suit.lamp = !this.suit.lamp; break
      case 'Stabilize':
        this.suit.stable = !this.suit.stable
        if (this.suit.stable) this.suit.drifting = this.suit.boots.follow = false
        break
      case 'Grab rail': this.suit.holds.toggle(); break
      case 'Push off': this.suit.holds.push(); break
      case 'Follow hull': this.suit.boots.follow = !this.suit.boots.follow; break
      case 'Mag boots':
        this.suit.holds.reset()
        this.suit.boots.toggle()
        break
      case 'Reel in': this.suit.reel(false); break
      case 'Pay out': this.suit.reel(true); break
      case 'Simulation': s.mode(!s.simulation); break
      case 'Shields': s.shields = !s.shields; break
      case 'Active cooling': s.cooling = !s.cooling; break
      case 'Bay doors': this.open = !this.open; break
      case 'Work lights': this.lights = !this.lights; break
      case 'Launch Kestrel': this.ship.launch(); break
      default: this.travel(control)
    }
  }

  /** Rays in seated viewing coordinates, including the metre-scale controller offset in VR. */
  pick(at: Vector3, ahead: Vector3) {
    const buttons = this.atLab ? this.ship.samples.page.actions : this.controls
    if (!buttons || this.destination) return
    origin.copy(at).applyEuler(this.angles).add(this.position)
    ray.copy(ahead).applyEuler(this.angles)
    if (this.eva) {
      if (this.relay?.actions.length) {
        const to = this.ship.ice!.fromHatch(this.ship, probe).sub(origin)
        const along = to.dot(ray)
        const chord = RELAY_RADIUS ** 2 - (to.lengthSq() - along * along)
        if (along > 0 && chord >= 0) return { station: 'Inspect relay', range: Math.max(0, along - Math.sqrt(chord)) } as const
        return
      }
      if (this.nearVisitor) {
        const actions = this.outcrop?.actions
        if (!actions?.length) return
        origin.sub(rock).applyAxisAngle(pole, -this.ship.visitor.phase)
        ray.applyAxisAngle(pole, -this.ship.visitor.phase)
        // Sample only the first visible face, including when a hand is offset from the eye.
        for (let range = 0; range < 3.5;) {
          probe.copy(origin).addScaledVector(ray, range)
          const gap = visitorDistance(probe)
          if (gap > .04) { range += gap * .7; continue }
          const station = actions.includes('Set anchor') ? 'Set anchor' :
            probe.distanceTo(VEIN) < 1 ? 'Chip blue seam' : probe.distanceTo(CRUST) < 1 ? 'Chip copper crust' : undefined
          if (station && actions.includes(station)) return { station, range } as const
          break
        }
        return
      }
      if (!this.boarding) return
      const hit = instrumentHit(origin, ray)
      if (!hit || hit.station !== instrumentAt(this.local.subVectors(this.position, breach))) return
      // Consequential choices require the labelled action, never a stray ray.
      const first = this.field?.actions[0]
      const station = INSPECTIONS.find(label => label === first)
      if (station) return { station, range: hit.range }
      return
    }
    const b = this.inLift ? LIFT_PANEL : this.atLab ? ASSAY_PANEL : this.deck === 'Airlock' ? LOCK_PANEL : this.deck === 'Shuttle bay' ? HANGAR : CONSOLE
    if (this.inLift ? ray.z <= 0 : ray.z >= 0) return
    const range = (b.z - origin.z) / ray.z
    const p = origin.addScaledVector(ray, range)
    if (buttons === POWER && range >= 0 && Math.abs(p.x - DIAGNOSTIC_PANEL.x) < DIAGNOSTIC_PANEL.width / 2) {
      const offset = DIAGNOSTIC_PANEL.y + DIAGNOSTIC_PANEL.height / 2 - p.y - DIAGNOSTIC_PANEL.top
      const station = this.field?.actions[Math.floor(offset / DIAGNOSTIC_PANEL.row)]
      if (station && fieldControl(station)) return { station, range }
      return
    }
    const y = b.y + b.height / 2 - p.y - b.top
    if (range < 0 || Math.abs(p.x - b.x) > b.width / 2 || y < 0) return
    const station = buttons[Math.floor(y / b.row)]
    if (station && !this.disabled(station)) return { station, range }
  }

  travel(to: Deck) {
    if (!this.inLift || this.destination || to === this.deck) return
    this.stop()
    this.destination = to
    this.transit = 1.65
  }

  stop() {
    this.station.stop()
    this.suit.brake = false
    this.move.setScalar(0)
    this.turn.setScalar(0)
    this.fast = false
  }

  look(yaw: number, pitch: number) {
    if (this.eva) return this.suit.look(yaw, pitch)
    this.angles.y += yaw
    this.angles.x = clamp(this.angles.x + pitch, -1.5, 1.5)
  }

  private width(z: number) {
    if (Math.abs(z - DOOR) < 0.48) return this.door * 0.86 - 0.2
    if (Math.abs(z - LIFT) < 0.35) return this.gate * 0.86 - 0.2
    if (z > DOOR) return z > LIFT ? 1.16 : 0.93
    if (this.deck === 'Bridge') return 1.06
    if (this.deck === 'Engineering' || this.deck === 'Science lab') return 2.76
    if (this.deck === 'Airlock') return z < HATCH + .55 ? .6 : 1.42
    if (this.deck === 'Shuttle bay') return 6.52
    return Math.min(3.5, 6.25 + z)
  }

  step(dt: number) {
    const { position: p, turn, angles } = this
    this.look(turn.y * dt * 1.65, turn.x * dt * 1.65)
    if (!dt) return
    this.tools.step(dt)
    if (this.eva) return this.suit.step(dt)
    if (this.station.aboard) return this.station.step(dt)
    const lock = this.deck === 'Airlock'
    if (lock) {
      this.airlock.step(dt)
      if (this.airlock.sealed) this.suit.oxygen = this.suit.battery = this.suit.propellant = 1
    }
    const slide = (z: number, amount: number, locked = false) =>
      clamp(amount + dt * (Math.abs(z - p.z) < 1.85 && !locked ? 2.8 : -2.8), 0, 1)
    this.door = slide(DOOR, this.door, !this.airlock.sealed)
    this.gate = slide(LIFT, this.gate, !!this.destination)
    this.aperture = clamp(this.aperture + (this.open ? dt : -dt) * 0.48, 0, 1)
    // The car stays still around the viewer. Swap the outside only with the doors fully closed.
    if (this.destination) {
      this.transit -= dt
      if (this.transit < 0.88 && !this.gate) this.deck = this.destination
      if (this.transit <= 0) this.destination = undefined
      return
    }
    if (!this.move.lengthSq()) return
    step.copy(this.move).clampLength(0, 1).multiplyScalar(dt * (this.fast ? 2.45 : 1.35)).applyAxisAngle(vertical, angles.y)
    // Resolve the two axes separately so a shoulder slides along the chair or a console.
    const width = this.width(p.z), bridge = this.deck === 'Bridge', bay = this.deck === 'Shuttle bay'
    const x = clamp(p.x + step.x, -width, width)
    if (bridge ? p.z >= 0.55 || Math.abs(x) >= 0.625 : !bay || p.z >= -0.98 || Math.abs(x) >= 4.8) p.x = x
    let front = -4.6
    if (bridge) front = Math.abs(p.x) < 0.625 ? 0.55 : -0.625
    if (bay) front = Math.abs(p.x) < 4.8 ? -0.98 : -13.1
    if (this.deck === 'Engineering' || this.deck === 'Science lab') front = -0.98
    if (lock) front = this.airlock.outer === 1 && this.airlock.departing
      ? this.airlock.unsafe ? Math.min(p.z, HATCH + .6) : HATCH : HATCH + .6
    const z = clamp(p.z + step.z, front, this.airlock.sealed ? 8.16 : 1.92)
    if (Math.abs(p.x) <= this.width(z)) p.z = z
    p.y = 0.32 + (bridge ? 0.075 * (1 - smoothstep(Math.hypot(p.x, p.z), 0.9, 1.24)) : 0)
    if (lock && p.z <= HATCH && !this.station.linked) this.suit.launch()
  }
}
