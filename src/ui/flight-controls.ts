/** Only flight axes and pedals are remapped. Surface travel and global shortcuts keep their own bindings. */
export const axes = {
  w: 'Thrust forward', s: 'Reverse', a: 'Strafe left', d: 'Strafe right', q: 'Descend', e: 'Rise',
  arrowup: 'Pitch up', arrowdown: 'Pitch down', arrowleft: 'Turn left', arrowright: 'Turn right',
  z: 'Roll left', x: 'Roll right', shift: 'Boost', ' ': 'Brake',
} as const
export type Axis = keyof typeof axes
export const axisKeys = Object.keys(axes) as Axis[]
const names: Record<string, string> = { ' ': 'Space', shift: 'Shift', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→' }
export const keyName = (key: string) => names[key] ?? key.toUpperCase()

const defaults = () => Object.fromEntries(axisKeys.map(k => [k, k])) as Record<Axis, string>
const available = (key: string) => Object.hasOwn(axes, key) || /^[y0-9.,;/'\x60]$/.test(key)
const storage = 'sunward-helm-v1'

export interface Preferences {
  inverted: boolean
  swapSticks: boolean
  tips: boolean
  vibration: boolean
  sensitivity: number
}

/** One device profile shared by the cockpit, the VR board and the keyboard. */
export class FlightControls {
  keys = defaults()
  settings: Preferences
  saved = true

  constructor(vibration: boolean) {
    this.settings = { inverted: false, swapSticks: false, tips: true, vibration, sensitivity: 1 }
    try {
      const raw = localStorage.getItem(storage)
      if (!raw) return
      const { keys, settings } = JSON.parse(raw)
      if (keys && axisKeys.every(k => typeof keys[k] === 'string' && available(keys[k])) &&
          new Set(axisKeys.map(k => keys[k])).size === axisKeys.length)
        for (const k of axisKeys) this.keys[k] = keys[k]
      for (const k of ['inverted', 'swapSticks', 'tips', 'vibration'] as const)
        if (typeof settings?.[k] === 'boolean') this.settings[k] = settings[k]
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

  label(axis: Axis) { return keyName(this.keys[axis]) }

  /** Translate back to the original action, suppressing the old key if it was freed. */
  resolve(key: string) {
    return axisKeys.find(k => this.keys[k] === key) ?? (Object.hasOwn(axes, key) ? '' : key)
  }

  bind(axis: Axis, key: string) {
    if (!available(key)) return 'That key is reserved. Try a movement key or a number.'
    const other = axisKeys.find(k => this.keys[k] === key)
    if (other) this.keys[other] = this.keys[axis]
    this.keys[axis] = key
    this.save()
    return other && other !== axis ? 'Swapped with ' + axes[other].toLowerCase() + '.' : 'Assigned ' + keyName(key) + '.'
  }

  resetKeys() {
    this.keys = defaults()
    this.save()
  }
}
