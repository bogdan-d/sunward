import type { App } from '../app.ts'
import type { Site } from '../sim/site.ts'
import { distance, h } from './dom.ts'
import './sites.css'

const value = (n: number) => String(+n.toFixed(5))

export function landingPicker(app: App) {
  const name = h('h2'), status = h('output'), note = h('p')
  const map = h('div', { class: 'site-globe' })
  const presets = h('select', { attr: { 'aria-label': 'Landmark' } })
  const lat = h('input', { type: 'number', min: '-90', max: '90', step: 'any', required: true })
  const lon = h('input', { type: 'number', min: '-180', max: '180', step: 'any', required: true })
  const action = (label: string, click: () => void) => h('button', { type: 'button', on: { click } }, label)
  const land = action('Land here', () => app.ship?.finishPlan('Land'))
  const guide = action('Guide me', () => app.ship?.finishPlan('Guide'))
  const reset = action('Use automatic site', () => app.ship?.finishPlan('Automatic'))
  const cancel = action('Close', () => app.ship?.finishPlan('Cancel'))
  const center = action('Center pin', () => app.stage.vessel?.globe.center())
  const nearby = action('Find level ground nearby', () => app.ship?.planner?.nearby())
  const elevation = h('dd'), slope = h('dd'), light = h('dd')
  const element = h('section', { class: 'site-picker', hidden: true, attr: { 'aria-label': 'Landing site' } },
    h('div', { class: 'site-window' },
      h('header', {}, h('div', {}, h('span', {}, 'Surface survey'), name), h('nav', {}, center, cancel)),
      map,
      h('p', {}, 'Drag to rotate  ·  Select a point to survey')),
    h('aside', {},
      h('div', { class: 'site-heading' }, h('strong', {}, 'Landing site'), h('small', {}, 'Flight on hold')),
      presets,
      h('div', { class: 'coordinates' }, h('label', {}, 'Latitude °N', lat), h('label', {}, 'Longitude °E', lon)),
      h('dl', {}, h('div', {}, h('dt', {}, 'Elevation'), elevation), h('div', {}, h('dt', {}, 'Slope'), slope), h('div', {}, h('dt', {}, 'Sun angle'), light)),
      h('div', { class: 'site-verdict' }, status, note),
      nearby,
      h('footer', {}, guide, land),
      reset))
  new ResizeObserver(() => {
    if (!element.hidden) app.stage.vessel?.globe.fit(map.getBoundingClientRect())
  }).observe(map)

  presets.onchange = () => {
    const site = app.ship?.planner
    const place = site?.places[presets.selectedIndex - 1]
    if (place) site!.locate(place[1], place[2], place[0])
    presets.blur()
  }
  for (const input of [lat, lon]) {
    input.onkeydown = e => { if (e.key === 'Enter') input.blur() }
    input.onchange = () => {
      if (lat.validity.valid && lon.validity.valid) app.ship?.planner?.locate(lat.valueAsNumber, lon.valueAsNumber)
      else if (current) input.value = value(input === lat ? current.latitude : current.longitude)
    }
  }

  let current: Site | null = null, last = ''
  function tick() {
    const site = app.ship?.planner ?? null
    if (current !== site) {
      current = site
      element.hidden = !site
      if (!site) return
      element.querySelector('aside')!.scrollTop = 0
      last = ''
      name.textContent = site.host.body.name
      presets.hidden = !site.places.length
      presets.replaceChildren(h('option', { disabled: true }, 'Choose landmark'), ...site.places.map(([name]) => h('option', {}, name)))
    }
    if (!site) return
    const { searching, daylight, hazard, noMatch, alternative } = site
    const key = [site.name, site.latitude, site.longitude, searching, noMatch].join('|')
    if (key === last) return
    last = key
    presets.selectedIndex = site.places.findIndex(([s]) => s === site.name) + 1
    lat.value = value(site.latitude)
    lon.value = value(site.longitude)
    elevation.textContent = searching ? '—' : Math.round(site.elevation * 1000).toLocaleString('en') + ' m'
    slope.textContent = searching ? '—' : site.slope.toFixed(1) + '°'
    light.textContent = site.sun.lengthSq() ? (daylight > 0 ? '+' : '') + daylight.toFixed(1) + '°' : '—'
    status.value = site.status + '  ·  ' + (daylight > 0 ? 'Daylight' : 'Night')
    status.classList.toggle('caution', !!hazard)
    note.textContent = noMatch ? 'No level ground found within 25 km. Pick another point.'
      : searching ? 'Waiting for regional elevation data.'
      : hazard === 'Occupied site' ? 'Find level ground nearby to leave room for the ship.'
      : hazard ? 'Guidance only. Autopilot needs dry ground with a slope of 12° or less.'
      : alternative ? distance(alternative.distance) + ' from ' + alternative.from + '. Review the new pin before landing.'
      : (site.ground.heights ? 'Mapped relief' : 'Generated relief') + ' · Guide me marks the approach for manual flight.'
    nearby.disabled = !site.canSearch
    land.disabled = !!hazard
    guide.disabled = searching
  }
  return { element, tick }
}
