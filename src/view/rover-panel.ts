import { SRGBColorSpace, type WebGLRenderer } from 'three'
import type { Rover } from '../sim/rover.ts'
import { LocalFrame } from '../sim/surface-nav.ts'
import { Board } from '../ui/board.ts'
import { distance } from '../ui/dom.ts'
import { develops } from './paint.ts'

const cyan = '#76e3ff', white = '#edfbff', amber = '#ffaf58', mint = '#85ffc5', muted = '#96afc5'
const tau = 2 * Math.PI
const degrees = (a: number) => String(Math.round(a) % 360).padStart(3, '0') + '°'

/** One backlit instrument panel behind the steering wheel. Refresh the glass at 10 Hz. */
export function roverPanel(renderer: WebGLRenderer) {
  const panel = new Board(renderer, 1280, 248, 1.28)
  const { mesh, ink: c } = panel
  mesh.position.set(0, 0.438, -0.886)
  mesh.rotation.x = -0.44
  mesh.material.map!.colorSpace = SRGBColorSpace
  mesh.material.onBeforeCompile = develops
  mesh.material.transparent = false
  mesh.material.depthTest = mesh.material.depthWrite = true
  let elapsed = 1

  function text(s: string, x: number, y: number, size: number, color = white, room = 260) {
    c.font = '600 ' + size + 'px system-ui, sans-serif'
    c.fillStyle = color
    c.fillText(s, x, y, room)
  }
  function box(x: number, y: number, w: number, h: number, color: string, r = 4) {
    c.fillStyle = color
    c.beginPath()
    c.roundRect(x, y, w, h, r)
    c.fill()
  }
  function arc(x: number, y: number, r: number, from: number, to: number, color: string, width: number) {
    c.beginPath()
    c.arc(x, y, r, from, to)
    c.strokeStyle = color
    c.lineWidth = width
    c.stroke()
  }
  function update(rover: Rover, dt: number) {
    const { ground, wheels, charge, speed, lights } = rover
    mesh.visible = !!ground.walker?.vehicle && !rover.chase
    if (!mesh.visible) { elapsed = 1; return }
    elapsed += dt
    if (elapsed < 0.1) return
    elapsed = 0
    const frame = new LocalFrame(rover.up, ground.host.body.radius)
    const target = ground.walker?.log.target
    const point = target?.local ?? ground.local, name = target?.name ?? 'Asteria'
    const range = frame.range(point), bearing = Math.round(frame.bearing(point)), heading = Math.round(frame.bearing(rover.forward))
    const turn = bearing - heading, label = range < 0.001 ? 'Here' : distance(range)
    const velocity = (speed * 3.6).toFixed(1), battery = Math.ceil(charge * 100), tilt = Math.round(rover.tilt)
    const mode = !charge ? 'EMPTY' : !rover.contacts ? 'AIR' : rover.braking ? 'BRAKE'
      : speed < 0.08 ? 'PARK' : rover.velocity.dot(rover.forward) < 0 ? 'REV' : 'DRIVE'
    const touches = wheels.reduce((mask, w, i) => mask | Number(w.contact) << i, 0)
    panel.write([name, label, turn, heading, velocity, battery, tilt, mode, touches, lights].join('|'), () => {
      c.textBaseline = 'middle'
      c.textAlign = 'center'
      box(0, 0, 1280, 248, '#05111e', 0)
      for (const x of [0, 918]) box(x, 0, 362, 248, '#0f2539', 18)
      const scale = Math.min(1, speed * 3.6 / 72)
      arc(117, 129, 94, 0.39 * tau, 1.11 * tau, '#325168', 11)
      arc(117, 129, 94, 0.39 * tau, (0.39 + 0.72 * scale) * tau, cyan, 11)
      for (let i = 0; i <= 12; i++) {
        c.save()
        c.translate(117, 129)
        c.rotate((0.39 + i * 0.06) * tau)
        box(77, -1.5, 6, 3, i > 10 ? amber : muted)
        c.restore()
      }
      text(velocity, 117, 123, 58, white, 147)
      text('km/h', 117, 167, 23, cyan)
      text(mode, 117, 216, 26, mode === 'DRIVE' || mode === 'PARK' ? mint : amber)
      text('POWER', 286, 45, 21, muted)
      text(battery + '%', 286, 84, 36, battery <= 15 ? amber : white, 114)
      for (let i = 0; i < 10; i++) box(233 + i * 11, 112, 8, 24, i >= battery / 10 ? '#325168' : battery <= 15 ? amber : mint, 2)
      box(227, 166, 119, 49, lights && charge ? '#17516b' : '#20394e')
      text('LIGHTS', 286, 190, 22, lights && charge ? cyan : muted)
      // The centre repeater follows the selected chart marker relative to the nose, even when looking aside.
      const color = target ? amber : cyan
      text(name, 640, 32, 30, color, 172)
      text(label + '  ·  ' + degrees(bearing), 660, 72, 25, white, 175)
      arc(541, 72, 25, 0, tau, '#376078', 3)
      c.save()
      c.translate(541, 72)
      c.scale(0.65, 0.65)
      c.rotate(turn * tau / 360)
      c.fillStyle = color
      c.beginPath()
      if (range < 0.001) c.arc(0, 0, 10, 0, tau)
      else { c.moveTo(0, -30); c.lineTo(22, 20); c.lineTo(0, 12); c.lineTo(-22, 20) }
      c.fill()
      c.restore()
      for (const x of [395, 885]) for (let i = 0; i < 9; i++) box(x - 15, 41 + i * 20, 30, 5, i === 4 ? amber : '#355065')
      text('CONTACT', 1014, 33, 22, muted)
      box(987, 66, 54, 117, '#3a5870', 13)
      box(997, 78, 34, 31, '#0c2032')
      box(1002, 128, 24, 40, '#1e3549')
      wheels.forEach((w, i) => box(w.x < 0 ? 952 : 1047, 57 + 47 * Math.floor(i / 2), 28, 38, w.contact ? mint : amber))
      text(rover.contacts + ' / 6', 1014, 216, 26, rover.contacts < 6 ? amber : mint)
      box(1103, 24, 2, 200, '#365068')
      text('TILT', 1191, 41, 22, muted)
      text(tilt + '°', 1191, 87, 47, tilt > 24 ? amber : white)
      text('HEADING', 1191, 154, 22, muted)
      text(degrees(heading), 1191, 198, 36, cyan)
    })
  }
  return { mesh, update }
}
