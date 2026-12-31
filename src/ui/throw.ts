import { Vector3 } from 'three'
import type { App } from '../app.ts'
import { called, type BodyId } from '../data/bodies.ts'
import { isHole, planetOrRock, templateOf } from '../sim/experiment.ts'
import { experiment } from './experiment.ts'
import { orbitMonitor, timeline } from './timeline.ts'
import { colorOf } from '../data/looks.ts'
import { utToDate } from '../sim/clock.ts'
import type { Sandbox } from '../sim/sandbox.ts'
import type { Approach, Intercept } from '../sim/trajectory.ts'
import { worldAt } from './input.ts'
import { day, distance, duration, FINGERS, h, number } from './dom.ts'

/** km/s for each pixel of drag, and the most a drag can give */
const PULL = 0.15
export const FASTEST = 75

export class Aim {
  readonly trial: Sandbox
  target: BodyId | null = null
  plan?: Intercept

  constructor(private app: App) {
    this.trial = app.rehearsal()
  }

  /** The world is paused throughout the gesture. Solve once per target. */
  lead(at: Vector3, id: BodyId | null) {
    const { app } = this
    const target = id && app.canAssist && app.aimAssist && planetOrRock(app.world.get(id).body) ? id : null
    if (this.target !== target) {
      this.target = target
      this.plan = target ? this.trial.intercept(app.draft!, at, target, app.throwDirection) : undefined
    }
    return this.plan
  }
}

function approach(miss?: Approach) {
  if (!miss) return ''
  return miss.clearance ? 'Closest pass · ' + distance(miss.clearance) + ' from ' + miss.body.name
    : miss.body.name + ' · contact in ' + duration(miss.seconds)
}

/** Choose something, press to place it, drag to throw it, and see where gravity will take it before letting go. */
export function thrower(app: App, nameAt: (x: number, y: number) => BodyId | null) {
  const { sheet, configure, change, precision, repeat } = experiment(app)

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('aria-hidden', 'true')
  const make = (tag: string, cls: string) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
    el.setAttribute('class', cls)
    svg.append(el)
    return el
  }
  const [path, arrow, dot] = [make('polyline', 'path'), make('line', 'arrow'), make('circle', 'dot')]
  dot.setAttribute('r', '5')
  const track = make('polyline', 'target-track'), ring = make('circle', 'target-ring'), meet = make('circle', 'meeting')
  const points = (future: Vector3[]) => future.map(p => app.stage.toScreen(p)).filter(p => p !== null).map(([a, b]) => a.toFixed(1) + ',' + b.toFixed(1)).join(' ')
  const circle = (el: Element, x: number, y: number, r: number) => {
    el.setAttribute('cx', String(x))
    el.setAttribute('cy', String(y))
    el.setAttribute('r', String(r))
  }
  const speed = h('span', { class: 'pace' })
  const help = h('p', { class: 'help', attr: { role: 'status' } })
  const preset = h('button', { on: { click: () => {
    if (app.canExplodeStar) app.nearbySupernova()
    else if (app.canSkimEarth) app.skimEarth()
    else app.disruptSun()
  } } })
  const cancel = h('button', { on: { click: () => void app.aim(null) } }, 'Never mind')
  const plan = h('button', { on: { click: () => {
    const object = app.draft
    if (!object) return
    void app.aim(null)
    precision(object)
  } } }, 'Plan impact')
  const assist = h('button', { on: { click: () => { app.aimAssist = !app.aimAssist; guideAim() } } })
  function guideAim() {
    assist.hidden = !app.canAssist
    plan.hidden = !app.canAssist || !app.world.states.some(s => s.exists && planetOrRock(s.body))
    if (assist.hidden) return
    assist.setAttribute('aria-pressed', String(app.aimAssist))
    assist.textContent = app.aimAssist ? 'Aim assist on' : 'Aim assist off'
    help.textContent = app.aimAssist
      ? 'Drag ' + app.draft!.name + ' onto a world to intercept it, or release in open space to throw freely.'
      : 'Drag to throw ' + app.draft!.name + '. A longer drag gives it more speed.'
  }
  const field = h('div', { class: 'field' })
  field.append(svg)
  const controls = !FINGERS && h('p', { class: 'controls' }, 'Hold the wheel and drag to pan · Scroll to zoom · Right-drag to rotate')
  const aim = h('div', { class: 'aim', hidden: true }, field, speed, h('div', { class: 'note' }, help, controls, assist, plan, preset, cancel))

  const { stage } = app, point = new Vector3()
  let finger: number | undefined
  let anchor: Vector3 | null = null
  let cast: Aim | null = null
  let start: { x: number; y: number; at: Vector3 } | null = null
  let velocity = new Vector3()
  let pointer: PointerEvent | null = null

  function drag(e: PointerEvent, shiftKey = e.shiftKey) {
    if (!start || !cast || !app.aiming) return
    pointer = e
    const { clientX: x, clientY: y, pointerType } = e
    const { trial } = cast
    const pixels = Math.hypot(x - start.x, y - start.y)
    const kms = Math.min(FASTEST, Math.max(0, pixels - 6) * PULL)
    velocity = app.stage.onPlane(x, y, new Vector3()).sub(start.at)
    velocity = kms > 0 ? velocity.setLength(kms) : velocity.set(0, 0, 0)
    const moving = app.tool === 'move', pushing = app.tool === 'push'
    const at = pushing ? app.world.get(app.aiming).position : moving ? app.stage.onPlane(x, y, new Vector3()) : start.at
    const initial = pushing ? app.world.velocity(app.aiming).add(velocity) : moving ? app.world.velocity(app.aiming) : velocity
    const target = pixels > 9 && !shiftKey && app.aimAssist && app.canAssist
      ? nameAt(x, y) ?? worldAt(app, { near: pointerType === 'touch' ? 22 : 11, large: 40, close: 5 },
        d => ({ away: Math.hypot(d.x - x, d.y - y), radius: d.pixels }))
      : null
    const plan = cast.lead(at, target)
    aim.toggleAttribute('data-intercept', !!plan)
    if (plan) {
      velocity.copy(plan.velocity)
      const d = app.stage.get(plan.target.id)
      circle(ring, d.x, d.y, Math.max(12, d.pixels + 5))
      const here = app.stage.toScreen(plan.path.at(-1)!)
      circle(meet, here?.[0] ?? 0, here?.[1] ?? 0, here ? 6 : 0)
      track.setAttribute('points', points(plan.targetPath))
    }
    const preview = !plan && app.aiming !== trial.centreId ? trial.preview(app.draft!, at, initial, app.throwDirection) : undefined
    if (moving) {
      dot.setAttribute('cx', String(x))
      dot.setAttribute('cy', String(y))
    }
    path.setAttribute('points', points(plan?.path ?? preview?.path ?? []))
    for (const [k, v] of [['x1', start.x], ['y1', start.y], ['x2', x], ['y2', y]] as const) arrow.setAttribute(k, String(v))
    const pace = moving ? 'Keep velocity' : kms ? (pushing ? 'Δ ' : '') + number(velocity.length()) + ' km/s' : pushing ? 'No push' : 'At rest'
    const detail = plan ? plan.target.name + ' · intercept in ≈ ' + duration(plan.seconds)
      : cast.target ? 'No clear intercept · try starting closer' : kms ? approach(preview?.closest) : ''
    speed.textContent = (detail ? detail + '\n' : '') + (cast.target && !plan ? 'Release to retry' : pace)
    speed.style.transform = 'translate(' + Math.max(8, Math.min(x + 16, innerWidth - (detail ? 298 : 100))) + 'px, ' + Math.min(y + 17, innerHeight - 80) + 'px)'
  }
  const modifier = (e: KeyboardEvent) => {
    if (pointer && e.key === 'Shift' && !e.repeat && app.canAssist) drag(pointer, e.shiftKey)
  }
  window.addEventListener('keydown', modifier)
  window.addEventListener('keyup', modifier)
  const grab = (e: PointerEvent) => {
    anchor = stage.planePoint(e.clientX, e.clientY, new Vector3())
    field.style.cursor = 'grabbing'
  }
  const release = () => {
    anchor = null
    field.style.cursor = ''
  }
  const drop = () => {
    release()
    finger = undefined
    start = cast = pointer = null
    aim.removeAttribute('data-intercept')
    aim.toggleAttribute('data-drawn', false)
    path.setAttribute('points', '')
  }
  // Keep the browser's middle-button autoscroll and paste out of the aiming surface.
  const suppressMiddle = (e: MouseEvent) => { if (e.button === 1) e.preventDefault() }
  field.addEventListener('mousedown', suppressMiddle)
  field.addEventListener('auxclick', suppressMiddle)
  field.addEventListener('pointerdown', (e) => {
    if (!app.aiming || finger != null || (e.button !== 0 && e.button !== 1)) return
    if (e.button === 0 && stage.rig.flying) return
    finger = e.pointerId
    field.setPointerCapture(finger)
    stage.rig.grabPlane()
    if (e.button === 1) return grab(e)
    cast = new Aim(app)
    start = { x: e.clientX, y: e.clientY, at: stage.onPlane(e.clientX, e.clientY, new Vector3()) }
    circle(dot, start.x, start.y, 5)
    aim.toggleAttribute('data-drawn', true)
    drag(e)
  })
  // Follow the active pointer across the overlay even if the browser releases
  // capture when the wheel comes up before the left button.
  window.addEventListener('pointermove', (e) => {
    if (e.pointerId !== finger) return
    if (!e.buttons) return drop()
    // A second mouse button changes the buttons mask without another pointerdown.
    if (e.buttons & 4) {
      if (!anchor) return grab(e)
      stage.planePoint(e.clientX, e.clientY, point)
      stage.rig.pan(point.sub(anchor).negate())
      if (!start) return
      if (!(e.buttons & 1)) return drop()
      // Keep the launch site fixed in space while dragging the map underneath it.
      const xy = stage.toScreen(start.at)
      if (xy) {
        start.x = xy[0]
        start.y = xy[1]
        circle(dot, start.x, start.y, 5)
      }
    } else if (anchor) release()
    if (start) drag(e)
  })
  window.addEventListener('pointerup', (e) => {
    if (e.pointerId !== finger) return
    if (!start || e.button !== 0 || !app.aiming) return drop()
    drag(e)
    if (cast?.target && !cast.plan) return drop()
    const at = app.tool === 'move' ? app.stage.onPlane(e.clientX, e.clientY, new Vector3()) : start.at
    start = null
    app.launch(app.aiming, at, velocity, cast?.plan?.seconds)
  })
  window.addEventListener('pointercancel', e => { if (e.pointerId === finger) drop() })
  field.addEventListener('lostpointercapture', e => {
    if (e.pointerId === finger && (!start || !(e.buttons & 1))) drop()
  })
  window.addEventListener('blur', drop)
  field.addEventListener('wheel', (e) => { if (finger == null) stage.rig.zoom(Math.exp(e.deltaY * 0.0016)) }, { passive: true })

  // --- afterwards ---
  const news = h('p', { class: 'news', attr: { role: 'status' } })
  const since = h('span')
  const replay = timeline(app)
  const monitor = orbitMonitor()
  const drift = h('p', { class: 'orbit-report', hidden: true })
  const guide = h('button', { on: { click: () => app.showStudy() } }, 'Show guide')
  const watch = h('button', { hidden: true, on: { click: () => app.impactAction()?.press() } })
  const again = h('button', { hidden: true, on: { click: repeat } }, 'Repeat impact')
  const banner = h('div', { class: 'banner', hidden: true }, h('p', {}, since), drift, watch, again, replay.toggle, guide, h('button', { on: { click: () => app.restore() } }, 'Put everything back'), news)
  const climb = h('div', { class: 'banner', hidden: true }, h('p', {}, 'The Climb · Imagined future'),
    h('button', { on: { click: () => app.showClimb() } }, 'Show guide'), h('button', { on: { click: () => app.restore() } }, 'Leave'))
  let quiet = 0, torn = false
  let run = app.history
  let runId = run?.run
  const nameOf = (id: BodyId) => app.world.get(id).body.kind === 'guest' ? app.world.get(id).body.name : called(id)
  app.onCollision = ({ lost, into, message }) => {
    const name = nameOf(lost)
    const target = templateOf(app.world.get(into).body)
    torn = lost === 'sun' && isHole(app.world.get(into).body)
    news.textContent = message ? message + '.' : torn ? 'The black hole tore the Sun apart.' : `${name[0]!.toUpperCase()}${name.slice(1)} ${target === 'sun' || target === 'reddwarf' || target === 'blackhole' ? 'fell into' : 'hit'} ${nameOf(into)}.`
    clearTimeout(quiet)
    quiet = window.setTimeout(() => (news.textContent = ''), 9000)
  }

  return {
    sheet,
    configure, change,
    field,
    tick() {
      replay.tick()
      const sim = app.world.sandbox
      if (!sim?.baseline && !sim?.blasts.length && !sim?.binary && drift.hidden) return
      const text = monitor(app.world).join(' · ')
      if (drift.textContent !== text) {
        drift.title = sim?.baseline ? 'Fractional changes since the start, including any interventions'
          : sim?.binary ? 'Lobe fill, gas transferred in solar masses and orbital period' : 'Relative speed and escape speed of the pair'
        drift.textContent = text
        drift.hidden = !text
      }
    },
    get news() { return news.textContent },
    element: h('div', {}, aim, climb, banner, replay.panel),
    update() {
      replay.update()
      if (run !== app.history || runId !== run?.run) { run = app.history; runId = run?.run; news.textContent = ''; torn = false }
      if (app.history && !app.history.live) news.textContent = ''
      if (torn && app.world.get('sun').exists) news.textContent = ''
      aim.hidden = !app.aiming
      drop()
      if (app.draft) {
        const skim = app.canSkimEarth
        preset.hidden = !skim && !app.canExplodeStar && (app.tool !== 'add' || !isHole(app.draft) || !app.world.get('sun').exists)
        preset.textContent = skim ? 'Close orbit around Earth' : app.canExplodeStar ? 'Nearby supernova' : 'Tear apart the Sun'
        aim.style.setProperty('--tone', colorOf(templateOf(app.draft)))
        help.textContent = app.tool === 'move' ? `Point to a new position for ${app.draft.name}. Its velocity stays the same.`
          : app.tool === 'push' ? `Drag anywhere to push ${app.draft.name} in that direction.`
          : `Press to place ${app.draft.name}, then drag to throw it.${FINGERS ? '' : ' Or let Enter throw it for you.'}`
        guideAim()
        if (skim) help.textContent += ' Try a close orbit at 1 hour per second to watch a ring form.'
        else if (app.canExplodeStar) help.textContent += ' Try a massive star exploding 60 AU away at 6 hours per second.'
        else if (!preset.hidden) help.textContent += ' Try 10 minutes per second for the close-up.'
      }
      const action = app.impactAction()
      watch.hidden = !action
      watch.textContent = action?.text ?? ''
      again.hidden = app.findingEvent || !app.impactRetry
      banner.hidden = app.unrealSince === null || !!app.aiming
      climb.hidden = !app.world.climb || !!app.moment || !!app.ship || !!app.encounter || !!app.aiming || !banner.hidden
      guide.hidden = !(app.scenario || app.origin) || app.guided
      if (app.unrealSince !== null) {
        const scenario = app.scenario
        const growth = app.world.sandbox?.growth
        const title = growth ? `Planet formation · ${growth.count} ${growth.count === 1 ? 'body' : 'bodies'}`
          : scenario ? `${scenario.preset.name} · ${scenario.values[0]}` : day(utToDate(app.unrealSince))
        since.textContent = app.history?.branches.size ? `${title} · Run ${app.history.run}` : scenario || growth ? title : `Experiment started on ${title}.`
      }
      else news.textContent = ''
    },
  }
}
