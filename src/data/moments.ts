import type { BodyId } from './bodies.ts'
import { LUXOR, type EclipseObserver } from '../sim/solar-eclipse.ts'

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
  gathering?: boolean
  eclipse?: EclipseObserver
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

/** In order of date. Times are UTC and start a little before the event, so it unfolds as you watch. */
export const MOMENTS: readonly Moment[] = [
  { title: 'Voyager 2 reaches Neptune', when: '1989-08-25T02:30:00Z', focus: 'voyager2', gear: 2, radii: 6.5, text: 'Twelve years after launch it skims 5,000 km over the north pole and slips into the planet’s shadow. Still the only visit Neptune has had.' },
  { title: 'Pale Blue Dot', when: '1990-02-14T04:48:00Z', focus: 'earth', from: 'voyager1', fov: 0.6, gear: 0, text: 'From 6 billion kilometres away Voyager 1 turns around and photographs home.' },
  { title: 'Comet Hale–Bopp', when: '1997-03-28T00:00:00Z', focus: 'halebopp', gear: 4, radii: 270, text: 'The great comet of the 1990s near its closest to the Sun, with both tails at full stretch.' },
  { title: 'Venus crosses the Sun', when: '2012-06-05T22:20:00Z', focus: 'sun', from: 'earth', fov: 0.85, gear: 2, text: 'Seen from Earth, Venus is a black dot on the Sun’s face. It will not happen again until 2117.' },
  { title: 'Three shadows on Jupiter', when: '2015-01-24T05:50:00Z', focus: 'jupiter', sunward: true, gear: 1, radii: 3.4, text: 'Io, Europa and Callisto all cast their shadows on the cloud tops at once. Telescopes on Earth saw it 36 minutes later, when the light arrived.' },
  { title: 'Jupiter meets Saturn', when: '2020-12-21T17:00:00Z', focus: 'jupiter', from: 'earth', fov: 0.45, gear: 1, text: 'Their closest meeting in our sky since 1623. Through a telescope both fit in one view, moons and all.' },
  { title: 'Saturn’s rings vanish', when: '2025-05-06T15:00:00Z', focus: 'saturn', gear: 2, text: 'Every 15 years the Sun shines exactly along the rings. They go dark, and moons throw long shadows across them.' },
  { title: 'A visitor from another star', when: '2025-10-03T02:00:00Z', focus: 'atlas', beside: 'mars', gear: 3, text: 'Comet 3I/ATLAS passes Mars on its only trip through our solar system.' },
  { title: 'Ring of fire', when: '2027-02-06T14:20:00Z', focus: 'earth', sunward: true, gear: 2, text: 'The Moon is too far away to cover the Sun completely. Its pale shadow crosses Chile, Argentina and the Atlantic.' },
  { title: 'Total eclipse over Egypt', when: '2027-08-02T09:52:00Z', focus: 'earth', eclipse: LUXOR, sunward: true, gear: 1, text: 'Watch the Moon’s shadow sweep across Egypt toward Arabia. Darkness lasts more than six minutes at Luxor.' },
  { title: 'Red Moon on New Year’s Eve', when: '2028-12-31T14:50:00Z', focus: 'moon', sunward: true, gear: 2, text: 'The Moon slides into Earth’s shadow and turns copper, lit only by every sunrise and sunset on Earth at once.' },
  { title: 'Apophis skims past Earth', when: '2029-04-13T20:20:00Z', focus: 'apophis', gear: 2, radii: 7, text: 'An asteroid 340 m wide passes closer than our television satellites. It will miss.' },
  { title: 'Halley’s Comet returns', when: '2061-07-20T00:00:00Z', focus: 'halley', beside: 'earth', gear: 3, text: 'Back for the first time since 1986, and this time on the same side of the Sun as Earth.' },
  { title: 'The Great Gathering', when: '2161-05-19T00:00:00Z', peak: '2161-05-19T10:50:26Z', focus: 'sun', gathering: true, gear: 3, text: 'Seen from above the Sun, all eight planets fit inside a 69° slice of the sky. Watch the two edges shift as Mercury races around the Sun.' },
]
