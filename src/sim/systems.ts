import { MathUtils } from 'three'
import { Exposure } from './hazards.ts'
import { Maintenance } from './maintenance.ts'
import { IMPULSE, Tank } from './propulsion.ts'
import { SOLAR_FLUX } from './world.ts'

const fraction = (n: number) => MathUtils.clamp(n, 0, 1)
const HEAT_DAMAGE = 950
export const percent = (n: number) => Math.round(n * 100) + '%'

/** Reserves are fractions of capacity. The power plant and damage thresholds are fictional. */
export class Systems {
  readonly space = new Exposure()
  readonly maintenance = new Maintenance()
  readonly switches = { shields: true, cooling: true }
  simulation = false
  shield = 1
  energy = 1
  hull = 1
  kelvin = 295
  generation = 0
  draw = 0
  coolingRate = 0
  readonly tank: Tank
  cutout = false
  private event = ''
  private remaining = 0

  constructor(dry = 1200) { this.tank = new Tank(dry) }

  // The instruments show actual availability. Repairs preserve the pilot's switch settings.
  get shields() { return this.switches.shields && this.maintenance.fault !== 'shields' }
  set shields(on: boolean) { if (this.maintenance.fault !== 'shields') this.switches.shields = on }
  get cooling() { return this.switches.cooling && this.maintenance.fault !== 'cooling' }
  set cooling(on: boolean) { if (this.maintenance.fault !== 'cooling') this.switches.cooling = on }

  get offline() { return this.cutout || this.tank.empty }
  get lost() { return this.hull <= 0 }
  get thrust() { return this.offline ? 0 : this.tank.acceleration * Math.min(1, this.hull * 2, this.energy * 6) }
  get protected() { return this.shields && this.energy > 0.02 && this.shield > 0 }
  get radiation() { return this.space.belts + this.space.flux / SOLAR_FLUX / 3500 }
  get warning() {
    if (!this.simulation) return null
    if (this.lost || this.hull < 0.3) return 'hull'
    if (this.space.tides > 0.15) return 'gravity'
    if (this.kelvin > 870) return 'heat'
    if (this.energy < 0.15) return 'power'
    if (this.shields && this.shield < 0.2) return 'shields'
    if (this.radiation > 0.5) return 'radiation'
    return null
  }

  get status() {
    if (this.lost) return this.tank.rockets ? 'Hull lost · Reset flight in Lab' : 'Hull lost · Jump to recover'
    if (this.hull < 0.3) return 'Hull critical'
    if (this.tank.empty) return 'Fuel empty · Check Systems'
    if (this.offline) return this.kelvin > 780 ? 'Engine cooldown' : 'Recharging drives'
    if (this.remaining > 0) return this.event
    if (this.space.tides > 0.15) return 'Tidal stress'
    if (this.kelvin > 870) return 'Overheating'
    if (this.energy < 0.15) return 'Power low'
    if (this.shields && this.shield < 0.2) return 'Shields low'
    if (this.radiation > 0.5) return this.space.belts > 0.5 ? 'Radiation belts' : 'Stellar radiation'
    if (this.maintenance.fault) return this.maintenance.status
    if (this.space.density) return 'Atmosphere'
    if (this.hull < 1) return 'Hull damaged'
    return this.simulation ? 'Systems nominal' : 'Exploration'
  }

  mode(simulation: boolean) {
    if (this.simulation === simulation) return
    this.simulation = simulation
    this.restore()
  }

  restore(keepSwitches = false) {
    this.space.clearAir()
    this.maintenance.service()
    if (!keepSwitches) this.shields = this.cooling = true
    this.cutout = false
    this.energy = this.shield = this.hull = 1
    this.kelvin = 295
    this.generation = this.draw = this.coolingRate = this.remaining = 0
  }

  /** Kinetic hits and radiation penetrate a depleted shield. Tides and internal heat bypass it. */
  private absorb(load: number) {
    const stopped = this.protected ? Math.min(load, this.shield) : 0
    this.shield -= stopped
    this.hull = fraction(this.hull - (load - stopped) * 0.7)
  }

  update(seconds: number, thrust: number, warp: boolean, rock = 0) {
    const { space } = this
    this.remaining -= seconds
    if (rock || space.ejecta || space.particles > 0.0001) {
      this.event = rock ? 'Asteroid strike' : space.ejecta ? 'Ejecta impact' : 'Ring particles'
      this.remaining = 4
    }
    if (!this.simulation) return
    const engine = warp ? 0.87 : Math.min(1, thrust / IMPULSE)
    const active = this.cooling && this.energy > 0.02
    const charge = this.shields && this.energy > 0.15 && this.radiation < 0.25
      ? Math.min(1 - this.shield, 0.014 * seconds) : 0
    this.shield += charge
    this.generation = 0.019 * (0.55 + 0.45 * this.hull)
    this.draw = 0.002 + 0.046 * engine + (this.shields ? 0.002 : 0) + (active ? 0.004 : 0) + charge * 0.55 / seconds
    this.energy = fraction(this.energy + (this.generation - this.draw) * seconds)

    // W/m² absorbed by the hull, with a limited pumped loop and passive radiation.
    const incident = (0.38 * space.flux + space.heating) * (this.protected ? 0.34 : 1)
    const heat = 240000 * engine + incident
    const excess = Math.max(0, this.kelvin - 295)
    const wasHot = this.kelvin >= HEAT_DAMAGE
    this.coolingRate = (active ? Math.min(340000, 1800 * excess) : 0) + 1.7e-7 * (this.kelvin ** 4 - 295 ** 4)
    this.kelvin = MathUtils.clamp(this.kelvin + seconds * (heat - this.coolingRate) / 60000, 295, 1800)

    this.absorb(rock + space.ejecta + space.particles + seconds * (
      Math.max(0, this.radiation - 0.025) * 0.026 + Math.max(0, space.pressure / 3e6 - 1) * 0.1))
    this.hull = fraction(this.hull - seconds * (Math.max(0, this.kelvin - HEAT_DAMAGE) / 14000 + Math.max(0, space.tides - 0.15) * 0.09))
    // Let the shields take the initial blow. A hot loop trips only on crossing into heat damage.
    if (!this.lost) {
      if (rock >= 0.35) this.maintenance.fail('shields')
      else if (!wasHot && this.kelvin >= HEAT_DAMAGE) this.maintenance.fail('cooling')
    }
    this.cutout = this.lost || this.kelvin >= 1120 || this.energy < 0.025 ||
      (this.cutout && (this.kelvin > 780 || this.energy < 0.2))
  }
}
