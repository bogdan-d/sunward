# Sunward exploration plan

**All five phases implemented.** Discover brings together 28 dated Moments, 31 scenarios and nine encounters. The two physical Quest 3 checks remain open below.

These phase numbers belong to exploration. See the [project checklist](../FOLLOWUP.md) for flight, physics and combat work.

## What the pilot can explore

- **Moments** recreate observed or predicted events at a particular date and place. Give each a good starting view, enough lead time to see the event unfold and a way to jump to the peak.
- **Scenarios** let the pilot change the starting conditions and see what the simulation produces. Keep hypothetical setups clearly labelled and separate from the real timeline.
- **Encounters** let the pilot visit unusual environments in person, especially from the cockpit in VR. Explain which effects are simulated and which are visual approximations.

Sunward started with [13 Moments](../src/data/moments.ts) and [16 scenarios](../src/sim/scenarios.ts). The catalogue uses the same flight controls and experiment timeline as the rest of the app.

## Phase 1 — Rare celestial events

### 1A — The great planetary alignment

Measure the smallest sector containing all eight planets as seen from above the Sun. Reuse this view for the 1128, 1666 and 1817 Moments in Phase 2. The 2025 parade shows how the planets appear in Earth’s sky.

- [x] **The Great Gathering · 19 May 2161.** Add a Moment showing all eight planets from above the Sun. Highlight the smallest sector containing their directions and show its angle. A daily scan of Sunward’s positions from 1600 through 2399 found a minimum of about 69°, consistent with [Planetarian, March 1996](https://cdn.ymaws.com/www.ips-planetarium.org/resource/resmgr/planetarian/v25n1-March1996.pdf#page=16).
- [x] **Perfect Alignment.** Add a separate experiment that puts all eight planets in one straight line on the same side of the Sun. Preserve their distances and orbital speeds, rotate their velocities with them and keep each planet’s moons together.
- [x] **Make it exact.** Let the pilot move from the dated Moment into the experiment, advance time to see the planets separate and compare the outcome with the original arrangement.
- [x] **Viewpoints.** Offer an overhead view, a view looking down the line from beyond Neptune and free flight between planets. Switching views keeps the current instant, speed and pause state.
- [x] **Check the geometry.** Verify the measured sector at the real date and the straight line at the experiment’s start. Check that replay reproduces the setup and returning to the real timeline restores the original orbits.

### 1B — The eclipse experience

- [x] **Total eclipse over Egypt · 2 August 2027.** Extend the existing Moment. Watch the Moon’s shadow cross Earth, stand in Luxor as the sky darkens and the corona appears, follow the shadow aboard the ship or look back from the Moon.
- [x] **Switch perspectives.** Keep all observers on the same clock. Let the pilot jump to first contact, totality and the return of sunlight, then replay from another viewpoint.
- [x] **Planetary blackout.** Add a hypothetical gas giant crossing between the Sun and Earth. Adjust its size, distance and speed. Start with a Jupiter-sized body about five million kilometres from Earth and a central crossing that puts the entire dayside in shadow.
- [x] **Follow the consequences.** Compare shadow coverage, time in darkness, temperature and changes to Earth’s orbit across runs.
- [x] **Check the distinction.** Compare the real shadow with [NASA’s predicted eclipse path](https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE2027Aug02Tpath.html). Confirm the experimental shadow can cover the whole dayside and that moving the giant off centre can produce a partial eclipse.

## Phase 2 — More historical and future Moments

Build on the 2161 Moment from 1A and the eclipse viewpoints from 1B. Give each event below its own catalogue entry. Reuse existing trajectories where available. For each new Moment, verify the event time, observer position and viewing direction. Label reconstructed views and identify any missing trajectory or surface data.

- [x] **The medieval gathering · 11 April 1128 (Julian calendar).** Show all eight planets inside a sector about 40° wide. The [clock](../src/sim/clock.ts) now starts in 1100. The Julian date corresponds to 18 April in the proleptic Gregorian calendar.
- [x] **The gathering of 1666 · 19 September 1666.** Show all eight planets inside an 84.6° sector and highlight the two planets defining its edges.
- [x] **The gathering of 1817 · 9 June 1817.** Show the 83.2° sector and let the pilot compare it with the 1666 and 2161 gatherings from the same overhead view.
- [x] **Earthrise · 1968.** Follow Apollo 8 as Earth rises above the lunar horizon.
- [x] **Voyager’s Grand Tour.** Follow Voyager 2 past Jupiter, Saturn, Uranus and Neptune. Connect the existing Neptune Moment to the other flybys.
- [x] **Shoemaker–Levy 9 · 1994.** Follow the comet fragments into Jupiter and watch the impact scars rotate into view.
- [x] **Farewell to Pluto · 2015.** Fly with New Horizons past Pluto and Charon, then look back at the sunlit layers of Pluto’s atmosphere.
- [x] **Eclipse on Mars · 2022.** Watch the irregular silhouette of Phobos cross the Sun from the surface near Perseverance.
- [x] **The Great American Eclipse · 2024.** Follow the path of totality across North America and switch between ground and orbital views.
- [x] **The planetary parade · 28 February 2025.** Show [all seven other planets](https://www.space.com/watch-planetary-parade-february-2025-online-free-today) in Earth’s evening sky. Offer magnification for the faint planets, then pull back to see their actual positions around the Sun.
- [x] **Total solar eclipse · 12 August 2026.** Follow [the path of totality](https://science.nasa.gov/svs/map-of-the-august-12-2026-total-solar-eclipse/) across Greenland, Iceland and Spain. Switch between the moving shadow in orbit and the eclipse low in the sky from Spain.
- [x] **Every sunset on Earth · 2028.** Extend the New Year’s Eve lunar eclipse with a view from the Moon. Watch Earth hide the Sun while a red rim of atmosphere remains visible.

### Sources and limits of the reconstructions

- **Gatherings.** The [published grouping](https://cdn.ymaws.com/www.ips-planetarium.org/resource/resmgr/planetarian/v25n1-March1996.pdf#page=16) uses a Julian date in 1128. At JD 2133160.64446759, [Horizons](https://ssd.jpl.nasa.gov/horizons/manual.html) reports 11 April. The [checks](../test/moments.test.ts) compare all four sectors with DE441 heliocentric vectors in the J2000 ecliptic frame. Sunward’s simulated widths at peak are 40.21°, 84.64°, 83.20° and 68.96°. Small-body positions in earlier centuries are uncertain.
- **Spacecraft.** [Voyager 2](https://science.nasa.gov/mission/voyager/voyager-2/) and [New Horizons](https://science.nasa.gov/image-detail/amf-pia20038/) use the project's sampled JPL tracks. Closest approaches are minima of the interpolated tracks. Haze layers, textures and contrast are illustrative. In VR the observer moves closer along the spacecraft’s sightline.
- **Jupiter.** [Chodas and Yeomans, Tables 4–6](https://doi.org/10.1017/S025292110011543X) supply entry estimates for 21 fragments. J and M have no independent orbital solutions. Subtracting light travel time gives the time at Jupiter. Approaches are two-body estimates. The comae are enlarged and the plumes and [impact scars](https://science.nasa.gov/resource/two-comet-shoemaker-levy-9-impact-sites-on-jupiter-1994/) are illustrative.
- **From the Moon.** [Apollo 8](https://science.nasa.gov/svs/earthrise-in-4k/) follows a short reconstructed arc at 110 km altitude with a steady 5× window, modern cloud maps and supplemented crater detail. During the [2028 lunar eclipse](https://eclipse.gsfc.nasa.gov/LEplot/LEplot2001/LE2028Dec31T.pdf), a local [Horizons](https://ssd.jpl.nasa.gov/horizons/app.html) fit for 0° N, 0° E covers 13:52–19:52 UT. Earth hides the Sun there from 15:43 to 18:06 UT. The global peak occurs at 16:51:58 UT. The rim illustrates refraction.
- **Mars.** The local trajectory and silhouette of Phobos are fitted to seven [Perseverance frames](https://planetarydata.jpl.nasa.gov/img/data/mars2020/mars2020_mastcamz_ops_raw/data/sol/00397/ids/edr/zcam/) at 18.47° N, 77.45° E, sol 397. The pass lasts about 35 seconds in the reconstruction. It is independent of the approximate Phobos orbit in the general view.
- **Earth.** Ground views use NASA GSFC eclipse elements at Dallas, Burgos and Luxor, with reconstructed horizons and magnified discs. Orbital stops follow the [2024](https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE2024Apr08Tpath.html), [2026](https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE2026Aug12Tpath.html) and [2027](https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE2027Aug02Tpath.html) paths. The [2025 evening parade](https://science.nasa.gov/solar-system/skywatching/whats-up-february-2025-skywatching-tips-from-nasa/) uses a geometric horizon at [Teide Observatory](https://www.iac.es/en/observatorios-de-canarias/teide-observatory). Markers include planets lost in twilight.

## Phase 3 — New experimental scenarios

Give each scenario adjustable conditions, repeatable starting states, replay and a way to compare alternative outcomes. Let pilots enter the scene with their ship.

- [x] **The stolen Moon.** Vary a passing planet’s speed and course to see whether the Moon stays with Earth, escapes or changes hosts.
- [x] **Two Earths.** Put two Earth-sized worlds in orbit around their common centre of mass as they travel around the Sun.
- [x] **The second Moon.** Add a large moon and explore overlapping eclipses and orbital disturbances.
- [x] **Jupiter awakens.** Increase Jupiter’s mass through the brown dwarf and stellar regimes. Follow the changes in light, heat and orbits.
- [x] **Saturn next door.** Bring Saturn close enough to dominate Earth’s sky and follow the gravitational effects.
- [x] **The great bombardment.** Disturb the asteroid belt and track hundreds of incoming objects, close passes and impacts.
- [x] **The wandering Earth.** Eject Earth from the Solar System and follow its journey into interstellar darkness.
- [x] **The invisible intruder.** Find a passing black hole by watching the stars behind it bend and nearby orbits change.
- [x] **The double eclipse.** Adjust two moons’ orbits until both cross the Sun together. Show the shadows from space and the overlapping silhouettes from the ground.
- [x] **The broken planet.** Send a rocky world close to a gas giant and follow tidal breakup, surviving fragments and debris.
- [x] **Neptune’s ice ring.** Vary the density and periapsis of a moon of ice. Compare a surviving moon with a debris arc that spreads around the planet.
- [x] **Binary Venus.** Move a pair’s centre of mass across the surface of Venus by changing Cinder’s mass and distance.
- [x] **Rogue gas giant.** Send a giant past Mars, then compare the remaining moons and the change in Mars’s orbit.

### Running and comparing experiments

**Adjust setup** keeps the initial year and all selected parameters. Change one value, choose **Start as a new run**, then **Compare runs**. Both readings refer to the displayed instant. An earlier recording stops at its last sample. The app can seek ahead to a crossing or another milestone without changing the speed lever. **Take the helm** copies the current state and leaves the experiment at the dock. **Restart** restores the starting frame.

- **Orbits.** The [initial conditions](../src/sim/perturbations.ts) use the selected date, positions in kilometres and velocities in km/s. The equal Earths start at their greatest separation. The stolen Moon’s offset describes the incoming straight line before gravitational deflection. Capture is the solver’s current binding estimate and can change again.
- **Planet pairs.** The [three additional setups](../src/sim/exotic.ts) use the same gravity, tides and collision model. Rime starts at its farthest point from Neptune. Cinder and Venus share the original position and velocity of Venus at their centre of mass. Shared centre uses a single local scale for both radii, the separation and the two orbits, even with the rest of the system in Model. The curves divide the instantaneous relative orbit by mass. Nomad’s closest approach is the requested two-body periapsis. The Sun and other bodies can shift the actual distance. The escape reading compares Mars’s instantaneous speed relative to the Sun with the local two-body escape speed. It can change during the flyby.
- **Heat.** Jupiter’s radius and effective temperature come from a few five-billion-year points in [COND03](https://perso.ens-lyon.fr/isabelle.baraffe/COND03_models) and [BHAC15](https://perso.ens-lyon.fr/isabelle.baraffe/BHAC15dir/BHAC15_iso.2mass), with rounded Jupiter masses. The experiment changes mass instantly. It models heating from the new light source and orbital changes, with no simulation of ignition. A full speed boost scales each moon’s relative velocity by the square root of the ratio of the two-body gravitational parameters.
- **Dark objects.** The visitor’s nominal perihelion and speed at infinity set an incoming two-body hyperbola. Gravity from the other planets also contributes during the run. The point lens is enlarged for visibility. Desktop rendering warps the background image, while the headset deflects the star directions and Milky Way in each eye.
- **Tides.** A rocky world the size of Mars meets a separate giant with Jupiter’s radius and adjustable mass. The solver follows massive fragments, a surviving core when present and any bound ring. Fine dust illustrates the debris streams.
- **Bombardment.** The [swarm](../src/sim/bombardment.ts) sends 384 massless asteroids from the belt on deliberately Earth-crossing orbits. Solar gravity alone governs their motion. A close pass comes within a million kilometres of the centre of Venus, Earth or Mars. Impacts are counted separately and end the track. Predictions use the unaltered planet positions for two years, even after further edits. Impacts leave the planet unchanged.
- **The double eclipse.** The [observer](../src/sim/double-eclipse.ts) rotates with Earth at 8° S, 14° W. The Moon and Iris orbit in opposite directions. The view magnifies the discs up to 28× and illustrates a sea horizon. Both the local and planetary readings count the overlap once. The planetary heating calculation samples the solar disc where both shadows graze the limb.

## Phase 4 — Extraordinary universe encounters

Coordinate these destinations with [cosmic physics](../FOLLOWUP.md#cosmic-physics) and [exploration beyond the Solar System](adventures.md#phase-17--beyond-the-solar-system). Give each encounter a useful starting view and a route to explore from the ship.

- [x] **The lighthouse.** Approach a pulsar and watch its rotating beams sweep across the ship.
- [x] **The dark heart.** Explore a supermassive black hole, its accretion disk, distorted star field and jets.
- [x] **The stellar nursery.** Fly through a nebula among young stars and protoplanetary disks.
- [x] **The magnetar.** Visualise the magnetic field and witness energetic outbursts.
- [x] **The final dance.** Follow two neutron stars through inspiral, merger and a kilonova.
- [x] **The orphan world.** Explore a starless planet by the light of auroras, volcanic activity and distant stars.
- [x] **The dying star.** Fly through expanding shells of a planetary nebula around a white dwarf.
- [x] **The galactic collision.** Watch two galaxies merge over millions of simulated years and move between overview and local views.

### Encounter models and limits

The [nine illustrations](../src/data/encounters.ts) run on a separate, reversible playback clock. Neither starting a visit nor leaving the survey bridge advances the solar simulation. The background star catalogue provides bearings and visual depth. It does not reconstruct the constellations visible from these imagined locations.

- **Neutron stars.** The [lighthouse and magnetar](../src/sim/neutron.ts) have 12 km radii. A beam sweeps over the observer when the viewing direction lies within 12° of a magnetic pole. The illustration slows rotation to eight seconds a turn. A dipole shapes the field lines, with illustrative discharges between pairs of footprints. See NASA on [pulsars](https://science.nasa.gov/mission/hubble/science/science-behind-the-discoveries/hubble-pulsars/) and [magnetar flares](https://science.nasa.gov/universe/stars/neutron-stars/magnetars/where-does-gold-come-from-nasa-data-has-clues/).
- **Merger.** The [three pairs](../src/sim/neutron.ts) spiral together under the [circular quadrupole approximation](https://www.tapir.caltech.edu/~chirata/ph236/2011-12/lec15.pdf). Each starts the same physical time before contact. The default 1.4 + 1.4 solar mass pair closes from 48 to 24 km in about 18 milliseconds, stretched to 20 seconds. The last 16 seconds compress eight days of a [kilonova](https://science.nasa.gov/universe/stories/quick-reads/when-dead-stars-collide/). Blue and red components use separate [diffusion times](https://arxiv.org/pdf/1710.05463#page=4). The remnant type, ejecta masses, wave spacing, colours and jets are illustrative choices. The model omits the dense matter equation of state.
- **Black hole.** A nonrotating hole of four million solar masses has a horizon radius of about 11.8 million km. The [light table](../src/sim/light-rays.ts) integrates [Schwarzschild rays](https://arxiv.org/abs/2010.08735) for the direct and wrapped images of a thin disk between 3 and 14 horizon radii. The sky uses an approximate point lens. The jets, colour and speed of the flow illustrate the [structure of an active black hole](https://science.nasa.gov/universe/black-holes/anatomy/). Compare bent rays with a straight-ray reference. Full relativity also shifts disk light using the orbital velocity, gravity and the photon’s angular momentum. Brightness scales with the fourth power of the frequency shift for a [bolometric view](https://ebruneton.github.io/black_hole_shader/paper.pdf#page=5). The clock compares a hovering observer with one far away. The model omits spin and camera velocity.
- **Clouds.** The [nursery and dying star](../src/sim/nebula.ts) use procedural clouds and enlarged stars. A 16-year rotating shadow takes inspiration from [Hubble’s observations of TW Hydrae](https://science.nasa.gov/mission/hubble/science/science-highlights/finding-planetary-construction-zones/). The planetary nebula ages from 5,000 to 14,600 years at 200 years per second, with an initial polar outflow of 30 km/s. The misaligned shells take inspiration from [Webb’s view of NGC 6072](https://science.nasa.gov/missions/webb/nasas-webb-traces-details-of-complex-planetary-nebula/). The central cloud evolves over 4,800 years. The three cores have the same mass and rim speed. The initial radius sets the free-fall time and the [centrifugal radius](https://www.astro.princeton.edu/~gk/A403/proto.pdf#page=4) of the disk. Infall, the appearance of the star and the bipolar outflow are prescribed. The shadow at the second star has its own slower playback.
- **Orphan world.** An imagined Earth-sized [free-floating planet](https://science.nasa.gov/mission/roman-space-telescope/exoplanets/) has a warm interior and a source of charged particles. Its fractures, magnetic ovals, auroral light and rotation are artistic choices.
- **Galaxies.** The [600-million-year encounter](../src/sim/galaxy.ts) integrates massless stellar associations in two moving gravitational fields, with drag representing dynamical friction. One unit spans one kiloparsec and each playback second spans ten million years. The model omits gas dynamics and gravity between tracers. Star formation and dust are illustrative. See [the Antennae galaxies](https://science.nasa.gov/missions/hubble/antennae-galaxies/).
- **The galactic age.** An imagined barred spiral about 100,000 light-years across, with home 27,000 light-years from its middle. Stars circle at 220 km/s, and the spiral arms are a slower [pattern that they pass through](https://en.wikipedia.org/wiki/Density_wave_theory). Settlers hop 10 light-years at a time and need 500 years to build new ships, so at a tenth of light speed the wave moves at 1.7% of it. The [spread](../src/sim/settlement.ts) is worked out from star patch to star patch while all of them move. At 17 km/s, the speed of Voyager 1, rotation carries settlers around the galaxy, which halves the time. This follows [Carroll-Nellenback and colleagues](https://arxiv.org/abs/1902.04450), who found that moving stars help slow settlers along. A settled star gives off all its light as heat. The scale runs in even powers of ten from one Sun’s output, Type II, to 50 billion Suns, Type III. The sparks at the front, the ember glow and the number of stars shown are artistic choices.

## Phase 5 — Discovery and navigation

- [x] **Discover.** Bring Moments, scenarios and encounters together in a visual catalogue with previews, categories and short descriptions.
- [x] **Surprise me.** Open a random event at a useful viewpoint.
- [x] **Event timeline.** Browse historical and predicted events chronologically.
- [x] **What’s happening nearby?** Suggest relevant events around the selected world.
- [x] **Multiple viewpoints.** Extend the Phase 1 controls across the catalogue. Offer surface, orbit, spacecraft, distant observer and free camera views where they make sense.
- [x] **Take the helm.** Enter the current event in the ship at the selected time and return to the original view after the flight.
- [x] **What if?** Generalise the 1A handoff to start an editable experiment from a paused Moment. For example, pause at totality, enlarge the Moon or move it closer, then compare the shadow with the original eclipse.
- [x] **Favorites and bookmarks.** Save discoveries, event times and viewpoints for a return visit.

### What a saved visit contains

The [catalogue](../src/data/discover.ts) uses stable identifiers for both saved visits and previews. Each preview is a rendering from Sunward. Desktop and touch request previews as they approach the visible area. The wrist menu keeps up to five at a time. **Surprise me** draws from the current list and avoids an immediate repeat where possible. For a dated event it pauses at the highlight. **Replay** lets the pilot watch the approach.

Favorites keep a list of IDs on this device. A bookmark keeps a camera pose, time and speed. A bookmarked experiment includes its recorded runs. A **What if?** bookmark also keeps the original observation, including the route back from free flight. A bookmarked encounter saves its local clock, viewpoint and flight mode and leaves the solar timeline on the receiving device alone. Bookmarks open paused. Changing between a screen and a headset can reframe the shot for comfort. Positions from headset tracking are never saved.

### The Climb

A fictional timeline in [climb.ts](../src/sim/climb.ts). Every figure follows from the date.

- **Power.** 2 × 10¹³ W in 2027 and 10¹⁶ W, Sagan’s Type I, in 2047. That takes growth of 36% a year. The long-term trend is nearer 2%, which would take about 300 years. From there to the Sun’s 3.83 × 10²⁶ W by 2087 the power doubles every 14 months. With **Slower pace** every stage takes five times as long. Up to Type I the number shown is Sagan’s formula. Beyond it, the scale runs evenly in powers of ten to the Sun’s whole output, Kardashev’s Type II.
- **Swarm.** Independent collectors orbit at 0.25 AU, inside Mercury’s orbit. A rigid shell would not stay centred on the Sun. Mercury’s mass is enough for about 19 kg per square metre. Giving the captured power back as heat takes 787 K on the outer face, just short of a visible glow. The faint red seen here is exaggerated.
- **Bands.** Nine orbital bands widen until together they cover the share of the sky that is captured. New bands are drawn far wider than they would be. Neighbouring collectors move together here, while real bands would cross at high speed.
- **Light.** Worlds beyond the swarm lose the captured share of their sunlight. The picture brightens dark scenes, as your eyes would. Earth’s gap is 10° wide, seen from the Sun, and costs 0.2% of the light. Other worlds that pass behind Earth share it.
- **Heat.** Earth is a single reservoir with the ocean’s heat capacity, as in the experiments. It absorbs 70% of sunlight and an assumed 90% of the swarm’s infrared. Other worlds’ temperatures are not modelled.
- **Earth before Type I.** The [orbital ring](https://en.wikipedia.org/wiki/Orbital_ring) follows Paul Birch’s proposal of 1982: a cable spins inside it faster than an orbit and holds it up, so it can stand still over the ground and lifts can hang from it. Lifts, ring, power stations and beams are drawn far brighter and wider than they would be. New cities repeat the pattern of today’s night lights. The stations on the ring are not drawn from Birch’s plan. Lift rides are sped up, as 1,000 km would take hours.
- **Mercury.** Its mass and radius fall with the share of the swarm that is finished, down to an unused 3%. Its orbit stays as it is. Breaking it up makes the rest of the timeline 1.5 times faster. That factor is made up.
- **Infrared.** The colours stand for brightness, not for a calibrated temperature. Collectors shine evenly on both faces, and planets are lit by the heat they receive.
- **Fast years.** While years fly by, planets and moons that would circle or spin too fast to watch move at a calm pace. They return to their true places within seconds once time slows down or is paused.

### Planetary defense

- **Paths.** [course.ts](../src/sim/course.ts) integrates the fall around the Sun with the pull of Earth and Jupiter, step by step, from the day of discovery to the ground. Every impactor, tug and fragment gets a path of its own. The Moon and the other planets are left out.
- **Discovery.** The search starts from the impact and runs backwards, through an entry at 17.6 km/s and 45°, to an orbit like those of other near-Earth asteroids.
- **Impactors.** The debris thrown back makes the push 3.6 times as strong as the impact alone, as [measured by DART](https://doi.org/10.1038/s41586-023-05878-z) in 2022. Anvil has a density of 2.6 t/m³. The last seconds of the flight are all that is shown.
- **Gravity tug.** Asteria’s dry mass of 1,200 tonnes pulls from 250 m. Engines that point away from the rock are assumed. The ship keeps its place among the stars on screen, though it would have to stay ahead of the rock or behind it.
- **Breakup.** 40 pieces hold 80% of the mass and leave at up to a few metres per second, the lighter ones faster. Their sizes and speeds are made up. Pieces under 60 m burst in the air.
- **Impact.** The crater and the reach of the blast follow [Collins, Melosh and Marcus (2005)](https://doi.org/10.1111/j.1945-5100.2005.tb00157.x). The cloud is an illustration, and nothing changes on Earth afterwards.

### Other stars

[tools/starmap.py](../tools/starmap.py) merges three sources into the [star map](../README.md#the-star-map). [neighbours.ts](../src/sim/neighbours.ts) adds nine systems by hand.

- **Measured.** The places and brightness of 9,274 stars within 100 light years come from the [Gaia Catalogue of Nearby Stars](https://doi.org/10.1051/0004-6361/202039498). Brighter stars, their distances and most names come from [HYG 4.4](https://codeberg.org/astronexus/hyg), and planets with their stars from the [NASA Exoplanet Archive](https://exoplanetarchive.ipac.caltech.edu/), as of January 2027. Alpha Centauri follows [Akeson et al. (2021)](https://doi.org/10.3847/1538-3881/abfaff). Most planets were found by their pull on the star, which gives only a least mass, or by their shadow, which gives only a size. The other value is then an estimate, and the page marks it. Where the archive gives only a limit, or a mass that the size rules out, the mass is estimated as well. The page says when a planet is disputed.
- **Estimated.** Where the archive has no values for a star, its temperature, size and mass follow from colour and brightness through the [dwarf sequence of Pecaut and Mamajek](https://www.pas.rochester.edu/~emamajek/EEM_dwarf_UBVIJHK_colors_Teff.txt). That works well for dwarfs. The mass of a giant is a guess, and dust makes some distant stars look cooler than they are. All white dwarfs without a measurement have the same size and mass. Distances beyond about 1,000 light years are rough. For 202 bright stars too far to measure, such as the Garnet Star, the distance follows from how bright stars of their class are.
- **Pairs.** Stars within 500 AU of each other share a system. Their distance is what we see of it from here, and their orbit is a circle unless it is known. Of three or more, only the two brightest are there. Capella, Sirius, Procyon, Kepler-16 and Kepler-34 have their companions added by hand.
- **Made up.** Where the planets are along their orbits is invented, and all orbits lie in one plane. Planets close to their star always show it the same face, as tides should have made them.
- **Invented worlds.** [genesis.ts](../src/sim/genesis.ts) gives planets and moons to stars where none are known, in numbers and sizes loosely like those that surveys find: small ones close to red dwarfs, giants beyond the snow line of heavier stars. Every other calm star gets one where water could be liquid, which is more than anyone knows. Real surveys have missed most small planets, so a star without known ones is not empty.
- **Surfaces.** [creation.ts](../src/sim/creation.ts) draws the maps of every planet at another star, known or invented, from a seed. The size, the light it gets and chance decide on the kind of world. The maps and the ground come from the same function of the place, so coasts, craters and canyons match. Details under about 30 km are added on the ground. Whether a real planet has air or water is unknown in nearly all cases.
- **Plants.** Their colours follow an idea about [the colour of plants on other worlds](https://doi.org/10.1089/ast.2006.0108): leaves that use the light of a red dwarf might look dark. Nobody knows if anything grows out there.
- **Wonders and leads.** All of them are invented, and only invented worlds have them. Real worlds keep to what is known.
- **Air.** Each kind behaves like the closest world of ours: deserts like Mars, seas like Earth, clouded ones like Venus.
- **Light.** Colours are adapted to each star, as your eyes would be. Without that, everything around a red dwarf would look orange. Giants boil in a few huge cells, and stars much hotter than the Sun have no spots. Their exact patterns are invented.
- **The sky from there.** 39,896 of the 46,004 stars in the sky have a known distance and move to where they would be seen. The others, the Milky Way and stars too faint for our own sky do not change, so the sky of a star far away lacks its dimmer neighbours.
- **Heat.** With **Simulation** on, the ship arrives further out, where its hull can take the heat of the star. It also stays away from hot planets.
- **Travel.** The jump is fiction. The times at 1 g follow the relativistic rocket, speeding up for one half of the way and slowing down for the other.

### The other side of the gate

- **The gate star.** Gliese 440 is a real white dwarf, 15 light years from the Sun, and no planets of it are known. The gate there is invented.
- **Where the gate leads.** The [system of Elder](../src/sim/beyond.ts) is invented and lies far above the disc of our galaxy. Its star has swollen into a giant and shrunk again, as the Sun will in billions of years. Such a star burns steadily for about a hundred million years, which gives a colder world a second spring.
- **The Milky Way from outside.** The [view](../src/view/sky.ts) has a bar, four arms and dust lanes in places and proportions that fit what surveys have measured from inside. The small patterns are made up.
- **Ruins.** The [plans](../src/sim/ruins.ts) of city, domes and shelter are the same on every visit. The pilot and the rover cannot walk or drive through their walls.

### Danger dives

The places of the [dives](../src/sim/dive.ts) are real, and what happens there is a game. Pele throws its plume about 300 km high and covers a ring of more than 1,000 km, as Voyager and Galileo saw. The view of it is drawn to that size. Ice, heat and pressure do wear down what flies into them, but a real ship would not last a second in most of these places, and nothing worth points floats there. The speeds are made up: a dive to the Sun reaches 2.5% of the speed of light.

### Gravity golf

The [worlds on the table](../src/sim/golf.ts) pull with the square of the distance, and the probe is moved in the same kind of small steps as the ship. Only strength, size and speed are made up, as real worlds would be far too small and slow for a game. The net under them is a picture of how deep each world sits, as in a textbook. It is not curved space.

### Races

The tracks in [race.ts](../src/sim/race.ts) lie on the measured terrain that the ship also lands on. Its points are 3.8 km apart on the Moon and 7.4 km on Mars, with invented detail in between, so real cliffs look like slopes. A search picked gates with as much climbing and diving as a pilot can follow. The ice of the third track is the same patch as in the [ring passage](../README.md#saturn-and-titan). Speeds are made up.

### Timing and reconstruction limits

- **Telescope.** The headset uses a fixed magnified field, with live directions and relative angular sizes for Venus, Jupiter and Saturn. Unresolved points, reflections in the optics, field stars and details in Saturn’s rings are illustrative. Voyager 1 looks back at [the exposure time](https://www.jpl.nasa.gov/images/pia23645-pale-blue-dot-revisited/). The transit and conjunction buttons use the closest separation in Sunward’s simultaneous geometric positions. Light time and orbital approximations account for differences of about six minutes from the [NASA transit table](https://eclipse.gsfc.nasa.gov/OH/transit12.html) and [JPL’s conjunction example, pp. 34–35](https://naif.jpl.nasa.gov/naif/wgc_easy_usage_example.pdf#page=34).
- **Other peak buttons.** Comets, the Apophis flyby and Saturn’s equinox use minima from the in-app orbits. The Jupiter jump puts all three shadow axes well inside the projected disc. The [annular eclipse](https://eclipse.gsfc.nasa.gov/SEbeselm/SEbeselm2001/SE2027Feb06Abeselm.html) uses the simulated shadow axis’s nearest approach to Earth’s centre. These are viewing cues. Use published ephemerides for observing.
- **Changing an eclipse.** The [comparison](../src/sim/eclipse-experiment.ts) applies the change in the Moon’s apparent direction and size to the calibrated local eclipse. It holds the observer and Sun fixed to the original sky at the same time. Quick changes keep the Moon’s mass and inertial velocity. Coverage is local. The approximate diameter measures the umbra perpendicular to its axis near Earth’s surface, using [shadow-cone geometry](https://eclipse.gsfc.nasa.gov/SEcat5/beselm.html). Near the horizon the footprint stretches. A larger shadow can miss the observer.

## Desktop and VR checks

Chromium with touch and stereo WebXR emulation exercised the full catalogue. Firefox also covered telescope views, eclipse experiments and saved visits.

- [x] Make **Pale Blue Dot**, **Venus crosses the Sun** and **Jupiter meets Saturn** accessible in VR with comfortable alternatives to the desktop telescope.
- [x] Check that new events are reachable on desktop, touch and the VR wrist menu as the catalogue grows. Keep the pilot’s time controls intact when changing views or starting an experiment.
- [ ] On a physical Quest 3, check viewpoint transitions, text readability, tracking comfort and the 72 fps baseline in the alignment, eclipse and planetary parade scenes. Compare the sky map and western horizon during playback. Use [VR diagnostics](../README.md#in-a-headset) to record frame times and render scale.
- [ ] Repeat the headset performance check during **The broken planet**, **The stellar nursery** and **The dark heart** to cover dense debris, volumetric scenes and gravitational lensing.
