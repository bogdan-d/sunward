import { attitude, trace, type FlightReadings } from '../sim/navigation.ts'
import type { Ship } from '../sim/ship.ts'
import { BEAM } from '../sim/survey.ts'
import { warpSpeed } from '../sim/warp.ts'
import type { Board } from '../ui/board.ts'
import { distance, duration, number } from '../ui/dom.ts'

const cyan = '#77e6ff', amber = '#ffae5d', chalk = '#e2f5fc', grey = '#92b4cb'
export const countdown = (s: number) => s < 600 ? Math.ceil(s) + ' s' : duration(s)
const rad = Math.PI / 180
const degrees = (a: number) => Math.round(a) + '°'
const coordinate = (a: number, hemispheres: string) => Math.abs(a / rad).toFixed(3) + '° ' + hemispheres[a < 0 ? 1 : 0]
export const speed = (v: number) => v < 1 ? Math.round(v * 1000) + ' m/s' : v < 1000 ? v.toFixed(2) + ' km/s' : warpSpeed(v)

function disc(c: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string) {
  c.fillStyle = color
  c.beginPath()
  c.arc(x, y, radius, 0, 2 * Math.PI)
  c.fill()
}

function horizon(c: CanvasRenderingContext2D, { pitch, roll }: ReturnType<typeof attitude>) {
  c.save()
  c.translate(149, 203)
  disc(c, 0, 0, 118, '#264760')
  disc(c, 0, 0, 111, '#22719b')
  c.save()
  c.clip()
  c.rotate(roll * rad)
  c.translate(0, pitch * 1.8)
  c.fillStyle = '#724535'
  c.fillRect(-120, 0, 240, 300)
  c.fillStyle = chalk
  c.fillRect(-120, -2, 240, 4)
  for (let i = -8; i <= 8; i++) {
    if (!i) continue
    const w = i % 2 ? 19 : 36
    c.fillRect(-w, 18 * i - 1, 2 * w, 2)
  }
  c.restore()
  c.fillStyle = amber
  c.fillRect(-92, -4, 58, 8)
  c.fillRect(34, -4, 58, 8)
  disc(c, 0, 0, 8, amber)
  c.restore()
}

/** In the plane of motion, from the ship (white) to its next revolution, impact, or escape. */
function plot(c: CanvasRenderingContext2D, reading: FlightReadings) {
  const points = trace(reading)
  if (!points.length) return
  const r = reading.p.length()
  let span = r
  for (const [x, y] of points) span = Math.max(span, Math.hypot(x, y))
  const scale = 116 / span
  c.save()
  c.translate(149, 513)
  disc(c, 0, 0, Math.max(4, reading.radius * scale), '#437392')
  c.strokeStyle = Number.isFinite(reading.hit) ? amber : cyan
  c.lineWidth = 5
  c.beginPath()
  for (const [x, y] of points) c.lineTo(x * scale, -y * scale)
  c.stroke()
  disc(c, r * scale, 0, 10, chalk)
  c.restore()
}

export function directions(ship: Ship) {
  const { waypoint, ground } = ship
  if (!waypoint || !ground) return ''
  const { ahead, right } = waypoint.offsets(ground, ship.attitude)
  if (Math.max(Math.abs(ahead), Math.abs(right)) < 0.001) return 'Over site'
  return [Math.abs(ahead) >= 0.001 && (ahead > 0 ? 'Fwd ' : 'Aft ') + distance(Math.abs(ahead)),
    Math.abs(right) >= 0.001 && (right > 0 ? 'Right ' : 'Left ') + distance(Math.abs(right))].filter(Boolean).join('   ·   ')
}

export function portGuide(ship: Ship) {
  const { target, phase, meet } = ship.docking!
  if (meet) return phase + '\n' + distance(target.range(ship)) + ' apart · ' + (target.speed(ship) * 1000).toFixed(1) + ' m/s'
  const p = target.offset(ship)
  const horiz = Math.abs(p.x) < 0.25 ? '' : (p.x > 0 ? 'Left ' : 'Right ') + Math.abs(p.x).toFixed(1) + ' m'
  const vert = Math.abs(p.y) < 0.25 ? '' : (p.y > 0 ? 'Down ' : 'Up ') + Math.abs(p.y).toFixed(1) + ' m'
  return [phase, horiz, vert].filter(Boolean).join(' · ') + '\n' +
    Math.max(0, p.z).toFixed(1) + ' m to port · ' + (target.speed(ship) * 1000).toFixed(1) + ' m/s'
}

function dockingScope(board: Board, ship: Ship) {
  const { target } = ship.docking!, p = target.offset(ship)
  const [hint, range] = portGuide(ship).split('\n')
  const v = ship.velocity.clone().sub(target.velocity).applyQuaternion(target.attitude.clone().invert())
  const rate = (Math.abs(v.z) < 0.000005 ? 0 : -v.z * 1000).toFixed(2), drift = (Math.hypot(v.x, v.y) * 1000).toFixed(2)
  const miss = Math.hypot(p.x, p.y)
  const title = (ship.docking!.meet ? 'TRACK' : 'DOCK') + '   /   ' + target.name.toUpperCase()
  board.write([title, hint, range, rate, drift, p.x.toFixed(2), p.y.toFixed(2)].join(), c => {
    c.fillStyle = '#071523'
    c.fillRect(0, 0, board.width, board.height)
    board.line(title, 30, 52, 42, cyan, 540)
    const scale = 185 / Math.max(2.4, miss)
    const near = miss < 0.45
    disc(c, 300, 324, 218, '#0f2c43')
    disc(c, 300, 324, 0.45 * scale, '#146568')
    c.lineWidth = 3
    for (const r of [78, 148, 218]) {
      c.strokeStyle = '#3e6576'
      c.beginPath()
      c.arc(300, 324, r, 0, Math.PI * 2)
      c.stroke()
    }
    c.fillStyle = cyan
    c.fillRect(66, 322, 468, 4)
    c.fillRect(298, 90, 4, 468)
    const x = 300 - p.x * scale, y = 324 + p.y * scale
    disc(c, x, y, 23, near ? '#85f0c3' : amber)
    disc(c, x, y, 12, '#071523')
    board.line(hint!, 26, 600, 39, near ? cyan : amber, 548)
    board.line(range!, 26, 665, 41, chalk, 548)
    board.line('Closing   ' + rate + ' m/s', 26, 737, 38, grey)
    board.line('Drift   ' + drift + ' m/s', 26, 800, 38, grey)
  })
}

/** Angular error in ship axes. The dotted ring is the scanner's steering limit. */
function scanner(board: Board, ship: Ship) {
  const { target, survey } = ship
  const ray = target.position.clone().sub(ship.position).applyQuaternion(ship.attitude.clone().invert())
  const range = ray.length()
  const error = Math.atan2(Math.hypot(ray.x, ray.y), -ray.z)
  const turn = Math.atan2(-ray.y, ray.x)
  const reach = 171 / BEAM
  const r = Math.min(220, error * reach)
  const x = Math.round(r * Math.cos(turn)), y = Math.round(r * Math.sin(turn))
  const saved = !survey.active && survey.log.get(target.body.id)
  const hold = survey.signal(ship)
  const pct = Math.floor(survey.progress * 100)
  const title = 'SCAN   /   ' + target.body.name.toUpperCase()
  const status = saved ? 'Recorded in science log' : hold || 'Acquiring   ·   ' + pct + '%'
  const data = saved ? [number(saved.kelvin) + ' K    ·    ' + number(saved.bar) + ' bar', number(saved.flux) + ' W/m²']
    : ['Offset   ' + (error / rad).toFixed(1) + '°   /   18°', 'Range   ' + distance(range)]
  board.write([title, status, ...data, x, y, pct].join(), c => {
    c.fillStyle = '#071523'
    c.fillRect(0, 0, board.width, board.height)
    board.line(title, 30, 52, 42, cyan, 540)
    const color = hold && !saved ? amber : cyan
    c.save()
    c.translate(300, 322)
    disc(c, 0, 0, 226, '#102c41')
    c.clip()
    c.fillStyle = '#17394c'
    for (let i = -4; i <= 4; i++) {
      c.fillRect(i * 56, -226, 2, 452)
      c.fillRect(-226, i * 56, 452, 2)
    }
    const radius = Math.max(12, reach * Math.asin(Math.min(1, target.body.radius / range)) - (error * reach - r))
    disc(c, x, y, radius, '#286283')
    c.clip()
    c.fillStyle = '#459db6'
    for (let i = -220; i < pct * 4.4 - 220; i += 9) c.fillRect(-226, i, 452, 4)
    c.fillStyle = color
    c.fillRect(-226, pct * 4.4 - 220, 452, 6)
    c.restore()
    for (let i = 0; i < 48; i++) {
      const a = i * Math.PI / 24
      disc(c, 300 + 171 * Math.sin(a), 322 + 171 * Math.cos(a), i % 4 ? 2 : 5, chalk)
    }
    disc(c, 300 + x, 322 + y, 13, color)
    disc(c, 300 + x, 322 + y, 7, '#071523')
    c.fillStyle = chalk
    c.fillRect(273, 320, 54, 4)
    c.fillRect(298, 295, 4, 54)
    board.line(status, 28, 610, 42, color, 544)
    board.line(data[0]!, 28, 696, 40, chalk, 544)
    board.line(data[1]!, 28, 775, 40, grey, 544)
  })
}

export function drawNavigation(board: Board, ship: Ship) {
  if (ship.docking && ship.docking.target.range(ship) < 0.6) return dockingScope(board, ship)
  if ((ship.survey.active || ship.survey.display > 0) && !ship.radar) return scanner(board, ship)
  const { navigation: reading, radar: ground } = ship
  const warp = ship.drive.active, drag = ship.systems.simulation && ship.systems.space.density > 0
  const { course, host, target, eta, danger } = reading
  const angles = ground && ground.host !== host ? attitude(ship, ground.host) : reading
  const { heading, roll, pitch } = angles
  const radius = reading.radius
  const near = !course ? '—' : course.near < radius ? reading.compact ? 'Inside horizon' : 'Below surface' : distance(course.near - radius)
  const far = !course ? '—' : course.bound ? distance(course.far - radius) : 'Open'
  const note = ship.cloudSurvey && !danger ? 'Cloud survey · False colour'
    : danger ? (drag ? 'Vacuum · ' : 'Coast · ') + danger.body.body.name + ' impact in ' + countdown(danger.seconds)
    : ship.events.interference ? 'Solar noise · Nav link down'
    : ship.events.active && !ship.events.active.deferred ? ship.events.title + ' · Ops → Events'
    : 'ETA · ' + target.body.name + '   ' + (Number.isFinite(eta) ? '≈ ' + countdown(eta) : '—')
  const location = directions(ship) || ground && coordinate(Math.asin(ground.local.y), 'NS') + '    ' + coordinate(Math.atan2(-ground.local.z, ground.local.x), 'EW')
  const arcade = !ground && ship.arcade.active
  const motion = arcade ? [ship.exhaust.z, -ship.exhaust.x, -ship.exhaust.y] : []
  const pace = arcade ? ship.arcade.velocity.length() : 0
  board.write([host.body.name, warp, drag, ...motion, pace, ship.arcade.speed, degrees(heading), degrees(roll), degrees(pitch), near, far, note, reading.p.length().toPrecision(5), reading.v.length().toPrecision(5), course?.inbound,
    location, ship.gear, ship.landed, ship.hovering, ground?.tilt.toFixed(1), ground?.height.toPrecision(4), ground?.vertical.toFixed(4), ground?.lateral.toFixed(4), ground?.slope.toFixed(1)].join('|'), (c) => {
    c.fillStyle = '#071424'
    c.fillRect(0, 0, board.width, board.height)
    c.fillStyle = cyan
    c.fillRect(0, 0, 600, 5)
    c.fillStyle = '#214358'
    c.fillRect(28, 331, 544, 2)
    c.fillRect(28, 646, 544, 2)
    const label = (text: string, x: number, y: number, size: number, color = chalk, width = 546) => {
      c.font = '500 ' + size + 'px system-ui, sans-serif'
      c.fillStyle = color
      c.fillText(text, x, y, width)
    }
    label((ground ? 'SURFACE' : 'LOCAL') + '   /   ' + (ground ?? reading).host.body.name.toUpperCase(), 28, 56, 35, cyan)
    horizon(c, angles)
    for (const [i, name] of ['HDG', 'PITCH', 'ROLL'].entries()) {
      label(name, 310, 145 + i * 70, 28, grey)
      label([String(Math.round(heading) % 360).padStart(3, '0') + '°', degrees(pitch), degrees(roll)][i]!, 433, 146 + i * 70, 43)
    }
    if (ground) {
      const { vertical, lateral, slope, height } = ground
      const rate = (v: number) => v < 0.02 ? (1000 * v).toFixed(1) + ' m/s' : speed(v)
      const low = height < 0.1
      label(ship.landed ? 'TOUCHDOWN' : ship.hovering ? 'HOVER' : 'TERRAIN RADAR', 28, 380, 30, cyan)
      label('CLEARANCE', 28, 441, 28, grey)
      label(distance(Math.max(0, height)), 28, 490, 38, chalk, 250)
      label(vertical > 0 ? 'CLIMB' : 'DESCENT', 302, 441, 28, grey)
      label(rate(Math.abs(vertical)), 302, 490, 38, low && vertical < -0.003 ? amber : chalk, 268)
      label('DRIFT', 28, 551, 28, grey)
      label(rate(lateral), 28, 600, 38, low && lateral > 0.002 ? amber : chalk, 250)
      label('SLOPE', 302, 551, 28, grey)
      label(height >= 30 ? '—' : ground.water ? 'Water' : slope.toFixed(1) + '°', 302, 600, 38, ground.water || slope > 14 ? amber : chalk, 268)
      label('LANDING GEAR', 28, 698, 28, grey)
      label(ship.gear ? 'Down' : 'Up', 28, 749, 37, ship.gear ? cyan : amber)
      label('TILT', 302, 698, 28, grey)
      label(degrees(ground.tilt), 302, 749, 37, low && ground.tilt > 12 ? amber : chalk)
      c.fillStyle = '#102d40'
      c.fillRect(0, 780, 600, 80)
      label(location!, 28, 833, 35, ship.waypoint ? '#87fbd5' : cyan)
      return
    }
    if (arcade) {
      label('ARCADE   /   MOTION', 28, 380, 30, cyan)
      const directions = [['AFT', 'FORWARD'], ['LEFT', 'RIGHT'], ['DOWN', 'UP']]
      motion.forEach((value, i) => {
        const y = 436 + 78 * i
        label(directions[i]![value < 0 ? 0 : 1]!, 28, y, 28, grey)
        label(speed(Math.abs(value) * pace), 302, y, 32, chalk, 268)
        c.fillStyle = '#214358'
        c.fillRect(28, y + 15, 544, 8)
        c.fillStyle = cyan
        c.fillRect(300, y + 15, 272 * value * ship.arcade.load, 8)
        c.fillRect(299, y + 9, 2, 20)
      })
      label('AUTO BRAKE', 28, 700, 28, grey)
      label('SPEED', 302, 700, 28, grey)
      label('On', 28, 748, 37, chalk)
      label(ship.arcade.speed + '×', 302, 748, 37, chalk)
      c.fillStyle = '#102d40'
      c.fillRect(0, 780, 600, 80)
      label(note, 28, 833, 35)
      return
    }
    label(warp ? 'AT IMPULSE   /   COAST' : drag ? 'VACUUM ESTIMATE' : reading.compact ? 'COAST   /   RELATIVISTIC' : 'COAST   /   ALTITUDES', 28, 380, 30, cyan)
    plot(c, reading)
    label('PERIAPSIS', 302, 441, 28, grey)
    label(near, 302, 490, 38, Number.isFinite(reading.hit) ? amber : chalk, 268)
    label('APOAPSIS', 302, 551, 28, grey)
    label(far, 302, 600, 38, chalk, 268)
    label('CIRCULAR', 28, 698, 28, grey)
    label('ESCAPE', 302, 698, 28, grey)
    label(reading.compact ? reading.compact.circular ? speed(reading.compact.circular) : 'Unstable' : course ? speed(course.escape / Math.SQRT2) : '—', 28, 749, 37, chalk, 242)
    label(course ? speed(course.escape) : '—', 302, 749, 37, chalk, 268)
    c.fillStyle = danger ? '#502721' : '#102d40'
    c.fillRect(0, 780, 600, 80)
    label(note, 28, 833, 35, danger ? amber : chalk)
  })
}
