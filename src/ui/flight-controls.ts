import { speeds } from '../sim/arcade.ts'
import type { Ship } from '../sim/ship.ts'

/** Only flight axes and pedals are remapped. Surface travel and global shortcuts keep their own bindings. */
export const axes = {
  w: 'Thrust forward', s: 'Reverse', a: 'Strafe left', d: 'Strafe right', q: 'Descend', e: 'Rise',
  arrowup: 'Pitch up', arrowdown: 'Pitch down', arrowleft: 'Turn left', arrowright: 'Turn right',
  z: 'Roll left', x: 'Roll right', shift: 'Boost', ' ': 'Brake',
} as const
export const arcadeAxes = { ...axes, w: 'Fly forward', z: 'Face target', x: 'Brake', shift: 'Directional boost', ' ': 'Dodge / boost' }
export type Axis = keyof typeof axes
export const axisKeys = Object.keys(axes) as Axis[]
const names: Record<string, string> = { ' ': 'Space', shift: 'Shift', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→' }
export const keyName = (key: string) => names[key] ?? key.toUpperCase()

const defaults = () => Object.fromEntries(axisKeys.map(k => [k, k])) as Record<Axis, string>
const available = (key: string) => Object.hasOwn(axes, key) || /^[y0-9.,;/'\x60]$/.test(key)
const storage = 'sunward-helm-v1'

export interface Preferences {
  arcade: boolean
  speed: number
  inverted: boolean
  swapSticks: boolean
  tips: boolean
  vibration: boolean
  sound: boolean
  sensitivity: number
  /** Fly from behind the ship with a headset on. */
  chase: boolean
}

let shared: FlightControls | undefined
/** The profile of this device. */
export const flightControls = () => shared ??= new FlightControls(!matchMedia('(prefers-reduced-motion: reduce)').matches)

/** One device profile shared by the cockpit, the VR board and the keyboard. */
export class FlightControls {
  keys = defaults()
  settings: Preferences
  saved = true

  constructor(vibration: boolean) {
    this.settings = { arcade: true, speed: 1, inverted: false, swapSticks: false, tips: true, vibration, sound: true, sensitivity: 1, chase: true }
    try {
      const raw = localStorage.getItem(storage)
      if (!raw) return
      const { keys, settings } = JSON.parse(raw)
      if (keys && axisKeys.every(k => typeof keys[k] === 'string' && available(keys[k])) &&
          new Set(axisKeys.map(k => keys[k])).size === axisKeys.length)
        for (const k of axisKeys) this.keys[k] = keys[k]
      for (const k of ['arcade', 'inverted', 'swapSticks', 'tips', 'vibration', 'sound', 'chase'] as const)
        if (typeof settings?.[k] === 'boolean') this.settings[k] = settings[k]
      if (speeds.includes(settings?.speed)) this.settings.speed = settings.speed
      if (Number.isFinite(settings?.sensitivity) && settings.sensitivity >= 0.25 && settings.sensitivity <= 2)
        this.settings.sensitivity = settings.sensitivity
    } catch { this.saved = false }
  }

  private save() {
    try {
      localStorage.setItem(storage, JSON.stringify({ keys: this.keys, settings: this.settings }))
      this.saved = true
    } catch { this.saved = false }
  }

  adjust(changes: Partial<Preferences>) {
    Object.assign(this.settings, changes)
    this.save()
  }

  mode(ship: Ship, arcade: boolean) {
    if (ship.arcade.enabled === arcade) return
    ship.setArcade(arcade)
    this.adjust({ arcade })
  }

  /** Take a seat with a headset on, in the view chosen last. */
  seat(ship: Ship) {
    ship.external = ship.prefersChase = this.settings.chase
  }

  switchView(ship: Ship) {
    this.adjust({ chase: !ship.external })
    this.seat(ship)
  }

  pace(ship: Ship, direction: number) {
    const speed = speeds.findIndex(n => n === ship.arcade.speed)
    this.setSpeed(ship, speed + direction)
  }

  setSpeed(ship: Ship, index: number) {
    const speed = speeds[index]
    if (!speed || speed === ship.arcade.speed) return
    ship.arcade.speed = speed
    this.adjust({ speed })
  }

  label(axis: Axis) { return keyName(this.keys[axis]) }

  /** Translate back to the original action, suppressing the old key if it was freed. */
  resolve(key: string) {
    return axisKeys.find(k => this.keys[k] === key) ?? (Object.hasOwn(axes, key) ? '' : key)
  }

  get fireKey() { return this.resolve('y') === 'y' ? 'y' : 'end' }

  bind(axis: Axis, key: string, arcade = false) {
    if (!available(key)) return 'That key is reserved. Try a movement key or a number.'
    const other = axisKeys.find(k => this.keys[k] === key)
    if (other) this.keys[other] = this.keys[axis]
    this.keys[axis] = key
    this.save()
    return other && other !== axis ? 'Swapped with ' + (arcade ? arcadeAxes : axes)[other].toLowerCase() + '.' : 'Assigned ' + keyName(key) + '.'
  }

  resetKeys() {
    this.keys = defaults()
    this.save()
  }
}
