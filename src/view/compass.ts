import { Quaternion, Vector3 } from 'three'
import { LocalFrame } from '../sim/surface-nav.ts'
import type { Walker } from '../sim/walker.ts'
import type { Board } from '../ui/board.ts'
import { distance } from '../ui/dom.ts'

const cyan = '#82e3fd', amber = '#ffb46e', white = '#eefaff'
const points = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const heading = (deg: number) => String(Math.round(deg) % 360).padStart(3, '0') + '°'
const forward = new Vector3(), inverse = new Quaternion()

/** A head-relative heading tape. Each arrow turns through the full circle, including behind the observer. */
export function compass(board: Board, walker: Walker, head: Quaternion) {
  const { ground, up, log } = walker, { target } = log
  const frame = new LocalFrame(up, ground.host.body.radius)
  forward.set(0, 0, -1).applyQuaternion(head).applyQuaternion(walker.attitude)
    .applyQuaternion(inverse.copy(ground.host.spin).invert()).projectOnPlane(up)
  const bearing = Math.round(frame.bearing(forward.lengthSq() < 1e-4 ? walker.forward : forward)) % 360
  const to = (name: string, p: Vector3) => {
    const range = frame.range(p)
    return { name, angle: Math.round(frame.bearing(p)) - bearing, range: range < 0.001 ? 'Here' : distance(range) }
  }
  const home = to(ground.shipName, ground.local)
  const parked = ground.rover && !walker.vehicle ? to('Lynx', ground.rover.up) : undefined
  const mark = walker.expeditionGoal ?? (target?.kind === 'rover' ? undefined : target ?? walker.objective)
  const goal = mark && to(mark.name, mark.local)
  board.write([bearing, home.angle, home.range, parked?.angle, parked?.range, goal?.name, goal?.angle, goal?.range].join('|'), c => {
    const middle = board.width / 2
    c.fillStyle = 'rgba(2, 14, 24, 0.86)'
    c.beginPath()
    c.roundRect(0, 0, board.width, board.height, 18)
    c.fill()
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    for (let a = Math.ceil((bearing - 65) / 5) * 5; a <= bearing + 65; a += 5) {
      const x = middle + (a - bearing) * 8, degree = (a + 360) % 360
      if (Math.abs(x - middle) < 112) continue
      const major = degree % 15 === 0
      c.fillStyle = degree % 45 === 0 ? cyan : '#adc7d6'
      c.fillRect(x - 1, 55, 2, major ? 18 : 8)
      if (major && x >= 36 && x <= board.width - 36) {
        c.font = '600 27px system-ui, sans-serif'
        c.fillText(points[degree / 45] ?? degree + '°', x, 30)
      }
    }
    c.font = '600 41px system-ui, sans-serif'
    c.fillStyle = white
    c.fillText(points[Math.round(bearing / 45) % 8] + '  ' + heading(bearing), middle, 39)
    c.fillStyle = '#406173'
    c.fillRect(22, 82, board.width - 44, 2)
    c.fillStyle = cyan
    c.fillRect(middle - 70, 80, 140, 5)
    const gap = board.width / (1 + Number(!!parked) + Number(!!goal))
    function route({ name, angle, range }: typeof home, x: number, color: string) {
      c.save()
      c.translate(x, 123)
      c.fillStyle = color
      c.font = gap < 400 ? '550 32px system-ui, sans-serif' : '550 36px system-ui, sans-serif'
      const label = name + '  ·  ' + range
      const w = Math.min(436, gap - 76, c.measureText(label).width)
      c.fillText(label, 29, 0, w)
      c.translate(-w / 2 - 11, 0)
      c.rotate(angle * Math.PI / 180)
      c.beginPath()
      if (range === 'Here') c.arc(0, 0, 9, 0, Math.PI * 2)
      else {
        c.moveTo(0, -21)
        c.lineTo(17, 18)
        c.lineTo(0, 11)
        c.lineTo(-17, 18)
      }
      c.fill()
      c.restore()
    }
    route(home, gap / 2, cyan)
    if (parked) route(parked, gap * 1.5, '#85ffc5')
    if (goal) route(goal, board.width - gap / 2, amber)
  })
}
