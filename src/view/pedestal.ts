import { BoxGeometry, Color, Group, InstancedMesh, Matrix4, Mesh, Vector3, type ShaderMaterial, type WebGLRenderer } from 'three'
import type { Ship } from '../sim/ship.ts'
import { Board } from '../ui/board.ts'
import { enabled } from '../ui/deck.ts'
import type { Contact, Control } from './armrests.ts'
import { parts } from './hull.ts'
import { paint } from './paint.ts'

// The text, switch caps and hit areas share one layout, in pixels on the face of the console.
const nav = [
  ['Previous target', '‹', 82, 124], ['Chart', '', 285, 270], ['Next target', '›', 488, 124],
  ['Face target', 'FACE', 628, 136], ['Approach', 'GO TO', 776, 136], ['Jump', 'JUMP', 924, 136],
  ['Land', 'LAND', 1072, 136], ['Take control', 'CUT', 1220, 136],
] as const
const caps = ['Rotation assist', 'Dampeners', 'Landing gear', 'Headlights', 'Boost', 'Brake'] as const
const labels = ['STABILIZE', 'DAMP', 'GEAR', 'LIGHTS', 'BOOST', 'BRAKE']
const keys = [...caps, ...nav.map(n => n[0])]
export type PanelKey = typeof caps[number] | typeof nav[number][0]

const scale = 3000, width = 1320, height = 510
const xCap = (i: number) => 120 + 216 * i
const yCap = 343
const local = new Vector3(), ray = new Vector3(), pose = new Matrix4(), color = new Color()

/** A recessed navigation screen and four rockers plus two sprung pushbuttons between the pilot's knees. */
export class Pedestal {
  readonly root = new Group()
  private readonly board: Board
  private readonly switches = new InstancedMesh(new BoxGeometry(0.048, 0.036, 0.012), paint({
    vertexShader: `
      varying vec3 tint; varying vec2 face; varying float top;
      void main() {
        tint = instanceColor;
        face = uv;
        top = normal.z;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 tint; varying vec2 face; varying float top;
      void main() {
        vec2 d = abs(face - .5);
        float edge = smoothstep(.44, .48, max(d.x,d.y));
        float bar = (1.-smoothstep(.028,.075,abs(face.y-.73))) * (1.-smoothstep(.29,.34,d.x));
        float ribs = smoothstep(.55,.95,sin(face.y*72.)) * step(face.y,.42) * step(d.x,.28);
        vec3 metal = vec3(.064,.102,.15) * (.8 + .6*face.y - .35*ribs + .45*edge);
        gl_FragColor = vec4(top > .5 ? metal + tint * (.06 + 2.4*bar) : vec3(.018,.032,.046), 1.);
      }`,
  }), caps.length)
  private readonly travel = caps.map(() => 0)

  constructor(renderer: WebGLRenderer, material: ShaderMaterial) {
    this.root.position.set(0, -0.398, -0.455)
    this.root.rotation.x = -0.85
    const { box, geometry } = parts()
    box(0x263e56, 0, 0, -0.023, 0.473, 0.203, 0.042)
    box(0x0d1523, 0, 0, -0.008, 0.453, 0.181, 0.014)
    for (const sign of [-1, 1]) {
      box(0xb97e49, sign * 0.23, 0, 0, 0.004, 0.187, 0.006)
      box(0x48ceff, sign * 0.204, 0.094, 0, 0.038, 0.003, 0.005)
      box(0x273c51, sign * 0.153, -0.008, -0.145, 0.032, 0.146, 0.24)
    }
    const board = this.board = new Board(renderer, width, height, width / scale)
    board.mesh.material.depthTest = true
    board.mesh.renderOrder = 0
    this.switches.setColorAt(0, color)
    this.switches.frustumCulled = false
    this.root.add(new Mesh(geometry(), material), board.mesh, this.switches)
  }

  update(ship: Ship, hover: Control | null, held: Set<Control>, dt: number) {
    const { board, switches, travel } = this
    const active = [ship.manualArcade ? ship.arcade.leveling : ship.rotationAssist, ship.assist === 'damp', ship.gear, ship.headlights, ship.boost, ship.brake]
    let dirty = false
    for (const [i, key] of caps.entries()) {
      const down = active[i] || held.has(key) && i >= 4
      const to = down ? 1 : 0
      const from = travel[i]!
      const t = travel[i] = Math.abs(to - from) < 0.002 ? to : to + (from - to) * Math.exp(-32 * dt)
      if (t !== from || switches.instanceMatrix.version === 0) {
        pose.makeRotationX(i < 4 ? 0.32 - 0.64 * t : 0)
        pose.setPosition((xCap(i) - width / 2) / scale, (height / 2 - yCap) / scale, i < 4 ? 0.011 : 0.011 - 0.006 * t)
        switches.setMatrixAt(i, pose)
        dirty = true
      }
    }
    if (dirty) switches.instanceMatrix.needsUpdate = true
    const name = ship.target.body.name.toUpperCase()
    const command = ship.autopilot?.command
    const blocked = keys.filter(key => !enabled(ship, key))
    board.write([name, command, ship.landed, ship.manualArcade, active, blocked, hover, ...held].join('|'), (c) => {
      const cyan = '#76edff', amber = '#ffb462', dim = '#63768a', white = '#e0edfa'
      c.fillStyle = '#071320'
      c.fillRect(0, 0, width, height)
      c.textAlign = 'center'
      for (const [key, label, x, w] of nav) {
        const on = key === command || (key === 'Land' && command === 'Lift off')
        const lit = hover === key || held.has(key)
        c.fillStyle = lit ? '#254b64' : on ? '#15506a' : '#102939'
        c.fillRect(x - w / 2, 17, w, 146)
        const tint = blocked.includes(key) ? dim : lit || key === 'Take control' ? amber : on ? cyan : white
        if (key === 'Chart') {
          board.line('TARGET', x, 52, 30, cyan, w - 10)
          board.line(name, x, 112, 48, tint, w - 18)
        } else board.line(key === 'Land' && ship.landed ? 'LIFT' : label, x, 90, label.length === 1 ? 84 : 41, tint, w - 12)
      }
      c.fillStyle = '#345268'
      c.fillRect(20, 183, 1280, 3)
      for (const [i, key] of caps.entries()) {
        const x = xCap(i), off = blocked.includes(key)
        const chosen = hover === key || held.has(key)
        const tint = off ? dim : chosen ? amber : active[i] ? cyan : white
        board.line(key === 'Rotation assist' && ship.manualArcade ? 'LEVEL' : labels[i]!, x, 233, 36, tint, 196)
        c.fillStyle = off ? '#1a2631' : chosen ? amber : active[i] ? cyan : '#37546b'
        c.fillRect(x - 87, yCap - 70, 174, 140)
        c.fillStyle = '#040910'
        c.fillRect(x - 82, yCap - 65, 164, 130)
        switches.setColorAt(i, color.set(off ? '#203244' : chosen ? amber : active[i] ? cyan : '#3f5871'))
        const state = i >= 4 ? active[i] ? 'ACTIVE' : 'HOLD' : key === 'Landing gear' ? ship.gear ? 'DOWN' : 'UP' : active[i] ? 'ON' : 'OFF'
        board.line(off ? 'LOCKED' : state, x, 461, 32, off || !active[i] ? dim : cyan, 176)
      }
      switches.instanceColor!.needsUpdate = true
    })
  }

  hit(at: Vector3, ahead: Vector3, touch: Vector3): Contact | null {
    if (!this.root.visible) return null
    const tilt = -this.root.rotation.x
    pose.makeRotationX(tilt)
    ray.copy(ahead).applyMatrix4(pose)
    const probe = (origin: Vector3, direct: boolean): Contact | null => {
      local.subVectors(origin, this.root.position).applyMatrix4(pose)
      if (direct ? local.z < -0.018 || local.z > 0.031 : ray.z >= 0) return null
      const range = direct ? 0 : -local.z / ray.z
      if (range < 0 || range > 1.65) return null
      local.addScaledVector(ray, range)
      const x = width / 2 + local.x * scale, y = height / 2 - local.y * scale
      let control: PanelKey | undefined
      if (y >= 17 && y <= 163 && (!direct || local.z < 0.013)) control = nav.find(([, , mid, w]) => Math.abs(x - mid) <= w / 2)?.[0]
      if (Math.abs(y - yCap) <= 70) control = caps.find((_, i) => Math.abs(x - xCap(i)) <= 87)
      return control ? { control, direct, range, point: origin.clone().addScaledVector(ahead, range) } : null
    }
    return probe(touch, true) ?? probe(at, false)
  }
}
