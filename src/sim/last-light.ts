import { Matrix4, Vector3 } from 'three'
import { LastWatch } from './last-watch.ts'
import type { Ship } from './ship.ts'
import { Orbiter } from './traffic.ts'
import type { World } from './world.ts'

const WINDOW = 420
const HEIGHT = 15400

/** Faraday has lost its orbit. Start on the sunlit side of Jupiter with an inward
 * velocity, then let the same gravity and clock as the rest of the fleet take over. */
function station(world: World) {
  const host = world.get('jupiter')
  const port = new Orbiter('Faraday', 'Station', host, world, HEIGHT, 0, 0, 0)
  const north = new Vector3(0, 1, 0).applyQuaternion(host.spin)
  const out = new Vector3().subVectors(world.get('sun').position, host.position).projectOnPlane(north).normalize()
  const across = new Vector3().crossVectors(north, out)
  port.position.copy(host.position).addScaledVector(out, host.body.radius + HEIGHT)
  world.motion('jupiter', port.velocity).addScaledVector(across, 35).addScaledVector(out, -31)
  port.attitude.setFromRotationMatrix(new Matrix4().lookAt(port.position, host.position, north))
  return port
}

/** The emergency drive supplies a single idealized impulse into a circular orbit. */
function circularize(world: World, craft: Ship | Orbiter) {
  const host = world.get('jupiter')
  if (!host.exists || !host.body.gm) return
  const radial = new Vector3().subVectors(craft.position, host.position)
  const speed = Math.sqrt(host.body.gm / radial.length())
  const drift = world.motion('jupiter', new Vector3())
  craft.velocity.sub(drift).projectOnPlane(radial.normalize()).setLength(speed).add(drift)
}

export class LastLight extends LastWatch {
  port?: Orbiter
  remaining = WINDOW
  screen = 0
  private retrieved = false

  get active() { return !!this.port && !this.port.lost && !this.safe }
  get windowAngle() {
    const radius = this.port!.host.body.radius
    return Math.asin(radius / (radius + HEIGHT))
  }
  // Keep the lost rotation after a restart so the view never jumps to a new longitude.
  get stoppedSeconds() { return Math.max(0, WINDOW / 2 - this.remaining) }
  get blackout() { return this.active && this.stoppedSeconds > 0 }

  get sparkCycle() { return (WINDOW - this.remaining) / 9.3 }

  get clock() {
    const t = Math.ceil(this.remaining)
    return this.safe ? 'Orbit stable' : this.port?.lost ? 'Signal lost' :
      Math.floor(t / 60) + ':' + (t % 60).toString().padStart(2, '0')
  }

  get status() {
    if (this.safe) return 'Faraday · Orbit stable'
    if (this.evacuated && !this.retrieved) return 'Faraday · All five evacuated'
    if (this.port?.lost) return (this.retrieved ? 'Emergency separation' : 'Faraday lost') + ' · ' + this.saved + '/5 evacuated'
    return 'Faraday · ' + this.clock + ' to breakup'
  }

  block(ship: Ship) {
    if (ship.world.sandbox || !ship.world.get('jupiter').exists) return 'Return to the normal solar system for this story.'
    if (ship.mothership) return 'Return to Asteria first.'
    if (ship.moored) return 'Undock first.'
    if (ship.docking || ship.missions.signal.approaching || ship.missions.signal.locked) return 'Finish the approach or release the hold first.'
    if (ship.missions.active || ship.weapons.drill) return 'Finish your current assignment or training first.'
    if (ship.rockets) return 'Switch off rocket-only flight for the jump.'
    if (!ship.canJump || ship.planner || ship.planning) return 'Return to the helm and select a world first.'
    return ''
  }

  start(ship: Ship) {
    if (ship.missions.light !== this || this.active && !this.evacuated || this.block(ship) || ship.rate !== 1) return
    if (this.port) ship.voyage.preserve(ship, 'jupiter')
    const light = ship.missions.light = new LastLight()
    light.port = station(ship.world)
    ship.traffic = ship.traffic.filter(p => p !== this.port)
    ship.traffic.push(light.port)
    ship.track(light.port)
    ship.jump(light.port)
  }

  inRange(ship: Ship) {
    return !!this.port && !this.port.lost && (ship.moored === this.port || this.port.range(ship) <= 15)
  }

  departure(ship: Ship) {
    if (!this.screen || ship.host.body.id !== 'jupiter' || ship.moored || ship.jumpTime) return ''
    if (ship.paused && ship.rate !== 1 && this.port?.lost) return ship.mothership ? 'Flight paused · Check Asteria' : 'Flight paused · Set 1× or jump clear'
    if (this.screen >= 90) return ''
    const { danger } = ship.navigation
    if (danger && danger.seconds < 120) return 'Impact in ' + Math.ceil(danger.seconds) + ' s · Jump clear'
    return ship.systems.simulation ? 'Belt shielding · ' + Math.ceil(this.screen) + ' s' : ''
  }

  advance(ship: Ship, seconds: number) {
    const port = this.port
    if (!port) return
    // Faraday's short-range screen charges the rescue ship for a brief exit through the belts.
    this.screen = this.inRange(ship) ? 90 : Math.max(0, this.screen - seconds)
    if (!this.active) return
    this.remaining = Math.max(0, this.remaining - seconds)
    if (!this.remaining) {
      // Give a nearby pilot time to react at high warp without changing their selected rate.
      if (ship.rate !== 1 && this.inRange(ship)) ship.paused = true
      port.lost = true
    }
  }

  act(ship: Ship, id: Parameters<LastWatch['use']>[0], key: string) {
    const port = this.port
    if (!port || port !== ship.moored || !this.active) return
    this.use(id, key)
    if (this.safe) {
      circularize(ship.world, port)
      port.place(ship, port.captureRange(ship))
    }
  }

  separate(ship: Ship) {
    if (this.safe) return
    // Otherwise the first arcade thrust matches the falling station's velocity again.
    if (ship.contact === this.port) ship.contact = undefined
    this.retrieved = !!this.port?.lost
    circularize(ship.world, ship)
  }

  snapshot() {
    return this.port && { seconds: this.remaining, screen: this.screen, retrieved: this.retrieved, watch: this.save() }
  }

  load(ship: Ship, data: NonNullable<ReturnType<LastLight['snapshot']>>, lost: boolean) {
    if (!Number.isFinite(data.screen) || data.screen < 0 || data.screen > 90 ||
      !Number.isFinite(data.seconds) || data.seconds < 0 || data.seconds > WINDOW || typeof data.retrieved !== 'boolean' ||
      !this.restore(data.watch) || (!data.seconds && !lost) || (data.retrieved && !lost)) return false
    this.screen = data.screen
    this.remaining = data.seconds
    this.retrieved = data.retrieved
    this.port = station(ship.world)
    ship.traffic.push(this.port)
    return true
  }
}
