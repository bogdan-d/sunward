import { Group, MathUtils, Mesh, PlaneGeometry, Quaternion, RingGeometry, SRGBColorSpace, Vector3, type PerspectiveCamera, type WebGLRenderer } from 'three'
import { pressureAt } from '../sim/hazards.ts'
import { FIELD_RADIUS } from '../sim/missions.ts'
import type { Ship } from '../sim/ship.ts'
import { initialTemperature } from '../sim/thermal.ts'
import { Board } from '../ui/board.ts'
import { distance, FINGERS } from '../ui/dom.ts'
import { centre, targets, type Rift } from '../sim/rift.ts'
import { seismic } from './seismic.ts'
import { sonar } from './sonar.ts'
import { compass } from './compass.ts'
import type { Headset } from './headset.ts'
import { develops, paint } from './paint.ts'
import visor from './glsl/visor.frag?raw'
import optics from './glsl/optics.frag?raw'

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

/** Plan view, entrance on the left. Keep the route fixed while the pilot looks around. */
function scout(screen: Board, rift: Rift, head: Quaternion) {
  const { position: p, scans } = rift
  const heading = rift.heading(head), height = rift.altitude.toFixed(1)
  screen.write(['scout', height, scans, Math.round(p.x * 5), Math.round(p.z * 5), Math.round(heading * 40)].join(), c => {
    c.save()
    c.textAlign = 'center'
    screen.line('SCOUT   /   m', 116, 46, 30, cyan)
    screen.line(height, 116, 119, 68, '#efffff')
    c.translate(239, 107)
    c.scale(5.25, 8)
    c.beginPath()
    for (let s = 0; s <= 96; s++) c.lineTo(s, centre(s))
    c.lineJoin = 'round'
    c.lineWidth = 6.4
    c.strokeStyle = '#376278'
    c.stroke()
    c.lineWidth = 5.9
    c.strokeStyle = '#122d40'
    c.stroke()
    c.scale(1, 5.25 / 8)
    for (const [i, t] of targets.entries()) {
      if (i === 2 && scans !== 3) break
      c.fillStyle = scans & (1 << i) ? '#74ffbc' : amber
      c.beginPath()
      c.arc(-t.z, t.x * 8 / 5.25, 1.65, 0, Math.PI * 2)
      c.fill()
    }
    c.translate(-p.z, p.x * 8 / 5.25)
    c.rotate(-heading)
    c.fillStyle = '#e2fbff'
    c.beginPath()
    c.moveTo(3.2, 0)
    c.lineTo(-2, -2)
    c.lineTo(-1, 0)
    c.lineTo(-2, 2)
    c.fill()
    c.restore()
    screen.ground()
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
  private readonly tape: Board
  private readonly scope: Board
  private readonly zoom: Board
  private readonly lenses = new Mesh(new PlaneGeometry(2, 2), paint({
    uniforms: { span: { value: 0 }, aspect: { value: 1 }, radius: { value: 1 } },
    vertexShader: `varying vec2 p;
      uniform float aspect, radius;
      void main(){
        p = position.xy * vec2(aspect,1.) / radius;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: optics,
    transparent: true, depthTest: false, depthWrite: false,
  }))
  private elapsed = 1

  constructor(renderer: WebGLRenderer) {
    this.rim.renderOrder = 91
    this.rim.position.z = -depth
    this.lenses.renderOrder = 91
    this.lenses.position.z = -depth
    this.motion = new Board(renderer, 588, 100, 1)
    this.environment = new Board(renderer, 588, 100, 1)
    this.scope = new Board(renderer, 780, 214, 1)
    this.tape = new Board(renderer, 1080, 164, 1)
    this.zoom = new Board(renderer, 626, 86, 1)
    for (const { mesh } of [this.motion, this.environment, this.tape, this.zoom, this.scope]) {
      mesh.renderOrder = 92
      mesh.material.map!.colorSpace = SRGBColorSpace
      mesh.material.onBeforeCompile = develops
    }
    this.root.add(this.rim, this.lenses, this.motion.mesh, this.environment.mesh, this.tape.mesh, this.zoom.mesh, this.scope.mesh)
  }

  update(ship: Ship, headset: Headset, camera: PerspectiveCamera, light: Vector3, dt: number) {
    const { root, rim, motion, environment } = this, { walker, suit } = ship
    const power = walker?.magnification ?? 1, scope = power > 1
    const rover = walker?.vehicle
    const dive = walker?.dive, polar = walker?.polar
    root.visible = !!walker && (suit.visor || scope || !!rover || !!polar || !!walker.rift || !!walker.scout || !!walker.sub) && !walker.map
    if (!walker || !root.visible) { this.elapsed = 1; return }
    const vr = headset.on
    if (vr) {
      root.position.copy(headset.face)
      root.quaternion.copy(headset.orientation)
    } else {
      root.position.setScalar(0)
      root.quaternion.identity()
    }
    const { aspect } = camera
    const half = depth * Math.tan(camera.fov * Math.PI / 360) * power
    root.scale.set(1 / power, 1 / power, 1)
    rim.visible = !scope && !rover && !walker.flying && suit.visor
    const dial = this.scope.mesh
    const fieldReport = vr && walker.inField && !!(walker.action || walker.note)
    const show = fieldReport || !!polar || !!walker.rift?.drone || !!dive?.submerged && !dive.inTransit
    if (dial.visible !== show) this.elapsed = 1
    dial.visible = show
    if (fieldReport) {
      // A kit report can stay on screen for the whole walk. Keep the compass above it.
      dial.scale.setScalar(.71 * depth)
      dial.position.set(0, .255 * depth, -depth)
    } else if (dial.visible) {
      const span = vr ? depth * .68 : half * Math.min(aspect * 1.63, Math.max(.83, 520 / innerHeight))
      dial.scale.setScalar(span)
      dial.position.set(0, vr ? -.42 * depth : -.90 * half + .14 * span, -depth)
    }
    environment.mesh.visible = rim.visible && !walker.gallery
    motion.mesh.visible = !scope && !walker.gallery && (!rover || rover.chase || ship.paused || !vr && aspect < 1.24)
    this.lenses.visible = this.zoom.mesh.visible = scope
    if (scope) {
      const { lenses, zoom } = this, u = lenses.material.uniforms
      u.span!.value = vr ? 0 : MathUtils.clamp((aspect - 1) * 0.58, 0, 0.53)
      u.aspect!.value = vr ? 1 : aspect
      u.radius!.value = vr ? 0.42 : Math.min(1, aspect) * 0.93
      lenses.scale.set(vr ? depth * 2 : half * aspect, vr ? depth * 2 : half, 1)
      zoom.mesh.position.set(0, vr ? -depth * 0.45 : -half * 0.79, -depth)
      zoom.mesh.scale.setScalar(vr ? depth * 0.7 : Math.min(half * Math.max(0.8, 560 / innerHeight), 1.38 * half * aspect))
      const hint = vr
        ? headset.hands.some(h => h.source.hand) ? 'Pinch left to zoom · Right to exit' : 'Right stick ↕     ·     B to exit'
        : FINGERS ? 'Tap − or + to zoom' : 'Zoom  ±     ·     Z to exit'
      zoom.write(power + hint, c => {
        c.fillStyle = '#041423ed'
        c.beginPath()
        c.roundRect(0, 0, zoom.width, zoom.height, 18)
        c.fill()
        zoom.line(power + '×', 27, 38, 52, amber, 85)
        zoom.line(hint, 136, 40, 37, '#ebf7ff', 462)
      })
    }
    rim.scale.set(vr ? depth * 1.1 : aspect * half, vr ? depth * 1.1 : half, 1)
    const u = rim.material.uniforms
    u.reflections!.value = suit.reflections && !walker.gallery
    u.sun!.value.copy(light).applyQuaternion(inverse.multiplyQuaternions(walker.attitude, root.quaternion).invert())

    const stack = !vr && aspect < 0.86
    // On a phone, stack the panels in portrait and keep the digits legible in landscape.
    const width = vr ? depth * 0.59 : half * Math.min(Math.max(0.99, 560 / innerHeight), aspect * (stack ? 1.6 : 0.82))
    const y = vr ? -depth * 0.47 : -half * 0.935 + width * 0.085
    motion.mesh.scale.setScalar(width)
    environment.mesh.scale.setScalar(width)
    motion.mesh.position.set(stack || rover ? 0 : -width * 0.515, stack && !rover ? y + width * 0.186 : y, -depth)
    environment.mesh.position.set(stack ? 0 : width * 0.515, y, -depth)
    const w = vr ? depth * 0.92 : half * Math.min(aspect * 1.76, Math.max(1.16, 850 / innerHeight))
    const report = !vr && (walker.action || walker.note)
    // Leave room for a single line of bearings while walking back to a drill.
    const brief = report && walker.inField && !walker.action && report.length <= 34
    const top = Math.max(innerHeight * 0.04, 12) + (innerWidth <= 580 ? 88 : 54) + (brief ? 48 : report ? 82 : 0)
    this.tape.mesh.scale.setScalar(w)
    this.tape.mesh.position.set(0, vr ? depth * 0.44 : half * (1 - 2 * top / innerHeight) - w * 0.076, -depth)

    const field = vr && (fieldReport || walker.gallery || walker.action || walker.lost && walker.nearby && walker.note)
    this.tape.mesh.visible = vr || !walker.gallery && !(report && !brief && (innerWidth <= 580 || innerHeight < 580))
    this.elapsed += dt
    if (this.elapsed < 0.12) return
    this.elapsed = 0
    if (polar) seismic(this.scope, polar)
    if (walker.rift?.drone) scout(this.scope, walker.rift, root.quaternion)
    if (dive?.submerged && !dive.inTransit) sonar(this.scope, dive, dive.heading(root.quaternion))
    if (field) {
      const hands = headset.hands.some(h => h.source.hand)
      const first = walker.action ? (hands ? 'Menu · ' : 'Right trigger · ') + walker.action
        : dive ? dive.submerged ? 'Submarine · Europa' : 'Ice station · Europa' : walker.gallery?.status ?? (walker.lost ? 'The Lost Expedition' : 'Field kit')
      const note = polar || walker.sub ? (polar?.note ?? walker.lake?.note ?? dive!.report(headset.orientation)) + (walker.alternate && !hands ? ' · Stick click · ' + walker.alternate : '')
        : walker.rift?.report(headset.orientation) || walker.note || (walker.gallery ? hands ? 'Menu · Return outside' : 'B / Y to return outside'
        : hands ? 'Pinch empty space to open the menu' : 'Or use the wrist menu')
      const board = fieldReport ? this.scope : this.tape
      board.write(first + note, ink => {
        ink.textAlign = 'left'
        board.line(first, 22, 30, 38, amber)
        const end = board.paragraph(note, 22, 57, fieldReport ? 29 : 31, cyan)
        board.ground(board.width, Math.min(board.height, end + 10))
      })
    }
    if (fieldReport || !field && !walker.gallery) compass(this.tape, walker, root.quaternion)
    if (scope || !motion.mesh.visible) return
    const gap = ship.missions.range(walker.ground.host, walker.up)
    const objective: [string, string] | undefined = !Number.isFinite(gap) ? undefined
      : ship.missions.stage === 'Return' ? ['BEACON', 'Logged']
      : ship.missions.stage === 'Beacon' ? ['SITE', gap <= FIELD_RADIUS ? 'Plant beacon' : distance(gap)] : undefined
    if (rover) {
      const mode = ship.paused ? 'PAUSED' : rover.tipped ? 'RECOVER' : !rover.contacts ? 'AIRBORNE'
        : rover.braking ? 'BRAKING' : ship.boost ? 'HIGH' : 'LYNX'
      readings(motion, [
        [mode, (rover.speed * 3.6).toFixed(1) + ' km/h'],
        ['CONTACT', rover.contacts + ' / 6'], objective && Math.abs(rover.tilt) < 15 ? objective : ['TILT', Math.round(rover.tilt) + '°'],
      ], rover.tipped || !rover.contacts ? amber : cyan)
      return
    }
    const body = walker.ground.host.body, kelvin = initialTemperature(body)
    const speed = walker.velocity.length() * 1000
    const state = ship.paused ? 'PAUSED' : walker.scout ? 'DRONE' : !walker.grounded ? 'AIRBORNE' : walker.sliding ? 'SLIPPING'
      : speed < 0.05 ? 'AT REST' : ship.boost ? 'RUN' : 'WALK'
    readings(motion, [
      [state, speed.toFixed(1) + ' m/s'],
      walker.scout ? ['TO SUIT', distance(walker.scout.range)] : ['GRAVITY', (walker.gravity * 1000).toFixed(2) + ' m/s²'],
      walker.grounded ? ['SLOPE', Math.round(walker.slope) + '°'] : ['CLEARANCE', (walker.height * 1000).toFixed(1) + ' m'],
    ], walker.sliding || !walker.grounded && !walker.scout ? amber : cyan)
    readings(environment, [
      objective ?? ['MEAN TEMP', kelvin === undefined ? '—' : Math.round(kelvin - 273.15) + ' °C'],
      ['PRESSURE', pressure(pressureAt(body, walker.elevation))],
      ['ELEVATION', Math.round(walker.elevation * 1000) + ' m'],
    ])
  }
}
