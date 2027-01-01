import { utToDate } from '../sim/clock.ts'
import { SCENARIOS, type Scenario } from '../sim/scenarios.ts'
import { body, systemOf, type BodyId } from './bodies.ts'
import { ENCOUNTERS, type Encounter, type EncounterId } from './encounters.ts'
import { MOMENTS, momentPeak, type Moment } from './moments.ts'

export type Discovery = {
  id: string
  title: string
  summary: string
  theme: string
  related: readonly BodyId[]
} & (
  | { kind: 'moment'; moment: Moment }
  | { kind: 'scenario'; scenario: Scenario }
  | { kind: 'encounter'; encounter: Encounter }
)

type Theme = 'Alignments' | 'Spacecraft' | 'Eclipses' | 'Small bodies' | 'Orbits' | 'Collisions' | 'Stars' | 'Black holes' | 'Deep space'
const solarEclipse: readonly BodyId[] = ['earth', 'moon', 'sun']

// Titles link to the source catalogues. Keep the IDs for saved visits and previews even if the titles change.
// The first related body is the main destination.
const cards: Record<string, [id: string, theme: Theme, related: readonly BodyId[], summary: string]> = {
  'The medieval gathering': ['gathering-1128', 'Alignments', ['sun', 'uranus', 'earth'], 'Look down on all eight planets tucked into just over 40° between Uranus and Earth.'],
  'The gathering of 1666': ['gathering-1666', 'Alignments', ['sun', 'venus', 'mars', 'earth'], 'Watch Venus draw level with Mars at one edge of the gathering while Earth marks the other.'],
  'The gathering of 1817': ['gathering-1817', 'Alignments', ['sun', 'jupiter', 'saturn'], 'Look between Jupiter and Saturn to find the other six planets in an arc just over 83° wide.'],
  Earthrise: ['earthrise', 'Spacecraft', ['moon', 'earth'], 'Ride with Apollo 8 as Earth climbs above the lunar horizon.'],
  'Voyager 2 at Jupiter': ['voyager-2-jupiter', 'Spacecraft', ['jupiter', 'voyager2'], 'Start the Grand Tour with a swing around Jupiter that sends the probe towards Saturn.'],
  'Voyager 2 at Saturn': ['voyager-2-saturn', 'Spacecraft', ['saturn', 'voyager2'], 'Sweep past the rings before the long flight to Uranus.'],
  'Voyager 2 at Uranus': ['voyager-2-uranus', 'Spacecraft', ['uranus', 'voyager2'], 'Approach Uranus as it turns a pole towards the Sun for summer.'],
  'Voyager 2 reaches Neptune': ['voyager-2-neptune', 'Spacecraft', ['neptune', 'voyager2'], 'Skim over Neptune’s north pole and slip into its shadow.'],
  'Pale Blue Dot': ['pale-blue-dot', 'Spacecraft', ['earth', 'voyager1'], 'Look back with Voyager 1 and find Earth from six billion kilometres away.'],
  'Shoemaker–Levy 9': ['shoemaker-levy-9', 'Collisions', ['jupiter'], 'Follow a train of comet fragments into Jupiter and watch the scars rotate into sunlight.'],
  'Comet Hale–Bopp': ['hale-bopp', 'Small bodies', ['halebopp', 'sun'], 'Trace both tails of the great comet as it rounds the Sun.'],
  'Venus crosses the Sun': ['venus-transit', 'Eclipses', ['venus', 'sun', 'earth'], 'From Earth, follow a black dot across the Sun during the transit of Venus.'],
  'Three shadows on Jupiter': ['jupiter-shadows', 'Eclipses', ['jupiter', 'io', 'europa', 'callisto'], 'Spot the shadows of Io, Europa and Callisto on Jupiter’s clouds at the same time.'],
  'Farewell to Pluto': ['farewell-to-pluto', 'Spacecraft', ['pluto', 'charon', 'newhorizons'], 'Pass Pluto and Charon with New Horizons, then look back for layers of blue haze.'],
  'Jupiter meets Saturn': ['great-conjunction', 'Alignments', ['jupiter', 'saturn', 'earth'], 'Fit both giants and their moons into one telescope view during the great conjunction.'],
  'Eclipse on Mars': ['eclipse-on-mars', 'Eclipses', ['mars', 'phobos', 'sun'], 'Watch the uneven silhouette of Phobos cross the Sun from Jezero Crater.'],
  'The Great American Eclipse': ['american-eclipse', 'Eclipses', solarEclipse, 'Follow the Moon’s shadow across North America and step into totality in Dallas.'],
  'The planetary parade': ['planetary-parade', 'Alignments', ['earth', 'saturn', 'uranus', 'neptune'], 'Find all seven other planets above the horizon at dusk on Tenerife, even those lost in twilight.'],
  'Saturn’s rings vanish': ['saturn-rings', 'Orbits', ['saturn', 'sun'], 'Watch long moon shadows stretch across the rings as sunlight grazes them edge on.'],
  'A visitor from another star': ['3i-atlas', 'Small bodies', ['atlas', 'mars'], 'Meet interstellar comet 3I/ATLAS as it passes Mars.'],
  'Total solar eclipse over Spain': ['spain-eclipse', 'Eclipses', solarEclipse, 'Stand in Burgos as the Sun disappears just eight degrees above the horizon.'],
  'Ring of fire': ['ring-of-fire', 'Eclipses', solarEclipse, 'Track an annular solar eclipse over South America as a rim of sunlight surrounds the Moon.'],
  'Total eclipse over Egypt': ['egypt-eclipse', 'Eclipses', solarEclipse, 'Watch the solar corona shine over Luxor for more than six minutes of totality.'],
  'Every sunset on Earth': ['every-sunset', 'Eclipses', ['moon', 'earth', 'sun'], 'See a lunar eclipse from the Moon as a red ring of air outlines Earth.'],
  'Apophis skims past Earth': ['apophis', 'Small bodies', ['apophis', 'earth'], 'Follow a 340-metre asteroid as it slips safely inside the orbits of television satellites.'],
  'Halley’s Comet returns': ['halley', 'Small bodies', ['halley', 'earth', 'sun'], 'Catch Halley on its first return since 1986, this time on Earth’s side of the Sun.'],
  'The Climb': ['the-climb', 'Stars', ['sun', 'earth', 'mercury'], 'Watch a civilisation surround the Sun with collectors and climb the Kardashev scale to Type II.'],
  'The Great Gathering': ['gathering-2161', 'Alignments', ['sun', 'saturn', 'neptune', 'mercury'], 'Watch Mercury race around the Sun as all eight planets fit inside a 69° arc.'],

  'Perfect Alignment': ['perfect-alignment', 'Alignments', ['sun', 'mercury', 'neptune'], 'Line up all eight planets, then start the clock and see how fast Mercury pulls ahead.'],
  'Planetary blackout': ['planetary-blackout', 'Eclipses', ['earth', 'sun'], 'Eclipse the entire sunlit side of Earth with a gas giant and measure the cooling.'],
  'The stolen Moon': ['stolen-moon', 'Orbits', ['moon', 'earth'], 'Steer a passing planet close enough to steal the Moon from Earth.'],
  'Two Earths': ['two-earths', 'Orbits', ['earth', 'moon'], 'Replace the Moon with a twin Earth and watch the pair orbit their shared centre of mass.'],
  'The second Moon': ['second-moon', 'Orbits', ['earth', 'moon'], 'Give Earth an inner moon and track the shifting gap between the two moons.'],
  'Jupiter awakens': ['jupiter-awakens', 'Stars', ['jupiter'], 'Give Jupiter the mass of a star and see how fast its moons must move to stay in orbit.'],
  'Saturn next door': ['saturn-next-door', 'Orbits', ['saturn', 'earth'], 'Bring the rings into Earth’s sky and see if Earth becomes a moon of Saturn.'],
  'The great bombardment': ['great-bombardment', 'Small bodies', ['earth', 'venus', 'mars', 'ceres', 'vesta'], 'Send hundreds of asteroids across Earth’s orbit and count the near misses and impacts.'],
  'The wandering Earth': ['wandering-earth', 'Orbits', ['earth', 'moon', 'sun'], 'Launch Earth and the Moon into interstellar space and watch the oceans freeze.'],
  'The invisible intruder': ['invisible-intruder', 'Black holes', ['blackhole', 'sun', 'earth'], 'Find a passing black hole by the starlight it bends and the changes in Earth’s orbit.'],
  'The double eclipse': ['double-eclipse', 'Eclipses', solarEclipse, 'Time two moons to cross the Sun in opposite directions and watch their shadows overlap.'],
  'The broken planet': ['broken-planet', 'Collisions', ['strayplanet'], 'Find out how close a rocky planet can skim a gas giant before tides tear it apart.'],
  'A thousand Suns': ['a-thousand-suns', 'Black holes', ['sun', 'blackhole', 'earth'], 'Replace the Sun with a black hole and see how much mass it takes to tear Earth apart.'],
  'Earth with rings': ['earth-with-rings', 'Orbits', ['earth'], 'Break up a low-orbiting moon and see whether the debris gathers into a new one.'],
  'Two Suns': ['two-suns', 'Stars', ['sun', 'mercury', 'venus', 'earth', 'mars'], 'Give the Sun a stellar companion and follow the inner planets under the pull of both stars.'],
  'The dying Sun': ['dying-sun', 'Stars', ['sun', 'mercury', 'venus', 'earth'], 'Age the Sun into a red giant and see which planets its expanding surface reaches.'],
  'Rogue star': ['rogue-star', 'Stars', ['sun'], 'Send a star through the Solar System and see which planets leave with it.'],
  'The giant impact': ['giant-impact', 'Collisions', ['earth'], 'Aim a Mars-sized world at Earth and turn a head-on collision into a grazing pass.'],
  'Eternal winter': ['eternal-winter', 'Orbits', ['earth', 'sun'], 'Remove the Sun and track Earth’s temperature as the oceans freeze.'],
  'Feeding the void': ['feeding-the-void', 'Black holes', ['blackhole', 'sun'], 'Skim a black hole past the Sun and watch gas spiral into an accretion disk.'],
  'Nearby supernova': ['nearby-supernova', 'Stars', ['earth'], 'Compare the flash that reaches Earth first with the blast of stellar debris that follows.'],
  'Planet formation': ['planet-formation', 'Collisions', ['sun'], 'Slow down a disk of rocky embryos and watch collisions build larger worlds.'],
  'Long orbits': ['long-orbits', 'Orbits', ['sun', 'mercury'], 'Track Mercury and its neighbours for centuries and check how well their orbits conserve energy.'],
  'Binary recoil': ['binary-recoil', 'Stars', ['sun'], 'Change the kick from a supernova and see whether the Sun keeps its companion.'],
  'Mass transfer': ['mass-transfer', 'Stars', ['sun'], 'Bring a companion star to the point where its gas spills onto the Sun.'],
  'Planetary migration': ['planetary-migration', 'Orbits', ['jupiter', 'mercury', 'venus', 'earth', 'mars'], 'Move Jupiter inwards with its moons and follow the disruption of the inner planets.'],
  'Earth without the Moon': ['earth-without-the-moon', 'Orbits', ['earth', 'moon'], 'Take away the Moon and measure the small change in Earth’s path around the Sun.'],
  'Planet Nine': ['planet-nine', 'Orbits', ['neptune', 'pluto', 'haumea', 'makemake', 'eris'], 'Add a hypothetical planet beyond Neptune and trace its pull on distant worlds.'],
  'Neptune’s ice ring': ['neptune-ice-ring', 'Orbits', ['neptune'], 'Drop an icy moon toward Neptune. Can it clear the tidal limit or will it become a ring?'],
  'Binary Venus': ['binary-venus', 'Orbits', ['venus'], 'Change the mass of Venus’s companion and follow the two planets around their common centre of mass.'],
  'Rogue gas giant': ['rogue-giant', 'Orbits', ['mars', 'sun'], 'Fly a wandering giant past Mars. Change its aim and compare the orbit it leaves behind.'],
}

const encounters: Record<EncounterId, [theme: Theme, summary: string]> = {
  lighthouse: ['Stars', 'Fly into a pulsar’s rotating beam and catch a pulse as it sweeps across the ship.'],
  heart: ['Black holes', 'Compare gravitational lensing and Doppler shifts around a supermassive black hole.'],
  nursery: ['Deep space', 'Follow the collapse of a nebula into a protostar and a dusty planet-forming disk.'],
  magnetar: ['Stars', 'Follow the magnetic loops of a neutron star as an eruption lights them up.'],
  dance: ['Stars', 'Change the masses of two merging neutron stars and compare the light of their kilonovae.'],
  orphan: ['Deep space', 'Explore a rogue planet with no sun by the light of auroras and lava fields.'],
  dying: ['Deep space', 'Travel through the expanding shells of a planetary nebula to find the white dwarf inside.'],
  collision: ['Deep space', 'Watch gravity stretch two spiral galaxies into long tidal tails as they merge.'],
  'galactic-age': ['Deep space', 'Follow settlers from star to star as a whole galaxy goes dark and climbs to Type III on the Kardashev scale.'],
}

function card(title: string) {
  const entry = cards[title]
  if (!entry) throw new Error('Missing discovery for ' + title)
  const [id, theme, related, summary] = entry
  return { id, title, theme, related, summary }
}

export const DISCOVERIES: readonly Discovery[] = [
  ...MOMENTS.map((moment): Discovery => ({ ...card(moment.title), kind: 'moment', moment })),
  ...SCENARIOS.map((scenario): Discovery => ({ ...card(scenario.name), kind: 'scenario', scenario })),
  ...ENCOUNTERS.map((encounter): Discovery => {
    const { id, title } = encounter, [theme, summary] = encounters[id]
    return { id, title, theme, summary, related: [], kind: 'encounter', encounter }
  }),
]

export const TIMELINE: readonly Discovery[] = DISCOVERIES.filter(d => d.kind === 'moment')
  .sort((a, b) => momentPeak(a.moment) - momentPeak(b.moment))

/** Show visits to this world first, then events that involve it, then the rest of its family. */
export function nearby(id: BodyId): Discovery[] {
  const host = systemOf(id)
  const rank = ({ related }: Discovery) => related[0] === id ? 0 : related.includes(id) ? 1 : related[0] === host ? 2 : 3
  return DISCOVERIES.filter(d => d.related.some(other => systemOf(other) === host)).sort((a, b) => rank(a) - rank(b))
}

const date = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' })
const words = (s: string): string[] => s.toLowerCase().normalize('NFD').replace(/[\p{M}'’]/gu, '').match(/[a-z0-9]+/g) ?? []

function keywords(d: Discovery) {
  if (d.kind === 'scenario') return ['experiment', d.scenario.description, ...d.scenario.parameters.map(p => p.label)]
  if (d.kind === 'encounter') return [d.encounter.description, ...d.encounter.views.map(([name]) => name), ...d.encounter.choices ?? []]
  const m = d.moment, at = utToDate(momentPeak(m))
  const terms = [m.text, m.when.slice(0, 10), at.toISOString().slice(0, 10), date.format(at)]
  if (m.eclipse) terms.push('total solar eclipse', m.eclipse.name, ...(m.track ?? []).map(([name]) => name))
  if (m.flyby) terms.push(m.focus === 'voyager2' ? 'Grand Tour flyby' : 'flyby')
  if (m.gathering) terms.push('alignment')
  return terms
}

export function matches(d: Discovery, query: string): boolean {
  const terms = words(query)
  if (!terms.length) return true
  const names = d.related.flatMap(id => [id, body(id).name])
  const text = words([d.title, d.kind, d.theme, d.summary, d.id, d.id.replaceAll('-', ''), ...names, ...keywords(d)].join(' '))
  return terms.every(term => /^\d+$/.test(term) ? text.includes(term) : text.some(word => word.startsWith(term)))
}

export function surprise(items: readonly Discovery[], lastId?: string): Discovery | undefined {
  const choices = items.filter(d => d.id !== lastId)
  return choices.length ? choices[Math.floor(Math.random() * choices.length)] : items[0]
}
