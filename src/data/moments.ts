import type { BodyId } from './bodies.ts'
import { dateToUt } from '../sim/clock.ts'
import { LUXOR, SPAIN, TEXAS, type EclipseObserver } from '../sim/solar-eclipse.ts'

/** A date worth travelling to, and where to stand when you get there. */
export interface Moment {
  title: string
  when: string
  text: string
  focus: BodyId
  /** speed on arrival, as a step of the time lever */
  gear: number
  /** Best instant, UTC, when the opening shot has a lead-in. */
  peak?: string
  peakLabel?: string
  gathering?: boolean
  eclipse?: EclipseObserver
  /** Stops along the central line, UT on the opening date. */
  track?: readonly [string, string][]
  /** Planet passed by the spacecraft in focus. */
  flyby?: 'jupiter' | 'saturn' | 'uranus' | 'neptune' | 'pluto'
  scene?: 'parade' | 'phobos' | 'earthrise' | 'sunsets' | 'impact' | 'climb'
  /** look at the focus from this body, at true scale */
  from?: BodyId
  /** field of view for looking from somewhere, degrees */
  fov?: number
  /** stand between the Sun and the focus */
  sunward?: boolean
  /** another world to keep in the picture */
  beside?: BodyId
  /** drawn distance in radii of the focus */
  radii?: number
}

/** Local eclipse maximum, modelled closest approach or the instant of an exposure. */
export function momentPeak(m: Moment) {
  return m.eclipse?.peak ?? dateToUt(Date.parse(m.peak ?? m.when))
}

/** In order of date. Times are UTC and start a little before the event, so it unfolds as you watch. */
export const MOMENTS: readonly Moment[] = [
  { title: 'The medieval gathering', when: '1128-04-17T17:00:00Z', peak: '1128-04-18T03:28:02Z', focus: 'sun', gathering: true, gear: 3, text: 'All eight planets fit inside 41°. It is 11 April 1128 in the Julian calendar, 18 April on this clock. The positions of small bodies this far back are uncertain.' },
  { title: 'The gathering of 1666', when: '1666-09-19T03:00:00Z', peak: '1666-09-19T13:32:16Z', focus: 'sun', gathering: true, gear: 3, text: 'Venus draws level with Mars at one edge. Earth marks the other. Together they bound an arc just under 85° wide.' },
  { title: 'The gathering of 1817', when: '1817-06-09T12:00:00Z', peak: '1817-06-09T22:41:19Z', focus: 'sun', gathering: true, gear: 3, text: 'Jupiter and Saturn bracket this gathering. Compare the other dates to see how much of a circle the eight planets need.' },
  { title: 'Earthrise', when: '1968-12-24T16:38:06Z', peak: '1968-12-24T16:39:39.767Z', focus: 'moon', scene: 'earthrise', gear: 0, text: 'Ride with Apollo 8 on its fourth orbit. This reconstruction follows the photographs through a steady window at 5× magnification. Cloud cover and fine craters are illustrative.' },
  { title: 'Voyager 2 at Jupiter', when: '1979-07-09T20:00:00Z', peak: '1979-07-09T22:31:55Z', focus: 'voyager2', flyby: 'jupiter', gear: 2, radii: 6.5, text: 'First stop on the Grand Tour. Jupiter bends the spacecraft’s path toward Saturn. Follow the same probe through four flybys.' },
  { title: 'Voyager 2 at Saturn', when: '1981-08-26T01:50:00Z', peak: '1981-08-26T03:24:52Z', focus: 'voyager2', flyby: 'saturn', gear: 2, radii: 6.5, text: 'The rings sweep past as Voyager 2 closes in. Saturn sends the probe on a four-and-a-half-year journey to Uranus.' },
  { title: 'Voyager 2 at Uranus', when: '1986-01-24T16:30:00Z', peak: '1986-01-24T17:58:52Z', focus: 'voyager2', flyby: 'uranus', gear: 2, radii: 6.5, text: 'Near southern summer solstice, Uranus presents a pole to the Sun. This is the only spacecraft to have passed the planet.' },
  { title: 'Voyager 2 reaches Neptune', when: '1989-08-25T02:30:00Z', peak: '1989-08-25T03:55:35Z', focus: 'voyager2', flyby: 'neptune', gear: 2, radii: 6.5, text: 'Twelve years after launch it skims about 5,000 km over the north pole and slips into the planet’s shadow. Last stop on the Grand Tour.' },
  { title: 'Pale Blue Dot', when: '1990-02-14T04:48:00Z', peakLabel: 'Exposure', focus: 'earth', from: 'voyager1', fov: 0.6, gear: 0, text: 'From 6 billion kilometres away Voyager 1 turns around and photographs home.' },
  { title: 'Shoemaker–Levy 9', when: '1994-07-16T19:18:00Z', peak: '1994-07-18T06:50:42Z', focus: 'jupiter', scene: 'impact', gear: 1, text: 'A string of comet fragments hits Jupiter over six days. Watch for fragment G, then let Jupiter turn the scars into sunlight. Reconstructed paths, enlarged comae and illustrative plumes.' },
  { title: 'Comet Hale–Bopp', when: '1997-03-28T00:00:00Z', peak: '1997-04-01T03:10:29Z', peakLabel: 'Closest to Sun', focus: 'halebopp', gear: 4, radii: 270, text: 'The great comet of the 1990s near its closest to the Sun, with both tails at full stretch.' },
  { title: 'Venus crosses the Sun', when: '2012-06-05T22:20:00Z', peak: '2012-06-06T01:23:58Z', peakLabel: 'Mid-transit', focus: 'sun', from: 'earth', fov: 0.85, gear: 2, text: 'Seen from Earth, Venus is a black dot on the Sun’s face. It will not happen again until 2117.' },
  { title: 'Three shadows on Jupiter', when: '2015-01-24T05:50:00Z', peak: '2015-01-24T06:03:15Z', peakLabel: 'All three shadows', focus: 'jupiter', sunward: true, gear: 1, radii: 3.4, text: 'Io, Europa and Callisto all cast their shadows on the cloud tops at once. Telescopes on Earth saw it 36 minutes later, when the light arrived.' },
  { title: 'Farewell to Pluto', when: '2015-07-14T11:24:00Z', peak: '2015-07-14T11:48:26Z', focus: 'newhorizons', flyby: 'pluto', gear: 1, radii: 6.5, text: 'Fly past Pluto and Charon with New Horizons. Fifteen minutes after closest approach, look back for layers of blue haze around the crescent.' },
  { title: 'Jupiter meets Saturn', when: '2020-12-21T17:00:00Z', peak: '2020-12-21T18:16:44Z', peakLabel: 'Closest in the sky', focus: 'jupiter', from: 'earth', fov: 0.45, gear: 1, text: 'Their closest meeting in our sky since 1623. Through a telescope both fit in one view, moons and all.' },
  { title: 'Eclipse on Mars', when: '2022-04-02T10:54:23Z', peak: '2022-04-02T10:54:46Z', focus: 'mars', scene: 'phobos', gear: 0, text: 'Watch the uneven outline of Phobos cross the Sun from Jezero Crater. This magnified reconstruction follows Perseverance’s images. The terrain is illustrative.' },
  { title: 'The Great American Eclipse', when: '2024-04-08T18:14:00Z', focus: 'earth', eclipse: TEXAS, track: [['Mexico', '18:18'], ['Texas', '18:42'], ['Canada', '19:30']], gear: 1, text: 'Follow the Moon’s shadow from Mexico through Texas to Canada. Step down into Dallas for nearly four minutes of darkness.' },
  { title: 'The planetary parade', when: '2025-02-28T19:12:00Z', peak: '2025-02-28T19:25:00Z', focus: 'earth', scene: 'parade', gear: 1, text: 'All seven other planets are above the horizon at dusk on Tenerife. Saturn is lost in bright twilight. Magnify Uranus and Neptune to see these faint worlds.' },
  { title: 'Saturn’s rings vanish', when: '2025-05-06T15:00:00Z', peak: '2025-05-06T15:17:15Z', peakLabel: 'Equinox', focus: 'saturn', gear: 2, text: 'Every 15 years the Sun shines exactly along the rings. They go dark, and moons throw long shadows across them.' },
  { title: 'A visitor from another star', when: '2025-10-03T02:00:00Z', peak: '2025-10-03T04:36:24Z', peakLabel: 'Closest to Mars', focus: 'atlas', beside: 'mars', gear: 3, text: 'Comet 3I/ATLAS passes Mars on its only trip through our solar system.' },
  { title: 'Total solar eclipse over Spain', when: '2026-08-12T18:16:00Z', focus: 'earth', eclipse: SPAIN, track: [['Greenland', '17:28'], ['Iceland', '17:46'], ['Spain', '18:30']], gear: 1, text: 'The shadow sweeps from Greenland past Iceland to Spain. In Burgos the Sun is only eight degrees above the horizon at totality.' },
  { title: 'Ring of fire', when: '2027-02-06T14:20:00Z', peak: '2027-02-06T16:00:18Z', peakLabel: 'Mid-eclipse', focus: 'earth', sunward: true, gear: 2, text: 'The Moon is too far away to cover the Sun completely. Its pale shadow crosses Chile, Argentina and the Atlantic.' },
  { title: 'Total eclipse over Egypt', when: '2027-08-02T09:52:00Z', focus: 'earth', eclipse: LUXOR, track: [['Gibraltar', '08:48'], ['Egypt', '10:06'], ['Arabia', '10:42']], gear: 1, text: 'Watch the Moon’s shadow sweep across Egypt toward Arabia. Darkness lasts more than six minutes at Luxor.' },
  { title: 'Every sunset on Earth', when: '2028-12-31T14:24:00Z', peak: '2028-12-31T16:51:58Z', focus: 'moon', scene: 'sunsets', sunward: true, gear: 2, text: 'The Moon slides into Earth’s shadow and turns copper, lit only by every sunrise and sunset on Earth at once.' },
  { title: 'Apophis skims past Earth', when: '2029-04-13T20:20:00Z', peak: '2029-04-13T21:45:31Z', peakLabel: 'Closest to Earth', focus: 'apophis', gear: 2, radii: 7, text: 'An asteroid 340 m wide passes closer than our television satellites. It will miss.' },
  { title: 'Halley’s Comet returns', when: '2061-07-20T00:00:00Z', peak: '2061-07-28T17:14:51Z', peakLabel: 'Closest to Sun', focus: 'halley', beside: 'earth', gear: 3, text: 'Back for the first time since 1986, and this time on the same side of the Sun as Earth.' },
  { title: 'The Climb', when: '2046-01-01T00:00:00Z', peak: '2087-01-01T00:00:00Z', peakLabel: 'Type II', focus: 'sun', scene: 'climb', gear: 8, text: 'An optimistic future, not a forecast. Mercury is taken apart to build collectors in orbit around the Sun, and their number doubles every 14 months. New bands are drawn wider than they are.' },
  { title: 'The Great Gathering', when: '2161-05-19T00:00:00Z', peak: '2161-05-19T10:50:26Z', focus: 'sun', gathering: true, gear: 3, text: 'Seen from above the Sun, all eight planets fit inside a 69° slice of the sky. Watch the two edges shift as Mercury races around the Sun.' },
]
