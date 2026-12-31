import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import type { Interior } from './interior.ts'
import { EXPEDITIONS, RESCUES } from './missions.ts'
import { HATCH } from './plating.ts'
import { percent } from './systems.ts'

export const CREW = [
  { id: 'fuel', name: 'Ren Ito', role: 'Fuel depot', x: -4.08, z: -14.2, habitat: false },
  { id: 'engineer', name: 'Jo Okafor', role: 'Engineering', x: 4.08, z: -14.2, habitat: false },
  { id: 'stores', name: 'Val Ortiz', role: 'Quartermaster', x: -12.65, z: -30.5, habitat: true },
  { id: 'science', name: 'Sam Chen', role: 'Research lead', x: 12.65, z: -30.5, habitat: true },
  { id: 'watch', name: 'Nia Rao', role: 'Watch officer', x: 4.35, z: -34, habitat: true },
] as const

const { clamp, smootherstep } = MathUtils
const up = new Vector3(0, 1, 0), axis = new Vector3(0, 0, 1), wish = new Vector3()
const bearing = new Matrix4(), tiltMatrix = new Matrix4(), north = new Vector3(), tilt = new Quaternion(), right = new Vector3(1, 0, 0)
const DOCK = -20.5, RIM = -24.5, TRIP = 5, CLEARANCE = .35
type Resident = typeof CREW[number]
function page(title: string, readout: string, tip: string, ...actions: string[]) {
  return { title, readout, tip, actions }
}

export function ringAngle(ut: number, stoppedSeconds = 0) {
  return ((ut * 86400 - stoppedSeconds) % 72) * Math.PI / 36
}

/** A continuous passage in airlock metres. Only the closed transfer car changes reference frames. */
export class Station {
  door = 0
  gate = 0
  rim = 0
  habitat = false
  transit = 0
  gravity = 0
  private readonly speed = new Vector3()
  private readonly frame = new Quaternion()
  private outward = true
  private receipt = ''
  private last?: Resident
  private task: 'idle' | 'sample' | 'compare' | 'report' | 'done' = 'idle'

  constructor(private readonly v: Interior) {}

  get linked() { return this.v.deck === 'Airlock' && !!this.v.ship.moored }
  get aboard() { return this.linked && this.v.position.z <= HATCH }
  get light() {
    const { ship } = this.v
    return ship.moored && ship.moored === ship.missions.light.port ? ship.missions.light : undefined
  }

  get floating() { return this.aboard && (!this.habitat || !!this.light?.blackout) && !this.transit }
  get inCar() { return this.v.position.z <= DOCK - CLEARANCE && this.v.position.z >= RIM + CLEARANCE }

  get attitude() {
    const { ship } = this.v
    if (!this.habitat) return ship.attitude
    // The panoramic display tracks the limb, sweeping around it with the wheel at 1×.
    // Stabilize the sweep at high time compression to avoid strobing in the headset.
    const { host, position } = ship.moored!
    const radius = position.distanceTo(host.position)
    // The failed tracker holds its original pitch as the planet grows in the window.
    const angle = this.light?.windowAngle ?? Math.asin(Math.min(1, host.body.radius / radius))
    north.copy(up).applyQuaternion(ship.attitude)
    bearing.lookAt(position, host.position, north)
    if (ship.rate === 1) bearing.multiply(tiltMatrix.makeRotationZ(ringAngle(ship.world.ut, this.light?.stoppedSeconds)))
    return this.frame.setFromRotationMatrix(bearing).multiply(tilt.setFromAxisAngle(right, angle))
  }

  observer(out: Vector3) {
    const { ship } = this.v
    if (this.habitat) {
      // The window occupies a segment of the 47 m wheel. Put its floor outwards.
      out.y -= 47
      out.z += 30.5 - ship.moored!.captureRange(ship) * 1000
      return out.applyAxisAngle(axis, ringAngle(ship.world.ut, this.light?.stoppedSeconds))
    }
    out.z -= this.v.originZ
    return out
  }

  get near() {
    if (!this.aboard || this.transit) return
    const { x, y, z } = this.v.position
    return CREW.find(c => c.habitat === this.habitat && (x - c.x) ** 2 + (y - .32) ** 2 + (z - c.z) ** 2 < 2.75 ** 2)
  }

  get room() {
    const { x, z } = this.v.position
    if (this.inCar) return 'Transfer lift'
    if (this.habitat) return x < -5.8 ? 'Crew quarters' : x > 5.8 ? 'Research lab' : 'Observation lounge'
    return z > -7.5 ? 'Docking spine' : x < -1.6 ? 'Hangar' : x > 1.6 ? 'Workshop' : 'Docks'
  }

  private get assignment() {
    const { ship } = this.v
    const jobs = this.near?.id === 'watch' ? RESCUES : EXPEDITIONS
    return jobs.find(j => j.port === ship.moored?.name && ship.missions.available(ship, j))
  }

  get page() {
    const { ship, position: p } = this.v
    const port = ship.moored!, { missions, systems, shuttle } = ship
    const title = port.name + ' · ' + this.room
    const light = this.light
    if (light) {
      const crew = this.near
      const clock = light.clock + ' · '
      if (crew) {
        const panel = light.page(crew.id)
        return { ...panel, readout: clock + panel.readout }
      }
      if (this.transit) return page(title, clock + 'Transfer lift', light.objective)
      if (this.inCar) return this.habitat ?
        page(title, clock + 'Habitat level', light.objective, 'Ride to docks') :
        page(title, clock + 'Dock level', light.objective, 'Ride to habitat')
      const level = this.habitat ? this.floating ? 'Spin failure · Zero g' : 'Habitat' :
        light.power ? 'Lift online' : 'Lift offline'
      return page(title, clock + level, light.objective)
    }
    if (this.transit) return page(title, (this.habitat ? 'Habitat' : 'Docking spine') + ' · ' + Math.round(47 * this.gravity) + ' m from axis',
      'Transferring between the fixed spine and the rotating wheel.')
    if (this.inCar) return this.habitat ?
      page(title, 'Habitat level', 'Walk through the open doors into the lounge, or ride back to the docks.', 'Ride to docks') :
      page(title, 'Dock level', 'Walk back to Asteria or take the lift to the observation lounge, lab and crew quarters.', 'Ride to habitat')
    const crew = this.near
    if (crew) {
      const who = crew.name + ' · ' + crew.role
      switch (crew.id) {
        case 'fuel': return page(who, this.receipt || 'Asteria ' + percent(systems.tank.fraction) + ' · Kestrel ' + percent(shuttle.tank.fraction),
          'I can top up both tanks while you’re docked.', 'Refuel both ships',
          ...this.task === 'sample' ? ['Collect detector'] : [])
        case 'engineer': return page(who, this.receipt || [systems, shuttle].map((s, i) =>
          (i ? 'Kestrel ' : 'Asteria ') + (s.maintenance.fault ? s.maintenance.status : percent(s.hull))).join(' · '),
          'We can patch the hulls, recharge the cells and fix any failed circuits.', 'Repair and recharge')
        case 'stores': return page(who, ship.suit.reserve ? 'Reserve pack aboard' : 'One emergency EVA pack available',
          'In Simulation this replaces your oxygen, propellant and battery once when any drops to 10%.',
          ...ship.suit.reserve ? [] : ['Take reserve pack'])
        case 'science':
        case 'watch': {
          const lab = crew.id === 'science', job = this.assignment
          const offer = !missions.active && job ? ('crew' in job ? 'Rescue ' : 'Explore ') + job.name : ''
          const local = lab ? this.task === 'idle' ? 'Start calibration' : this.task === 'report' ? 'Hand in results' : '' :
            this.task === 'compare' ? 'Compare readings' : ''
          const warning = offer && !lab ? `An SOS starts a three-hour rescue clock at ${ship.rate}×. Undock and track the crew from Ops.` : ''
          const slower = !lab && (offer || missions.distress) && ship.rate > 1 ? 'Set flight to 1×' : ''
          const tip = lab && this.task === 'idle' ? 'Can you calibrate our detector? Pick it up at the fuel depot and compare it with the lounge monitor. Finish before returning to the helm.' :
            [this.errand, warning].filter(Boolean).join(' ') || (offer ? 'Place a surface beacon and return here with the data.' :
              missions.distress ? 'Undock and track the crew from Ops.' : 'Our panorama follows the horizon. The wheel turns once every 72 seconds.')
          const message = [this.receipt, missions.objective].filter(Boolean).join(' · ')
          return page(who, message || (lab ? 'Field studies' : port.host.body.name + ' orbit'), tip,
            ...[local, offer, slower].filter(Boolean))
        }
      }
    }
    if (!this.habitat) return page(title, 'Zero gravity · ' + this.speed.length().toFixed(1) + ' m/s',
      p.z > -8 ? 'Follow the blue passage to the docks. Head back through the hatch to return to Asteria.' :
        this.errand || 'Facing the lift, find fuel on your left and Engineering on your right. Approach a crew member to talk.')
    return page(title, 'Rotating habitat · 0.036 g' + (ship.rate === 1 ? '' : ' · Stabilized view'),
      this.errand || 'Facing the windows, find bunks and supplies to the left, the research lab to the right and the lift behind you.')
  }

  private get errand() {
    if (this.task === 'sample') return 'Pick up the detector from Ren in the hangar on the docking spine.'
    if (this.task === 'compare') return 'Compare the detector with Nia’s monitor in the observation lounge.'
    if (this.task === 'report') return 'Take both readings back to Sam in the research lab.'
    return ''
  }

  use(key: string) {
    if (!this.aboard || !this.page.actions.includes(key)) return
    const { ship } = this.v
    if (this.light && this.near) return this.light.act(ship, this.near.id, key)
    switch (key) {
      case 'Ride to habitat':
      case 'Ride to docks':
        this.outward = !this.habitat
        this.transit = TRIP
        this.v.stop()
        break
      case 'Refuel both ships':
        ship.refuel()
        this.receipt = 'Both tanks full'
        break
      case 'Repair and recharge':
        ship.service()
        this.receipt = 'Both ships serviced'
        break
      case 'Take reserve pack': ship.suit.reserve = true; break
      case 'Set flight to 1×': ship.rate = 1; break
      case 'Start calibration': this.task = 'sample'; break
      case 'Collect detector': this.task = 'compare'; this.receipt = 'Detector collected'; break
      case 'Compare readings': this.task = 'report'; this.receipt = 'Reference recorded'; break
      case 'Hand in results':
        this.task = 'done'
        this.receipt = 'Calibration complete'
        break
      default: {
        const job = this.assignment
        if (job) {
          this.receipt = ''
          ship.missions.accept(ship, job)
        }
      }
    }
  }

  private clear(x: number, z: number) {
    const a = Math.abs(x)
    if (this.habitat) {
      if (z > RIM - CLEARANCE) return z <= DOCK - CLEARANCE && a <= (z > RIM + CLEARANCE ? 1.2 : this.rim - .25)
      return z >= -35.9 && (a <= 3.65 || Math.abs(z + 30.5) <= 1.3 && a <= 11.9 ||
        a >= 7.4 && a <= 11.9 && Math.abs(z + 30.5) <= 2.7)
    }
    if (z < RIM + CLEARANCE) return false
    if (z < DOCK - CLEARANCE) return a <= 1.2
    if (z < DOCK + CLEARANCE) return a <= this.gate - .25
    if (z < -7.85) return a <= 3.45
    if (z < -7.15) return a <= this.door - .25
    return a <= (z < HATCH - .45 ? .75 : .6)
  }

  /** An explicit escape if the pilot loses the movement controller beyond the hatch. */
  returnToShip() {
    if (!this.linked || this.v.airlock.sealed) return
    this.v.stop()
    this.habitat = false
    this.transit = this.gravity = this.gate = this.rim = this.door = 0
    this.last = undefined
    this.receipt = ''
    this.v.position.set(0, .32, 0)
    this.v.angles.set(0, 0, 0)
    this.v.airlock.cycle(false)
  }

  stop() { this.speed.setScalar(0) }

  step(dt: number) {
    const { position: p, move, angles, fast, suit } = this.v
    const slide = (open: number, near: boolean) => clamp(open + dt * (near && !this.transit ? 2 : -2), 0, 1)
    this.door = slide(this.door, Math.abs(p.z + 7.5) < 2.5)
    this.gate = slide(this.gate, !this.habitat && (!this.light || this.light.power) && p.z < DOCK + 2.5)
    this.rim = slide(this.rim, this.habitat && p.z > RIM - 2.5)
    if (this.transit) {
      this.transit = Math.max(0, this.transit - dt)
      const distance = smootherstep(TRIP - this.transit, .6, TRIP - .6)
      this.gravity = this.outward ? distance : 1 - distance
      this.habitat = this.gravity >= .5
      return
    }
    wish.copy(move).clampLength(0, 1).applyAxisAngle(up, angles.y).multiplyScalar(fast ? 3.6 : 1.95)
    if (this.floating) {
      if (suit.brake) this.stop()
      else this.speed.lerp(wish, 1 - Math.exp(-dt * (wish.lengthSq() ? 5 : 3)))
      wish.copy(this.speed)
    }
    wish.multiplyScalar(dt)
    if (this.clear(p.x + wish.x, p.z)) p.x += wish.x
    else this.speed.x = 0
    if (this.clear(p.x, p.z + wish.z)) p.z += wish.z
    else this.speed.z = 0
    const span = this.habitat ? clamp((RIM - p.z) * .65, 0, .48) :
      Math.min(1, Math.max(0, (HATCH - p.z) * .6), Math.max(0, (p.z - DOCK) * .65))
    const y = p.y + wish.y
    p.y = this.floating ? clamp(y, .32 - .95 * span, .32 + .7 * span) : MathUtils.damp(p.y, .32, 4, dt)
    if (p.y !== y) this.speed.y = 0
    if (p.z > HATCH) this.stop()
    const near = this.near
    if (this.last !== near) { this.last = near; this.receipt = '' }
  }
}
