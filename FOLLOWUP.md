# Sunward follow-up

Phase 11 connects flight to the physics roadmap below. Resume with the first unchecked item.

## 6F — Supernovae and binary stars

**Nearby supernova** models the earlier radiation flash and the later ejecta impact. In flight, use **Ops → Science → Blast monitor** to track both arrivals at the ship.

- [x] Track when the ejecta reach each moving world, separately from the earlier flash. Record shock arrival on the timeline.
- [x] Model the effects of ejecta impacts on motion, heat and atmospheric loss. Use the same starting conditions at several explosion distances to compare outcomes.
- [ ] Add recoil to neutron stars and black holes at core collapse. Check how a kick changes a binary companion’s orbit or ejects it.
- [ ] Extend the existing stellar wind capture model to handle mass transfer in close binaries, including Roche-lobe overflow and the resulting orbital changes.

## 6G — Relativistic gravity

- [x] Add relativistic corrections to orbital motion and check Mercury’s perihelion precession against a Newtonian control run.
- [x] Improve close passes and capture around black holes. Document where the simulation’s approximations break down and distinguish orbital effects from visual lensing.

## 6H — Planet formation and long-term evolution

- [x] Introduce protoplanetary disks and model how collisions and accretion grow larger bodies.
- [x] Extend the simulation to follow how planetary systems evolve over long periods. Check orbital drift, conservation and performance as the number of bodies grows with `bun test/century.ts`.

## Open verification and performance work

- [ ] Measure frame rate, resolution and frame time on a physical Quest 3 in VR and mixed reality. Include close-ups, throws, fast-forward, debris, disks, climate effects and replay comparisons. The latest experiment features were tested in emulation. See [VR notes](docs/vr.md).
- [ ] Profile startup before deciding whether to split the main JavaScript bundle. The 6E.2 production build passed with one Vite size warning at 837 kB minified and 268 kB gzipped.

Keep the selected time speed and pause state intact when launching experiments. Make new outcomes reproducible across replay, branching and saves, and keep headset performance a priority.
