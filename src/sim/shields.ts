import type { Vector3 } from 'three'

export const SECTORS = ['Fore', 'Starboard', 'Aft', 'Port'] as const
export type Sector = typeof SECTORS[number]
export const CAPACITY = 40
const delay = 4, interval = 0.25, balanceDelay = 6

// Project onto the ship's deck. The fore shield also covers a hit directly overhead or below.
export function shieldSector({ x, z }: Vector3): Sector {
  if (Math.abs(x) + Math.abs(z) < 1e-8) return 'Fore'
  if (Math.abs(x) > Math.abs(z)) return x > 0 ? 'Starboard' : 'Port'
  return z > 0 ? 'Aft' : 'Fore'
}

/** Custom battle shields run on combat time, independently of the flight simulation. */
export class Shields {
  readonly charge = { Fore: CAPACITY, Starboard: CAPACITY, Aft: CAPACITY, Port: CAPACITY }
  private readonly next = { Fore: 0, Starboard: 0, Aft: 0, Port: 0 }
  private ready = 0
  struck?: Sector
  breached = false

  get even() {
    const { Fore, Starboard, Aft, Port } = this.charge
    return Math.max(Fore, Starboard, Aft, Port) - Math.min(Fore, Starboard, Aft, Port) <= 1
  }

  cooldown(time: number) { return Math.max(0, Math.ceil(this.ready - time - 1e-8)) }

  balance(time: number) {
    if (this.cooldown(time) || this.even) return
    const total = SECTORS.reduce((sum, side) => sum + this.charge[side], 0)
    const share = Math.floor(total / SECTORS.length)
    const extra = total % SECTORS.length
    for (const [i, side] of SECTORS.entries()) {
      // Full shields cannot bank unused recharge ticks. Damaged ones keep their own timers.
      if (this.charge[side] === CAPACITY) this.next[side] = time + interval
      this.charge[side] = share + Number(i < extra)
    }
    this.ready = time + balanceDelay
  }

  absorb(side: Sector, points: number, time: number) {
    const stopped = Math.min(points, this.charge[side])
    this.charge[side] -= stopped
    this.next[side] = time + delay + interval
    return stopped
  }

  recharge(time: number) {
    for (const side of SECTORS) {
      if (this.charge[side] === CAPACITY || this.next[side] > time) continue
      const points = 1 + Math.floor((time - this.next[side]) / interval)
      this.charge[side] = Math.min(CAPACITY, this.charge[side] + points)
      this.next[side] += points * interval
    }
  }
}
