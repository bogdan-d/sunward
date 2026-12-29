import { Euler, Quaternion, Vector3 } from 'three'

// kpc and Myr. The two Plummer spheres stand in for the enclosed mass of stars,
// gas and dark matter. GM = 0.42 and 0.30 kpc³/Myr², about 93 and 67 billion Suns.
const primary = { gm: 0.42, soft: 2.6, radius: 11.6, arms: 2, plane: new Quaternion().setFromEuler(new Euler(0.46, 0, 0.22, 'ZXY')) }
const secondary = { gm: 0.30, soft: 2.2, radius: 9.4, arms: 3, plane: new Quaternion().setFromEuler(new Euler(-0.36, 0, -0.46, 'ZXY')) }
const total = primary.gm + secondary.gm
const start = new Vector3(26, 0, 0), approach = new Vector3(-0.18, 0.0231, -0.1024)
const dt = 2, steps = 300
const fraction = (companion: boolean) => (companion ? primary.gm : -secondary.gm) / total

export const collisionMyr = (seconds: number) => Math.min(dt * steps, Math.max(0, seconds * 10))

// A drag concentrated where the halos overlap approximates dynamical friction.
// Integrate the relative orbit once. The barycentre stays at the origin.
function encounter() {
  const path = [start.clone().addScaledVector(approach, -dt), start]
  for (let i = 0; i <= steps; i++) {
    const p = path[i + 1]!, previous = path[i]!, r2 = p.lengthSq() + 9
    const gravity = dt * dt * total / (r2 * Math.sqrt(r2))
    const drag = 0.5 * dt * 0.12 * (9 / r2) ** 2
    if (i === 0) previous.addScaledVector(p, -0.5 * gravity).addScaledVector(approach, -dt * drag)
    path.push(p.clone().multiplyScalar(2 - gravity).addScaledVector(previous, drag - 1).divideScalar(1 + drag))
  }
  return path
}

const path = encounter()

/** Local position of one nucleus, also suitable for a tracking camera. */
export function galaxyCore(seconds: number, companion = false, out = new Vector3()) {
  const frame = collisionMyr(seconds) / dt, i = Math.round(frame), u = frame - i
  return out.copy(path[i + 1]!).multiplyScalar(0.75 - u * u)
    .addScaledVector(path[i]!, 0.5 * (0.5 - u) ** 2)
    .addScaledVector(path[i + 2]!, 0.5 * (0.5 + u) ** 2)
    .multiplyScalar(fraction(companion))
}

/** One massless tracer per stellar association or patch of interstellar gas. */
function disks(p: Float32Array, drift: Float32Array, population: Float32Array) {
  let seed = 1938
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const scatter = () => 2 * (random() + random() + random() - 1.5)
  const at = new Vector3(), velocity = new Vector3(), spin = new Quaternion(), angles = new Euler()
  for (let i = 0; i < p.length / 3; i++) {
    const companion = random() < secondary.gm / total, host = companion ? secondary : primary
    const { gm, radius, soft, arms } = host
    // An exponential disk, with young associations and thin dust lanes on
    // opposite sides of its trailing arms. The bulge has no preferred pole.
    const pick = random(), bulge = pick < 0.11, field = pick < 0.36
    const dust = !field && pick < 0.48, young = pick > 0.93
    let r: number
    do r = -Math.log(random() * random()) * (bulge ? 0.52 : radius / 3.4)
    while (r > radius)
    const arm = Math.floor(random() * arms) * 2 * Math.PI / arms
    const lane = dust ? 0.16 : young ? -0.13 : 0
    const angle = field ? random() * 2 * Math.PI : arm - 2.6 * Math.log1p(0.55 * r) + 0.09 * Math.sin(2.4 * r + arm)
      + lane + scatter() * (dust ? 0.078 : young ? 0.115 : 0.21) * (1 + 1.7 / (r + 0.3))
    const x = r * Math.cos(angle), z = -r * Math.sin(angle), height = field ? 0.32 : dust ? 0.05 : 0.13
    const plane = bulge ? spin.setFromEuler(angles.set(Math.acos(2 * random() - 1), 2 * Math.PI * random(), 0, 'YXZ')) : host.plane
    at.set(x, bulge ? 0 : height * scatter(), z).applyQuaternion(plane)
    velocity.set(z, bulge ? 0 : height * scatter(), -x).applyQuaternion(plane)
    const r2 = r * r + soft * soft
    velocity.multiplyScalar(Math.sqrt(gm / (r2 * Math.sqrt(r2))))
    at.addScaledVector(start, fraction(companion)).toArray(p, 3 * i)
    velocity.addScaledVector(approach, fraction(companion)).multiplyScalar(dt).toArray(drift, 3 * i)
    population[4 * i] = bulge ? 0 : field ? 1 : dust ? 2 : young ? 4 : 3
    population[4 * i + 1] = r / radius
    population[4 * i + 2] = random()
    population[4 * i + 3] = companion ? 1 : 0
  }
}

export interface GalaxySamples {
  population: Float32Array<ArrayBuffer>
  checkpoints: Float32Array<ArrayBuffer>[]
}

/** Fixed-step leapfrog. The loader prepares a checkpoint every three seconds, so even
 * jumping to the final merger costs at most fourteen small steps on the headset. */
export function galacticDisks(count: number, saved?: GalaxySamples) {
  const state = new Float32Array(9 * count)
  const p = state.subarray(0, count * 3), drift = state.subarray(count * 3, count * 6), bend = state.subarray(count * 6)
  const population = saved?.population ?? new Float32Array(count * 4), positions = new Float32Array(count * 3)
  if (!saved) disks(p, drift, population)
  const stride = 15, checkpoints = saved?.checkpoints ?? []
  let frame = -1

  function advance() {
    frame++
    const orbit = path[frame + 1]!, a = fraction(false), b = fraction(true)
    const ax = a * orbit.x, ay = a * orbit.y, az = a * orbit.z
    const bx = b * orbit.x, by = b * orbit.y, bz = b * orbit.z
    const kick = frame ? 2 : 1
    for (let i = 0; i < p.length; i += 3) {
      if (frame) {
        p[i]! += drift[i]!
        p[i + 1]! += drift[i + 1]!
        p[i + 2]! += drift[i + 2]!
      }
      const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!
      const dx = ax - x, dy = ay - y, dz = az - z, ex = bx - x, ey = by - y, ez = bz - z
      const r2 = dx * dx + dy * dy + dz * dz + primary.soft ** 2
      const s2 = ex * ex + ey * ey + ez * ez + secondary.soft ** 2
      const f = 0.5 * dt * dt * primary.gm / (r2 * Math.sqrt(r2))
      const g = 0.5 * dt * dt * secondary.gm / (s2 * Math.sqrt(s2))
      bend[i] = f * dx + g * ex
      bend[i + 1] = f * dy + g * ey
      bend[i + 2] = f * dz + g * ez
      drift[i]! += kick * bend[i]!
      drift[i + 1]! += kick * bend[i + 1]!
      drift[i + 2]! += kick * bend[i + 2]!
    }
    if (frame % stride === 0) checkpoints[frame / stride] = state.slice()
  }

  function sample(seconds: number) {
    const t = collisionMyr(seconds) / dt, target = Math.round(t)
    const key = Math.min(checkpoints.length - 1, Math.floor(target / stride))
    if (target < frame || key * stride > frame) {
      state.set(checkpoints[key]!)
      frame = key * stride
    }
    while (frame < target) advance()
    // Centred quadratic spline through the leapfrog drifts, continuous in
    // velocity even when a step boundary passes right in front of the eye.
    const u = t - frame, w = (u - 0.5) ** 2
    for (let i = 0; i < p.length; i++) positions[i] = p[i]! + u * drift[i]! + w * bend[i]!
    return positions
  }

  return { population, checkpoints, sample }
}
