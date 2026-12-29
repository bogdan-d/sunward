import { CylinderGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, TorusGeometry, Vector3, type ShaderMaterial, type WebGLRenderer } from 'three'
import type { Ship } from '../sim/ship.ts'
import type { ConsoleControl } from '../sim/flightlab.ts'
import { Board } from '../ui/board.ts'
import { parts } from './hull.ts'
import { paint } from './paint.ts'
import { enabled } from '../ui/deck.ts'
import { Pedestal, type PanelKey } from './pedestal.ts'

const keys = ['−', 'Warp', '+', 'Chart', 'Orbit', 'Menu'] as const
export type Control = 'Globe' | 'Throttle' | 'Joystick' | 'Balance shields' | typeof keys[number] | PanelKey | ConsoleControl
export interface Contact {
  control: Control
  range: number
  direct: boolean
  point: Vector3
}

function handle(stick: boolean, material: ShaderMaterial) {
  const { add, box, geometry } = parts()
  add(new CylinderGeometry(0.01, 0.015, 0.082, 12).translate(0, 0.04, 0), 0x889bb2)
  if (stick) {
    add(new CylinderGeometry(0.021, 0.016, 0.089, 16).translate(0, 0.091, 0), 0x304559)
    for (let i = 0; i < 5; i++)
      add(new CylinderGeometry(0.021, 0.021, 0.007, 16).translate(0, 0.058 + 0.013 * i, 0), 0x121924)
    box(0x48ceff, 0, 0.137, 0, 0.018, 0.005, 0.018)
    box(0xff9942, 0, 0.121, -0.02, 0.028, 0.015, 0.006)
  } else {
    add(new CylinderGeometry(0.024, 0.024, 0.123, 16).rotateZ(Math.PI / 2).translate(0, 0.094, 0), 0x435877)
    for (const sign of [-1, 1]) {
      box(0x48ceff, sign * 0.048, 0.117, 0, 0.016, 0.004, 0.011)
      for (let i = 0; i < 5; i++)
        add(new CylinderGeometry(0.025, 0.025, 0.004, 16).rotateZ(Math.PI / 2).translate(sign * (0.008 + i * 0.007), 0.094, 0), 0x121924)
    }
  }
  const m = new Mesh(geometry(), material)
  m.position.set(stick ? 0.355 : -0.355, -0.383, -0.324)
  return m
}

const point = new Vector3(), diff = new Vector3()

export class Armrests {
  readonly root = new Group()
  private readonly stick: Mesh
  private readonly throttle: Mesh
  private readonly captions: Board
  private pedestal?: Pedestal
  private cue?: Mesh
  readonly held = new Set<Control>()
  readonly deflection = new Vector3()
  hover: Control | null = null

  constructor(private readonly renderer: WebGLRenderer, private readonly material: ShaderMaterial) {
    this.stick = handle(true, material)
    this.throttle = handle(false, material)
    const labels = this.captions = new Board(renderer, 1720, 106, 0.86)
    labels.mesh.rotation.x = -Math.PI / 2
    labels.mesh.position.set(0, -0.381, -0.471)
    labels.mesh.material.depthTest = true
    this.root.add(this.stick, this.throttle, labels.mesh)
  }

  update(ship: Ship, vr: boolean, dt: number, cue: Control | null) {
    const active = vr && ship.controls
    if (active && !this.pedestal) {
      this.pedestal = new Pedestal(this.renderer, this.material)
      this.root.add(this.pedestal.root)
    }
    if (this.pedestal) {
      this.pedestal.root.visible = active
      if (active) this.pedestal.update(ship, this.hover ?? cue, this.held, dt)
    }
    if (this.cue) this.cue.visible = false
    if (active && (cue === 'Joystick' || cue === 'Throttle') && !this.held.has(cue)) {
      if (!this.cue) {
        this.cue = new Mesh(new TorusGeometry(0.068, 0.0022, 5, 36), new MeshBasicMaterial({ color: '#ffc287' }))
        this.root.add(this.cue)
      }
      this.cue.visible = true
      this.cue.position.copy(cue === 'Joystick' ? this.stick.position : this.throttle.position)
      this.cue.position.y += 0.092
      this.cue.lookAt(this.root.localToWorld(point.setScalar(0)))
    }
    this.throttle.position.set(-0.355 + ship.thrust.x * 0.023, -0.383 + ship.thrust.y * 0.016, -0.324)
    this.throttle.rotation.x = ship.thrust.z * 0.65
    const stick = this.held.has('Joystick') ? this.deflection : ship.turn
    this.stick.rotation.set(-0.65 * stick.x, stick.z * 0.61, 0.65 * stick.y, 'ZXY')
    const board = this.captions
    board.write([this.hover, ship.drive.active, ship.chartClose, ship.autopilot?.command, ship.controls, enabled(ship, 'Warp'), enabled(ship, 'Orbit'), ...this.held].join('|'), (c) => {
      c.textAlign = 'center'
      for (const [i, key] of keys.entries()) {
        const x = 860 + (i < 3 ? -710 : 710) + (i % 3 - 1) * 92
        const lit = (key === 'Warp' && ship.drive.active) || (key === 'Chart' && ship.chartClose) || (key === 'Orbit' && ship.autopilot?.command === 'Enter orbit')
        const disabled = !ship.controls || !enabled(ship, key)
        if (this.held.has(key)) {
          c.fillStyle = '#95622e'
          c.fillRect(x - 40, 23, 80, 78)
        }
        board.line(key, x, 56, key.length === 1 ? 53 : 36, disabled ? '#556a7a' : this.hover === key ? '#ffb054' : lit ? '#62eaff' : '#f0f8ff', 76)
      }
    })
  }

  /** A direct fingertip or grip always wins over a more distant ray target. */
  hit(at: Vector3, ahead: Vector3, touch: Vector3): Contact | null {
    let found: Contact | null = null, best = Infinity
    function tryPoint(control: Control, centre: Vector3, size: number, reach: number) {
      const separation = touch.distanceTo(centre)
      const direct = separation < reach
      const range = diff.subVectors(centre, at).dot(ahead)
      const miss = diff.addScaledVector(ahead, -range).length()
      if (!direct && (range <= 0 || range > 1.65 || miss > size)) return
      const score = direct ? separation / reach - 1 : miss / size
      if (score >= best) return
      best = score
      found = { control, direct, range: direct ? 0 : range, point: centre.clone() }
    }
    tryPoint('Throttle', point.set(0, 0.094, 0).applyQuaternion(this.throttle.quaternion).add(this.throttle.position), 0.057, 0.085)
    tryPoint('Joystick', point.set(0, 0.1, 0).applyQuaternion(this.stick.quaternion).add(this.stick.position), 0.047, 0.078)
    for (const [i, key] of keys.entries())
      tryPoint(key, point.set((i < 3 ? -0.355 : 0.355) + (i % 3 - 1) * 0.046, -0.38, -0.474), 0.026, 0.022)
    const panel = this.pedestal?.hit(at, ahead, touch)
    if (!panel || best < 0) return found
    return panel.direct || !found ? panel : found
  }
}

/** Fade the periphery of each eye during turns, leaving the headset menus clear. */
export function blinders() {
  const mesh = new Mesh(new PlaneGeometry(2, 2), paint({
    uniforms: { amount: { value: 0 }, heat: { value: 0 }, time: { value: 0 } },
    vertexShader: `varying vec2 p; void main(){p=position.xy;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `
      varying vec2 p;
      uniform float amount, heat, time;
      void main() {
        float r = length(p);
        float dim = amount*smoothstep(.39,1.04,r);
        float wake = dot(p,vec2(23.,17.)) - r*15. + time*6.;
        float glow = heat*smoothstep(.68,1.26,r + .025*sin(wake) + .018*sin(3.1*wake+time));
        float veil = (1.-dim)*glow*.32;
        vec3 plasma = mix(vec3(.94,.07,.008),vec3(1.7,.45,.09),glow);
        gl_FragColor = vec4(plasma*veil/max(.001,dim+veil),dim+veil);
      }`,
    depthTest: false, depthWrite: false, transparent: true,
  }))
  mesh.renderOrder = 90
  mesh.frustumCulled = false
  return mesh
}
