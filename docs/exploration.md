# Sunward exploration plan

**Next up — Exploration 1A, the great planetary alignment.** The proposed order is to implement, verify, commit and push 1A before starting 1B. Start the shared viewpoint controls in 1A and extend them to surface observers in 1B. Tick items as they ship and leave outstanding headset checks open.

These phase numbers belong to exploration. See the [project checklist](../FOLLOWUP.md) for flight, physics and combat work.

## What the pilot can explore

- **Moments** recreate observed or predicted events at a particular date and place. Give each a good starting view, enough lead time to see the event unfold and a way to jump to the peak.
- **Scenarios** let the pilot change the starting conditions and see what the simulation produces. Keep hypothetical setups clearly labelled and separate from the real timeline.
- **Encounters** let the pilot visit unusual environments in person, especially from the cockpit in VR. Explain which effects are simulated and which are visual approximations.

At the start of this plan, Sunward has [13 Moments](../src/data/moments.ts) and [16 scenarios](../src/sim/scenarios.ts). Build on the existing catalogue, flight controls and experiment timeline. Three telescope Moments currently have no VR view.

## Phase 1 — Rare celestial events

### 1A — The great planetary alignment

Measure the smallest sector containing all eight planets as seen from above the Sun. Reuse this view for the 1128, 1666 and 1817 Moments in Phase 2. The 2025 parade shows how the planets appear in Earth’s sky.

- [ ] **The Great Gathering · 19 May 2161.** Add a Moment showing all eight planets from above the Sun. Highlight the smallest sector containing their directions and show its angle. A daily scan of Sunward’s positions from 1600 through 2399 found a minimum of about 69°, consistent with [Planetarian, March 1996](https://cdn.ymaws.com/www.ips-planetarium.org/resource/resmgr/planetarian/v25n1-March1996.pdf#page=16).
- [ ] **Perfect Alignment.** Add a separate experiment that puts all eight planets in one straight line on the same side of the Sun. Preserve their distances and orbital speeds, rotate their velocities with them and keep each planet’s moons together.
- [ ] **Make it exact.** Let the pilot move from the dated Moment into the experiment, advance time to see the planets separate and compare the outcome with the original arrangement.
- [ ] **Viewpoints.** Offer an overhead view, a view looking down the line from beyond Neptune and free flight between planets. Switching views keeps the current instant, speed and pause state.
- [ ] **Check the geometry.** Verify the measured sector at the real date and the straight line at the experiment’s start. Check that replay reproduces the setup and returning to the real timeline restores the original orbits.

### 1B — The eclipse experience

- [ ] **Total eclipse over Egypt · 2 August 2027.** Extend the existing Moment. Watch the Moon’s shadow cross Earth, stand in Luxor as the sky darkens and the corona appears, follow the shadow aboard the ship or look back from the Moon.
- [ ] **Switch perspectives.** Keep all observers on the same clock. Let the pilot jump to first contact, totality and the return of sunlight, then replay from another viewpoint.
- [ ] **Planetary blackout.** Add a hypothetical gas giant crossing between the Sun and Earth. Adjust its size, distance and speed. Start with a Jupiter-sized body about five million kilometres from Earth and a central crossing that puts the entire dayside in shadow.
- [ ] **Follow the consequences.** Compare shadow coverage, time in darkness, temperature and changes to Earth’s orbit across runs.
- [ ] **Check the distinction.** Compare the real shadow with [NASA’s predicted eclipse path](https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE2027Aug02Tpath.html). Confirm the experimental shadow can cover the whole dayside and that moving the giant off centre can produce a partial eclipse.

## Phase 2 — More historical and future Moments

Build on the 2161 Moment from 1A and the eclipse viewpoints from 1B. Give each event below its own catalogue entry. Reuse existing trajectories where available. For each new Moment, verify the event time, observer position and viewing direction. Label reconstructed views and identify any missing trajectory or surface data.

- [ ] **The medieval gathering · 11 April 1128 (Julian calendar).** Show all eight planets inside a sector about 40° wide. This Moment needs dates earlier than [Sunward’s current 1600 limit](../src/sim/clock.ts). Verify the calendar conversion and orbital positions against the [published grouping](https://cdn.ymaws.com/www.ips-planetarium.org/resource/resmgr/planetarian/v25n1-March1996.pdf#page=16) before extending the timeline.
- [ ] **The gathering of 1666 · 19 September 1666.** Show all eight planets inside an 84.6° sector and highlight the two planets defining its edges.
- [ ] **The gathering of 1817 · 9 June 1817.** Show the 83.2° sector and let the pilot compare it with the 1666 and 2161 gatherings from the same overhead view.
- [ ] **Earthrise · 1968.** Follow Apollo 8 as Earth rises above the lunar horizon.
- [ ] **Voyager’s Grand Tour.** Follow Voyager 2 past Jupiter, Saturn, Uranus and Neptune. Connect the existing Neptune Moment to the other flybys.
- [ ] **Shoemaker–Levy 9 · 1994.** Follow the comet fragments into Jupiter and watch the impact scars rotate into view.
- [ ] **Farewell to Pluto · 2015.** Fly with New Horizons past Pluto and Charon, then look back at the sunlit layers of Pluto’s atmosphere.
- [ ] **Eclipse on Mars · 2022.** Watch the irregular silhouette of Phobos cross the Sun from the surface near Perseverance.
- [ ] **The Great American Eclipse · 2024.** Follow the path of totality across North America and switch between ground and orbital views.
- [ ] **The planetary parade · 28 February 2025.** Show [all seven other planets](https://www.space.com/watch-planetary-parade-february-2025-online-free-today) in Earth’s evening sky. Offer magnification for the faint planets, then pull back to see their actual positions around the Sun.
- [ ] **Total solar eclipse · 12 August 2026.** Follow [the path of totality](https://science.nasa.gov/svs/map-of-the-august-12-2026-total-solar-eclipse/) across Greenland, Iceland and Spain. Switch between the moving shadow in orbit and the eclipse low in the sky from Spain.
- [ ] **Every sunset on Earth · 2028.** Extend the New Year’s Eve lunar eclipse with a view from the Moon. Watch Earth hide the Sun while a red rim of atmosphere remains visible.

## Phase 3 — New experimental scenarios

Give each scenario adjustable conditions, repeatable starting states, replay and a way to compare alternative outcomes. Let pilots enter the scene with their ship.

- [ ] **The stolen Moon.** Vary a passing planet’s speed and course to see whether the Moon stays with Earth, escapes or changes hosts.
- [ ] **Two Earths.** Put two Earth-sized worlds in orbit around their common centre of mass as they travel around the Sun.
- [ ] **The second Moon.** Add a large moon and explore overlapping eclipses and orbital disturbances.
- [ ] **Jupiter awakens.** Increase Jupiter’s mass through the brown dwarf and stellar regimes. Follow the changes in light, heat and orbits.
- [ ] **Saturn next door.** Bring Saturn close enough to dominate Earth’s sky and follow the gravitational effects.
- [ ] **The great bombardment.** Disturb the asteroid belt and track hundreds of incoming objects, close passes and impacts.
- [ ] **The wandering Earth.** Eject Earth from the Solar System and follow its journey into interstellar darkness.
- [ ] **The invisible intruder.** Find a passing black hole by watching the stars behind it bend and nearby orbits change.
- [ ] **The double eclipse.** Adjust two moons’ orbits until both cross the Sun together. Show the shadows from space and the overlapping silhouettes from the ground.
- [ ] **The broken planet.** Send a rocky world close to a gas giant and follow tidal breakup, surviving fragments and debris.

## Phase 4 — Extraordinary universe encounters

Coordinate these destinations with [cosmic physics](../FOLLOWUP.md#cosmic-physics) and [exploration beyond the Solar System](../FOLLOWUP.md#phase-15--beyond-the-solar-system). Give each encounter a useful starting view and a route to explore from the ship.

- [ ] **The lighthouse.** Approach a pulsar and watch its rotating beams sweep across the ship.
- [ ] **The dark heart.** Explore a supermassive black hole, its accretion disk, distorted star field and jets.
- [ ] **The stellar nursery.** Fly through a nebula among young stars and protoplanetary disks.
- [ ] **The magnetar.** Visualise the magnetic field and witness energetic outbursts.
- [ ] **The final dance.** Follow two neutron stars through inspiral, merger and a kilonova.
- [ ] **The orphan world.** Explore a starless planet by the light of auroras, volcanic activity and distant stars.
- [ ] **The dying star.** Fly through expanding shells of a planetary nebula around a white dwarf.
- [ ] **The galactic collision.** Watch two galaxies merge over millions of simulated years and move between overview and local views.

## Phase 5 — Discovery and navigation

- [ ] **Discover.** Bring Moments, scenarios and encounters together in a visual catalogue with previews, categories and short descriptions.
- [ ] **Surprise me.** Open a random event at a useful viewpoint.
- [ ] **Event timeline.** Browse historical and predicted events chronologically.
- [ ] **What’s happening nearby?** Suggest relevant events around the selected world.
- [ ] **Multiple viewpoints.** Extend the Phase 1 controls across the catalogue. Offer surface, orbit, spacecraft, distant observer and free camera views where they make sense.
- [ ] **Take the helm.** Enter the current event in the ship at the selected time and return to the original view after the flight.
- [ ] **What if?** Generalise the 1A handoff to start an editable experiment from a paused Moment. For example, pause at totality, enlarge the Moon or move it closer, then compare the shadow with the original eclipse.
- [ ] **Favorites and bookmarks.** Save discoveries, event times and viewpoints for a return visit.

## Desktop and VR checks

- [ ] Make **Pale Blue Dot**, **Venus crosses the Sun** and **Jupiter meets Saturn** accessible in VR with comfortable alternatives to the desktop telescope.
- [ ] Check that new events are reachable on desktop, touch and the VR wrist menu as the catalogue grows. Keep the pilot’s time controls intact when changing views or starting an experiment.
- [ ] On a physical Quest 3, check viewpoint transitions, text readability, tracking comfort and the 72 fps baseline in the alignment and eclipse scenes. Use [VR diagnostics](../README.md#in-a-headset) to record frame times and render scale.
- [ ] Repeat the headset performance check for dense debris, volumetric scenes and gravitational lensing as those encounters become available.
