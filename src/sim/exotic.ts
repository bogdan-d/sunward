import { Vector3 } from 'three'
import { body } from '../data/bodies.ts'
import { DENSITY, guest } from './experiment.ts'
import type { Scenario } from './scenarios.ts'

/** Start at apoapsis. Tilt the orbital plane towards the Sun to light the ice at any epoch. */
export const iceRing: Scenario['prepare'] = (world, periapsis, density) => {
  const neptune = world.get('neptune'), apoapsis = 68000, radius = 2200
  const object = { ...guest(world, body('europa'))!, name: 'Rime', material: 'Ice', temperature: 55,
    radius, gm: density * radius ** 3 / DENSITY }
  const radial = new Vector3(-neptune.position.z, 0, neptune.position.x).normalize()
  const along = new Vector3(radial.z, 0, -radial.x).multiplyScalar(-0.8).setY(0.6)
  const speed = Math.sqrt(2 * (neptune.body.gm! + object.gm) * periapsis / (apoapsis * (apoapsis + periapsis)))
  const at = neptune.position.clone().addScaledVector(radial, apoapsis)
  const velocity = world.velocity('neptune').addScaledVector(along, speed)
  return { focus: 'neptune', changes: [{ kind: 'add', object, at, velocity }] }
}

/** Split both the separation and relative orbital speed about Venus's original solar orbit. */
export const binaryVenus: Scenario['prepare'] = (world, percent, separation) => {
  const venus = world.get('venus'), velocity = world.velocity('venus')
  const ratio = percent / 100, share = ratio / (1 + ratio)
  const object = { ...guest(world, body('mars'))!, name: 'Cinder', material: 'Rock and iron',
    radius: venus.body.radius * Math.cbrt(ratio), gm: venus.body.gm! * ratio }
  const pole = venus.position.clone().cross(velocity).normalize()
  const offset = pole.clone().cross(venus.position).setLength(separation)
  const motion = pole.clone().cross(offset).setLength(Math.sqrt((venus.body.gm! + object.gm) / separation))
  return { focus: 'venus', changes: [
    { kind: 'move', id: 'venus', at: venus.position.clone().addScaledVector(offset, -share), velocity: velocity.clone().addScaledVector(motion, -share) },
    { kind: 'add', object, at: venus.position.clone().addScaledVector(offset, 1 - share), velocity: velocity.addScaledVector(motion, 1 - share) },
  ] }
}

/** Aim sunward just ahead of Mars. Match the energy and angular momentum of a
 * hyperbola with the chosen periapsis, so heavier giants don't simply crash. */
export const rogueGiant: Scenario['prepare'] = (world, mass, periapsis, excess = 45) => {
  const mars = world.get('mars'), jupiter = body('jupiter')
  const object = { ...guest(world, jupiter)!, name: 'Nomad', gm: jupiter.gm! * mass }
  const inward = mars.position.clone().normalize().negate()
  const ahead = world.velocity('mars').projectOnPlane(inward).normalize()
  const mu = object.gm + mars.body.gm!, distance = Math.hypot(1200000, periapsis)
  const speed = Math.sqrt(excess ** 2 + 2 * mu / distance)
  const offset = periapsis * Math.sqrt(excess ** 2 + 2 * mu / periapsis) / speed
  const at = mars.position.clone().addScaledVector(ahead, offset).addScaledVector(inward, -Math.sqrt(distance ** 2 - offset ** 2))
  const velocity = world.velocity('mars').addScaledVector(inward, speed)
  return { focus: 'mars', changes: [{ kind: 'add', object, at, velocity }] }
}
