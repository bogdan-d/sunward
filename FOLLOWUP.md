# Sunward follow-up

Use this checklist for planned features and outstanding checks. Add new work under the relevant phase and tick items as they ship. Keep challenges optional, preserve free exploration and check new effects against the Quest 3 performance baseline.

See the [adventure plan](docs/adventures.md) for the next milestone and checklists for Phases 13–18.

## Moments, scenarios and encounters

The [five exploration phases](docs/exploration.md) are implemented. The [physical Quest 3 checks](docs/exploration.md#desktop-and-vr-checks) remain open.

## Space combat

- [x] Equip the ship with a laser, a railgun and guided missiles. Give each weapon a distinct firing pattern, sound and cockpit readout.
- [x] Let pilots engage practice drones and break up the rocks in the Vesta field. Keep controls available on desktop and in VR.
- [x] **2A** — Add an optional duel with Shrike, a shielded fighter with twin engines, wing launchers and a visible breakup on destruction.
- [x] **2B** — Give Shrike pursuit, interception, strafing, evasive manoeuvres, shield recovery and attacks from behind.
- [x] **2C.1** — Lock and cycle opponents, lead the railgun, read range and relative speed, and optionally track enemies in Arcade.
- [x] **2C.2** — Show a 3D radar, contact heights, incoming fire and directional hits. Give collision warnings through spatial audio and controller vibration.
- [x] **2D.1** — Choose Cadet, Standard or Veteran fighter tactics. Show combat duration, damage and per-weapon accuracy after a duel or drone drill.
- [x] **2D.2** — Fight two or three individually marked Shrikes. Coordinate flanking passes, stagger launches and have wingmates cover a retreating fighter.
- [x] **2D.3A** — Survive five waves of fighters with partial guard recovery, a cockpit countdown and a report for the whole run.
- [x] **2D.3B** — Add endless survival, score each run, reward uninterrupted kills and track personal records separately for both modes.
- [x] **2D.4A** — Let both sides use destructible asteroid cover, block shots at planetary surfaces and mark obstructed targets without dropping the pilot’s pin.
- [x] **2D.4B** — Have Shrikes avoid moving rocks and planetary surfaces, seek cover to recharge and flank a protected pilot before firing.
- [x] **2D.4C.1** — Jump into an asteroid ambush at Vesta with a radar countdown, two concealed Shrikes, practice guard damage on impact and instant retries.
- [x] **2D.4C.2** — Survive three waves at Vesta with persistent damage to cover, partial guard recovery, clean flying bonuses and separate personal records.
- [x] **2D.5A** — Set up a custom battle here, in lunar orbit or at Vesta. Choose opponents, difficulty and when combat starts. Retry from the cockpit or VR wrist menu.
- [x] **2D.5B** — Edit up to five waves, set guard recovery between them and save named battle presets locally. Keep custom scores separate from standard challenges.
- [x] **3A.1** — Choose Tactical defenses for custom battles. Let four shields recharge independently, pass excess damage to a practice hull and repair it between waves.
- [x] **3A.2** — Show shield strength around the radar and a hull bar in the cockpit. Distinguish shield hits from hull damage with directional flashes, sound and controller pulses. Balance the remaining charge from the keyboard, cockpit or wrist menu.
- [ ] On Quest 3, check that Tactical battles hold 72 fps, that the radar shows a depleted sector clearly and that you can tell a shield hit from a hull breach by feel. Balance from the cockpit and wrist menu without firing.
- [ ] On Quest 3, type a preset name on the wrist keyboard, replay a mixed lineup at Vesta and check that the launch trigger stays clear of the first shot. Check frame rate across wave changes and the readability of guard and score in the cockpit.
- [ ] Check the 72 fps baseline, radar readability and tracking comfort on a physical Quest 3. Cycle drones and a trio of fighters, switch to a covering wingmate and dodge a rear rocket. Shoot a rocket down with the laser, and check the brightness of a ship breaking up close by. Check that the warning clears and that sound and controller pulses match the approach. At Vesta, check the opening radar warning, the wrist menu pause and the final wave among the rocks.

### Combat enhancements on hold

Keep subsystem damage and power management in custom battles with **Tactical** defenses. Leave Guard, regular challenges and free exploration unchanged. When work resumes, start with 3B.1.

- [ ] **3B.1 — Engines and weapons.** Apply subsystem damage only when a hit penetrates a shield. Aft hits weaken acceleration and boost, while damage to manoeuvring thrusters slows turns and strafing. Forward hits make the laser generate more heat, slow missile reloads and reduce the railgun’s firing rate. Make penalties progressive and predictable so a damaged ship stays controllable.
- [ ] **3B.2 — Sensors, shields and damage reports.** Reduce radar range and targeting assistance when sensors take damage. Slow shield regeneration when generators take damage. Highlight affected components on a cockpit schematic, sound critical warnings, summarise damage in the battle report and allow partial repairs between waves.
- [ ] **3C — Power management and repairs.** Let reactor damage limit available power. Route power between engines, weapons and shields, reinforce individual sectors and perform emergency repairs in flight. Offer Attack, Defense, Escape and Balanced presets on the cockpit controls and VR wrist menu.
- [ ] **4 — Fleet battles.** Add larger enemy ships, capital ship encounters and allied fighters.
- [ ] **5 — Combat missions.** Add patrols, escorts and distress calls.

## Flight and exploration

### Arcade flight challenges

- [x] Mark courses over the lunar Apennines, through Noctis Labyrinthus and through Saturn’s ring ice, with timing, personal records, levels, instant restarts and a ghost of the best run. See [Races](README.md#races).
- [x] Play with gravity itself: nine holes of [gravity golf](README.md#gravity-golf) on a table at the helm.
- [ ] Add a moving asteroid slalom and courses that the ship flies with gravity assists.

### Atmospheric flight and weather

- [x] Follow reentry through plasma, drag, cloud layers and gusts. Keep Arcade easy to steer. See [weather flights](README.md#weather-flights).
- [x] Add Earth’s storms, lightning and ocean swells, Mars’s dust devils, Jupiter’s Great Red Spot, Venus’s cloud deck and Titan’s methane rain.
- [ ] Follow local storm fronts on Mars and Neptune’s dark storms. Extend sunset lighting on Earth.

### Surface discoveries

Track field instruments and sample analysis in [Phase 15](docs/adventures.md#phase-15--a-living-persistent-solar-system). [Phase 16](docs/adventures.md#phase-16--extreme-planetary-exploration) covers surface discoveries, Titan’s lakes, Europa’s ocean and close solar flights.

### Cinematic cameras

- [ ] Add a free camera with adjustable field of view, fixed viewpoints and mounts for planets, spacecraft, asteroids and thrown objects.
- [ ] Set camera keyframes, replay events from different viewpoints and export high-resolution stills and video.

## Civilisations

See [The Climb](README.md#the-climb).

- [x] Run a timeline from today to Type II. Surround the Sun with a swarm to fly through, dim the planets and choose what happens to Earth.
- [ ] On Quest 3, check that the closed swarm and a flight among the collectors or beside Earth’s ring hold 72 fps, and that the fast years are comfortable to watch.
- [x] Show Type I on Earth from 2027, with spreading lights, an orbital ring to fly beside and lights on the Moon.
- [x] Take Mercury apart as the swarm grows. Add an infrared view, a slower pace over centuries, and let the lance or Nightforge break Mercury up to speed things along.
- [x] Show Type III as a wave of dimming stars that crosses a galaxy, with ships of three speeds.
- [x] Make the mirrors and the ring solid, dock at the ring, ride its lifts, add music and sort the guide’s buttons.
- [ ] Listen to the music of The Climb on speakers and in the headset, and check its volume against the ship’s sounds.

## Physics and missions

### Planetary defense

- [x] Discover an incoming asteroid, forecast the impact time and location, then fly an interception mission. See [Planetary defense](README.md#planetary-defense).
- [x] Compare a kinetic impactor, a gravity tractor and fragmentation. The simulation determines which fragments still reach the planet.
- [x] Show entry and impact, and compare each intervention against an untouched timeline.
- [ ] Follow the climate effects of an impact, and evacuate the area while there is time.

### Cosmic physics

- [ ] Add a light travel time view that shows events as their light reaches each observer. Keep apparent positions separate from the physics calculation.
- [x] Compare straight rays, lensing and relativistic shifts around a nonrotating black hole. See [encounter models and limits](docs/exploration.md#encounter-models-and-limits).
- [ ] Extend black hole passes to rotating holes and frame dragging. Explore Doppler shifts and aberration from the ship’s own motion.
- [x] Compare neutron star mergers with expanding ejecta, gravitational waves and kilonovae.
- [x] Explore nebula collapse and star formation, then galaxy encounters at a larger scale.
- [x] Try [planet pairs, a rogue giant and tidal ring formation](README.md#close-encounters-between-planets).
- [x] Fly through a fictional [wormhole between Earth and Saturn](README.md#wormhole-travel).

## Adventure roadmap

The [adventure checklist](docs/adventures.md) holds the tasks and playthrough checks. Phase 13, [The Silent Freighter](docs/adventures.md#14a--the-silent-freighter), [The Last Light](README.md#the-last-light), [Beneath Europa](README.md#beneath-europa), [The Lost Expedition](README.md#the-lost-expedition), [The Dark Side](README.md#the-dark-side), [The Visitor](README.md#the-visitor), [Echoes of Saturn](README.md#echoes-of-saturn), [events in flight](README.md#events-in-flight), the [discovery journal](README.md#discovery-journal), [field science](README.md#field-science), [Saturn and Titan](README.md#saturn-and-titan) and [Moon and Mars field trips](README.md#moon-and-mars-field-trips) are playable. Pair the remaining adventures with their required environments.

| Phase | Focus |
| --- | --- |
| [13 — Life outside the ship](docs/adventures.md#phase-13--life-outside-the-ship) | Spacewalks, hull exploration, repairs and walkable stations |
| [14 — Mysteries, discoveries and adventures](docs/adventures.md#phase-14--mysteries-discoveries-and-adventures) | Eight investigations, starting with a drifting freighter near Saturn |
| [15 — A living, persistent solar system](docs/adventures.md#phase-15--a-living-persistent-solar-system) | Dynamic events, journal, field science, outposts, fleet and crew |
| [16 — Extreme planetary exploration](docs/adventures.md#phase-16--extreme-planetary-exploration) | Submarines, caves, volcanic terrain and hazardous flights |
| [17 — Beyond the Solar System](docs/adventures.md#phase-17--beyond-the-solar-system) | Interstellar navigation, known and generated worlds, new discoveries |
| [18 — Large-scale space adventures](docs/adventures.md#phase-18--large-scale-space-adventures) | Fleet missions, planetary defense and cooperative multiplayer |

## Open verification and performance work

- [ ] Open the [star map](README.md#the-star-map) on Quest 3. Check that single stars are easy to point at, that names are readable and that zooming is comfortable. Visit a giant and a double star.
- [ ] Walk through a forest on Keid III and along a lava river on 61 Cygni IV a on Quest 3. Check frame time, the size of the plants and how quickly the full maps arrive on approach.
- [ ] Play [The Other Side](README.md#the-other-side) on Quest 3. Check the flight through the ring from outside, the view of the Milky Way, frame time among the towers of the city and how easy it is to find the stone on foot.
- [ ] Play [gravity golf](README.md#gravity-golf) and all five [danger dives](README.md#danger-dives) on Quest 3. Check pulling with the trigger and with bare hands, fine aim with the stick, whether the finds are easy to judge in depth, comfort at full speed and the new sounds.
- [ ] Fire [Nightforge](README.md#nightforge) on Quest 3. Record frame times during the breakup, inside the debris and with the Sun as the target. Check the brightness of the flash, the scale of the station in both eyes and the page on the wrist panel.
- [ ] Check [Echoes of Saturn](README.md#echoes-of-saturn) on Quest 3. Check pulse readability, assisted approach comfort and close-range pointing on the tether.
- [ ] Check [Saturn and Titan](README.md#saturn-and-titan) on Quest 3. Measure frame rate and render scale during a close ice pass, a spacewalk, methane rain and a dive. Check depth controls and readability.
- [ ] Check [The Visitor](README.md#the-visitor) on Quest 3. Check close-approach comfort, anchor placement, visibility with the helmet light and wrist controls during sampling.
- [ ] Check [events in flight](README.md#events-in-flight) on a physical Quest 3. Check the direction marker, visibility against bright worlds, wrist controls and frame time during meteor showers and solar storms.

- [ ] Test [field science](README.md#field-science) on a physical Quest 3. Check drone height control, the scan ring in both eyes, station visibility, pointing at the lab bench and frame time with all three orbiters in view.
- [ ] On Quest 3, read long [journal](README.md#discovery-journal) entries, page through contacts and return to a parked Lynx from a saved flight. Check wrist readability and pointing accuracy.
- [ ] Check [The Dark Side](README.md#the-dark-side) on Quest 3. Check shadow detail, comfort crossing the threshold, wrist and visor readability, and frame time with all instruments deployed.
- [ ] Check [The Lost Expedition](README.md#the-lost-expedition) on Quest 3. Watch frame time in blowing dust and in the shaft. Check steering, altitude, interaction prompts and the transition between scout and suit.
- [ ] Try [Beneath Europa](README.md#beneath-europa) on Quest 3. Check the sonar bearing while turning your head, depth controls, the winch transition, frame time and readability in both eyes.
- [ ] Try the [Moon and Mars field trips](README.md#moon-and-mars-field-trips) on Quest 3. Check trigger prompts, illumination in both eyes, head clearance in the galleries and frame times over Valles Marineris.
- [ ] Play The Last Light on Quest 3. Check spatial audio, readability during emergency lighting, comfort in the habitat and frame times on approach and in the docks.

- [ ] Take the [headset tour](README.md#in-a-headset) on Quest 3 and send the report. It covers the frame rate checks of most items on this page.
- [ ] Use [VR diagnostics](README.md#in-a-headset) on Quest 3 to check when the frame rate drops below 72 fps and how render scale and frame times change. Record VR and mixed reality separately. Include close-ups, throws, fast-forward, debris, disks, climate effects and replay comparisons. See the [VR notes](docs/vr.md).
- [ ] Check the physical cockpit, wrist menu and deck transitions on the headset. Repeat the recording outside Asteria.
- [ ] On Quest 3, cycle Asteria’s airlock, check glove alignment and wrist text, test braking and winch return in both modes and record frame times during the spacewalk.
- [ ] In The Silent Freighter, record frame times while taking the second bearing and approaching the wreck. Check flashlight shadows in both eyes, sign legibility, handrail reach and the return route.
- [ ] Try a cooling drill on Quest 3. Check both hands on the tool rack, the reach of the cutter and welder across the hatch, and grip release while braking near a rail.
- [ ] Visit Aurora on Quest 3. Check the first walk to the airlock, lift transitions, crew selection and the comfort of the rotating panorama at 1×. Check the stabilized view at 100×.

## Completed follow-ups

- [x] Check general VR performance on a physical Quest 3 after Phase 12. The headset test reported on 29 December 2026 ran smoothly at 72 fps almost the entire time.
- [x] Profile startup after the 6E.2 build flagged the main JavaScript bundle at 837 kB minified and 268 kB gzipped. Phase 12A moved flight and headset controls to on-demand loading. See the [performance audit](docs/performance.md).

Phase 11 connected flight to the physics work below. Keep the selected time speed and pause state intact when launching experiments. Make new outcomes reproducible across replay, branching and saves.

### 6F — Supernovae and binary stars

**Nearby supernova** models the earlier radiation flash and the later ejecta impact. In flight, use **Ops → Science → Blast monitor** to track both arrivals at the ship.

- [x] Track when the ejecta reach each moving world, separately from the earlier flash. Record shock arrival on the timeline.
- [x] Model the effects of ejecta impacts on motion, heat and atmospheric loss. Use the same starting conditions at several explosion distances to compare outcomes.
- [x] Add recoil to neutron stars and black holes at core collapse. Check how a kick changes a binary companion’s orbit or ejects it.
- [x] Extend the existing stellar wind capture model to handle mass transfer in close binaries, including Roche-lobe overflow and the resulting orbital changes.

### 6G — Relativistic gravity

- [x] Add relativistic corrections to orbital motion and check Mercury’s perihelion precession against a Newtonian control run.
- [x] Improve close passes and capture around black holes. Document where the simulation’s approximations break down and distinguish orbital effects from visual lensing.

### 6H — Planet formation and long-term evolution

- [x] Introduce protoplanetary disks and model how collisions and accretion grow larger bodies.
- [x] Extend the simulation to follow how planetary systems evolve over long periods. Check orbital drift, conservation and performance as the number of bodies grows with `bun test/century.ts`.
