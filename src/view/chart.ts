import { BufferAttribute, BufferGeometry, Color, Group, InstancedMesh, LineSegments, Matrix4, Quaternion, SphereGeometry, Vector3 } from 'three'
import { LAB } from '../sim/flightlab.ts'
import type { Control } from './armrests.ts'
import { BODIES } from '../data/bodies.ts'
import { colorOf } from '../data/looks.ts'
import { templateOf } from '../sim/experiment.ts'
import { CAPACITY } from '../sim/shields.ts'
import type { Ship } from '../sim/ship.ts'
import { AU, type State } from '../sim/world.ts'
import type { Board } from '../ui/board.ts'
import { percent as pct } from '../sim/systems.ts'
import { G } from '../sim/propulsion.ts'
import { warpSpeed } from '../sim/warp.ts'
import { RANGE } from '../sim/weapons.ts'
import { paint } from './paint.ts'

const radius = (km: number) => Math.min(0.15, 0.025 * Math.log1p(9 * km / AU))
const ringCount = 8, segments = 80
const matrix = new Matrix4(), color = new Color()
const inverse = new Quaternion(), plane = new Vector3(), way = new Vector3(), point = new Vector3(), offset = new Vector3()
const controls = [...LAB, 'Back to chart'] as const
const top = 84, row = Math.floor((860 - top) / controls.length)
const balance = { x: 312, y: 493, w: 260, h: 109 }

/** The bridge orrery. Angles are true, distances compressed so the inner worlds remain legible. */
export class Chart {
  readonly root = new Group()
  lab = false
  tactical = false
  hover: Control | null = null
  readonly dots = new Map<State, Vector3>()
  private readonly paths = new BufferAttribute(new Float32Array(ringCount * segments * 6), 3)
  private readonly worlds = new InstancedMesh(new SphereGeometry(1, 16, 10), paint({
    vertexShader: `
      varying vec3 tint;
      void main() {
        tint = instanceColor * (.48 + .82 * max(0., dot(normal, vec3(-.5,.75,.43))));
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.);
      }`,
    fragmentShader: `varying vec3 tint; void main(){gl_FragColor=vec4(tint,1.);}`,
  }), BODIES.length + 1)

  constructor() {
    const rings = new LineSegments(new BufferGeometry().setAttribute('position', this.paths), paint({
      vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'void main(){gl_FragColor=vec4(.08,.52,.78,.62);}',
      transparent: true, depthWrite: false,
    }))
    rings.frustumCulled = this.worlds.frustumCulled = false
    // Keep the projections in front of their backing panel even on XR layers without depth.
    this.worlds.renderOrder = 101
    this.worlds.setColorAt(0, color)
    this.worlds.count = 0
    this.root.add(rings, this.worlds)
  }

  /** Panel, map and fingertip are in metres relative to the seat. A near touch takes priority over a pointing ray. */
  hit(board: Board, at: Vector3, ahead: Vector3, touch?: Vector3) {
    const { mesh } = board
    if (!mesh.visible && !this.root.visible) return null
    if (mesh.visible) {
      const px = board.width / (mesh.geometry.parameters.width * mesh.scale.x)
      inverse.copy(mesh.quaternion).invert()
      way.copy(ahead).applyQuaternion(inverse)
      const planeHit = (origin: Vector3, direct: boolean) => {
        plane.subVectors(origin, mesh.position).applyQuaternion(inverse)
        if (direct ? Math.abs(plane.z) > 0.018 : way.z >= 0) return null
        const range = direct ? 0 : -plane.z / way.z
        if (range < 0 || range > 1.65) return null
        plane.addScaledVector(way, range)
        const x = plane.x * px + 300, y = 430 - plane.y * px
        if (x < 0 || x >= 600 || y < 0 || y >= 860) return null
        const control = this.lab ? controls[Math.floor((y - top) / row)]
          : this.tactical && x >= balance.x && x < balance.x + balance.w && y >= balance.y && y < balance.y + balance.h ? 'Balance shields'
          : x >= 431 && y >= 780 ? 'Lab' : null
        if (!control) return null
        return { control, direct, range, point: origin.clone().addScaledVector(ahead, range) } as const
      }
      const hit = (touch && planeHit(touch, true)) || planeHit(at, false)
      if (hit) return hit
    }
    if (!this.root.visible) return null
    let best = Infinity, found = null
    for (const [control, dot] of this.dots) {
      point.copy(dot).multiplyScalar(this.root.scale.x).applyQuaternion(this.root.quaternion).add(this.root.position)
      const distance = touch?.distanceTo(point) ?? Infinity
      const direct = distance < 0.021
      const range = offset.subVectors(point, at).dot(ahead)
      const miss = offset.addScaledVector(ahead, -range).length()
      if (!direct && (range <= 0 || range > 1.65 || miss > 0.016)) continue
      const score = direct ? distance - 1 : miss
      if (score >= best) continue
      best = score
      found = { control, direct, range: direct ? 0 : range, point: point.clone() }
    }
    return found
  }

  update(ship: Ship) {
    const { worlds, paths, dots } = this
    const centre = ship.world.get(ship.world.sandbox?.centreId ?? 'sun')
    let index = 0, cursor = 0
    // The planets of a red dwarf lie so close to it that they need a chart of their own scale.
    const far = centre.body.system ? Math.max(...ship.world.states.map(({ exists, position }) => exists ? position.distanceTo(centre.position) : 0)) : 0
    const stretch = far ? Math.max(1, 12 * AU / far) : 1
    for (const state of ship.world.states) {
      const { body, position } = state
      const planet = body.kind === 'planet'
      if (!state.exists || !(planet || body.kind === 'star' || body.kind === 'guest' || state === ship.target || state === centre)) {
        dots.delete(state)
        continue
      }
      const point = dots.get(state) ?? new Vector3()
      dots.set(state, point)
      const r = radius(stretch * point.subVectors(position, centre.position).length())
      point.setLength(r)
      if (state === ship.target && body.parent) point.y += 0.017
      if (planet && cursor < paths.count) {
        for (let i = 0; i < segments; i++) {
          const a = i * 2 * Math.PI / segments, b = (i + 1) * 2 * Math.PI / segments
          paths.setXYZ(cursor++, r * Math.cos(a), 0, r * Math.sin(a))
          paths.setXYZ(cursor++, r * Math.cos(b), 0, r * Math.sin(b))
        }
      }
      const scale = state === centre ? 0.011 : state === ship.target ? 0.009 : 0.0058
      worlds.setMatrixAt(index, matrix.makeScale(scale, scale, scale).setPosition(point))
      worlds.setColorAt(index++, state === ship.target ? color.setRGB(3, 0.69, 0.12) :
        state === centre ? color.setRGB(2.4, 1.8, 1) : color.set(colorOf(templateOf(body))).multiplyScalar(1.7))
    }
    while (cursor < paths.count) paths.setXYZ(cursor++, 0, 0, 0)
    const here = ship.position.clone().sub(centre.position)
    here.setLength(radius(stretch * here.length())).y += 0.034
    worlds.setMatrixAt(index, matrix.makeScale(0.005, 0.009, 0.005).setPosition(here))
    worlds.setColorAt(index++, color.setRGB(0.12, 2, 4))
    worlds.count = index
    worlds.instanceMatrix.needsUpdate = worlds.instanceColor!.needsUpdate = paths.needsUpdate = true
  }
}

/** Live telemetry sits below the projected chart. */
export function engineering(board: Board, ship: Ship, power: number, alert: 0 | 1 | 2, hover: Control | null, elevation?: string) {
  if (ship.lab.open) {
    const { lab } = ship
    board.write(['lab', hover, lab.solarMasses, ship.target.body.name].join('|'), (c) => {
      c.fillStyle = '#071424'
      c.fillRect(0, 0, board.width, board.height)
      board.line('FLIGHT LAB    /    ' + ship.target.body.name, 28, 42, 37, '#ffb36b', 545)
      controls.forEach((key, i) => {
        const y = top + row * i
        c.fillStyle = key === hover ? '#205579' : i < 3 ? '#14334a' : '#0e2638'
        c.fillRect(16, y, 568, row - 4)
        board.line(key === 'Back to chart' ? '‹   Back to chart' : lab.label(key), 38, y + 32, 38, i < 3 ? '#83e7ff' : '#e2f5fc', 489)
        if (key !== 'Back to chart') board.line('›', 534, y + 32, 42, '#ffae5d')
      })
    })
    return
  }
  const name = ship.target.body.name, thrust = ship.arcade.active ? ship.arcade.speed + '×' : (ship.output / G).toFixed(2) + ' g'
  const mode = ship.jumpTime ? 'Jump' : ship.drive.active ? warpSpeed(ship.drive.speed) : ship.autopilot?.command ?? (ship.arcade.active ? 'Arcade' : 'Impulse')
  const percent = Math.round(power * 100)
  const sys = ship.systems
  const metrics = sys.simulation ? [
    ['SHIELD', sys.shields ? pct(sys.shield) : 'OFF'], ['HULL', pct(sys.hull)],
    ['POWER', pct(sys.energy)], ['TEMP', Math.round(sys.kelvin) + ' K'],
  ] as const : null
  const status = ship.impact ? 'CONTACT' : ship.alert === 'collision' ? 'PROXIMITY ALERT' : ship.paused ? 'STANDBY' : sys.status.toUpperCase()
  const radar = elevation !== undefined
  const guns = ship.weapons, shields = radar ? guns.shields : undefined
  const balanceState = shields && guns.balanceStatus
  const sectors = shields && !metrics ? (['Fore', 'Aft', 'Port', 'Starboard'] as const).map(side => [side, shields.charge[side]] as const) : null
  board.write([ship.name, name, thrust, mode, percent, alert, status, hover === 'Lab', metrics, ship.rotationAssist, radar, elevation,
    balanceState, hover === 'Balance shields', shields && guns.guard, sectors].join('|'), (c) => {
    const aqua = '#77e6ff', amber = '#ffae5d', chalk = '#e2f5fc'
    c.fillStyle = '#071424'
    c.fillRect(0, 0, 600, 860)
    c.fillStyle = alert === 2 ? '#ff5042' : alert ? '#ffb759' : aqua
    c.fillRect(0, 0, 600, 5)
    const label = (text: string, x: number, y: number, size: number, color: string, max = 540) => {
      c.font = '500 ' + size + 'px system-ui, sans-serif'
      c.fillStyle = color
      c.fillText(text, x, y, max)
    }
    if (radar) {
      label('RADAR    /    ' + RANGE + ' KM', 28, 56, 34, aqua, 312)
      label(elevation, 365, 56, 30, chalk, 211)
    } else label('SYSTEM   /   ' + name.toUpperCase(), 28, 56, 35, amber)
    const glow = c.createRadialGradient(300, 240, 1, 300, 240, 273)
    glow.addColorStop(0, '#153959')
    glow.addColorStop(1, '#071424')
    c.fillStyle = glow
    c.fillRect(0, 68, 600, 356)
    if (radar) {
      label('▲ FOE', 28, 449, 26, '#ff7968')
      label('□ ALLY', 146, 449, 26, '#78ffb5')
      label('● ROCK', 279, 449, 26, amber)
      label('◆ INBOUND', 415, 449, 26, '#ff81d0', 165)
    } else {
      label('●  TARGET', 28, 449, 26, amber)
      label('◆  ' + ship.name.toUpperCase(), 386, 449, 26, aqua)
    }
    c.fillStyle = '#214358'
    c.fillRect(28, 472, 544, 2)
    if (shields) {
      const tint = guns.guard <= 25 ? '#ff7968' : guns.guard <= 50 ? amber : aqua
      label((metrics ? 'PRACTICE HULL  ' : 'HULL  ') + guns.guard + '%', 28, 534, 35, tint, 252)
      c.fillStyle = '#1e4057'
      c.fillRect(28, 560, 254, 42)
      c.fillStyle = tint
      c.fillRect(28, 560, 254 * guns.guard / 100, 42)
      if (balanceState) {
        const ready = balanceState === 'Ready', even = balanceState === 'Even'
        const center = balance.x + balance.w / 2
        c.fillStyle = !ready ? '#122636' : hover === 'Balance shields' ? '#3177a6' : '#184a64'
        c.fillRect(balance.x, balance.y, balance.w, balance.h)
        c.textAlign = 'center'
        label(even ? 'SHIELDS' : 'BALANCE', center, 541, 34, ready ? chalk : '#92b4cb')
        label(ready ? 'SHIELDS' : balanceState.toUpperCase(), center, 582, 32, ready || even ? aqua : amber)
        c.textAlign = 'left'
      }
    } else {
      label('ENGINEERING', 28, 534, 32, aqua)
      label(thrust, 379, 534, 35, chalk, 188)
      for (let i = 0; i < 27; i++) {
        c.fillStyle = i * 100 < percent * 27 ? i > 19 ? amber : aqua : '#1e4057'
        c.fillRect(30 + i * 20, 560, 15, 42)
      }
    }
    if (metrics) {
      metrics.forEach(([key, value], i) => {
        const x = 28 + (i % 2) * 277, y = 665 + Math.floor(i / 2) * 72
        label(key, x, y, 26, '#92b4cb', 108)
        label(value, x + 120, y, 35, i === 3 && sys.kelvin > 870 ? amber : chalk, 142)
      })
    } else if (sectors) {
      sectors.forEach(([side, charge], i) => {
        const x = 28 + (i % 2) * 277, y = 665 + Math.floor(i / 2) * 72
        label(side === 'Starboard' ? 'STBD' : side.toUpperCase(), x, y, 28, '#92b4cb', 108)
        label(charge ? pct(charge / CAPACITY) : 'DOWN', x + 120, y, 35,
          charge <= CAPACITY / 4 ? '#ff7968' : charge <= CAPACITY / 2 ? amber : aqua, 142)
      })
    } else {
      label('DRIVE', 28, 665, 27, '#92b4cb')
      label(mode, 236, 665, 35, chalk, 336)
      label('ASSIST', 28, 737, 27, '#92b4cb')
      label(ship.arcade.active ? 'Auto brake' : ship.rotationAssist ? 'Stabilized' : 'Free rotation', 236, 737, 35, chalk, 336)
    }
    c.fillStyle = alert === 2 ? '#702425' : alert ? '#643813' : '#102d40'
    c.fillRect(0, 780, 600, 80)
    label(status, 28, 833, 34, alert ? '#ffd4bc' : chalk, 386)
    c.fillStyle = hover === 'Lab' ? '#3177a6' : '#183f5e'
    c.fillRect(431, 781, 169, 79)
    label('LAB   ›', 463, 833, 35, amber)
  })
}
