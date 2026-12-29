import { BackSide, BoxGeometry, CanvasTexture, Group, MathUtils, Mesh, RepeatWrapping, Vector2, Vector3 } from 'three'
import { LUXOR, solarEclipseAt, type EclipseObserver } from '../sim/solar-eclipse.ts'
import fragmentShader from './glsl/solar-eclipse.frag?raw'
import { paint } from './paint.ts'

/** Both eyes see the same distant sky. Ignore translations, including the floating origin, but honour the group's rotation. */
const vertexShader = `
  varying vec3 vRay;
  void main() {
    vRay = position;
    gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.);
    #ifdef USE_REVERSED_DEPTH_BUFFER
      gl_Position.z = 0.;
    #else
      gl_Position.z = gl_Position.w;
    #endif
  }`

export class SolarEclipse {
  readonly group = new Group()
  private readonly uniforms = {
    uSun: { value: new Vector3() }, uRight: { value: new Vector3() }, uRadius: { value: 0 },
    uMoon: { value: new Vector3() }, uLight: { value: 0 }, uCorona: { value: 0 }, uFlash: { value: 0 },
    uRoll: { value: 0 }, uFlow: { value: new Vector2() }, uNile: { value: false }, uShore: { value: null as CanvasTexture | null },
  }

  constructor() {
    const sky = new Mesh(new BoxGeometry(2, 2, 2), paint({
      uniforms: this.uniforms, vertexShader, fragmentShader, side: BackSide, depthWrite: false,
    }))
    sky.frustumCulled = false
    sky.renderOrder = -10
    this.group.add(sky)
  }

  /** Framed enlarges both discs up to 24×, backing off near the horizon. In true scale −Z is north, +X east. */
  update(ut: number, observer: EclipseObserver = LUXOR, framing: 'framed' | 'true' = 'framed') {
    const sky = solarEclipseAt(ut, observer), u = this.uniforms, nile = observer.landscape === 'nile'
    if (!u.uShore.value || u.uNile.value !== nile) {
      u.uShore.value?.dispose()
      u.uShore.value = panorama(nile)
      u.uNile.value = nile
    }
    const framed = framing === 'framed', { DEG2RAD, smoothstep, clamp } = MathUtils
    const elevation = DEG2RAD * (framed ? Math.min(16, sky.altitude) : sky.altitude)
    const bearing = framed ? 0 : DEG2RAD * sky.azimuth
    const zoom = framed ? clamp(1.6 * sky.altitude, 1, 24) : 1
    u.uSun.value.set(Math.sin(bearing) * Math.cos(elevation), Math.sin(elevation), -Math.cos(bearing) * Math.cos(elevation))
    u.uRight.value.set(Math.cos(bearing), 0, Math.sin(bearing))
    u.uRadius.value = Math.tan(sky.sunRadius * zoom)
    u.uMoon.value.set(sky.right, sky.up, sky.moonRatio)
    u.uRoll.value = sky.parallacticAngle
    const phase = (ut % 1) * Math.PI * 48
    u.uFlow.value.set(Math.cos(phase), Math.sin(phase))
    // Compress the enormous change in illuminance. The diamond is visible for seconds around each internal contact.
    const visible = 1 - sky.obscuration, gap = Math.hypot(sky.right, sky.up) + 1 - sky.moonRatio
    u.uLight.value = Math.sqrt(visible) * smoothstep(sky.altitude, -6, 12)
    u.uCorona.value = 1 - smoothstep(visible, 0, 0.008)
    u.uFlash.value = Math.exp(-((gap / 0.0025) ** 2))
    return sky
  }
}

/** A stylised Nile bank, painted once in degrees of bearing and elevation. Other locations get just the distant hills. */
function panorama(nile: boolean) {
  const canvas = document.createElement('canvas')
  canvas.width = 4096
  canvas.height = 384
  const c = canvas.getContext('2d')!
  c.setTransform(canvas.width / 360, 0, 0, -16, canvas.width / 2, 320)
  let seed = 2027
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  function shape(ink: string, ...points: number[]) {
    c.beginPath()
    for (let i = 0; i < points.length; i += 2) c.lineTo(points[i]!, points[i + 1]!)
    c.fillStyle = ink
    c.fill()
  }
  function block(ink: string, x: number, y: number, w: number, h: number) {
    c.fillStyle = ink
    c.fillRect(x, y, w, h)
  }

  for (const [layer, ink] of ['#d3aca0', '#b77f63', '#956347'].entries()) {
    const ridge = (x: number) => {
      const a = x * Math.PI / 180 + layer
      return 3.2 - layer * 1.25 + 0.88 * Math.sin(9 * a) + 0.37 * Math.cos(34 * a) + 0.14 * Math.sin(83 * a) + random() * 0.17
    }
    c.beginPath()
    c.moveTo(-180, -0.8)
    for (let x = -180; x <= 180; x += 0.125) c.lineTo(x, ridge(x))
    c.lineTo(180, -0.8)
    c.fillStyle = ink
    c.fill()
    for (let x = -180; x < 180; x += 0.3 + random()) {
      const y = ridge(x) - 0.18
      shape('#46284625', x, y, x + 0.7, y * 0.44, x + 1.3, 0, x + 0.8, 0)
    }
  }
  if (nile) {
    for (let x = -180; x < 180; x += 0.15 + random() * 0.5) {
      const h = random() ** 2 * 1.2
      block(random() < 0.5 ? '#a77855' : '#c99867', x, -0.75, random() * 0.7, h + 0.6)
      block('#765044', x, -0.75, 0.12, h + 0.6)
    }
    temple()
    block('#77653a', -180, -0.76, 360, 0.65)
    block('#dfad76', -180, -0.8, 360, 0.12)
    for (let x = -180; x < 180; x += random() * 2 + 0.35) palm(x, 0.5 + 2.3 * random() ** 2)
    for (const [x, h] of [[-32, 13], [-30, 8], [-23, 4], [-17, 7], [-16, 5], [29, 6], [33, 11], [35, 7]] as const) palm(x, h)
    for (const [x, size] of [[-9, 1.1], [4, 0.6]] as const) {
      shape('#442d2c', x - 1.9 * size, -1.2, x + 1.7 * size, -1.2, x + size, -1.55, x - size, -1.55)
      shape('#f4dec1', x - size, -1.05, x + size, -0.88, x + 1.2 * size, -1 + 3.8 * size)
      shape('#af8669', x + size, -0.88, x + size * 0.7, -1.04, x + 1.2 * size, -1 + 3.8 * size)
    }
  }
  const texture = new CanvasTexture(canvas)
  texture.wrapS = RepeatWrapping
  return texture

  function temple() {
    for (let x = 20; x < 32; x += 1.2) {
      block('#744230', x, 0, 0.76, 3.5)
      block('#d99557', x, 0, 0.45, 3.5)
      block('#ac633d', x - 0.16, 3.35, 1.1, 0.32)
    }
    block('#b9754b', 20, 3.67, 12, 0.5)
    block('#492e25', 14, 0, 3, 3.9)
    block('#ffca7e', 14, 3.9, 3, 0.22)
    for (const x of [9, 16.3]) {
      shape('#ca8652', x, 0, x + 0.64, 5.6, x + 5.4, 5.6, x + 6, 0)
      shape('#7a4538', x + 5.4, 5.6, x + 6, 5.4, x + 6.6, 0, x + 6, 0)
      block('#e8ac69', x + 0.5, 5.54, 5, 0.24)
      block('#83492e', x + 0.64, 5.34, 4.8, 0.18)
      for (let i = 1; i <= 4; i++) {
        block('#994e2e', x + i + 0.4, 0.3, 0.21, 4.65)
        block('#e9a363', x + i + 0.61, 0.3, 0.09, 4.65)
      }
      for (let i = 1; i <= 14; i++) block('#76371732', x + 0.64, i * 0.36, 4.8, 0.04)
    }
    shape('#673b2c', 13, 0, 13.23, 8.6, 13.51, 9.25, 13.8, 8.6, 14, 0)
    shape('#f1b86d', 13, 0, 13.23, 8.6, 13.51, 9.25, 13.57, 0)
  }

  function palm(x: number, h: number) {
    const top = x + (random() - 0.5) * h * 0.42, y = h - 0.61, w = 0.018 * h
    shape('#463026', x - w, -0.6, top - w * 0.64, y, top + w * 0.64, y, x + w, -0.6)
    for (let i = 0; i < 13; i++) {
      const dx = (i % 2 ? -1 : 1) * (0.09 + 0.23 * random()) * h, dy = h * (0.41 * random() - 0.22)
      c.beginPath()
      c.moveTo(top, y)
      c.quadraticCurveTo(top + dx * 0.5, y + dy + 0.2 * h, top + dx, y + dy)
      // Separate leaflets only on palms close enough to resolve them.
      if (h > 3) {
        for (let j = 19; j > 0; j--) {
          const t = j / 20, drop = j % 2 ? 0.22 : 0.04
          c.lineTo(top + dx * t, y + dy * t * (2 - t) + h * (0.4 - drop) * t * (1 - t))
        }
      } else c.quadraticCurveTo(top + dx * 0.5, y + dy + 0.08 * h, top, y - w)
      c.fillStyle = i % 3 ? '#3d4629' : '#696531'
      c.fill()
    }
  }
}
