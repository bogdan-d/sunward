import type { App } from '../app.ts'
import { h, mark } from './dom.ts'

/** From a tabletop model, where every world can be seen, to the real, mostly empty thing. */
export function scale(app: App) {
  const slider = h('input', { type: 'range', min: '0', max: '1', step: '0.001', value: '0', attr: { 'aria-label': 'Scale, from model to real proportions' } })
  slider.oninput = () => app.setRealism(slider.valueAsNumber)
  const end = (name: string, to: number) => h('button', { on: { click: () => app.morphTo(to) } }, name)
  const [model, real] = [end('Model', 0), end('Real', 1)]
  const element = h('section', { class: 'scale', title: 'Sizes and distances: enlarged to be visible, or in true proportion', attr: { 'aria-label': 'Scale' } }, model, slider, real)
  let last = -1
  return {
    element,
    tick() {
      element.inert = !!app.telescope // a telescope only makes sense at true scale
      const x = app.stage.scale.realism
      if (x === last) return
      last = x
      slider.valueAsNumber = x
      element.style.setProperty('--at', String(x))
      mark(model, x < 0.02)
      mark(real, x > 0.98)
    },
  }
}
