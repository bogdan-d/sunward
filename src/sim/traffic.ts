import { Matrix4, Vector3 } from 'three'
import { Vessel } from './vessel.ts'
import type { State, World } from './world.ts'

/** Fictional ports start on inclined orbits. After insertion they share the pilot's gravity field. */
const ports = [
  ['Aurora', 'earth', 580, 0.6, 0.72],
  ['Selene', 'moon', 240, 2.4, 0.48],
  ['Meridian', 'mars', 460, -1.7, -0.31],
  ['Borealis', 'europa', 305, 1.8, 1.11],
] as const

export class Orbiter extends Vessel {
  constructor(name: string, host: State, world: World, altitude: number, phase: number, tilt: number) {
    super(name, host, 0.058, 0, 0.16)
    const r = host.body.radius + altitude
    const node = new Vector3(1, 0, 0)
    const normal = new Vector3(0, 1, 0).applyAxisAngle(node, tilt)
    const radial = node.applyAxisAngle(normal, phase)
    const tangent = new Vector3().crossVectors(normal, radial)
    this.position.copy(host.position).addScaledVector(radial, r)
    world.motion(host.body.id, this.velocity).addScaledVector(tangent, Math.sqrt(host.body.gm! / r))
    this.attitude.setFromRotationMatrix(new Matrix4().lookAt(this.position, host.position, normal))
  }
}

export function network(world: World) {
  const list: Orbiter[] = []
  for (const [name, id, altitude, phase, tilt] of ports) {
    const host = world.get(id)
    if (host.exists && host.body.gm) list.push(new Orbiter(name, host, world, altitude, phase, tilt))
  }
  return list
}
