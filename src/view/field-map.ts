import { Vector3, type WebGLRenderer } from 'three'
import { datum } from '../sim/elevation.ts'
import type { SurfaceMap } from '../sim/surface-nav.ts'
import type { Walker } from '../sim/walker.ts'
import { Board } from '../ui/board.ts'
import { distance, h } from '../ui/dom.ts'
import type { Landscape } from './landscape.ts'

const size = 800, footer = 190, width = 0.79, centre = size / 2
const cyan = '#77e6ff', amber = '#ffb55d', mint = '#85ffc5', white = '#f2fbff', navy = '#041423'
const normal = new Vector3()
const coordinate = (n: number, labels: string) => Math.abs(n * 180 / Math.PI).toFixed(5) + '° ' + labels[n < 0 ? 1 : 0]

/** The same north-up chart is a canvas on screen and a physical board in VR. */
export class FieldMap {
  readonly board: Board
  private readonly relief = h('canvas')
  private current?: SurfaceMap
  private span = 0
  private contour = 0

  constructor(renderer: WebGLRenderer) {
    this.board = new Board(renderer, size, size + footer, width)
    this.board.mesh.position.z = -0.94
    this.board.mesh.visible = false
  }

  get canvas() { return this.board.ink.canvas }

  hit(from: Vector3, ray: Vector3) {
    if (!this.board.mesh.visible || ray.z >= 0) return null
    const range = (this.board.mesh.position.z - from.z) / ray.z
    const u = 0.5 + (from.x + range * ray.x) / width
    const v = (size + footer) / (2 * size) - (from.y + range * ray.y) / width
    return range > 0 && u >= 0 && u <= 1 && v >= 0 && v <= 1 ? { u, v, range } : null
  }

  update(walker: Walker | null | undefined, vr: boolean, landscape: Landscape) {
    const map = walker?.map
    this.board.mesh.visible = !!map && vr
    if (map !== this.current || map && map.span !== this.span) {
      this.current = map
      this.span = map?.span ?? 0
      this.contour = 0
    }
    if (!map || !walker) return
    const { frame, span, log, cursor } = map
    if (!this.contour) {
      landscape.relief(walker.ground, frame.centre, span, data => {
        if (this.current !== map || map.span !== span) return
        this.contour = data.contour
        this.relief.width = this.relief.height = data.size
        this.relief.getContext('2d')!.putImageData(new ImageData(data.pixels, data.size), 0, 0)
      })
    }
    const key = [this.contour, span, log.revision, log.target?.name, log.target?.local.toArray(), cursor?.toArray(), frame.centre.toArray()]
    this.board.write(key.join('|'), ink => this.draw(ink, walker, map))
  }

  private draw(c: CanvasRenderingContext2D, walker: Walker, map: SurfaceMap) {
    const { span, log, frame, cursor } = map, { ground } = walker
    const { target } = log
    const point = cursor ?? target?.local ?? map.home
    const name = cursor ? 'New waypoint' : target?.name ?? ground.shipName
    const range = frame.range(point)
    const line = (x: number, y: number, x2: number, y2: number, color: string, thickness = 2) => {
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(x2, y2)
      c.strokeStyle = color
      c.lineWidth = thickness
      c.stroke()
    }
    const text = (value: string, x: number, y: number, room: number, color = white, font = 28, align: CanvasTextAlign = 'left') => {
      c.font = '550 ' + font + 'px system-ui, sans-serif'
      c.textBaseline = 'middle'
      c.textAlign = align
      c.fillStyle = color
      c.fillText(value, x, y, room)
    }
    c.fillStyle = navy
    c.fillRect(0, 0, size, size + footer)
    c.save()
    c.beginPath()
    c.rect(0, 0, size, size)
    c.clip()
    if (this.contour) c.drawImage(this.relief, 0, 0, size, size)
    for (let i = 1; i < 10; i++) {
      const x = i * size / 10
      line(0, x, size, x, '#d3efff30', 1)
      line(x, 0, x, size, '#d3efff30', 1)
    }
    c.shadowColor = '#00101f'
    c.shadowBlur = 6
    const labels: [number, number, number][] = []
    function marker(p: Vector3, title: string, color: string, icon: string, route: boolean) {
      const { u, v, outside } = map.locate(p)
      if (outside && !route && icon !== 'ship' && icon !== 'rover') return
      const x = u * size, y = v * size
      if (route || icon === 'ship') {
        c.setLineDash([11, 9])
        line(centre, centre, x, y, color, 3)
        c.setLineDash([])
      }
      c.save()
      c.translate(x, y)
      c.beginPath()
      if (outside) {
        c.rotate(Math.atan2(y - centre, x - centre))
        c.moveTo(14, 0)
        c.lineTo(-10, -13)
        c.lineTo(-10, 13)
      } else if (icon === 'ship') c.rect(-11, -11, 22, 22)
      else if (icon === 'rover') c.roundRect(-15, -10, 30, 20, 6)
      else if (icon === 'beacon') c.arc(0, 0, 12, 0, 2 * Math.PI)
      else { c.rotate(Math.PI / 4); c.rect(-10, -10, 20, 20) }
      c.closePath()
      c.fillStyle = color
      c.fill()
      c.strokeStyle = navy
      c.lineWidth = 3
      c.stroke()
      c.restore()
      c.font = '550 26px system-ui, sans-serif'
      const w = Math.min(290, c.measureText(title).width) + 26
      const left = Math.max(6, Math.min(size - w - 6, x - w / 2))
      const top = y > centre && y < size - 70 || y < 70 ? y + 22 : y - 64
      const ty = Math.abs(y - centre) < 70 && Math.abs(x - centre) < w / 2 + 20 ? centre + (icon === 'ship' ? -92 : 51) : top
      if (labels.some(([a, b, d]) => left < a + d && left + w > a && Math.abs(b - ty) < 44)) return
      labels.push([left, ty, w])
      c.fillStyle = '#03111fe8'
      c.beginPath()
      c.roundRect(left, ty, w, 42, 8)
      c.fill()
      text(title, left + w / 2, ty + 21, w - 20, color, 26, 'center')
    }
    if (cursor || target) marker(point, name, !cursor && target?.kind === 'rover' ? mint : amber, cursor ? 'waypoint' : target!.kind, true)
    marker(map.home, ground.shipName, cyan, 'ship', false)
    for (const mark of log.marks) if (mark !== target || cursor) marker(mark.local, mark.name, mark.kind === 'rover' ? mint : white, mark.kind, false)
    c.save()
    c.translate(centre, centre)
    c.rotate(frame.bearing(walker.forward) * Math.PI / 180)
    c.beginPath()
    c.moveTo(0, -23)
    c.lineTo(17, 18)
    c.lineTo(0, 12)
    c.lineTo(-17, 18)
    c.closePath()
    c.fillStyle = white
    c.strokeStyle = navy
    c.lineWidth = 4
    c.fill()
    c.stroke()
    c.restore()
    c.restore()
    c.fillStyle = '#0c2437'
    c.fillRect(0, size, size, 60)
    text('↑ N', 26, size + 30, 66, cyan, 29)
    line(116, size + 30, 316, size + 30, white, 4)
    for (const x of [116, 216, 316]) line(x, size + 22, x, size + 38, white, 4)
    text(distance(span / 4), 334, size + 30, 148)
    text(this.contour ? 'Contours  ' + this.contour + ' m' : 'Mapping terrain…', size - 24, size + 30, 280, white, 27, 'right')
    const elevation = Math.round(1000 * (ground.radius(point) - datum(ground.host.body, point)))
    const slope = Math.round(ground.slopeAt(point, normal, 0.00045))
    const lat = coordinate(Math.asin(point.y), 'NS'), lon = coordinate(Math.atan2(-point.z, point.x), 'EW')
    text(name, 26, size + 99, 386, cursor || target ? amber : white, 34)
    text(range < 0.001 ? 'Here' : distance(range) + '   ·   ' + Math.round(frame.bearing(point)) % 360 + '°', size - 26, size + 99, 344, white, 33, 'right')
    text(lat + '   ' + lon, 26, size + 152, 391, cyan, 28)
    text(elevation + ' m   ·   ' + slope + '° slope', size - 26, size + 152, 333, cyan, 28, 'right')
  }
}
