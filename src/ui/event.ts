import type { App, Viewpoint } from '../app.ts'
import { body } from '../data/bodies.ts'
import { dateToUt } from '../sim/clock.ts'
import { sector } from '../sim/alignment.ts'
import { alignment, planetaryBlackout } from '../sim/scenarios.ts'
import { solarEclipseAt } from '../sim/solar-eclipse.ts'
import { blackoutMetrics } from '../sim/blackout.ts'
import { day, duration } from './dom.ts'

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
export function guide(app: App): Guide | undefined {
  const { moment, history } = app
  if (app.ship || app.aiming || app.clock.travelling) return
  const view = (text: string, key: Viewpoint): Action => ({
    text, on: app.viewpoint === key, press: () => app.frameEvent(key),
  })
  const fly = { text: 'Take the helm', press: () => void app.pilot() }
  const jump = (text: string, ut: number, pause = true): Action => ({ text, press: () => app.jumpEvent(ut, pause) })
  const actions: Action[] = []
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
  if (moment?.peak) actions.push(jump('Pause at peak', dateToUt(Date.parse(moment.peak))))
  if (moment) actions.push(jump('Replay', dateToUt(Date.parse(moment.when)), false))
  actions.push(fly)
  if (moment) actions.push({ text: 'Leave moment', press: () => app.dismiss() })
  return {
    title: moment?.title ?? app.scenario!.preset.name,
    date: moment ? day(new Date(moment.when)) : 'Experiment',
    description: moment?.eclipse && app.viewpoint === 'ground'
      ? 'Reconstructed horizon. The Sun and Moon are enlarged 24× and framed together. Times follow the local eclipse.'
      : moment?.text ?? (blackout ? 'Try 1 minute per second. Repeat with a different offset and compare runs at the same time.' : alignment.description),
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
