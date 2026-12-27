import { BackSide, Group, Mesh, PlaneGeometry, Quaternion, SphereGeometry, SRGBColorSpace, Vector3, type WebGLRenderer } from 'three'
import type { Ship } from '../sim/ship.ts'
import { G, IMPULSE } from '../sim/propulsion.ts'
import { Board } from '../ui/board.ts'
import { distance } from '../ui/dom.ts'
import { bridge, cruiser } from './hull.ts'
import { develops, paint } from './paint.ts'

const cyan = '#77e6ff', amber = '#ffae5d', chalk = '#e2f5fc', grey = '#7d9bac'
const relative = new Vector3(), bearing = new Vector3(), inverse = new Quaternion()
const speed = (v: number) => Math.abs(v) < 1 ? Math.round(v * 1000) + ' m/s' : v.toFixed(2) + ' km/s'

/** One shared instrument strip for both eyes, mounted on the sloping console. */
function instruments(board: Board, ship: Ship, throttle: number) {
  const { reference, target, world, position } = ship
  const v = ship.velocity.distanceTo(world.velocity(reference.body.id, relative))
  const alt = Math.max(0, ship.altitude)
  const to = bearing.subVectors(target.position, position)
  const range = distance(to.length())
  const closing = -to.normalize().dot(world.velocity(target.body.id, relative).sub(ship.velocity))
  const state = ship.paused ? 'PAUSED' : ship.warp ? 'WARP' : ship.impact ? 'CONTACT' : ship.brake ? 'BRAKING' : ship.thrust.lengthSq() && throttle ? ship.boost ? 'IMPULSE' : 'THRUST' : ship.assist.toUpperCase()
  const warning = !!ship.impact || ship.brake || ship.paused
  const power = Math.round(throttle * 16)
  const message = ship.impact ? 'Warp to recover' : ship.warp ? 'Orbit insertion' : speed(Math.abs(closing)) + (closing < -0.0005 ? ' receding' : ' closing')
  const drive = (ship.acceleration / G).toFixed(1) + ' g' + (ship.rotationAssist ? '    AUTO ROT' : '    FREE ROT')
  const stop = 'Brake ≈ ' + distance(ship.stoppingDistance)
  board.write([state, ship.rate, target.body.id, reference.body.id, range, speed(v), distance(alt), message, power, drive, stop].join('|'), (c) => {
    const rect = (x: number, y: number, w: number, h: number, color: string) => {
      c.fillStyle = color
      c.fillRect(x, y, w, h)
    }
    const label = (text: string, x: number, y: number, size: number, color = chalk, room = 360) => {
      c.font = '500 ' + size + 'px system-ui, sans-serif'
      c.fillStyle = color
      c.fillText(text, x, y, room)
    }
    rect(0, 0, board.width, board.height, '#091322')
    for (const x of [409, 703, 1221, 1508]) rect(x, 15, 2, 185, '#2f4d61')
    for (const [x, w, color] of [[10, 391, grey], [418, 277, cyan], [712, 501, amber], [1230, 270, cyan], [1518, 392, grey]] as const) {
      rect(x, 0, w, 5, color)
      rect(x, 208, w, 2, '#395465')
    }
    label('A S T E R I A', 38, 77, 44, chalk)
    label('SURVEY   07     /     ' + ship.rate + '×', 40, 130, 27, cyan)
    label(stop, 40, 175, 27, grey, 342)
    label(ship.impact ? 'IMPACT SPEED' : 'SPEED', 439, 49, 25, cyan)
    label(speed(v), 437, 112, 42, chalk, 239)
    label('Rel. ' + reference.body.name, 439, 172, 28, grey, 238)
    label('NAV   /   ' + target.body.name.toUpperCase(), 744, 52, 33, amber, 441)
    label(range, 743, 118, 49, chalk, 441)
    label(message, 745, 172, 30, ship.impact ? amber : grey, 441)
    label('ALTITUDE', 1250, 49, 25, cyan)
    label(distance(alt), 1249, 112, 40, chalk, 238)
    label(reference.body.name, 1250, 172, 28, grey, 238)
    label(drive, 1550, 49, 25, grey)
    label(state, 1549, 114, 46, warning ? amber : cyan)
    for (let i = 0; i < 16; i++) rect(1551 + i * 20, 148, 14, 29, i < power ? ship.boost || warning ? amber : cyan : '#214358')
  })
}

function locator(kind: 'bearing' | 'course' | 'nose') {
  const mesh = new Mesh(new PlaneGeometry(0.23, 0.23), paint({
    uniforms: { edge: { value: false }, course: { value: kind === 'course' }, nose: { value: kind === 'nose' } },
    vertexShader: `varying vec2 p; void main(){p = uv*2.-1.; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `
      varying vec2 p; uniform bool edge, course, nose;
      void main(){
        if (nose) {
          float d = min(length(p), max(abs(p.y),.46-abs(p.x)));
          gl_FragColor = vec4(vec3(.83,.94,1.)*(1.-smoothstep(.06,.14,d)), .68*(1.-smoothstep(.14,.28,d)));
          return;
        }
        if (course) {
          float d = min(abs(length(p)-.38), max(abs(p.y), .38-abs(p.x)));
          gl_FragColor = vec4(vec3(.16,.85,1.)*(1.-smoothstep(.04,.11,d)), .9*(1.-smoothstep(.12,.2,d)));
          return;
        }
        float d = edge ? abs(p.x + abs(p.y)*.86 - .34) : abs(length(p)-.68);
        if(edge ? abs(p.y)>.62 : min(abs(p.x),abs(p.y))<.32) discard;
        gl_FragColor = vec4(vec3(1.,.51,.15)*(1.-smoothstep(.045,.1,d)), .88*(1.-smoothstep(.1,.18,d)));
      }`,
    transparent: true, depthWrite: false,
  }))
  return mesh
}

/** A brief optical transition around the cut between two orbits. It never rotates the pilot's seat. */
function corridor() {
  return new Mesh(new SphereGeometry(7, 32, 16), paint({
    uniforms: { time: { value: 0 } },
    vertexShader: `varying vec3 p; void main(){p = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `
      varying vec3 p; uniform float time;
      void main(){
        vec3 n = normalize(p);
        float a = atan(n.x,n.y) * 55.;
        float seed = fract(sin(floor(a)*78.41)*271.92);
        float streak = 1.-smoothstep(.01,.14,abs(fract(a)-.5));
        float r = length(n.xy);
        float tail = fract(seed*10. + time*(.4+seed) - n.z*.9);
        float drive = smoothstep(0.,.86,1.-abs(time-1.));
        vec3 tunnel = vec3(.005,.019,.052) + vec3(.13,.5,1.) * (0.18*pow(1.-r,4.)+streak*pow(tail,9.)*r*2.);
        gl_FragColor = vec4(tunnel,drive);
      }`,
    side: BackSide, depthWrite: false, transparent: true,
  }))
}

export class Starship {
  readonly root = new Group()
  private readonly helm = bridge()
  private readonly ship = cruiser()
  private readonly nav = locator('bearing')
  private readonly course = locator('course')
  private readonly nose = locator('nose')
  private readonly jump = corridor()
  private readonly panel: Board
  private elapsed = 1

  constructor(renderer: WebGLRenderer) {
    this.panel = new Board(renderer, 1920, 216, 1.92)
    const { mesh } = this.panel
    mesh.material.map!.colorSpace = SRGBColorSpace
    mesh.material.onBeforeCompile = develops
    mesh.material.transparent = false
    mesh.material.depthTest = mesh.material.depthWrite = true
    mesh.rotation.x = 0.37
    this.jump.renderOrder = 20
    this.nose.position.z = -5
    this.root.add(this.helm, this.ship, mesh, this.nav, this.course, this.nose, this.jump)
  }

  update(pilot: Ship, eye: Vector3, vr: boolean, aspect: number, dt: number) {
    const { root, ship, helm, nav, course, jump, panel } = this
    root.position.copy(eye)
    root.quaternion.copy(pilot.attitude)
    root.scale.setScalar(eye.length())
    helm.visible = !pilot.external
    ship.visible = pilot.external
    const width = vr ? 1 : Math.min(1, aspect)
    const power = pilot.paused || pilot.impact ? 0 : pilot.warp ? 1 : Math.log1p(pilot.output * 1000) / Math.log1p(IMPULSE * 1000)
    if (ship.visible) {
      ship.position.set(0, -0.44, -3.08)
      ship.scale.setScalar(0.65 * width)
      ship.rotation.set(0.36, 0, pilot.turn.y * 0.08)
      ship.material.uniforms.power!.value = power * (pilot.boost ? 1 : 0.35)
    }
    inverse.copy(pilot.attitude).invert()
    const active = ship.visible ? ship : helm
    const light: Vector3 = active.material.uniforms.sun!.value
    light.copy(pilot.position).negate().normalize().applyQuaternion(inverse)
    if (ship.visible) light.applyQuaternion(inverse.copy(ship.quaternion).invert())

    panel.mesh.position.set(0, -0.529, -0.989)
    const compact = !vr && aspect < 1.52
    const map = panel.mesh.material.map!
    map.offset.x = compact ? 0.21 : 0
    map.repeat.x = 1 - map.offset.x * 2
    panel.mesh.scale.x = compact ? 0.61 * width : 1
    this.elapsed += dt
    if (this.elapsed >= 0.12) {
      instruments(panel, pilot, power)
      this.elapsed = 0
    }

    jump.visible = !!pilot.warp
    jump.material.uniforms.time!.value = pilot.warp
    this.nose.visible = nav.visible = !pilot.warp && !pilot.impact
    const dir = bearing.subVectors(pilot.target.position, pilot.position).applyQuaternion(inverse.copy(pilot.attitude).invert())
    const edge = Math.max(Math.abs(dir.x) / (0.49 * (vr ? 1.25 : Math.min(1.48, aspect))), Math.abs(dir.y) / 0.34)
    const away = edge > -dir.z
    nav.material.uniforms.edge!.value = away
    nav.rotation.z = away ? Math.atan2(dir.y, dir.x) : 0
    const scale = 3 / Math.max(1e-8, edge, -dir.z)
    nav.position.set(dir.x * scale, dir.y * scale, -3)
    // The prograde cue follows the actual velocity even while the nose turns away.
    const path = pilot.world.velocity(pilot.reference.body.id, relative).sub(pilot.velocity).negate().applyQuaternion(inverse)
    course.visible = nav.visible && path.z < -0.001
    if (course.visible) course.position.copy(path).multiplyScalar(-3 / path.z)
  }
}
