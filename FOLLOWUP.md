# Sunward follow-up

Use this checklist for planned features and outstanding checks. Add new work under the relevant phase and tick items as they ship. Keep challenges optional, preserve free exploration and check new effects against the Quest 3 performance baseline.

## Moments, scenarios and encounters

The [five exploration phases](docs/exploration.md) are implemented. The [physical Quest 3 checks](docs/exploration.md#desktop-and-vr-checks) remain open.

## Space combat

- [x] Equip the ship with sustained phasers, guided photon torpedoes and burst lasers. Give each weapon a distinct firing pattern, sound and cockpit readout.
- [x] Let pilots engage practice drones and break up the rocks in the Vesta field. Keep controls available on desktop and in VR.
- [x] **2A** — Add an optional duel with Shrike, a shielded fighter with twin engines, wing launchers and a visible breakup on destruction.
- [x] **2B** — Give Shrike pursuit, interception, strafing, evasive manoeuvres, shield recovery and attacks from behind.
- [x] **2C.1** — Lock and cycle opponents, lead burst lasers, read range and relative speed, and optionally track enemies in Arcade.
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
- [ ] Check the 72 fps baseline, radar readability and tracking comfort on a physical Quest 3. Cycle drones and a trio of fighters, switch to a covering wingmate and dodge a rear torpedo. Check that the warning clears and that sound and controller pulses match the approach. At Vesta, check the opening radar warning, the wrist menu pause and the final wave among the rocks.

### Combat enhancements on hold

Keep subsystem damage and power management in custom battles with **Tactical** defenses. Leave Guard, regular challenges and free exploration unchanged. When work resumes, start with 3B.1.

- [ ] **3B.1 — Engines and weapons.** Apply subsystem damage only when a hit penetrates a shield. Aft hits weaken acceleration and boost, while damage to manoeuvring thrusters slows turns and strafing. Forward hits make phasers generate more heat, slow torpedo reloads and reduce the burst laser firing rate. Make penalties progressive and predictable so a damaged ship stays controllable.
- [ ] **3B.2 — Sensors, shields and damage reports.** Reduce radar range and targeting assistance when sensors take damage. Slow shield regeneration when generators take damage. Highlight affected components on a cockpit schematic, sound critical warnings, summarise damage in the battle report and allow partial repairs between waves.
- [ ] **3C — Power management and repairs.** Let reactor damage limit available power. Route power between engines, weapons and shields, reinforce individual sectors and perform emergency repairs in flight. Offer Attack, Defense, Escape and Balanced presets on the cockpit controls and VR wrist menu.
- [ ] **4 — Fleet battles.** Add larger enemy ships, capital ship encounters and allied fighters.
- [ ] **5 — Combat missions.** Add patrols, escorts and distress calls.

## Flight and exploration

### Arcade flight challenges

- [ ] Mark a lunar course along crater rims and valleys. Add optional timing, personal records, difficulty settings and instant restarts.
- [ ] Add a moving asteroid slalom, a run through Saturn’s ring ice and a canyon course through Valles Marineris.
- [ ] Build courses around gravity assists and let pilots race a ghost of their best flight.

### Atmospheric flight and weather

- [x] Follow reentry through plasma, drag, cloud layers and gusts. Keep Arcade easy to steer. See [weather flights](README.md#weather-flights).
- [x] Add Earth’s storms, lightning and ocean swells, Mars’s dust devils, Jupiter’s Great Red Spot, Venus’s cloud deck and Titan’s methane rain.
- [ ] Follow local storm fronts on Mars, cross Titan’s methane lakes in the rain and follow Neptune’s dark storms. Extend sunset lighting on Earth.
- [ ] Explore solar prominences and coronal loops up close. Budget cloud and plasma effects separately for desktop and VR.

### Surface discoveries

- [ ] Add local geological features, lunar lava tubes, active volcanoes on Io, geysers on Enceladus and shifting ice on Europa.
- [ ] Find historic landing sites and abandoned probes. Deploy a reconnaissance drone and place scientific instruments near discoveries.
- [ ] Link fieldwork to the sample collection and shipboard analysis in Phase 14.
- [ ] Explore drilling through Europa’s ice and deploying a submarine into a model subsurface ocean.

### Cinematic cameras

- [ ] Add a free camera with adjustable field of view, fixed viewpoints and mounts for planets, spacecraft, asteroids and thrown objects.
- [ ] Set camera keyframes, replay events from different viewpoints and export high-resolution stills and video.

## Physics and missions

### Planetary defense

- [ ] Discover an incoming asteroid, forecast the impact time and location, then plan an interception mission.
- [ ] Compare a kinetic impactor, a gravity tractor and fragmentation. Let the simulation determine which fragments still reach the planet.
- [ ] Follow entry, impact and climate effects. Compare each intervention against an untouched timeline.

### Cosmic physics

- [ ] Add a light travel time view that shows events as their light reaches each observer. Keep apparent positions separate from the physics calculation.
- [x] Compare straight rays, lensing and relativistic shifts around a nonrotating black hole. See [encounter models and limits](docs/exploration.md#encounter-models-and-limits).
- [ ] Extend black hole passes to rotating holes and frame dragging. Explore Doppler shifts and aberration from the ship’s own motion.
- [x] Compare neutron star mergers with expanding ejecta, gravitational waves and kilonovae.
- [x] Explore nebula collapse and star formation, then galaxy encounters at a larger scale.
- [x] Try [planet pairs, a rogue giant and tidal ring formation](README.md#close-encounters-between-planets).
- [x] Fly through a fictional [wormhole between Earth and Saturn](README.md#wormhole-travel).

## Phase 13 — Life outside the ship

Start with 13A and 13B so a pilot can walk from Asteria’s captain’s chair through the airlock, step onto the hull and return without a loading screen.

### 13A — Spacewalks (EVA)

- [ ] Walk to Asteria’s airlock, depressurize it to leave the ship in orbit and repressurize it on return.
- [ ] Inherit the ship’s orbital velocity on exit. Coast in zero gravity and use suit thrusters to manoeuvre and brake.
- [ ] Provide a safety tether and emergency return assistance.
- [ ] Track oxygen, thruster propellant and suit battery charge in Simulation mode.
- [ ] Put suit instruments on the astronaut’s wrist in VR.

### 13B — Hull exploration

- [ ] Model Asteria’s exterior at human scale, including lights, maintenance panels, antennas, radiators and engines. Load fine detail only at close range to protect VR performance.
- [ ] Use magnetic boots to walk around the hull, including its underside.
- [ ] Let pilots grab handrails and push off with their VR controllers.

### 13C — External maintenance

- [ ] Tie local damage to individual ship components so pilots can inspect the hull and diagnose failures.
- [ ] Use handheld tools to repair or replace damaged components and restore ship functions. Support physical tool interactions in VR.
- [ ] Add emergency repair missions after collisions or overheating.

### 13D — Walkable space stations

- [ ] Approach a station, dock and walk from Asteria through the docking corridor and airlock without a loading screen.
- [ ] Explore observation decks, hangars, engineering sections and living quarters.
- [ ] Simulate artificial gravity in rotating stations.
- [ ] Connect the existing docking services to walkable repair, refuelling and resupply areas.

## Phase 14 — A persistent universe

- [ ] Preserve a fleet of ships, stations and deployed equipment between visits.
- [ ] Build research outposts, space stations and a network of settlements.
- [ ] Deploy satellites, probes and telescopes.
- [ ] Collect physical samples and analyse them aboard Asteria.
- [ ] Offer optional mining, cargo transport and supply missions between worlds.

## Phase 15 — Beyond the Solar System

- [ ] Add nearby star systems and their known exoplanets.
- [ ] Plan interstellar journeys on a navigable three-dimensional map of the Milky Way and configure long-range warp travel.
- [ ] Model relativistic travel and time dilation during interstellar flights.
- [ ] Make binary stars, pulsars, neutron stars and black holes destinations for exploration.
- [ ] Generate planetary systems consistent with their host stars, including multiple-star systems. Leave room for rogue planets between stars.
- [ ] Keep a discovery catalogue of visited systems and surveyed worlds.

## Multiplayer exploration

- [ ] Share a solar system between desktop and VR players. Fly separate ships or split piloting, navigation and engineering duties aboard Asteria.
- [ ] Coordinate rescues and spacewalks, and run physics experiments together.

## Open verification and performance work

- [ ] Use [VR diagnostics](README.md#in-a-headset) on Quest 3 to check when the frame rate drops below 72 fps and how render scale and frame times change. Record VR and mixed reality separately. Include close-ups, throws, fast-forward, debris, disks, climate effects and replay comparisons. See the [VR notes](docs/vr.md).
- [ ] Check the physical cockpit, wrist menu and deck transitions on the headset. Repeat the recording outside Asteria once spacewalks and hull detail are available.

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
