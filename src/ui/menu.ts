import type { App } from '../app.ts'
import { CREDITS } from '../data/credits.ts'
import { MOMENTS } from '../data/moments.ts'
import { ENCOUNTERS } from '../data/encounters.ts'
import { QUEST, type HeadsetMode } from '../view/headset.ts'
import type { Recording } from '../view/recorder.ts'
import { FINGERS, h } from './dom.ts'

const year = (iso: string) => iso.slice(0, 4)

const shortcut = (key: string) => h('kbd', { attr: { 'aria-hidden': 'true' } }, key)

/** Moments, the tour, and what to show. */
export function menu(app: App, quiet: () => void, throwSheet: HTMLElement) {
  const { show, headset } = app.stage
  const check = (name: string, key: string, get: () => boolean, set: (on: boolean) => void) => {
    const box = h('input', { type: 'checkbox', checked: get(), attr: { 'aria-keyshortcuts': key } })
    box.onchange = () => set(box.checked)
    return { row: h('label', {}, box, h('span', {}, name), shortcut(key)), box, get, key: key.toLowerCase() }
  }
  const checks = [
    check('Orbits', 'O', () => show.orbits, (on) => (show.orbits = on)),
    check('Names', 'N', () => show.names, (on) => (show.names = on)),
    check('Asteroids', 'A', () => show.asteroids, (on) => (show.asteroids = on)),
    check('Constellations', 'C', () => show.constellations, (on) => (show.constellations = on)),
    check('Earth’s clouds', 'E', () => show.clouds, (on) => (show.clouds = on)),
  ]
  const picture = () => {
    if (headset.on) return // there is nothing on the screen
    app.stage.render()
    app.stage.renderer.domElement.toBlob((blob) => {
      if (!blob) return
      const a = h('a', { href: URL.createObjectURL(blob), download: `sunward-${app.roaming ? 'free-roam' : app.wide ? 'overview' : app.focus}.png` })
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    })
  }

  const moments = h('div', { class: 'sheet moments', attr: { popover: 'auto', id: 'moments', 'aria-label': 'Moments' } }, h('ul', {}, ...MOMENTS.map((m) => h('li', {}, h('button', { on: { click: () => { moments.hidePopover(); void app.relive(m) } } }, h('span', { class: 'year' }, year(m.when)), h('span', {}, m.title))))))
  const destinations = h('ul', {}, ...ENCOUNTERS.map(spec => h('li', {}, h('button', {
    on: { click: () => { moments.hidePopover(); void app.explore(spec) } },
  }, h('span', { class: 'year', attr: { 'aria-hidden': 'true' } }, '✦'), h('span', {}, spec.title)))))
  const dated = moments.querySelector('ul')!
  const switchList = h('button', { on: { click: () => {
    dated.hidden = !dated.hidden
    destinations.hidden = !dated.hidden
    switchList.textContent = dated.hidden ? '‹ Moments' : 'Encounters ›'
  } } }, 'Encounters ›')
  destinations.hidden = true
  moments.prepend(switchList, destinations)
  const away = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noreferrer' }, text)
  const credits = h('div', { class: 'sheet credits', attr: { popover: 'auto', id: 'credits', 'aria-label': 'Credits' } },
    h('ul', {}, ...CREDITS.map((c) => h('li', {}, h('span', {}, c.what), away(c.link, c.who), c.licence ? h('small', {}, c.terms ? away(c.terms, c.licence) : c.licence) : null))),
    h('p', {}, 'Maps were resized, recoloured and, where data was missing, filled in. Nobody named here endorses this. ', away(`${import.meta.env.BASE_URL}licences.txt`, 'Read the other licences')))
  const roam = h('span')
  const diagnostics = async (report?: Recording) => {
    const { showReport } = await import('./diagnostics.ts')
    showReport(headset.recorder, report)
  }
  const view = h('div', { class: 'sheet view', attr: { popover: 'auto', id: 'view', 'aria-label': 'View' } },
    h('button', { attr: { 'aria-keyshortcuts': 'J' }, on: { click: () => { view.hidePopover(); void app.pilot() } } }, h('span', {}, 'Pilot ship'), shortcut('J')),
    h('button', { attr: { 'aria-keyshortcuts': 'F' }, on: { click: () => { view.hidePopover(); void app.toggleRoam() } } }, roam, shortcut('F')),
    h('hr'), ...checks.map((c) => c.row), h('hr'),
    h('button', { on: { click: picture } }, h('span', {}, 'Save a picture'), shortcut('P')),
    h('button', { on: { click: () => { view.hidePopover(); void diagnostics() } } }, 'VR diagnostics'),
    h('button', { on: { click: () => { view.hidePopover(); quiet() } } }, h('span', {}, 'Hide the controls'), shortcut('H')),
    h('button', { on: { click: () => { view.hidePopover(); credits.showPopover() } } }, 'Credits'))
  const opener = (name: string, target: string) => h('button', { attr: { popovertarget: target } }, name)
  const tour = h('button', { attr: { 'aria-pressed': 'false' }, on: { click: () => app.tour(!app.touring) } }, 'Tour')
  const trouble = h('div', { class: 'sheet', style: 'max-width: 340px', attr: { popover: 'auto', role: 'alert' } })
  function entry(mode: HeadsetMode) {
    const room = mode === 'immersive-ar'
    const enter = room ? 'Mixed reality' : 'Enter VR', leave = room ? 'Leave mixed reality' : 'Leave VR'
    const button = h('button', { hidden: true, on: { click: () => {
      if (headset.on) return headset.leave()
      void app.wear(mode).catch((e: unknown) => {
        trouble.textContent = `${room ? 'Mixed reality' : 'VR'} did not start. ${e instanceof Error ? e.message : String(e)}`
        trouble.showPopover()
      })
    } } })
    let supported = false
    function update() {
      button.hidden = !supported || (headset.on && headset.mixed !== room)
      button.textContent = headset.on ? leave : enter
    }
    // A handheld phone may support these modes without any way to point or pinch.
    if (QUEST || !FINGERS) navigator.xr?.isSessionSupported(mode).then((yes) => {
      supported = yes
      update()
    }, () => {})
    return { button, update }
  }
  const vr = entry('immersive-vr'), mixed = entry('immersive-ar')
  const fly = h('button', { class: 'launch-ship', on: { click: () => void app.pilot() } }, 'Pilot ship')
  const element = h('div', { class: 'menu' }, opener('Moments', 'moments'), opener('Experiment', 'experiment'), fly, tour, opener('View', 'view'), vr.button, mixed.button, moments, throwSheet, view, credits, trouble)

  return {
    element,
    vr: vr.button,
    diagnostics,
    notify(message: string) {
      trouble.textContent = message
      trouble.showPopover()
    },
    update() {
      for (const { box, get } of checks) box.checked = get() // the menu of a headset has the same switches
      vr.update()
      mixed.update()
      roam.textContent = app.roaming ? 'Exit free roam' : 'Free roam'
      fly.textContent = app.encounter?.local.helm ? 'Leave helm' : 'Pilot ship'
      tour.hidden = !!app.encounter
      tour.replaceChildren(...(app.touring ? ['Stop', h('span', { class: 'rest' }, ' the tour')] : ['Tour']))
      tour.setAttribute('aria-pressed', String(app.touring))
    },
    /** Handle a shortcut; true if it was one of ours. */
    key(k: string): boolean {
      const c = checks.find((x) => x.key === k)
      if (c) c.box.click()
      else if (k === 'p') picture()
      else return false
      return true
    },
  }
}
