import { Vector3 } from 'three'
import { body } from '../data/bodies.ts'
import { EARTH_GM, guest, orbitAround } from './experiment.ts'
import type { Scenario } from './scenarios.ts'
import { AU, type World } from './world.ts'

type Prepare = (world: World, first?: number, second?: number, third?: number, fourth?: number) => ReturnType<Scenario['prepare']>

/** Aim in the Moon's instantaneous orbital plane. The offset is the straight-line miss
 * distance from Earth in units of today's Earth–Moon separation, before gravity bends the pass. */
export const stolenMoon: Prepare = (world, speed = 3.5, offset = 0.6) => {
  const earth = world.get('earth'), moon = world.get('moon')
  const object = { ...guest(world, body('strayplanet'))!, name: 'Passing planet', gm: 3 * EARTH_GM, radius: earth.body.radius * Math.cbrt(3) }
  const radial = moon.position.clone().sub(earth.position)
  const pole = radial.clone().cross(world.velocity('moon').sub(world.velocity('earth'))).normalize()
  // Lead the Moon by 45° so it advances into the encounter.
  radial.applyAxisAngle(pole, Math.PI / 4)
  const along = pole.clone().cross(radial)
  const at = earth.position.clone().addScaledVector(radial, offset).addScaledVector(along, -2.5)
  const velocity = world.velocity('earth').add(along.setLength(speed))
  return { focus: 'earth', pole, radii: 3.2 * at.distanceTo(earth.position) / earth.body.radius, changes: [
    { kind: 'add', object, at, velocity },
  ] }
}

/** Replace the Moon with an equal twin. Start at apoapsis and keep the pair's
 * centre of mass on Earth's original heliocentric trajectory. */
export const twoEarths: Prepare = (world, separation = 60000, eccentricity = 0) => {
  const earth = world.get('earth'), velocity = world.velocity('earth')
  const object = { ...guest(world, earth.body)!, name: 'Earth II' }
  const pole = new Vector3(0, 1, 0)
  const offset = pole.clone().cross(earth.position).setLength(separation / 2)
  const speed = Math.sqrt(2 * EARTH_GM * (1 - eccentricity) / separation)
  const motion = pole.clone().cross(offset).setLength(speed / 2)
  return { focus: 'earth', pole, radii: 3.2 * separation / earth.body.radius, changes: [
    { kind: 'remove', id: 'moon' },
    { kind: 'move', id: 'earth', at: earth.position.clone().sub(offset), velocity: velocity.clone().sub(motion) },
    { kind: 'add', object, at: earth.position.clone().add(offset), velocity: velocity.add(motion) },
  ] }
}

/** The Sun lies on the line of nodes. Start just before the first crossing and
 * leave the real Moon untouched so its response comes from the new satellite. */
export const secondMoon: Prepare = (world, distance = 120000, mass = 2, inclination = 0) => {
  const earth = world.get('earth'), moon = body('moon')
  const object = { ...guest(world, moon)!, name: 'Second Moon', gm: moon.gm! * mass, radius: moon.radius * Math.cbrt(mass) }
  const light = earth.position.clone().normalize().negate()
  const pole = earth.position.clone().cross(world.velocity('earth')).normalize().applyAxisAngle(light, inclination * Math.PI / 180)
  const radius = light.clone().applyAxisAngle(pole, -Math.asin(24000 / distance)).multiplyScalar(distance)
  const at = earth.position.clone().add(radius)
  const velocity = world.velocity('earth').add(pole.clone().cross(radius).setLength(Math.sqrt((EARTH_GM + object.gm) / distance)))
  return { focus: 'earth', radii: 4.2, yaw: Math.atan2(light.x, light.z) + 0.4, changes: [
    { kind: 'add', object, at, velocity },
  ] }
}

/** Put Saturn on the night side, above or below its equator as seen from Earth,
 * so its rings open towards the viewer. Transfer its entire system in one move. */
export const saturnNextDoor: Prepare = (world, distance = 800000, percent = 100) => {
  const earth = world.get('earth'), saturn = world.get('saturn')
  const north = new Vector3(0, 1, 0).applyQuaternion(saturn.spin)
  const away = earth.position.clone().normalize()
  const radial = away.addScaledVector(north, away.dot(north) < 0 ? -0.55 : 0.55).normalize()
  const at = earth.position.clone().addScaledVector(radial, distance)
  const speed = Math.sqrt((EARTH_GM + saturn.body.gm!) / distance) * percent / 100
  const velocity = world.velocity('earth').add(north.cross(radial).setLength(speed))
  return { focus: 'earth', radii: 5, changes: [
    { kind: 'move', id: 'saturn', at, velocity, withMoons: true },
  ] }
}

/** A Mars-density world would hit Jupiter before it broke up. Give a separate
 * giant the same radius but adjustable mass, leaving Jupiter's moons undisturbed. */
export const brokenPlanet: Prepare = (world, periapsis = 82000, mass = 6) => {
  const jupiter = body('jupiter'), mars = body('mars')
  const giant = { ...guest(world, jupiter)!, name: 'Super-Jupiter', gm: jupiter.gm! * mass }
  const rock = { ...guest(world, body('strayplanet'))!, name: 'Rocky world', gm: mars.gm!, radius: mars.radius, material: 'Rock and iron' }
  const orbit = orbitAround(world, 'sun', giant, 3.2 * AU, 90, 0)
  const apoapsis = 220000
  const speed = Math.sqrt(2 * (giant.gm + rock.gm) * periapsis / (apoapsis * (apoapsis + periapsis)))
  const radial = new Vector3(1, 0, 0), along = new Vector3(0, 0.8, 0.6)
  const at = orbit.at.clone().addScaledVector(radial, apoapsis)
  const velocity = orbit.velocity.clone().addScaledVector(along, speed)
  return { focus: giant.id, pole: radial.cross(along), radii: 10, changes: [
    { kind: 'add', object: giant, ...orbit },
    { kind: 'add', object: rock, at, velocity },
  ] }
}
