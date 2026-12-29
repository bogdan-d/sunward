# Sunward follow-up

Use this checklist for planned features and outstanding checks. Add new work under the relevant phase and tick items as they ship.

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
- [ ] Refuel, repair and resupply Asteria while docked.

## Phase 14 — A persistent universe

- [ ] Preserve ships, stations and deployed equipment between visits.
- [ ] Build research outposts and orbital infrastructure.
- [ ] Deploy satellites, probes and telescopes.
- [ ] Collect physical samples and analyse them aboard Asteria.
- [ ] Connect resource extraction to cargo transport and supply missions.

## Phase 15 — Beyond the Solar System

- [ ] Add nearby star systems and their known exoplanets.
- [ ] Plan interstellar journeys on a three-dimensional galactic map.
- [ ] Model relativistic travel and time dilation during interstellar flights.
- [ ] Make binary stars, pulsars, neutron stars and black holes destinations for exploration.
- [ ] Generate planetary systems consistent with their host stars.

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
