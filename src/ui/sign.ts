import type { App } from '../app.ts'
import { body } from '../data/bodies.ts'
import { NOTES } from '../data/notes.ts'
import { Board, EMBER, INK, SOFT } from './board.ts'

const MARGIN = 40

/** What someone with a headset can read beside the world in view, as in a museum: what it is, or, before the whole system, what their hands do. */
export function sign(app: App) {
  const { headset, renderer } = app.stage
  const board = new Board(renderer, 800, 900, 0.4)
  board.mesh.position.setFromSphericalCoords(0.85, 1.72, Math.PI - 0.8)
  board.mesh.lookAt(0, 0, 0)
  headset.seat.home.add(board.mesh)

  return {
    tick() {
      const sticks = [...renderer.xr.getSession()!.inputSources].some((s) => !s.hand)
      const { moment } = app, note = NOTES[app.focus]
      const name = moment?.title ?? (app.wide ? 'The solar system' : body(app.focus).name)
      const text = moment ? [moment.text] : app.wide ? [] : [note.line, ...note.facts.slice(0, 3)]
      const hints = sticks
        ? ['Trigger: go to what you point at', 'Grip: turn everything around', 'Both grips: larger, smaller', 'Stick: next planet, or size', 'A or X: hide or show the menu', 'B or Y: the whole system']
        : ['Pinch: go to what you point at', 'Pinch and pull: turn everything around', 'Pull with both hands: larger, smaller']
      board.write([name, ...text, ...(text.length ? [] : hints)].join('\n'), () => {
        let y = board.paragraph(name, MARGIN, 30, 68, INK) + 14
        for (const [i, t] of text.entries()) y = board.paragraph(t, MARGIN, y, 38, i ? SOFT : INK) + 20
        if (!text.length) for (const t of hints) y = board.paragraph(t, MARGIN, y, 40, t.startsWith('Trigger') || t.startsWith('Pinch: ') ? EMBER : SOFT) + 14
        board.ground(board.width, y + MARGIN - 14)
      })
    },
  }
}
