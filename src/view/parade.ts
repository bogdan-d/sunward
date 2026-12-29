import { BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Group, Mesh, PlaneGeometry, Points, Vector3 } from 'three'
import { paradeAt, TEIDE } from '../sim/parade.ts'
import type { World } from '../sim/world.ts'
import fragmentShader from './glsl/parade.frag?raw'
import { additive, paint } from './paint.ts'
import type { SkyData } from './sky.ts'

const R = 500, DEG = Math.PI / 180
const colors: Record<string, string> = {
  Mars: '#ffac81', Uranus: '#88e3ed', Neptune: '#8eb8ff', Venus: '#ffefc1', Saturn: '#ffcd86',
}

/** The map and the view towards the western horizon sample the same azimuthal equidistant sky. */
export class Parade {
  readonly group = new Group()
  private readonly canvas = document.createElement('canvas')
  private readonly map = new CanvasTexture(this.canvas)
  private readonly markers = new Map<string, ReturnType<typeof marker>>()
  private readonly uniforms = { sunlight: { value: new Vector3() }, chart: { value: this.map }, extent: { value: 0 } }
  private readonly stars = new Points(new BufferGeometry(), paint({
    ...additive, depthTest: false, uniforms: { sunlight: this.uniforms.sunlight },
    vertexShader: `
      void main() {
        gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.);
        gl_Position.z = 0.;
        if (position.y < .025) gl_Position.x = 2. * gl_Position.w;
        gl_PointSize = 4.;
      }`,
    fragmentShader: `
      uniform vec3 sunlight;
      void main() {
        vec2 p = gl_PointCoord * 2. - 1.;
        float dusk = 1. - .93 * smoothstep(-.31, .06, sunlight.y);
        gl_FragColor = vec4(vec3(.47,.59,.78)*exp(-4.*dot(p,p))*dusk,1.);
      }`,
  }))
  private last = -Infinity
  private refreshed = 0

  constructor() {
    this.canvas.width = this.canvas.height = 1280
    const mesh = new Mesh(new BoxGeometry(2, 2, 2), paint({
      side: BackSide, depthWrite: false, uniforms: this.uniforms,
      vertexShader: `
        varying vec3 vRay;
        void main() {
          vRay = position;
          gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.);
          #ifdef USE_REVERSED_DEPTH_BUFFER
            gl_Position.z = 0.;
          #else
            gl_Position.z = gl_Position.w;
          #endif
        }`,
      fragmentShader,
    }))
    mesh.frustumCulled = false
    mesh.renderOrder = -10
    this.stars.frustumCulled = false
    this.stars.renderOrder = -1
    this.group.add(mesh, this.stars)
  }

  update(world: World, sky: SkyData, extent: number) {
    if (!!this.uniforms.extent.value !== !!extent) this.last = -Infinity
    this.uniforms.extent.value = extent
    const now = performance.now(), diff = Math.abs(this.last - world.ut) * 86400
    if (diff < (extent ? 30 : 15) || (Number.isFinite(this.last) && now < this.refreshed + (extent ? 400 : 200))) return
    this.refreshed = now
    this.last = world.ut
    const { planets, sun } = paradeAt(world.ut)
    direction(this.uniforms.sunlight.value, sun.azimuth, sun.altitude)
    for (const { name, azimuth, altitude } of planets) {
      let label = this.markers.get(name)
      if (!extent && !label) {
        label = marker(name)
        this.markers.set(name, label)
        this.group.add(label.mesh)
      }
      if (!label) continue
      label.mesh.visible = !extent && altitude > 0
      if (label.mesh.visible) direction(label.at, azimuth, altitude)
    }
    // Orient Sunward's J2000 constellation catalogue in the observer's local frame.
    const lat = TEIDE.latitude * DEG, lon = TEIDE.longitude * DEG
    const spin = world.get('earth').spin
    const up = new Vector3(Math.cos(lon) * Math.cos(lat), Math.sin(lat), -Math.sin(lon) * Math.cos(lat)).applyQuaternion(spin)
    const east = new Vector3(-Math.sin(lon), 0, -Math.cos(lon)).applyQuaternion(spin)
    const north = up.clone().cross(east)
    const dir = new Vector3()
    // The ground view only needs the star directions. Avoid uploading the whole chart for them.
    this.stars.visible = !extent
    if (!extent) {
      const g = this.stars.geometry
      if (!g.hasAttribute('position')) g.setAttribute('position', new BufferAttribute(new Float32Array(sky.stars.length * 3), 3))
      const positions = g.getAttribute('position')
      for (const [i, [, x, y, z]] of sky.stars.entries()) {
        dir.set(x, y, z)
        positions.setXYZ(i, dir.dot(north), dir.dot(up), dir.dot(east))
      }
      positions.needsUpdate = true
      return
    }
    const c = this.canvas.getContext('2d')!
    c.setTransform(1, 0, 0, 1, 640, 640)
    c.lineWidth = 1
    c.fillStyle = '#070911'
    c.fillRect(-640, -640, 1280, 1280)
    const point = (azimuth: number, altitude: number) => {
      const r = R * (1 - altitude / 90)
      return { x: -r * Math.sin(azimuth * DEG), y: -r * Math.cos(azimuth * DEG) }
    }
    const circle = (x: number, y: number, r: number, fill?: string) => {
      c.beginPath()
      c.arc(x, y, r, 0, 2 * Math.PI)
      if (fill) { c.fillStyle = fill; c.fill() } else c.stroke()
    }
    const line = (x: number, y: number, u: number, v: number) => {
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(u, v)
      c.stroke()
    }
    c.save()
    c.strokeStyle = '#799fc2'
    circle(0, 0, R)
    c.clip()
    const light = point(sun.azimuth, sun.altitude)
    const dusk = c.createRadialGradient(light.x, light.y, 0, light.x, light.y, R * 1.72)
    dusk.addColorStop(0, '#ffb968')
    dusk.addColorStop(0.18, '#b06354')
    dusk.addColorStop(0.42, '#3c4974')
    dusk.addColorStop(0.66, '#142849')
    dusk.addColorStop(1, '#071325')
    c.fillStyle = dusk
    c.globalAlpha = Math.max(0.12, Math.min(1, (sun.altitude + 18) / 12))
    c.fillRect(-R, -R, R * 2, R * 2)
    c.globalAlpha = 1
    c.strokeStyle = '#b7d6fa30'
    for (let i = 1; i < 6; i++) circle(0, 0, R * i / 6)
    for (let i = 0; i < 360; i += 30) {
      const p = point(i, 0)
      line(0, 0, p.x, p.y)
    }

    const project = (x: number, y: number, z: number) => {
      dir.set(x, y, z)
      return point(Math.atan2(dir.dot(east), dir.dot(north)) / DEG, Math.asin(Math.max(-1, Math.min(1, dir.dot(up)))) / DEG)
    }
    c.strokeStyle = '#c9e2ff40'
    for (const [x, y, z, a, b, d] of sky.segments) {
      const p = project(x!, y!, z!), q = project(a!, b!, d!)
      if (Math.hypot(p.x - q.x, p.y - q.y) < R) line(p.x, p.y, q.x, q.y)
    }
    for (const [, x, y, z] of sky.stars) {
      const p = project(x, y, z)
      circle(p.x, p.y, 1.7, '#cfe9ffcf')
    }
    c.setLineDash([6, 9])
    c.strokeStyle = '#ffeac597'
    c.lineWidth = 2
    let previous
    for (let i = 0; i <= 360; i++) {
      const p = project(Math.cos(i * DEG), 0, -Math.sin(i * DEG))
      if (previous && Math.hypot(p.x - previous.x, p.y - previous.y) < 30) line(p.x, p.y, previous.x, previous.y)
      previous = p
    }
    c.restore()
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.strokeStyle = '#b9dbfd92'
    c.lineWidth = 2
    circle(0, 0, R)
    for (let i = 0; i < 360; i += 2) {
      const p = point(i, 0), q = point(i, i % 10 ? -1 : -2.6)
      line(p.x, p.y, q.x, q.y)
    }
    c.font = '32px sans-serif'
    c.fillStyle = '#a4bfd4'
    for (const [i, name] of ['N', 'E', 'S', 'W'].entries()) {
      const p = point(i * 90, -10)
      c.fillText(name, p.x, p.y)
    }
    const labels: { x: number; y: number }[] = []
    for (const { name, azimuth, altitude } of planets) {
      if (altitude < 0) continue
      const { x, y } = point(azimuth, altitude)
      const tone = colors[name] ?? '#fff3d4'
      const radius = name === 'Venus' || name === 'Jupiter' ? 10 : 7
      c.shadowColor = tone
      c.shadowBlur = 20
      circle(x, y, radius, tone)
      c.shadowBlur = 0
      c.strokeStyle = '#e2efffac'
      circle(x, y, radius + 6)
      const tx = x + (x > 250 || name === 'Jupiter' ? -1 : 1) * 128
      let ty = y + (name === 'Neptune' ? 54 : name === 'Saturn' ? 106 : name === 'Jupiter' ? 30 : name === 'Uranus' ? -77 : name === 'Venus' ? -42 : 0)
      while (labels.some(p => Math.abs(p.x - tx) < 164 && Math.abs(p.y - ty) < 45)) ty += 48
      labels.push({ x: tx, y: ty })
      line(x, y, (tx + x) / 2, ty)
      c.fillStyle = '#061222df'
      c.beginPath()
      c.roundRect(tx - 79, ty - 23, 158, 46, 8)
      c.fill()
      c.font = '500 34px sans-serif'
      c.fillStyle = tone
      c.fillText(name, tx, ty, 146)
    }
    this.map.needsUpdate = true
  }
}

function direction(out: Vector3, azimuth: number, altitude: number) {
  const alt = altitude * DEG, az = azimuth * DEG
  return out.set(Math.cos(alt) * Math.cos(az), Math.sin(alt), Math.cos(alt) * Math.sin(az))
}

// Tangent labels remain legible on a vertical horizon, even when the map is viewed edge-on.
function marker(name: string) {
  const canvas = document.createElement('canvas')
  canvas.width = 288
  canvas.height = 96
  const c = canvas.getContext('2d')!
  const tone = colors[name] ?? '#fff3d4'
  c.fillStyle = '#09132bc9'
  c.beginPath()
  c.roundRect(56, 13, 222, 70, 13)
  c.fill()
  c.font = '44px sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = c.shadowColor = tone
  c.fillText(name, 167, 49)
  c.shadowBlur = 12
  c.beginPath()
  c.arc(24, 48, 9, 0, Math.PI * 2)
  c.fill()
  const at = new Vector3()
  const mesh = new Mesh(new PlaneGeometry(), paint({
    uniforms: { at: { value: at }, label: { value: new CanvasTexture(canvas) } },
    vertexShader: `
      varying vec2 vUv;
      uniform vec3 at;
      void main() {
        vec3 right = normalize(cross(at, vec3(0.,1.,0.)));
        vec3 dir = at + right * (.158 * (uv.x-.083333)) + cross(right, at) * (.05267 * position.y);
        gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix)*dir,1.);
        gl_Position.z = 0.;
        vUv = uv;
      }`,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D label;
      void main() {
        vec4 pixel = texture2D(label, vUv);
        gl_FragColor = vec4(pixel.rgb * pixel.rgb, pixel.a);
      }`,
    depthTest: false, depthWrite: false, transparent: true,
  }))
  mesh.frustumCulled = false
  return { mesh, at }
}
