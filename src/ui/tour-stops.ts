import type { App } from '../app.ts'
import { ENCOUNTERS, type EncounterId } from '../data/encounters.ts'
import { MOMENTS } from '../data/moments.ts'
import { TYPE_ONE, TYPE_TWO, whenCovered } from '../sim/climb.ts'
import { dateToUt } from '../sim/clock.ts'
import { PASSES, type Pass } from '../sim/weather.ts'
import { loadStars } from '../view/catalogue.ts'
import { HeadsetTour, type Log, type Stop, type Wait } from '../view/headset-tour.ts'
import { openStars } from './star-map.ts'
import { crossOver, flyPass } from './systems.ts'

const day = (y: number, m = 0, d = 1, h = 12) => dateToUt(Date.UTC(y, m, d, h))

/** Everything that is likely to be too much for a headset, and a few plain scenes to compare it with. */
export function headsetTour(app: App, changed: () => void) {
  const { stage, clock } = app, { recorder, pace } = stage.headset
  /** The present-day solar system at the same date on every tour, so that reports can be compared. */
  const home = async () => {
    if (app.encounter) app.leaveEncounter()
    if (app.ship) await app.pilot()
    app.restore()
    app.dismiss()
    app.clock.gear = 0
    app.clock.set(day(2027))
    app.clock.paused = false
    app.world.update(app.clock.ut, true)
    stage.scale.realism = 0
    await app.overview(0.01)
  }
  const aboard = async (wait: Wait, chase = true) => {
    await app.pilot()
    // The controls take the pilot's favourite view in the first frame on board.
    await wait(() => app.ship)
    const ship = app.ship!
    ship.external = ship.prefersChase = chase
    ship.setArcade(true)
    return ship
  }
  let before = { ut: 0, live: true, gear: 0, paused: false, realism: 0 }
  const leave = async () => {
    await home()
    clock.set(before.live ? dateToUt(Date.now()) : before.ut)
    clock.gear = before.gear
    clock.paused = before.paused
    app.world.update(clock.ut, true)
    app.setRealism(before.realism)
  }
  const visit = (name: string, id: 'earth' | 'saturn'): Stop => ({ name, begin: async () => { await home(); await app.visit(id) } })
  const climb = (name: string, ut: number, view: 'arrival' | 'detail', fly = false): Stop => ({ name, settle: 8, begin: async (wait) => {
    await home()
    app.atMoment(MOMENTS.find((m) => m.scene === 'climb')!, ut, view)
    await wait(() => !stage.loading)
    if (fly) await aboard(wait)
  } })
  const weather = (title: Pass['title']): Stop => ({ name: title, settle: 8, begin: async (wait) => {
    await home()
    const ship = await aboard(wait)
    if (!await flyPass(app, PASSES.find((p) => p.title === title)!)) throw new Error('No way in')
    await wait(() => !ship.jumpTime)
  }, play: () => { app.ship?.thrust.set(0, 0, -0.35) } })
  const encounter = (id: EncounterId, view: number, seconds: number): Stop => {
    const spec = ENCOUNTERS.find((e) => e.id === id)!
    return { name: spec.title, begin: async () => {
      await home()
      await app.explore(spec)
      if (app.encounter?.spec.id !== id) throw new Error('Not loaded')
      app.encounterView(view, seconds)
      app.encounter.clock.play()
    } }
  }
  const stops: Stop[] = [
    { name: 'The solar system', begin: home },
    visit('Earth', 'earth'),
    visit('Saturn', 'saturn'),
    { name: 'On the bridge', begin: async (wait) => { await home(); await aboard(wait, false) } },
    { name: 'Behind the ship', begin: async (wait) => { await home(); await aboard(wait) } },
    { name: 'Walking aboard', begin: async (wait) => { await home(); (await aboard(wait, false)).changeSeat() } },
    { name: 'Dogfight', begin: async (wait) => {
      await home()
      const { weapons } = await aboard(wait)
      weapons.fighterCount = 3
      weapons.select('Missiles')
      weapons.toggleDrill('fighter')
    }, play: () => {
      const ship = app.ship
      if (!ship) return
      const { weapons } = ship
      weapons.guard = 100
      ship.faceTarget()
      weapons.fire(false)
      weapons.fire(true)
    } },
    { name: 'Asteroid ambush', settle: 8, begin: async (wait) => {
      await home()
      const ship = await aboard(wait)
      ship.flyAmbush()
      await wait(() => !ship.jumpTime && ship.field)
    }, play: () => { if (app.ship) app.ship.weapons.guard = 100 } },
    weather('Thunderheads'), weather('Valles Marineris'), weather('Methane rain'), weather('Great Red Spot'),
    { name: 'Saturn’s ring ice', settle: 8, begin: async (wait) => {
      await home()
      const ship = await aboard(wait)
      ship.visitRings()
      await wait(() => !ship.jumpTime && ship.ice)
    } },
    { name: 'Nightforge breaks Earth', settle: 0, measure: 16, begin: async (wait) => {
      await home()
      const ship = await aboard(wait), { forge } = ship
      ship.target = app.world.get('earth')
      forge.summon()
      await wait(() => !ship.jumpTime && forge.station)
      ship.faceTarget()
      forge.fire('Nightforge')
      // The view of it is built in the meantime.
      await wait(() => (forge.wound?.heat ?? 0) > 0.7 && !stage.loading)
    } },
    climb('Beside Earth’s ring', TYPE_ONE + 365 + 4 / 24, 'detail', true), // an hour when a station of the ring is on the night side
    climb('The swarm, half built', whenCovered(0.5), 'arrival'),
    climb('The finished swarm', TYPE_TWO + 365, 'arrival'),
    climb('Flying among the mirrors', TYPE_TWO + 365, 'arrival', true),
    { name: 'The star map', begin: async (wait) => {
      await home()
      const ship = await aboard(wait, false)
      await openStars(app)
      await wait(() => ship.atlas)
      ship.atlas!.zoom(20)
    }, play: () => stage.vessel?.atlas.rotate(0.002, 0) },
    { name: 'A planet of two suns', begin: async (wait) => {
      await home()
      const ship = await aboard(wait), stars = await loadStars()
      crossOver(app, stars.system(stars.find('Kepler-16')[0]!))
      await wait(() => !ship.jumpTime && ship.host.body.system)
    } },
    encounter('heart', 1, 4), encounter('nursery', 0, 20), encounter('galactic-age', 0, 18),
  ]
  const log: Log = {
    get tag() { return recorder.tag }, set tag(v) { recorder.tag = v },
    get notes() { return recorder.notes }, set notes(v) { recorder.notes = v },
    get active() { return recorder.active }, get count() { return recorder.count }, toggle: () => recorder.toggle(stage.headset.mixed),
  }
  const tour: HeadsetTour = new HeadsetTour(stops, log, {
    changed: () => { stage.headset.watching = tour.running; changed() },
    enter: () => { before = { ut: clock.ut, live: clock.live, gear: clock.gear, paused: clock.paused, realism: stage.scale.realism } },
    leave,
    fresh: () => { pace.quality = 1; pace.restart() },
  })
  return tour
}
