import { Vector3 } from 'three'
import type { Interior } from './interior.ts'

const rack = new Vector3(-1.65, .35, -4.06), panel = new Vector3(1.65, .35, -4.12)
const rows = ['Take cutter', 'Take welder', 'Take spare'] as const
const operations = ['Cut latch', 'Weld fitting', 'Fit spare', 'Test circuit']
const origin = new Vector3(), ray = new Vector3()
type Place = 'Rack' | 'Panel'

/** Service points share the airlock frame. A tool can only act within reach of its own socket. */
export class Tools {
  hand: 'left' | 'right' = 'right'
  aim: Vector3 | null = null
  pulse = 0
  private target = new Vector3()
  private aligned = 0
  private receipt = ''

  constructor(private readonly v: Interior) {}
  private get service() { return this.v.ship.systems.maintenance }
  get active() { return this.v.eva && !this.v.suit.returning && !!this.service.fault }
  get held() { return this.active && !!this.service.tool }

  private near(at: Vector3) {
    return this.v.position.z < -4.16 && this.v.position.distanceToSquared(at) < 2.45 ** 2
  }

  private get place() {
    const { v } = this
    if (!v.eva) return v.deck === 'Engineering' && v.position.z < 1.5 ? 'Engineering' : undefined
    if (!this.active) return
    const left = this.near(panel), right = this.near(rack)
    if (left && right && Math.abs(v.position.x) < .35) return this.held || this.service.fitted ? 'Panel' : 'Rack'
    if (left && (!right || v.position.x > 0)) return 'Panel'
    if (right) return 'Rack'
  }

  get page() {
    if (this.v.eva && this.v.ship.paused) return
    const place = this.place
    if (place) return this.service.page(place)
    if (this.v.eva && !this.v.suit.returning) {
      if (this.receipt && !this.service.fault && this.v.suit.distance < 10) return {
        title: this.receipt, readout: 'Circuit test passed', tip: 'Return to the bridge to check the system.', actions: [],
      }
      if (this.active && (this.held || this.v.suit.distance < 10)) return {
        title: this.service.status, readout: this.service.tool ?? 'Hull service',
        tip: 'Face the hatch from outside. The rack is on your right and the panel on your left. Move within 2.4 m.',
        actions: this.held ? ['Stow tool'] : [],
      }
    }
  }

  pick(at: Vector3, ahead: Vector3) {
    if (!this.active || this.v.ship.paused) return
    origin.copy(at).applyEuler(this.v.angles).add(this.v.position)
    ray.copy(ahead).applyEuler(this.v.angles)
    if (ray.z <= .01) return
    const work = ray.x * (panel.z - origin.z) / ray.z + origin.x > 0
    const point = work ? panel : rack
    if (!this.near(point)) return
    const range = (point.z - origin.z) / ray.z
    if (range < -.1 || range > 3.2) return
    const x = origin.x + ray.x * range - point.x, y = origin.y + ray.y * range - point.y
    if (Math.abs(x) > .335 || Math.abs(y) > .68) return
    const actions = this.service.page(work ? 'Panel' : 'Rack').actions
    const key = work ? Math.hypot(x, y) <= .3 && actions.find(a => operations.includes(a)) :
      this.held ? 'Stow tool' : rows[Math.round(1 - y / .45)]
    if (key && actions.includes(key)) return { key, range: Math.max(.01, range) }
  }

  point(at: Vector3, ahead: Vector3) {
    const hit = this.pick(at, ahead)
    if (hit && this.held) this.align(hit.key)
    return hit
  }

  private align(key: string) {
    const row = rows.findIndex(a => a === key)
    this.aim = this.target.copy(row < 0 && key !== 'Stow tool' ? panel : rack)
    if (row >= 0) this.target.y += (1 - row) * .45
    this.aligned = .18
  }

  use(key: string, hand: 'left' | 'right' = this.hand) {
    if (this.place === 'Engineering') {
      this.service.use(key, 'Engineering')
      this.receipt = ''
      return
    }
    if (!this.active || this.v.ship.paused) return
    if (key === 'Stow tool') return this.stow()
    const place: Place = operations.includes(key) ? 'Panel' : 'Rack'
    if (!this.near(place === 'Panel' ? panel : rack) || !this.service.page(place).actions.includes(key)) return
    const fault = this.service.fault
    this.service.use(key, place)
    if (place === 'Rack') this.hand = hand
    this.align(key)
    this.pulse = 1
    if (!this.service.fault && fault) this.receipt = fault === 'shields' ? 'Shield relay restored' : 'Cooling loop restored'
  }

  stow() {
    this.service.stow()
    this.pulse = this.aligned = 0
    this.aim = null
  }

  step(dt: number) {
    this.pulse = Math.max(0, this.pulse - dt / .7)
    this.aligned -= dt
    if (this.aligned <= 0 && !this.pulse) this.aim = null
    if ((!this.v.eva || this.v.suit.returning) && this.service.tool) this.stow()
    if (!this.v.eva || this.v.suit.returning || this.active) this.receipt = ''
  }
}
