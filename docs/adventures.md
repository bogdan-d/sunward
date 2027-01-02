# Sunward adventure plan

**Phases 13, 14A, 14B, 14C, 14D, 14E, 14F, 14G, 15A, 15B, 15C, 16A, 16B and 16D are playable.** Tick each item here when it works in the game. The [project checklist](../FOLLOWUP.md) tracks the other work.

The first adventure starts with a weak distress call above Saturn’s rings. A freighter is drifting with its lights flickering and a breach in its hull. Nobody answers. The pilot has to leave Asteria, board the wreck and discover why something in the cargo hold is still drawing power.

## What to build first

1. **13A and 13B.** Walk from the captain’s chair to the airlock, float outside, explore the hull and return without a loading screen.
2. **14A, The Silent Freighter.** Make the whole trip playable, from catching the signal to returning with evidence. Build the first scanner and circuit repair from 13C as the story needs them.
3. **Finish 13C and 13D.** Extend the tools to ship maintenance, then open a docked station for exploration.
4. **Expand the adventure catalogue.** Start with stories that use existing destinations. Pair the others with the environments they need in Phases 15–17. Phase 18 brings those systems together in larger missions.

Keep adventures optional. A pilot can ignore a signal and keep flying. Preserve free exploration, experiments, time controls and existing flight saves. Label fictional discoveries separately from [historical Moments and scientific reconstructions](exploration.md).

## Phase 13 — Life outside the ship

### 13A — Spacewalks (EVA)

- [x] **13A.1 — Airlock.** Extend the [walkable decks](../README.md#walking-aboard) with a route to the airlock. Close the inner door, depressurize, open the outer hatch and reverse the cycle on return. Show pressure and door state at both ends. Let the pilot cancel a cycle safely.
- [x] **13A.2 — Free flight.** Inherit Asteria’s orbital velocity on exit. Coast in zero gravity, use suit thrusters to move and rotate on all three axes, then brake relative to the ship to reboard. Keep Asteria moving while the pilot is outside.
- [x] **13A.3 — Safe return.** Add a retractable tether, a visible airlock marker and emergency return assistance. Make it possible to recover after drifting out of reach or losing controller tracking.
- [x] **13A.4 — Suit.** Add a helmet light, visor reflections, breathing and suit sounds. Show relative speed, distance home and reserves on the wrist in VR and on screen elsewhere. Track oxygen, propellant and battery consumption in Simulation mode. Keep Exploration forgiving.

**Flight check.** Leave a coasting Asteria, let go without firing the thrusters, then push away, brake and return. Check for jumps in position or speed at both hatches. Repeat with the tether extended and with return assistance.

### 13B — Hull exploration

- [x] **13B.1 — Human scale.** Give the hull lights, handrails, maintenance panels, antennas, radiators and engines. Match the airlock and windows to the interior. Load fine detail only at close range.
- [x] **13B.2 — Handholds.** Grip a rail, pull along it, push off and catch another. Use tracked hands or controllers in VR and offer equivalent grab and release actions on screen.
- [x] **13B.3 — Magnetic boots.** Walk around the flank and underside, detach into a drift and reconnect. Offer a comfortable orientation change in VR and keep the return route visible.

**Flight check.** Reach an antenna on the far side of the hull, look back through the observation dome, then return to the chair. Check that the ship stays solid, handholds stay within reach and the horizon never rolls unexpectedly in VR.

### 13C — Tools and repairs

- [x] **13C.1 — Diagnose and reconnect.** Scan a failed panel, open it, follow the circuit and reconnect power. Make the result visible in the room and on the relevant instrument. Use this interaction aboard the freighter first.
- [x] **13C.2 — Cut, weld and replace.** Free jammed doors with a cutter, repair damaged fittings with a welding torch and carry spare parts to their sockets. Let VR pilots handle tools directly. Give desktop and touch players precise ways to aim, attach and release them.
- [x] **13C.3 — Emergency maintenance.** Add repair missions after collisions or overheating. Link local faults to actual ship functions. Include damage from incoming fire when [combat work resumes](../FOLLOWUP.md#combat-enhancements-on-hold).

**Repair check.** Diagnose a fault in Engineering, locate the same component outside and repair it. Return to the bridge and use the restored system. Check that leaving a repair half finished keeps the fault visible.

### 13D — Walkable space stations

- [x] **13D.1 — Dock and cross.** Extend [station docking](../README.md#orbital-traffic) so the pilot can walk through the docking corridor and airlocks without a loading screen, then return and undock.
- [x] **13D.2 — Explore.** Connect the fixed docking spine to rotating habitats. Move between zero gravity and artificial gravity to visit observation decks, hangars, engineering and living quarters.
- [x] **13D.3 — Meet the residents.** Find crew and missions aboard stations. Connect workshops and fuel depots to the ship’s existing repair and refuelling services. Add resupply points.

**Docking check.** Walk from Asteria into a rotating habitat, refuel at the station and return through the docking spine. Verify the fuel level at the helm and undock while the station continues along its orbit.

## Phase 14 — Mysteries, discoveries and adventures

Let pilots stumble on a wreck, intercept a transmission, investigate a sensor anomaly or accept a lead at a station. Give each story environmental clues, objects the pilot can handle and a decision that changes the outcome.

### 14A — The Silent Freighter

Build one complete investigation near Saturn. Start with the existing [mission log](../src/sim/missions.ts), [orbital traffic](../src/sim/traffic.ts) and [flight saves](../README.md#saving-a-flight). The pilot should be able to work out where to go from the environment, with extra guidance available on request.

- [x] **14A.1 — Catch the signal.** Hear a repeating distress call and see its bearing on the receiver. Sweep a directional antenna and compare readings from two positions to narrow the search. Let the pilot put the call aside and return to it.
- [x] **14A.2 — Intercept the wreck.** Find the freighter against Saturn’s rings, match its drift and inspect its flickering lights and torn hull. Identify a reachable handrail and an entrance by flashlight.
- [x] **14A.3 — Board.** Leave Asteria on a tether, catch the wreck and enter through the breach. Navigate dark, weightless corridors past floating equipment. Leave enough clues to find the way back in a blackout.
- [x] **14A.4 — Restore emergency power.** Trace a dead circuit with the scanner and reconnect it. Watch the corridor lights come on and a terminal boot. Read the captain’s log and recover the flight recorder to reconstruct the crew’s last actions.
- [x] **14A.5 — Follow the unexplained load.** The log describes an unidentified object recovered shortly before contact was lost. Follow the remaining power draw to the cargo hold. Give the pilot a choice, such as isolating the hold or keeping it powered to investigate further.
- [x] **14A.6 — Bring back evidence.** Return to Asteria, review the findings and see how the decision changed the wreck. Record what the pilot actually discovered. Support leaving early, resuming from a saved flight and replaying for another outcome.

**Playthrough check.** Follow the signal without a precise destination marker, restore power, make a choice and get home. Try leaving before the repair, revisiting after the repair and choosing a different outcome on replay. Check that skipping the call leaves ordinary flight and existing rescues intact.

### More adventures

Build these as their locations and equipment become playable.

- [x] **14B — [Beneath Europa](../README.md#beneath-europa).** Drill through shifting ice, deploy a submarine and follow a moving sonar contact beyond the reach of the floodlights. Pair with 16A.
- [x] **14C — [Echoes of Saturn](../README.md#echoes-of-saturn).** Decode a transmission from inside the rings. Navigate moving ice, locate the source and decide whether to answer.
  - [x] **14C.1** Compare pulse trains on the receiver and save a partial solution.
  - [x] **14C.2** Fly the ring passage by hand or in assisted legs. Investigate on a tether, return to decide and keep a journal record across replays.
- [x] **14D — [The Lost Expedition](../README.md#the-lost-expedition).** Follow rover tracks to an abandoned Martian base. Send a reconnaissance drone into a cave, then descend to recover evidence of the missing crew. Pair with 16B.
- [x] **14E — [The Last Light](../README.md#the-last-light).** Board a station falling toward Jupiter. Restore power in time to correct its orbit or use the remaining time to evacuate. Build on 13D.
- [x] **14F — [The Visitor](../README.md#the-visitor).** Track an interstellar object on an unusual trajectory, match its rotation, anchor to its surface and retrieve a sample for analysis aboard Asteria.
- [x] **14G — [The Dark Side](../README.md#the-dark-side).** Search a permanently shadowed lunar crater by headlight. Place instruments around an artificial structure and use their readings to investigate it. Pair with 16B.
- [x] **14H — [The Other Side](../README.md#the-other-side).** Read the charts on three stones, find the gate that they point to, and piece together the history of an ancient civilization from its ruins outside the Milky Way. Decide what happens to what it left behind.

## Phase 15 — A living, persistent solar system

- [x] **15A — [Events in flight](../README.md#events-in-flight).** Follow passing distress calls, meteor showers, solar storms, unidentified contacts, station failures, rescue and evacuation requests, and scientific anomalies. Investigate, defer or ignore them.
  - [x] **15A.1** Choose the encounter frequency, follow bearings from the cockpit and keep events in flight saves and the journal.
  - [x] **15A.2** Respond to a local emergency or investigate drifting wreckage.
  - [x] **15A.3** Observe a meteor shower and recover from solar interference.
  - [x] **15A.4** Investigate an unknown contact, transmission or transient anomaly.
- [x] **15B — [Discovery journal](../README.md#discovery-journal).** Record places, readings, recovered logs and decisions. Preserve the fleet, stations, waypoints and deployed equipment between visits. Check that a return trip finds the same object in its updated location and condition.
- [x] **15C — [Field science](../README.md#field-science).** Deploy reconnaissance drones, instruments, satellites, probes and telescopes. Collect physical samples, carry them back and analyse them aboard Asteria. Link results to the original [field expedition](../README.md#field-expeditions).
- [ ] **15D — Outposts and fleet.** Establish research bases, build and expand stations, connect settlements and recover abandoned spacecraft for the fleet. Offer optional mining, cargo and supply missions between worlds.
- [ ] **15E — Crew.** Give the science officer discoveries to report, the engineer faults to diagnose, the navigator routes to recommend and the copilot a course to fly while the captain walks the decks. Run crew behaviour and contextual dialogue locally, with routines the pilot can see aboard ship.

## Phase 16 — Extreme planetary exploration

- [x] **16A — [Europa](../README.md#beneath-europa).** Survey shifting ice, drill a shaft and lower a submarine into a fictional subsurface ocean. Use depth instruments, floodlights, suspended particles and directional sonar to explore and find the way back to the shaft.
- [x] **16B — [Moon and Mars](../README.md#moon-and-mars-field-trips).** Explore lunar lava tubes, historic landing sites and abandoned probes. Fly Martian canyons in dust storms, trace rover tracks and search abandoned colonies and caves.
- [ ] **16C — Io and Enceladus.** Route around erupting volcanoes and lava flows on Io. Fly through geysers on Enceladus and bring plume samples home.
- [x] **16D — [Saturn and Titan](../README.md#saturn-and-titan).** Navigate dense moving ring ice. Cross Titan’s methane lakes in the rain and explore beneath the surface.
  - [x] **16D.1** Fly between boulders, avoid impacts and step outside on a tether.
  - [x] **16D.2** Explore the shore and river in an amphibious sub, dive beneath the lake and log samples at different depths.
- [x] **16E — Venus, Jupiter and the Sun.** Attempt time-limited [danger dives](../README.md#danger-dives) to the ground of Venus, the cloud tops of Jupiter and the loops of the Sun, and past the jets of Enceladus and the volcano Pele on Io.
- [ ] **16E, continued.** Sink below the cloud tops of Jupiter, into lightning. Send a probe to the ground of Venus and watch it last for an hour.

## Phase 17 — Beyond the Solar System

- [x] **17A — Navigation.** Pick a destination from 21,296 real stars on a [three-dimensional map](../README.md#the-star-map), jump there and see the sky change. A second gate belongs to [The Other Side](../README.md#the-other-side).
- [ ] **17B — Travel and destinations.** Model relativistic travel and show elapsed time aboard ship and at home. Make binary and multiple stars, pulsars, neutron stars and black holes destinations the pilot can approach.
- [x] **17C — New worlds.** Give stars without known planets [invented ones](../README.md#the-star-map) that suit them, with their own geology, oceans, rings, skies and plants. Land on them and walk there. Rogue planets between the stars are still missing.
- [x] **17D — Return visits.** Keep a [log of visited stars and scanned worlds](../README.md#discoveries), name them, follow leads to rare finds and come back later. Bases are part of 15D.

## Phase 18 — Large-scale space adventures

- [ ] **18A — Fleet missions.** When [combat work resumes](../FOLLOWUP.md#combat-enhancements-on-hold), connect pirate attacks, escorts, convoy protection, hostile boarding and capital ship battles. Let the pilot direct allies from Asteria’s bridge.
- [x] **18B — [Planetary defense](../README.md#planetary-defense).** Reach an asteroid on course for Earth and deflect it or break it up. The simulated paths of the rock and its fragments decide the outcome.
- [ ] **18B, continued.** If an impact is still likely, evacuate people and follow the atmospheric and surface consequences.
- [ ] **18C — Cooperative play.** Share a solar system across desktop and VR. Fly separate ships or divide piloting, navigation and engineering aboard Asteria. Coordinate a rescue, a spacewalk and a shared physics experiment.

## Checks for each playable milestone

- Exercise the activity from entry through return on desktop, touch and VR. Check that the pilot can pause, release controls, recover from lost tracking and leave without getting stuck.
- Verify that ordinary flight, free exploration and the original experiment still work after an adventure. Check saved progress at supported save points and load a flight from before the change.
- Record headset emulation and physical hardware results separately. Use [VR diagnostics](../README.md#in-a-headset) to check frame time, render scale, comfort and readability against the Quest 3 target of 72 fps. Leave untested hardware checks open in the [project checklist](../FOLLOWUP.md#open-verification-and-performance-work).
