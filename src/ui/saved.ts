import type { App } from '../app.ts'
import { archive, unpack } from '../sim/archive.ts'
import { utToDate } from '../sim/clock.ts'
import { day, h } from './dom.ts'

const MAX_FILE_BYTES = 48 * 1024 * 1024

/** Presets and links both open paused with a fresh timeline. */
function snapshot(app: App) {
  const { layout, ...frame } = app.world.sandbox!.snapshot()
  return {
    version: 1, gear: app.clock.gear, focus: app.wide ? undefined : app.focus, cursor: 0,
    layouts: [layout], frames: [{ ...frame, layout: 0 }],
  }
}

async function snapshotLink(app: App) {
  const packed = new Blob([JSON.stringify(snapshot(app))]).stream().pipeThrough(new CompressionStream('gzip'))
  const bytes = new Uint8Array(await new Response(packed).arrayBuffer())
  return location.origin + location.pathname + '#snapshot=' + btoa(String.fromCharCode(...bytes))
}

export async function openSnapshot(app: App, encoded: string) {
  if (encoded.length > 65536) throw new Error('Oversized link')
  const bytes = Uint8Array.from(atob(encoded), (ch) => ch.charCodeAt(0))
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  const reader = stream.getReader(), decoder = new TextDecoder()
  let text = ''
  while (true) {
    const chunk = await reader.read()
    if (chunk.done) break
    text += decoder.decode(chunk.value, { stream: true })
    if (text.length > 131072) { await reader.cancel(); throw new Error('Oversized snapshot') }
  }
  const { history, gear, focus } = unpack(JSON.parse(text + decoder.decode()))
  app.load(history, gear, focus)
}

/** One transaction per user action. A save is acknowledged only after the transaction commits. */
function store<T>(mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('sunward', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('experiments')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      try {
        const tx = db.transaction('experiments', mode)
        const request = action(tx.objectStore('experiments'))
        tx.oncomplete = () => resolve(request.result)
        tx.onabort = () => reject(tx.error)
      } catch (e) { reject(e) }
      finally { db.close() }
    }
  })
}

export function saved(app: App, close: () => void) {
  const button = (text: string, click: () => void) => h('button', { type: 'button', on: { click } }, text)
  const list = h('ul', { class: 'library' })
  const info = h('p', { class: 'explain', attr: { role: 'status' } })
  const unavailable = () => info.textContent = 'Local storage unavailable. You can still use experiment files.'
  const name = h('input', { type: 'text', placeholder: 'Experiment name', maxLength: 60, attr: { 'aria-label': 'Experiment name' } })
  const data = () => archive(app.world.sandbox!, app.clock.gear, app.wide ? undefined : app.focus)
  const load = (value: unknown) => {
    const { history, gear, focus } = unpack(value)
    close()
    app.load(history, gear, focus)
  }
  async function refresh() {
    try {
      const names = await store('readonly', (s) => s.getAllKeys())
      list.replaceChildren()
      for (const key of names) {
        const open = button(String(key), async () => {
          try { load(await store('readonly', (s) => s.get(key))) }
          catch { info.textContent = 'This experiment could not be opened.' }
        })
        const remove = button('Delete', async () => {
          if (remove.textContent === 'Delete') { remove.textContent = 'Confirm delete'; return }
          try {
            await store('readwrite', (s) => s.delete(key))
            await refresh()
          } catch { unavailable() }
        })
        remove.setAttribute('aria-label', 'Delete ' + key)
        list.append(h('li', {}, open, remove))
      }
      if (!names.length) list.append(h('li', {}, 'No experiments saved here yet.'))
    } catch { unavailable() }
  }
  async function save(preset: boolean) {
    const key = name.value.trim()
    if (!key) { info.textContent = 'Give this experiment a name.'; name.focus(); return }
    try {
      const value = preset ? snapshot(app) : data()
      await store('readwrite', (s) => s.add(value, key))
      name.value = ''
      info.textContent = preset ? 'Preset saved. Open it here to start a fresh run.' : 'Saved on this device.'
      await refresh()
    } catch (e) {
      info.textContent = e instanceof DOMException && e.name === 'ConstraintError' ? 'That name is taken. Use a new name to keep both runs.' : 'Could not save here. Try exporting a file.'
    }
  }
  const saveRuns = button('Save', () => save(false))
  const savePreset = button('Save preset', () => save(true))
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true })
  file.onchange = async () => {
    const selected = file.files?.[0]
    if (!selected) return
    file.value = ''
    try {
      if (selected.size > MAX_FILE_BYTES) throw new Error()
      const value = JSON.parse(await selected.text())
      if (file.matches(':popover-open *')) load(value)
    } catch { info.textContent = 'Choose a valid Sunward experiment file under 48 MB.' }
  }
  const download = button('Export JSON', () => {
    const blob = new Blob([JSON.stringify(data())], { type: 'application/json' })
    if (blob.size > MAX_FILE_BYTES) info.textContent = 'This export exceeds the 48 MB import limit. Use Save to keep all runs on this device.'
    const a = h('a', { href: URL.createObjectURL(blob), download: (name.value.trim() || 'sunward-experiment') + '.json' })
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  })
  const link = h('input', { type: 'text', hidden: true, readOnly: true, attr: { 'aria-label': 'Snapshot link' } })
  const share = button('Copy snapshot link', async () => {
    try {
      link.value = await snapshotLink(app)
      try {
        await navigator.clipboard.writeText(link.value)
        info.textContent = 'Link copied. It opens at this moment, paused, with a fresh timeline.'
      } catch {
        link.hidden = false
        link.select()
        info.textContent = 'Copy this link to share the current moment without the timeline.'
      }
    } catch { info.textContent = 'Could not create a link. Use Export JSON to share this run.' }
  })
  void refresh()
  return h('div', { class: 'saved' },
    app.history && h('p', { class: 'explain' }, 'Save keeps all runs from ' + day(utToDate(app.history.start)) + '. Save preset keeps just this moment as a reusable starting point.'),
    app.history && h('div', {}, name, saveRuns, savePreset),
    h('div', {}, app.history && download, button('Import JSON', () => file.click()), file),
    app.history && h('div', {}, share), link,
    info, h('p', { class: 'explain' }, 'Choose a saved run to open it paused. Opening replaces the current experiment.'), list)
}
