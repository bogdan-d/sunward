import type { App } from '../app.ts'
import { CREDITS } from '../data/credits.ts'
import { MOMENTS } from '../data/moments.ts'
import { QUEST } from '../view/headset.ts'
import { FINGERS, h } from './dom.ts'

const year = (iso: string) => iso.slice(0, 4)

const shortcut = (key: string) => h('kbd', { attr: { 'aria-hidden': 'true' } }, key)

export interface MenuHooks {
  names: (on: boolean) => void
  quiet: () => void
}

/** Moments, the tour, and what to show. */
export function menu(app: App, hooks: MenuHooks, throwSheet: HTMLElement) {
  const { show, headset } = app.stage
  const check = (name: string, key: string, get: () => boolean, set: (on: boolean) => void) => {
    const box = h('input', { type: 'checkbox', checked: get(), attr: { 'aria-keyshortcuts': key } })
    box.onchange = () => set(box.checked)
    return { row: h('label', {}, box, h('span', {}, name), shortcut(key)), box, get, key: key.toLowerCase() }
  }
  let namesOn = true
  const checks = [
    check('Orbits', 'O', () => show.orbits, (on) => (show.orbits = on)),
    check('Names', 'N', () => namesOn, (on) => hooks.names((namesOn = on))),
    check('Asteroids', 'A', () => show.asteroids, (on) => (show.asteroids = on)),
    check('Constellations', 'C', () => show.constellations, (on) => (show.constellations = on)),
    check('Earth’s clouds', 'E', () => show.clouds, (on) => (show.clouds = on)),
  ]
  const picture = () => {
    if (headset.on) return // there is nothing on the screen
    app.stage.render()
    app.stage.renderer.domElement.toBlob((blob) => {
      if (!blob) return
      const a = h('a', { href: URL.createObjectURL(blob), download: `sunward-${app.wide ? 'overview' : app.focus}.png` })
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    })
  }

  const moments = h('div', { class: 'sheet moments', attr: { popover: 'auto', id: 'moments', 'aria-label': 'Moments' } }, h('ul', {}, ...MOMENTS.map((m) => h('li', {}, h('button', { on: { click: () => { moments.hidePopover(); void app.relive(m) } } }, h('span', { class: 'year' }, year(m.when)), h('span', {}, m.title))))))
  const away = (href: string, text: string) => h('a', { href, target: '_blank', rel: 'noreferrer' }, text)
  const credits = h('div', { class: 'sheet credits', attr: { popover: 'auto', id: 'credits', 'aria-label': 'Credits' } },
    h('ul', {}, ...CREDITS.map((c) => h('li', {}, h('span', {}, c.what), away(c.link, c.who), c.licence ? h('small', {}, c.terms ? away(c.terms, c.licence) : c.licence) : null))),
    h('p', {}, 'Maps were resized, recoloured and, where data was missing, filled in. Nobody named here endorses this. ', away(`${import.meta.env.BASE_URL}licences.txt`, 'Read the other licences')))
  const view = h('div', { class: 'sheet view', attr: { popover: 'auto', id: 'view', 'aria-label': 'View' } }, ...checks.map((c) => c.row), h('hr'), h('button', { on: { click: picture } }, h('span', {}, 'Save a picture'), shortcut('P')), h('button', { on: { click: () => { view.hidePopover(); hooks.quiet() } } }, h('span', {}, 'Hide the controls'), shortcut('H')), h('button', { on: { click: () => { view.hidePopover(); credits.showPopover() } } }, 'Credits'))
  const opener = (name: string, target: string) => h('button', { attr: { popovertarget: target } }, name)
  const tour = h('button', { attr: { 'aria-pressed': 'false' }, on: { click: () => app.tour(!app.touring) } }, 'Tour')
  // said on the page, because a headset has no console to look at
  const trouble = h('div', { class: 'sheet', style: 'max-width: 340px', attr: { popover: 'auto', role: 'alert' } })
  const refused = (e: unknown) => {
    trouble.textContent = `VR did not start. ${e instanceof Error ? e.message : String(e)}`
    trouble.showPopover()
  }
  const vr = h('button', { hidden: true, on: { click: () => (headset.on ? headset.leave() : app.wear().catch(refused)) } })
  // phones say yes too, as they fit into a cardboard viewer, but that has no sticks or buttons
  if (QUEST || !FINGERS) navigator.xr?.isSessionSupported('immersive-vr').then((yes) => (vr.hidden = !yes), () => {})
  const element = h('div', { class: 'menu' }, opener('Moments', 'moments'), opener('Throw', 'throw'), tour, opener('View', 'view'), vr, moments, throwSheet, view, credits, trouble)

  return {
    element,
    update() {
      for (const { box, get } of checks) box.checked = get() // the menu of a headset has the same switches
      vr.textContent = headset.on ? 'Leave VR' : 'Enter VR'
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
