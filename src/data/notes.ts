import type { BodyId, Template } from './bodies.ts'
import type { World } from '../sim/world.ts'

/** What the label beside each world says: one line to introduce it, then things worth repeating to a friend. */
export interface Note {
  line: string
  facts: readonly string[]
}

const CLOSE_PASS: Note = {
  line: 'The black hole pulls harder on the near side of the Sun than on the far side. Watch the star stretch.',
  facts: [
    'Try 10 minutes per second to follow the encounter.',
    'Gas moving sideways can spiral around the hole. A straight plunge leaves much less in orbit.',
  ],
}

const DISRUPTED: Note = {
  line: 'The black hole has torn the Sun apart. Some of the gas falls back and spirals into an accretion disk.',
  facts: [
    'The inner gas orbits faster. The hottest parts shine blue-white, while the cooler edges glow orange.',
    'The disk fades as the gas drains away. Reverse time to see the Sun again.',
    'The gas is illustrated. Gravity treats it and the hole as one mass.',
  ],
}

export function noteFor(id: BodyId, world: World): Note {
  if (id === world.sandbox?.holeId && world.sandbox.tide?.pull) return world.get('sun').exists ? CLOSE_PASS : DISRUPTED
  const b = world.get(id).body
  if (b.blast) return {
    line: 'The core collapsed. Light from the explosion reaches other worlds ahead of the expanding gas.',
    facts: ['The escaping shell carries away mass. Its gravity and impacts are omitted.'],
  }
  if (b.stellar) return {
    line: 'The star’s size, light and gravity change as it ages.',
    facts: ['Stellar ages and mass loss follow an approximate track. Change the aging rate in Experiment.'],
  }
  if (b.remnant === 'core') return { line: 'Part of this world broke away. Its remaining core is still in flight.', facts: [] }
  if (b.remnant === 'fragment') return { line: 'A piece of a disrupted world. Its mass includes the finer debris travelling with it.', facts: [] }
  if (world.sandbox?.disks.some((d) => d.host === id)) return {
    line: 'Debris has fed this black hole. Its accretion disk fades as the material drains inward.',
    facts: ['The hole and its disk exert gravity as one mass. The disk mass is an estimate.'],
  }
  if (world.sandbox?.rings.some((r) => r.host === id)) return {
    line: 'Orbiting debris is spreading into a ring. Some of it slowly falls back.',
    facts: ['The mass shown for this world includes its new ring.'],
  }
  if (world.sandbox) return { line: b.kind === 'guest' ? 'Added to this experiment.' : 'Moving under the gravity of the experiment.', facts: [] }
  return NOTES[id as Template]
}

export const NOTES: Record<Template, Note> = {
  sun: {
    line: 'The star at the centre. It holds 99.8% of all the mass in the solar system.',
    facts: [
      'The corona, its outer atmosphere, is far hotter than the surface: about 2 million °C.',
      'It does not turn as one piece. The equator takes about 25 days, the poles about 36.',
      'One lap around the Milky Way takes it about 230 million years.',
      'Parker Solar Probe has been dipping into the corona since 2021, at up to 700,000 km/h.',
    ],
  },
  mercury: {
    line: 'The smallest planet and the closest to the Sun, mostly an iron core under a thin shell of rock.',
    facts: [
      'From one sunrise to the next takes 176 Earth days, twice as long as its year.',
      'In some places the Sun rises, sets again, then rises a second time.',
      'Days reach 430 °C, yet polar craters that never see sunlight seem to hold ice.',
      'BepiColombo arrived in November 2026, only the second mission ever to orbit it.',
    ],
  },
  venus: {
    line: 'Nearly the same size as Earth, wrapped in clouds of sulphuric acid that never part.',
    facts: [
      'The ground is hot enough to melt lead, under about 93 times Earth’s air pressure.',
      'It spins backwards, and so slowly that one turn takes longer than its year.',
      'Fifty kilometres up, the temperature and pressure are close to those on Earth.',
      'Old radar images, looked at again in 2023, show a volcanic vent changing shape. Venus is still active.',
    ],
  },
  earth: {
    line: 'The densest planet, and the only place known to have life.',
    facts: [
      'Its inner core is about as hot as the surface of the Sun.',
      'The longest mountain range lies on the sea floor. It is four times as long as the Andes, Rockies and Himalayas combined.',
      'The coastlines, clouds and city lights here come from NASA satellites, and eclipse shadows fall where they really will.',
    ],
  },
  moon: {
    line: 'Our companion for 4.5 billion years, always showing Earth the same face.',
    facts: [
      'It moves 3.8 cm further away every year.',
      'About thirty Earths would fit in the gap between the two. Drag the scale to Real to see it.',
      'Some crater floors near the poles have not seen sunlight for billions of years, and hold ice.',
      'In 2024 Chang’e 6 brought back the first rocks ever collected on the far side.',
    ],
  },
  mars: {
    line: 'A cold desert with the tallest volcano known and a canyon as long as a continent is wide.',
    facts: [
      'Olympus Mons stands about two and a half times as high as Everest.',
      'Valles Marineris runs for about 3,870 km, enough to span the United States.',
      'In 2025 NASA reported that a rock sampled by Perseverance has features microbes could have made. Other explanations remain possible.',
      'Quakes recorded by InSight point to a solid inner core about 610 km in radius.',
    ],
  },
  phobos: {
    line: 'The larger of Mars’s two moons, a dark lump about 22 km across.',
    facts: [
      'It circles Mars three times a day, so it rises in the west and sets in the east.',
      'It sinks 1.8 m closer every century. Within about 50 million years it will hit Mars or break up into a ring.',
      'Japan’s MMX probe left in October 2026 to land here and bring a sample home.',
    ],
  },
  deimos: {
    line: 'The smaller, outer moon of Mars, smoothed over by a deep layer of dust.',
    facts: [
      'Escape speed is under 6 m/s. You could leave with a running jump.',
      'Two of its craters are named Swift and Voltaire, who both wrote about moons of Mars before any had been seen.',
    ],
  },
  ceres: {
    line: 'The largest object between Mars and Jupiter, and the closest dwarf planet.',
    facts: [
      'The bright spots in Occator crater are salts left by brine that welled up from below.',
      'Its one tall mountain, Ahuna Mons, seems to be a volcano that erupted ice.',
      'Dawn found organic compounds around the crater Ernutet.',
    ],
  },
  vesta: {
    line: 'The brightest asteroid, and the only one in the main belt often visible to the naked eye.',
    facts: [
      'A collision at the south pole left a basin about 500 km wide, nearly as wide as Vesta itself.',
      'The peak in the middle of that basin is about 20 km high, one of the tallest mountains known.',
      'Pieces of Vesta have landed on Earth as meteorites.',
    ],
  },
  apophis: {
    line: 'A 340 m asteroid that will pass closer than our television satellites on 13 April 2029.',
    facts: [
      'It will be visible to the naked eye from Europe, Africa and western Asia.',
      'Early orbits gave it a small chance of hitting us. Radar ruled that out for at least a century.',
    ],
  },
  jupiter: {
    line: 'The largest planet, more than twice as massive as all the others put together.',
    facts: [
      'It turns in under ten hours, the shortest day of any planet.',
      'The Great Red Spot is a storm wider than Earth.',
      'Beneath the clouds is the largest ocean in the solar system, made of liquid hydrogen.',
      'Juno found no crisp core, only a fuzzy one that blends into the hydrogen around it.',
    ],
  },
  amalthea: {
    line: 'A small, battered moon close in to Jupiter, often called the reddest object in the solar system.',
    facts: [
      'It is less dense than water, so it is probably a loose pile of icy rubble.',
      'From here Jupiter would fill 46 degrees of sky, about 85 times the width of our full Moon.',
      'Found in 1892, it was the last moon of a planet to be discovered by eye at a telescope.',
    ],
  },
  io: {
    line: 'The most volcanic place known, kneaded and heated by Jupiter’s gravity.',
    facts: [
      'It has hundreds of volcanoes. Some throw fountains of lava dozens of kilometres high.',
      'Loki Patera is a lake of lava about 200 km across.',
      'The colours are sulphur. The tallest plumes can top 400 km, and what falls back paints rings around the vents.',
    ],
  },
  europa: {
    line: 'A shell of ice over an ocean that may hold twice as much water as all of Earth’s.',
    facts: [
      'It is one of the smoothest worlds known, because its surface keeps being renewed.',
      'Webb found carbon on the surface that probably came up from the ocean below.',
      'Europa Clipper made its last pass of Earth on 3 December 2026. It arrives in 2030.',
    ],
  },
  ganymede: {
    line: 'The largest moon of all, wider than the planet Mercury.',
    facts: [
      'It is the only moon known to make its own magnetic field, which shapes its auroras.',
      'Its ocean may lie in layers between different kinds of ice, like a club sandwich.',
      'Europe’s Juice probe is on its way to orbit it, a first for any moon but ours.',
    ],
  },
  callisto: {
    line: 'The most heavily cratered object known in the solar system.',
    facts: [
      'The Valhalla impact left rings that spread about 1,800 km from its centre.',
      'It orbits outside Jupiter’s worst radiation, so it has been proposed as a base for explorers.',
      'Under the old, dead surface there may still be a salty ocean.',
    ],
  },
  saturn: {
    line: 'The ringed planet, and the only one less dense than water.',
    facts: [
      'The rings stretch over hundreds of thousands of kilometres, yet are mostly only about 10 m thick.',
      'They are nearly pure ice, from dust grains to boulders. The bands you see here follow the density Cassini measured.',
      'A six-sided jet stream about 30,000 km across circles the north pole.',
      'In 2026 astronomers reported that the south has a wave of its own, with ten sides.',
    ],
  },
  mimas: {
    line: 'A small ice moon with a crater a third of its width, which makes it look like the Death Star.',
    facts: [
      'The wobble of its orbit suggests a young ocean under 20 to 30 km of ice.',
      'It races around Saturn in under 23 hours.',
    ],
  },
  enceladus: {
    line: 'A brilliant little moon that sprays its hidden ocean into space.',
    facts: [
      'It reflects more light than any other body in the solar system.',
      'The spray from its south pole builds one of Saturn’s rings, the E ring.',
      'In that spray Cassini caught phosphates and complex organic molecules, and signs of hot vents on the sea floor.',
    ],
  },
  tethys: {
    line: 'Almost pure ice, split by a canyon that runs three quarters of the way around.',
    facts: [
      'The crater Odysseus is about two fifths as wide as the moon itself.',
      'Two tiny moons share its orbit, one 60 degrees ahead and one 60 degrees behind.',
    ],
  },
  dione: {
    line: 'An ice moon streaked with bright cliffs.',
    facts: [
      'The streaks were a mystery until Cassini showed them to be cliffs of ice, some hundreds of metres high.',
      'A large impact may have spun it right around, so it now shows Saturn its other face.',
      'There may be an ocean under about 100 km of ice.',
    ],
  },
  rhea: {
    line: 'Saturn’s second-largest moon, about three quarters ice and one quarter rock, with no real core.',
    facts: [
      'It has an extremely thin atmosphere of oxygen and carbon dioxide.',
      'In 2008 it was suspected of having rings of its own. Later searches found none.',
    ],
  },
  titan: {
    line: 'The only other world known to have rain, rivers and seas, all of liquid methane and ethane.',
    facts: [
      'Its air is denser than Earth’s, and the haze hides the ground. Switch to the infrared view to see through it.',
      'Huygens landed here in 2005, still the most distant landing ever made.',
      'Dragonfly, a nuclear-powered rotorcraft, is due to launch in 2028 and fly from place to place.',
    ],
  },
  hyperion: {
    line: 'A spongy, tumbling moon. More than 40% of it may be empty space.',
    facts: [
      'It tumbles chaotically. Nobody can say which way it will be facing a few months from now.',
      'Its surface carries a static charge, the first found on any body besides our Moon.',
    ],
  },
  iapetus: {
    line: 'One side is as dark as coal, the other about ten times brighter.',
    facts: [
      'A ridge up to about 20 km high runs along the equator and gives it the shape of a walnut.',
      'Giovanni Cassini could only see it on one side of Saturn, and correctly worked out why.',
      'Its tilted orbit makes it the only large moon of Saturn with a good view of the rings.',
    ],
  },
  phoebe: {
    line: 'A dark moon that orbits Saturn backwards, a sign that it was captured.',
    facts: [
      'It reflects only about 6% of the light that reaches it.',
      'Dust knocked off it forms a gigantic, nearly invisible ring around Saturn, found in 2009.',
    ],
  },
  uranus: {
    line: 'An ice giant tipped right over, so it rolls around the Sun on its side.',
    facts: [
      'At its poles, night lasts about 42 years, half of each orbit.',
      'William Herschel, who found it, wanted to call it George’s Star after the king.',
      'Webb found another moon in 2025, only about 10 km wide.',
      'Voyager 2 is still the only visitor, in 1986.',
    ],
  },
  miranda: {
    line: 'A small moon that looks stitched together from mismatched pieces.',
    facts: [
      'Verona Rupes, about 20 km high, is the tallest cliff known. A dropped rock would take about ten minutes to land.',
      'Voyager 2 saw only the southern half of this and Uranus’s other moons. The north shown here is a guess.',
    ],
  },
  ariel: {
    line: 'The brightest of Uranus’s large moons, with the youngest surface.',
    facts: [
      'Its cracks and canyons suggest that it had, or still has, an ocean under the ice.',
      'William Lassell, who found it, paid for his telescopes with a fortune made brewing beer.',
    ],
  },
  umbriel: {
    line: 'The darkest of Uranus’s large moons, with one puzzling bright ring.',
    facts: [
      'The ring, about 140 km across, may be carbon dioxide ice caught in a cold crater.',
      'It reflects only about 16% of the light that reaches it.',
    ],
  },
  titania: {
    line: 'The largest moon of Uranus, named after Shakespeare’s queen of the fairies.',
    facts: [
      'Its fault valleys run for up to about 1,600 km.',
      'It may still keep a thin ocean between its ice and its rock.',
    ],
  },
  oberon: {
    line: 'The outermost large moon of Uranus, old, cratered and slightly red.',
    facts: [
      'A mountain about 6 km tall stands out on its edge in Voyager’s pictures.',
      'Only about 40% of it has ever been photographed.',
    ],
  },
  neptune: {
    line: 'The farthest planet, a blue ice giant with the fastest winds of all, about 2,100 km/h.',
    facts: [
      'It was found by calculation. In 1846 astronomers looked where the numbers said, and saw it that same night.',
      'It completed its first orbit since then only in 2011.',
      'Famous photographs show it a deep blue. That was exaggerated, and the real colour is closer to this.',
      'Deep inside, the pressure may split methane apart and rain diamonds.',
    ],
  },
  proteus: {
    line: 'A dark, oddly box-shaped moon, almost large enough for gravity to pull it round.',
    facts: ['Dark and close to Neptune’s glare, it went unseen until Voyager 2 flew past in 1989.', 'It circles Neptune in about 27 hours.'],
  },
  triton: {
    line: 'The only large moon that orbits backwards, almost certainly captured by Neptune.',
    facts: [
      'Voyager 2 caught geysers erupting here in 1989.',
      'At about −235 °C it is one of the coldest worlds in the solar system.',
      'Tides are pulling it inwards. Billions of years from now it may break up into a ring.',
    ],
  },
  nereid: {
    line: 'A small moon on one of the most stretched orbits of any moon.',
    facts: [
      'One lap of Neptune takes it about 360 days, nearly an Earth year.',
      'Webb’s view of it suggests a survivor from Neptune’s first family of moons.',
    ],
  },
  pluto: {
    line: 'A dwarf planet of nitrogen plains and mountains of water ice, under a thin blue haze.',
    facts: [
      'The bright heart is a sheet of nitrogen ice that slowly churns and wipes out its craters.',
      'It crosses inside Neptune’s orbit, but the two can never meet.',
      'New Horizons saw one side in detail in 2015. The other is known only from blurry images.',
      'Venetia Burney, aged eleven, suggested the name.',
    ],
  },
  charon: {
    line: 'Half as wide as Pluto, so large that the two circle a point in the space between them.',
    facts: [
      'Seen from Pluto it never rises or sets.',
      'The reddish cap at its north pole is gas that escaped from Pluto, frozen and cooked into tar.',
    ],
  },
  nix: { line: 'A small, tilted moon of Pluto.', facts: ['It spins backwards compared with the way it circles Pluto.', 'The initials of Nix and Hydra honour New Horizons.'] },
  hydra: {
    line: 'Pluto’s outermost moon, bright with nearly pure ice.',
    facts: ['It spins about once every ten hours, on an axis that wanders.', 'Its two-lobed shape suggests that two smaller moons merged.'],
  },
  haumea: {
    line: 'A dwarf planet that spins every four hours, so fast that it has stretched into an egg.',
    facts: [
      'Its ring was found in 2017, when it passed in front of a star.',
      'A family of icy fragments follows similar orbits, probably debris from an old collision.',
    ],
  },
  makemake: {
    line: 'A reddish dwarf planet beyond Neptune, named after the creator god of Rapa Nui.',
    facts: ['It was found just after Easter, so its discoverers nicknamed it Easterbunny.', 'In 2025 Webb detected methane gas glowing above it.'],
  },
  eris: {
    line: 'The dwarf planet whose discovery cost Pluto its place among the planets.',
    facts: [
      'It is named after the Greek goddess of discord.',
      'It reflects almost all the light that hits it, probably because its air has frozen into fresh frost.',
      'It turns once every 16 days, face to face with its moon Dysnomia.',
    ],
  },
  halley: {
    line: 'The first comet known to come back. The next visit is in July 2061.',
    facts: [
      'It passed the far end of its orbit in December 2023 and has turned back towards us.',
      'Its nucleus is darker than coal.',
      'The visit of 1066 is stitched into the Bayeux Tapestry.',
      'Two meteor showers a year, the Eta Aquariids and the Orionids, are dust it left behind.',
    ],
  },
  encke: {
    line: 'It rounds the Sun every 3.3 years, sooner than any other bright comet. It is on its way in now.',
    facts: ['It passes closest to the Sun on 10 February 2027, inside the orbit of Mercury.', 'The Taurid meteors each autumn come from its trail.'],
  },
  halebopp: {
    line: 'The great comet of 1997, visible to the naked eye for a record 18 months.',
    facts: [
      'Two amateurs found it on the same night in 1995, while it was still beyond Jupiter.',
      'Besides gas and dust it had a third tail, made of sodium.',
      'It is due back around the year 4385.',
    ],
  },
  atlas: {
    line: 'The third visitor from another star ever seen, passing through once and never returning.',
    facts: [
      'It was discovered on 1 July 2025 and swung past the Sun at the end of October that year.',
      'It arrived at about 58 km/s, far too fast for the Sun to hold.',
    ],
  },
  straycomet: {
    line: 'You threw this one. It is too light to disturb anything, so watch what the planets do to it.',
    facts: ['A close pass by Jupiter can swing it out of the solar system, or drop it into the Sun.'],
  },
  strayplanet: {
    line: 'You threw this one. It is 50% wider than Earth and five and a half times as heavy.',
    facts: ['Its pull is weak next to the Sun’s. It takes a close encounter, or many years, to upset a neighbour.'],
  },
  reddwarf: {
    line: 'You threw this one. It is a star with 15% of the Sun’s mass, the most common kind there is.',
    facts: ['Passing outside Neptune it does little lasting harm. Passing among the planets it reshapes every orbit.', 'In reality a star comes within a light-year of the Sun about once in half a million years.'],
  },
  blackhole: {
    line: 'You threw this one. It has ten times the Sun’s mass, packed into a ball 60 km across.',
    facts: ['It does not suck things in from afar. From a distance it pulls exactly like a star of the same mass.', 'Its gravity bends the light of the stars behind it into a ring.'],
  },
  voyager1: {
    line: 'The farthest thing people have ever made. In November 2026 it became the first to be a full light-day from Earth.',
    facts: [
      'A radio command now takes a day to arrive, and the answer another day to come back.',
      'It crossed into interstellar space in 2012.',
      'Looking back in 1990, it photographed Earth as a dot smaller than one pixel.',
      'It carries a gold-plated record of sounds and pictures from home.',
    ],
  },
  voyager2: {
    line: 'The only spacecraft to have visited Uranus and Neptune.',
    facts: [
      'It discovered ten moons at Uranus alone.',
      'It entered interstellar space in November 2018.',
      'In 2023 a wrong command turned its antenna away from Earth. Engineers got through by shouting.',
    ],
  },
  newhorizons: {
    line: 'The first spacecraft to reach Pluto, in July 2015.',
    facts: [
      'It left Earth faster than anything before it, at about 16 km/s.',
      'It went on to pass Arrokoth, the most distant world ever seen up close.',
      'It carries some of the ashes of Clyde Tombaugh, who discovered Pluto.',
    ],
  },
  pioneer10: {
    line: 'The first spacecraft through the asteroid belt and the first to pass Jupiter.',
    facts: ['It was built to last 21 months and stayed in touch for more than 30 years.', 'It is drifting towards the star Aldebaran, about two million years away.'],
  },
  pioneer11: {
    line: 'The first spacecraft to fly past Saturn, in 1979.',
    facts: [
      'Both Pioneers slowed down slightly more than expected. After years of puzzling, the cause turned out to be their own heat.',
      'Contact was lost in 1995.',
    ],
  },
}
