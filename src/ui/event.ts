import type { App, Viewpoint } from '../app.ts'
import { body } from '../data/bodies.ts'
import { MOMENTS } from '../data/moments.ts'
import { dateToUt } from '../sim/clock.ts'
import { sector } from '../sim/alignment.ts'
import { alignment, planetaryBlackout, type Scenario } from '../sim/scenarios.ts'
import { studyGuide } from './studies.ts'
import { solarEclipseAt } from '../sim/solar-eclipse.ts'
import { blackoutMetrics } from '../sim/blackout.ts'
import { paradeAt } from '../sim/parade.ts'
import { EARTHRISE, SUNSETS, earthriseAt, sunsetsAt } from '../sim/lunar-views.ts'
import { PHOBOS_TRANSIT } from '../sim/phobos-transit.ts'
import { SHOEMAKER, shoemakerAt } from '../sim/shoemaker.ts'
import { duration, integer } from './dom.ts'

const eventDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' })

interface Action {
  text: string
  on?: boolean
  press: () => void
}

export interface Guide {
  title: string
  date: string
  description: string
  reading: () => string
  actions: Action[]
}

/** One set of views and transport controls for the page and the wrist menu. */
export function guide(app: App, adjust?: (preset: Scenario) => void): Guide | undefined {
  const encounter = app.encounter
  if (encounter) {
    const { spec, clock, local } = encounter
    const actions: Action[] = spec.views.map(([text], i) => ({
      text, on: !app.roaming && encounter.view === i, press: () => app.encounterView(i),
    }))
    for (const [text, seconds, view] of spec.cues ?? []) {
      actions.push({ text, press: () => app.encounterView(view ?? encounter.view, seconds) })
    }
    actions.push({ text: 'Replay', press: () => { clock.seconds = clock.rate < 0 ? clock.duration : 0; clock.play() } })
    if (!local.helm) actions.push({ text: app.roaming ? 'Leave free flight' : 'Free flight', press: () => void app.toggleRoam() })
    actions.push({ text: local.helm ? 'Exit ship' : 'Take the helm', press: () => void app.pilot() },
      { text: 'Return to solar system', press: () => app.leaveEncounter() })
    return {
      title: spec.title, description: spec.description, date: 'Encounter · Illustration',
      reading: () => encounter.reading(), actions,
    }
  }
  const { moment, history } = app
  if (app.ship || app.aiming || app.clock.travelling) return
  if (app.study) return studyGuide(app, app.study, adjust)
  const view = (text: string, key: Viewpoint): Action => ({
    text, on: app.viewpoint === key, press: () => app.frameEvent(key),
  })
  const fly = { text: 'Take the helm', press: () => void app.pilot() }
  const jump = (text: string, ut: number, pause = true, camera?: Viewpoint): Action => ({
    text, press: () => { if (app.moment === moment) app.jumpEvent(ut, pause, camera) },
  })
  const actions: Action[] = []
  let description = moment?.text
  const blackout = app.scenario?.preset === planetaryBlackout && app.focus === 'earth' && !app.opened && !app.roaming
  if (app.gathering) {
    actions.push(view('Overhead', 'overhead'), view('Beyond Neptune', 'line'), view('Free flight', 'free'))
    if (moment) actions.push({ text: 'Make it exact', press: () => void app.makeExact() })
    if (history) actions.push(
      { text: 'Compare sky', on: history.comparison === 'sky', press: () => { history.comparison = history.comparison === 'sky' ? null : 'sky'; app.onChange() } },
      { text: 'Restart alignment', press: () => { app.seek(history.setup); app.frameEvent('overhead') } },
    )
  }
  if (moment?.eclipse) {
    const site = moment.eclipse
    actions.push(view('Earth orbit', 'orbit'), view(site.name, 'ground'), view(app.stage.headset.on ? 'Moon direction' : 'From the Moon', 'moon'),
      jump('First contact', site.firstContact), jump('Totality', site.peak), jump('Sunlight returns', site.sunlightReturn))
    for (const [region, time] of moment.track ?? []) {
      actions.push(jump('Path · ' + region, dateToUt(Date.parse(moment.when.slice(0, 11) + time + ':00Z')), true, 'orbit'))
    }
    if (app.viewpoint === 'ground') description = 'Reconstructed horizon. The discs are enlarged up to 24×. Contact times follow the local eclipse.'
  }
  if (moment?.scene === 'phobos') {
    if (!app.outsideRecording) actions.push(view('Jezero', 'ground'))
    actions.push(view('Mars orbit', 'orbit'), jump('First contact', PHOBOS_TRANSIT.start, true, 'ground'),
      jump('Last contact', PHOBOS_TRANSIT.end, true, 'ground'))
    if (app.viewpoint === 'orbit') description = 'Mars in sunlight. The small moons here use approximate orbits. Jezero uses a separate fit to the rover’s photographs.'
  }
  if (moment?.scene === 'earthrise') {
    if (!app.outsideRecording) actions.push(view('Apollo 8', 'ground'))
    actions.push(view('Moon orbit', 'orbit'), jump('First photo', EARTHRISE.monochrome, true, 'ground'),
      jump('Last photo', EARTHRISE.end, true, 'ground'))
  }
  if (moment?.scene === 'sunsets') {
    actions.push(view('Red Moon', 'orbit'))
    if (!app.outsideRecording) actions.push(view('Lunar surface', 'ground'))
    actions.push(jump('First contact', SUNSETS.firstContact, true, 'ground'),
      jump('Sun vanishes', SUNSETS.totalityStart, true, 'ground'), jump('Sunlight returns', SUNSETS.sunlightReturn, true, 'ground'))
    if (app.viewpoint === 'ground') description = 'Looking up from 0° N, 0° E on the Moon. The sky is magnified up to 11×. The red rim shows how Earth’s air bends sunlight into the shadow.'
  }
  if (moment?.scene === 'impact') {
    actions.push(view('Impact sites', 'arrival'), view('Fragment train', 'train'), jump('First impact', SHOEMAKER.first, true, 'arrival'),
      jump('Follow G', SHOEMAKER.approach, false, 'arrival'), jump('Plume', SHOEMAKER.plume, true, 'arrival'),
      jump('Scars', SHOEMAKER.scars, true, 'arrival'), jump('Aftermath', SHOEMAKER.end, true, 'arrival'))
    if (app.viewpoint === 'train') description = 'Use one hour per second to follow the whole train. Impact times are local to Jupiter. Light took about 43 minutes to reach Earth.'
  }
  if (moment?.flyby) {
    const target = body(moment.flyby).name
    actions.push(view('Fly alongside', 'arrival'), view('Probe view', 'camera'), view(target, 'planet'))
    if (moment.flyby === 'pluto') {
      const lookBack = dateToUt(Date.parse(moment.peak!)) + 15 / 1440
      actions.push(view('See Charon', 'charon'), jump('Look back', lookBack, true, 'camera'), jump('Haze detail', lookBack, true, 'haze'))
      if (app.viewpoint === 'haze') description = 'Sunlight reaches the small particles high above Pluto’s surface. The haze layering and contrast are illustrative.'
    } else for (const other of MOMENTS) {
      if (other !== moment && other.flyby && other.focus === 'voyager2')
        actions.push({ text: other.when.slice(0, 4) + ' · ' + body(other.flyby).name, press: () => void app.relive(other) })
    }
    if (app.viewpoint === 'camera' || app.viewpoint === 'charon')
      description = app.stage.headset.on ? 'A close view along the probe’s sightline at the moment you chose. Select this view again to recenter.'
        : 'Looking from the probe along its JPL trajectory. The atmosphere and surface detail are reconstructed.'
  }
  if (moment?.scene === 'parade') {
    actions.push(view('Sky map', 'chart'), view('Look west', 'ground'), view('Magnify Uranus', 'uranus'),
      view('Magnify Neptune', 'neptune'), view('Solar system', 'system'))
    if (app.viewpoint === 'ground') description = 'Look west from Teide Observatory. Drag to turn around. The markers show where the planets are, even in bright twilight.'
    if (app.viewpoint === 'system') description = 'A parade in our sky can span a wide arc around the Sun. These are the same planets at the same instant.'
    if (app.viewpoint === 'uranus' || app.viewpoint === 'neptune') description = app.stage.headset.on
      ? 'An enlarged view along Earth’s sightline.' : 'Telescopic view from Earth. Zoom to examine the planet and its moons.'
  }
  if (blackout && history) {
    actions.push(view('Dayside', 'orbit'), { text: 'Restart', press: () => { app.seek(history.setup); app.frameEvent('orbit') } })
    const others = [...history.branches.entries()].filter(([, run]) => run.recipe?.name === planetaryBlackout.name)
    if (others.length) actions.push({ text: 'Compare runs', on: !!history.comparisonFrames, press: () => {
      const current = others.findIndex(([id]) => id === history.comparison)
      history.comparison = others[current + 1]?.[0] ?? null
      app.onChange()
    } })
  }
  if (!actions.length) return
  if (moment?.peak) {
    const text = moment.flyby ? 'Closest approach' : moment.scene === 'earthrise' ? 'Colour photo' : moment.scene === 'impact' ? 'G impact' : 'Pause at peak'
    actions.push(jump(text, dateToUt(Date.parse(moment.peak)), true, moment.scene === 'impact' ? 'arrival' : moment.scene === 'earthrise' ? 'ground' : undefined))
  }
  if (moment) actions.push(jump('Replay', dateToUt(Date.parse(moment.when)), false, app.outsideRecording ? 'ground' : undefined))
  if (moment?.gathering) for (const other of MOMENTS) {
    if (other.gathering && other !== moment) actions.push({ text: 'Compare ' + other.when.slice(0, 4), press: () => app.compareGathering(other) })
  }
  actions.push(fly)
  if (moment) actions.push({ text: 'Leave moment', press: () => app.dismiss() })
  return {
    title: moment?.title ?? app.scenario!.preset.name,
    date: moment?.scene === 'impact' ? '16–22 July 1994 UTC' : moment ? eventDate.format(new Date(moment.peak ?? moment.when)) + ' UTC' : 'Experiment',
    description: description ?? (blackout ? 'Try 1 minute per second. Repeat with a different offset and compare runs at the same time.' : alignment.description),
    reading: () => {
      if (app.gathering) {
        const a = sector(app.world)
        if (!a) return 'One or more planets are missing.'
        const width = a.width * 180 / Math.PI
        const original = app.stage.originalSector
        return width.toFixed(2) + '° · ' + (width < 0.005 ? 'In line' : body(a.first).name + ' to ' + body(a.last).name)
          + (original ? '\nUnchanged sky · ' + (original.width * 180 / Math.PI).toFixed(2) + '°' : '')
      }
      if (moment?.eclipse) {
        const sky = solarEclipseAt(app.world.ut, moment.eclipse)
        const light = sky.total ? 'Totality' : (100 * sky.obscuration).toFixed(1) + '% covered'
        return moment.eclipse.name + ' · ' + light + '\nSun altitude ' + sky.altitude.toFixed(1) + '°'
      }
      if (app.outsideRecording) return 'Outside the recording · Choose Replay to return'
      if (moment?.scene === 'phobos') {
        const dt = (app.world.ut - PHOBOS_TRANSIT.peak) * 86400
        return 'Jezero · Sol 397\n' + (Math.abs(dt) < 0.05 ? 'Mid-transit' : Math.abs(dt).toFixed(1) + ' s ' + (dt < 0 ? 'before' : 'after') + ' mid-transit')
      }
      if (moment?.scene === 'earthrise') {
        const { altitude, clearance } = earthriseAt(app.world)
        const degrees = Math.abs(clearance) * 180 / Math.PI
        return 'Apollo 8 · ' + altitude + ' km up\nEarth ' + degrees.toFixed(2) + '° ' + (clearance < 0 ? 'below' : 'above') + ' the limb'
      }
      if (moment?.scene === 'sunsets') {
        return 'Sun hidden at the lunar site · ' + (sunsetsAt(app.world.ut).obscuration * 100).toFixed(1) + '%'
      }
      if (moment?.scene === 'impact') {
        const { count, total, last, next } = shoemakerAt(app.world.ut)
        const detail = next ? 'Next · ' + next.name + ' in ' + duration((next.ut - app.world.ut) * 86400) : 'Last · ' + last?.name
        return count + ' of ' + total + ' impacts\n' + detail
      }
      if (moment?.flyby) {
        const probe = app.world.get(moment.focus), planet = app.world.get(moment.flyby)
        const range = probe.position.distanceTo(planet.position)
        return integer(range) + ' km from ' + planet.body.name + '’s centre'
      }
      if (moment?.scene === 'parade') {
        const { planets, sun } = paradeAt(app.world.ut)
        return 'Teide · ' + planets.filter(p => p.altitude >= 0).length + ' of 7 above horizon\nSun altitude ' + sun.altitude.toFixed(1) + '°'
      }
      if (blackout && history) {
        const ut = app.world.ut, other = history.comparisonFrames
        const a = blackoutMetrics(history.frames, ut, history.cursor)
        if (!a) return 'Shadow data unavailable'
        const b = other && blackoutMetrics(other, ut)
        const pair = (key: 'blocked' | 'total' | 'kelvin' | 'deltaK' | 'deltaV' | 'darkSeconds', format: (n: number) => string) =>
          format(a[key]) + (b ? ' / ' + format(b[key]) : '')
        const percent = (n: number) => (n * 100).toFixed(1) + '%'
        return [
          ...(other ? [b ? 'Run ' + history.run + ' / ' + history.comparisonName : 'Outside comparison run'] : []),
          'Light lost · ' + pair('blocked', percent), 'In umbra · ' + pair('total', percent),
          'Blackout · ' + pair('darkSeconds', duration), 'Earth · ' + pair('kelvin', n => n.toFixed(3) + ' K'),
          'Change · ' + pair('deltaK', n => (n * 1000).toFixed(2) + ' mK'),
          'Orbit Δv · ' + pair('deltaV', n => n.toFixed(2) + ' m/s'),
        ].join('\n')
      }
      return ''
    },
    actions,
  }
}
