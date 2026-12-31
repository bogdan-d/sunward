import { arcHalfWidth, stations, type Umbra } from '../sim/umbra.ts'
import type { Board } from '../ui/board.ts'

const tones = ['#ffb970', '#69dfff', '#88efbb'], white = '#edffff'

/** Arrival circles on the surface, then the reflected pulses the suit is trying to match. */
export function seismic(board: Board, u: Umbra) {
  const { position: p, instruments, ranges, tuned, dial, channel, inside } = u
  const heading = u.heading
  const scale = inside ? 6.6 : 1.8
  board.write(['geo', inside, ...ranges, u.open, Math.round(p.x * scale), Math.round(p.z * scale),
    Math.round(heading * 32), tuned, dial, u.matching, u.choice].join(), c => {
    c.save()
    c.textAlign = 'left'
    c.lineWidth = 2
    c.fillStyle = '#06131eef'
    c.strokeStyle = '#51768b'
    c.beginPath()
    c.roundRect(2, 2, 776, 210, 26)
    c.fill()
    c.stroke()
    board.line(inside ? 'MEMORY' : 'ECHO   /   ms', 29, 34, 30, white)
    for (let i = 0; i < 3; i++) {
      const reading = inside ? i < tuned ? 'linked' : '—' : ranges[i]?.toFixed(1) ?? '—'
      board.line(String(i + 1) + '     ' + reading, 29, 83 + i * 47, 36, inside ? i < tuned ? tones[2]! : tones[0]! : tones[i]!)
    }
    if (u.matching && channel !== undefined) {
      // Preserve the measured delays. Each instrument has its own pulse spacing.
      function trace(id: number, y: number, tint: string) {
        const at = ranges[id]! * 6.8 + 318
        c.strokeStyle = tint
        c.lineWidth = 3
        c.beginPath()
        for (let x = 246; x <= 748; x++) {
          const t = (x - at) / 25
          c.lineTo(x, y - 32 * Math.exp(-t*t*.36) * Math.sin((id + 1) * 2.5 * t))
        }
        c.stroke()
      }
      trace(channel, 60, white)
      trace(dial, 150, tones[dial]!)
    } else {
      c.save()
      c.translate(378, 107)
      const circle = (x: number, z: number, radius: number, color: string, filled = false) => {
        c.fillStyle = c.strokeStyle = color
        c.beginPath()
        c.arc(x * scale, z * scale, radius, 0, Math.PI * 2)
        if (filled) c.fill()
        else c.stroke()
      }
      circle(0, 0, 95, '#54788d')
      c.clip()
      circle(0, 0, 11, '#6d8392', true)
      if (!inside) {
        instruments.forEach((v, i) => {
          circle(v.x, v.z, ranges[i]! * scale, tones[i]!)
          circle(v.x, v.z, 7, tones[i]!, true)
        })
        if (!u.source) {
          c.strokeStyle = '#ffbd697f'
          c.lineWidth = 16 * scale
          const a = Math.PI / 2 - instruments.length * Math.PI * 2 / 3
          c.beginPath()
          c.arc(0, 0, 22 * scale, a - arcHalfWidth, a + arcHalfWidth)
          c.stroke()
        } else circle(u.source.x, u.source.z, 7, white, true)
      } else stations.forEach((v, i) => circle(v.x, v.z, 7, i < tuned ? tones[2]! : i === tuned ? tones[0]! : '#718997', true))
      c.translate(p.x * scale, p.z * scale)
      c.rotate(-heading)
      c.beginPath()
      c.moveTo(0, -13)
      c.lineTo(-8, 8)
      c.lineTo(8, 8)
      c.fillStyle = white
      c.fill()
      c.restore()
      c.textAlign = 'center'
      board.line(inside ? 'VAULT' : 'NORTH ↑', 618, 75, 35, '#a3c6d5')
      board.line(u.choice ? 'Logged' : inside ? 'Panel ' + Math.min(tuned + 1, 3) : u.source ? 'Fix' : 'Arc ' + (instruments.length + 1), 618, 140, 50, tones[0]!)
    }
    c.restore()
  })
}
