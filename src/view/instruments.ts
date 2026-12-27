import { trace, type FlightReadings } from '../sim/navigation.ts'
import type { Board } from '../ui/board.ts'
import { distance, duration } from '../ui/dom.ts'

const cyan = '#77e6ff', amber = '#ffae5d', chalk = '#e2f5fc', grey = '#92b4cb'
export const countdown = (s: number) => s < 600 ? Math.ceil(s) + ' s' : duration(s)
const rad = Math.PI / 180
const degrees = (a: number) => Math.round(a) + '°'
const speed = (v: number) => v < 1 ? Math.round(v * 1000) + ' m/s' : v.toFixed(2) + ' km/s'

function disc(c: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string) {
  c.fillStyle = color
  c.beginPath()
  c.arc(x, y, radius, 0, 2 * Math.PI)
  c.fill()
}

function horizon(c: CanvasRenderingContext2D, { pitch, roll }: FlightReadings) {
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
  disc(c, 0, 0, Math.max(4, reading.host.body.radius * scale), '#437392')
  c.strokeStyle = Number.isFinite(reading.hit) ? amber : cyan
  c.lineWidth = 5
  c.beginPath()
  for (const [x, y] of points) c.lineTo(x * scale, -y * scale)
  c.stroke()
  disc(c, r * scale, 0, 10, chalk)
  c.restore()
}

export function drawNavigation(board: Board, reading: FlightReadings, warp: boolean, drag: boolean) {
  const { course, host, target, eta, heading, roll, pitch, danger } = reading
  const radius = host.body.radius
  const near = !course ? '—' : course.near < radius ? 'Below surface' : distance(course.near - radius)
  const far = !course ? '—' : course.bound ? distance(course.far - radius) : 'Open'
  const note = danger ? (drag ? 'Vacuum · ' : 'Coast · ') + danger.body.body.name + ' impact in ' + countdown(danger.seconds)
    : 'ETA · ' + target.body.name + '   ' + (Number.isFinite(eta) ? '≈ ' + countdown(eta) : '—')
  board.write([host.body.name, warp, drag, degrees(heading), degrees(roll), degrees(pitch), near, far, note, reading.p.length().toPrecision(5), reading.v.length().toPrecision(5), course?.inbound].join('|'), (c) => {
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
    label('LOCAL   /   ' + host.body.name.toUpperCase(), 28, 56, 35, cyan)
    horizon(c, reading)
    for (const [i, name] of ['HDG', 'PITCH', 'ROLL'].entries()) {
      label(name, 310, 145 + i * 70, 28, grey)
      label([String(Math.round(heading) % 360).padStart(3, '0') + '°', degrees(pitch), degrees(roll)][i]!, 433, 146 + i * 70, 43)
    }
    label(warp ? 'AT IMPULSE   /   COAST' : drag ? 'VACUUM ESTIMATE' : 'COAST   /   ALTITUDES', 28, 380, 30, cyan)
    plot(c, reading)
    label('PERIAPSIS', 302, 441, 28, grey)
    label(near, 302, 490, 38, Number.isFinite(reading.hit) ? amber : chalk, 268)
    label('APOAPSIS', 302, 551, 28, grey)
    label(far, 302, 600, 38, chalk, 268)
    label('CIRCULAR', 28, 698, 28, grey)
    label('ESCAPE', 302, 698, 28, grey)
    label(course ? speed(course.escape / Math.SQRT2) : '—', 28, 749, 37, chalk, 242)
    label(course ? speed(course.escape) : '—', 302, 749, 37, chalk, 268)
    c.fillStyle = danger ? '#502721' : '#102d40'
    c.fillRect(0, 780, 600, 80)
    label(note, 28, 833, 35, danger ? amber : chalk)
  })
}
