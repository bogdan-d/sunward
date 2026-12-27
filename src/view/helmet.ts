import { Group, Mesh, Quaternion, RingGeometry, SRGBColorSpace, Vector3, type WebGLRenderer } from 'three'
import { pressureAt } from '../sim/hazards.ts'
import type { Ship } from '../sim/ship.ts'
import { initialTemperature } from '../sim/thermal.ts'
import { Board } from '../ui/board.ts'
import type { Headset } from './headset.ts'
import { develops, paint } from './paint.ts'
import visor from './glsl/visor.frag?raw'

const inverse = new Quaternion()
const depth = 1.4
const cyan = '#82e3fd', amber = '#ffb46e'

function pressure(bar: number) {
  if (!bar) return 'Vacuum'
  if (bar < 0.001) return (bar * 100000).toPrecision(2) + ' Pa'
  if (bar < 0.1) return (bar * 1000).toFixed(1) + ' mbar'
  return bar.toFixed(2) + ' bar'
}

function readings(board: Board, cells: [string, string][], accent = cyan) {
  board.write(cells.join('|') + accent, c => {
    const { width, height } = board
    c.fillStyle = 'rgba(3, 15, 26, 0.89)'
    c.beginPath()
    c.roundRect(2, 2, width - 4, height - 4, 17)
    c.fill()
    c.lineWidth = 2
    c.strokeStyle = '#6facc077'
    c.stroke()
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    cells.forEach(([label, value], i) => {
      const w = width / cells.length, x = (i + 0.5) * w
      if (i) {
        c.fillStyle = '#4d809988'
        c.fillRect(i * w, 23, 2, height - 46)
      }
      c.fillStyle = i ? cyan : accent
      c.font = '600 21px system-ui, sans-serif'
      c.fillText(label, x, 30, w - 24)
      c.font = '500 34px system-ui, sans-serif'
      c.fillStyle = '#f3faff'
      c.fillText(value, x, 67, w - 22)
    })
  })
}

/** A head-relative ring, open in the middle, and two near-field displays shared by both eyes. */
export class Helmet {
  readonly root = new Group()
  private readonly rim = new Mesh(new RingGeometry(0.76, 2.2, 64), paint({
    uniforms: { reflections: { value: true }, sun: { value: new Vector3() } },
    vertexShader: `varying vec2 p; void main(){
      p = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
    }`,
    fragmentShader: visor,
    transparent: true, depthTest: false, depthWrite: false,
  }))
  private readonly motion: Board
  private readonly environment: Board
  private elapsed = 1

  constructor(renderer: WebGLRenderer) {
    this.rim.renderOrder = 91
    this.rim.position.z = -depth
    this.motion = new Board(renderer, 588, 100, 1)
    this.environment = new Board(renderer, 588, 100, 1)
    for (const { mesh } of [this.motion, this.environment]) {
      mesh.renderOrder = 92
      mesh.material.map!.colorSpace = SRGBColorSpace
      mesh.material.onBeforeCompile = develops
    }
    this.root.add(this.rim, this.motion.mesh, this.environment.mesh)
  }

  update(ship: Ship, headset: Headset, aspect: number, light: Vector3, dt: number) {
    const { root, rim, motion, environment } = this, { walker, suit } = ship
    root.visible = !!walker && suit.visor
    if (!walker || !root.visible) { this.elapsed = 1; return }
    const vr = headset.on
    if (vr) {
      root.position.copy(headset.face)
      root.quaternion.copy(headset.orientation)
    } else {
      root.position.setScalar(0)
      root.quaternion.identity()
    }
    const half = depth * Math.tan(34 * Math.PI / 180)
    rim.scale.set(vr ? depth * 1.1 : aspect * half, vr ? depth * 1.1 : half, 1)
    const u = rim.material.uniforms
    u.reflections!.value = suit.reflections
    u.sun!.value.copy(light).applyQuaternion(inverse.multiplyQuaternions(walker.attitude, root.quaternion).invert())

    const stack = !vr && aspect < 0.86
    // On a phone, stack the panels in portrait and keep the digits legible in landscape.
    const width = vr ? depth * 0.59 : half * Math.min(Math.max(0.99, 560 / innerHeight), aspect * (stack ? 1.6 : 0.82))
    const y = vr ? -depth * 0.47 : -half * 0.935 + width * 0.085
    motion.mesh.scale.setScalar(width)
    environment.mesh.scale.setScalar(width)
    motion.mesh.position.set(stack ? 0 : -width * 0.515, stack ? y + width * 0.186 : y, -depth)
    environment.mesh.position.set(stack ? 0 : width * 0.515, y, -depth)

    this.elapsed += dt
    if (this.elapsed < 0.12) return
    this.elapsed = 0
    const body = walker.ground.host.body, kelvin = initialTemperature(body)
    const speed = walker.velocity.length() * 1000
    const state = ship.paused ? 'PAUSED' : !walker.grounded ? 'AIRBORNE' : walker.sliding ? 'SLIPPING'
      : speed < 0.05 ? 'AT REST' : ship.boost ? 'RUN' : 'WALK'
    readings(motion, [
      [state, speed.toFixed(1) + ' m/s'],
      ['GRAVITY', (walker.gravity * 1000).toFixed(2) + ' m/s²'],
      walker.grounded ? ['SLOPE', Math.round(walker.slope) + '°'] : ['CLEARANCE', (walker.height * 1000).toFixed(1) + ' m'],
    ], walker.sliding || !walker.grounded ? amber : cyan)
    readings(environment, [
      ['MEAN TEMP', kelvin === undefined ? '—' : Math.round(kelvin - 273.15) + ' °C'],
      ['PRESSURE', pressure(pressureAt(body, walker.elevation))],
      ['ELEVATION', Math.round(walker.elevation * 1000) + ' m'],
    ])
  }
}
