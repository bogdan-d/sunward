import type { Vector3 } from 'three'
import type { App } from '../app.ts'
import { AXES, type Burn, type BurnPlan } from '../sim/burn.ts'
import { distance, duration, h } from './dom.ts'
import './burn.css'

const ice = '#78defd', ember = '#ffc282', muted = '#a0b7ce', light = '#f3f8fc'
export const burnStatus = (burn: Burn) => burn.delay > 0 ? 'Ignition in ' + duration(burn.delay)
  : 'Burn · ' + (burn.remaining.length() * 1000).toFixed(1) + ' m/s left'

export function burnInfo(p: BurnPlan) {
  if (p.blocked) return ['Contact before ignition', 'Choose an earlier time']
  const height = p.near < 0 ? 'Below surface' : distance(p.near)
  return ['Periapsis   ' + height, 'Apoapsis   ' + (isFinite(p.far) ? distance(p.far) : 'Escape'),
    'Δv   ' + (p.delta.length() * 1000).toFixed(1) + ' m/s', p.short ? 'Insufficient fuel' : 'Burn   ' + duration(p.duration)]
}

/** Shared cockpit and desktop plot. The tilted view reveals changes out of the original plane. */
export function plot(c: CanvasRenderingContext2D, p: BurnPlan) {
  c.save()
  c.beginPath()
  c.rect(0, 0, 800, 900)
  c.clip()
  c.fillStyle = '#06101e'
  c.fillRect(0, 0, 800, 900)
  const normal = p.x.clone().cross(p.y)
  const proposed = p.blocked ? [] : p.after
  const extent = Math.max(...[...p.before, ...proposed].map(v => v.length()), p.radius * 1.18)
  const scale = 317 / extent, size = Math.max(5, p.radius * scale)
  const x = (v: Vector3) => 400 + v.dot(p.x) * scale
  const y = (v: Vector3) => 379 - (0.945 * v.dot(p.y) + 0.327 * v.dot(normal)) * scale
  const line = (s: string, a: number, b: number, px: number, color: string) => {
    c.font = '500 ' + px + 'px "Ysabeau Office Variable", sans-serif'
    c.fillStyle = color
    c.fillText(s, a, b, 724)
  }
  c.textBaseline = 'middle'
  c.textAlign = 'left'
  line(p.host.body.name + (p.model === 'Relativistic' ? '   /   Newtonian estimate' : '   /   Orbit preview'), 33, 42, 34, light)
  c.textAlign = 'right'
  line('Time held', 765, 42, 29, muted)
  c.strokeStyle = '#192f43'
  c.lineWidth = 2
  for (let i = 1; i < 6; i++) {
    c.beginPath()
    c.ellipse(400, 379, i * 65, i * 61.4, 0, 0, Math.PI * 2)
    c.stroke()
  }
  const halo = c.createRadialGradient(400, 379, size, 400, 379, size * 1.37)
  halo.addColorStop(0, '#68c7ff55')
  halo.addColorStop(1, '#68c7ff00')
  c.fillStyle = halo
  c.fillRect(0, 76, 800, 612)
  const body = c.createLinearGradient(400 - size, 379 - size, 400 + size, 379 + size)
  body.addColorStop(0, '#8ccbea')
  body.addColorStop(0.35, '#20537a')
  body.addColorStop(0.68, '#0f253e')
  body.addColorStop(1, '#061226')
  c.fillStyle = body
  c.beginPath()
  c.arc(400, 379, size, 0, Math.PI * 2)
  c.fill()
  const path = (points: Vector3[], color: string, width: number) => {
    c.strokeStyle = color
    c.lineWidth = width
    c.beginPath()
    for (const v of points) c.lineTo(x(v), y(v))
    c.stroke()
  }
  c.setLineDash([12, 9])
  path(p.before, ice, 4)
  c.setLineDash([])
  if (!p.blocked && p.delta.lengthSq()) path(proposed, p.impact ? '#ff866e' : ember, 5)
  c.fillStyle = ice
  c.beginPath()
  c.arc(x(p.here), y(p.here), 10, 0, Math.PI * 2)
  c.fill()
  if (!p.blocked) {
    c.save()
    c.translate(x(p.node), y(p.node))
    c.rotate(Math.PI / 4)
    c.strokeStyle = ember
    c.lineWidth = 5
    c.strokeRect(-14, -14, 28, 28)
    c.restore()
  }
  c.textAlign = 'left'
  line('●  Current', 39, 731, 31, ice)
  line('◇  Planned', 235, 731, 31, ember)
  c.textAlign = 'right'
  const limit = isFinite(p.budget) ? 'Δv left   ' + (p.budget * 1000).toFixed(0) + ' m/s' : 'Two-body estimate'
  line(p.blocked || p.impact ? 'Contact predicted' : limit, 764, 731, 30, p.blocked || p.impact || p.short ? '#ff9374' : muted)
  c.textAlign = 'left'
  burnInfo(p).forEach((value, i) => line(value, 38 + (i % 2) * 377, 797 + Math.floor(i / 2) * 53, 32, light))
  c.restore()
}

export function burnEditor(app: App) {
  const canvas = h('canvas', { width: 800, height: 900, attr: { 'aria-label': 'Current orbit and proposed trajectory' } })
  const button = (text: string, click: () => void, label = text) => h('button', { on: { click }, attr: { 'aria-label': label } }, text)
  const step = button('Step', () => app.ship?.planning?.cycle())
  const apply = button('Schedule burn', () => app.ship?.finishBurn(true))
  const cancel = button('Cancel', () => app.ship?.finishBurn(false))
  const circular = button('Circularize', () => app.ship?.planning?.circularize())
  const fields = AXES.map(axis => {
    const adjust = (sign: number) => {
      const plan = app.ship?.planning
      if (plan) plan.set(axis, plan.values[axis] + sign * plan.step)
    }
    const input = h('input', { type: 'number', step: 'any', attr: { 'aria-label': axis } })
    input.oninput = () => app.ship?.planning?.set(axis, input.valueAsNumber)
    input.onblur = () => { if (app.ship?.planning) input.value = String(+app.ship.planning.values[axis].toFixed(3)) }
    const row = h('div', {}, h('span', {}, axis, h('small', {}, axis === 'Delay' ? 's' : 'm/s')),
      button('−', () => adjust(-1), 'Decrease ' + axis), input, button('+', () => adjust(1), 'Increase ' + axis))
    return { row, input, axis }
  })
  const element = h('section', { class: 'burn-editor', hidden: true, attr: { 'aria-label': 'Plan a burn' } },
    h('div', {}, canvas, h('aside', {},
      h('header', {}, h('h2', {}, 'Plan a burn'), cancel),
      h('p', {}, 'Prograde adds speed along the orbit. Radial pushes out. Normal tilts the orbit. Negative values reverse the direction.'),
      ...fields.map(f => f.row), h('footer', {}, step, circular),
      h('p', {}, 'The preview applies Δv at once. In flight, thrust takes time and other worlds pull on the ship.'),
      apply)))
  let current: BurnPlan | undefined, revision = -1
  function tick() {
    const plan = app.ship?.planning
    if (element.hidden === !!plan) element.hidden = !plan
    if (!plan || (current === plan && revision === plan.revision)) return
    current = plan
    revision = plan.revision
    for (const { axis, input } of fields) if (input !== document.activeElement) input.value = String(+plan.values[axis].toFixed(3))
    step.textContent = 'Step   ' + plan.step
    apply.disabled = !plan.ready
    circular.disabled = plan.blocked
    canvas.setAttribute('aria-label', burnInfo(plan).join('. '))
    plot(canvas.getContext('2d')!, plan)
  }
  return { element, tick }
}
