import { Vector3 } from 'three'
import type { App } from '../app.ts'
import { KIND_NAMES, WONDERS } from '../sim/creation.ts'
import { discoveries, worldCount } from '../sim/discoveries.ts'
import { systemHere } from '../sim/neighbours.ts'
import { FILTERS, StarMap, SUN } from '../sim/star-map.ts'
import { loadStars } from '../view/catalogue.ts'
import { light } from '../view/star-map.ts'
import { FINGERS, h, mark } from './dom.ts'
import './star-map.css'
import { comeHome, crossingBlock, crossOver } from './systems.ts'

const number = new Intl.NumberFormat('en', { maximumSignificantDigits: 3 })

/** Load the stars and open the map where the ship is. */
export async function openStars(app: App) {
  const { ship } = app
  if (!ship) return
  if (!ship.canMap) return app.notice('Return to the helm to open the star map.')
  try {
    const stars = await loadStars()
    if (app.ship !== ship) return
    const here = systemHere(ship.world)
    if (here && stars.index(here.id) === undefined) return app.notice('None of these stars is on the map.')
    const map = new StarMap(stars, here ? stars.index(here.id) ?? SUN : SUN), to = (set: Set<number>) => (id: string) => { const i = stars.index(id); if (i !== undefined) set.add(i) }
    for (const id of discoveries.stars.keys()) to(map.visited)(id)
    discoveries.leads.forEach(to(map.leads))
    ship.openAtlas(map)
  } catch {
    if (app.ship === ship) app.notice('The star map did not load. Check your connection and try again.')
  }
}

/** Why the ship cannot go to the star that is picked, or nothing if it can. */
export function jumpHold(app: App, map: StarMap) {
  const ship = app.ship!
  if (map.selected === map.here) return 'You are here. Pick another star.'
  if (map.selected === SUN && !ship.home) return ''
  return crossingBlock(ship)
}

export function goThere(app: App, map: StarMap) {
  const { ship } = app
  if (!ship || jumpHold(app, map)) return
  ship.atlas = null
  if (map.selected === SUN) comeHome(app)
  else crossOver(app, map.stars.system(map.selected))
}

/** Planets that telescopes or the pilot have found at the star that is picked. */
export function worldsKnown({ stars, selected }: StarMap) {
  const { id, planets } = stars.system(selected)
  return planets.flatMap(({ name, size, kelvin, found }, i) => {
    const note = discoveries.note(id, i)
    if (!note && !found) return []
    return [{ name: note?.name ?? name, text: note ? KIND_NAMES[note.kind] + (note.wonder ? ' · ' + WONDERS[note.wonder].title : '') : number.format(size) + ' × Earth · ' + Math.round(kelvin - 273) + ' °C' }]
  })
}

/** What there is to say about the star that is picked. */
export function starFacts({ stars, selected, here }: StarMap) {
  const facts: [string, string][] = []
  if (selected !== here) facts.push([here === SUN ? 'Distance' : 'From here', light(stars.at(selected, A).distanceTo(stars.at(here, B)))])
  if (here !== SUN && selected !== SUN) facts.push(['From the Sun', light(stars.away(selected))])
  if (selected === SUN) return [...facts, ['Surface', '5,772 K'], ['Worlds', '8 planets']] as [string, string][]
  const { size, kelvin, mass } = stars.system(selected)
  const wide = size * 1392700
  return [...facts, ['Surface', Math.round(kelvin).toLocaleString('en') + ' K'], ['Size', size < 0.05 ? Math.round(wide).toLocaleString('en') + ' km' : number.format(size) + ' × Sun'], ['Mass', number.format(mass) + ' × Sun'],
    ['In our sky', stars.seen[selected]! < 6.5 ? 'Magnitude ' + stars.seen[selected]!.toFixed(1) : 'Telescope only'],
    ['Worlds', worldCount(stars.system(selected))]] as [string, string][]
}
const A = new Vector3(), B = new Vector3()

/** The facts and the search beside the map on a screen. */
export function starPicker(app: App) {
  const name = h('h2'), also = h('span'), about = h('p', { class: 'star-about' }), facts = h('dl'), worlds = h('ul', { class: 'star-worlds' }), hold = h('p', { class: 'star-hold' })
  const frame = h('div', { class: 'site-globe' })
  const search = h('input', { type: 'search', placeholder: 'Search 21,000 stars', autocomplete: 'off', attr: { 'aria-label': 'Search for a star' } })
  const found = h('ol', { class: 'star-results', hidden: true })
  const action = (label: string, click: (map: StarMap) => void) => h('button', { type: 'button', on: { click: () => { if (app.ship?.atlas) click(app.ship.atlas) } } }, label)
  const jump = action('Jump there', (map) => goThere(app, map)), centre = action('Centre', (map) => map.show(map.selected)), close = action('Close', () => app.ship!.closeSurvey())
  const surprise = action('Surprise me', (map) => map.surprise(Math.random())), home = action('My position', (map) => map.pick(map.here, true))
  const filters = FILTERS.map((filter) => action(filter, (map) => { map.filter = filter }))
  const element = h('section', { class: 'site-picker star-picker', hidden: true, attr: { 'aria-label': 'Star map' } },
    h('div', { class: 'site-window' },
      h('header', {}, h('div', {}, h('span', {}, 'Star map'), h('div', { class: 'star-filters' }, ...filters)), h('nav', {}, home, close)),
      frame,
      h('p', {}, FINGERS ? 'Drag to turn  ·  Pinch to zoom  ·  Tap a star, and again to centre it' : 'Drag to turn  ·  Wheel to zoom  ·  Click a star, and again to centre it')),
    h('aside', {}, search, found, h('div', { class: 'star-card' }, h('div', { class: 'star-name' }, name, also), about, facts, worlds), hold, h('footer', {}, centre, jump), surprise))
  new ResizeObserver(() => { if (!element.hidden) app.stage.vessel?.atlas.fit(frame.getBoundingClientRect()) }).observe(frame)

  let listed = ''
  const choose = (map: StarMap, i: number) => {
    map.pick(i, true)
    map.query = search.value = ''
    search.blur()
  }
  search.oninput = () => { if (app.ship?.atlas) app.ship.atlas.query = search.value }
  search.onkeydown = (e) => {
    const map = app.ship?.atlas
    if (!map || e.isComposing) return
    if (e.key === 'Enter' && map.results[0] !== undefined) choose(map, map.results[0])
    else if (e.key !== 'Escape') return
    else if (search.value) map.query = search.value = ''
    else search.blur()
    e.preventDefault()
    e.stopPropagation()
  }

  let current: StarMap | null = null, last = ''
  function tick() {
    const map = app.ship?.atlas ?? null
    if (current !== map) {
      current = map
      element.hidden = !map
      last = listed = ''
      search.value = ''
    }
    if (!map) return
    const { stars, selected } = map, block = jumpHold(app, map)
    if (listed !== map.query) {
      listed = map.query
      // It can come from the keyboard of the headset, too.
      if (search.value !== map.query) search.value = map.query
      const { results } = map
      found.hidden = !map.query.trim()
      found.replaceChildren(...results.map((i) => h('li', {}, h('button', { type: 'button', on: { click: () => choose(map, i) } }, h('strong', {}, stars.name(i)), h('small', {}, [light(map.trip(i)), ...stars.aliases(i).slice(0, 1)].join(' · '))))),
        ...(results.length ? [] : [h('li', {}, 'No star by that name on this map')]))
    }
    filters.forEach((button, i) => mark(button, FILTERS[i] === map.filter))
    const key = [selected, block].join('|')
    if (key === last) return
    last = key
    name.textContent = stars.name(selected)
    also.textContent = stars.aliases(selected).join(' · ')
    about.textContent = stars.about(selected) + (map.leads.has(selected) ? ' A lead points here.' : map.visited.has(selected) ? ' You have been here.' : '')
    facts.replaceChildren(...starFacts(map).map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))))
    const planets = selected === SUN ? [] : worldsKnown(map)
    worlds.hidden = !planets.length
    worlds.replaceChildren(...planets.map(({ name, text }) => h('li', {}, h('span', {}, name), h('small', {}, text))))
    hold.textContent = selected === map.here ? 'You are here.' : block
    hold.hidden = !hold.textContent
    jump.disabled = !!block
    jump.textContent = selected === SUN && map.here !== SUN ? 'Return to the Sun' : 'Jump there'
  }
  return { element, tick }
}
