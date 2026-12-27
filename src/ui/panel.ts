import { Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three'
import type { App } from '../app.ts'
import { BODIES, moonsOf, systemOf, type Body, type BodyId } from '../data/bodies.ts'
import { INSIDES } from '../data/insides.ts'
import { LOOKS } from '../data/looks.ts'
import { MOMENTS } from '../data/moments.ts'
import { GEARS, utToDate } from '../sim/clock.ts'
import { Board, EMBER, INK, SOFT } from './board.ts'
import { day } from './dom.ts'
import { CHOICES } from './throw.ts'
import { GROUPS } from './worlds.ts'

interface Button {
  x: number
  y: number
  w: number
  text: string
  /** something short in front of it */
  lead?: string
  hint?: string
  on?: boolean
  press: () => void
}

/** Pixels, 29 to a degree. Whatever can be pressed is two and a half degrees high, which a hand can hit. */
const WIDTH = 1000, ROW = 74, PAD = 34, FOOT = 2 * ROW + 24, HEIGHT = 15 * ROW + FOOT + 40
/** Metres. */
const WIDE = 0.52
const PAGES = ['Worlds', 'Moments', 'Throw', 'View'] as const

/** The menu of a headset: the page's list of worlds, its moments, its switches and its clock, on a panel to the left. */
export function panel(app: App) {
  const { headset, renderer } = app.stage, { clock } = app
  const board = new Board(renderer, WIDTH, HEIGHT, WIDE)
  board.mesh.position.setFromSphericalCoords(0.85, 1.72, Math.PI + 0.98)
  board.mesh.lookAt(0, 0, 0)
  headset.seat.home.add(board.mesh)
  // the date changes all the time, so it has a small board of its own
  const date = new Board(renderer, WIDTH, ROW, WIDE)
  date.mesh.position.set(0, (WIDE / WIDTH) * (FOOT - ROW / 2 - HEIGHT / 2), 0.001)
  date.mesh.renderOrder = 101
  const glow = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ transparent: true, opacity: 0.14, depthTest: false, depthWrite: false }))
  glow.renderOrder = 101
  board.mesh.add(date.mesh, glow)

  let page: (typeof PAGES)[number] = 'Worlds', open = '', here: BodyId | null | undefined, buttons: Button[] = [], ticks = 0

  const go = (b: Body, x: number, y: number, w: number): Button => ({ x, y, w, text: b.name, on: !app.wide && b.id === app.focus, press: () => void app.visit(b.id) })
  const exists = (b: Body) => app.world.get(b.id).exists

  function lay(): Button[] {
    const tab = (WIDTH - 2 * PAD) / PAGES.length
    const list: Button[] = PAGES.map((text, i) => ({ x: PAD + i * tab, y: 14, w: tab, text, on: text === page, press: () => {
      if (text !== 'Throw' && app.aiming) void app.aim(null)
      page = text
    } }))
    const top = 14 + ROW + 12, half = (WIDTH - 2 * PAD) / 2, left = PAD, right = PAD + half
    const column = (x: number, w: number, items: (Omit<Button, 'x' | 'y' | 'w'> | null)[]) => items.forEach((b, i) => b && list.push({ ...b, x, w, y: top + i * ROW }))
    if (page === 'Worlds') {
      const groups = GROUPS.map(({ name, members }) => ({ name, list: BODIES.filter(members).flatMap((b) => [b, ...moonsOf(b.id)]).filter(exists) })).filter((g) => g.list.length)
      // show what belongs to the world in view, until something else is asked for
      const now = app.wide ? null : app.focus
      if (now !== here) {
        here = now
        open = (now && (groups.find((g) => g.list.some((b) => b.id === now))?.name ?? systemOf(now))) || groups[0]!.name
      }
      const systems = BODIES.filter((b) => (b.kind === 'star' || b.kind === 'planet') && exists(b))
      column(left, half, [
        { text: 'Solar System', on: app.wide && !app.roaming, press: () => void app.overview() },
        ...systems.map((b) => go(b, 0, 0, 0)),
        ...groups.map(({ name }) => ({ text: name, on: open === name, press: () => (open = name) })),
      ])
      const inside = groups.find((g) => g.name === open)?.list ?? BODIES.filter((b) => b.parent === open && exists(b))
      column(right, half, inside.map((b) => go(b, 0, 0, 0)))
    } else if (page === 'Moments') {
      // through a telescope there is nothing to see with two eyes
      column(left, 2 * half, MOMENTS.filter((m) => !m.from).map((m) => ({ lead: m.when.slice(0, 4), text: m.title, on: app.moment === m, press: () => void app.relive(m) })))
    } else if (page === 'Throw') {
      column(left, 2 * half, CHOICES.map(([id, text, hint]) => ({ text, hint, on: app.aiming === id, press: () => void app.aim(id) })))
      if (app.aiming === 'blackhole' && app.world.get('sun').exists)
        list.push({ x: left, y: top + 10 * ROW, w: 2 * half, text: 'Tear apart the Sun', press: () => app.disruptSun() })
      if (app.world.sandbox && !app.aiming) list.push({ x: left, y: top + 10 * ROW, w: 2 * half, text: 'Put everything back', press: () => app.restore() })
    } else {
      const { show, scale, planets } = app.stage, { focus } = app, under = LOOKS[focus]?.surface
      const toggle = (text: string, key: keyof typeof show) => ({ text, on: show[key], press: () => (show[key] = !show[key]) })
      column(left, half, [
        toggle('Orbits', 'orbits'), toggle('Names', 'names'), toggle('Asteroids', 'asteroids'), headset.mixed ? null : toggle('Constellations', 'constellations'), toggle('Earth’s clouds', 'clouds'), null,
        { text: 'Sizes as a model', on: scale.realism < 0.02, press: () => app.morphTo(0) },
        { text: 'Real sizes', on: scale.realism > 0.98, press: () => app.morphTo(1) }, null,
        { text: headset.mixed ? 'Leave mixed reality' : 'Leave VR', press: () => headset.leave() },
      ])
      column(right, half, [
        { text: 'Tour', on: app.touring, press: () => app.tour(!app.touring) },
        { text: app.roaming ? 'Exit free roam' : 'Free roam', on: app.roaming, press: () => void app.toggleRoam() },
        !app.wide && INSIDES[focus] ? { text: 'Look inside', on: app.opened, press: () => app.lookInside(!app.opened) } : null,
        !app.wide && under && planets.has(focus) && !app.opened ? { text: under.label, on: app.unveiled, press: () => app.unveil(!app.unveiled) } : null,
        app.world.sandbox ? { text: 'Back to the real courses', press: () => app.restore() } : null,
        null,
        ...[0.5, 1, 2].map((speed) => {
          const roam = app.stage.rig.roam
          return roam && { text: `Fly at ${speed}×`, on: roam.speed === speed, press: () => (roam.speed = speed) }
        }),
      ])
    }
    const quarter = (WIDTH - 2 * PAD) / 4, y = HEIGHT - ROW - 14
    if (app.aiming) {
      list.push({ x: left, y, w: half, text: 'Throw for me', press: () => app.toss() }, { x: right, y, w: half, text: 'Cancel throw', press: () => void app.aim(null) })
      return list
    }
    const keys = [['Slower', () => app.shift(-1)], [clock.paused ? 'Play' : 'Pause', () => app.pause()], ['Faster', () => app.shift(1)], ['Now', () => app.backToNow()]] as const
    keys.forEach(([text, press], i) => list.push({ x: PAD + i * quarter, y, w: quarter, text, press }))
    return list
  }

  function draw() {
    buttons = lay()
    board.write(buttons.map((b) => `${b.x} ${b.y} ${b.text} ${b.on}`).join('\n'), (ink) => {
      ink.fillStyle = 'rgb(245 242 238 / 0.16)'
      for (const y of [14 + ROW + 5, HEIGHT - FOOT]) ink.fillRect(PAD, y, WIDTH - 2 * PAD, 2)
      for (const { x, y, w, text, lead, on, hint } of buttons) {
        const middle = y + ROW / 2, indent = lead ? 92 : 0
        if (on) {
          ink.fillStyle = EMBER
          ink.fillRect(x, y + 16, 6, ROW - 32)
        }
        if (lead) board.line(lead, x + 22, middle, 34, SOFT)
        if (hint) board.line(hint, x + 296, middle, 34, SOFT, w - 308)
        board.line(text, x + 22 + indent, middle, 40, on ? EMBER : INK, w - 34 - indent)
      }
      if (page === 'Throw') {
        const x = PAD + 22, y = 14 + 6 * ROW
        board.line('Point at a spot among the orbits.', x, y, 39, INK)
        board.line('Hold the trigger or pinch and move your hand.', x, y + ROW, 39, INK)
        board.line('The dots trace the path. Let go to throw.', x, y + 2 * ROW, 39, INK)
        if (app.aiming && (app.startingOver || app.world.get(app.aiming).exists))
          board.line(app.startingOver ? 'This starts the system over.' : 'This replaces the last one.', x, y + 4 * ROW, 36, EMBER)
      }
      board.ground()
    })
  }

  const at = new Vector3(), way = new Vector3()
  return {
    mesh: board.mesh,
    height: HEIGHT,
    buttons: () => buttons,
    get open() {
      return board.mesh.visible
    },
    show(on: boolean) {
      board.mesh.visible = on
    },
    /** Where a ray meets it, metres along, and what is there to press. */
    hit(from: Vector3, ahead: Vector3): { range: number; button: Button | null } | null {
      if (!board.mesh.visible) return null
      const m = board.mesh, turn = m.quaternion.clone().invert()
      at.copy(from).sub(m.position).applyQuaternion(turn)
      way.copy(ahead).applyQuaternion(turn)
      const range = -at.z / way.z
      if (at.z <= 0 || range <= 0) return null
      at.addScaledVector(way, range)
      const x = (at.x / WIDE + 0.5) * WIDTH, y = HEIGHT / 2 - (at.y / WIDE) * WIDTH
      if (x < 0 || y < 0 || x > WIDTH || y > HEIGHT) return null
      return { range, button: buttons.find((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + ROW) ?? null }
    },
    /** Light up what is being pointed at. */
    mark(b: Button | null) {
      glow.visible = !!b
      if (!b) return
      const s = WIDE / WIDTH
      glow.scale.set(b.w * s, ROW * s, 1)
      glow.position.set((b.x + b.w / 2 - WIDTH / 2) * s, (HEIGHT / 2 - b.y - ROW / 2) * s, 0.0005)
    },
    press(b: Button) {
      b.press()
      draw()
    },
    tick() {
      if (!board.mesh.visible || ticks++ % 8) return
      draw()
      const { name } = GEARS[Math.abs(clock.gear)]!
      const speed = clock.travelling ? 'travelling' : clock.paused ? 'paused' : clock.gear < 0 ? `${name}, backwards` : name.toLowerCase()
      const when = `${day(utToDate(clock.ut))}, ${speed}`, how = `${headset.rate} fps, ${Math.round(headset.share * 100)}%, ${Math.round(headset.work)} ms`
      date.write(when + how, () => {
        date.line(when, PAD + 22, ROW / 2, 36, SOFT, WIDTH - 380)
        date.line(how, WIDTH - PAD - 270, ROW / 2, 30, SOFT, 270)
      })
    },
  }
}

export type Panel = ReturnType<typeof panel>
export type { Button }
