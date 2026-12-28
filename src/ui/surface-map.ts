import type { App } from '../app.ts'
import type { Walker } from '../sim/walker.ts'
import type { Mark, SurfaceMap } from '../sim/surface-nav.ts'
import { distance, h } from './dom.ts'

/** Screen controls for the same chart that hangs in front of the explorer in VR. */
export function surfaceMap(app: App) {
  const button = (label: string, click: () => void) => h('button', { on: { click } }, label)
  const name = h('h2'), size = h('output')
  const chart = h('div', { class: 'field-chart' })
  const destinations = h('select', { attr: { 'aria-label': 'Surface destination' } })
  const out = button('−', () => app.ship?.walker?.zoom(-1)), into = button('+', () => app.ship?.walker?.zoom(1))
  out.ariaLabel = 'Zoom out'
  into.ariaLabel = 'Zoom in'
  const close = button('Close', () => app.ship?.toggleMap())
  const plant = button('Plant beacon', () => app.ship?.walker?.plant())
  const title = h('input', { type: 'text', placeholder: 'Optional name', maxLength: 24, attr: { 'aria-label': 'Marker name' } })
  const save = button('Save waypoint', () => app.ship?.walker?.map?.save(title.value))
  const remove = button('Remove', () => {
    if (current?.cursor) current.cursor = undefined
    else current?.log.remove()
  })
  const editor = h('div', { class: 'marker-edit', hidden: true }, title, h('div', {}, save, remove))
  const help = h('p')
  const element = h('section', { class: 'surface-map', hidden: true, attr: { 'aria-label': 'Surface map' } },
    h('div', { class: 'field-panel' }, chart,
      h('aside', {},
        h('header', {}, h('span', {}, 'Surface map'), close),
        name,
        h('div', { class: 'field-span' }, out, size, into),
        h('label', {}, 'Navigate to', destinations), editor, help, plant,
        h('p', {}, 'Beacons mark your position on the ground. Your markers stay on this world for this flight.'))))
  let current: SurfaceMap | undefined, revision = -1, span = 0
  let selection: Mark | SurfaceMap['cursor']
  destinations.onchange = () => {
    if (current) current.select(current.log.marks[destinations.selectedIndex - 1])
    destinations.blur()
  }
  title.onkeydown = e => {
    if (e.key === 'Enter') { current?.save(title.value); title.blur() }
  }
  chart.onclick = e => {
    const rect = chart.getBoundingClientRect()
    const u = (e.clientX - rect.x) / rect.width, v = (e.clientY - rect.y) / rect.width
    if (u >= 0 && u <= 1 && v >= 0 && v <= 1) current?.pick(u, v)
  }
  chart.onwheel = e => { e.preventDefault(); current?.zoom(-e.deltaY) }

  function tick(walker?: Walker | null) {
    const map = walker?.map
    if (map !== current) {
      current = map
      element.hidden = !map
      if (!map || !walker) return
      name.textContent = walker.ground.host.body.name
      chart.replaceChildren(app.stage.vessel!.fieldMap.canvas)
      revision = -1
    }
    if (!map || !walker) return
    const { log, cursor } = map, { target } = log
    if (span !== map.span) {
      span = map.span
      size.value = distance(span) + ' across'
      into.disabled = map.closest
      out.disabled = map.widest
    }
    if (log.revision === revision && selection === (cursor ?? target)) return
    selection = cursor ?? target
    if (log.revision !== revision) {
      revision = log.revision
      destinations.replaceChildren(h('option', {}, 'Asteria · ' + distance(walker.distance)), ...log.marks.map(m =>
        h('option', {}, m.name + ' · ' + distance(map.frame.range(m.local)))),
        h('option', { hidden: true, disabled: true }, 'New waypoint'))
    }
    const index = target ? log.marks.indexOf(target) + 1 : 0
    destinations.selectedIndex = cursor ? log.marks.length + 1 : index
    plant.disabled = !walker.grounded
    editor.hidden = !cursor && (!target || target.kind === 'landmark')
    if (document.activeElement !== title) title.value = cursor ? '' : target?.name ?? ''
    save.textContent = cursor ? 'Save waypoint' : 'Rename'
    remove.textContent = cursor ? 'Cancel' : 'Remove'
    help.textContent = cursor ? 'Save to follow the amber arrow, or pick another point.'
      : 'Select a point to check elevation and slope. Pick a marker to follow it. Asteria is marked in cyan.'
  }
  return { element, tick }
}
