import type { App, Viewpoint } from '../app.ts'
import { body } from '../data/bodies.ts'
import { ENCOUNTERS } from '../data/encounters.ts'
import { MOMENTS, momentPeak } from '../data/moments.ts'
import { TODAY, TYPE_ONE, TYPE_TWO, whenCovered } from '../sim/climb.ts'
import { dateToUt, utToDate } from '../sim/clock.ts'
import { eclipseComparison, moonChanges } from '../sim/eclipse-experiment.ts'
import { telescopeReading } from '../sim/telescope-sky.ts'
import { sector } from '../sim/alignment.ts'
import { alignment, planetaryBlackout, type Scenario } from '../sim/scenarios.ts'
import { playScenario, studyGuide } from './studies.ts'
import { solarEclipseAt } from '../sim/solar-eclipse.ts'
import { blackoutMetrics } from '../sim/blackout.ts'
import { paradeAt } from '../sim/parade.ts'
import { EARTHRISE, SUNSETS, earthriseAt, sunsetsAt } from '../sim/lunar-views.ts'
import { PHOBOS_TRANSIT } from '../sim/phobos-transit.ts'
import { SHOEMAKER, shoemakerAt } from '../sim/shoemaker.ts'
import { duration, integer } from './dom.ts'

const eventDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' })

/** Such as 3.8 × 10²⁶. */
function powers(x: number) {
  const n = Math.floor(Math.log10(x))
  return (x / 10 ** n).toFixed(1) + ' × 10' + String(n).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[+d]!)
}

interface Action {
  text: string
  on?: boolean
  /** opens a page of other buttons */
  tab?: boolean
  press: () => void
}

/** The page of buttons that is open, for guides with more of them than anyone wants to see at once. */
const open = new Map<string, string>()
function pages(app: App, title: string, all: Record<string, Action[]>): Action[] {
  const names = Object.keys(all), now = all[open.get(title) ?? ''] ? open.get(title)! : names[0]!
  return [...names.map((name): Action => ({ text: name, on: name === now, tab: true, press: () => { open.set(title, name); app.onChange() } })), ...all[now]!]
}
/** What the view that is open is called. */
const named = (views: Action[]) => views.find((view) => view.on)?.text ?? 'Arrival'
const music = (app: App): Action[] => app.score ? [{ text: 'Music', on: app.score.on, press: () => { app.score!.toggle(); app.onChange() } }] : []

export interface Guide {
  title: string
  date: string
  description: string
  reading: () => string
  /** the view that is open, where the buttons for the views may not be on show */
  view?: string
  actions: Action[]
}

/** One set of views and transport controls for the page and the wrist menu. */
export function guide(app: App, adjust?: (preset: Scenario) => void, edit?: () => void): Guide | undefined {
  const event = build(app, adjust, edit)
  if (!event) return
  const { actions } = event
  const item = app.library.current
  if (app.moment && !app.encounter && !app.world.climb) actions.push({ text: 'What if?', press: () => app.whatIf() })
  if (!app.encounter && (!app.gathering || app.trial)) actions.push({ text: app.roaming ? 'Leave free flight' : 'Free flight', press: () => void app.toggleRoam() })
  if (item) {
    const view = app.encounter?.local.helm ? 'Survey' : app.roaming ? 'Free flight' : event.view ?? actions.find(a => a.on)?.text ?? 'Arrival'
    if (!app.findingEvent || app.encounter) actions.push({
      text: 'Bookmark', press: () => void app.library.save(app.trial ? 'What if · ' + view : view),
    })
    actions.push({ text: 'Favorite', on: app.library.favorite(item), press: () => { app.library.toggle(item); app.onChange() } })
  }
  return event
}

function build(app: App, adjust?: (preset: Scenario) => void, edit?: () => void): Guide | undefined {
  const encounter = app.encounter
  let shown: string | undefined
  if (encounter) {
    const { spec, clock, local } = encounter
    const actions: Action[] = spec.views.map(([text], i) => ({
      text, on: !app.roaming && encounter.view === i, press: () => app.encounterView(i),
    }))
    spec.choices?.forEach((text, i) => actions.push({
      text, on: encounter.choice === i, press: () => { encounter.choose(i); app.onChange() },
    }))
    if (spec.infrared && !local.helm) actions.push({ text: 'Infrared', on: encounter.infrared, press: () => { encounter.infrared = !encounter.infrared; app.onChange() } })
    const cues = (spec.cues ?? []).map(([text, seconds, view]): Action => ({ text, press: () => app.encounterView(view ?? encounter.view, seconds) }))
    if (spec.id === 'galactic-age') {
      shown = named(actions)
      const places = actions.splice(0, spec.views.length), ships = actions.splice(0)
      actions.push(...pages(app, spec.title, { Places: places, Moments: cues, Choices: [...ships, ...music(app)] }))
    } else actions.push(...cues)
    actions.push({ text: spec.id === 'impact-replay' ? 'Play again' : 'Replay', press: () => { clock.seconds = clock.rate < 0 ? clock.duration : 0; clock.play() } })
    if (!local.helm) actions.push({ text: app.roaming ? 'Leave free flight' : 'Free flight', press: () => void app.toggleRoam() })
    // Only a headset has the ship to look at.
    if (local.helm && app.stage.headset.on) actions.push({ text: local.craft ? 'Cockpit view' : 'Chase view', press: () => encounter.seat(!local.craft) })
    actions.push({ text: local.helm ? 'Exit ship' : 'Take the helm', press: () => void app.pilot() },
      { text: spec.id === 'impact-replay' ? 'Return to experiment' : 'Return to solar system', press: () => app.leaveEncounter() })
    return {
      view: shown, title: spec.title, description: spec.description, date: spec.id === 'impact-replay' ? 'Impact · Reconstruction' : 'Encounter · Illustration',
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
  if (app.trial && history) {
    const trial = app.trial, site = trial.eclipse, earth = app.world.get('earth'), moon = app.world.get('moon')
    const compare = () => { history.comparison = history.comparison === 'sky' ? null : 'sky'; app.onChange() }
    if (site && earth.exists) {
      actions.push(view(site.name, 'ground'), view('Earth orbit', 'orbit'))
      if (moon.exists) {
        const change = (r: number, d: number) => () => {
          app.holdSample()
          const edits = moonChanges(app.world, r, d)
          if (!edits.length) return app.notice('No room for this change. Try a wider orbit or reset the experiment.')
          for (const c of edits) app.apply(c)
        }
        actions.push({ text: '10% larger Moon', press: change(1.1, 1) }, { text: '10% closer Moon', press: change(1, .9) })
      }
      if (app.viewpoint === 'ground') actions.push({
        text: app.originalShadow ? 'See experiment' : 'See original', on: app.originalShadow,
        press: () => { app.originalShadow = !app.originalShadow; app.onChange() },
      })
    } else {
      if (trial.gathering && sector(app.world)) actions.push(view('Overhead', 'overhead'), view('Beyond Neptune', 'line'))
      else if (app.world.get(trial.focus).exists) actions.push(view(body(trial.focus).name, 'experiment'))
      actions.push(view('Solar system', 'system'))
    }
    if (app.viewpoint !== 'ground') actions.push({ text: 'Compare sky', on: history.comparison === 'sky', press: compare })
    if (edit) actions.push({ text: 'Change a world', press: edit })
    actions.push({ text: 'Reset changes', press: () => app.resetTrial() },
      fly, { text: app.origin?.returnTrip === app.journey ? 'Discard runs and return?' : 'Return to moment', press: () => app.returnToMoment() })
    return {
      title: trial.title, date: 'What if? · Experiment', actions,
      description: site ? 'Compare this run with the original at the same instant. The ground view holds the site and Sun fixed. The shadow diameter is measured across the cone, perpendicular to its axis.'
        : 'Your experiment starts at the instant you chose. Change a world or throw in a visitor, then press play to see the paths diverge.',
      reading: () => {
        if (!site) return history.comparison === 'sky' ? 'Unchanged sky in violet' : 'Run ' + history.run
        if (!earth.exists) return 'Earth is no longer available'
        const { original, changed, originalWidthKm, changedWidthKm } = eclipseComparison(app.world, site)
        const detail = (s: typeof original, km: number) => (s.altitude <= 0 ? 'Below horizon' : s.total ? 'Total' : Math.min(99.9, s.obscuration * 100).toFixed(1) + '%') + ' · ≈' + integer(km) + ' km'
        return site.name + ' · Coverage and shadow diameter\nOriginal ' + detail(original, originalWidthKm) + '\nChanged ' + detail(changed, changedWidthKm)
      },
    }
  }
  const scenario = app.scenario?.preset
  const blackout = scenario === planetaryBlackout && app.viewpoint !== 'arrival' && !app.opened
  if (!moment && scenario && !app.gathering && !blackout && app.viewpoint !== 'arrival' && history) {
    actions.push(view('Setup view', 'experiment'))
    actions.push(view('Solar system', 'system'), { text: 'Restart', press: () => { app.seek(history.setup); app.showStudy() } },
      playScenario(app, scenario))
    if (adjust) actions.push({ text: 'Adjust setup', press: () => adjust(scenario) })
    actions.push(fly, { text: 'Close guide', press: () => app.dismiss() })
    return { title: scenario.name, date: 'Scenario · Run ' + history.run, description: scenario.description, actions, reading: () => '' }
  }
  if (app.gathering) {
    actions.push(view('Overhead', 'overhead'), view('Beyond Neptune', 'line'), { text: app.roaming ? 'Leave free flight' : 'Free flight', press: () => void app.toggleRoam() })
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
  if (moment?.from) {
    const observer = body(moment.from).name
    actions.push(view('From ' + observer, 'camera'), view(body(moment.focus).name, 'planet'), view('Solar system', 'system'))
    actions.push(jump(moment.peakLabel ?? 'Exposure', momentPeak(moment), true, 'camera'))
    if (app.viewpoint === 'camera' && app.stage.headset.on) description = moment.text + ' The fixed eyepiece magnifies the view. Faint points and stray light are illustrative.'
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
  const { climb } = app.world
  if (moment?.scene === 'climb' && climb) {
    const { choices } = climb, { headset } = app.stage, late = climb.progress(app.world.ut) === 1, home = ['detail', 'orbit', 'partner'].includes(app.viewpoint)
    const choice = (text: string, key: 'window' | 'steered' | 'patient'): Action => ({ text, on: choices[key], press: () => app.steerClimb({ [key]: !choices[key] }) })
    // Go to a date, and to the place where something is going on at that time.
    const stop = (text: string, stage: number, camera?: Viewpoint) => jump(text, climb.when(stage), true, camera)
    const places = [view('Earth by night', 'detail'), view('Earth by day', 'orbit'), view('The Moon', 'partner'), view('The swarm', 'arrival')]
    if (late && !headset.on) places.push(view('Sun from Earth', 'camera'))
    const sun = home ? 'arrival' : undefined
    const dates = [stop('Today', TODAY, 'detail'), stop('Type I', TYPE_ONE, 'detail'), stop('First bands', dateToUt(Date.UTC(2062, 0, 1)), sun),
      stop('1% captured', whenCovered(.01), sun), stop('Half captured', whenCovered(.5), sun), stop('Type II', TYPE_TWO, sun)]
    const change: Action[] = []
    if (late) change.push(choice('Daylight for Earth', 'window'), choice('Steer heat past Earth', 'steered'),
      { text: 'Infrared', on: app.infrared, press: () => { app.infrared = !app.infrared; app.onChange() } })
    change.push(choice('Slower pace', 'patient'), ...music(app))
    if (app.world.ut >= climb.when(TYPE_TWO)) places.push({ text: 'On to Type III', press: () => void app.explore(ENCOUNTERS.find(e => e.id === 'galactic-age')!) })
    if (choices.cracked !== undefined) change.push({ text: 'Mend Mercury', press: () => app.steerClimb({ cracked: undefined }) })
    shown = named(places)
    actions.push(...pages(app, moment.title, { Places: places, Dates: dates, Choices: change }))
    const { ut } = app.world, share = climb.coverage(ut)
    if (app.infrared && late) description = 'Heat instead of light. ' + (share > .9 ? 'The Sun is hidden, but the swarm around it shines at 510 °C.' : share ? 'Every collector shines at 510 °C, though the Sun still outshines them all.' : 'So far only the Sun and its planets show.')
      + ' This is how astronomers look for such swarms around other stars.'
    else if (app.viewpoint === 'partner') description = 'Settlements start at the south pole, where ice lies in craters that never see the Sun, and spread along the roads between the mines.'
    else if (home && !late) description = 'Cities grow together and power stations gather sunlight in orbit. Lifts and then a ring go up around the equator, 1,000 km above the ground, held by a cable spinning inside it. Drawn brighter and wider than life.'
    else if (home || app.viewpoint === 'camera') description = 'What the swarm captures it must give off again as heat. '
      + (choices.window ? 'Collectors part to let daylight through to Earth. ' : 'Collectors leave no gap for Earth, so it darkens with the other planets. ')
      + (choices.steered ? 'They send their heat past it.' : 'Their heat reaches it like the glow of a second Sun.')
    else if (!climb.mercury(ut) && ut < climb.when(TYPE_TWO)) description = 'Mercury lies in pieces along its orbit, so the builders need not dig. The swarm grows half as fast again.'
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
  if (moment && !actions.length) {
    actions.push(view('Event view', 'arrival'), view('Solar system', 'system'))
    if (moment.beside) actions.push(view(body(moment.beside).name, 'partner'))
    if (moment.focus !== 'sun') actions.push(view('Sunlit side', 'orbit'))
    actions.push(jump(moment.peakLabel ?? 'Pause at event', momentPeak(moment), true, 'arrival'))
  }
  if (!actions.length) return
  if (!moment && scenario && adjust) actions.push({ text: 'Adjust setup', press: () => adjust(scenario) })
  if (moment?.peak && !moment.peakLabel) {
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
    view: shown, title: moment?.title ?? app.scenario!.preset.name,
    date: moment?.scene === 'climb' ? '2027–' + utToDate((climb?.when(TYPE_TWO) ?? TYPE_TWO) + .1).getUTCFullYear() + ' · Imagined future' : moment?.scene === 'impact' ? '16–22 July 1994 UTC' : moment ? eventDate.format(new Date(moment.peak ?? moment.when)) + ' UTC' : 'Experiment',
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
        const light = sky.altitude <= 0 ? 'Below horizon' : sky.total ? 'Totality' : Math.min(99.9, 100 * sky.obscuration).toFixed(1) + '% covered'
        return moment.eclipse.name + ' · ' + light + '\nSun altitude ' + sky.altitude.toFixed(1) + '°'
      }
      if (moment?.from) return telescopeReading(app.world, moment)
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
      if (moment?.scene === 'climb' && app.world.climb) {
        const { ut, climb } = app.world, share = 100 * climb.coverage(ut), type = climb.kardashev(ut), left = climb.mercury(ut) && climb.remains(ut)
        return 'Type ' + (Math.floor(type * 100 + 1e-6) / 100).toFixed(2) + ' · ' + powers(climb.power(ut)) + ' W\nSunlight captured · '
          + (!share ? 'none yet' : share < .001 ? 'under 0.001' : share < 1 ? share.toFixed(3) : share.toFixed(1)) + (share ? '%' : '') + '\nEarth · ' + Math.round(climb.earth(ut) - 273.15) + ' °C'
          + (left === undefined ? '\nMercury · In pieces' : left < .995 ? '\nMercury · ' + Math.round(left * 100) + '% left' : '')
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
