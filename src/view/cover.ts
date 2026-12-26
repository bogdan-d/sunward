/**
 * One disc partly in front of another, whose radius is 1: how much of the far one still shows, and how far the middle of
 * what shows lies from its centre, on the side away from the near one. `r` is the near one's radius, `d` the distance
 * between their centres.
 */
export function cover(d: number, r: number): { seen: number; aside: number } {
  if (d >= 1 + r) return { seen: 1, aside: 0 }
  // add up strips across the line between the two centres
  const strips = 40
  let whole = 0, left = 0, moment = 0
  for (let i = 0; i < strips; i++) {
    const u = ((i + 0.5) / strips) * 2 - 1
    const full = Math.sqrt(1 - u * u), shows = full - Math.min(full, Math.sqrt(Math.max(0, r * r - (u - d) ** 2)))
    whole += full
    left += shows
    moment -= u * shows
  }
  return { seen: left / whole, aside: left > 0 ? moment / left : 1 }
}
