import type { App } from '../app.ts'
import { DISCOVERIES, matches, type Discovery } from '../data/discover.ts'
import { preview, SHELVES, type Bookmark, type Shelf } from '../discovery.ts'
import { utToDate } from '../sim/clock.ts'
import { momentPeak } from '../data/moments.ts'
import { h, mark } from './dom.ts'
import './discover.css'

const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' })
export function caption(item: Discovery) {
  if (item.kind !== 'moment') return item.kind === 'scenario' ? 'Scenario' : 'Encounter'
  return date.format(utToDate(momentPeak(item.moment)))
}

const themes = [...new Set(DISCOVERIES.map(d => d.theme))].sort()

/** The gallery only requests pictures while it is open. The solar clock keeps its own controls. */
export function discover(app: App) {
  const { library } = app
  let shelf: Shelf = 'Explore', scroll = 0
  const close = () => element.hidePopover()
  const results = h('div', { class: 'prints' })
  const info = h('p', { class: 'spoken', attr: { role: 'status' } })
  const warning = h('p', { class: 'replace-note' }, 'Save your experiment first. A new date or restored experiment replaces open runs.')
  const search = h('input', { type: 'search', placeholder: 'Name or year', attr: { 'aria-label': 'Search discoveries', title: 'Search by world, name or year' } })
  const theme = h('select', { attr: { 'aria-label': 'Topic' } }, h('option', { value: '' }, 'All topics'),
    ...themes.map(text => h('option', { value: text }, text)))
  const surprise = h('button', { class: 'surprise' }, h('span', { attr: { 'aria-hidden': 'true' } }, '✦'), ' Surprise me')
  const tabs = SHELVES.map(name => h('button', { on: { click: () => select(name) } }, name))
  const nav = h('nav', { attr: { 'aria-label': 'Discovery lists' } }, ...tabs)
  const element = h('section', { class: 'discover', attr: { id: 'discover', popover: 'auto', role: 'dialog', 'aria-label': 'Discover' } },
    h('header', {}, h('h2', {}, 'Discover'), search, theme, surprise,
      h('button', { class: 'dismiss', attr: { 'aria-label': 'Close Discover' }, on: { click: close } }, '×')), nav, warning, info, results)

  function select(name: Shelf) {
    shelf = name
    theme.value = ''
    search.value = ''
    scroll = 0
    render()
    if (shelf === 'Saved') void refresh()
  }

  async function refresh() {
    await library.refresh()
    if (element.matches(':popover-open') && shelf === 'Saved') render()
  }

  function print(d: Discovery, bookmark?: Bookmark) {
    const label = bookmark ? d.title + ' ' + bookmark.key[2] : d.title
    const open = h('button', { class: 'open-print', attr: { 'aria-label': bookmark ? 'Resume ' + label : label }, on: { click: () => {
      close()
      if (bookmark) void library.resume(bookmark)
      else void library.open(d)
    } } },
    h('img', { src: preview(d), loading: 'lazy', decoding: 'async', width: 544, height: 306, alt: '' }),
    h('span', { class: 'legend' },
      h('span', { class: 'stamp' }, bookmark?.key[2] ?? caption(d)),
      h('strong', {}, d.title), h('span', { class: 'summary' }, d.summary)))
    if (bookmark) {
      const remove = h('button', { class: 'remove', attr: { 'aria-label': 'Remove ' + label } }, 'Remove')
      remove.onclick = async () => {
        if (remove.textContent === 'Remove') {
          remove.textContent = 'Confirm'
          remove.setAttribute('aria-label', 'Confirm removal')
          return
        }
        await library.remove(bookmark)
        if (element.matches(':popover-open')) render()
      }
      return h('li', {}, open, remove)
    }
    const star = h('button', { class: 'star', attr: { 'aria-label': 'Favorite ' + d.title } })
    const update = () => {
      const on = library.favorite(d)
      star.textContent = on ? '★' : '☆'
      star.setAttribute('aria-pressed', String(on))
      star.title = on ? 'Remove from favorites' : 'Add to favorites'
    }
    star.onclick = () => {
      library.toggle(d)
      if (library.current === d) app.onChange()
      if (shelf === 'Saved') render()
      else update()
    }
    update()
    return h('li', {}, open, star)
  }

  function render() {
    tabs.forEach((tab, i) => mark(tab, SHELVES[i] === shelf))
    const accepts = (d: Discovery) => (!theme.value || d.theme === theme.value) && matches(d, search.value)
    const items = library.list(shelf).filter(accepts)
    const saved = shelf === 'Saved' ? library.bookmarks.filter(mark => accepts(mark.item)) : []
    const choices = [...new Set([...items, ...saved.map(mark => mark.item)])]
    warning.hidden = !app.history || choices.every(d => d.kind === 'encounter')
    surprise.disabled = !choices.length
    surprise.onclick = () => { close(); void library.surprise(choices) }
    const count = items.length + saved.length
    info.textContent = count + (count === 1 ? ' result' : ' results')
    results.replaceChildren()
    const heading = (name: string) => results.append(h('h3', {}, name))
    const message = (text: string) => results.append(h('p', { class: 'guidance' }, text))
    if (shelf === 'Nearby') heading('Near ' + app.world.get(library.world).body.name)
    if (shelf === 'Saved') {
      heading('Bookmarks')
      if (saved.length) results.append(h('ul', { class: 'marks' }, ...saved.map(m => print(m.item, m))))
      else if (library.unavailable) message('Bookmarks are unavailable. Allow storage on this device to save a view.')
      else if (!library.bookmarks.length) message('Choose Bookmark during a visit to keep its time and viewpoint here.')
      else message('No matching bookmarks.')
      heading('Favorites')
    }
    if (!items.length) {
      if (search.value || theme.value) message('No matches. Try a different topic, world or year.')
      else if (shelf === 'Saved') message('Select a star to add a favorite.')
      else message('No discoveries here yet. Pick another world or browse Explore.')
    }
    if (shelf === 'Explore' && !theme.value && !search.value)
      results.append(h('ul', { class: 'featured' }, ...items.splice(0, 3).map(d => print(d))))
    results.append(h('ul', { class: shelf === 'Timeline' ? 'chronology' : 'gallery' }, ...items.map(d => print(d))))
    results.scrollTop = scroll
  }
  search.oninput = theme.onchange = () => { scroll = 0; render() }
  element.addEventListener('beforetoggle', e => {
    if (e.newState === 'open') {
      render()
      if (shelf === 'Saved') void refresh()
    } else scroll = results.scrollTop
  })
  element.ontoggle = () => {
    if (element.matches(':popover-open')) results.scrollTop = scroll
    else results.replaceChildren()
  }
  return { element, nearby: () => { select('Nearby'); element.showPopover() } }
}
