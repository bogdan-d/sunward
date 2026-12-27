import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import type { App } from '../app.ts'
import { body } from '../data/bodies.ts'
import { h } from './dom.ts'

const [WIDTH, HEIGHT, MARGIN] = [760, 630, 40]
/** Width of the board, metres. */
const WIDE = 0.18

/** What someone with a headset can read, as they cannot see the page: where they are, how it runs and what their hands do. */
export function sign(app: App) {
  const { headset, renderer } = app.stage
  const canvas = h('canvas', { width: WIDTH, height: HEIGHT }), ink = canvas.getContext('2d')!
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  const board = new Mesh(new PlaneGeometry(WIDE, (WIDE * HEIGHT) / WIDTH), new MeshBasicMaterial({ map, transparent: true, depthTest: false, depthWrite: false }))
  // beside the world in focus, as in a museum, and always a little closer; whatever is in the way does not hide it
  board.position.setFromSphericalCoords(0.55, 1.75, Math.PI - 0.55)
  board.lookAt(0, 0, 0)
  board.renderOrder = 100
  headset.seat.home.add(board)

  let shown = ''
  const write = (name: string, pace: string[], hints: string[]) => {
    const text = [name, ...pace, ...hints].join('\n')
    if (text === shown) return
    shown = text
    ink.clearRect(0, 0, WIDTH, HEIGHT)
    ink.fillStyle = 'rgb(0 0 0 / 0.72)'
    ink.beginPath()
    ink.roundRect(0, 0, WIDTH, HEIGHT, MARGIN)
    ink.fill()
    let y = 24
    const line = (t: string, size: number, color: string) => {
      ink.font = `${size}px 'Ysabeau Office Variable', sans-serif`
      ink.fillStyle = color
      ink.fillText(t, MARGIN, (y += size * 1.15), WIDTH - 2 * MARGIN)
    }
    line(name, 96, '#f5f2ee')
    for (const t of pace) line(t, 60, '#ffb56b')
    y += 20
    for (const t of hints) line(t, 60, '#c9c4bd')
    map.needsUpdate = true
    renderer.initTexture(map)
  }

  return {
    tick() {
      const { last } = headset.pace
      const sticks = [...renderer.xr.getSession()!.inputSources].some((s) => !s.profiles.some((p) => p.includes('hand')))
      write(
        app.wide ? 'The solar system' : body(app.focus).name,
        last ? [`${Math.round(last.rate)} frames a second`, `at ${Math.round(last.quality * 100)}% resolution`] : ['', ''],
        sticks ? ['Stick sideways: next planet', 'Stick up, down: size', 'Trigger: next moon or world', 'Grip: the whole system'] : ['Pinch: next moon or world'],
      )
    },
  }
}
