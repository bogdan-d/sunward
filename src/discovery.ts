import type { App } from './app.ts'
import { DISCOVERIES, nearby, surprise, TIMELINE, type Discovery } from './data/discover.ts'
import { momentPeak } from './data/moments.ts'
import { archive, unpack } from './sim/archive.ts'
import { utToDate } from './sim/clock.ts'
import { defaults } from './sim/scenarios.ts'
import { store } from './storage.ts'

export const SHELVES = ['Explore', 'Moments', 'Scenarios', 'Encounters', 'Timeline', 'Nearby', 'Saved'] as const
export type Shelf = typeof SHELVES[number]
const byId = new Map(DISCOVERIES.map(d => [d.id, d]))
const highlights = ['egypt-eclipse', 'collision', 'saturn-next-door', 'earthrise', 'perfect-alignment', 'heart', 'eclipse-on-mars',
  'neptune-ice-ring', 'two-earths', 'dance', 'planetary-parade', 'binary-venus', 'feeding-the-void', 'nursery',
  'gathering-2161', 'orphan', 'giant-impact', 'rogue-giant']
const explore = [...highlights.map(id => byId.get(id)!), ...DISCOVERIES.filter(d => !highlights.includes(d.id))]
const favoritesKey = 'sunward-favorites'
const stamp = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC' })

/** The key is enough to draw the shelf. Only an opened bookmark reads its simulation history. */
type Key = [created: number, discovery: string, label: string]
export type Bookmark = { key: Key; item: Discovery }
type Saved = { view: ReturnType<App['bookmark']>; run?: ReturnType<typeof archive> }

export const preview = (item: Discovery) => import.meta.env.BASE_URL + 'data/discover/' + item.id + '.webp'

export class Library {
  private favorites = new Set<string>()
  private last?: string
  private opening = 0
  bookmarks: Bookmark[] = []
  unavailable = false

  constructor(private readonly app: App) {
    try {
      const ids: unknown = JSON.parse(localStorage.getItem(favoritesKey) ?? '[]')
      if (Array.isArray(ids)) this.favorites = new Set(ids.filter(id => byId.has(id)))
    } catch { /* The catalogue also works with storage disabled. */ }
  }

  get current() {
    const { encounter, origin, moment, scenario } = this.app
    if (encounter) return byId.get(encounter.spec.id)
    if (origin || moment) return DISCOVERIES.find(d => d.kind === 'moment' && d.moment === (origin?.moment ?? moment))
    return scenario && DISCOVERIES.find(d => d.kind === 'scenario' && d.scenario === scenario.preset)
  }

  get world() {
    const { stage, wide, encounter, focus } = this.app
    return !encounter && stage.rig.roam ? stage.rig.roam.nearest : wide ? 'earth' : focus
  }

  list(shelf: Shelf): readonly Discovery[] {
    switch (shelf) {
      case 'Explore': return explore
      case 'Moments': return DISCOVERIES.filter(d => d.kind === 'moment')
      case 'Scenarios': return DISCOVERIES.filter(d => d.kind === 'scenario')
      case 'Encounters': return DISCOVERIES.filter(d => d.kind === 'encounter')
      case 'Timeline': return TIMELINE
      case 'Nearby': return nearby(this.world)
      case 'Saved': return DISCOVERIES.filter(d => this.favorite(d))
    }
  }

  open(item: Discovery, highlight = false) {
    ++this.opening
    this.last = item.id
    if (item.kind === 'moment') {
      const m = item.moment
      if (!highlight) return this.app.relive(m)
      const view = m.eclipse || m.scene === 'earthrise' || m.scene === 'phobos' || m.scene === 'sunsets' ? 'ground'
        : m.flyby || m.from ? 'camera' : m.scene === 'parade' ? 'chart' : 'arrival'
      return this.app.atMoment(m, momentPeak(m), view)
    }
    if (item.kind === 'scenario') return this.app.startScenario(item.scenario, defaults(item.scenario))
    return this.app.explore(item.encounter)
  }

  surprise(items: readonly Discovery[]) {
    const item = surprise(items, this.current?.id ?? this.last)
    if (item) return this.open(item, true)
  }

  favorite(item: Discovery) { return this.favorites.has(item.id) }

  toggle(item: Discovery) {
    if (this.favorite(item)) this.favorites.delete(item.id)
    else this.favorites.add(item.id)
    try { localStorage.setItem(favoritesKey, JSON.stringify([...this.favorites])) }
    catch { this.app.notice('Storage is unavailable. Favorites will last until you reload.') }
  }

  async refresh() {
    try {
      const keys = await store('readonly', s => s.getAllKeys(), 'bookmarks')
      this.bookmarks = []
      for (const key of keys.reverse()) {
        if (!Array.isArray(key) || key.length !== 3 || typeof key[1] !== 'string' || typeof key[2] !== 'string') continue
        const item = byId.get(key[1])
        if (item) this.bookmarks.push({ key: key as Key, item })
      }
      this.unavailable = false
    } catch { this.unavailable = true }
  }

  async save(label: string) {
    const item = this.current, { app } = this
    if (!item || app.ship || app.aiming || app.clock.travelling || app.findingEvent && !app.encounter) return
    const view = app.bookmark()
    const time = view.encounter ? view.encounter.seconds.toFixed(2) + ' s' : stamp.format(utToDate(view.ut)) + ' UTC'
    const option = app.encounter?.spec.choices?.[app.encounter.choice]
    const key: Key = [Date.now(), item.id, [label, option, time].filter(Boolean).join(' · ')]
    try {
      const run = !view.encounter && app.history ? archive(app.world.sandbox!, view.gear) : undefined
      await store('readwrite', s => s.add({ view, run } satisfies Saved, key), 'bookmarks')
      await this.refresh()
      app.notice('Bookmark saved in Discover → Saved.')
    } catch { app.notice('Could not save this view. Check storage on this device.') }
  }

  async resume({ key, item }: Bookmark) {
    const request = ++this.opening, { app } = this
    const trip = app.journey
    try {
      const saved: Saved = await store('readonly', s => s.get(key), 'bookmarks')
      if (request !== this.opening || trip !== app.journey || app.ship) return
      const { view, run } = saved
      const history = run ? unpack(run).history : undefined
      if (item.kind === 'encounter') {
        if (!view.encounter || !item.encounter.views[view.encounter.view]) throw new Error()
        await app.explore(item.encounter)
        if (request !== this.opening || app.encounter?.spec !== item.encounter) return
      } else if (item.kind === 'scenario' && !history) throw new Error()
      app.recall(view, item.kind === 'moment' ? item.moment : undefined, history)
      this.last = item.id
    } catch { app.notice('This bookmark could not be opened. Try the original discovery.') }
  }

  async remove(mark: Bookmark) {
    try {
      await store('readwrite', s => s.delete(mark.key), 'bookmarks')
      await this.refresh()
    } catch { this.app.notice('Could not remove this bookmark. Check storage on this device.') }
  }
}
