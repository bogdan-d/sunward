import '@fontsource-variable/ysabeau'
import '@fontsource-variable/ysabeau-office'
import './style.css'
import { App } from './app.ts'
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
const wall = label(app)
const clockwork = time(app)
const ruler = scale(app)
const hurl = thrower(app)
const bar = menu(app, quiet, hurl.sheet)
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
  const flying = !!app.ship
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
let quality = 1, sum = 0, count = 0, before = 0, settled = false
const resize = () => stage.resize(innerWidth, innerHeight, Math.min(devicePixelRatio, 2) * quality)
let tall = innerHeight > innerWidth
addEventListener('resize', () => {
  resize()
  index.reveal()
  // when a phone is turned, the whole system wants another view
  const turned = tall !== innerHeight > innerWidth
  tall = innerHeight > innerWidth
  if (turned && app.wide && !app.ship && !app.roaming && !app.aiming && !app.clock.travelling) {
    if (app.gathering) app.frameEvent(app.viewpoint === 'line' ? 'line' : 'overhead')
    else void app.overview(1)
  }
})
resize()
stage.headset.onChange = (worn, report) => {
  stage.wear(stage.headset.on)
  stopKeys()
  resize()
  bar.update()
  roam.update()
  if (report) void bar.diagnostics(report)
  if (app.ship) return
  if ((app.moment?.eclipse || app.gathering) && !app.roaming) return app.frameEvent(app.viewpoint)
  if (!worn) return
  stage.rig.release(0, 0) // the last push of a mouse must not keep turning the world around them
  if (app.wide && !app.roaming) stage.rig.fly('sun', stage.wideShot()) // a headset has its own view of the whole
}

function govern(dt: number) {
  if (settled || document.hidden || dt >= 0.1) return
  sum += dt
  if (++count < 60) return
  const mean = sum / count
  sum = count = 0
  if (before && mean > before * 0.93) {
    // fewer pixels did not help, so something else sets the pace, such as a 30 Hz screen
    quality /= 0.82
    settled = true
    return resize()
  }
  before = mean > 1 / 45 && quality > 0.45 ? mean : 0
  if (!before) return
  quality *= 0.82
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
  const text = (!app.wide || app.gathering) && !isQuiet()
  if (innerHeight <= 520) return { right: text ? 158 / innerHeight : 0, up: text ? app.gathering ? 0.105 : 0.045 : 0, back: 1.35, beside: 'right' }
  if (innerWidth <= 860) return { right: 0, up: text ? app.gathering ? 0.08 : 0.17 : 0, back: 1, beside: 'above' }
  return { right: 0, up: 0, back: 1, beside: 'left' }
}

async function immersive() {
  const [{ sign }, { panel }, { hands }, files] = await Promise.all([import('./ui/sign.ts'), import('./ui/panel.ts'), import('./ui/hands.ts'), saves()])
  const list = panel(app, files)
  return { list, board: sign(app), grip: hands(app, list) }
}
let vr: Awaited<ReturnType<typeof immersive>>
stage.headset.prepare = async () => { vr ??= await immersive() }
let last = performance.now(), ticks = 0, manual = false
/** While a headset is on, it sets the pace, and every frame comes with word of where the head is. */
function frame(t: number, headset?: XRFrame) {
  const began = performance.now(), seconds = Math.max(t - last, 0) / 1000, dt = Math.min(seconds, 0.1)
  last = t
  if (manual) return
  if (headset) {
    if (!stage.headset.begin(headset, seconds)) return vr.grip.suspend()
    const { grip, list, board } = vr
    grip.tick(dt)
    board.tick(hurl.news, list.open)
    list.tick(dt, grip.casting) // update menu textures before rendering into the headset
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
    ruler.tick()
    clockwork.tick()
    hurl.tick()
    if (ticks++ % 12 === 0) wall.tick()
    stage.rig.room = room()
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && !stage.headset.on) stage.vessel?.audio.silence(true)
})
stage.renderer.setAnimationLoop(frame)

if (import.meta.env.DEV) Object.assign(window, { exposed: exposure, app, ui: { tags, ruler, clockwork, wall, get list() { return vr?.list } }, manual: (on: boolean) => (manual = on) })
