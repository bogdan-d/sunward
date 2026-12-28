import { Vector3 } from 'three'
import type { Body } from '../data/bodies.ts'
import { datum, groundRadius, type Heights } from '../sim/elevation.ts'
import { LocalFrame } from '../sim/surface-nav.ts'

export interface MapSurvey {
  body: Body
  up: number[]
  span: number
}

export interface Relief {
  pixels: Uint8ClampedArray<ArrayBuffer>
  size: number
  contour: number
}

/** Sample the terrain on the existing ground worker. Contours use metres above the same datum as the suit. */
export function topography({ body, up, span }: MapSurvey, heights?: Heights): Relief {
  const size = 320, stride = size + 2, step = span / size
  const p = new Vector3(), frame = new LocalFrame(new Vector3().fromArray(up), body.radius)
  const field = new Float32Array(stride * stride)
  let low = Infinity, high = -Infinity
  for (let j = 0; j < stride; j++) for (let i = 0; i < stride; i++) {
    frame.point((i - stride / 2 + 0.5) * step, (stride / 2 - j - 0.5) * step, p)
    const elevation = 1000 * (groundRadius(body, p, heights, step * 0.5) - datum(body, p))
    field[j * stride + i] = elevation
    low = Math.min(low, elevation)
    high = Math.max(high, elevation)
  }
  const spanM = Math.max(high - low, 1)
  const unit = 10 ** Math.floor(Math.log10(spanM / 12))
  const contour = Math.max(1, unit * [1, 2, 5, 10].find(n => n * unit >= spanM / 12)!)
  const pixels = new Uint8ClampedArray(size * size * 4)
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = (j + 1) * stride + i + 1, h = field[k]!
    const dx = (field[k + 1]! - field[k - 1]!) / 2, dy = (field[k + stride]! - field[k - stride]!) / 2
    const gradient = Math.hypot(dx, dy), t = (h - low) / spanM
    // Light from the north-west. Fade contours where many would fall inside the same pixel.
    const shade = 0.92 + 0.58 * (dx + dy) / Math.hypot(gradient, step * 125)
    const index = Math.round(h / contour), major = index % 5 === 0
    const coverage = Math.abs(h - index * contour) / Math.max(gradient, 0.0001)
    const ink = gradient > 0.0001 ? (major ? 87 : 45) * Math.max(0, 1 - coverage / (major ? 1.1 : 0.77)) * Math.max(0, 1 - gradient / contour) : 0
    const out = (j * size + i) * 4
    pixels[out] = (12 + 105 * t ** 2) * shade + ink
    pixels[out + 1] = (40 + 81 * t) * shade + ink
    pixels[out + 2] = (63 + 38 * Math.sin(t * 2.8)) * shade + ink
    pixels[out + 3] = 255
  }
  return { size, pixels, contour }
}
