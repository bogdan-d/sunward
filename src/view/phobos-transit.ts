import { CanvasTexture, Vector2 } from 'three'
import { PHOBOS_LIMB, phobosAt } from '../sim/phobos-transit.ts'
import fragmentShader from './glsl/phobos-transit.frag?raw'
import { groundSky, horizon } from './solar-eclipse.ts'

/** Framed Mastcam-Z reconstruction. The enlarged Sun stays ahead while the simulation clock drives the pass. */
export class PhobosTransit {
  private readonly offset = new Vector2()
  readonly group = groundSky(fragmentShader, {
    uOffset: { value: this.offset }, uMask: { value: silhouette() }, uJezero: { value: jezero() },
  })

  update(ut: number): void {
    const { right, up } = phobosAt(ut)
    this.offset.set(right, up)
  }
}

/** The mask spans 1.2 solar radii. Its transparent border clamps to empty sky outside the silhouette. */
function silhouette() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 192
  const c = canvas.getContext('2d')!
  c.setTransform(160, 0, 0, -160, 96, 96)
  for (const [x, y] of PHOBOS_LIMB) c.lineTo(x, y)
  c.fill()
  return new CanvasTexture(canvas)
}

/** Illustrative crater rim, eroded outcrops and wind-scoured floor. No local elevation map. */
function jezero() {
  const { c, random, shape, block, texture } = horizon(397, 8)
  for (const [layer, ink] of ['#d39b7e', '#b97a5b', '#a8603c'].entries()) {
    c.beginPath()
    c.moveTo(-180, -16)
    for (let x = -180; x <= 180; x += 0.125) {
      const a = x * Math.PI / 180 + layer
      const y = 2.2 - layer * 1.2 + 0.67 * Math.sin(11 * a) + 0.24 * Math.sin(37 * a) + 0.14 * Math.cos(82 * a)
      c.lineTo(x, y + random() * 0.16)
    }
    c.lineTo(180, -16)
    c.fillStyle = ink
    c.fill()
  }
  for (const [x, w, h] of [[-133, 34, 4], [-59, 20, 2.7], [-28, 17, 4], [19, 13, 3], [60, 35, 4.7], [110, 30, 3]] as const) {
    shape('#834328', x - w, -1, x - 0.4 * w, h * 0.53, x - 0.3 * w, h, x + 0.18 * w, h, x + 0.3 * w, h * 0.55, x + w, -1)
    shape('#b7633b', x - w, -1, x - 0.3 * w, h, x - 0.09 * w, h, x - 0.19 * w, 1, x + 0.2 * w, -1)
    for (let j = 0; j < 19; j++) {
      const y = random() * h
      block(j % 3 ? '#6d341f88' : '#f5ae7288', x - 0.29 * w, y, (0.18 + random() * 0.31) * w, 0.09)
    }
    block('#e5925a', x - 0.31 * w, h, 0.5 * w, 0.15)
  }
  block('#cb7849', -180, -16, 360, 15.1)
  for (let i = 0; i < 2800; i++) {
    const x = random() * 360 - 180, y = -1 - 14 * random() ** 2, w = -y * (0.02 + 0.16 * random() ** 3)
    block(i % 2 ? '#f5b27755' : '#9d4c3255', x, y, w * 4, 0.1)
    if (i % 3) continue
    shape('#743a2a', x - w, y, x + w, y, x + 1.8 * w, y - 0.23 * w, x, y - 0.19 * w)
    shape('#693c32', x - w, y, x - 0.5 * w, y + 0.63 * w, x + 0.43 * w, y + 0.5 * w, x + w, y)
    shape('#e49f70', x - w, y, x - 0.5 * w, y + 0.63 * w, x + 0.43 * w, y + 0.5 * w, x - 0.28 * w, y + 0.36 * w)
  }
  return texture
}
