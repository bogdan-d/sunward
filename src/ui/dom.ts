type Child = Node | string | null | false
type Props<T> = { class?: string; style?: string; on?: { [K in keyof HTMLElementEventMap]?: (e: HTMLElementEventMap[K]) => void }; attr?: Record<string, string> } & Partial<Omit<T, 'style' | 'children' | 'className'>>

/** Make an element: h('button', { class: 'x', on: { click } }, 'Text'). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props<HTMLElementTagNameMap[K]> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  const { class: name, style, on, attr, ...rest } = props
  if (name) el.className = name
  if (style) el.style.cssText = style
  Object.assign(el, rest)
  for (const [k, v] of Object.entries(attr ?? {})) el.setAttribute(k, v)
  for (const [k, f] of Object.entries(on ?? {})) el.addEventListener(k, f as EventListener)
  el.append(...children.filter((c): c is Node | string => !!c))
  return el
}

/** Is this a touch screen? */
export const FINGERS = matchMedia('(pointer: coarse)').matches

/** Mark which of several buttons is the current one, for the eye and for a screen reader. */
export const mark = (el: Element, on: boolean) => (on ? el.setAttribute('aria-current', 'true') : el.removeAttribute('aria-current'))

const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 })
const three = new Intl.NumberFormat('en', { maximumSignificantDigits: 3 })

/** 1426700000 becomes "1,427 million km". */
export function distance(km: number): string {
  if (km >= 1e10) return `${three.format(km / 1e9)} billion km`
  if (km >= 1e6) return `${km >= 1e8 ? whole.format(km / 1e6) : three.format(km / 1e6)} million km`
  if (km >= 100) return `${whole.format(km)} km`
  return km >= 1 ? `${three.format(km)} km` : `${whole.format(km * 1000)} m`
}

/** 4754 seconds becomes "1 h 19 min". */
export function duration(seconds: number): string {
  if (seconds < 60) return `${three.format(seconds)} seconds`
  const minutes = seconds / 60
  if (minutes < 60) return `${whole.format(minutes)} minutes`
  const hours = Math.floor(minutes / 60)
  const rest = Math.round(minutes % 60)
  if (hours < 48) return rest ? `${hours} h ${rest} min` : `${hours} hours`
  const days = minutes / 1440
  if (days < 700) return `${days < 100 ? three.format(days) : whole.format(days)} days`
  return `${three.format(days / 365.25)} years`
}

const long = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' })
/** "26 December 2026", as the calendar of whoever is reading has it. */
export const day = (d: Date) => long.format(d)

export const number = (x: number) => three.format(x)
export const integer = (x: number) => whole.format(x)
