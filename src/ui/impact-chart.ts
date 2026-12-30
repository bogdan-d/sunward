import type { Body } from '../data/bodies.ts'
import { colorOf } from '../data/looks.ts'
import { templateOf } from '../sim/experiment.ts'
import { impactAngle, type PlannedImpact } from '../sim/impact-plan.ts'
import { distance, duration, number } from './dom.ts'

export const AIM_POINTS = [
  ['Head-on', 0], ['Oblique', Math.SQRT1_2], ['Graze', Math.sin(75 * Math.PI / 180)], ['Near miss', 1.12],
] as const

export function predictionText(shot: PlannedImpact) {
  const approach = shot.gap ? distance(shot.gap) + ' clear' : number(Math.abs(impactAngle(shot.offset, shot.contact))) + '° from head‑on'
  return shot.outcome + ' in ≈ ' + duration(shot.seconds) + ' · ' + approach
}

/** A local diagram shared by the experiment sheet and wrist display. Dots
 * represent equal time intervals, so their spacing shows the acceleration. */
export function impactChart(ink: CanvasRenderingContext2D, width: number, height: number, target: Body, object: Body, shot: PlannedImpact) {
  ink.save()
  const { path } = shot
  const to = path[0]!, from = path.at(-1)!
  const r = object.radius, R = target.radius
  const left = Math.min(-R, from.x - r), right = Math.max(R, to.x + r)
  const bottom = Math.min(-R, from.y - r, to.y - r), top = Math.max(R, from.y + r, to.y + r)
  const k = .85 * Math.min(width / (right - left), height / (top - bottom))
  ink.translate((width - (right + left) * k) / 2, (height + (top + bottom) * k) / 2)
  ink.scale(k, -k)
  const px = width / k / 325
  const circle = (x: number, y: number, radius: number) => {
    ink.beginPath()
    ink.arc(x, y, radius, 0, Math.PI * 2)
  }
  function globe(b: Body, x: number, y: number) {
    const radius = Math.max(2 * px, b.radius)
    const light = ink.createRadialGradient(x - radius * .55, y + radius * .32, 0, x, y, radius)
    light.addColorStop(0, '#fff')
    light.addColorStop(.28, colorOf(templateOf(b)))
    light.addColorStop(1, '#080913')
    ink.fillStyle = light
    circle(x, y, radius)
    ink.fill()
    ink.strokeStyle = colorOf(templateOf(b))
    ink.lineWidth = .7 * px
    ink.stroke()
  }
  const tone = shot.gap ? '#8ce2f8' : '#ffc287'
  globe(target, 0, 0)
  ink.lineWidth = px
  ink.strokeStyle = '#ffffff6b'
  ink.setLineDash([3 * px, 4 * px])
  ink.beginPath()
  ink.moveTo(left, 0)
  ink.lineTo(right, 0)
  ink.moveTo(0, 0)
  ink.lineTo(to.x, to.y)
  ink.lineTo(to.x - .58 * shot.contact, to.y)
  ink.stroke()
  ink.setLineDash([])
  ink.strokeStyle = tone
  ink.fillStyle = tone
  ink.globalAlpha = .32
  circle(from.x, from.y, Math.max(r, 2 * px))
  ink.stroke()
  ink.globalAlpha = 1
  for (let i = 0; i < path.length; i += 2) {
    const p = path[i]!
    circle(p.x, p.y, 1.15 * px)
    ink.fill()
  }
  globe(object, to.x, to.y)
  const x = to.x * R / to.length(), y = to.y * R / to.length()
  if (shot.gap) {
    ink.strokeStyle = tone
    ink.lineWidth = 2 * px
    ink.beginPath()
    ink.moveTo(x, y)
    ink.lineTo(to.x, to.y - Math.sign(to.y) * r)
    ink.stroke()
  } else {
    ink.fillStyle = tone
    circle(x, y, 3 * px)
    ink.fill()
    ink.strokeStyle = tone
    circle(x, y, 6 * px)
    ink.stroke()
  }
  ink.restore()
}
