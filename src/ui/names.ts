import { MathUtils } from 'three'
import type { App } from '../app.ts'
import type { BodyId } from '../data/bodies.ts'
import { colorOf, LOOKS } from '../data/looks.ts'
import type { Drawn } from '../view/stage.ts'
import { h } from './dom.ts'

const RANK = { star: 5, planet: 4, dwarf: 2, comet: 2, moon: 1.5, asteroid: 1, craft: 1, guest: 6 } as const

type Box = [left: number, top: number, right: number, bottom: number]

/** Where the interface covers the picture, measured a few times a second. */
const panels = (() => {
  let boxes: Box[] = [], due = 0
  return () => {
    if (performance.now() > due) {
      due = performance.now() + 250
      boxes = [...document.querySelectorAll('.list, .home, .worlds input, .label > *, .time, .scale, .menu > button, .aim .note, .banner, .timeline, .roam > *')].filter((el) => el.checkVisibility({ visibilityProperty: true })).map((el) => {
        const r = el.getBoundingClientRect()
        return [r.left - 6, r.top, r.right + 6, r.bottom] as Box
      }).filter((b) => b[2] - b[0] > 12)
    }
    return [...boxes]
  }
})()

/** Names that float beside the worlds, and constellations' names behind them. */
export function names(app: App) {
  // decoration for the eye: the list of worlds offers the same to a screen reader
  const element = h('div', { class: 'names', attr: { 'aria-hidden': 'true' } })
  const { stage } = app
  const tags = stage.drawn.map((d) => {
    const tag = h('span', { class: `name ${d.body.kind}`, style: `--tone:${colorOf(d.body.id)}` }, d.body.name)
    element.append(tag)
    // while Saturn is small, its name starts beyond the rings
    const girth = LOOKS[d.body.id]?.rings?.ice === 1 ? 2.2 : 1
    return { d, tag, girth, width: 0, on: false, box: [0, 0, 0, 0] as Box }
  })
  let skyTags: { tag: HTMLElement; dir: [number, number, number]; figure: boolean; width: number }[] = []
  let pointing = true
  /** the world being pointed at, whose name shows even when names are off */
  const hovered = () => (pointing ? stage.hovered : null)

  /** Should this body be named at all in the current view? */
  function wanted(d: Drawn, focus: BodyId): boolean {
    if (d.body.id === stage.concealed && d.body.id !== hovered()) return false
    if (!d.visible || d.x < -60 || d.x > stage.width + 60 || d.y < -20 || d.y > stage.height + 20) return false
    if (d.body.id === app.telescope?.from) return false
    if (app.roaming && d.pixels > Math.min(stage.width, stage.height) * 0.4) return false
    // Keep the name off a close-up and out of the glow of a comet or disk.
    if (d.body.id === focus && !app.wide) {
      if (d.pixels > 34 || (app.world.glows(focus) && stage.rig.distance < 60)) return false
      if (focus === app.world.sandbox?.holeId && app.world.sandbox?.tide?.visible) return false
    }
    if (d.body.id === hovered()) return true
    if (stage.gathering && d.body.kind !== 'planet') return false
    if (d.body.kind === 'star') return d.pixels < 8
    if (!d.body.parent) return true
    const parent = stage.get(d.body.parent)
    return stage.isOpen(d.body.parent) && Math.hypot(d.x - parent.x, d.y - parent.y) > parent.pixels + 16
  }

  return {
    element,
    /** the world whose name is at a point on screen */
    at(x: number, y: number): BodyId | null {
      return element.hidden ? null : tags.find(({ on, box }) => on && x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3])?.d.body.id ?? null
    },
    show(on: boolean) {
      pointing = on
    },
    tick() {
      const at = hovered(), shown = stage.show.names && pointing
      element.hidden = !!stage.panorama || (!shown && !at)
      if (element.hidden) return
      // keep clear of the panels
      const taken: Box[] = panels()
      if (stage.gathering) for (const d of stage.drawn) {
        if (!d.visible || (d.body.kind !== 'planet' && d.body.id !== 'sun')) continue
        const r = Math.max(2, d.pixels)
        taken.push([d.x - r, d.y - r, d.x + r, d.y + r])
      }
      const focus = stage.rig.roam?.nearest ?? app.focus
      const systemOf = (id: BodyId) => app.world.get(id).body.parent ?? id
      const order = tags
        .map((t) => ({ ...t, t, rank: (t.d.body.id === at ? 100 : 0) + RANK[t.d.body.kind] + Math.min(t.d.pixels, 40) / 40 + (systemOf(t.d.body.id) === systemOf(focus) ? 1 : 0) + (t.on ? 0.4 : 0) }))
        .sort((a, b) => b.rank - a.rank)
      for (const { t, d, tag } of order) {
        let on = (shown || d.body.id === at) && wanted(d, focus)
        if (on) {
          if (tag.textContent !== d.body.name) {
            tag.textContent = d.body.name
            t.width = 0
          }
          t.width ||= tag.offsetWidth
          const r = MathUtils.clamp(d.pixels, Math.min(d.pixels * t.girth, 50), 400)
          const dx = r * 0.74 + 9, dy = -r * 0.68 - 10
          const shifts = stage.gathering ? [0, -14, 14, -25, 25, -36, 36] : [0]
          const sides = stage.gathering ? [dx, -dx - t.width] : [dx]
          on = false
          place: for (const shift of shifts) for (const left of sides) {
            const x = d.x + left, y = d.y + dy + shift
            const box: Box = [x - 4, y - 1, x + t.width + 4, y + 19]
            if (x <= 2 || x + t.width >= stage.width - 2 || y <= 0 || y + 19 >= stage.height || taken.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1])) continue
            on = true
            taken.push(box)
            t.box = box
            tag.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
            break place
          }
        }
        if (on !== t.on) {
          t.on = on
          tag.toggleAttribute('data-on', on)
        }
        tag.toggleAttribute('data-hover', on && d.body.id === at)
      }
      this.sky(taken)
    },
    /** Names of constellations and bright stars: hidden behind worlds, as the stars themselves are, and clear of everything else. */
    sky(taken: Box[]) {
      const on = pointing && stage.show.names && stage.show.constellations && !stage.sky.away
      if (on && !skyTags.length)
        skyTags = [...stage.sky.data.names.map((n) => [n, 'figure'] as const), ...stage.sky.data.stars.slice(0, 40).map((n) => [n, 'star'] as const)].map(([[name, x, y, z], kind]) => {
          const tag = h('span', { class: `sky ${kind}` }, name)
          element.append(tag)
          return { tag, dir: [x, y, z], figure: kind === 'figure', width: 0 }
        })
      const e = stage.rig.camera.matrixWorldInverse.elements, p = stage.rig.camera.projectionMatrix.elements
      const discs = on ? stage.drawn.filter((d) => d.visible && d.pixels > 6) : []
      for (const s of skyTags) {
        const [x, y, z] = s.dir
        const depth = -(e[2]! * x + e[6]! * y + e[10]! * z)
        let visible = on && depth > 0.15
        if (visible) {
          const sx = stage.width * (0.5 + 0.5 * (((e[0]! * x + e[4]! * y + e[8]! * z) * p[0]!) / depth - p[8]!))
          const sy = stage.height * (0.5 - 0.5 * (((e[1]! * x + e[5]! * y + e[9]! * z) * p[5]!) / depth - p[9]!))
          s.width ||= s.tag.offsetWidth
          const [left, top] = s.figure ? [sx - s.width / 2, sy - 10] : [sx + 7, sy + 4]
          const [right, bottom] = [left + s.width, top + 20]
          visible = !taken.some((o) => left < o[2] && right > o[0] && top < o[3] && bottom > o[1])
            && !discs.some((d) => Math.hypot(d.x - Math.min(Math.max(d.x, left), right), d.y - Math.min(Math.max(d.y, top), bottom)) < d.pixels)
          if (visible) taken.push([left, top, right, bottom])
          if (visible) s.tag.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`
        }
        s.tag.toggleAttribute('data-on', visible)
      }
    },
  }
}
