import type { App } from '../app.ts'
import { FINGERS, h } from './dom.ts'

/** Navigation stays separate from the simulation clock, even on a small screen. */
export function roamControls(app: App) {
  const { rig } = app.stage
  const value = h('output', { attr: { 'aria-label': 'Flight speed multiplier' } })
  const adjust = (name: string, factor: number) => h('button', {
    attr: { 'aria-label': name }, on: { click: () => {
      if (!rig.roam) return
      rig.roam.speed *= factor
      update()
    } },
  }, factor < 1 ? '−' : '+')
  const slower = adjust('Fly slower', 0.5), faster = adjust('Fly faster', 2)
  const throttle = (up: boolean) => (up ? faster : slower).click()
  const face = h('button', { on: { click: () => rig.faceCentre() } })
  const leave = h('button', { attr: { 'aria-label': 'Exit free roam', 'aria-keyshortcuts': 'F' }, on: { click: () => void app.toggleRoam() } }, 'Exit')
  const bookmark = h('button', { class: 'bookmark', on: { click: () => void app.library.save(app.encounter?.local.helm ? 'Survey' : 'Free flight') } }, 'Bookmark')
  const speedLabel = h('span', {}, 'Flight speed')
  const keys = (text: string) => h('kbd', {}, text)
  const heading = h('strong')
  const instrument = h('p', { class: 'instrument' })
  const guide = h('div', { class: 'guide' },
    h('div', { class: 'course' }, heading, face, leave),
    instrument,
    h('p', {}, FINGERS ? 'Drag to look. Use the pad to fly.' : 'Drag with either button to look. Scroll to move.'),
    !FINGERS && h('dl', {}, h('dt', {}, keys('W A S D')), h('dd', {}, 'Move'), h('dt', {}, keys('Q E')), h('dd', {}, 'Down / up'), h('dt', {}, keys('Shift')), h('dd', {}, 'Boost')),
    h('div', { class: 'throttle', title: 'Flight slows down near a world. Use − and + to change speed.' }, speedLabel, bookmark, slower, value, faster),
  )
  const element = h('section', { class: 'roam', attr: { 'aria-label': 'Free roam controls' }, hidden: true }, guide)
  if (FINGERS) {
    const thumb = h('i')
    const pad = h('div', { class: 'pad', attr: { 'aria-label': 'Drag to move forward, back or sideways' } }, thumb)
    const lift = (y: number) => {
      const button = h('button', { attr: { 'aria-label': y > 0 ? 'Fly up' : 'Fly down' } }, y > 0 ? '↑' : '↓')
      button.onpointerdown = (e) => {
        button.setPointerCapture(e.pointerId)
        if (rig.roam) rig.roam.input.y = y
      }
      button.onlostpointercapture = () => { if (rig.roam?.input.y === y) rig.roam.input.y = 0 }
      return button
    }
    const move = (e: PointerEvent) => {
      if (!rig.roam || !pad.hasPointerCapture(e.pointerId)) return
      const r = pad.getBoundingClientRect(), reach = r.width * 0.35
      const x = e.clientX - r.left - r.width / 2, z = e.clientY - r.top - r.height / 2
      const limit = Math.max(reach, Math.hypot(x, z))
      rig.roam.input.x = x / limit
      rig.roam.input.z = z / limit
      thumb.style.translate = `${reach * x / limit}px ${reach * z / limit}px`
    }
    pad.onpointerdown = (e) => {
      pad.setPointerCapture(e.pointerId)
      move(e)
    }
    pad.onpointermove = move
    pad.onlostpointercapture = () => {
      thumb.style.translate = ''
      if (rig.roam) rig.roam.input.x = rig.roam.input.z = 0
    }
    element.append(pad, h('div', { class: 'lift' }, lift(1), lift(-1)))
  }

  function update() {
    element.hidden = !rig.roam
    if (!rig.roam) return
    const { speed } = rig.roam
    slower.disabled = speed <= 0.25
    faster.disabled = speed >= 4
    value.value = `${speed}×`
    speedLabel.hidden = !!app.library.current
    bookmark.hidden = !speedLabel.hidden
    heading.textContent = app.encounter?.local.helm ? 'Asteria' : 'Free roam'
    leave.setAttribute('aria-label', app.encounter?.local.helm ? 'Exit ship' : 'Exit free roam')
    face.textContent = app.encounter ? 'Face target' : app.world.get('sun').exists ? 'Face Sun' : app.world.sandbox?.centreGm ? 'Face centre' : 'Face origin'
  }
  function tick() {
    if (app.encounter?.local.helm && (innerWidth <= 860 || innerHeight <= 520)) {
      const text = app.encounter.reading().split('\n').slice(0,2).join(' · ')
      if (instrument.textContent !== text) instrument.textContent = text
    } else instrument.textContent = ''
  }
  return { element, update, throttle, tick }
}
