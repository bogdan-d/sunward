import type { App } from '../app.ts'
import type { Discovery } from '../data/discover.ts'
import { preview, SHELVES, type Bookmark, type Shelf } from '../discovery.ts'
import { type Board, EMBER, INK, SOFT } from './board.ts'
import { caption } from './discover.ts'
import type { Guide } from './event.ts'
import type { Button } from './panel.ts'

/** One screen of large targets, or the controls for a visit. Keep only the visible pictures decoded. */
export function discoveryPanel(app: App, board: Board, pad: number, row: number) {
  const { library } = app, width = board.width - 2 * pad, top = 14 + row + 12, size = 5
  let shelf: Shelf = 'Explore', start = 0, browsing = false
  let confirming: Bookmark | undefined
  const images = new Map<Discovery, HTMLImageElement>()
  const openGuide = () => { browsing = false; confirming = undefined }
  const browse = (name: Shelf) => {
    browsing = true
    if (shelf !== name) start = 0
    shelf = name
    confirming = undefined
    if (name === 'Saved') void library.refresh()
  }

  function layout(event?: Guide) {
    const buttons: Button[] = []
    function add(i: number, col: number, columns: number, button: Pick<Button, 'text' | 'on' | 'press'>) {
      buttons.push({ x: pad + col * width / columns, w: width / columns, y: top + i * row, ...button })
    }
    const current = library.current
    const items = library.list(shelf)
    const marks = shelf === 'Saved' ? library.bookmarks : []
    const count = items.length + marks.length
    const choices = marks.length ? [...new Set([...items, ...marks.map(m => m.item)])] : items
    const replaces = app.history && choices.some(d => d.kind !== 'encounter')
    const surprise = { text: 'Surprise me', press: () => { openGuide(); void library.surprise(choices) } }
    if (event && !browsing) {
      images.clear()
      // Only the browser has room for the warning about replacing open runs.
      add(0, 0, count && !replaces ? 2 : 1, { text: '‹ Browse discoveries', press: () => browse(shelf) })
      if (count && !replaces) add(0, 1, 2, surprise)
      const rows = Math.ceil(event.actions.length / 2)
      event.actions.forEach((action, i) => add(4 + i % rows, Math.floor(i / rows), 2, action))
      const summary = current?.summary ?? ''
      return { buttons, key: event.title + event.date + summary, draw() {
        board.line(event.title, pad + 22, top + 1.65 * row, 43, EMBER, width - 318)
        board.line(event.date, pad + width - 282, top + 1.65 * row, 31, SOFT, 260)
        board.paragraph(summary, pad + 22, top + 2.1 * row, 32, INK, width - 44)
      } }
    }

    SHELVES.forEach((name, i) => add(Math.floor(i / 4), i % 4, 4, { text: name, on: shelf === name, press: () => browse(name) }))
    if (count) add(1, 3, 4, surprise)
    start = Math.min(start, Math.max(0, Math.ceil(count / size) - 1) * size)
    const visible = new Set<Discovery>()
    for (let i = start; i < Math.min(start + size, count); i++) {
      const mark = marks[i], item = mark?.item ?? items[i - marks.length]!
      visible.add(item)
      let image = images.get(item)
      if (!image) {
        image = new Image()
        image.src = preview(item)
        images.set(item, image)
      }
      const y = top + (2.15 + 2 * (i - start)) * row, w = width - (mark ? 155 : 96)
      buttons.push({ x: pad, y, w, text: item.title, on: current === item,
        card: { image, caption: mark?.key[2] ?? caption(item) + '   ·   ' + item.theme },
        press: () => { openGuide(); void (mark ? library.resume(mark) : library.open(item)) },
      })
      const side = { x: pad + w, y: y + row / 2, w: width - w }
      if (mark) buttons.push({ ...side, text: confirming === mark ? 'Confirm' : 'Remove', press: () => {
        if (confirming === mark) void library.remove(mark)
        confirming = confirming === mark ? undefined : mark
      } })
      else buttons.push({ ...side, text: library.favorite(item) ? '★' : '☆', on: library.favorite(item), press: () => library.toggle(item) })
    }
    for (const item of images.keys()) if (!visible.has(item)) images.delete(item)
    const page = (delta: number) => () => { start += delta * size; confirming = undefined }
    if (start) add(13, 0, 3, { text: '‹ Previous', press: page(-1) })
    if (event) add(13, 1, 3, { text: 'Show guide', press: openGuide })
    if (start + size < count) add(13, 2, 3, { text: 'Next ›', press: page(1) })
    const label = shelf === 'Nearby' ? 'Near ' + app.world.get(library.world).body.name : shelf
    const warning = replaces ? '    ·    New dates and restored runs replace open runs' : ''
    const note = count ? label + '    ·    ' + (start + 1) + '–' + Math.min(start + size, count) + ' of ' + count + warning
      : shelf !== 'Saved' ? 'No discoveries here yet. Pick another world or browse Explore.'
      : library.unavailable ? 'Bookmarks need storage on this device.' : 'Use the star for favorites. Choose Bookmark during a visit to save the time and view.'
    return { buttons, key: note, draw() {
      if (count) board.line(note, pad + 22, top + 12.55 * row, 34, SOFT)
      else board.paragraph(note, pad + 22, top + 3 * row, 36, SOFT)
    } }
  }
  return { layout, openGuide }
}
