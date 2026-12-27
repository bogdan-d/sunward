import type { App } from '../app.ts'
import { BODIES, moonsOf, type Body, type BodyId } from '../data/bodies.ts'
import { colorOf } from '../data/looks.ts'
import { MOMENTS } from '../data/moments.ts'
import { h, mark } from './dom.ts'

export const GROUPS: { name: string; members: (b: Body) => boolean }[] = [
  { name: 'Dwarf planets', members: (b) => b.kind === 'dwarf' },
  { name: 'Comets and asteroids', members: (b) => b.kind === 'comet' || b.kind === 'asteroid' },
  { name: 'Spacecraft', members: (b) => b.kind === 'craft' },
  { name: 'Added objects', members: (b) => b.kind === 'guest' },
]

/** Every name is set at a size that follows the world's real radius, so the list doubles as a size chart. */
const typeSize = (b: Body) => Math.max(14, 13 + (Math.log10(b.radius) - 2.7) * 8.2)

/** The index of worlds, on the left. */
export function worlds(app: App) {
  const buttons = new Map<BodyId, HTMLButtonElement>()
  const entry = (b: Body, small = false) => {
    const button = h('button', { class: 'world', style: `--size:${small ? 15 : typeSize(b)}px; --tone:${colorOf(b.id)}`, on: { click: () => void app.visit(b.id), pointerenter: () => (app.stage.hovered = b.id), pointerleave: () => (app.stage.hovered = null) } }, b.name)
    buttons.set(b.id, button)
    return button
  }
  const fold = (items: Body[]) => h('div', { class: 'fold' }, h('ul', {}, ...items.map((m) => h('li', {}, entry(m, true)))))

  const systems = BODIES.filter((b) => b.kind === 'star' || b.kind === 'planet').map((b) => {
    const moons = moonsOf(b.id)
    return h('li', { attr: { 'data-system': b.id } }, entry(b), moons.length > 0 && fold(moons))
  })
  const groups = GROUPS.map(({ name, members }) => {
    const toggle = h('button', { class: 'group', attr: { 'aria-expanded': 'false' } }, name)
    const list = BODIES.filter(members).flatMap((b) => [b, ...moonsOf(b.id)])
    const li = h('li', { attr: { 'data-group': name } }, toggle, fold(list))
    toggle.onclick = () => open(li, !li.classList.contains('open'))
    return li
  })
  const open = (li: HTMLElement, on: boolean) => {
    li.classList.toggle('open', on)
    li.querySelector('.group')?.setAttribute('aria-expanded', String(on))
    const inner = li.querySelector<HTMLElement>('.fold')
    if (inner) inner.inert = !on
  }
  const moonToggle = h('button', { class: 'group', attr: { 'aria-expanded': 'false' } }, 'Other moons')
  const displaced = h('li', { hidden: true, attr: { 'data-group': 'Other moons' } }, moonToggle, fold([]))
  moonToggle.onclick = () => open(displaced, !displaced.classList.contains('open'))
  const moonEntries = BODIES.filter((b) => b.parent).map((b) => {
    const item = buttons.get(b.id)!.parentElement!
    return { b, item, original: item.parentElement! }
  })
  const list = h('ul', { class: 'list' }, ...systems, displaced, ...groups)
  for (const li of [...systems, displaced, ...groups]) open(li, false)

  // --- finding by name ---
  const results = h('ul', { class: 'results', hidden: true })
  const field = h('input', { type: 'search', placeholder: 'Find', autocomplete: 'off', spellcheck: false, attr: { 'aria-label': 'Find a world or a moment' } })
  const everything = () => [
    ...app.world.states.map(({ body: b }) => ({ name: b.name, hint: b.parent ? `orbiting ${app.world.get(b.parent).body.name}` : '', body: b, go: () => void app.visit(b.id) })),
    ...MOMENTS.map((m) => ({ name: m.title, hint: m.when.slice(0, 4), body: null, go: () => void app.relive(m) })),
  ]
  /** Why something with a name cannot be visited, if so. */
  const missing = (b: Body | null) => (!b || app.world.get(b.id).exists ? '' : app.world.sandbox ? 'gone' : 'not launched yet')
  /** the words of a name or a question, each with a space before it */
  const plain = (s: string) => ` ${s.toLowerCase().replace(/[’'–/-]/g, ' ').trim()}`
  const close = () => {
    field.value = ''
    results.hidden = true
    list.hidden = false
  }
  const find = () => {
    const q = plain(field.value)
    const found = q.trim() ? everything().filter((e) => plain(e.name).includes(q)).filter((e) => e.body?.kind !== 'guest' || !missing(e.body)).slice(0, 9) : []
    results.hidden = !q.trim()
    list.hidden = !!q.trim()
    results.replaceChildren(
      ...(found.length
        ? found.map((e) => {
            const why = missing(e.body)
            return h('li', {}, h('button', { class: 'world', style: '--size:18px', disabled: !!why, on: { click: () => { e.go(); close(); field.blur() } } }, e.name, ' ', h('small', {}, why || e.hint)))
          })
        : [h('li', { class: 'none' }, `Nothing here is called “${field.value.trim()}”.`)]),
    )
  }
  field.oninput = find
  field.onkeydown = (e) => {
    if (e.key === 'Enter') results.querySelector<HTMLElement>('button:enabled')?.click()
  }

  const home = h('button', { class: 'home', on: { click: () => void app.overview() } }, 'Solar System')
  const element = h('nav', { class: 'worlds', attr: { 'aria-label': 'Worlds' } }, home, field, results, list)
  element.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (e.target === field || !results.hidden)) {
      close()
      field.blur()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const stops = [field, ...element.querySelectorAll<HTMLElement>('.results button:enabled, .list button')].filter((el) => el.checkVisibility() && !el.closest('[inert]'))
      stops[stops.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
    } else return
    e.preventDefault()
  })

  let shown: BodyId | null = null
  /** Bring the name of the world in view into view. */
  const reveal = () => list.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' })
  return {
    element,
    field,
    reveal,
    update() {
      const here = app.wide ? null : app.focus
      mark(home, app.wide && !app.roaming)
      for (const [id, button] of buttons) {
        const b = app.world.get(id).body
        if (button.textContent !== b.name) button.textContent = b.name
        mark(button, id === here)
      }
      const other = displaced.querySelector('ul')!
      for (const { b, item, original } of moonEntries) {
        const { body, exists } = app.world.get(b.id)
        const parent = exists && body.parent !== b.parent ? other : original
        if (parent !== item.parentElement) parent.append(item)
      }
      displaced.hidden = !other.childElementCount
      if (other.querySelector('[aria-current]')) open(displaced, true)
      const system = here && (app.world.get(here).body.parent ?? here)
      for (const li of systems) open(li, li.dataset.system === system)
      const moved = here !== shown
      if (moved) for (const li of groups) open(li, !!li.querySelector('[aria-current]'))
      // what does not exist, on this date or any more, is not on the list
      for (const [id, button] of buttons) button.parentElement!.hidden = !app.world.get(id).exists
      for (const li of groups) li.hidden = !li.querySelector('li:not([hidden])')
      const thrown = groups.at(-1)!
      open(thrown, !thrown.hidden)
      if (document.activeElement === field) find()
      if (moved) {
        shown = here
        // folds opening and closing move everything after them, so wait for that before scrolling to the name
        const settled = Promise.allSettled(list.getAnimations({ subtree: true }).map((a) => a.finished))
        void settled.then(reveal)
      }
    },
  }
}
