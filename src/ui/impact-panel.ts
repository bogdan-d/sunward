import type { App } from '../app.ts'
import type { Body } from '../data/bodies.ts'
import { planetOrRock } from '../sim/experiment.ts'
import { escapeSpeed, impactAngle, planImpact, type previousImpact } from '../sim/impact-plan.ts'
import { EMBER, INK, SOFT, type Board } from './board.ts'
import { number } from './dom.ts'
import { AIM_POINTS, impactChart, predictionText } from './impact-chart.ts'

/** Prepare one local encounter on the wrist. Recompute the orbit only when
 * a setting changes, never on a headset frame. */
export function impactPanel(app: App, object: Body, back: () => void, launched: () => void, retry?: ReturnType<typeof previousImpact>) {
  const targets = retry ? [retry.target] : app.world.states.filter(s => s.exists && planetOrRock(s.body)).map(s => s.body)
  let target = targets.find(b => b.id === app.focus) ?? targets.find(b => b.id === 'earth') ?? targets[0]!
  let speed = retry?.plan.speed ?? 1.35 * escapeSpeed(target, object)
  let offset = retry?.plan.offset ?? 0
  let shot = planImpact(target, object, speed, offset, app.throwDirection)
  const contact = () => target.radius + object.radius
  const set = (km: number, kms = speed) => {
    speed = Math.min(1000, Math.max(.001, +kms.toPrecision(5)))
    offset = Math.max(-3 * contact(), Math.min(3 * contact(), km))
    shot = planImpact(target, object, speed, offset, app.throwDirection)
  }
  const next = (step: number) => {
    target = targets[(targets.indexOf(target) + step + targets.length) % targets.length]!
    set(0, 1.35 * escapeSpeed(target, object))
  }
  const adjust = (sign: number) => [
    { text: sign > 0 ? 'Faster · 1 km/s' : 'Slower · 1 km/s', press: () => set(offset, speed + sign) },
    { text: sign > 0 ? 'Double speed' : 'Halve speed', press: () => set(offset, speed * 2 ** sign) },
    { text: sign > 0 ? '+ 5°' : '− 5°', press: () => {
      const angle = Math.min(89, Math.max(-89, impactAngle(offset, contact()) + sign * 5))
      set(Math.sin(angle * Math.PI / 180) * contact())
    } },
    { text: sign > 0 ? '+ 1% offset' : '− 1% offset', press: () => set(offset + sign * contact() / 100) },
  ]
  const preset = (i: number) => {
    const [text, factor] = AIM_POINTS[i]!
    return { text, press: () => set(factor * contact()) }
  }
  const empty = Array<null>(6).fill(null)
  return {
    active: () => retry ? !!app.history && !app.aiming : app.draft === object,
    key: () => [object.name, target.id, speed, offset].join(),
    left: () => [...empty, retry ? null : { text: '‹ Previous target', press: () => next(-1) },
      preset(0), preset(2), ...adjust(-1), { text: '‹ Back', press: back }],
    right: () => [...empty, retry ? null : { text: 'Next target ›', press: () => next(1) },
      preset(1), preset(3), ...adjust(1), shot ? { text: retry ? 'Launch new run' : 'Launch', on: true, press: () => {
        if (shot && app.launchImpact(object, shot, retry)) launched()
      } } : null],
    draw(board: Board) {
      const { ink } = board
      board.line(object.name + ' → ' + target.name, 56, 144, 40, EMBER)
      if (shot) {
        ink.save()
        ink.translate(40, 185)
        impactChart(ink, 450, 265, target, object, shot)
        ink.restore()
      }
      board.line(number(speed) + ' km/s', 522, 218, 40, INK)
      board.line('Offset ' + number(offset) + ' km', 522, 282, 38, INK)
      board.line('Escape ' + number(escapeSpeed(target, object)) + ' km/s', 522, 346, 36, SOFT)
      board.line(shot ? 'Estimate · ' + predictionText(shot) : 'Increase speed or reduce the angle.', 56, 484, 36, INK, 874)
    },
  }
}
