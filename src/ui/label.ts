import type { App } from '../app.ts'
import type { Scenario } from '../sim/scenarios.ts'
import { guide } from './event.ts'
import { body, called, type Body, type BodyId } from '../data/bodies.ts'
import FACTS from '../data/facts.json'
import { INSIDES } from '../data/insides.ts'
import { LOOKS, colorOf } from '../data/looks.ts'
import { noteFor } from '../data/notes.ts'
import { isHole, massLabel, relativeVelocity, templateOf } from '../sim/experiment.ts'
import { AU } from '../sim/world.ts'
import { starTemperature } from '../sim/thermal.ts'
import { terrain } from '../view/terrain.ts'
import { diskReadings } from './disk.ts'
import { climateReadings } from './environment.ts'
import { conditions } from '../sim/environment.ts'
import { aftermath } from '../sim/aftermath.ts'
import { blastReadings, stellarReadings } from './stellar.ts'
import { acceleration, readings } from '../sim/observe.ts'
import { day, distance, duration, FINGERS, h, integer, number } from './dom.ts'

const LIGHT = 299792.458

interface Facts {
  temperature?: (number | null)[]
  gravity?: number
  day?: number
  /** days it takes to go round the Sun, on average */
  year?: number
  moons?: number
  discovered?: string
}
const factsOf = (id: BodyId): Facts => (FACTS as Record<string, Facts>)[id] ?? {}

/** 0.184 becomes "18% of Earth", 9.45 becomes "9.45 × Earth". */
const ofEarth = (x: number) => (x < 0.95 ? `${x < 0.01 ? number(x * 100) : integer(x * 100)}% of Earth` : `${number(x)} × Earth`)
/** Keep a number and its unit on one line. */
const tied = (s: string) => s.replace(/(\d) (?=(km|m|cm|°C|km\/h|km\/s|m\/s|billion|million|degrees|times|AU)\b)/g, '$1\u00a0')

const degrees = (c: number) => `${c < 0 ? '−' : ''}${integer(Math.abs(c))} °C`

function temperature(t: (number | null)[]): string {
  const [mean, low, high] = t
  if (low != null && high != null) return `${degrees(low)} to ${degrees(high)}`
  return mean != null ? degrees(mean) : low != null ? `down to ${degrees(low)}` : `up to ${degrees(high!)}`
}

/** The wall label beside the world in view: what it is, where it is right now, and what is worth knowing. */
export function label(app: App, configure: (preset: Scenario) => void, change: () => void, nearby: () => void) {
  const element = h('aside', { class: 'label', attr: { 'aria-label': 'About this world' } })
  let live: { row: HTMLElement; value: () => string }[] = []
  let status: HTMLElement | null = null
  let environmentOpen = false
  let travelled = false
  let note = noteFor(app.focus, app.world)

  function rows(b: Body): HTMLElement {
    const f = factsOf(b.id)
    const state = app.world.get(b.id)
    const list = h('dl')
    live = []
    const row = (name: string, value: string | (() => string)) => {
      const dd = h('dd', {}, typeof value === 'string' ? value : value())
      if (typeof value !== 'string') live.push({ row: dd, value })
      list.append(h('dt', {}, name), dd)
    }
    if (app.world.sandbox) {
      const centre = app.world.get(b.parent ?? app.world.sandbox.centreId)
      const gm = b.gm ?? 0
      const disk = app.world.sandbox.accreting(b.id)
      let ring = app.world.sandbox.ringAt(b.id)
      row(disk ? 'With disk' : ring ? 'With ring' : 'Mass', () => massLabel(state.body.gm ?? 0))
      if (ring) {
        row('In ring', () => {
          ring = app.world.sandbox?.ringAt(b.id)
          return ring ? massLabel(ring.gm) : '—'
        })
        row('Ring width', () => ring ? distance(ring.outer - ring.inner) : '—')
      }
      if (disk) {
        let readings = diskReadings(disk)
        readings.forEach(([title], i) => row(title, () => {
          const current = app.world.sandbox?.accreting(b.id)
          if (!current) return '—'
          if (i === 0) readings = diskReadings(current)
          return readings[i]![1]
        }))
      }
      row(isHole(b) ? 'Horizon radius' : 'Radius', () => distance(state.body.radius))
      const scar = aftermath(b, app.world.ut)
      if (scar) row(scar.gas ? 'Impact site' : 'Impact basin', () => {
        const now = aftermath(state.body, app.world.ut)
        return now ? now.label + ' · ' + distance(now.width) + ' across' : '—'
      })
      if (b.blast) {
        let data = blastReadings(b, app.world.ut)
        data.forEach(([title], i) => row(title, () => {
          if (i === 0 && state.body.blast) data = blastReadings(state.body, app.world.ut)
          return data[i]![1]
        }))
      }
      let heat = app.world.sandbox.climate(b.id)
      if (heat) {
        row('Temperature', () => {
          heat = app.world.sandbox?.climate(b.id)
          return heat ? `${number(+(heat.kelvin - 273.15).toFixed(1))} °C · ${heat.trend}` : '—'
        })
        row('Equilibrium', () => heat ? `${number(+(heat.target - 273.15).toFixed(1))} °C` : '—')
        row('Irradiance', () => heat ? `${number(heat.flux)} W/m²` : '—')
        if (terrain(b).label) row('Surface', () => terrain(state.body).label)
      } else if (starTemperature(b) != null) {
        if (b.stellar) {
          let data = stellarReadings(b, b.stellar)
          data.forEach(([title], i) => row(title, () => {
            if (i === 0 && state.body.stellar) data = stellarReadings(state.body, state.body.stellar)
            return data[i]![1]
          }))
        }
        row('Surface', () => `${number(starTemperature(state.body)!)} K`)
      }
      if (gm && !isHole(b)) row('Gravity', () => `${number(1000 * state.body.gm! / state.body.radius ** 2)} m/s²`)
      row('Acceleration', () => `${number(acceleration(app.world, b).length() * 1000)} m/s²`)
      if (b.id !== centre.body.id) {
        if (centre.exists) row(`From ${centre.body.name}`, () => distance(state.position.distanceTo(centre.position)))
        row('Relative speed', () => `${number(relativeVelocity(app.world, b).length())} km/s`)
        let metrics = readings(app.world, b)
        row('Path', () => {
          metrics = readings(app.world, b)
          return !metrics ? 'Free flight' : `${metrics.bound ? 'Bound' : 'Unbound'} · ${metrics.inbound ? 'approaching' : 'receding'}`
        })
        if (metrics) {
          row('Escape speed', () => metrics ? `${number(metrics.escape)} km/s` : '—')
          row('Eccentricity', () => metrics ? String(+metrics.e.toPrecision(5)) : '—')
          row('Closest', () => metrics ? distance(metrics.near) : '—')
          row('Farthest', () => metrics && Number.isFinite(metrics.far) ? distance(metrics.far) : 'Open path')
          if (metrics.limit) row('Tidal limit', () => metrics ? `${distance(Math.abs(metrics.margin))} ${metrics.margin < 0 ? 'inside' : 'outside'}` : '—')
        }
        row('One orbit', () => {
          const period = app.world.orbit(b.id)?.period
          return period && Number.isFinite(period) ? duration(period * 86400) : 'Open path'
        })
      }
      if (b.day != null && !isHole(b)) row('Rotation', b.day === 0 ? 'Stopped' : duration(Math.abs(b.day) * 86400) + (b.day < 0 ? ' retrograde' : ''))
      if (b.tilt != null && !isHole(b)) row('Axial tilt', `${number(b.tilt)}°`)
      if (b.material) row('Composition', b.material)
      if (b.environment) {
        const head = h('span'), composition = h('div', { class: 'water-share', attr: { 'aria-hidden': 'true' } })
        const values = h('dl')
        let data = climateReadings(b)
        const refresh = () => {
          data = climateReadings(state.body)
          const water = conditions(state.body)
          const total = state.body.environment?.water
          composition.hidden = !water || !total
          if (water && total) {
            composition.style.setProperty('--liquid', water.liquid / total * 100 + '%')
            composition.style.setProperty('--condensed', (water.liquid + water.ice) / total * 100 + '%')
          }
          return data[0]?.[1] ?? '—'
        }
        head.textContent = refresh()
        live.push({ row: head, value: refresh })
        data.slice(1).forEach(([name, text], i) => {
          const dd = h('dd', {}, text)
          values.append(h('dt', {}, name), dd)
          live.push({ row: dd, value: () => data[i + 1]?.[1] ?? '—' })
        })
        const panel = h('details', { class: 'environment', open: environmentOpen },
          h('summary', {}, 'Environment', head), composition, values)
        panel.ontoggle = () => { environmentOpen = panel.open }
        return h('div', {}, panel, list)
      }
      return list
    }
    const [sun, earth] = [app.world.get('sun'), app.world.get('earth')]
    const fromSun = () => state.position.length(), fromEarth = () => state.position.distanceTo(earth.position)
    if (b.parent) row(`From ${app.world.get(b.parent).body.name}`, () => distance(state.position.distanceTo(app.world.get(b.parent!).position)))
    else if (b.kind === 'craft') {
      if (earth.exists) {
        row('From Earth', () => distance(fromEarth()))
        row('Radio signal takes', () => duration(fromEarth() / LIGHT))
      }
      if (sun.exists) row('From the Sun', () => `${number(fromSun() / AU)} times as far as Earth`)
    } else if (b.id !== 'sun') {
      if (sun.exists) {
        row('From the Sun', () => distance(fromSun()))
        row('Sunlight takes', () => duration(fromSun() / LIGHT))
      }
      if (b.id !== 'earth' && earth.exists) row('From Earth', () => distance(fromEarth()))
    }
    // speeds are relative to whatever is at the centre
    if (b.id !== 'sun' && !b.parent) row('Speed', () => `${number(app.world.velocity(b.id).length())} km/s`)
    if (b.kind !== 'craft') {
      const across = () => {
        const { radius } = state.body, earths = radius / body('earth').radius
        return `${distance(2 * radius)}${b.id !== 'earth' && earths > 0.095 ? `, ${ofEarth(earths)}` : ''}`
      }
      row('Across', app.world.climb ? across : across())
    }
    if (f.day && !b.parent) row('One day', duration(f.day * 3600))
    const period = b.kind !== 'craft' && ((!app.world.sandbox && f.year) || app.world.orbit(b.id)?.period)
    if (period && Number.isFinite(period)) row(b.parent ? 'One orbit' : 'One year', duration(period * 86400))
    if (b.id === 'mercury' && app.world.climb) row('Gravity', () => ofEarth(1000 * state.body.gm! / state.body.radius ** 2 / 9.8))
    else if (f.gravity) row('Gravity', b.id === 'earth' ? '9.8 m/s²' : ofEarth(f.gravity / 9.8))
    if (b.id === 'earth' && app.world.climb) row('Temperature', () => app.world.climb ? `${Math.round(app.world.climb.earth(app.world.ut) - 273.15)} °C on average` : '—')
    else if (f.temperature) row(b.id === 'sun' ? 'Surface' : 'Temperature', temperature(f.temperature))
    if (f.moons) row('Moons', f.moons === 1 ? '1' : `${f.moons} known`)
    if (f.discovered) row('Found by', f.discovered)
    return list
  }

  function actions(b: Body): HTMLElement {
    const box = h('div', { class: 'actions' })
    if (INSIDES[b.id] && !b.stellar && !app.telescope) box.append(h('button', { attr: { 'aria-pressed': String(app.opened) }, on: { click: () => app.lookInside(!app.opened) } }, app.opened ? 'Close it up' : 'Look inside'))
    if (app.opened) return box
    const under = LOOKS[b.id]?.surface
    if (under) {
      box.append(h('button', { attr: { 'aria-pressed': String(app.unveiled) }, on: { click: () => app.unveil(!app.unveiled) } }, under.label))
    }
    if (app.telescope) box.append(h('button', { on: { click: () => void app.visit(b.id) } }, 'Go there'))
    else {
      const from = b.id === 'earth' ? 'moon' : 'earth'
      if (app.world.get(from).exists) box.append(h('button', { on: { click: () => void app.lookFrom(from, b.id) } }, `See it from ${called(from)}`))
    }
    box.append(h('button', { on: { click: nearby } }, 'Nearby'))
    return box
  }

  function shadow(b: Body): string {
    if (!b.parent) return ''
    const u = app.stage.planets.get(b.id)?.lighting.shade ?? 0
    return u > 0.98 ? `In ${app.world.get(b.parent).body.name}’s shadow right now` : u > 0.02 ? 'Partly in shadow right now' : ''
  }

  function render() {
    const b = app.world.get(app.focus).body
    note = noteFor(b.id, app.world)
    const event = guide(app, configure, change)
    element.style.setProperty('--tone', event ? '#9cddf6' : colorOf(templateOf(b)))
    element.hidden = false
    status = null
    live = []
    travelled ||= !app.wide
    element.scrollTop = 0
    element.classList.toggle('guided', !!event)
    if (event) {
      const readout = h('p', { class: 'event-reading' }, event.reading())
      live.push({ row: readout, value: event.reading })
      element.replaceChildren(h('p', { class: 'date' }, event.date), h('h1', { class: 'event' }, event.title),
        readout, h('div', { class: 'actions' }, ...event.actions.map(a => h('button', {
          on: { click: a.press }, attr: a.on == null ? {} : { 'aria-pressed': String(a.on) }, class: a.tab ? 'tab' : '',
        }, a.text))), h('p', { class: 'line' }, event.description))
    } else if (app.moment) {
      const m = app.moment
      element.replaceChildren(h('p', { class: 'date' }, day(new Date(m.when))), h('h1', { class: 'event' }, m.title), h('p', { class: 'line' }, m.text), ...(b.id === m.focus ? [h('div', { class: 'actions' }, h('button', { on: { click: () => app.dismiss() } }, `About ${called(b.id)}`))] : []))
    } else if (app.roaming) {
      element.hidden = true
      element.replaceChildren()
    } else if (app.wide) {
      // the welcome makes room once someone starts throwing things, and on a phone once they have been somewhere
      element.hidden = !!app.aiming || !!app.world.sandbox || (FINGERS && travelled)
      element.replaceChildren(h('p', { class: 'hint' }, `Drag to look around, ${FINGERS ? 'pinch' : 'scroll'} to zoom, or pick a world to fly there. `,
        h('button', { on: { click: () => void app.toggleRoam() } }, 'Try free roam')))
    } else if (app.opened) {
      element.replaceChildren(
        h('h1', {}, b.name),
        h('p', { class: 'line' }, 'What it is made of, from the outside in.'),
        actions(b),
        h('ul', { class: 'layers' }, ...[...INSIDES[b.id]!].reverse().map((l) => h('li', { style: `--layer:${l.color}` }, h('strong', {}, l.name), h('span', {}, l.made), h('small', {}, `${degrees(l.heat[1])} to ${degrees(l.heat[0])}`)))),
        h('p', { class: 'aside' }, 'Depths and temperatures are the best current models. Thin layers are drawn thicker so they can be seen.'),
      )
    } else {
      status = h('p', { class: 'status' })
      element.replaceChildren(
        h('h1', {}, b.name),
        app.telescope ? h('p', { class: 'status' }, `Seen from ${called(app.telescope.from)}, at true scale`) : status,
        h('p', { class: 'line' }, tied(note.line)),
        actions(b),
        rows(b),
        h('ul', { class: 'facts' }, ...note.facts.map((f) => h('li', {}, tied(f)))),
        ...(LOOKS[b.id]?.imagined ? [h('p', { class: 'aside' }, 'There is no full map of it yet, so the surface shown here is imagined.')] : []),
      )
    }
  }

  /** tells a screen reader where we have arrived */
  const spoken = h('p', { class: 'spoken', attr: { role: 'status' } })
  const buttons = () => [...element.querySelectorAll<HTMLElement>('.actions button')]

  return {
    element,
    spoken,
    update() {
      const pressed = buttons().indexOf(document.activeElement as HTMLElement)
      const preventScroll = FINGERS && element.classList.contains('guided') && !document.activeElement?.matches(':focus-visible')
      render()
      // a button that changes what is written here should not lose the keyboard's place
      if (pressed >= 0) buttons().at(Math.min(pressed, buttons().length - 1))?.focus({ preventScroll })
      const says = app.roaming ? 'Free roam' : [...element.querySelectorAll('h1, .line')].map((el) => el.textContent).join('. ') || 'The whole solar system'
      if (says !== spoken.textContent) spoken.textContent = says
    },
    /** refresh the numbers that change with time */
    tick() {
      if (app.world.sandbox && isHole(app.world.get(app.focus).body) && note.line !== noteFor(app.focus, app.world).line) this.update()
      for (const { row, value } of live) {
        const text = value()
        if (row.textContent !== text) row.textContent = text
      }
      if (status) status.textContent = shadow(app.world.get(app.focus).body)
    },
  }
}
