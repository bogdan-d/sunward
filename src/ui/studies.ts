import { MakeTime } from 'astronomy-engine'
import { Vector3 } from 'three'
import type { App, Viewpoint } from '../app.ts'
import { body, type BodyId } from '../data/bodies.ts'
import { GEARS } from '../sim/clock.ts'
import { liveReading } from '../sim/compare.ts'
import { doubleEclipseAt } from '../sim/double-eclipse.ts'
import { sampleAt, type Recording } from '../sim/history.ts'
import { Sandbox } from '../sim/sandbox.ts'
import type { Scenario, Study } from '../sim/scenarios.ts'
import { transmission } from '../sim/shadow.ts'
import { AU, SOLAR_FLUX, truePosition, World } from '../sim/world.ts'
import { distance, duration, integer, number } from './dom.ts'
import type { Guide } from './event.ts'

type Views = Partial<Record<'experiment' | 'detail' | 'partner' | 'ground' | 'system', string>>
const choices: Record<Study, Views> = {
  stolen: { experiment: 'Flyby', detail: 'Earth', partner: 'Follow the Moon' },
  twins: { experiment: 'Shared centre', detail: 'Earth', partner: 'Earth II', system: 'Solar system' },
  second: { detail: 'Dayside', experiment: 'Both orbits', partner: 'Moon' },
  awakening: { experiment: 'Moons', detail: 'Jupiter', partner: 'Callisto', system: 'Solar system' },
  saturn: { partner: 'Above Earth', detail: 'Saturn', experiment: 'Both worlds' },
  bombardment: { experiment: 'Swarm', detail: 'Last encounter', partner: 'Earth' },
  wander: { experiment: 'Earth and Moon', partner: 'Moon', system: 'Solar system' },
  intruder: { experiment: 'Search', detail: 'Reveal intruder', system: 'Planetary orbits' },
  double: { ground: 'South Atlantic', detail: 'Dayside', experiment: 'Both orbits' },
  broken: { experiment: 'Giant', detail: 'Rocky world', partner: 'Debris' },
  rime: { experiment: 'Tidal pass', detail: 'Neptune', partner: 'Above the ring' },
  cinder: { experiment: 'Shared centre', detail: 'Venus', partner: 'Cinder', system: 'Solar system' },
  nomad: { experiment: 'Flyby', detail: 'Mars', partner: 'Nomad', system: 'Solar system' },
}

const notes: Record<Study, string> = {
  stolen: 'Try course offsets of 0.6, 1.5 and 4 lunar distances at 3.5 km/s. Check which world the Moon orbits after the flyby.',
  twins: 'The Moon is replaced by Earth II. The camera follows the midpoint. Zoom in to follow one Earth.',
  second: 'Watch Earth’s dayside during the first orbit. A tilted path changes how often the shadow returns.',
  awakening: 'The temperature and radius are estimates for an age of five billion years. At 100% boost the moons start with speeds adjusted to the new mass.',
  saturn: 'The angular size is measured from Earth at true distances, across the planet without its rings. Try 150% side speed to send Earth away.',
  bombardment: 'Aimed, massless test particles follow solar gravity for two years. Passes use predicted planetary positions and ignore later edits. Impacts end a track without altering the planet.',
  wander: 'Change the impulse or its angle to find the escape threshold. The violet path shows where Earth would have been.',
  intruder: 'Watch for a patch of moving starlight. The lens is enlarged. Compare Earth with its undisturbed path in violet.',
  double: 'From 8° S, 14° W, the discs are magnified up to 28×. The shared area counts just once. Change either crossing time to separate the shadows.',
  broken: 'A Mars-sized world grazes a giant with Jupiter’s radius. Try 70,000 km at one Jupiter mass for a direct hit, 90,000 km at six masses for a surviving core or 120,000 km for an intact flyby.',
  rime: 'Watch Neptune stretch Rime into an arc of ice. Compare a 31,000 km pass with a 55,000 km pass, or make the moon denser. Distances are from Neptune’s centre.',
  cinder: 'The gold cross marks the centre of mass when it lies outside Venus. Try a companion with 5% of Venus’s mass, then raise it to 40% and watch Venus trace a wider circle.',
  nomad: 'Nomad passes Mars on its way in from interstellar space. Compare a 220,000 km pass with a 3 million km pass. Check Mars’s speed against solar escape speed after the encounter.',
}

const percent = (x: number) => (x * 100).toFixed(1) + '%'
const au = (r: number) => number(r / AU) + ' AU'
const alternate = new WeakMap<Recording, World>()

/** Compute both sets of readings in the same frame and units, without changing either recording's cursor. */
function measurements(app: App, study: Study, world: World, values: number[]): string[] {
  const { ut } = world, sim = world.sandbox!, earth = sim.find('earth')
  const gap = (a: BodyId, b: BodyId) => sim.has(a) && sim.has(b) ? distance(world.get(a).position.distanceTo(world.get(b).position)) : '—'
  const host = (id: BodyId) => {
    const m = sim.find(id)
    const parent = m?.parent && sim.find(m.parent)
    return !m ? 'Lost' : parent ? 'Orbits ' + parent.name : 'No planetary host'
  }
  switch (study) {
    case 'stolen': return ['Moon · ' + host('moon'), 'Earth to Moon · ' + gap('earth', 'moon'), 'Visitor to Moon · ' + gap('strayplanet', 'moon')]
    case 'rime': {
      const ring = sim.ringAt('neptune'), moon = sim.find('guest11')
      return [moon?.name === 'Rime' ? 'Rime · ' + gap('guest11', 'neptune') : 'Rime disrupted',
        ring ? 'Ice arc · ' + percent(ring.coverage) : 'No new ring',
        ring ? 'Ring radius · ' + distance(ring.ring.radius) : 'Debris streams · ' + sim.streams.filter(s => s.host === 'neptune').length]
    }
    case 'cinder': {
      const a = sim.find('venus'), b = sim.find('guest11')
      if (!a || b?.name !== 'Cinder') return ['Pair lost']
      const separation = a.p.distanceTo(b.p)
      const radius = separation * b.gm / (a.gm + b.gm)
      return ['Separation · ' + distance(separation), 'Centre from Venus · ' + distance(radius),
        radius < a.radius ? 'Centre inside Venus' : 'Centre between worlds']
    }
    case 'nomad': {
      const mars = sim.find('mars'), sun = sim.find('sun')
      if (!mars || !sun) return ['Solar orbit unavailable']
      const speed = mars.v.distanceTo(sun.v), escape = Math.sqrt(2 * (sun.gm + mars.gm) / mars.p.distanceTo(sun.p))
      const moons = (['phobos', 'deimos'] as const).filter(id => sim.find(id)?.parent === 'mars').length
      return [sim.find('guest11')?.name === 'Nomad' ? 'Nomad to Mars · ' + gap('mars', 'guest11') : 'Nomad lost',
        'Mars · ' + number(speed) + ' km/s', 'Escape · ' + number(escape) + ' km/s',
        (speed >= escape ? 'Escape path' : 'Bound orbit') + ' · ' + moons + (moons === 1 ? ' moon' : ' moons')]
    }
    case 'twins': {
      if (!earth || !sim.has('guest11')) return ['The pair has separated or merged.']
      const twin = sim.find('guest11')!
      return ['Separation · ' + distance(earth.p.distanceTo(twin.p)), 'Relative speed · ' + number(earth.v.distanceTo(twin.v)) + ' km/s',
        'Centre to Sun · ' + au(earth.p.clone().lerp(twin.p, 0.5).distanceTo(sim.origin))]
    }
    case 'second': {
      const sun = sim.find('sun')
      const blockers = world.states.flatMap(s => s.exists ? [sim.find(s.body.id)!] : [])
      const lost = earth && sun ? 1 - transmission(earth, sun, blockers) : 0
      return ['Light lost · ' + percent(lost), 'Moons apart · ' + gap('guest11', 'moon'), 'Moon · ' + host('moon')]
    }
    case 'awakening': {
      const dwarf = sim.find('reddwarf'), heat = sim.climate('callisto')
      const kind = values[1]! < 84 ? 'Brown dwarf' : 'Red dwarf'
      const jupiter = dwarf ? kind + ' · ' + integer(dwarf.temperature!) + ' K'
        : sim.has('jupiter') ? 'Gas giant · 1 Jupiter mass' : 'Jupiter lost'
      return [jupiter,
        heat ? 'Callisto · ' + number(heat.kelvin) + ' K' : 'Callisto lost',
        heat ? 'Irradiance · ' + number(heat.flux) + ' W/m²' : 'Io · ' + host('io')]
    }
    case 'saturn': {
      const saturn = sim.find('saturn')
      if (!saturn || !earth) return [!saturn ? 'Saturn lost' : 'Earth lost']
      const r = earth.p.distanceTo(saturn.p)
      return ['Earth · ' + host('earth'), 'Separation · ' + distance(r), 'Sky diameter · ' + (360 / Math.PI * Math.asin(Math.min(1, saturn.radius / r))).toFixed(2) + '°']
    }
    case 'wander': {
      const state = liveReading(world, 'earth')
      if (!state) return ['Earth lost']
      return [(state.eccentricity! >= 1 ? 'Escape path' : 'Bound orbit') + ' · ' + au(state.radius),
        'Sunlight · ' + percent((state.flux ?? 0) / SOLAR_FLUX), 'Earth · ' + number(state.temperature!) + ' K',
        'Ice · ' + number(state.ice ?? 0) + ' m']
    }
    case 'intruder': {
      if (!earth) return ['Earth lost']
      const hole = sim.find('blackhole')
      const e = liveReading(world, 'earth')!.eccentricity
      return ['Earth · ' + au(earth.p.distanceTo(sim.origin)), 'Eccentricity · ' + (e == null ? '—' : e.toFixed(4)),
        hole ? 'Intruder to Sun · ' + au(hole.p.distanceTo(sim.origin)) : 'Intruder lost']
    }
    case 'double': {
      if (!earth || !sim.has('sun')) return ['Observer unavailable']
      const s = doubleEclipseAt(world)
      if (s.altitude < 0) return ['Sun below the horizon']
      return ['Sun covered · ' + percent(s.obscuration), 'Moon · ' + percent(s.moon.obscuration) + '   Iris · ' + percent(s.iris.obscuration), 'Shared area · ' + percent(s.shared)]
    }
    case 'broken': {
      const original = sim.find('strayplanet')
      const fragments = world.states.filter(s => s.exists && s.body.remnant === 'fragment' && s.body.name.startsWith('Rocky world'))
      return [original ? 'Core mass · ' + percent(original.gm / body('mars').gm!) : 'No intact core',
        'Fragments · ' + fragments.length, 'Debris streams · ' + sim.streams.filter(s => s.host === 'guest11').length,
        sim.ringAt('guest11') ? 'Ring formed' : 'No ring']
    }
    case 'bombardment': {
      const swarm = app.swarm(values, app.history!.start)
      const { total, active, passes, impacts, last, next } = swarm.reading(ut)
      const detail = last && (!next || ut - last.ut < 1 / 24) ? last : next
      return [active + ' of ' + total + ' in flight', passes + ' close ' + (passes === 1 ? 'pass' : 'passes') + ' · ' + impacts + (impacts === 1 ? ' impact' : ' impacts'),
        ...(detail ? ['#' + detail.particle + ' · ' + body(detail.target).name + ' · ' + (detail.impact ? 'impact' : distance(detail.km)),
          number(detail.speed) + ' km/s · ' + (Math.abs(detail.ut - ut) < 1 / 86400 ? 'now' : duration(Math.abs(detail.ut - ut) * 86400) + (detail.ut > ut ? ' ahead' : ' ago'))] : []),
        ...(ut >= swarm.endUt ? ['Survey complete'] : [])]
    }
  }
}

function report(app: App, study: Study, history: Recording, values: number[]) {
  const lines = measurements(app, study, app.world, values)
  const other = typeof history.comparison === 'number' && history.branches.get(history.comparison)
  if (other && other.recipe?.name === history.recipe?.name && other.recipe) {
    const frame = sampleAt(other.frames, app.world.ut)
    if (!frame) lines.push('Outside ' + history.comparisonName + '’s recording')
    else {
      let world = alternate.get(history)
      if (!world) {
        world = new World()
        world.update(history.start, true)
        world.sandbox = new Sandbox(world)
        alternate.set(history, world)
      }
      world.sandbox!.restore(frame)
      world.update(frame.ut, true)
      const compare = measurements(app, study, world, other.recipe.values)
      return ['Run ' + history.run, ...lines, history.comparisonName, ...compare].join('\n')
    }
  } else if (history.comparison === 'sky' && (study === 'intruder' || study === 'wander')) {
    // The overlay refreshes at a lower cadence. A jump can finish between two refreshes.
    const earth = app.world.get('earth')
    if (earth.exists) lines.push('Off course · ' + distance(truePosition('earth', MakeTime(app.world.ut), new Vector3()).distanceTo(earth.position)))
  }
  return lines.join('\n')
}

export function playScenario(app: App, preset: Scenario) {
  return {
    text: 'Play · ' + GEARS[preset.gear]!.name.replace(' per second', '/s'),
    press: () => {
      const { history } = app
      if (history && history.direction < 0 && app.world.ut === history.start) app.branch()
      app.clock.gear = preset.gear
      app.clock.paused = false
    },
  }
}

export function studyGuide(app: App, study: Study, adjust?: (preset: Scenario) => void): Guide {
  const { preset, values } = app.scenario!, history = app.history!
  const actions: Guide['actions'] = Object.entries(choices[study]).map(([key, text]) => ({
    text, on: app.viewpoint === key, press: () => app.frameEvent(key as Viewpoint),
  }))
  const jump = (text: string, days: number) => actions.push({ text, press: () => app.findEvent(history.start + days) })
  switch (study) {
    case 'double': jump('Moon crossing', values[1]! / 1440); jump('Iris crossing', values[3]! / 1440); break
    case 'stolen': jump('After 5 days', 5); break
    case 'second': jump('First crossing', 24000 / Math.sqrt((body('earth').gm! + values[2]! * body('moon').gm!) / values[1]!) / 86400); break
    case 'saturn': jump('After one week', 7); break
    case 'wander': jump('After one year', 365.25); break
    case 'awakening': jump('After 6 hours', 0.25); break
    case 'intruder': jump('After 90 days', 90); break
    case 'broken': jump('After 2 hours', 2 / 24); break
    case 'rime': jump('After 3 hours', 3 / 24); jump('After 30 hours', 30 / 24); break
    case 'cinder': {
      const period = 2 * Math.PI * Math.sqrt(values[2]! ** 3 / (body('venus').gm! * (1 + values[1]! / 100)))
      jump('After 4 hours', 4 / 24)
      jump('Half an orbit', period / 172800)
      break
    }
    case 'nomad': jump('After 6½ hours', 6.5 / 24); jump('After one day', 1); break
    case 'bombardment': {
      const swarm = app.swarm(values, history.start)
      for (const impact of [false, true]) {
        const events = swarm.encounters.filter(e => e.impact === impact)
        if (events.length) actions.push({ text: impact ? 'Next impact' : 'Next pass', press: () => {
          const e = events.find(e => e.ut > app.world.ut + 1e-8) ?? events[0]!
          app.findEvent(e.ut, 'detail')
        } })
      }
      jump('Two-year tally', swarm.endUt - history.start)
    }
  }
  actions.push({ text: 'Restart', press: () => {
    app.seek(history.setup)
    app.showStudy()
  } })
  actions.push(app.findingEvent ? { text: 'Stop here', press: () => app.pause() } : playScenario(app, preset))
  if (adjust) actions.push({ text: 'Adjust setup', press: () => adjust(preset) })
  const runs = [...history.branches.entries()].filter(([, run]) => run.recipe?.name === preset.name)
  if (runs.length) actions.push({ text: 'Compare runs', on: !!history.comparisonFrames, press: () => {
    history.comparison = runs[runs.findIndex(([id]) => id === history.comparison) + 1]?.[0] ?? null
    app.onChange()
  } })
  if (study === 'intruder' || study === 'wander') actions.push({ text: 'Original orbit', on: history.comparison === 'sky', press: () => {
    history.comparison = history.comparison === 'sky' ? null : 'sky'
    app.onChange()
  } })
  actions.push({ text: 'Take the helm', press: () => void app.pilot() }, { text: 'Close guide', press: () => app.dismiss() })
  let last = -Infinity, saved = '', ut = NaN
  return {
    title: preset.name, date: 'Experiment · Run ' + history.run,
    description: notes[study], actions,
    reading: () => {
      const now = performance.now()
      if (ut !== app.world.ut && (now > last + 150 || app.clock.paused)) {
        saved = report(app, study, history, values)
        last = now
        ut = app.world.ut
      }
      return saved
    },
  }
}
