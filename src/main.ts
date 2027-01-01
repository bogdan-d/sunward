import '@fontsource-variable/ysabeau'
import '@fontsource-variable/ysabeau-office'
import './style.css'
import { App } from './app.ts'
import { REPORT } from './view/recorder.ts'
import { exposure } from './view/paint.ts'
import type { Room } from './view/camera.ts'
import { h } from './ui/dom.ts'
import type { flight } from './ui/flight.ts'
import type { FlightSaves } from './ui/flight-saves.ts'
import { isBodyId } from './data/bodies.ts'
import { keyboard, pointer } from './ui/input.ts'
import { label } from './ui/label.ts'
import { menu } from './ui/menu.ts'
import { names } from './ui/names.ts'
import { roamControls } from './ui/roam.ts'
import { scale } from './ui/scale.ts'
import { openSnapshot } from './ui/saved.ts'
import { thrower } from './ui/throw.ts'
import { time } from './ui/time.ts'
import { worlds } from './ui/worlds.ts'

const loading = document.querySelector<HTMLElement>('.loading')!
/** Say what went wrong and what to do about it, where the picture would have been. */
const fail = (message: string) => {
  document.body.removeAttribute('data-ready')
  loading.querySelector('p')!.textContent = message
}

const canvas = document.querySelector('canvas')!
canvas.addEventListener('webglcontextlost', () => {
  fail('The graphics card dropped the picture. Reload the page to carry on.')
  stage.headset.leave() // where nobody could read that
})
if (!document.createElement('canvas').getContext('webgl2')) {
  fail('This needs WebGL 2. Turn on hardware acceleration in the browser’s settings, or try another browser.')
  throw new Error('WebGL 2 is not available')
}
const app = new App(canvas)
const { stage } = app

// --- the interface ---

const isQuiet = () => document.body.hasAttribute('data-quiet')
const quiet = () => {
  document.body.toggleAttribute('data-quiet')
  tags.show(!isQuiet())
}
const tags = names(app)
const index = worlds(app)
const hurl = thrower(app, tags.at)
const clockwork = time(app)
const ruler = scale(app)
const bar = menu(app, quiet, hurl.sheet)
const wall = label(app, hurl.configure, hurl.change, bar.nearby)
let slots: FlightSaves | undefined
async function saves() {
  const { FlightSaves } = await import('./ui/flight-saves.ts')
  return slots ??= new FlightSaves(app)
}

let cockpit: ReturnType<typeof flight> | undefined
app.prepareFlight = async () => {
  if (cockpit) return
  const [{ flight }, files] = await Promise.all([import('./ui/flight.ts'), saves()])
  if (cockpit) return
  cockpit = flight(app, bar.vr, bar.diagnostics, files)
  document.body.append(cockpit.element)
}
const roam = roamControls(app)
const curtain = h('div', { class: 'curtain' })
document.body.append(tags.element, index.element, wall.element, wall.spoken, h('div', { class: 'foot' }, clockwork.element, ruler.element), hurl.element, bar.element, roam.element, h('button', { class: 'reveal', on: { click: quiet } }, 'Show the controls'), curtain)

app.onChange = () => {
  if (visit !== app.encounter) {
    stopKeys()
    visit = app.encounter
    // Measure each scene independently so an expensive encounter cannot lower solar resolution.
    const previous = budget.quality
    budget = visit ? freshBudget() : solar
    if (previous !== budget.quality) resize()
  }
  const flying = !!app.ship
  document.body.toggleAttribute('data-encounter', !!app.encounter)
  document.body.toggleAttribute('data-survey', !!app.encounter?.local.helm)
  if (flying !== document.body.hasAttribute('data-pilot')) {
    stopKeys()
    document.body.toggleAttribute('data-pilot', flying)
    cockpit?.update()
  }
  if (flying) {
    document.title = 'Asteria | Sunward'
    return
  }
  index.update()
  wall.update()
  bar.update()
  hurl.update()
  roam.update()
  document.body.toggleAttribute('data-wide', app.wide)
  document.body.toggleAttribute('data-aiming', !!app.aiming)
  if (app.encounter) {
    document.title = app.encounter.spec.title + ' | Sunward'
    return
  }
  const nextHash = app.wide ? '' : `#${app.focus}`
  if (location.hash !== nextHash) history.replaceState(null, '', location.pathname + nextHash)
  document.title = app.roaming ? 'Free roam | Sunward' : app.wide ? 'Sunward' : `${app.moment?.title ?? app.world.get(app.focus).body.name} | Sunward`
}
app.curtain = (closed) => {
  curtain.toggleAttribute('data-closed', closed)
  // with a headset on nobody sees the page, and its timers may be asleep
  return stage.headset.on ? Promise.resolve() : new Promise((done) => setTimeout(done, closed ? 320 : 0))
}
pointer(app, canvas, hurl.field, tags.at)
const { stop: stopKeys, poll } = keyboard(app, { find: () => index.field.focus(), quiet, throttle: roam.throttle, menuKey: bar.key })

// --- the picture ---

// Render at the screen's own resolution, or at less when that makes frames come faster.
const freshBudget = () => ({ quality: 1, sum: 0, count: 0, before: 0, settled: false })
const solar = freshBudget()
let budget = solar, visit: typeof app.encounter
const resize = () => stage.resize(innerWidth, innerHeight, Math.min(devicePixelRatio, 2) * budget.quality)
let tall = innerHeight > innerWidth
addEventListener('resize', () => {
  resize()
  index.reveal()
  // when a phone is turned, the whole system wants another view
  const turned = tall !== innerHeight > innerWidth
  tall = innerHeight > innerWidth
  if (app.encounter) {
    if (turned && !app.roaming) app.encounter.frame(app.encounter.view)
    return
  }
  if (turned && app.wide && !app.ship && !app.roaming && !app.aiming && !app.clock.travelling) {
    if (app.guided) app.frameEvent(app.viewpoint)
    else void app.overview(1)
  }
})
resize()
stage.headset.onChange = (worn, report) => {
  stage.wear(stage.headset.on)
  if (!stage.headset.on) (vr as typeof vr | undefined)?.tour.finish()
  stopKeys()
  resize()
  bar.update()
  roam.update()
  if (report) void bar.diagnostics(report)
  if (app.ship) return
  if (app.encounter) {
    if (!app.roaming) app.encounter.frame(app.encounter.view)
    else app.encounter.cut = true
    return
  }
  if (app.guided && !app.roaming) return app.frameEvent(app.viewpoint)
  if (!worn) return
  stage.rig.release(0, 0) // the last push of a mouse must not keep turning the world around them
  if (app.wide && !app.roaming) stage.rig.fly('sun', stage.wideShot()) // a headset has its own view of the whole
}

function govern(dt: number) {
  if (budget.settled || document.hidden || dt >= 0.1) return
  budget.sum += dt
  if (++budget.count < 60) return
  const mean = budget.sum / budget.count
  budget.sum = budget.count = 0
  if (budget.before && mean > budget.before * 0.93) {
    // fewer pixels did not help, so something else sets the pace, such as a 30 Hz screen
    budget.quality /= 0.82
    budget.settled = true
    return resize()
  }
  budget.before = mean > 1 / 45 && budget.quality > 0.45 ? mean : 0
  if (!budget.before) return
  budget.quality *= 0.82
  resize()
}

const hash = location.hash.slice(1), start = isBodyId(hash) && app.world.get(hash).exists ? hash : null
await stage.load(start, (share) => loading.style.setProperty('--share', String(share))).catch((e: unknown) => {
  fail('Some of the maps did not load. Check your connection, then reload the page.')
  throw e
})
app.start(start)
if (hash.startsWith('snapshot=')) {
  try { await openSnapshot(app, hash.slice(9)) }
  catch {
    const issue = h('div', { class: 'sheet', attr: { popover: 'auto', role: 'alert' } }, 'Could not open this snapshot. Check that the link is complete.')
    document.body.append(issue)
    issue.showPopover()
  }
}
await stage.warm()
void stage.loadRest()
loading.style.setProperty('--share', '1')
document.body.toggleAttribute('data-ready', true)

/** What the text leaves free. On a phone it covers the lower part of the picture, or the left when held sideways, as in style.css. */
function room(): Room {
  const text = (!app.wide || app.guided) && !isQuiet() && !app.encounter?.local.helm
  if (app.roaming) return { right: 0, up: 0, back: 1, beside: 'left' }
  if (innerHeight <= 520) return { right: text ? 158 / innerHeight : 0, up: text ? app.gathering ? 0.105 : 0.045 : 0, back: 1.35, beside: 'right' }
  if (innerWidth <= 860) return { right: 0, up: text ? app.encounter ? 0.22 : app.gathering ? 0.08 : 0.17 : 0, back: 1, beside: 'above' }
  return { right: text && app.encounter ? -150 / innerHeight : 0, up: 0, back: 1, beside: 'left' }
}

async function immersive() {
  const [{ sign }, { panel, startTour }, { hands }, { headsetTour }, files] = await Promise.all([import('./ui/sign.ts'), import('./ui/panel.ts'), import('./ui/hands.ts'), import('./ui/tour-stops.ts'), saves()])
  const tour = headsetTour(app, () => {
    if (tour.phase === 'going') list.show(false)
    else if (tour.phase === 'asking' || tour.phase === 'done') list.show(true)
    // A scene that is too much for the browser must not take the results of the others with it.
    const { report } = stage.headset.recorder
    if (tour.phase !== 'settling' && tour.phase !== 'measuring' && report) try { localStorage.setItem(REPORT, JSON.stringify(report)) } catch { /* the page still shows it in the end */ }
  })
  const list = panel(app, files, tour)
  app.testHeadset = () => startTour(app, tour)
  return { list, board: sign(app), grip: hands(app, list), tour }
}
let vr: Awaited<ReturnType<typeof immersive>>
app.notice = message => stage.headset.on ? vr.list.notify(message) : bar.notify(message)
stage.headset.prepare = async () => { vr ??= await immersive() }
let last = performance.now(), ticks = 0, manual = false
/** While a headset is on, it sets the pace, and every frame comes with word of where the head is. */
function frame(t: number, headset?: XRFrame) {
  const began = performance.now(), seconds = Math.max(t - last, 0) / 1000, dt = Math.min(seconds, 0.1)
  last = t
  if (manual) return
  if (headset) {
    if (!stage.headset.begin(headset, seconds)) return vr.grip.suspend()
    const { grip, list, board, tour } = vr
    grip.tick(dt)
    board.tick(hurl.news, list.open)
    list.tick(dt, grip.casting) // update menu textures before rendering into the headset
    if (tour.running) tour.tick(dt, { dark: stage.headset.dark, loading: stage.loading,
      held: !stage.headset.visible || list.open && tour.phase !== 'asking' })
    app.step(dt, grip.show)
    const work = performance.now() - began
    stage.headset.work += (work - stage.headset.work) * 0.05
    const { recorder } = stage.headset
    if (recorder.active) recorder.frame(app, t, work, headset.session.frameRate)
  } else {
    govern(dt)
    if (app.ship) poll()
    app.step(dt)
    if (app.ship) return cockpit?.tick()
    tags.tick()
    clockwork.tick()
    if (!app.encounter) {
      ruler.tick()
      hurl.tick()
    }
    if (ticks++ % 12 === 0) {
      wall.tick()
      if (app.roaming) roam.tick()
    }
    stage.rig.room = room()
  }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden || stage.headset.on) return
  stage.vessel?.audio.silence(true)
  app.score?.silence()
})
stage.renderer.setAnimationLoop(frame)

if (import.meta.env.DEV) Object.assign(window, { exposed: exposure, app, ui: { tags, ruler, clockwork, wall, get list() { return vr?.list }, get tour() { return vr?.tour } }, manual: (on: boolean) => (manual = on) })
