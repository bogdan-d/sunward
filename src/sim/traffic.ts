import { Matrix4, Vector3 } from 'three'
import { Vessel } from './vessel.ts'
import type { State, World } from './world.ts'

// Name, role, primary, periapsis altitude (km), phase, inclination and eccentricity.
const fleet = [
  ['Aurora', 'Station', 'earth', 580, 0.6, 0.72, 0],
  ['Selene', 'Station', 'moon', 240, 2.4, 0.48, 0],
  ['Meridian', 'Station', 'mars', 460, -1.7, -0.31, 0],
  ['Borealis', 'Station', 'europa', 305, 1.8, 1.11, 0],
  ['Osprey', 'Survey', 'earth', 840, 1.5, 1.42, 0.14],
  ['Tern', 'Courier', 'moon', 120, -1.3, -0.42, 0.18],
  ['Kite', 'Freighter', 'mars', 350, -1.2, 0.29, 0.09],
] as const
export type Role = typeof fleet[number][1]

export class Orbiter extends Vessel {
  constructor(name: string, readonly role: Role, host: State, world: World, altitude: number, phase: number, tilt: number, e: number) {
    super(name, host, role === 'Station' ? 0.058 : 0.02, 0, role === 'Station' ? 0.16 : 0.055)
    const r = host.body.radius + altitude
    const node = new Vector3(1, 0, 0)
    const normal = new Vector3(0, 1, 0).applyAxisAngle(node, tilt)
    const radial = node.applyAxisAngle(normal, phase)
    const tangent = new Vector3().crossVectors(normal, radial)
    this.position.copy(host.position).addScaledVector(radial, r)
    world.motion(host.body.id, this.velocity).addScaledVector(tangent, Math.sqrt(host.body.gm! * (1 + e) / r))
    this.attitude.setFromRotationMatrix(new Matrix4().lookAt(this.position, host.position, normal))
  }

  override get standoff() { return this.role === 'Station' ? super.standoff : 0.12 }
}

/** A craft whose own world is gone, now near another host. The caller sets where it is. */
export function stray(name: string, world: World, host: State) {
  const entry = fleet.find(f => f[0] === name)
  return entry && new Orbiter(name, entry[1], host, world, entry[3], entry[4], entry[5], entry[6])
}

export function network(world: World) {
  const list: Orbiter[] = []
  for (const [name, role, id, altitude, phase, tilt, e] of fleet) {
    const host = world.get(id)
    if (host.exists && host.body.gm) list.push(new Orbiter(name, role, host, world, altitude, phase, tilt, e))
  }
  return list
}
