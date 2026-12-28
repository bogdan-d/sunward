import { DataTexture, LinearFilter, RedFormat, Vector3 } from 'three'
import type { Surface } from '../sim/surface.ts'
import { LocalFrame } from '../sim/surface-nav.ts'

const size = 512, span = 32, pitch = 0.18
const point = new Vector3(), step = new Vector3(), delta = new Vector3()

/** Keep prints in metres on the rotating body. A small single-channel tile follows the viewer,
 * so the marks conform to the actual terrain even when the mesh changes resolution. */
export class Tracks {
  readonly uniforms = {
    uTracks: { value: null as DataTexture | null }, uTracked: { value: false },
    uTrackCentre: { value: new Vector3() }, uTrackX: { value: new Vector3() }, uTrackY: { value: new Vector3() },
  }
  private ground?: Surface
  private readonly origin = new Vector3()
  private readonly frame = new LocalFrame(new Vector3(1, 0, 0), 1)
  private history?: Float64Array
  private readonly previous = Array.from({ length: 6 }, () => new Vector3())
  private cursor = 0
  private length = 0
  private dirty = false
  private elapsed = 0

  clear() {
    this.ground = undefined
    this.cursor = this.length = 0
    this.uniforms.uTracked.value = false
    this.origin.setScalar(0)
    for (const p of this.previous) p.setScalar(0)
  }

  update(ground: Surface, eye: Vector3, anchor: Vector3, dt: number) {
    if (this.ground && (ground !== this.ground || !ground.parked)) this.clear()
    const rover = ground.walker?.vehicle
    if (!rover && !this.length) return
    this.ground = ground
    const u = this.uniforms
    if (!u.uTracks.value) {
      const tile = u.uTracks.value = new DataTexture(new Uint8Array(size * size), size, size, RedFormat)
      tile.magFilter = tile.minFilter = LinearFilter
      this.history = new Float64Array(32768 * 6)
    }
    const coords = this.history!, tile = u.uTracks.value
    this.elapsed += dt
    if (point.copy(eye).multiplyScalar(1000).distanceToSquared(this.origin) > 8 * 8) {
      this.origin.copy(point)
      this.frame.align(point.normalize())
      u.uTrackX.value.copy(this.frame.east).multiplyScalar(1000 / span)
      u.uTrackY.value.copy(this.frame.north).multiplyScalar(1000 / span)
      tile.image.data!.fill(0)
      for (let i = 0; i < this.length; i += 6) this.stamp(i)
      this.dirty = true
      this.elapsed = 1
    }
    u.uTrackCentre.value.copy(this.origin).multiplyScalar(0.001).sub(anchor)
    for (let i = 0; i < 6; i++) {
      const last = this.previous[i]!, w = rover?.wheels[i]
      if (!rover || !w?.contact) { last.setScalar(0); continue }
      point.addVectors(rover.centre, w.point)
      step.subVectors(point, last)
      const moved = step.length()
      if (moved > 3) { last.copy(point); continue }
      if (moved < pitch) continue
      step.divideScalar(moved)
      for (let d = pitch; d <= moved; d += pitch) {
        last.addScaledVector(step, pitch)
        last.toArray(coords, this.cursor)
        step.toArray(coords, this.cursor + 3)
        this.stamp(this.cursor)
        this.length = Math.max(this.length, this.cursor + 6)
        this.cursor = (this.cursor + 6) % coords.length
        this.dirty = true
      }
    }
    if (this.dirty && this.elapsed >= 0.05) {
      tile.needsUpdate = true
      this.dirty = false
      this.elapsed = 0
      u.uTracked.value = this.length > 0
    }
  }

  private stamp(i: number) {
    const data = this.uniforms.uTracks.value!.image.data!, { east, north } = this.frame
    delta.fromArray(this.history!, i).sub(this.origin)
    if (delta.lengthSq() > span * span) return
    const x = delta.dot(east) * size / span + size / 2, y = delta.dot(north) * size / span + size / 2
    delta.fromArray(this.history!, i + 3)
    const a = delta.dot(east), b = delta.dot(north)
    for (let j = Math.max(0, Math.floor(y) - 3); j <= Math.min(size - 1, y + 3); j++) {
      for (let k = Math.max(0, Math.floor(x) - 3); k <= Math.min(size - 1, x + 3); k++) {
        const dx = k + 0.5 - x, dy = j + 0.5 - y
        const across = Math.abs(b * dx - a * dy), along = a * dx + b * dy
        if (across > 2.95 || Math.abs(along) > 1.65) continue
        const tooth = Math.abs(along + 0.31 * (across - 1.5)) < 0.7
        const index = j * size + k
        data[index] = Math.max(data[index]!, tooth ? 241 : across > 2.28 ? 168 : 83)
      }
    }
  }
}
