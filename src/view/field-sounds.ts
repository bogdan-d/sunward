/** Wind on a helmet, grit ticking against it, the still air of a cave, and a small drone with its scanner. */
export function fieldSounds() {
  const hz = 24000, wave = new Float32Array(hz * 10)
  /** Filter the same noise twice and keep the second pass, so that a loop closes without a seam. */
  const loop = (from: number, seconds: number, sample: (noise: number, i: number) => number) => {
    const noise = Float32Array.from({ length: seconds * hz }, () => Math.random() - .5)
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < noise.length; i++) wave[from * hz + i] = sample(noise[i]!, i)
  }
  let low = 0, mid = 0, air = 0
  loop(0, 4, noise => {
    air += .24 * (noise - air)
    mid += .078 * (noise - mid)
    low += .016 * (mid - low)
    return 3.4 * (mid - low) + .22 * (air - mid)
  })
  const hits = Float32Array.from({ length: hz * 3 }, () => Math.random() < .0028 ? .15 + .85 * Math.random() ** 3 : 0)
  let tick = 0, dull = 0
  loop(4, 3, (noise, i) => {
    tick = Math.max(tick * .986, hits[i]!)
    dull += .42 * (noise - dull)
    return tick * (1.3 * (noise - dull) + .5 * dull)
  })
  let cave = 0, floor = 0
  loop(7, 1, noise => {
    cave += .03 * (noise - cave)
    floor += .009 * (cave - floor)
    return 4 * (cave - floor)
  })
  let wash = 0
  loop(8, 1, (noise, i) => {
    const a = i * Math.PI * 2 / hz
    wash += .3 * (noise - wash)
    // Four rotors slightly out of step beat against each other.
    let rotors = 0
    for (const f of [181, 184, 189, 193]) rotors += Math.sin(f * a) + .42 * Math.sin(2 * f * a + f) + .2 * Math.sin(5 * f * a)
    return .09 * rotors + .3 * wash
  })
  // A shutter tick, then a rasping sweep of the scanner.
  let rasp = 0
  for (let i = 0; i < hz; i++) {
    const t = i / hz, u = t - .06
    rasp += .5 * (Math.random() - .5 - rasp)
    wave[9 * hz + i] = Math.exp(-190 * t) * rasp * 1.4 + (u <= 0 ? 0 : Math.min(1, u * 40) * Math.exp(-6.5 * u)
      * rasp * (.5 + .5 * Math.sin(2 * Math.PI * (94 * u - 38 * u * u))))
  }
  return { wave, hz }
}
