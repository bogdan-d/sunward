import { type Color, Group, Mesh, PlaneGeometry, SRGBColorSpace, Vector3, type WebGLRenderer } from 'three'
import type { Ship } from '../sim/ship.ts'
import { opponentLabel, waveLabel } from '../sim/battle.ts'
import { SHRIKE } from '../sim/fighter.ts'
import { CAPACITY, SECTORS } from '../sim/shields.ts'
import { RANGE, TUBES, type Weapons } from '../sim/weapons.ts'
import { Board } from '../ui/board.ts'
import { debrief } from '../ui/debrief.ts'
import type { Device } from '../ui/flight-guide.ts'
import type { FlightControls } from '../ui/flight-controls.ts'
import type { Rig } from './camera.ts'
import { Ordnance } from './ordnance.ts'
import { develops, paint } from './paint.ts'
import { Radar } from './radar.ts'

const a = new Vector3()

function sight(kind: 'target' | 'lead' | 'cross') {
  const mesh = new Mesh(new PlaneGeometry(2, 2), paint({
    depthTest: false, depthWrite: false, transparent: true,
    uniforms: {
      target: { value: kind === 'target' }, lead: { value: kind === 'lead' },
      edge: { value: false }, locked: { value: false }, pinned: { value: false }, covered: { value: false },
    },
    vertexShader: `
      varying vec2 p;
      void main() {
        p = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      uniform bool target, lead, edge, locked, pinned, covered;
      varying vec2 p;
      void main() {
        vec2 q = abs(p);
        float px = max(fwidth(p.x),fwidth(p.y));
        float r = length(p);
        float d;
        if (lead) d = abs(q.x + q.y - .76) * .707;
        else if (edge) d = max(abs(p.x-.5+q.y*1.1)-.06, q.y-.65);
        else if (target) d = max(abs(max(q.x,q.y)-.83), .53-min(q.x,q.y));
        else d = min(r-.054, min(max(abs(r-.57),min(q.x,q.y)-.19),max(min(q.x,q.y),.72-max(q.x,q.y))));
        if (pinned) d = min(d, edge ? max(abs(p.x+.12+q.y*1.1)-.05,q.y-.48) : max(q.x-.14,abs(p.y-.83)-.025));
        if (covered && !edge) d = min(d, max(abs(p.y+p.x*.8)-.05,q.x-.61));
        vec3 ink = covered ? vec3(1.7,.84,.12) : lead ? vec3(.04,1.27,1.9) : locked ? vec3(.08,1.35,.67) : target ? vec3(1.35,.35,.08) : vec3(.76,.94,1.);
        gl_FragColor = vec4(mix(ink,vec3(.006,.01,.018),smoothstep(.55,1.35,d/px)),1.-smoothstep(1.05,2.25,d/px));
      }`,
  }))
  mesh.renderOrder = kind === 'target' ? 32 : kind === 'lead' ? 34 : 33
  return mesh
}

// A narrow arc on the side of the sight that took the hit. Keep the centre clear.
function warningArc() {
  const mesh = new Mesh(new PlaneGeometry(2, 2), paint({
    depthTest: false, depthWrite: false, transparent: true,
    uniforms: { hit: { value: 0 } },
    vertexShader: `
      varying vec2 p;
      void main(){
        p = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying vec2 p;
      uniform float hit;
      void main(){
        float x = abs(p.x), y = p.y+.87*p.x*p.x;
        float d = min(abs(y)-.12*(1.-x), max(abs(y-.27)-.035,x-.61));
        d = min(d, max(abs(p.y-.72+x*2.)-.075,x-.18));
        float px = max(.01,fwidth(d));
        vec3 ink = hit < 0. ? vec3(.08,1.3,1.8) : hit > 0. ? vec3(2.,.055,.03) : vec3(1.7,.34,.06);
        float fade = hit != 0. ? smoothstep(.0,.13,abs(hit)) : .93;
        gl_FragColor = vec4(mix(ink,vec3(.02,.005,.01),smoothstep(.0,px,d)),fade*(1.-smoothstep(px,2.*px,d)));
      }`,
  }))
  mesh.renderOrder = 35
  return mesh
}

function alertText(g: Weapons) {
  if (g.countdown && !g.hit) {
    const contacts = opponentLabel(g.drones.length ? 'Drones' : g.fighters.length)
    return 'RADAR    /    ' + contacts + '    /    CONTACT IN ' + Math.ceil(g.countdown) + ' S'
  }
  if (!g.hit && !g.threat) return ''
  if (g.hit && g.shields?.struck) {
    const side = g.shields.struck
    const cause = g.rockHit ? 'ASTEROID    /    ' : ''
    if (g.shields.breached) return cause + side + ' SHIELD BREACHED    /    HULL HIT'
    const power = g.shields.charge[side]
    return cause + side + ' SHIELD ' + (power ? Math.round(100 * power / CAPACITY) + '%' : 'DOWN')
  }
  const { x, y, z } = g.warning
  const side = Math.abs(x) < 0.27 ? '' : x < 0 ? ' LEFT' : ' RIGHT'
  const vertical = Math.abs(y) < 0.32 ? '' : y < 0 ? ' BELOW' : ' ABOVE'
  const direction = (z > 0.34 ? 'AFT' : z < -0.34 ? 'AHEAD' : '') + side + vertical
  if (g.hit) return (g.rockHit ? 'ASTEROID STRIKE' : 'GUARD HIT') + '    /    ' + direction.trim()
  const name = g.threat?.kind === 'Enemy rocket' ? 'ROCKET' : 'INCOMING FIRE'
  return name + '    /    ' + direction.trim() + '    /    ' + (Math.ceil(g.timeToImpact * 10) / 10).toFixed(1) + ' S'
}

function hint(ship: Ship, device: Device, keys: FlightControls) {
  const guns = ship.weapons
  if (guns.blockedBy && !guns.result) {
    const face = device === 'controller' ? 'CLICK STEERING STICK' : keys.label('z')
    return 'Aim clear of ' + guns.blockedBy + (guns.drill && ship.manualArcade && (device === 'keyboard' || device === 'controller') ? '    ' + face + ' TO FACE TARGET' : '')
  }
  if (guns.obstruction) return guns.coverHint
  const run = guns.survival
  if (run?.kills && !guns.result) {
    return run.score + ' pts     ' + run.kills + (run.kills === 1 ? ' kill' : ' kills') +
      '     Streak ' + run.streak + (run.bonus ? '  (+' + run.bonus + ')' : '')
  }
  if (device === 'controller') {
    if (guns.result) return 'X → OPS → COMBAT TO RETRY'
    if (guns.remaining > 1) return 'MOVE STICK  NEXT TARGET     RT  FIRE     B  CYCLE     X  MENU'
    if (guns.fighter && !guns.lock && ship.manualArcade) return 'CLICK STEERING STICK TO FACE SHRIKE     RT  FIRE     B  CYCLE'
    return 'RT  FIRE     B  CYCLE     A  RISE     X  MENU'
  }
  if (device === 'hand') return guns.result ? 'LEFT PINCH → OPS → COMBAT TO RETRY' : 'RIGHT PINCH  FIRE     LEFT PINCH  MENU'
  if (device === 'touch') return guns.result ? 'OPS → COMBAT TO RETRY' : 'HOLD FIRE     OPS → COMBAT TO SWITCH'
  const hints = []
  if (!guns.result) {
    if (ship.manualArcade && document.pointerLockElement) hints.push('LMB  FIRE')
    else hints.push(keys.fireKey.toUpperCase() + '  FIRE')
    if (['1', '2', '3'].every(k => keys.resolve(k) === k)) hints.push('1–3  SELECT')
    if (!guns.drill && keys.resolve('\x60') === '\x60') hints.push('\x60  LANCE')
  }
  if (guns.drill && !guns.result) {
    if (guns.shields) hints.push('B  BALANCE')
    if (ship.manualArcade) hints.push(keys.label('z') + '  FACE')
    if (keys.resolve('6') === '6') hints.push(guns.pinned ? '6  FREE' : '6  LOCK')
    if (guns.remaining > 1 && keys.resolve('7') === '7') hints.push('7  NEXT')
    if (ship.manualArcade && keys.resolve('8') === '8') hints.push('8  ASSIST')
  }
  else {
    const key = guns.survival ? '9' : guns.fighters.length ? '5' : '4'
    if (keys.resolve(key) === key) hints.push(key + (guns.result ? '  RETRY' : guns.drill ? '  END' : '  DRILL'))
  }
  if (keys.resolve('0') === '0') hints.push('0  SAFE')
  return hints.join('     ')
}

function readout(board: Board, ship: Ship, device: Device, keys: FlightControls) {
  const g = ship.weapons, t = g.target, run = g.survival
  const name = g.selected!, heat = Math.round(g.heat * 100), status = g.status
  const report = g.result ? debrief(g) : undefined
  const remaining = g.remaining, warning = report ? '' : alertText(g), controls = warning || hint(ship, device, keys)
  const enemy = t && 'shield' in t ? t : undefined
  const target = enemy ? g.enemyName : t ? 'Asteroid' : 'Free aim'
  const mode = g.tracking ? 'Assist' : g.pinned ? 'Locked' : ''
  const rate = Math.round(g.rangeRate * 1000)
  const motion = enemy ? enemy.at.length().toFixed(2) + ' km  ' + (rate > 0 ? '+' : '') + rate + ' m/s' : ''
  const opponent = g.countdown ? 'Standby' : g.waitingForShot ? 'Fire first' : g.fighter ? g.fighter.tactic
    : g.drill ? remaining + ' / 3 LEFT' : 'Armed'
  const shields = t && 'shield' in t ? t.shield / ('lane' in t ? 60 : SHRIKE.shield) : 0
  const hull = t ? t.hull / ('lane' in t ? 100 : 'shield' in t ? SHRIKE.hull : 30 + 40 * t.radius) : 0
  const hot = g.hot || heat > 80, alert = g.hit > 0 && !g.shieldHit
  const countdown = run?.recoverySeconds
  const balance = g.balanceStatus
  // With the radar stowed, keep the weakest facing in sight after the flash fades.
  const charge = ship.chart ? undefined : g.shields?.charge
  const weak = charge && SECTORS.reduce((a, b) => charge[a] <= charge[b] ? a : b)
  const exposed = charge && weak && charge[weak] <= CAPACITY / 2
    ? (weak === 'Starboard' ? 'Stbd' : weak) + ' ' + (charge[weak] ? Math.round(100 * charge[weak] / CAPACITY) + '%' : 'down') : ''
  const key = report ? [report.title, report.readout, report.summary, report.stats, controls]
    : [name, name === 'Missiles' ? g.tubes : heat, status, target, mode, motion, shields, hull, balance, exposed, g.guard, remaining, opponent, controls, alert, run?.progress, run?.current.difficulty, countdown]
  board.write(key.join('|'), ink => {
    const cyan = '#81e5ff', amber = '#ffb56a', red = '#ff796d', white = '#ebf7ff', muted = '#a0b9cf'
    function text(label: string, x: number, y: number, size: number, tint: string, width: number) {
      ink.font = '600 ' + size + 'px monospace'
      ink.textBaseline = 'middle'
      ink.fillStyle = tint
      ink.fillText(label.toUpperCase(), x, y, width)
    }
    function bar(x: number, y: number, width: number, amount: number, tint: string) {
      ink.fillStyle = '#294055'
      ink.fillRect(x, y, width, 9)
      ink.fillStyle = tint
      ink.fillRect(x, y, Math.ceil(width * amount), 9)
    }
    ink.fillStyle = '#071523ec'
    ink.beginPath()
    ink.moveTo(0, 0)
    ink.lineTo(1120, 0)
    ink.lineTo(1084, 164)
    ink.lineTo(36, 164)
    ink.fill()
    ink.fillStyle = report ? g.guard ? cyan : red : alert ? red : g.shieldHit ? cyan : warning ? amber : '#31718e'
    ink.fillRect(0, 0, 1120, 4)
    if (report) {
      text(report.title, 44, 34, 34, g.guard ? cyan : red, 464)
      text(report.readout, 538, 34, 30, white, 535)
      ink.textAlign = 'center'
      const width = 1032 / report.stats.length
      report.stats.forEach(([label, use], i) => {
        text(label + ' ' + use, 44 + (i + 0.5) * width, 84, 30, amber, width - 18)
      })
      text((report.summary ? report.summary + '     /     ' : '') + controls, 560, 133, 27, muted, 1010)
      ink.textAlign = 'left'
      return
    }
    if (countdown && run?.next) {
      text(run.progress + ' clear', 44, 35, 36, cyan, 405)
      text(run.score + ' pts · ' + run.kills + ' kills', 44, 82, 27, muted, 360)
      text(g.healthLabel + ' ' + g.guard + '%', 460, 35, 30, alert ? red : white, 260)
      bar(460, 77, 255, g.guard / 100, alert ? red : cyan)
      text('Next wave', 807, 35, 30, muted, 256)
      text('In ' + countdown + ' s', 807, 82, 34, amber, 256)
      ink.textAlign = 'center'
      const clean = g.ambush ? '    /    Clean waves ' + run.cleanWaves + ' (+' + run.cleanPoints + ')' : ''
      text(warning || waveLabel(run.next) + ' inbound' + clean, 560, 132, 30, alert ? red : white, 1010)
      ink.textAlign = 'left'
      return
    }
    text(name, 44, 37, 36, white, 356)
    text(status, 44, 83, 29, hot ? red : g.obstruction || g.screenedBy ? amber : g.lock ? '#73f2b9' : cyan, 193)
    if (name === 'Missiles') {
      text('Tubes', 254, 69, 21, muted, 142)
      for (let i = 0; i < TUBES; i++) bar(254 + i * 36, 88, 31, i < g.tubes ? 1 : 0, cyan)
    } else {
      text('Heat', 254, 69, 21, hot ? red : muted, 142)
      bar(254, 88, 140, g.heat, hot ? red : amber)
    }
    text(target, 430, enemy ? 26 : 37, 32, white, mode ? 188 : 340)
    if (mode) text(mode, 646, 26, 26, g.tracking ? cyan : amber, 120)
    if (motion) text(motion, 430, 59, 27, white, 338)
    if (t) {
      text('SH', 430, 92, 24, cyan, 36)
      bar(475, 87, 107, shields, cyan)
      text('HP', 610, 92, 24, amber, 36)
      bar(655, 87, 107, hull, amber)
    } else text('Bow aligned', 440, 83, 26, muted, 310)
    if (exposed) text(exposed + ' · ' + (run?.progress ?? (balance === 'Ready' ? 'Balance' : balance)), 802, 22, 26, amber, 282)
    else if (run) text(run.progress + ' · ' + run.current.difficulty, 802, 22, 24, cyan, 282)
    else if (balance) text(balance === 'Even' ? 'Shields even' : 'Balance · ' + balance, 802, 22, 24, cyan, 282)
    const left = g.fighters.length > 1 ? ' · ' + remaining + ' left' : ''
    const rows = run || g.shields
    text(opponent + (g.shields ? left : ''), 802, rows ? 55 : 37, rows ? 28 : 32, opponent === 'On your six' ? red : white, 282)
    if (g.shields) {
      const tint = alert || g.guard <= 25 ? red : g.guard <= 50 ? amber : cyan
      text('Hull ' + g.guard + '%', 802, 90, 26, tint, 146)
      bar(960, 85, 114, g.guard / 100, tint)
    } else {
      const guard = 'Guard ' + g.guard + '%' + left
      text(g.drill ? guard : 'Range ' + RANGE + ' km', 802, run ? 90 : 83, 29, alert || g.guard < 30 && g.drill ? red : muted, 274)
    }
    ink.textAlign = 'center'
    if (warning) {
      ink.fillStyle = alert ? '#8a2126' : g.shieldHit ? '#105478' : '#643312'
      ink.fillRect(38, 110, 1044, 48)
      text(controls, 560, 134, 35, '#fff3d8', 1010)
    } else text(controls, 560, 133, device === 'touch' ? 32 : 27, muted, 1010)
    ink.textAlign = 'left'
  })
}

export class CombatView {
  readonly root = new Group()
  readonly radar = new Radar()
  private readonly space = new Group()
  private readonly ordnance = new Ordnance()
  private readonly cross = sight('cross')
  private readonly marker = sight('target')
  private readonly lead = sight('lead')
  private readonly arc = warningArc()
  private readonly board: Board
  private next = 0
  private lastWarning?: Weapons['warningSource']
  private lastEnemy?: Weapons['enemy']

  constructor(renderer: WebGLRenderer) {
    this.board = new Board(renderer, 1120, 164, 2.45)
    const { mesh } = this.board
    mesh.material.map!.colorSpace = SRGBColorSpace
    mesh.material.onBeforeCompile = develops
    mesh.renderOrder = 35
    this.space.add(this.ordnance.root)
    this.root.add(this.space, this.cross, this.marker, this.lead, this.arc, mesh, this.radar.root)
  }

  update(ship: Ship, rig: Rig, device: Device, inputs: FlightControls, sun: Vector3, tint: Color, dt: number) {
    const { root, cross, marker, lead, arc, space, board } = this
    const g = ship.weapons, km = rig.localKm
    const vr = device === 'controller' || device === 'hand'
    const width = vr ? 1 : Math.min(1, rig.camera.aspect)
    const inverse = space.quaternion.copy(root.parent!.quaternion).invert()
    space.position.subVectors(ship.position, rig.observer).applyQuaternion(inverse).divideScalar(km)
    space.scale.setScalar(1 / km)
    this.ordnance.update(ship, rig, sun, tint)
    board.mesh.visible = g.armed
    if (!g.armed) {
      cross.visible = marker.visible = lead.visible = arc.visible = false
      root.visible = true
      return
    }
    const target = g.target
    const clear = !!g.lock && !g.screenedBy
    marker.visible = !!target && !g.result
    if (target && marker.visible) {
      const p = marker.position.copy(target.at)
      if (!('shield' in target)) p.add(a.subVectors(ship.field!.host.position, ship.position))
      p.applyQuaternion(inverse).divideScalar(km).add(space.position)
      if (p.z >= 0 && Math.abs(p.x) + Math.abs(p.y) < 1e-6) p.x = 1
      const reach = Math.max(Math.abs(p.x) / ((ship.external ? 0.55 : 0.418) * width), Math.abs(p.y) / (ship.external ? 0.52 : p.y < 0 ? 0.17 : 0.31))
      const edge = reach > -p.z
      marker.material.uniforms.edge!.value = edge
      marker.material.uniforms.locked!.value = clear
      marker.material.uniforms.pinned!.value = !!g.pinned
      marker.material.uniforms.covered!.value = !!g.obstruction
      marker.rotation.z = edge ? Math.atan2(p.y, p.x) : 0
      if (edge) p.set(3 * p.x / reach, 3 * p.y / reach, -3)
      marker.scale.setScalar(edge ? 0.10 : Math.max(target.radius * 1.44 / km, -p.z * 0.038))
    }
    lead.visible = false
    if (g.lead && !g.result && !marker.material.uniforms.edge!.value) {
      const p = lead.position.copy(g.lead).applyQuaternion(inverse).divideScalar(km).add(space.position)
      lead.visible = p.z < 0
      lead.scale.setScalar(-p.z * 0.016)
    }
    cross.visible = !g.holdingFire
    cross.material.uniforms.locked!.value = clear
    cross.position.set(0, 0, -((g.lead ?? g.bearing)?.length() ?? 4) / km).applyQuaternion(ship.attitude).applyQuaternion(inverse).add(space.position)
    cross.scale.setScalar(Math.max(0, -cross.position.z * 0.034))
    const warning = g.warningSource
    arc.visible = !!warning
    if (warning) {
      const { x, y, z } = g.warning
      const angle = g.hit && g.shields?.struck ? SECTORS.indexOf(g.shields.struck) * Math.PI / 2
        : Math.atan2(x, Math.abs(z) < 0.34 && Math.abs(y) > 0.32 ? y : -z)
      arc.position.set(0.39 * Math.sin(angle), 0.39 * Math.cos(angle), -3)
      arc.rotation.z = -angle
      arc.scale.set(0.21, 0.067, 1)
      arc.material.uniforms.hit!.value = g.shieldHit ? -g.hit : g.hit
    }
    const scale = vr ? 1.15 : Math.min(width * 1.55, Math.max(1, 820 / innerHeight))
    board.mesh.position.set(0, ship.chase ? -2.05 : ship.external && device !== 'touch' ? -1.32 : -0.81, -3)
    board.mesh.scale.setScalar(scale)
    this.next -= dt
    if (this.next <= 0 || !root.visible || this.lastWarning !== warning || this.lastEnemy !== g.enemy) {
      readout(board, ship, device, inputs)
      this.lastWarning = warning
      this.lastEnemy = g.enemy
      this.next = 0.085
    }
    root.visible = true
  }
}
