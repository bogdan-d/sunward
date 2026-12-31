import { PULSE_SPEED, type Europa } from '../sim/europa.ts'
import type { Board } from '../ui/board.ts'

const amber = '#ffc579', foam = '#c4f7ff', tide = '#70c9d9'

/** Heading up. A return marks where the pulse found the contact, never its live position. */
export function sonar(screen: Board, dive: Europa, yaw: number) {
  const fix = !dive.choosing && (dive.home || dive.fix)
  const mark = dive.home ? foam : amber
  const bearing = dive.bearing(dive.target, yaw)
  const angle = Math.round(Math.abs(bearing) * 180 / Math.PI)
  const direction = angle < 6 ? 'AHEAD' : (bearing < 0 ? 'R ' : 'L ') + angle + '°'
  const range = Math.round(dive.distance)
  const depth = dive.depth.toFixed(1), goal = Math.round(dive.depthGoal)
  const sweep = Math.min(1, dive.pingAge * PULSE_SPEED / 82)
  screen.write([fix, dive.home, direction, range, depth, goal, sweep, dive.listening, dive.choosing, !!dive.action].join(), c => {
    c.save()
    c.fillStyle = '#03151deb'
    c.beginPath()
    c.roundRect(2, 2, 776, 210, 26)
    c.fill()
    c.strokeStyle = '#5495a6'
    c.lineWidth = 2
    c.stroke()
    c.translate(390, 107)
    for (const r of [28, 56, 84]) {
      c.beginPath()
      c.arc(0, 0, r, 0, 2 * Math.PI)
      c.strokeStyle = r === 84 ? '#4695a7' : '#1f4e5e'
      c.stroke()
    }
    c.fillStyle = '#62d1e4'
    for (let i = 0; i < 36; i++) {
      c.fillRect(-1, -92, 2, i % 9 ? 4 : 11)
      c.rotate(Math.PI / 18)
    }
    c.beginPath()
    c.moveTo(-8, 8)
    c.lineTo(0, -13)
    c.lineTo(8, 8)
    c.lineTo(0, 4)
    c.fill()
    if (sweep < 1) {
      c.strokeStyle = foam
      c.lineWidth = 3
      c.globalAlpha = 1 - sweep
      c.beginPath()
      c.arc(0, 0, 88 * sweep, 0, 2 * Math.PI)
      c.stroke()
      c.globalAlpha = 1
    }
    if (fix) {
      c.rotate(-bearing)
      c.fillStyle = mark
      c.shadowColor = mark
      c.shadowBlur = 14
      c.beginPath()
      c.arc(0, -Math.min(83, 16 + range * .82), 8, 0, 2 * Math.PI)
      c.fill()
    }
    c.restore()
    c.textAlign = 'left'
    screen.line('DEPTH  /  m', 36, 40, 30, tide)
    screen.line(depth, 34, 102, 74, foam)
    screen.line('SET   ' + goal + ' m', 36, 170, 34, tide)
    c.textAlign = 'center'
    if (dive.choosing) {
      screen.line('RETURN', 624, 58, 31, tide)
      screen.line(dive.action ? 'CHOOSE' : 'LISTEN', 624, 126, 46, amber)
      return
    }
    screen.line(dive.home ? 'SHAFT' : dive.listening ? 'LISTENING' : fix ? 'ECHO' : 'SONAR', 624, 40, 30, tide)
    screen.line(fix ? direction : '—', 624, 104, 51, mark, 229)
    screen.line(fix ? range + ' m' : dive.listening ? '…' : 'PING', 624, 170, 35, foam)
  })
}
