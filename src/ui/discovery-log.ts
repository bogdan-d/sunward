import { beyondNow } from '../sim/beyond.ts'
import { discoveries } from '../sim/discoveries.ts'
import { loadStars } from '../view/catalogue.ts'

const KEY = 'sunward-stars-v1'
let started = false

/** Bring back what the pilot found before, and keep what comes. It lasts until the page is closed if the browser cannot store it. */
export function keepDiscoveries() {
  if (started) return
  started = true
  try { discoveries.load(JSON.parse(localStorage.getItem(KEY) ?? 'null')) } catch { /* start with an empty log */ }
  beyondNow()
  // Another tab writes the same log. Each keeps up with the other, so that neither loses what it does not know.
  window.addEventListener('storage', ({ key, newValue }) => { if (key === KEY) try { discoveries.load(JSON.parse(newValue ?? 'null')); beyondNow() } catch { /* not a log */ } })
  discoveries.onNeed = () => void loadStars().catch(() => { /* leads wait until it can be loaded */ })
  let waiting = false
  discoveries.onChange = () => {
    if (waiting) return
    waiting = true
    setTimeout(() => {
      waiting = false
      try { localStorage.setItem(KEY, JSON.stringify(discoveries.save())) } catch { /* until the page is closed */ }
    }, 300)
  }
}
