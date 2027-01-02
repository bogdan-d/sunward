<img src="assets/icon.svg" width="64" height="64" alt="">

# Sunward

An interactive solar system in the browser. Everything is where it really is on the date shown, and drawn from what spacecraft have actually seen.

**[Open it in your browser](https://bogdan-d.github.io/sunward/)**, on a computer, a phone or a VR headset. There is nothing to install.

![The whole system, Saturn, comet 3I/ATLAS passing Mars, and the Moon's shadow crossing Egypt](assets/screenshots.jpg)

To run it yourself, with [Bun](https://bun.sh):

```sh
bun install
bun dev        # then open http://localhost:5173
```

`bun run build` writes a static site to `dist/` that works from any folder on any host. `bun run check` type-checks and tests. Every push to `main` is checked, built and published by [this workflow](.github/workflows/pages.yml).

See the [project checklist](FOLLOWUP.md) for planned features, open verification tasks and completed follow-ups.

## What you can do

Sunward opens with the whole solar system in view, running in real time. Choosing a world keeps your speed. The clock holds while you edit on the page or aim a throw. Launching, applying changes or cancelling preserves your speed, direction and pause setting.

On desktop, drag with the left button to spin the view. Drag with the right button for a precise turn that stops when you release. A right-click stops the spin without selecting a world. While aiming a throw, hold the middle mouse button and drag to pan, scroll to zoom, drag sideways with the right button to rotate and use the left button to launch.

- **Visit a world.** Choose from 53 places including the Sun, 8 planets, 28 moons, 5 dwarf planets, comets, asteroids and spacecraft. Click one, pick it from the list, or press `/` and type.
- **Pilot a ship.** Choose **View → Pilot ship** or press `J` to take the helm of Asteria. Start in Earth orbit from the overview, or visit a planet or moon first. Switch to **Chase** to see the ship from outside.
- **Try a drone drill.** Press `J` from the overview, then `4` to deploy three practice drones. Hold `Y` to fire. Press `Z` to turn toward the next drone in Arcade.
- **Duel a fighter.** Select the Moon, press `J` to enter lunar orbit and press `5` to challenge Shrike. You can start a duel in any orbit.
- **Walk on the Moon.** Select **Moon**, set flight time to **100×** and choose **Autopilot → Land**. After touchdown, choose **Walk outside**. Look past the ship for Earth.
- **Free roam.** Press `F` or choose **View → Free roam** to take over where you are, even halfway through a flight. Drag to look around. Use `W A S D` to fly and strafe, `Q` to descend, `E` to rise and `Shift` to boost. On a touchscreen use the pad and the up and down arrows. Scrolling or pinching moves you along your line of sight.
- **Run time** forwards or backwards with the lever, from real time to six months per second, or click the date to jump between 1100 and 2400.
- **Slide from Model to Real.** The model enlarges worlds so you can see them. Real shows how empty space is.
- **Relive moments** such as the 2027 eclipse over Egypt, Venus crossing the Sun, or the Pale Blue Dot.
- **Look inside** the Sun, the planets and the larger moons.
- **Experiment.** Throw a comet, give the Moon a push, put a second Earth in orbit around Saturn or see what happens if the Sun disappears.
- **See it from Earth**, as through a telescope.
- **Step inside** with a VR headset.

In free roam, drag with either mouse button to look around as you fly. In Firefox, start a right-drag before holding `Shift` to boost. Firefox reserves `Shift` + right-click for its menu.

You slow down near a world and speed up in open space. Use `−` and `+` to adjust **Flight speed** from ¼× to 4× independently of the clock. **Face Sun** turns you in place. Press `F` again to return, pick a world to follow it or press `Esc` for the whole system. While flying, use **View** for asteroids and clouds because `A` and `E` steer.

### Discover

Open **Discover** on screen or on your wrist. Browse 28 dated Moments, 31 editable scenarios and nine encounters. On screen, search by name, world or year and filter by topic. **Timeline** sorts dated events by their highlights. **Nearby** suggests visits connected to the selected world and its moons. **Surprise me** picks from the current list and takes you straight to the highlight of a dated event.

Use **Free flight** to look around and **F** to return on desktop. In a headset use **Discover → Leave free flight** or B/Y. **Take the helm** gives the ship its own clock. Leave the ship to return to the view and time you left behind. The headset has a magnified view for the three telescope Moments, including **Pale Blue Dot**.

Choose the star or **Favorite** to keep an entry in **Discover → Saved**. **Bookmark** saves the time, viewpoint and encounter settings, including a free camera or a survey flight. Experiments include their runs. Open a bookmark to return paused at the saved speed. Saves stay in this browser on this device. Save before opening a different date or replacing an experiment. Clearing site data removes these saves.

Start any dated Moment, pause where you like and choose **What if?** to try changes at that instant. For example, choose **Total eclipse over Egypt → Luxor → Totality → What if?**. Make the Moon 10% larger or move it 10% closer. Switch between the two skies and compare the percentage of Sun covered at your site with the shadow diameter. Try the same thing near sunset in Burgos. **Reset changes** keeps your previous run in the experiment timeline. **Return to moment** restores your original viewpoint and pauses at the starting instant. If you have runs to keep, bookmark them before confirming **Discard runs and return?** See the [model limits](docs/exploration.md#timing-and-reconstruction-limits).

### Rare events

Open **Discover → Moments** on screen or on your wrist. Choose **The Great Gathering** and **Pause at peak**. The blue sector is the shortest arc containing all eight heliocentric longitudes. On 19 May 2161 it spans about 69°, in agreement with [Planetarian, March 1996, p. 16](https://cdn.ymaws.com/www.ips-planetarium.org/resource/resmgr/planetarian/v25n1-March1996.pdf#page=16). **Make it exact** starts a hypothetical run at the instant on the clock. Each planet keeps its distance, speed and local moon system. **Compare sky** adds the unchanged sector in violet. Try **Beyond Neptune** for the view along the line. Step up to a day per second to see the planets separate.

In **Total eclipse over Egypt**, choose **Luxor**, then **Totality**. Switch between the reconstructed ground view, Earth orbit and the view back from the Moon without advancing the clock. In a headset the lunar view brings Earth closer along that sightline. Contact buttons pause at the selected instant. **Replay** starts the event again at its original forward speed from the current viewpoint. **Take the helm** starts a private flight above the dayside. Use the flight clock to follow the shadow, then leave the ship to return to the same viewpoint and time.

**The Great American Eclipse** and **Total solar eclipse over Spain** offer the same controls. Use the **Path** buttons to follow the shadow across the globe. Choose **Dallas** or **Burgos** to see it from the ground. The local sky magnifies both discs up to 24×. The globe uses geometric positions. Its shadow can differ from NASA’s centre line by tens of kilometres and farther near sunset.

The menu runs from the medieval gathering to 2161. Compare the four gatherings from above, or watch all seven other planets in the sky over Tenerife in **The planetary parade**. The clock uses the Gregorian calendar throughout. For 11 April 1128 Julian, look for 18 April 1128.

In **Earthrise**, match the view at three Apollo 8 exposures. In **Every sunset on Earth**, switch between the copper Moon and a view looking back at Earth from the lunar surface. Try **Eclipse on Mars** for a much shorter crossing. **Shoemaker–Levy 9** lets you watch a comet arrive in pieces, then jump to the plume and the scars on Jupiter.

Follow Voyager 2 through all four giant-planet flybys or choose **Farewell to Pluto** and **Look back** for the crescent seen from New Horizons. **Take the helm** places you alongside the probe during the encounter. See [sources and reconstruction limits](docs/exploration.md#sources-and-limits-of-the-reconstructions) for the observation sites, local times and approximate views.

**Experiment → Scenarios → Planetary blackout** sends a gas giant between Earth and the Sun. Try 1 minute per second. The default puts the whole dayside in shadow for roughly 28 minutes. Start a new run at the same date with a 70,000 km offset to see a partial eclipse. **Compare runs** shows how much light is lost, how much of the projected dayside is in total shadow, the accumulated time in complete darkness, Earth's bulk temperature and the change in its velocity relative to the unchanged sky. Temperature changes are in millikelvin, a thousandth of a degree each.

### The Climb

Open **Discover → Moments → The Climb** to watch a civilisation climb the [Kardashev scale](https://en.wikipedia.org/wiki/Kardashev_scale) from today to Type II. This is an optimistic future, not a forecast.

The story starts over Earth’s night in 2027, at six months per second. Cities grow together, power stations gather in orbit, and from 2033 lifts and a ring go up around the equator. In 2047 humanity uses 10¹⁶ watts, which is Type I. The view then moves out to the Sun, where collectors spread band by band until they capture almost all of its light in 2087. Their number doubles about every 14 months, so the swarm grows from 1% to complete in under eight years. Time slows down once it is finished.

- **Pause, rewind or jump** to any stage. Everything follows from the date. Visit any world and the timeline goes on. **Show guide** brings you back and **Leave** returns the present-day Sun.
- **The Moon** gains settlements too, first at its south pole. **Mercury** is dug away as the swarm grows. By the end 3% of it is left.
- **Sun from Earth** looks at the swarm from home at its true size, 29° across in the sky.
- **Infrared** shows heat instead of light. Once the swarm is finished the Sun is hidden, but the swarm around it shines. Astronomers look for this glow around other stars.
- **Daylight for Earth** keeps a gap in the swarm that follows Earth. Turn it off and Earth goes dark with the other planets.
- **Steer heat past Earth** decides where the captured energy goes. All of it leaves the swarm again as infrared heat. Without steering, a dark Earth stays at about 34 °C and one that keeps its daylight heats to about 80 °C. With both the daylight and the heat gone, its oceans freeze within a few years.
- **Slower pace** tells the same story over 300 years.
- **Music** grows with the civilisation and falls dark with the Sun. It starts with the sound setting of the ship. Turn it off or on under **Choices**. Aboard your ship, **Bridge sound** turns it off together with everything else.

The guide sorts its buttons into **Places**, **Dates** and **Choices**.

**Take the helm** starts where you are looking. From the swarm you fly among the collectors, with mirrors 120 km apart below you and the Sun overhead. They are solid. Look for a dark gap in the honeycomb to slip through to the dark side. Without the arcade controls a collision throws you back and can damage the ship.

From Earth you start beside the ring, 1,000 km up, once its first pieces are in place. It is solid too, and carries three stations, **Halo**, **Nimbus** and **Aureole**. Open **Ops → Traffic** to rendezvous and dock, then walk aboard as at [any station](#visiting-a-station). Within 400 km of a lift, **Ride a lift down** takes you along its cable to the ground in under a minute, and **Ride a lift up** back to the top of the ring. Touch the controls to take over on the way.

Fly to Mercury and break it up with the lance or Nightforge, and the builders no longer need to dig. The swarm then grows half as fast again. The change stays when you leave the ship, and **Mend Mercury** undoes it.

Once the swarm is finished, **On to Type III** leads to [the galactic age](#encounters-beyond-the-solar-system).

Throwing something in or changing a world ends the timeline and starts an ordinary experiment. See [what is modelled](docs/exploration.md#the-climb).

### Close encounters between planets

Open **Discover → Scenarios**. Use **Adjust setup** to change one parameter, then **Start as a new run** to keep both experiments for comparison.

- **Neptune’s ice ring** starts with a moon of ice called Rime. Try **After 3 hours** to see it near the limit, then **After 30 hours** to see the ring. Raise the closest approach to 55,000 km and try again.
- **Binary Venus** adds Cinder to Venus’s orbit. Turn on orbit paths and choose **Shared centre**. A gold cross marks the centre of mass when visible. Try **Half an orbit** to watch the pair swap sides. To compare the same instant, choose **After 4 hours** in both runs, first at 40% of Venus’s mass and then at 5%.
- **Rogue gas giant** sends Nomad past Mars. Compare Mars’s speed with solar escape speed at **After 6½ hours** and **After one day**. Check how many moons Mars keeps when Nomad passes farther away.

### Encounters beyond the solar system

Open **Discover → Encounters** on screen or on your wrist. Catch a pulsar beam, fly over an accretion disk, visit a nursery of young stars, watch a magnetar flare, follow a neutron star merger, skim an orphan world’s auroras, fly inside a planetary nebula or watch two galaxies collide or see a whole galaxy settled star by star. Try **In the disk** to ride with a galaxy as its neighbour passes.

Choose a viewpoint, pause at a landmark or drag the time bar. **Slower** and **Faster** change local playback from reverse through slow motion to double speed. **Return to solar system** restores the original view, experiment and clock. See [encounter models and limits](docs/exploration.md#encounter-models-and-limits) for what the simulations measure.

Pause to compare different models at the same instant.

- In **The dark heart**, choose **Photon ring**. Switch from **Straight rays** to **Lensing only** to see light bend around the hole, then **Full relativity** to see the disk’s brightness and colour change.
- In **The stellar nursery**, choose **After 2,500 years**. Compare the **Dense core** and **Diffuse core**, then advance to **Outflows**.
- In **The galactic age**, choose **From home** or **Overview** and compare the three kinds of ships at the same point of their journey. The panel shows how many years each has taken. At a tenth of light speed a dark bubble crosses the galaxy in about 4 million years, Type III. Ships **Like today’s probes**, at the speed of Voyager 1, need about 630 million, and the turning galaxy winds their wave into a spiral. **Infrared** shows what the eye no longer sees.
- In **The final dance**, choose **Remnant** and switch between the three mass pairs. Compare their ejecta at **Kilonova**. These are illustrative outcomes.

**Take the helm** (`J`) opens Asteria’s survey bridge. These visits use free-flight controls and a local instrument strip. The regular mission, combat and fuel systems stay in the solar system. Drag to turn, fly with `W A S D`, move down and up with `Q E`, and hold Shift to boost. Use the pad on touch screens. In VR you fly from behind the ship as in the solar system: hold a trigger or a pinch and point, or use the thumbsticks. Press Y for the bridge, where the left stick flies and the right turns or changes altitude. **Exit ship** (`J`, or B in VR) restores the observation at the instant you boarded. **Free flight** (`F`) gives you an unobstructed view.

### Flying Asteria

Press `J` or choose **View → Pilot ship**. New flights start in **Arcade**. Click the sky and move the mouse to steer. Hold `W` to fly toward the white sight, then let go to slow down. Press `Esc` to release the mouse. Dragging or the arrow keys also work. Choose **Helm → Orbital** to fly with gravity and inertia. The browser remembers your choice for new flights.

**Arcade** keeps your starting orbit until you move or brake. Your speed rises in open space and falls near worlds, terrain and other craft. Use the cockpit scroll wheel, `−` and `=` (or `+`), or **Helm → Flight speed** to set it from ¼× to 4× independently of flight time. Tap `Space` for a quick dodge in the direction you're moving, or forward from rest. Hold for boost. `Shift` also works while you hold a movement key. Release the controls to slow down or press `X` to stop immediately.

Press `Z` to turn toward the amber marker, including a selected landing site. For a low pass, press `R` to level the ship with the local horizon, then fly forward. The ship keeps a small gap above the ground. After a manual warp, Arcade holds you near the world you reached.

Arcade travel is an exploration aid. The ship hands its local frame's velocity back to orbital flight when you switch modes or start a maneuver. Warp, burns, autopilot, manual docking and hover keep their own controls. Limited fuel and systems simulation require orbital flight. For a touchdown, use **Autopilot → Land** or **Hover** below 30 km. Resuming a saved arcade flight keeps the selected speed and releases the controls. Older saves resume in Orbital.

With a standard gamepad in Arcade, fly with the left stick and steer with the right. Use the left and right triggers to descend and rise, A to dodge or boost, B to brake and LB to face the target.

Open **Controls → Lessons** on screen or **Seat** in VR. **First flight** takes you through steering, thrust, slowing down and braking. **Navigation** teaches target selection, tracking and taking back control. **Landing** follows an assisted descent through touchdown and lift-off into a hover. Start the first two in orbit. In Orbital, turning off lift to face a target during a low hover can cause a crash.

Lessons use your current flight. The prompts follow what the ship actually does. **End lesson** leaves the course, autopilot and time setting alone. **Flight tips** gives a brief explanation when you engage the dampeners or switch modes. You can turn tips off and keep the lessons.

In **Controls → Keys**, select a flight action and press a key. An occupied key swaps the two actions. Reserved shortcuts stay in place. `Esc` cancels a change. **Reference** and the lessons show your current keys. **Restore default keys** returns to the table below. Free roam, walking and the rover keep their own bindings.

Use **Controls → Steering** for turn speed, inverted pitch, vibration and flight tips. Inversion applies to mouse and stick steering. Your browser saves these settings and the flight key layout on this device when storage is available. Loading a saved flight restores that flight’s turn speed.

Try a lunar orbit. Select **Moon** under Navigation and press **Jump**. Set flight time to **100×** and watch the Moon move across the window. Turn to follow it. Your nose points along the white sight, while the cyan marker shows your direction of travel when it's in view. The amber marker points to the navigation target.

| Desktop | Flight control |
|---|---|
| Drag or arrows | Pitch and yaw |
| `1` / `2` / `3` | Select laser / railgun / missiles |
| <kbd>`</kbd>, left of `1` | Fire or stop the ship lance at your navigation target |
| `Y` or left mouse while captured | Hold to fire |
| `4` / `5` | Start, end or retry the drone drill / fighter encounter |
| `6` / `7` / `8` | Lock or release the marked enemy / select the next enemy / toggle Arcade tracking assist |
| `9` | Start, end or retry survival. During Vesta · 3 waves or a multi-wave custom battle, end or retry that run. |
| `B` in Tactical battles | Balance the four shields |
| `0` | End combat training and safe all weapons |
| `Z` / `X` | Arcade turns to face the target once / brakes. Orbital rolls left / right. |
| `Tab` / right mouse while captured | Face target / brake |
| `W` / `S`, `A` / `D`, `Q` / `E` | Forward / reverse, strafe, descend / rise |
| `−` / `+` | Change arcade speed or orbital engine power |
| `I` / `R` | Toggle inertial dampeners / level with the horizon in Arcade or toggle rotation assist in Orbital |
| `N` / `M` | Toggle navigation instruments / chart and engineering display. The chart becomes radar while armed. |
| `Shift` + drag in Orbital / `C` | Look around the bridge / center the camera |
| Drag / scroll in Chase | Orbit the ship / zoom |
| `K` / `O` | Hold position / stabilize orbit |
| `Shift` with a movement key | Tap to dodge or hold to boost in Arcade. Hold with thrust for orbital boost. |
| `Space` | Tap to dodge or hold to boost in Arcade. In warp or Orbital, cut warp and brake. |
| `F`, then `W` / `S` | Toggle manual warp, then increase / decrease warp speed |
| `[` / `]`, then `G` | Select a destination, then jump into orbit |
| `H` | Toggle headlights, including on foot |
| `L` / `U` | Toggle landing gear / lift off into a hover |
| `B` | Walk outside after landing / board again |
| `Enter` | Leave the captain’s chair / take the helm |
| `Space` / `F` on foot | Jump / toggle the helmet flashlight |
| `V` / `R` on foot | Toggle the helmet display / visor reflections |
| `M` / `E` on foot | Open or close the surface map / plant a beacon |
| `Z`, then `+` / `−` on foot | Toggle binoculars, then change magnification |
| `G` after landing | Deploy, enter or exit the rover, or retrieve it from the bridge |
| `W S` / `A D` in Lynx | Drive or reverse / steer |
| `Space` / `Shift` in Lynx | Brake / hold for high speed |
| `F` in Lynx | Toggle the rover’s headlights |
| `V` / `C` / `R` in Lynx | Switch driver and chase views / centre view / recover upright |
| `T` / `P` | Cycle flight time through 1×, 10× and 100× / pause |
| `V` / `Esc` | Switch camera / exit ship |

#### Weapons and combat training

Asteria and Kestrel start with their weapons safe. Open **Ops → Combat** to arm a weapon. At least 8 km above the surface, choose **Start drone drill** for three practice drones or **Duel Shrike** for a single fighter. To take on a pair or trio, press **Fighters** to cycle through 1, 2 and 3, then choose **Fight squadron**. The ship slows to manoeuvring speed during training.

Before a fighter encounter or retry, press **Difficulty** to cycle between **Standard** (the original duel), **Veteran** and **Cadet**. Both the fighter count and the difficulty last for the flight. Cadets react slowly, underestimate a strafe and rarely flank. Veterans anticipate acceleration, make tight evasive passes and withdraw sooner to save their shields. Hull strength and damage are the same at every level. Drones ignore the difficulty setting.

Press `6` to lock the marked opponent. A bar above the brackets and a double arrow at the edge of the view follow that enemy through turns. Press `7` to cycle through live opponents or `6` again to return to automatic selection. The display shows range, how fast it changes (negative means closing), shield and hull. Combat targeting leaves your navigation destination alone.

In Arcade, `Z` turns to face the enemy once. For help following it, press `8` or choose **Tracking assist** in **Ops → Combat**. This locks the enemy and gently follows it within 30° of the bow, more slowly in VR. Steer, switch targets or press `8` again to disengage. You still control movement and firing.

- **Laser.** Light arrives at once, so there is nothing to lead. It strips shields quickly and cuts deeper the longer it stays on bare hull. It holds its focus out to 25 km, then weakens with distance. Point it at an incoming rocket and hold for about a third of a second to shoot the rocket down. Release to cool the emitters.
- **Railgun.** Throws a slug at 14 km/s every half second, alternating barrels. Aim at the cyan diamond, which shows where a moving opponent will be when the slug arrives. The slug carries your ship’s own motion too. Almost a third of its punch goes straight through a shield. Hold to repeat.
- **Missiles.** Cold gas throws a missile clear of the hull, then its motor lights and burns for under two seconds. Launch with green brackets and it steers itself, even if you turn away. Without them it flies straight. Its fuse goes off within 100 m of a target. The blast also damages anything within 850 m and destroys incoming rockets. Four tubes fire in quick succession and reload one at a time, two seconds each.

In Arcade, click the sky to capture steering, then hold the left mouse button to fire. On a standard gamepad, X cycles weapons and the ship lance, RB fires and Y toggles drones. Use the D-pad up to challenge the selected number of fighters, left to lock or release an enemy, right for the next enemy and down for tracking assist. On a touchscreen, select targets in **Ops → Combat**, drag to aim and hold **Fire**. Custom steering keys take priority over weapon shortcuts. If you have assigned `Y`, use `End` to fire. Weapon sounds follow the **Bridge sound** setting in **Helm**.

In ordinary drills, opponents wait for your first shot. Strafe to dodge the drones’ pink tracers. Shrike has heavier shields and alternating wing launchers. It leads a moving ship, so watch for a pink glow and change course as the rocket leaves the wing. Its rockets are unguided and fly straight. A Shrike below a third of its hull vents propellant, and its turns get sluggish.

**Tactical radar** takes the place of the star chart while armed. The white arrow is your ship, with the bow pointing up the display. The rings mark 1, 10 and 80 km. Red triangles mark enemies, green squares mark friendly craft and stations, amber dots mark practice rocks, and pink diamonds mark enemy shots. Stems connect contacts above and below you to the plane of the ship. The header shows the selected enemy’s height to the nearest 50 m. Chase and portrait views use a compact radar. Press `M` to hide or show it.

An amber arc and countdown warn of a predicted hit if you hold your course. The top of the sight is ahead and the bottom is aft. Change course to dodge. The countdown clears once the shot will miss, even if its marker is still visible. A red arc shows where your Guard took a hit. With **Bridge sound** on, the warning comes from the approaching shot and repeats faster as it closes.

**Cover.** Choose **Systems → Vesta fly-through**, wait for arrival, then arm a weapon to see the rocks as amber dots on the radar. Fly near a group of rocks and start a duel or squadron in **Ops → Combat**. Put a rock between you and an incoming shot to clear the warning. Both sides can destroy practice rocks, so cover can disappear. Leave room for the hull. Collision checks use spheres, so the very edge of an irregular rock can look slightly different from its hit area.

Crossed amber brackets and **Covered** mean an obstacle blocks the shot. Your pin stays on the enemy, but the railgun lead and missile guidance are unavailable until the line clears. Strafe around the rock or aim at it and fire to break it up. Planets and moons block fire in both directions and remain intact. Training still requires 8 km of altitude above a world, but you can pass closer to practice rocks.

Shrikes steer around moving rocks and planetary surfaces. If you hide, watch the radar for fighters flanking you from different directions. They wait for a clear launch path. **Taking cover** means a wounded fighter is trying to get behind a nearby rock. Catch it on the way out or break up the rock and land a hit to interrupt its shield recharge. In open space it retreats as usual.

The combat display shows Shrike’s range and manoeuvre. Turn into a flanking pass to keep it in sight. **On your six** means Shrike is behind you. Press `Z` in Arcade or click the steering stick in VR to turn toward it. Each press turns at most 180° and leaves you in control. At high speed you may need another press.

Shrike dodges incoming fire and retreats when its shield is low. If it gets clear for two seconds, it can recharge up to 65% before returning to attack. A hit interrupts the recharge. Use the laser to strip the shield, then missiles or the railgun to finish the exposed hull.

**Squadrons** stagger their rocket launches and attack from different directions. Shrike 01 has red stripes, 02 gold and 03 violet. Their numbers stay the same as ships go down. When one breaks off, a wingmate can fly between you and the retreating fighter. If the display says **02 in way**, your lock still follows the original target but Shrike 02 can take the hit. Strafe for a clear shot or switch to the escort.

**Guard** is your practice shield. Losing it ends the encounter and leaves your actual ship intact. Press `4` or `5` to retry, or `0` to clear the encounter and safe the weapons. Training runs in real time at every flight time setting. End it before saving a flight.

After a win or loss, the cockpit and **Ops → Combat** show elapsed combat time, damage dealt to enemy shields and hull, damage taken by your practice defenses, and usage and accuracy for each weapon you fired. The timer starts when combat begins and stops during flight pauses. Laser accuracy measures the share of beam time on target. Each slug and missile counts once, even if a blast hits several enemies.

#### Nightforge

Nightforge is a fictional station built around a captive star. Its lance melts a world’s core until the crust breaks apart from the inside. Asteria carries a smaller lance that does the same job more slowly.

1. Pick any world, moon, spacecraft or the Sun as your navigation target.
2. Open **Ops → Combat → Nightforge** and choose **Summon to …**. The station takes up a post with a clear shot and you jump in alongside.
3. Choose **Fire Nightforge**. The lance charges for about four seconds and burns for five. **Fire ship lance** needs no station, but takes 18 seconds of steady burning. Keep the target within about 24° of the bow.

**The ship lance has its own key.** Press <kbd>`</kbd>, left of `1`, to fire at your navigation target and again to stop. If it can’t fire, the display says why. On a gamepad, press X until **Ship lance** comes up, then RB. In VR, open **Ops → Combat**, choose **Ship lance** and pull the right trigger. B also cycles to it while a weapon is armed, and clicking the movement stick picks the next target. Pull again to stop. It stays off during combat training.

**Line of sight.** Any body between the lance and its target blocks the beam. The page shows whether each lance has a clear line. If something drifts into the way or you turn too far, the beam stops and the core slowly cools. The shot resumes once the line is clear. After the core reaches 100%, nothing can stop the meltdown.

The station can also fire on distant targets from its current post. A black hole swallows the beam, and you cannot fire on a world you are standing on or docked above. Once a world is gone, its moons and the ships around it fly on under the gravity that remains. Destroy the Sun and the system goes dark. The debris stays where the world was until you leave or destroy another one. You can fly among the pieces.

**Restore worlds** resets the flight to its departure. Your original timeline is never touched. A saved flight remembers the station and the missing worlds, but not the debris. The final flash is softer in a headset and with reduced motion turned on.

#### Custom battle

Open **Ops → Combat → Custom battle** on the flight panel or VR wrist menu. Press a setting to cycle its value, then choose **Start battle**.

- **Location** lets you fight **Here** at your current position, jump into **Lunar orbit** or fight among the rocks at **Vesta**. Local battles require 8 km of clearance. The other locations need a working jump drive.
- **Defenses** starts on **Guard**. Choose **Tactical** for four directional shields protecting a 100-point practice hull. Older presets use Guard.
- **Opponents** cycles through one, two or three Shrikes and a group of three drones. **Difficulty** sets fighter tactics or how often drones fire. The regular drills keep their own settings.
- **Start** sets when enemies attack. **First shot** waits until you fire. **Countdown** gives you a three-second radar warning. Opening the flight panel or wrist menu pauses the battle.

Choose **Retry battle** for a fresh attempt with the same settings or **Edit battle** to change them. After the fight, `4` retries a drone battle, `5` retries a fighter battle and `9` retries a multi-wave battle. **Safe weapons** ends training and leaves you at the chosen location.

**Edit waves** opens the lineup. Select a wave and change its opponents or difficulty. **Add wave** appends a copy of the selection, up to five waves. **Move earlier** swaps a wave with the one before it. **Remove wave** takes it out of the lineup. Choose **Done** to return to the setup.

For each wave after the first, set **Guard before** or **Hull before** to restore 0, 15, 30, 50 or 100 points during the five-second break. The default is 30. Both start at 100 and cannot exceed it. Only the opening wave waits for your chosen start signal. Later waves attack automatically. At Vesta, destroyed rocks stay gone until you retry.

For example, try two Cadet Shrikes at Vesta, then three Standard drones with no repairs, then one Veteran Shrike with 15 points of recovery. The final report scores the whole run. Custom scores leave the five-wave, Endless and Vesta records unchanged.

**Presets** has six slots on this device. Choose an empty slot, press **Save preset** and type a name or keep the suggested one. In VR, point at the wrist keyboard and press the trigger to type. Select a saved battle and choose **Play preset** or **Load into editor**. Overwriting or deleting a preset requires confirmation. If the browser blocks storage, changes last only for the current session.

#### Tactical defenses

Each shield covers a quarter of the ship. Fore protects the bow, aft the rear, port the left and starboard the right. Your heading at impact determines which shield takes the hit. Open **Ops → Combat** to check all four. Turn a fresh shield toward the next shot while the damaged one recharges.

Each sector holds 40 points. Drone shots cost 12, collisions at Vesta cost 15 and Shrike rockets cost 20. Any damage the shield cannot absorb reaches the practice hull. At zero hull the battle ends. Your ship’s flight systems are unaffected.

After four seconds without a hit on that sector, it recovers four points per second, including during wave breaks. Hull repairs only happen between waves. Each cleared wave earns one point per remaining hull point before repairs. Hits on shields still break your streak.

The four arcs around the radar shrink as shields drain. They turn amber at half charge, red at a quarter and dashed when empty. Press `M` or choose **Helm → Tactical radar** to show the radar. A cyan flash at the sight means the shield took the entire hit. A red flash and a drop in the **Hull** bar mean damage got through. With **Bridge sound** on, listen for a buzz on the shield or a deeper thud on the hull.

Press `B` on the keyboard or select **Balance shields** below the radar or in **Ops → Combat**. This spreads the remaining charge evenly across all four sides. For example, with the fore shield down and three full shields, balancing gives each side 75%. Hull damage and recharge delays stay the same. You can balance again after six seconds of combat time. Close the menu to resume the clock.

#### Asteroid ambush

Choose **Ops → Combat → Asteroid ambush** to jump into the rocks above Vesta. The jump requires Vesta and a working jump drive. Set **Difficulty** before you go. Two Shrikes take up positions behind separate rocks, regardless of the fighter count you use for ordinary drills.

Watch the pulsing red contacts on the radar. Shrike 01 starts pinned. After three seconds the fighters break cover and attack, even if you haven't fired. Strafe through the gap or shoot through cover. Hitting a rock costs 15 guard points and destroys the rock. The practice field leaves your ship's actual shields and hull intact, including in Simulation.

Opening a flight panel or the VR wrist menu holds the ambush. Close it to resume. After a win or loss, **Retry ambush** or `5` immediately restores the original formation and your guard. Choose **Safe weapons** or press `0` to clear the field and stay at Vesta. Your flight time setting stays the same.

For a scored run, choose **Ops → Combat → Vesta · 3 waves**. Face two Cadets, then two Standard fighters, then three Veterans. Destroyed rocks stay gone. Reinforcements use surviving cover near you or move in from open space. You have five seconds between waves to recover up to 30 guard points. Keep steering during repairs. A collision costs guard, breaks your streak and counts against the next wave’s clean flying bonus.

Vesta uses the survival scoring below, with 50 points for each wave cleared without hitting a rock in place of the time bonus. Enemy fire can break your streak while leaving that bonus intact. Vesta keeps its own best score, wave and streak. **Retry Vesta**, `9` or gamepad View restores all cover and restarts the challenge after a win or loss.

#### Survival

In **Ops → Combat**, select **Survival · 5 waves** to switch between the five-wave challenge and **Endless**. Choose **Start survival**, press `9` or use View on a standard gamepad. If training is already running, choose **Safe weapons** to return to the start menu. Survival keeps your regular fighter count and difficulty settings for later.

| Wave | Opposition |
|---|---|
| 1 | Two Cadets |
| 2 | Three Cadets |
| 3 | Two Standard fighters |
| 4 | Three Standard fighters |
| 5 | Three Veterans |

Fire to start the first wave. Between waves you have five seconds to recover six guard points per second, up to 100. Watch the cockpit countdown. The next wave attacks automatically. Use the incoming-fire warning to time a change of direction and turn toward the next fighter when the brackets move off screen.

In **Endless**, each wave after the fifth brings three more Veterans. Their reload times shorten by 2.5% of the original interval per wave, up to 25% at wave 15. After wave 6 you recover 25 guard points, then 20, then 15, then 10 after each subsequent wave.

The cockpit shows your score and current streak. Open **Ops → Combat** after the battle for a breakdown.

| Category | Points |
|---|---|
| Kills | 100 per Cadet, 150 per Standard fighter and 200 per Veteran |
| Streak | A second kill without taking a hit earns 25 extra points. The next earns 50, then 75, then 100 per kill. Streaks carry across waves until a hit. |
| Accuracy | Up to 50 per kill, scaled by the average accuracy of the weapons you used. Each weapon counts equally. |
| Time | One per second of combat, rounded to the nearest second and capped at 10 per kill. Pauses and recovery time don't count. |
| Guard | One per guard point left when you clear each wave, before repairs |

Losing your guard ends the run without damaging the ship. Choose **Retry survival** to start over immediately or **Safe weapons** to return to exploration. Wins and defeats update your best score, furthest wave and longest streak independently for each mode in this browser. Ending a run early leaves records unchanged. If storage is unavailable, records last until you reload or close the page.

For target practice, jump to **Systems → Vesta fly-through**, wait for arrival, then arm a weapon. You can break up the practice rocks within 80 km. Worlds, stations and civilian craft are unaffected. If **Hold fire** appears, turn clear of traffic. This can happen when Kestrel launches facing Asteria.

#### Orbital flight and ship systems

Orbital flight uses real distances and Newtonian gravity. Turning changes where thrust points. Speed and altitude refer to the body with the strongest local gravity gradient (GM divided by distance cubed) unless you pin a world in **Helm**. Pin Earth, then select the Moon to see how fast you're approaching it while keeping Earth as your braking reference. Flight starts at 1× and runs independently of the timeline. Leaving restores the original date, speed, scale and experiment.

In Orbital, open **Helm** to adjust engine power and flight assistance. You start at 1 g with rotation assist on and linear coasting. With rotation assist off, a stick or arrow adds spin and opposite input arrests it. **Dampeners** gradually match the reference world's velocity when you release thrust. **Hold position** keeps your offset from that world's centre as it moves. **Stabilize orbit** steers velocity toward a circular orbit in the current plane. Both holds pin the reference and disengage on manual thrust or braking. **Brake** estimates stopping distance at maximum thrust, ignoring changes in gravity.

**Instruments** show your attitude relative to the reference world. A pink crossed ring marks retrograde, opposite the cyan direction of travel. The plot predicts coasting under that world's gravity alone, starting at the white dot. Periapsis and apoapsis are heights above the surface. During warp the plot shows the path you'd take at impulse. ETA assumes constant closing speed toward your target. Impact predictions also check nearby bodies over the next two minutes using relative motion. Further thrust, drag and other bodies' gravity can change the outcome.

**Bridge sound** is on by default when you board. You can mute it in **Helm** (in VR, **Seat**). Your browser remembers that choice for both the ship and the rover. Volume and **Computer voice** have separate controls. Sound pauses with the flight and stops when you leave.

Listen for the engines behind you, ventilation, warp transitions and proximity alarms. Strafe to the right and you’ll hear the jets fire on the left. The sound follows the actual burn, including braking and autopilot maneuvers. Switches click where you touch them, and the landing gear extends and locks below you.

Cooling vanes above the instruments open under load and stay open while the ship is hot. Amber lights mark a caution. A collision threat, severe hull damage or a drive cutout switches the cabin to red emergency lighting. The center display names the problem. **Vibration** turns dashboard tremor, controller rumble and pulsing lights on or off together. Your view stays steady either way. This setting starts off if your device requests reduced motion.

**Warp** flies along the bow. Steer as usual, change your speed with the left stick in VR or the slider under **Helm**, and toggle warp again to slow to impulse. The ship limits warp near bodies and drops out on a close approach. Braking cuts warp immediately. Warp advances the world at 1× and preserves ordinary momentum. Speed settings span 10 km/s to 1,000 times the speed of light, marked `c`.

**Star chart** projects the planets on the right, with Asteria in cyan and the target in amber. The rings mark the planets' current distances on a compressed scale. The gauges below show engine output and status. Bridge lighting follows the brightest star or disk and turns red for imminent collisions.

**Autopilot** steers and uses the same warp drive and impulse jets as the pilot. Long transfers use your warp speed setting. The ship aims around obstructions and leaves room to brake, but complex encounters can still cause collisions. Thrust, brake, steer or choose **Take control** to interrupt guidance.

| Command | Result |
|---|---|
| Approach / Follow object | Close to a safe distance and hold there. Follow keeps facing the target and correcting the separation. |
| Enter orbit / Return to Earth | Fly to the target or Earth, then stabilize a circular orbit. |
| Land | Fly to a solid world, survey a site, descend, deploy the landing gear and touch down. |
| Intercept / Match velocity | Intercept leads the target, brakes nearby and releases control. Match changes velocity at the current location. |
| Face target | Turn to track the target while coasting. |
| Maintain altitude / Hold position | Maintain altitude preserves sideways travel. Hold position keeps your offset from the reference world. |

**Jump** places you in a new orbit with the destination's motion plus circular orbital speed. For spacecraft and other targets with negligible gravity, it matches their motion nearby. Jump again to recover after an impact or hull loss. The ship has no effect on other bodies. The boost, braking jets, warp and onboard systems are fictional.

### Planning a burn

Choose **Autopilot → Plan burn** in space. Set engine power above zero and use a reference world with gravity. Time holds while you edit. Set a delay in flight seconds, then enter changes in speed in metres per second. **Prograde** points along the local horizontal in the direction of travel, **Radial** points away from the world and **Normal** points out of the orbital plane. Use negative values to reverse them. **Circularize** calculates the change for a circular orbit at the chosen point. **Step** cycles through 1, 10, 100 and 1,000 for the plus and minus buttons.

The cyan dot marks your ship and the dashed line shows its current orbit. The amber diamond marks ignition. Compare the projected low and high points with the world’s surface. The preview assumes an instantaneous impulse and one source of gravity. **Schedule burn** commits the direction and engine setting. The engines take time to deliver the change in velocity, and other worlds still pull on you. Manual flight input, **Cancel burn** or a new order cancels the remaining burn. To discard an uncommitted draft, choose **Cancel**, press Esc or press B or Y in VR.

### Walking aboard

Choose **Helm → Leave seat** or press `Enter`. Walk with `W A S D` and look around by dragging or using the arrows. On a phone, drag to look and hold **Walk** or **Back**. Choose **Take seat** or press `Enter` or `Esc` to return to the helm. Walking does not change your time rate, course or autopilot. **Pause flight** lets you explore while the ship and planets hold still.

In VR, choose **Leave seat** on **Flight** or **Seat**. Walk with the left stick in the direction you’re looking and turn with the right stick. **Snap turns** and **Motion vignette** also work here. Press B or Y to take the helm. Centre the sticks when you sit down to resume manual control.

Walk through the doors behind the chair and follow the blue floor lights to the lift. The doors open as you approach. Click or tap a deck on the wall panel, point and pull the trigger in VR, or choose a destination in the walking controls. When the doors reopen, turn around and follow the corridor to the **Observation** deck. Its forward dome looks out along the ship’s current heading. Take the lift back to **Bridge** or use **Take seat** from any deck.

In **Science lab**, approach the bench to [analyse a sample](#field-science). The left screen runs the analyser, and the right screen compares the layers in your previous cores.

In **Engineering**, walk up to the reactor console. **Simulation** enables finite power, heat and damage. Toggle **Shields** and **Active cooling** here or on the bridge. Both panels control the same systems. Switching between Simulation and Exploration restores reserves and repairs damage.

In the **Shuttle bay**, turn left at the rail for the Kestrel console. Use **Work lights** to illuminate the shuttle and **Bay doors** to open the outer shutter. Follow the side walkways for a closer look at the shuttle.

### Spacewalks

Take the helm of Asteria with `J`. Start in a safe orbit, undocked and coasting above 30 km. **Jump** to a world for a fresh orbit. Leave the seat, walk through the doors behind the chair and take the lift to **Airlock**. Walk to the centre of the chamber and select **Cycle out**. The inner doors seal before the pressure falls. **Cancel cycle** safely reverses the sequence. Once the outer hatch is fully open, walk through it. Release the controls and move again to fire the suit thrusters.

| Action | Desktop | VR |
| --- | --- | --- |
| Move and strafe | `W A S D` | left stick |
| Descend or rise | `Q E` | right stick down or up |
| Look and turn | drag or arrow keys | look around and turn with the right stick |
| Pitch and roll | drag vertically and use `Z C` | hold the right stick down as a button and tilt it |
| Brake or accelerate faster | Space or Shift | left or right grip |
| Helmet light | `F` | click left stick |
| Return to hatch | `R` | B or Y |

On touch screens, drag to look and hold the direction buttons. **Stabilize** brakes on release and levels the suit. Turn it off to coast. **Reel in** shortens the safety line by five metres and **Pay out** extends it. Return through the opening yourself or use **Return to hatch** for a winch-assisted recovery. In VR the winch activates automatically after four seconds without either controller or hand tracked. Wait for the chamber to repressurize before returning to the helm. Save from the helm.

The suit moves in metres relative to the ship. It shares the ship’s orbit and neglects tidal differences over these short distances. The selected flight rate still advances the orbit while the suit responds in real seconds. **Exploration** starts with stabilization and unlimited reserves. **Simulation** starts with coasting and tracks oxygen, propellant and battery charge. The winch brings you back on low reserves. Repressurizing replenishes the suit.

### Exploring the hull

Fly clear of the hatch, turn toward Asteria and approach a gold rail. Use **Grab rail** (`G`) to catch or release one. Steer along it with the movement controls. **Push off** (Space) launches you in the direction you hold or away from the rail. In VR, squeeze a controller or pinch a tracked hand at a rail and pull yourself along it. Switch hands to reach the next rail. Push against the hull and release to drift. Cyan indicates reach and amber indicates contact.

Select **Mag boots** (`M`) within two metres of the hull. Hold a direction to walk over the rim and underneath. Your view stays upright by default. Enable **Follow hull** to roll gently with the surface. Tap **Mag boots** again to lift off. After detaching or pushing off, you drift until you brake or use the thrusters. To level after following the hull, turn **Stabilize** back on. The gold tether bends around the ship and the winch follows it home. Use **Return to hatch** even if you can’t see the entrance.

### Flying Kestrel

Start in orbit at least 30 km above the surface. Asteria coasts under gravity while you're away. If an Arcade hold would leave her on a collision course, use **Jump** to enter orbit first. In Orbital, choose **Coast** on the helm. Open the **Bay doors** and choose **Launch Kestrel** on the shuttle bay console. **Helm → Launch Kestrel** is a shortcut from the chair. You’ll be looking back at Asteria from 100 m astern and drifting apart at 1.5 m/s.

Kestrel uses the same flight controls, landing survey and spacesuit as Asteria. It has its own power, temperature, shields and hull. Its landing footprint is much smaller. Lynx and the walkable decks stay aboard Asteria. The carrier coasts under gravity even while you’re on the ground. Its heading and system reserves stay fixed. Leave it on a safe trajectory. If it hits a world, **Lab → Reset flight** starts over.

To return under engine power, lift off and choose **Helm → Rendezvous** while you and Asteria orbit the same world. Kestrel climbs from the surface, steers around the world if necessary and matches the carrier’s velocity 220 m astern. **On station** holds that separation until you issue another command. For a distant return, **Jump near Asteria** puts you at the same holding point.

Choose **Dock with Asteria** under **Helm** or on the VR **Flight** panel. Start in space within 15 km at less than 250 m/s relative speed. The guidance system moves around the hull, aligns with the aft port and closes to within 70 cm at 0.5 m/s or less. Steering, thrust or braking interrupts the approach. Docking puts you back at the helm at your chosen flight rate.

For the last 500 m, approach from astern at under 10 m/s and choose **Helm → Manual docking**. Guidance holds your heading. Use **W/S** to advance or back away, **A/D** to slide and **Q/E** to move down or up. In VR use the left stick for approach and slide, the right stick vertically or the triggers for lift. Touch has six direction buttons. Release to match velocity. Centre the port before advancing through the last 12 m. The guide turns green when aligned and the shuttle slows for capture. **Abort docking** returns full control.

### Tools and repairs

Take the aft lift to **Engineering** and approach the consoles. In either flight mode, choose **Shield drill** or **Cooling drill** to practice. Simulation also trips the shield relay after a hard asteroid strike or the coolant pump when heat starts damaging the hull. Check **Systems** or **Ops → Missions** for a fault. Exploration keeps its unlimited protection.

Scan the failed panel, open it and match the return signal on the diagnostic display. Reconnect it to power the external controls. Coast in a safe orbit, cycle out and turn to face the hatch. The tool rack is on your right and the damaged access panel is on your left. Stay within 2.4 metres of the equipment.

1. Take the cutter across the hatch and cut the jammed latch.
2. Stow the cutter and use the welder to seal the fitting.
3. Carry the spare to the socket, fit it and run the circuit test.

Click or tap the tool and the spot you want to work on. **X** stows a tool. In VR, point and use the trigger or pinch. You can also hold the grip to carry a tool and release it to stow it. The on-screen and wrist menus offer the same actions within reach.

Returning to the airlock stows your tool. Unfinished work stays in your flight save. **Repair and recharge** at a station can finish the job, including repairs to Kestrel. Changing flight mode resets the ship’s reserves and faults.

### The Silent Freighter

Open **Ops → Signal** at the helm or on your VR wrist menu. Turn on **Listen** to hear the transmission. Jump to a listening point, sweep the dish until the signal reaches 90% and record the bearing. Repeat from another point. **Tune assist** aims the antenna for you. You can mute the receiver and return later.

Once you have a fix, choose **Intercept** and **Match drift**. Wait for the hold, take the lift to the airlock and head out on the tether. Use your light to find the way in. Move close to interact with equipment using the on-screen controls or your wrist menu. **Guide** offers extra clues if you get stuck.

Return to the helm to review the **Evidence log** under **Signal**, save a flight in progress or replay a completed investigation.

### Orbital traffic

Open **Ops** to track **Aurora** at Earth, **Selene** at the Moon, **Meridian** at Mars or **Borealis** at Europa. These fictional stations start in inclined orbits and move under gravity throughout your flight, even while you’re on the ground. Each has a rotating habitat around a fixed docking spine. The amber marker points to the selected station. Ops shows distance and relative speed.

Use **Rendezvous** near the station’s world to fly there under power. Allow fuel for braking. When the ship finishes turning toward the port and matches speed, **On station** holds you 220 m astern. **Jump to station** takes you straight to the approach point if warp travel is enabled. Choose **Stop tracking** to return to planetary navigation.

Choose **Dock at station** within 15 km at less than 250 m/s relative speed, or **Manual docking** in the final 500 m behind the port. Both Asteria and Kestrel can dock. Once attached, **Ops → Refuel** fills the tanks and **Repair and recharge** restores hull, shields and power. The port carries your ship around the world without using propellant. Choose **Undock** to drift clear at 1.5 m/s.

Three ships fly separate elliptical orbits under the same gravity as your ship. Look for **Osprey**, a survey ship with wide solar panels near Earth, **Tern**, a lunar courier, and **Kite**, a freighter hauling cargo at Mars. Track one in **Ops**, then use **Rendezvous** or **Jump to craft** to match its motion 120 m away. These ships have no docking ports.

### The Last Light

At Asteria’s helm, choose **Ops → Signal → The Last Light** and **Answer and jump**. This optional fictional adventure starts at 1×. Choose **Dock at Faraday**, leave your seat and take the aft lift to **Airlock**. Cycle out, approach the crew and follow the instructions at each post. In VR, A or X opens the wrist menu. Pinch empty space to open it if you lose a controller.

You have seven minutes of flight time from arrival. **Pause flight** stops the clock while you read or explore. If time runs out while you’re nearby at 10× or 100×, flight pauses automatically. You can save at the helm, including while docked. Visit **The Last Light** again to check the outcome or replay after the call ends.

In Simulation, the station’s fictional screen shields Asteria from radiation within 15 km and for 90 flight seconds after leaving its protection. Watch your trajectory too. **Jump to Callisto** on the emergency channel takes you out of the belts. The station follows the flight gravity model. Rescue maneuvers use an idealized emergency drive.

### The Lost Expedition

At the helm (`J`), choose **Ops → Signal → The Lost Expedition → Follow crawler**. Follow the tracks and the amber compass arrow. Search on foot with Enter, the on-screen action or the right trigger. The Jezero field trip remains available separately. The storm, settlement and expedition are fictional.

- Fly the scout with WASD, drag or use the arrow keys to turn, and use E and Q to rise and lower. On touch, drag to steer and use **Ahead**, **Rise** and **Lower**. In VR, fly with the left stick and turn and change altitude with the right. Approach a relay and scan it.
- B or Esc, B or Y in VR, or the on-screen return button recalls the scout or brings you outside. Board Asteria to save progress at the helm. Reopen the adventure under **Signal** to continue or review your findings.

### The Visitor

At Asteria’s helm, open **Ops → Signal → The Visitor**. Track an interstellar object, intercept it and match its velocity and spin. Compare each contact’s speed with its local escape speed. After intercept, brake until drift reaches zero and trim the spin rate, or use **Match velocity** and **Spin assist**. Choose **Close & hold** to approach. Steering cancels the hold.

- Leave your seat, take the lift to **Airlock** and **Cycle out**. Fly straight out on the tether. Within two metres, choose **Set anchor** or press **M**. Use the movement controls to traverse the rock. In VR, point and trigger to anchor and sample, or use A or X to open the wrist menu.
- The canister holds one core. Return to the hatch with **R**, **Return to hatch**, or B or Y in VR. Wait for the chamber to refill. Take the lift to **Science lab** or use **Ops → Science → Science lab** from the helm to analyse it.
- Save at the helm. Check **Journal → Readings** for measurements and **Records** for discoveries. You can head back out to sample a different formation.

The object and its samples are fictional. It travels under the same gravity as the ship. The close approach uses pilot time and a shared rotating frame so your view stays level.

### Planetary defense

Anvil, a fictional asteroid 320 m across, is on course for Earth. At Asteria’s helm, open **Ops → Signal → Planetary defense**, choose how long before the impact it is found and **Scan for asteroids**. The chart shows Earth as seen along its path. A mark inside the dashed ring hits, as gravity pulls it in.

Jump to Anvil and choose how to stop it:

- **Send impactor** hits it with three tonnes at 12 km/s. You have four. Each changes its speed by a few millimetres per second, which adds up over years. The hollow mark shows where one more would send it.
- **Tug for 30 or 180 days** parks Asteria 250 m from its middle and lets the ship’s own gravity pull it along. The time passes in seconds. Touch the controls to stop early.
- **Push** chooses whether either of them speeds it up or holds it back. Pick the way out of the ring that is shorter.
- **Fire lance** breaks it into 40 pieces after 14 seconds of steady burning. The lance key or trigger works too. The pieces drift apart by metres per second, so most miss after years and most still hit after days.

**Skip to the encounter** jumps to the day itself. A miss carries you past Earth beside the rock, and a strike is shown from above the place it hits. **Watch it untouched** shows the same day without your work. The mission needs every world in its true place, so reset the flight first if you changed any. See [how the paths are computed](docs/exploration.md#planetary-defense).

### The star map

At Asteria’s helm, open **Ops → Missions → Nearby stars → Open star map**. A hologram of 21,296 real stars appears in front of you: everything within 100 light years that the Gaia telescope could measure, all stars you can see with the naked eye, and every star with known planets. The flight waits while it is open.

| | On screen | In VR |
| --- | --- | --- |
| Turn | Drag or arrow keys | Right stick, or hold the grip |
| Zoom | Wheel, pinch, `+` and `−` | Left stick |
| Pick | Click or tap | Trigger or pinch |
| Centre | Pick it again | Pick it again |
| Close | `Esc` | B or Y |

Search by name: Sirius, Alpha Canis Majoris and Gliese 244 all lead to the same star. Show only stars **With planets** that telescopes have found, or those visible to the **Naked eye**. **Surprise me** finds a star with planets within 400 light years. The disc lies in the plane of the Milky Way, and its rings count light years from the middle. Zoom out to see the beam of stars where the Kepler telescope stared for four years, and the whole galaxy at the end.

**Jump there** takes you across in seconds, on the same day. Each star is drawn by its temperature and size, from a pulsar 24 km across to Betelgeuse, several hundred times as wide as the Sun. Double stars close enough to each other come as a pair. Kepler-16 b has two suns.

There, the page lists the star and its planets with their mass, radius, year and temperature. Step through them with **Next world** and jump to the one you like.

- **Known planets** keep their letter, as in Kepler-186 f. Their numbers come from the archive, and estimates are marked.
- **Invented planets** have Roman numerals, as in Keid III, and their moons a letter after it. Most stars without known planets get some, always the same ones. More than 56,000 such worlds wait.

Nobody has seen any of these worlds up close, so all their surfaces are invented. Each is drawn from its size, its warmth and its star:

| World | What to expect |
| --- | --- |
| Lava | Glowing rivers between plates of crust |
| Scorched and barren | Craters and bare rock |
| Desert | Dunes with a steep side, canyons and tinted skies |
| Ocean | Islands or continents, shallows and weather |
| Living | Plants in the colours that suit the star: green under a sun, dark under a red dwarf |
| Eyeball | One side always faces the star and has thawed. On the other, the sea is ice that you can land on |
| Frozen | Long cracks across the ice |
| Clouded and haze | No view from above, and dim ground below |
| Giants | Bands, storms and sometimes rings |

You can land on all but the giants and the hottest lava worlds, which are all melt, and walk or drive there, in the gravity that fits. The coasts, mountains and craters you saw from space are where you land. From a moon, look up: its planet may fill a good part of the sky.

The sky changes, too. Every star stands where you would see it from there. Turn on **Constellations** to watch Orion fall apart as you travel. **Face the Sun** turns the ship towards home, and a fine ring marks the Sun among the stars. **Star map** leads on to the next star. **Return to the Sun** brings back the flight you left, just as it was. Samples and beacons stay where you went. See [what is known and what is not](docs/exploration.md#other-stars).

### Discoveries

At another star, the ship scans each world that you face from within six radii. It takes three seconds and starts by itself when you arrive. Until then you only know a world’s mass, size and year.

- **Name it.** Open **Ops → Missions** and choose **Name it**. The name appears on every instrument and on the star map, also on your next visit.
- **Your log.** Choose **Discoveries** to see how many of the 13 kinds of world and the 6 wonders you have found. On the star map, **My log** shows where you have been.
- **Wonders.** About one system in five has something rare, such as rings around a world of rock, a night side that shines or fountains of ice.
- **Leads.** Every third new world gives you a lead: a star nearby with something rare. Leads are pink on the map.
- **Echoes.** On a few worlds the scan finds an echo from the ground. Choose **Echo** as your landing site, or follow the beam of light, and walk up to what stands there.

The log stays in this browser and is the same for all your flights.

### The Other Side

Somebody has left stones on a few invented worlds, and each carries a chart. This story begins with [Discoveries](#discoveries): follow the pink leads that come with an echo, land at **Echo** and walk up to the stone. Three charts show where to go next.

- **The gate.** Jump to the star that the charts agree on and open **Ops → Missions → The Other Side**. **Jump to the gate** puts you in front of it. Fly through the ring.
- **What you find.** Look around before you fly on, as the view from there is worth the trip. Radar finds ruins on three worlds. Choose **Ruins** as your landing site, walk in and look for the stone in the middle. Walls stop you, but doors and streets are open.
- **The decision.** After the last shelter, return to the helm and choose what happens to what is left. There are three endings. **Begin again** lets you see the others.

Your flight at home waits, as with every other star. The way back leads through the same ring. Everything about the builders is invented.

### Danger dives

At Asteria’s helm, open **Ops → Missions → Danger dives** and choose a place. You need **Arcade flight**, with simulation and fuel limits off. You have a hundred seconds to bring up as much as you can.

- **Ice fountains** leads between the jets at the south pole of Enceladus.
- **Under the umbrella** passes the volcano Pele on Io, whose ash rises 300 km and rains down all around.
- **The long way down** goes through the clouds of Venus to its glowing hot ground.
- **Where no ground is** ends just above the cloud tops of Jupiter.
- **Touch the Sun** dips into the corona, below the loops of plasma.

Fly through the drops of light. Blue ones float high and are worth little, gold ones more, and pink ones near the bottom up to ten times as much. Each find within five seconds of the last counts for more, up to five times.

The hull wears down, and much faster further down. Climb above the safe line, and what you carry is kept while the hull recovers. Then go down again. If the hull gives way or the time runs out, you lose what is still aboard. Press `R` or choose **Dive again** for another try. **Level** changes the wear and the worth, and each level keeps its own best score in this browser.

### Gravity golf

At the helm, open **Ops → Missions → Gravity golf**. A table with worlds on it lights up in front of you, and the net shows how hard each of them pulls. Bring the probe into the green ring in as few shots as you can. There are nine holes, from a single Moon to two suns and a black hole. On some of them the worlds move, so the right moment counts as well.

- **Shoot.** Drag back from the probe and let go, like a slingshot. The further you pull, the harder the shot. In a headset, hold the trigger and pull, or pinch.
- **Aim finely.** Use the arrow keys, with `Shift` for smaller steps, and shoot with `Space`. In a headset, use the right stick and then a short press of the trigger.
- **Turn the table.** Right-drag on a screen, or hold the grip in a headset.
- **Levels.** The dots show the start of the path: 2.6 seconds of it for **Cadet**, 1.1 for **Pilot** and next to nothing for **Ace**.

The thin grey line is your shot before, which helps to correct the next one. Your best score for each hole and level stays in this browser. The flight waits while you play.

### Races

At Asteria’s helm, open **Ops → Missions → Races** and choose a track. You need **Arcade flight**, with simulation and fuel limits off.

- **Hadley run** crosses the lunar Apennines, whose peaks rise four kilometres, and ends at the landing site of Apollo 15.
- **Labyrinth of Night** dives into the canyons of Noctis Labyrinthus on Mars and climbs out of them again.
- **Ring ice** is a loop through the drifting ice of Saturn’s A ring. Hitting a block costs you your speed.

Fly through every gate. The bright one is next, and the last one is gold. A gate you miss adds five seconds. Speed no longer depends on your distance to the ground, but scraping along it slows you down. Boost drains in three seconds, and a clean gate gives back almost a third of it. The bar on the dashboard shows what is left.

Your best run on each track returns as a ghost, and the time at every gate is compared with it. Press `R` or choose **Restart** to try again at once. **Level** changes the speed and the size of the gates, and each level keeps its own best time in this browser. The flight moves on to a date when the Sun stands well over the track.

### Saturn and Titan

Take the helm (`J`) and open **Ops → Science → Saturn & Titan** on screen or on your wrist.

- **Enter rings** puts Asteria among moving ice in Saturn’s A ring. Start in Arcade at 1× flight speed. Watch the clearance readout and steer through the gaps. A warning means your current path leads into ice. In Simulation, a strike can drain shields and damage the hull.
- Brake, leave the seat and take the lift to **Airlock** for a tethered spacewalk. **Return to hatch** reels you in. You can save the passage at the helm. Choose **Return to orbit** or fly a kilometre from the entry point to leave. Release thrust before accelerating again.
- **Titan lakes** starts you on shore in an amphibious sub. Set **Rain** before you go. Local weather varies during the trip. Drive ahead into the lake, then dive in water deeper than five metres. Sample the air on land, the upper lake and the liquid at depths of 15 metres or more. After all three readings, follow the bearings to the river on the surface or the crystal garden below. Board Asteria to save and see **Journal → Readings**.
- On desktop, use WASD and drag to turn. Enter samples, Space dives or surfaces, and Q and E change depth underwater. On touch, drag to steer and use the on-screen actions. In VR, drive with the left stick, steer and control depth with the right, click it to dive or surface and squeeze the right trigger to sample. B or Y in VR, B on desktop or the on-screen return action recalls the sub from underwater or boards Asteria from the surface.

The ring passage and lake basin are fictional. The passage orbits under the flight gravity model. Inside it, the largest 256 boulders have collision envelopes and move in pilot time. Smaller ice and dust provide visual depth. Titan’s shoreline, weather cycle and sample readings are illustrative.

### Echoes of Saturn

Take the helm (`J`) and open **Ops → Signal → Echoes of Saturn**. Compare the numbered pulses on the receiver. If a sequence doesn’t fit, the receiver gives a hint. This fictional investigation works with sound off.

- Choose **Follow signal**. Fly between the first two boulders, then steer left. The bearing points directly at the source, so watch the ice clearance too. Stop about 60 m away and face the pulse.
- For help in Arcade, reopen **Ops** between legs and choose **Fly to gap**, **Slip to port**, then **Match drift**. Thrust or brake to take over. If drifting ice could cross your route, the next leg disappears. Steer back into the lane or choose **Restart passage** to try again with your decoding progress intact. **Face signal** turns the bow.
- Leave your seat, take the lift to **Airlock** and **Cycle out**. Follow the pulse on your tether. Within 3 m, use the on-screen action, wrist menu or point and trigger in VR.
- **Return to hatch** and wait for the chamber to seal. At the helm, reopen **Echoes of Saturn** to decide what to do. Save at the helm to continue later. **Replay signal** changes the puzzle and keeps the previous outcome in **Ops → Science → Journal**.

### Events in flight

Take the helm (`J`) and open **Ops → Events** on screen or on your wrist. Keep flying to pick up a local call, or choose **Listen now**. These encounters are fictional. Use **Rare**, **Normal** or **Frequent** to change how often they arrive. Choose **Off** for a quiet flight.

- A green diamond marks the source. When it leaves the windscreen, the arrow points toward it. Open **Events** for the next action. In manual Arcade flight, choose **Face source** to turn toward it. Receiving a call leaves your course and flight speed alone.
- For pod guidance, keep the station in sight. If the planet blocks the beam, wait for the station to come around or use the station jump in **Events**. An accepted distress call continues in **Missions**.
- **Defer** hides the marker. Choose **Resume event** while the signal is still available, or **Ignore** to dismiss it. New calls allow at least 30 seconds at the speed in use when they arrive. The countdown follows the flight clock, so speeding up afterwards can cut an investigation short. Pause to stop it. A saved flight keeps the receiver state and frequency.
- During solar interference, the ordinary target marker can drop out and the survey scanner, mapping satellite and telescope hold their readings. Your controls and safety instruments keep working. Readings resume when reception returns.
- Open **Ops → Science → Journal → Records** to review outcomes. Story adventures remain under **Ops → Signal**.

### Discovery journal

Open **Ops → Science → Journal** at the helm or on your wrist. The journal belongs to the current flight. [Save at the helm](#saving-a-flight) to keep it between sessions. Reset flight and prepared flight lab encounters start a fresh voyage. Your named waypoints and beacons stay on the surface maps.

- **Places** records your first approach and latest landing on each world. **Readings** holds completed scans and field measurements. **Records** collects the evidence you found and the decisions you made. When you replay a case, earlier records that differ carry the label **Prior**.
- **Fleet** shows current contacts and stations. Choose **Track contact** to point the navigation instruments at one. **Equipment** lists surface markers, deployed instruments and Lynx. For a return flight, select a site, target its world and choose **Plan landing** while airborne. Check the pad before committing. For adventure sites, reopen the case under **Signal**.
- To leave Lynx behind, park it, board Asteria and choose **Leave Lynx here** before takeoff. The option is also under **Equipment → Lynx**. The rover keeps its location, charge and lights. Either craft can bring you back to drive it. Land Asteria within 250 m to retrieve it.

### The Dark Side

At the helm (`J`), choose **Ops → Signal → The Dark Side → Visit crater**. This adventure takes place in a fictional pocket of permanent shadow near the Moon’s south pole. The terrain above the landing site uses the lunar map. The basin, instruments and signal model are illustrative. Look north for Earth when it clears the rim.

- Walk into each amber arc and **Set geophone**. The map faces north. Each coloured circle shows a distance inferred from the pulse delay in an ideal uniform layer. Follow their intersection.
- Enter, a tap or the right trigger uses the main action. Space, the second on-screen button or a right stick click uses the alternate action. Match the shape and timing of each trace to the white reference.
- B or Esc, B or Y in VR, or the return button brings you back outside and then aboard. Save at the helm to keep your instruments and findings. Reopen **The Dark Side** to return.

### Beneath Europa

Take the helm with `J` and choose **Ops → Signal → Beneath Europa → Visit ice camp**. This optional adventure imagines a research site on Europa. The ice movement, drilling time, ocean, sonar delay and discoveries are fictional. Depth is measured in metres below the ice. The local controls work in real time at any flight rate.

Read both amber gauges and approach the central rig. Start the drill when the ice slackens. It stops during a shift and resumes on its own. Launch the submarine once the shaft opens.

- Use **Ping contact**. The amber dot shows where the echo came from. Steer until it’s at the top of the dial and move ahead. Each return sets the ballast to the echo depth. Send another pulse to refresh your bearing and depth.
- **Track shaft** switches to the home beacon. Bring the cyan dot ahead, approach the winch and choose **Winch up** to keep a recording. **Recall sub** brings you back without the new recording.
- On the ice, **Board ship** returns to the helm. Save there to keep gauge readings, drilling progress and recovered logs. Reopen **Beneath Europa** to read the log or visit again.

| Control | Desktop | Touch | VR controllers |
| --- | --- | --- | --- |
| Move and steer | WASD and drag or arrows | Hold Walk or Ahead and drag | Left stick to move, right stick to turn |
| Primary action or sonar pulse | Enter | Tap the action | Right trigger |
| Second action | Space | Tap the second action | Click the right stick or open the wrist menu |
| Change depth | Q down, E up | Dive or Rise | Right stick down or up |
| Light | F | Light | Click the left stick |
| Recall or board | B or Esc | Recall sub or Board ship | B or Y |

### Visiting a station

For a first visit, open **Ops → Traffic** in Asteria, choose **Aurora** near Earth, then **Jump to station** and **Dock at station**. Once docked, choose **Leave seat**, take the aft lift to **Airlock** and select **Cycle out**. The sealed link stays pressurized. Walk through it to enter the docks. Kestrel can use station services from the cockpit. Board on foot from Asteria.

The four stations share a layout and crew. In the zero-gravity docks, use `W A S D` to move, `Q E` to descend or rise and Space to brake. On touchscreens use the movement pad. In VR, use the left stick to move, the right to turn and change height, and the left grip to brake. Approach a crew member to see their services. In VR, point at them and pull the trigger or open the wrist menu with A or X. If you lose the left controller, use **Return to ship** in that menu. With hand tracking, pinch empty space to open it.

- Facing the transfer lift, visit the **hangar** on the left to refuel both ships and the **workshop** on the right for repairs.
- Step inside the lift and choose **Ride to habitat**. The floor takes your weight as the lift reaches the rotating wheel. The **observation lounge** shows a live panorama of the horizon. At 1× it sweeps with the wheel. At higher speeds the display stabilizes the view.
- Facing the panorama, turn left for **crew quarters**. The quartermaster issues one emergency EVA pack at a time. In Simulation it automatically replenishes oxygen, battery and propellant once when any reaches 10%. An unused pack stays in your flight save.
- Turn right for the **research lab**. Ask about the detector calibration and finish it before returning to the helm. The research lead and watch officer also offer local expeditions and rescues where available. Accepting a rescue starts its three-hour clock immediately at your selected flight rate. At higher speeds you can choose **Set flight to 1×** with the watch officer.

To leave, enter the lift, select **Ride to docks** and follow the docking spine back to Asteria. Step fully inside the airlock and **Cycle in**. Once the outer hatch seals, choose **Take seat** and **Ops → Undock**.

### Planetary scans

Select a planet, moon or small body, then open **Ops → Science**. Fly within six radii of the centre (20 km for the smallest targets). Point the bow within 18° of the centre or use **Aim scanner** to track it automatically. Start a scan and hold the target for three seconds. The left instrument shows alignment and progress. Losing sight of the target suspends the exposure. Changing worlds or jumping cancels it.

The science log keeps the latest report for each world. Coordinates mark the point below the ship when the exposure ends. Gravity and escape speed use the simulated mass and radius. Air pressure is at the reference surface, temperature is a global estimate, and irradiance includes light from stellar explosions and disks in experiments. **Plan at scan** checks the recorded spot in the landing planner. Saving a flight preserves reports and partial scans.

### Field expeditions

Open **Ops → Missions** and choose Tycho on the Moon, Jezero crater on Mars or the fictional ice camp on Europa. Fly to the world, collect a fresh scan, then select **Mission site → Plan landing**. If the terrain is too steep, use the nearby search. Walk outside and plant a beacon within 30 km of the site. Your helmet confirms the reading.

Lift off and return to **Missions** to track the receiving station. Dock there in either spacecraft to deliver the data. A check mark records each completed expedition. Saving your flight keeps the current objective and completed sites. A fresh Lab encounter starts a new mission log.

### Field science

Press `J` and choose **Ops → Science → Field trips → Jezero tracks** to try the equipment quickly. You can also land yourself. Open **Field kit** outdoors on foot, on screen or from the VR wrist menu. Story visits have their own tools.

- **Launch drone** to scout up to 600 m from your suit and about 80 m above the ground. Fly with `W A S D`, steer by dragging and use `E` to climb or `Q` to descend. Hold Shift to speed up. On touch, drag to steer, hold **Ahead** or **Back** and tap **Rise** or **Lower**. In VR, fly with the left stick and use the right stick for heading and height.
- Aim the cyan ring at open ground. Press `Enter`, pull the right trigger or choose **Scan ground**. Each walkable result moves the **Scan site** waypoint. Rename it on the map to keep it. In VR, recall the drone and choose **Surface map → Keep scan** on your wrist. Use **Recall drone**, `B` or the controller’s B or Y to return to your suit and follow the compass.
- **Deploy station** leaves an instrument that measures gravity, air pressure, slope, elevation and sunlight. Leave one per world. Use **Find station** to set your compass on return. Approach within 3.5 m to compare sunlight with the first reading. **Retrieve station** files the result.
- **Deploy drill** cuts a core in three seconds. Within 4 m, choose **Collect sample** and board your craft. If you flew Kestrel, dock with Asteria to transfer the canister. A drill left behind keeps the core. Find it in **Journal → Equipment**, or use **Recall without core** in the lab to give up that sample.

Open **Ops → Science → Science lab → Visit lab** to walk up to the bench, or start **Analyse sample** directly from the helm. Give it four seconds with the flight running. The canister holds one core and frees up after analysis. The mixture is fictional and repeatable at a given location. Elevation and slope come from the simulated terrain. Cores taken within 30 km of a [field expedition](#field-expeditions) carry its name. **View core** on that mission opens its result. Sampling is optional and the mission still needs a beacon.

In local flight near a world, open **Ops → Science → Orbital kit** aboard Asteria. You can deploy all three instruments at once. They use flight time at your selected rate.

- **Satellite** maps its ground position, star altitude and orbital period in 12 seconds. Choose **Map again** for another fix.
- **Descent probe** reports local gravity and pressure on a compressed 48-second powered descent. It stops at the reference level or cloud tops and ignores local terrain.
- **Telescope** measures apparent diameter, distance and light travel time. It needs eight seconds of exposure. The host world can block the view. Aim at another target or wait for it to rise.

The orbiters follow ideal circular paths. **Recall to bay** takes eight flight seconds near the deployment world. Use **Journal → Equipment** to locate instruments and **Readings** for results. Each [saved flight](#saving-a-flight) keeps deployments, work in progress and the latest 24 drone scans, 12 station records, 64 core analyses and 128 orbital readings. A fresh flight or flight lab reset starts a new collection.

### Moon and Mars field trips

Take the helm of Asteria with `J`. Open **Ops → Science → Field trips**. Choose a landing to start on foot, or fly there yourself. Each shortcut uses the current date and the local terrain and switches on the suit light in low sunlight. The first visit needs the elevation map. If the landing planner reports **Occupied site**, choose **Find level ground** to land nearby.

- **Apollo 11**, **Apollo 12** and **Apollo 15** have modeled descent stages at [NASA’s landing coordinates](https://nssdc.gsfc.nasa.gov/planetary/lunar/lunar_artifact_impacts.html). Start at Apollo 12 to retrace the walk to [Surveyor 3](https://science.nasa.gov/svs/the-apollo-12-landing-site/). The models and small-scale relief are illustrative.
- **Marius Hills** starts by an abandoned probe. Explore a fictional lava tube inspired by the [possible skylight](https://science.nasa.gov/photojournal/marius-hills-pit-lava-tube-skylight/).
- **Jezero tracks** starts by a stranded rover. Follow its wheel prints across Mars. The colony and cave are fictional.
- **Valles Marineris** starts in the cockpit, or in your chosen view in a headset, 550 m above the canyon floor. In Arcade at 1×, fly west for 36 km with the nose above the **West landing** marker. Dust banks can hide the walls. Release thrust to brake. Choose **Land** to descend. This route also appears in **Systems → Weather flights** and sets Mars dust to Storm.

On foot, follow the amber arrow to a nearby unvisited site. A selected map marker takes precedence. Approach on foot and choose the action shown, press `Enter` or use the right trigger with the VR menu closed. Search for amber lights indoors. Choose **Return outside** or press `B`, `Esc` or a controller’s B or Y to leave. Board the ship and save from the helm to keep your discoveries.

### Emergency rescues

Accept an **SOS** under **Ops → Missions**. Tern, Osprey and Kite have three hours of life support from the moment you answer their call. The timer follows flight time, including pauses and acceleration. Track the ship, then use **Rendezvous** or fly alongside it. **Transfer crew** appears at 70–160 m separation with relative speed below 1 m/s. Maintain those conditions for five seconds of play. A broken lock requires a fresh attempt.

After pickup the countdown stops. Track the indicated station and dock to bring the crew to safety. The mission follows you between Asteria and Kestrel. A flight save keeps the remaining time and transfer progress. If a call expires, end the mission to take another.

### Landing and exploring on foot

**Land** works on 26 round, solid worlds in the original system, including Mercury, Venus, Earth, the Moon, Mars, Europa and Titan. From orbit, guidance seeks level ground with daylight and, on moons, a view of the parent planet. Its phase depends on the date. From low altitude the ship tries to settle close to the point beneath it. During **Survey**, the ship can wait for an elevation map. Flight time stays at your chosen setting. Try 100× for the trip and 1× to fly the final metres yourself.

To set your own waypoint, choose a solid world in **Navigation**, then **Autopilot → Landing site**. Flight holds while the globe is open. Drag or use the arrow keys to rotate it, then select a point, type latitude and longitude (south and west are negative), or choose a landmark. In VR, turn it with the grip or right stick and use the trigger to pick. With hand tracking, touch or pinch to select and pull to turn. The left menu has the flight plan. **Center pin** rotates the globe back to your selection. **Close**, `Esc` or B/Y in VR cancels the preview.

The pin shows elevation above the local datum, slope across the landing pads and the Sun’s angle above the horizon at planning time. In experiments, the brightest star or disk provides the light. **Land here** flies to the pin. Automatic descent needs dry ground and at most 12° of slope, leaving a margin for touchdown. **Find level ground** searches within 25 km and shows how far the suggested spot is from your pin. **Guide me** keeps you in control. Near the destination a diamond or edge arrow points the way, with forward and sideways distances relative to the bow. A green marker means the site passed the survey. An amber diamond warns of water, a steep slope or missing water data. Far-side guidance follows the horizon. Select **Use automatic site** to clear the pin. Changing the navigation target also clears it.

The Moon includes [NASA’s six Apollo lunar module locations](https://nssdc.gsfc.nasa.gov/planetary/lunar/lunar_sites.html) and [Tycho](https://planetarynames.wr.usgs.gov/SearchResults?Feature+Name=Tycho&Target=16_Moon). [Mars landmarks](https://planetarynames.wr.usgs.gov/SearchResults?Target=20_Mars) mark approximate feature centres. The coordinates refer to the real worlds. Small-scale terrain is generated and the landing survey describes the simulation.

For a manual landing, choose **Autopilot → Hover** below 30 km. This lowers the gear and matches the rotating ground. Move with `W A S D`, rise with `E` and lower the ship with `Q`. Releasing the controls stops the drift. Hold `Shift` for faster translation and release it before touchdown. To resume free flight, choose **Resume Arcade** or retract the gear. In Orbital, retract the gear and choose **Coast**.

The left instrument shows ground clearance, vertical speed, drift, slope and tilt. Touch down on dry ground with the gear down, vertical speed at most 3 m/s, drift at most 2 m/s, tilt at most 12° and slope at most 14°. A bad contact ends the approach. Use **Jump** to recover in orbit. In **Simulation**, a crash destroys the hull.

After touchdown, press `B` to walk outside. Drag or use the arrow keys to look, use `W A S D` to walk and hold `Shift` to run. Press `Space` to jump. On a phone, drag to look and hold **Walk** or **Back** together with **Run** to go faster. Press `B` or `Esc` to board from anywhere. **Lift off** climbs to a hover about 60 m above the surface.

Your boots gain and lose speed according to the slope, gravity and grip underfoot. Ice slips more easily than rock. A running jump carries your momentum until you touch down. The same push gives a much longer arc on Enceladus than on Earth. Walking and jumping always run in real seconds, even at 100× flight time. Choose **Suit → Steady footing** for shorter hops, extra grip and a steady view on landing.

The helmet shows your speed, gravity, slope or clearance, world mean temperature when available, estimated ambient pressure and elevation above the local datum. Press `F` to shine the flashlight where you look. Use **Suit** to switch off reflections or hide the visor and its readings.

The compass shows your heading clockwise from north. Follow the cyan arrow back to Asteria and the amber arrow to your chosen destination. Each arrow points relative to where you look, so turn until it points up. The distances follow the surface around the world. Press `Z` for binoculars, then use the wheel or `+` and `−` to choose 2×, 4× or 8×. Press `Z` or `Esc` to lower them.

Open **Map** (`M`) to see a north-up view centred on your position. The white arrow shows your direction. A cyan square marks Asteria, turning into an arrow at the map edge when the ship is farther away. The map holds the flight while you explore. Zoom from 100 m to 50 km across, tap the terrain to read the coordinates, elevation and slope, then choose **Save waypoint** to follow it. **Navigate to** also lists the landmarks on the Moon and Mars. Try landing near Tycho, then select **Tycho** on the map to find the crater’s centre. Select Asteria to clear the amber arrow.

Choose **Beacon** (`E`) while standing on the ground to plant a lit mast a step ahead. You can rename or remove your markers on the map. Waypoints and beacons remain on their worlds through boarding, takeoff and return visits. Leaving ship mode ends the flight and clears them.

After landing, choose **Deploy rover** (`G`) from the bridge or on foot 30–90 m from Asteria. You’ll be standing beside Lynx, the ship’s six-wheel survey rover. Press `G` within 6 m to enter. Use `W S` to drive or reverse, `A D` to steer, and `Space` to brake. On touchscreens, hold **Drive** or **Reverse** together with **Left** or **Right**. Drag to look around, use `C` to centre the view and `V` to switch between the driver’s seat and the chase camera. The surface map works from either view.

Each wheel has independent suspension. Braking and cornering depend on gravity, surface grip and which tyres are touching the ground. On small moons, leave extra room to stop. Hold `Shift` for high speed. Crossing a ridge too fast can send you airborne. During a rollover the camera switches to chase view. Choose **Recover** (`R`) to set Lynx upright, moving to nearby gentler terrain if needed. Driving always runs in real seconds.

The dashboard shows your speed, tilt, heading, battery and the six tyre contacts. Amber wheels are off the ground. The arrow behind the wheel follows the destination selected on the map, or Asteria by default. **Lights** (`F`) switches the headlights. **Sound** uses the ship’s audio setting for motor, suspension and tyre noise transmitted through the chassis. The energy estimate assumes a 540 kg rover with a 6 kWh battery and regenerative braking.

Brake to a stop and press `G` to park and step outside. The compass and map mark Lynx in green and Asteria in cyan. Wheel prints stay on the ground during the landing, up to 32,768 tread marks. `B` or `Esc` exits the rover, then boards the ship on the next press. Choose **Retrieve rover** from the bridge to stow Lynx, even if you ran out of charge. Redeploy it with a fresh pack. Lift-off stows it automatically unless you choose [Leave Lynx here](#discovery-journal).

Regional elevations come from [lunar laser altimetry](https://svs.gsfc.nasa.gov/4720), [Mars Orbiter Laser Altimeter data](https://pds-geosciences.wustl.edu/missions/mgs/megdr.html), [MESSENGER's Mercury model](https://astrogeology.usgs.gov/search/map/mercury_messenger_global_dem_665m) and [GEBCO land relief for Earth](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/topography-bathymetry-maps/). Maps load during the survey or on approach. Other worlds and offline flights without those maps use generated terrain. Earth’s sea-level mask is approximate. If it’s missing, the planner allows manual guidance only.

At ground level, craters, ridgelines, cliffs and valleys add detail between the measured samples. The survey, landing radar, touchdown and walking all use the same terrain. Ice fissures, glowing seams on Io and loose stones are visual details. The local terrain is illustrative, even at named landmarks.

**Systems → Headlights** lights up the ground ahead. **Landing lights** illuminate the area around the ship when the gear is down. Both start enabled. Low thruster burns kick up dust that settles under local gravity. You can also switch the lights from the headset menu while walking.

### Wormhole travel

Press `J` to pilot the ship in the solar system, then open **Systems → Wormholes** on screen or on your wrist. This fictional route connects two openings above Earth and Saturn, clear of Saturn’s rings. It appears only when requested. Try it from the cockpit or in **Chase**.

- **Earth to Saturn** and **Saturn to Earth** guide you from the approach into the tunnel and release you into orbit. Look through the opening to see the destination. Pause to look around or choose **Skip to arrival** to finish immediately and close the link.
- **Fly in at Earth** and **Fly in at Saturn** leave the approach to you. In Arcade, hold `W`, the touch thrust button or the forward stick. A pass outside the rim misses. After arrival, use **Face wormhole** in Arcade to turn back toward the opening, then thrust to return.
- **Close wormhole** removes the route. An ordinary jump also closes it. You can save the approach or the arrival orbit. Finish the crossing before saving.

Both planets must still exist. Undock, leave combat training and turn off **Rocket only** before opening the route. The crossing runs independently of the speed lever. The ship’s clock resumes on arrival. The tunnel changes the ship’s location and sets a circular orbital velocity. The view through it is an illustration of the opposite planet and sky.

### Weather flights

Fly down from orbit, or open **Systems → Weather flights** from the bridge or wrist menu for a shortcut. Each route places you above the actual world at the current date. The first Earth or Mars pass may take a moment to load its elevation map. Steer, brake, pause or choose **Cancel flight request** under **Systems** to cancel during loading.

- **Earth reentry** starts at 128 km. In Arcade the ship glides through plasma and clouds and brakes about 250 m above the sea. Use **Chase** to see the bow glow and wake, or watch airspeed, dynamic pressure and entry heat in **Systems**. Steer, brake or thrust to take over. With Arcade off, this is a steep, unassisted entry at 7.8 km/s. Set flight speed to **1×** and be ready to pull up and brake.
- **Thunderheads** puts you under a storm with rain, lightning and reflections. Reduced motion suppresses lightning. **Ocean skim** starts 90 m above moving swells. Waves affect the light, while landing radar measures clearance above sea level.
- **Dust devils** starts low over Mars. Follow the [whirling columns of dust](https://science.nasa.gov/svs/a-devil-on-mars/) across the ground. Look toward the setting Sun for a [blue glow](https://science.nasa.gov/solar-system/planets/mars/what-does-a-sunrise-sunset-look-like-on-mars/).
- **Clouds of Venus** starts just above the [upper cloud deck](https://www.esa.int/Science_Exploration/Space_Science/Chasing_clouds_on_Venus). Descend into it or climb back toward space. **Methane rain** puts you below the clouds on [Titan](https://science.nasa.gov/saturn/moons/titan/facts/).
- **Great Red Spot** looks down into [Jupiter’s storm](https://science.nasa.gov/jupiter/jupiter-facts/). Close to Jupiter, the bridge uses false colour to show cloud structure even on the night side. The flattened cloud surface is the flight limit. This shortcut requires **Exploration**. Switching to **Simulation** inside the radiation belts can destroy the ship in seconds.

Use **Earth storms**, **Mars dust** or **Titan rain** in **Systems** to cycle between **Local**, **Clear** and **Storm**. Each world remembers its own setting in flight saves. Local weather varies with position and simulation time. Arcade compensates for most drag and lets you feel small gusts as you fly. Weather is procedural and illustrative. An experiment that removes the atmosphere also removes its weather.

### Ship systems

Open **Systems** on screen or in VR. **Exploration** starts with unlimited power and a protected hull. Unassisted orbits assume a vacuum in this mode. **Simulation** enables atmospheric drag and turbulence, finite power, thermal limits and damage. Changing modes restores the ship. The engineering console shows shield strength, hull, power reserve and temperature. The menu adds live sensor values and controls for cooling and shields.

- High thrust and warp can outpace the reactor. Coast to recharge. Heat or low power can shut down the engines until the ship cools or recovers enough charge. Damaged ships generate less power.
- Atmospheric drag uses velocity relative to rotating air and an exponential density estimate. The [Sutton–Graves heating estimate](https://ntrs.nasa.gov/api/citations/20080013535/downloads/20080013535.pdf#page=4) scales with the cube of airspeed and the square root of density. It assumes a 15 cm leading edge and approximates gases other than the Martian atmosphere as air. Plasma is a visual approximation. The navigation plot still assumes a vacuum.
- Near the Sun or an accretion disk, watch irradiance and temperature. Jupiter's radiation belts drain shields. Black hole tides can damage the hull directly. A supernova's light and expanding shell reach you separately.
- A ring crossing depends on angle, speed relative to the grains and density. Saturn uses the visible opacity profile once loaded. **Vesta fly-through** jumps to a fictional swarm in the main belt. Fly between its orbiting rocks or select **Clear practice field**. The distant asteroid catalogue remains a point display.

Atmospheric profiles, radiation belts, particle loads and failure thresholds are approximations for flight. They don't predict survival times for real vehicles.

### Fuel and range

Choose **Systems → Finite fuel** in either flight mode to give each craft a separate tank. The bridge shows the remaining percentage and turns amber below 10%. Systems shows tonnes of propellant and the remaining change in velocity (Δv). Check that budget before a burn. The planner blocks burns beyond it.

Thrust, braking, hover, guidance and docking all use propellant. Rotation, coasting, warp and jumps are free. The model uses the ideal rocket equation with fictional engines, 120 km/s exhaust speed and a propellant load of 1.5 times the dry mass. The dry masses are 1,200 tonnes for Asteria and 12 tonnes for Kestrel.

Once landed, **Systems → Refuel** replenishes the craft and any shuttle aboard from a fictional surface supply. After docking, **Refuel Kestrel** transfers that amount from Asteria’s tank. Running dry leaves you coasting. Turn off **Finite fuel** to fly to a supply point. Switching flight modes or jumping keeps tank levels. Starting a fresh Lab encounter fills both tanks.

**Systems → Rocket only** enables finite fuel, cuts warp and disables jumps, including automatic warp transfers and the Vesta shortcut. Maximum thrust is fixed for a healthy ship. Full tanks give 3 g at maximum throttle, and acceleration increases as mass falls. Local approaches, orbit insertion, landing and docking stay available. Plan burns for distant destinations. Switching back leaves finite fuel enabled. Lab encounters still start new flights. Use **Lab → Reset flight** after a crash.

### Saving a flight

Open **Saves** at the helm on screen or in VR. Pick one of three slots and choose **Save flight**. Saving to an occupied slot or deleting a save asks for a second press. Saves stay in this browser on this device. Clearing site data removes them.

Enter **Pilot ship → Saves** to open a slot later. **Load flight** replaces the current flight and opens paused. Check your destination and instruments, then choose **Resume**. Exiting returns to the timeline you had open before boarding. The saved position, velocity, attitude, clock, flight rate, targeting, systems, fuel, scheduled burn, shuttle and carrier travel with the private solar system. The flight lab keeps its original departure point. Manual inputs start released.

Return to the helm, exit warp, finish any jump and clear the optional practice field before saving. To resume near mapped terrain, the browser must be able to retrieve the same elevation grid. An unavailable map or damaged save leaves the current flight intact.

Park Lynx and board your ship to save a surface expedition. The rover’s location, battery and lights, suit controls, beacons, waypoints, selected marker and field discoveries carry over. Tyre tracks and airborne dust clear on load. If an older save has an active landing aimed at newly placed equipment, the pilot diverts to clear ground.

### Flight lab

Start an experiment before boarding to fly through a copy of it. You can also open **Lab** from the flight menu or touch **LAB** on the right console. In VR, use **Seat → Chart in reach** to bring it closer.

- **Replace Sun** and **Fire asteroid** change the current flight. Choose the hole's mass before replacing the Sun, or choose a destination before firing an asteroid at it.
- The other encounters start fresh at your departure date. Try **Ride asteroid** to fly in formation during a grazing impact or **Giant impact** to watch debris form around Earth. Set flight time to 10× to see the collision sooner.
- Try **Sun disruption** at 100×. After the capture, **Jump** to the black hole to see the disk up close. **Binary stars** starts you beside two orbiting stars. **Supernova** starts you near an expanding blast.
- Open **Ops → Science → Blast monitor** to watch the flash arrive before the shock. The countdown uses flight time and current velocity relative to the shell centre, so it changes as you manoeuvre. With multiple explosions the monitor follows the next approaching shell. It keeps the latest blast available after the last crossing. Check the flash flux and number of worlds hit. The gas can strike a ship in orbit, at a station or on the ground. Use Exploration for protection while watching the encounter.
- **Follow Voyager 1** joins the probe along its recorded path. **Take control** to break formation.
- For a **gravity assist**, select a planet or a large moon, then open **Lab**. Other targets default to Jupiter. Set the pass side, height above the surface in world radii and incoming excess speed in km/s. **Fly by** starts a fresh encounter. Try 100×. Asteria points at the world and coasts. Repeat on the opposite side to compare gains and losses.

The flyby readout tracks speed relative to the Sun and the passing world. On departure it reports the changes measured at the same distance as entry. A free pass can change solar speed substantially while local speed returns close to its initial value. Firing engines during the pass marks it as powered.

**Reset flight** restores the sky and starting orbit from when you boarded. The lab keeps your chosen flight speed and pause state. Exit the ship to resume the original timeline and experiment.

#### Flying through a young solar system

Go to **Ops → Physics**. Press **Study · Black hole** to switch to **Formation**, then choose **Planet formation**. You start beside Ember and Flint, coasting with the pair. At the default 15% side speed, set flight time to 100× and open **Science → Scan Ember**. After the merger, scan again. The radius grows from about 3,094 to 3,519 km. Physics shows the total mass in rocky bodies and the largest body in the disk.

Repeat at 80% to watch the pair swing past each other. Select **Face target** if Ember drifts out of view. **Reset flight** returns you to your original orbit.

#### Flying above a collapsing binary

In **Ops → Physics**, cycle **Study** to **Recoil**. Choose a star of 12 or 30 Suns, set the kick and press **Binary recoil**. **Face remnant** tracks the neutron star or black hole. Watch the pair’s relative speed and escape speed, then switch to **Blast monitor** for the separate shell. At 100× the flash reaches the ship in about a second of play. Use Exploration to watch the shock pass safely.

#### Watching gas flow between stars

In **Ops → Physics**, cycle **Study** to **Exchange**, then choose **Mass transfer**. You start above Lyra and the Sun. Follow the glowing stream toward the smaller star and watch the orbital period change at 100×. **Face Lyra** and **Face Sun** keep either star in view. The stream traces the transfer in the orbital plane. The individual particles are a visual guide.

Change **Donor** or **Fill** and launch **Mass transfer** again to compare a fresh pair. Try 92% for a detached binary. The mass readouts use solar masses (M☉). **Reset flight** returns you to the original orbit.

#### Comparing black hole passes

Go to **Ops → Physics** and cycle **Side speed** to **0.162 c**. Choose **Newtonian pass** and try 10×. Use **Face hole** if you want the ship to turn with the encounter. The close approach clears the horizon. Repeat with **Relativistic pass** at the same setting to see the ship plunge. At **0.183 c** both passes clear the hole. The **Gravity** control switches the current flight between models in place, starting a private experiment if needed.

Both passes put you 12 horizon radii from a black hole of 500,000 solar masses. The starting position and velocity components are identical for the two solvers. Side speed sets the sideways component in the solver. In the relativistic model, the **Local speed** readout shows what a [nearby hovering observer](https://pages.astro.umd.edu/~mcmiller/teaching/astr680s17/lecture08.pdf) would measure. It goes blank at the horizon. The clock follows simulation time throughout.

### Experiments

Open **Experiment**. You can pause first to set up several changes at the same instant. The first change starts a gravity simulation from the date on the clock.

- **Add an object** offers comets, asteroids, moons, planets, stars, black holes and a custom object. Choose **Throw** to press, drag and release among the orbits. The line estimates the path using the biggest sources of gravity.
- **Choose the object's name** to set its properties. Mass, radius and density are linked. Then throw it by hand or choose a host, distance and direction. Circular orbits, starting at rest and explicit velocities all use the host's moving frame. Angles refer to the ecliptic. Distances are measured between centres.
- **Change a world** starts with the world in view. You can edit, move, push, stop, duplicate or remove it. Try selecting the Moon and pushing it **Along motion** by **1 km/s**. Run at a day per second and watch its speed and path as it leaves Earth.
- **Make a black hole** replaces the Sun with the same mass at the same position and velocity. Sunlight vanishes while the planets keep their orbits. For a very different result, choose **Add an object → Throw** beside **Black hole**, then **Tear apart the Sun**. Try **10 minutes per second** and look along the edge of the disk.

Up to 16 added objects can coexist. Find them under **Added objects** or by name. **Put everything back** restores the real system at the displayed date. Jumping to another date or choosing a Moment also ends the experiment.

#### Aiming at another planet

With a mouse, **Throw** looks down on the orbital plane near the place you were viewing. Hold the scroll wheel and drag to bring distant orbits into view. You can also keep the left button down to pin the launch point while you pan. Release the wheel, finish aiming, then release the left button to launch. The view stays where you left it until you select a world or press **Home** for the overview.

Choose **Experiment → Add an object → Throw** beside **Rocky planet**. Press in empty space, drag onto Earth or its name and wait for the cyan ring. The dotted line traces the moving target. The marked meeting point and time are estimates. **Aim assist** chooses a launch velocity, including any needed motion above or below the orbital plane. After release the object moves under gravity. Another world, a close pass or tidal breakup can change the outcome.

Release in open space to throw freely. A longer drag gives the object more speed. To aim past a planet, hold **Shift** or switch **Aim assist** off. If no intercept is available, release to retry from a different starting point. Throwing keeps your speed and pause settings.

An encounter can take weeks at real time. Choose **Find impact** after a guided launch to advance the simulation, pause at contact and open a slow-motion replay. **Stop search** pauses the experiment where it is. Choose **Find impact** again to resume. Both controls keep your chosen speed.

#### Plan an impact

Choose **Experiment → Plan impact**. Start with **Moon 2** aimed at Earth. Try **Head-on**, **Oblique**, **Graze** or **Near miss**, or drag the offset across the diagram. Each dot covers the same time interval. The bright disk shows the projectile at contact or closest approach. To change its mass and radius first, choose an object's name, set its properties, then choose **Plan impact** alongside **Throw by hand**.

**Relative speed** is the speed at the encounter. Zero degrees means a direct hit. **Offset** measures the perpendicular distance from the target centre to the incoming line of motion there. The sign chooses a side. For a miss, set the offset beyond the sum of the two radii and use a speed above the local circular speed. The planner works backwards from the encounter under the pair's mutual gravity. Once you choose **Launch**, gravity from every body, tidal breakup and other collisions can change the outcome.

Try **Custom object** against Earth at **40 km/s**, head-on. Choose **Find impact** to see both bodies break up. Return to the experiment, choose **Repeat impact**, then try a slower collision or **Near miss** and **Find flyby**. Each repeat restores the exact state just before insertion and starts another run. Open **Timeline** to compare the results. The experiment keeps your selected clock speed.

#### Scenarios

Open **Experiment → Scenarios** on desktop or in a headset. Choose a scenario, adjust its starting conditions and select **Start scenario**. In VR, select a setting repeatedly to cycle through its values. The listed speed is a suggestion. The clock keeps your speed, pause and quarter-speed settings.

Each setup starts from the planetary positions on 1 January at 12:00 UTC in the selected year. The default is 2027. Identical settings recreate the same starting conditions. The gravity solver determines the outcome. Choose **Start as a new run** to keep earlier runs with the same start date. Changing the start date replaces the experiment, so use **Experiment → Saved** first if you want to keep it. Use **Timeline → Restart** to replay the setup or return to **Scenarios** to change the inputs.

The guided experiments offer a **Play** button with a suggested speed. Choose an event such as **After 5 days** to pause there while keeping your speed setting. **Adjust setup** and change one parameter, then **Start as a new run** and **Compare runs** to see both results at the same instant. **Take the helm** flies through a private copy. If you have left the guide to inspect a planet, **Show guide** brings it back.

- **The stolen Moon** starts a three-Earth-mass visitor on a close pass. At 3.5 km/s try offsets of 0.6, 1.5 and 4 lunar distances. Select **After 5 days** and check which planet the Moon follows.
- **Two Earths** replaces the Moon with an equal twin. Watch both worlds circle their common centre, then raise the eccentricity to bring them closer once per orbit.
- **The second Moon** adds a satellite inside the lunar orbit. Follow the shadow from above Earth. **The double eclipse** gives the Moon and a smaller moon, Iris, opposite orbits and adjustable crossing times. Select **Moon crossing** to see the overlapping silhouettes over the South Atlantic, then switch to **Dayside**.
- **Jupiter awakens** sets the mass of a cold giant, a brown dwarf or a red dwarf. Try 84 Jupiters and compare Callisto’s temperature and the fate of the moons with and without the speed boost.
- **Saturn next door** moves Saturn and its moons to Earth’s night side. Compare the view above Earth with **Both worlds**. At 150% of circular speed the two planets drift apart.
- **The great bombardment** follows a deliberately aimed swarm. **Next pass** and **Next impact** stop at individual encounters. Try an extra 25 m/s of braking and compare the two-year tallies. The asteroids are massless tracers, so a hit ends a track and leaves the planet intact.
- **The wandering Earth** gives Earth and the Moon the same impulse. Follow the falling light and temperature, then angle the impulse out of the orbital plane to see if Earth stays bound.
- **The invisible intruder** hides a passing black hole’s label and path. Look for bent starlight and the change in Earth’s orbit before choosing **Reveal intruder**.
- **The broken planet** sends a rocky world close to a giant. Compare closest approaches of 82,000, 90,000 and 120,000 km. Look for debris, a surviving core or a clean flyby.

- **Long orbits** follows the two, four, six or eight innermost planets. Try **6 months per second**. The banner tracks years and fractional changes in orbital energy and angular momentum. A value of 1e−9 means one part in a billion. Try removing Jupiter and compare the change with the undisturbed system.
- **Planet formation** starts with a Sun and four to twelve rocky embryos. Try **1 hour per second**. At the default settings, select Ember to watch it merge with Flint. At 15% side speed five pairs grow into five larger bodies. Run again at 80% to see more pairs remain separate. Use the same start year to keep both timelines. **View → Asteroids** toggles the dust disk.
- **A thousand Suns**, **Feeding the void** and **Nearby supernova** explore stellar disruption, accretion and radiation. Try changing the black hole in the first scenario to one solar mass and compare Earth's orbit.
- **Earth with rings**, **The giant impact** and **Earth without the Moon** explore tides and collisions. Try **The giant impact** with a closing speed of 12 km/s and a side speed of 6 km/s. Look for an impact ring and, after about 15 simulated days, a new moonlet. Its growth rate and size are illustrative. This experiment makes no claim to reconstruct the origin of the Moon.
- **Two Suns**, **The dying Sun** and **Eternal winter** change the sources of heat and gravity. The dying Sun has an independent aging control.
- **Rogue star**, **Planetary migration** and **Planet Nine** perturb the planets. Jupiter's moons move with it. Planet Nine is a hypothetical world in a user-selected orbit.

#### Light, temperature and atmosphere

Select a planet during an experiment to see its mean **Temperature**, whether it is heating or cooling, its **Equilibrium** temperature with the current light and atmospheric conditions, and the incoming **Irradiance** from stars and accretion disks in watts per square metre. Try replacing the Sun with an equal-mass black hole. Earth goes dark at once, but its oceans give it enough thermal inertia to cool gradually. Run at **1 month per second** and watch the temperature fall. Rewind to try another setup.

For two sunsets, add a **Star** on the other side of a planet. Open **Composition and temperature** to set its surface temperature in kelvin. A larger or hotter star gives off more light. Setting the temperature of a planet changes its starting point and it continues heating or cooling. In a headset, **Set to … K** cycles through preset temperatures. The sign beside each world shows its temperature and equilibrium.

To see the surface change, pause on Earth and open **Experiment → Change a world → Edit properties → Composition and temperature**. Try **265 K** for spreading sea ice, **230 K** for frozen oceans, **475 K** for steam and **680 K** for exposed seabeds. Set the Moon to **1800 K**, then run at **1 hour per second** to watch the crust solidify. Select a collision in **Timeline** to revisit the flash at the point of impact.

For Mercury, Venus, Earth, the Moon, Mars and added rocky planets, open **Edit properties → Atmosphere and water**. Set **Dry pressure** in bar, the percentage of that gas that is CO₂ and **Total water** in metres. The depth is what you would get if all the ice, vapour and liquid were spread as water over the entire surface. Set both dry pressure and water to zero for an airless world. Resizing a world spreads the existing inventories over its new area.

Select a rocky world during a run and expand **Environment** beside it to see its pressure, water inventory and climate. The coloured bar splits the remaining water between liquid, ice and vapour. In VR, open **Experiment → Change → Atmosphere and water** for the same readings. Blue marks on the timeline flag changes such as freezing, evaporation and atmospheric stripping.

Try two versions of Mars. Let one run with its thin atmosphere, then return to the start, increase the dry pressure to **1 bar** and run again. In **Timeline → Compare runs**, watch how temperature, pressure, ice, liquid water and vapour evolve. The pressure graph includes steam. **Greenhouse warming** estimates the difference between the surface and effective radiating temperatures. **Reflectivity** shows the fraction of light reflected back to space.

#### Feeding a black hole

Choose **Experiment → Add an object → Throw** beside **Black hole**, then **Tear apart the Sun**. At **10 minutes per second**, watch the star stretch and the gas wrap around the hole. Select the black hole to see how quickly it is feeding, the mass still in the disk, the growing horizon, the inner disk temperature and the luminosity in units of the Sun's output (L☉). A glancing approach can produce two polar jets. A straight plunge produces much less rotation.

Try a second experiment after Earth freezes. Add a **Star** near the replacement black hole, start it at rest about **1 million km** from the hole, then follow Earth as the gas lights up. Rewind past the encounter to see the darkness return.

#### Forming a ring

Open **Experiment → Add an object**, choose **Throw** beside **Moon**, then **Close orbit around Earth**. In a headset, choose **Experiment → Moon → Close orbit around Earth**. This adds a second moon in a tilted orbit 9,200 km from Earth's centre. Try **1 hour per second**. Watch the core and the outer fragment take different paths as fine debris wraps around Earth. Turn the view to see the ring's shadow on the clouds.

Run at **1 day per second** and check **Timeline** after about three weeks. Look for an outer moonlet and follow its orbit. It can merge with another fragment, fall back or escape. Repeat **Close orbit around Earth** to feed the ring again.

To try a different encounter, use **Change a world → Move** on the Moon. Vary the distance and inclination of a circular orbit around Earth, or choose **At rest** to try a direct fall. Select Earth to follow the mass and width of any new ring.

#### Stellar evolution

Visit the Sun, then choose **Experiment → Change a world → Stellar evolution**. In a headset use **Experiment → Change Sun → Stellar evolution**. Try **Expand into a red giant**, then **1% of lifetime / sec**. Run the orbital clock at about **1 week per second** to give planets time to heat up. The aging rate is measured in fractions of the star's estimated main-sequence lifetime per real second. Pause stops both clocks. **Hold stellar age** only stops the aging. The simulation also offers manual age jumps while paused, including **Maximum expansion** and **Become a white dwarf** for a Sun-like star.

The label shows stage, age, mass, radius, temperature and luminosity. Rewind to restore engulfed worlds. Changing an evolving star's mass, radius or temperature resets its track. The same controls work on added stars with suitable masses. Compact objects and brown dwarfs have no aging control.

To try a binary system, choose **Experiment → Add an object → Star → Choose how to launch** and put the star in a **Circular orbit** around the Sun at **3 AU**. Expand the Sun into a red giant and watch **Wind captured** on the other star. The timeline marks when transfer begins.

Try **Experiment → Scenarios → Mass transfer** for a much closer pair. In VR choose **More scenarios**. Lyra starts 0.03 AU from the Sun. Set the clock to **1 hour per second**. At 112% fill, Lyra extends beyond the region where it can hold on to its gas. Watch the orbital period shorten, then lengthen when the Sun becomes the heavier star. Try a donor of 0.8 solar masses for an orbit that widens from the start. At 92% fill, no gas flows. The readout shows the net transfer in solar masses (M☉). Select either star to see how its mass changes.

#### Supernovae

Choose **Experiment → Add an object → Throw** beside **Star**, then **Nearby supernova**. In a headset use **Experiment → Star → Nearby supernova**. The shortcut places a star 60 AU away and immediately collapses it. The default mass is 12 Suns. A custom starting mass between 8 and 120 Suns carries over. The timeline lets you return to the instant before collapse.

Try **6 hours per second**. Select the remnant to follow the expanding shell, then visit Earth. After roughly eight simulated hours the flash reaches Earth and the temperature climbs. The time lever stays where you put it. **Real** scale shows the physical shell radius across the whole system. The model compresses orbital distances and the shell separately.

On the timeline, **Supernova ejecta reached Earth** marks the later arrival of the gas. It takes about 34 simulated days at the default settings. The solver follows both the remnant and the moving planet to first contact with its near side. The entry gives the change in velocity, the temperature jump and the fraction of the existing atmosphere stripped by the pulse. Rewinding restores the state on either side of the crossing. Try 30 AU and 60 AU with the same star mass and start year.

You can also select a massive star and choose **Stellar evolution → Trigger core collapse**. With automatic aging it collapses at the end of its supergiant phase. A manual jump to **Maximum expansion** lets you inspect the star before triggering collapse yourself.

**Experiment → Scenarios → Binary recoil** places Vesper in a circular orbit 0.12 AU from the Sun and collapses it. Choose a signed kick along the orbit. With 12 solar masses, a kick of −150 km/s leaves a bound pair. At zero the pair separates. Compare the relative speed with the escape speed above the timeline. Try 30 Suns for a black hole. Rewind to just before the collapse to inspect the progenitor.

#### Timeline and replay

The first change starts a recording. Open **Timeline** and select an event to pause there. Drag the slider or use the arrows to step through samples, even across a collision or several edits made while paused. **Restart** returns to the initial setup. Press **Play** to replay the recorded changes and continue simulating beyond the last sample. **Latest** skips to that sample. **¼×** slows time without moving the speed control. Running back through the recording stops at the setup.

**Watch impact** replays the latest planetary collision. To revisit an earlier one, choose **Watch impact** beside its event in **Timeline**. Try **First contact**, **Shock front** and **Aftermath** or scrub the replay and orbit the scene. **Follow impactor** rides beside the incoming body. **Target surface** watches from the horizon. A nearby moon offers another vantage point with compressed distances, or you can use **Virtual satellite** at a moonless target. The replay has its own clock. **Return to experiment** restores your view and leaves the simulation where you opened the replay. Replays use both sides of the recorded contact and are available for newly recorded impacts.

**Branch here** starts a new run at the selected sample. Editing the past also creates a branch. The original keeps its full recording. Select a run in **Timeline** to return to its last viewed sample, paused. **Run summary** lists objects added, lost, captured or put on escape paths during the retained recording.

To compare two supernovae, start **Nearby supernova** at 60 AU and run for two simulated days. Change the distance to 100 AU, keep the same year and choose **Start as a new run**. Select Earth, open **Timeline → Compare runs**, set **Compare with** to **Run 1** and choose **Temperature (K)**. Play to see the radiation reach Earth later in the second run.

Amber shows the active run. Violet marks the comparison world and its path. The graph follows the selected object, or Earth in the overview. Choose distance, speed, eccentricity, mass, temperature or irradiance. Distance, speed and eccentricity use each run’s moving central body as the reference. Readouts compare the same instant and stop where a recording ends or the object disappears. **Unchanged sky** uses the unmodified solar system at the current date. Only recorded runs have graphs and simulated temperatures.

In **Experiment → Saved**, **Save** keeps every run and its playback position in this browser. Between recorded samples, saves and edits use the preceding simulation sample. **Save preset** keeps only the current moment as a reusable starting point. **Export JSON** includes all runs. The import limit is 48 MB. **Copy snapshot link** shares one moment with a fresh timeline. All open paused.

Under **Paths and vectors**, compare the orange trail with the original orbit at the starting date. Each trail shows up to one turn of recorded motion. When fast-forward leaves wide gaps between samples, the curve uses recorded positions and velocities to reconstruct the intervening arc. The cyan prediction uses the selected gravity model to run ahead without further edits, up to one orbit for a selected body or 120 days, whichever comes first. It stops early at a collision, breakup or when the calculation runs out of time. Select a world to isolate its path. Arrows show the directions of relative velocity and gravitational acceleration.

Try replacing the Sun with a black hole and increasing its mass to 1,000 Suns. Run at **1 day per second** for just over two days. In **Timeline**, choose the event where the hole tore Earth apart. Step back one sample to see the stretched core. Slow to **1 minute per second** and play through the breakup. Follow a fragment under **Added objects**, or select a disk event to watch the material spiral in.

To compare impacts, pause on Earth and choose **Experiment → Change a world → Duplicate → Choose how to launch**. Set **Relative to** to Earth, **Distance** to 13,000 km and **Longitude** to 0°. Choose **Set velocity** and use a heading of 180° with latitude and elevation at 0°. Try 6 km/s for a merger, 14 km/s to eject part of the combined mass, or 40 km/s to shatter both worlds. For a glancing pass, try 24 km/s at 120°. The timeline reports the speed and angle at contact. Step back one sample to see the incoming pair.

Select a world to see its speed, acceleration and orbit estimates. **Closest** and **Farthest** describe its instantaneous orbit around the current host. Other bodies can change that orbit. The **Tidal limit** estimates where the difference in pull across a body can overcome its binding. A fast flyby can cross the limit and survive.

Each run holds up to 1,600 samples. Long runs thin out quiet intervals first and can eventually drop older events. The slider follows sample order, so equal steps can cover different amounts of time. Playback interpolates between samples, which can miss fast motion. Pausing and editing use recorded states. The asteroid belt is reconstructed more approximately after a jump.

| Key | Does | Key | Does |
| --- | --- | --- | --- |
| `space` | pause | `/` | find |
| `,` `.` | slower, faster (and backwards) | `esc` | step back, in the end to the whole system |
| `1` to `9`, `0` | Mercury to Pluto, Sun | `t` | tour |
| `[` `]` | previous, next world | `o` `n` `a` `c` `e` | orbits, names, asteroids, constellations, clouds |
| arrows, `+` `-` | turn, zoom | `p` `h` | save a picture, hide the controls |
| `f` | enter or leave free roam | `w` `a` `s` `d` `q` `e` | move in free roam |

## In a headset

Open <https://bogdan-d.github.io/sunward/> in the headset's browser. Choose **Enter VR** for a sky full of stars, or **Mixed reality** to see the solar system floating in your room. The second button appears on headsets that offer it.

The world in focus floats before you, about an arm's length away. Walk around it, or use the controllers:

| Control | Does |
| --- | --- |
| trigger | select a world, its name or a menu item |
| grip | take hold of everything and turn it |
| both grips | pull apart or push together to change the size |
| left stick ← → | pan sideways while following the selected world |
| left stick ↑ ↓ | zoom in or out |
| right stick ← → | orbit left or right |
| right stick ↑ ↓ | tilt the view above or below the orbital plane |
| A or X | hide or show the menu |
| B or Y | the whole system |

Use both sticks together to frame a view. Select a world to centre it, or press B or Y to return to the overview.

With bare hands, a pinch does what the trigger does, and a pinch that pulls does what the grip does.

The menu floats above your left controller or wrist. Move your left hand to position it and point with your right to select a button. It stays upright as you turn your wrist. Switch off **Follow left hand** in **View** or, aboard Asteria, in **Seat** to keep it in a fixed position. With one tracked hand or during a throw, the menu parks on the left so either hand can select a button. The burn planner keeps its controls beside the orbit preview.

**View → Names** switches the planet names in the whole-system view on and off. The sign to your right tells you about the world in view.

Choose **View → Pilot ship** to fly Asteria. You start in chase view, behind the ship. Hold either trigger and point where you want to go. The ship turns and flies there, faster the further you squeeze. Let go to stop, or to coast in Orbital. With tracked hands, pinch and hold instead. A quick pinch in empty space opens or hides the menu. The view keeps its horizon level, turns gently after the ship and lines up with the ground near a world. The right grip boosts, the left grip brakes and both thumbsticks work as in the table below.

Press Y to switch between chase and cockpit view, or use the first button on the **Flight** menu. The headset remembers your choice. In chase view, enable **Inspect hull** and use the right stick to orbit and the left to zoom. Select **Inspect hull** again to return to the flight controls.

In cockpit view the menu folds away so you can look down at the controls. Open it again with **Menu** on the right armrest, A or X, or by pinching empty space.

In **Arcade**, the sticks fly the ship relative to its nose. You can look around without changing course. Small stick movements make fine corrections. The right grip eases into boost, with no sudden dodge or camera zoom. Release to slow down. Open **Helm** for flight speed and **Level horizon**, or switch off **Arcade flight** for orbital controls. Close the menu to resume steering.

On the bridge you can also use the levers. Hold a trigger while pointing at one, squeeze a grip beside it or pinch with a tracked hand. A cyan dot marks a control, amber means held. You can fly with both hands. Release either lever to center it. Opening the menu releases both.

| On the bridge | How to use it |
| --- | --- |
| Left throttle | Push to accelerate, pull for reverse. Move sideways to strafe or vertically to rise and descend. |
| Right stick | Push or pull to pitch, move sideways to turn. In Orbital, twist your wrist to roll. |
| Armrests | **−** and **+** change arcade speed, orbital engine power or warp speed. **Warp** toggles the drive. **Chart** brings the model within reach. Touch a world to select it, then press **Orbit**. |
| Navigation strip | Use the arrows to change target. Tap its name to bring the chart closer. **Face**, **Go to**, **Jump** and **Land** act on the target. **Lift** appears after touchdown. **Cut** takes back manual control. |
| Switches | **Level** aligns with the local horizon in Arcade. **Stabilize** toggles rotation assist in Orbital. **Damp**, **Gear** and **Lights** toggle velocity damping, landing gear and headlights. Hold **Boost** or **Brake** for as long as needed. |

Tap the switches and screens with a tracked fingertip, or aim and press the trigger. Lift your finger before touching another switch. An unavailable control dims until the ship can use it.

Under **Seat**, choose a flight lesson. Look above the windshield for the current step. An amber ring marks the lever to grab and the console highlights the relevant button. Reopen **Seat** to skip a practice step or end the lesson.

**Seat** also lets you recenter at your current seated height and heading, change turn speed, invert pitch, switch to 30° snap turns, dim the edges during turns or disable the armrest controls. **Swap sticks** exchanges the two thumbsticks and their clicks for ship flight. The grips, triggers, physical levers and controls on foot stay in place. The table shows the defaults. Controller haptics and hand tracking depend on headset support.

| In the ship | Controller |
|---|---|
| Thrust and strafe | Left stick |
| Toggle manual warp / adjust speed | Click the left stick / tilt it forward or back |
| Pitch and yaw | Right stick |
| Face target in Arcade | Click the right stick |
| Roll in Orbital | Click and hold the right stick while tilting it sideways |
| Boost / brake | Right grip / left grip |
| Fly where you point, in chase view | Hold either trigger with the menu hidden |
| Descend / rise, in the cockpit | Left / right trigger with the menu hidden |
| Switch between chase and cockpit view | Y |
| Toggle menu / exit ship | A or X / B |

**While armed**, use X for the menu and Y to switch the view. Open **Ops → Combat** to select a weapon, start a drone drill or fight one to three Shrikes. With the menu hidden, aim with the ship’s nose, use the right trigger to fire, B to cycle weapons and A to rise. The left trigger still lowers the ship in the cockpit and flies it where you point in chase view. During training, click the movement stick to select the next enemy. Click the steering stick in Arcade to face your opponent. The wrist menu offers target lock and tracking assist, and pauses assisted turns while open. Keep the controller clear of cockpit controls when firing. With hand tracking, pinch empty space with your right hand to fire and your left to toggle the menu, or hold the left pinch in chase view to fly. **Safe weapons** restores the usual controls.

The controller on the threatened side pulses more strongly. In a Tactical battle, a short pulse means a shield absorbed the hit. A longer, stronger pulse means the hull took damage. Turn off **Vibration** to silence those cues. To redistribute charge, point at **Balance shields** below the radar and squeeze the trigger, or press X and choose **Ops → Combat → Balance shields**. The controller’s B button still cycles weapons. **Chart in reach** brings up the planets. Put the chart back to see the radar again.

In **Autopilot**, select **Land** for a round, solid world. After touchdown, choose **Walk outside**. The left stick moves relative to where you look, the right stick turns and the right grip lets you run. Click the left stick for the flashlight or the right stick to jump. The menu offers **Steady footing**, **Snap turns** and a **Motion vignette** during movement. Press B or Y to return to the bridge. **Lift off** climbs to a hover. With the menu hidden, point down or up in chase view to settle or climb, or use the left and right triggers in the cockpit. Keep the controller clear of the armrest controls while using the triggers for flight.

On foot, choose **Surface map** and use the trigger or a pinch to select a point. Choose **Save waypoint**, **Plant beacon** or a named destination on the left panel. With the menu hidden, the right trigger toggles binoculars. Tilt the right stick up or down to change the map scale or magnification. B or Y closes the map or binoculars first. Press it again to board. With hand tracking, choose **Binoculars**, pinch with the left hand to cycle magnification and pinch with the right to exit.

Choose **Deploy rover**, then **Enter rover**. The left stick drives and steers relative to Lynx. Squeeze the left grip to brake or the right grip for high speed. Click the left stick for headlights. Look around freely or turn the view with the right stick. Click it to toggle chase view. B or Y steps outside once stopped. **Recover rover** sets the buggy upright.

**Level horizon** is on by default in the driver’s seat. Switch it off to follow the pitch and roll of the suspension. For hands-on steering, enable **Grab wheel**. Bring one or both controllers near the rim until a cyan dot appears, hold the grip and turn the wheel. The dot turns amber while held. Drive or reverse with the left stick and use the left trigger to brake. Release the wheel to return to stick steering.

Choose **View → Free roam** to fly where you look. Use the left stick to move forward, back or sideways. Tilt the right stick left or right to turn in place, or up or down to rise or descend.

Hold either grip to drag the world in any direction. Pull it towards you to move forward. Release while moving to coast. A faster pull carries you farther. Grip again to stop, or hold still before releasing to stay put. With bare hands, pinch and pull to turn.

With both grips held or both hands pinching, spread your hands to go forward or bring them together to back away. Change flight speed in **View**, select a world to orbit it or press B or Y to return to the whole system.

In **Experiment**, choose a moon, planet, comet or asteroid, then **Plan impact** for the trajectory diagram, target and speed controls. Use the angle or offset buttons to fine-tune the approach. After launching, go back to **Experiment → Repeat impact** to change one variable and compare runs.

For a hand throw, choose an object and point among the orbits until you see a coloured dot. Hold the trigger or pinch to set the starting point. Move your hand to aim, even above or below the orbits. Point at a planet to see its name and estimated intercept time. Turn **Aim assist** off or aim into empty space to throw freely. For free throws, the farther you move the dot, the faster the throw. The dotted line estimates the path. Let go to launch, or select **Cancel throw** with your other hand. You can also choose **Throw for me** or pick a host and distance for a circular orbit. Open **Replay** on the wrist menu for **Find impact** after an aimed throw or **Watch impact** after a collision.

Find your new world under **Worlds → Added objects**. Visit a world and choose **Experiment → Change** to adjust mass or radius, move it by hand, change its motion, duplicate it or remove it. For exact numerical settings, set up the experiment on the page before entering VR. Choose **Experiment → Put everything back** to return to the real orbits.

During an experiment, open **Replay** to jump to events, step through samples, branch or switch on paths and vectors. Cycle **Run** to change the active recording and **Compare** to show another run or the unchanged sky in violet. The sign beside the selected world shows the readings side by side. Use the flat page for graphs, summaries and saving or sharing recordings.

The menu shows the frame rate, resolution and time spent preparing each frame. On a Quest 3, most views in VR ran at 72 frames a second in full resolution. Mixed reality still needs timing on the headset. [docs/vr.md](docs/vr.md) has the details.

To find out how well your headset copes, take the **headset tour**. Open **View → VR diagnostics → Start the headset tour** in the headset's browser, or **View → Headset tour** once you are in VR. It visits 27 scenes, from a plain look at Earth to a planet breaking up, in about twelve minutes. Look around slowly while it measures, then answer one question about each. Your controls rest in the meantime, so no button can take you out of a scene. A or X opens a menu to skip a scene or end early with the results so far, and the scene is measured afresh when you close it. Each question also offers to show the scene again. Your date and scale are put back at the end. Leave VR at the end for the report. **Smooth** means the headset kept its frame rate, **Smooth, but blurrier** that it had to draw fewer pixels for that, and **Too slow** that it fell behind anyway. Use **Share** or **Copy summary** to pass it on. Finish a flight or experiment first, because the tour starts from the solar system.

To record a flight, open **View → VR diagnostics** (or **Helm → VR diagnostics** on the ship) and check **Record next headset session**. In the headset, use **View → Record performance**, **Seat** on the bridge or the walking menu. The menu shows **● REC** while recording. You can pause and resume. Leave VR or mixed reality to see the report. Drag along the graph to find a slowdown, then **Copy summary** or **Export JSON**. Reopen or delete the latest report in **VR diagnostics**.

The recorder groups frames by activity and world about once a second, up to 7,200 samples. Frame time is the interval between XR callbacks. A late frame takes over 1½ refresh intervals (assuming 72 Hz when the headset gives no rate). App time measures CPU work through drawing submission. Render scale compares the actual per-eye height to the largest seen in that session. Tracking interruptions, hidden sessions and recording pauses are excluded. Reports stay in the browser and contain no poses, controller inputs or images.

To try your own changes, run `bun run vr` and open the https address it prints in the headset's browser. It will warn about the certificate, which was made on the spot; accept it. If the page does not open at all, let port 5173 through your computer's firewall.

## What is real

- **Positions.** Planets, Pluto and the Moon come from [astronomy-engine](https://github.com/cosinekitty/astronomy). On the dates `bun test` tries, they agree with JPL Horizons to about 0.001°. The other moons, dwarf planets, comets and spacecraft follow orbits fitted to Horizons. From 1950 to 2100 most moons stay within 5° of it, though Phoebe, Triton, Hyperion and Nereid stray by 10° to 26° at worst. Centuries away, trust a moon's orbit but not its place on it.
- **Eclipses and shadows.** Every pixel works out how much of the Sun it can see, in true proportions even when the model is enlarged. The Moon's shadow passes within about 40 km of where eclipses are predicted, most of which is the 1.3 seconds its light takes to get here.
- **The asteroid belt.** Each of the 39,144 dots is a real object on its own orbit. The gaps Jupiter has cleared are visible from above.
- **Experiment gravity.** By default the Sun, planets, moons and other named bodies move independently under Newtonian gravity. Bodies without a known mass follow gravity without pulling on anything else. Short orbits and close passes get smaller steps. Fast forward runs in a worker and can fall behind the chosen speed during close encounters. The belt uses coarser steps in a separate worker, responds to major masses and exerts no force.
- **Relativistic gravity.** Open **Experiment → Add an object → Gravity**, or cycle **Gravity** in a headset. **Relativistic** uses the [Schwarzschild radial correction](https://cosmo.nyu.edu/yacine/teaching/GR_2018/lectures/lecture22.pdf) for pairs with at least a 100:1 mass ratio. It multiplies their mutual pull by 1 + 3(vₜ/c)², using the relative transverse speed. This approximates the shape of an orbit around a dominant nonrotating mass. All clocks share simulation time. It omits relativistic time dilation, spin, radiation and interactions between comparable masses beyond Newtonian gravity. The ship, traffic and throw preview follow the chosen model. The visual lens is independent. **Fine Newtonian** uses the same smaller steps and higher-order integration with the correction off. Both modes cost more at high speeds. The isolated Sun–Mercury test measures the perihelion shift against this control over ten orbits, then scales it to [arcseconds per century](https://sites.science.oregonstate.edu/coursewikis/GGR/book/content/mercury).
- **Paths.** Each curve estimates the orbit from the current position and velocity. A nearby, more massive companion can become the reference for that curve when the pair is bound. Other bodies can change it again. The drawn conics, burn preview, escape speeds and orbital elements remain Newtonian estimates. Expect drift, especially for fast moons and close passes.
- **Long orbits.** Each planet and its catalogued moons are represented by their combined mass and barycentric state. The experiment uses Fine Newtonian gravity, omits the smaller bodies and runs within the existing 1100–2400 clock limits. Changes in total Newtonian orbital energy and angular momentum are measured in the centre-of-mass frame against the original state. These changes include interventions, collisions and any switch of gravity model. Small changes alone do not guarantee accurate orbital phases. During replay, gaps longer than a day blend the planet’s predicted orbit from each end. Pause to inspect a recorded state or save it.
- **Planet formation.** The experiment models a short interval of late rocky accretion. Each patch of the disk starts with a pair of embryos orbiting the Sun together. The pairs begin near encounters at successively wider separations, with a bulk density of 3.6 g/cm³. Side speed is a percentage of the mutual escape speed at the initial separation. Gravity and the normal impact model govern what follows. The count includes later additions and fragments, excluding stars and black holes. The visible dust follows ideal circular paths with illustrative gaps around the growing bodies. It adds no mass. Gas drag, dust growth, chemistry and the earlier stages of planet formation are omitted.
- **Impacts.** Massive planets, moons and small bodies can merge, graze and separate, eject material or shatter. A simplified version of [Leinhardt and Stewart’s collision model](https://arxiv.org/abs/1106.6084) compares impact energy with a disruption threshold that depends on mass ratio and how much of the projectile overlaps the target. Cohesion, energy loss and the rebound speed are estimates. A grazing hit can strip the departing body. The calculation balances mass and linear momentum, and distributes angular momentum between spin and recoil. Unresolved ejecta stay in the simulated masses. A breakup produces up to eight gravitating clumps within a pool of twelve. When the pool fills, two destroyed worlds become two aggregates in place. The size distribution samples a power law and the solver budgets energy for rotation and separation. Slow fragments can reassemble. Some bound grazing pairs circularise at fixed orbital angular momentum. Spin, heating and the energy released by compression remain approximate.
- **Impact rings.** An oblique impact can form a ring if a shocked debris stream stays bound and clears the surface. The model retains a quarter of the radial speed and draws 15% of the estimated ejecta mass from the survivor, capped at 1.5% of its mass. The ring shares the remnant's gravity until it releases a moonlet. This approximates [accretion from a disk](https://arxiv.org/abs/1210.0932) without resolving individual grains. An existing ring takes precedence.
- **Entry and craters.** A simplified [intact projectile and crater scaling model](https://lunar.earth.northwestern.edu/courses/438/impact.effects.pdf#page=6) estimates atmospheric energy loss and the transient cavity from the air column, speed, impact angle, gravity and density. It sets the surface damage, with a separate estimate for planet-scale disruption. The trajectory solver still balances the momentum of both bodies at contact. The replay reconstructs local motion from the recorded incoming and outgoing states, omitting distant forces. Entry glow, compression, shock waves, cracks and glowing spray are visual models. Entry is stretched for visibility. Fluid flow and airbursts are unresolved.
- **Heat.** Each world and tracked fragment has a single average temperature. All stars contribute according to [radius and effective temperature](https://astro.unl.edu/newRTs/Luminosity/Background/HR_Luminosity1.html) and inverse-square distance. All active disks contribute isotropically. A simplified [energy balance](https://courses.ems.psu.edu/meteo469/book/export/html/198) models absorption, thermal inertia and radiative cooling. Reflectivity, insulation, heat capacity and internal heat are estimates. The calculation omits weather, seasonal variation and brief eclipses. A new experiment running backwards evolves heat with elapsed time. Rewinding an existing recording restores its temperatures. Older saves start from catalogue or equilibrium estimates.
- **Stellar tracks.** The accelerated model follows a simplified [stellar lifecycle](https://science.nasa.gov/universe/stars/types/). An unmodified Sun begins at 4.6 billion years. Other starting stars are placed at the same fraction of an estimated lifetime. Radii, surface temperatures, mass loss and cooling follow illustrative curves, with a [giant phase for the Sun](https://arxiv.org/abs/0801.4031) that can reach about 1.19 AU. Below 0.5 solar masses the model skips giant expansion. Stars starting at 8 to 120 solar masses can undergo core collapse. Orbit and heat calculations use the chosen simulation speed, so rapid aging can remove mass abruptly on an orbital timescale. Manual jumps check for engulfment through peak expansion and skip the intervening orbital and thermal history. These experiments do not predict the eventual fate of Earth.
- **Stellar winds.** The strongest bound stellar companion can intercept part of a giant's wind and gain its mass and momentum. A simplified [Bondi–Hoyle wind model](https://sites.ualberta.ca/~ivanova1/papers/startrack.pdf#page=7) uses the instantaneous separation and relative speed. Capture is capped at 25% to limit the slow-wind approximation. The rest escapes. An age jump estimates capture at the final separation.
- **Mass transfer.** In a close binary, [Eggleton’s Roche-lobe fit](https://www.astro.ru.nl/~sluys/Binaries/files/BinaryEvolutionNutshell_letter.pdf#page=11) estimates how large each star can grow before gas spills across. The most overfilled pair exchanges gas when only one lobe overflows and orbital eccentricity is at most 0.1. [Conservative transfer](https://www.astro.ru.nl/~sluys/Binaries/files/BinaryEvolutionNutshell_letter.pdf#page=18) preserves the pair’s mass, barycentre motion and orbital angular momentum. The rate is deliberately accelerated, with the excess relaxing over a tenth of an orbit. The donor shrinks in proportion to the fraction of initial mass lost through overflow. The model omits common envelopes, wind travel time and changes to stellar lifetimes caused by accretion.
- **Core collapse.** The [remnant type](https://science.nasa.gov/mission/webb/star-lifecycle/) depends on the core in nature. Here initial mass is a proxy. Below 25 solar masses a collapsing star leaves a 1.4-solar-mass neutron star. At or above 25 it leaves a black hole with 30% of its initial mass. The remaining mass leaves immediately. **Binary recoil** adds an impulse along or against the orbital velocity, following the [instantaneous kick approximation](https://adsabs.harvard.edu/pdf/1983ApJ...267..322H). The companion keeps its velocity. The visible gas carries the opposite impulse and coasts freely. The model uses that moving centre for the shock and flash. Other collapses retain zero kick and a shell centred on the remnant. The flash peaks at one billion solar luminosities and reaches each planet after a light-travel delay. The [ejecta](https://science.nasa.gov/asset/hubble/cassiopeia-a-colorful-shredded-remains-of-old-supernova/) expand at a characteristic speed estimated from 10⁴⁴ J. The shell stays visible for the first year.
- **Ejecta impact.** Each simulated world with mass and a thermal model intercepts its projected share of a uniform spherical shell. We apply half the velocity change of a perfectly inelastic encounter and use the collision model’s bulk heating scale. For worlds with an atmospheric inventory, 10% of the intercepted momentum per unit area sets a stripping scale against the momentum needed to eject the gas and vapour. These are illustrative coupling choices. The model omits gas self-gravity, detailed fluid dynamics, accretion of ejecta and disruption of the solid body by the blast.
- **Planetary environments.** The model tracks dry gas and water per square metre. Steam and CO₂ change the effective emission, and ice increases [reflectivity](https://science.nasa.gov/earth/earth-observatory/climate-and-earths-energy-budget/). Heating and cooling pay or recover the [latent heat](https://openstax.org/books/physics/pages/11-3-phase-change-and-latent-heat) of melting and evaporation. The global water partition, opacity and starting inventories are approximate. **Escape** uses a small temperature-dependent fraction of absorbed light to lift gas and vapour out of the gravity well. The simulation has no UV spectrum or atmospheric chemistry, so [energy-limited escape](https://arxiv.org/abs/1511.09348) is illustrative. Escaped material stays lost on cooling. Its mass is neglected in the orbit calculation. Replaying restores the recorded inventories. Older saves start with defaults.
- **Changing surfaces.** Earth's oceans retreat as water evaporates or escapes. Clouds follow vapour, ice coverage responds to the remaining water, and haze scales with pressure. A stripped Venus reveals the radar map up close. Shorelines, clouds and atmospheric thickness are visual approximations. The model uses global averages and does not predict local weather. In darkness the view lifts the brightness of ice so you can follow it. For impacts, the model puts 12% of the kinetic energy lost in the collision into bulk heat, assuming 1,000 J/(kg K) and capping this heating at 3,500 K. These are illustrative choices. The hot patch rotates with the surface and cools with simulated time. The largest rocky basin keeps a rim as the ejecta blanket fades. Liquid water accelerates weathering. Marks in gas giant clouds disperse. The timescales are illustrative. For [impact erosion](https://arxiv.org/abs/2002.02977), we mix the merging worlds’ inventories and estimate the fraction of gas and vapour stripped as twice the dissipated specific energy divided by the survivor’s gravitational binding energy per kilogram, capped at 100%. This is a simplified approximation. A grazing pair keeps separate inventories.
- **Lighting.** The two brightest sources at each world cast light and shadows independently. Their colours are approximate. Exposure compresses brightness so distant planets remain visible. A glowing central disk can still light the scene after the Sun disappears. The comet's tail points away from the dominant source.
- **Surfaces.** Maps and elevations come from the missions listed under View, then Credits (and in [credits.ts](src/data/credits.ts)). Where nobody has looked, such as the north of Uranus's moons, the gap is filled in; worlds never seen up close are invented and say so.
- **Saturn's rings** use the density Cassini measured by watching a star flicker through them.
- **Tidal disruption.** The model compares the radial tidal gradient with self-gravity and approximate cohesion, reducing the effect for brief, fast encounters. A moderate encounter sheds 18% of the mass once. A deeper one breaks up the core. These are simplified thresholds. Actual outcomes depend on [internal structure](https://arxiv.org/abs/2007.10996) and [how tightly the material is held together](https://www.nature.com/articles/370120a0).
- **Debris.** Up to 12 extra clumps participate in the gravity calculation. Their masses include unresolved dust. When slots run out, a single aggregate carries the remaining material. Clumps can merge, graze or shatter into smaller aggregates within the same fixed pool. The last 12 dust streams use independent two-body paths reconstructed from their launch conditions. Model view spreads enlarged pieces apart for visibility.
- **New rings.** A [tidally disrupted moon](https://science.nasa.gov/mission/cassini/faq/) can leave one new ring per planet or dwarf planet. The simulation tests whether the orbit at breakup is bound and clears the surface, then estimates a circular orbit with the same specific angular momentum. If that orbit is within four planetary radii, 5% of the outer fragment transfers to the ring. The planet and ring exert gravity as one mass. Later streams mix their angular momenta. Settling debris increases the world's volume and deposits heat. An estimate of the projected shadow reduces heating from each light source. Nearby bodies can [disturb a ring](https://science.nasa.gov/resource/ring-moon-connections/) or eject material. Once enough material spreads [beyond the fluid Roche limit](https://arxiv.org/abs/1301.3808), the model can release one orbiting moonlet per feeding event if a fragment slot is free. Spreading, rates, thresholds, ejection speed, gaps and shadow coverage are illustrative. Fine grain collisions are represented by diffusion.
- **Accretion.** A passing star can shed gas, leave a core or feed the disk completely. The original Sun retains its special approach animation inspired by [simulations of stars meeting stellar-mass black holes](https://arxiv.org/abs/2201.12368). The hole and gas gravitate as one mass. Only the drained fraction grows the horizon. Each new stream mixes with the remaining gas according to its mass and direction. Disk spreading and drainage are approximate. The model uses [5.7% radiative efficiency](https://andrewcumming.github.io/phys645/accretion_notes.html) at low rates and logarithmic growth above the [Eddington luminosity](https://ocw.mit.edu/courses/8-902-astrophysics-ii-fall-2023/mit8_902_f23_lec_full.pdf#page=60). Radiation and jets carry no simulated mass or momentum away.
- **Black hole orbits.** With **Relativistic** gravity, the helm draws a numerical coasting path around the black hole in your reference frame and checks for a horizon crossing. The orbit display reports heights above the physical horizon. Inside [three horizon radii](https://www.damtp.cam.ac.uk/user/tong/gr/grhtml/S1.html) there is no stable circular orbit. For a marginally bound, inward-moving test particle the capture threshold is a specific angular momentum of twice the horizon radius times the speed of light. Very close to that threshold a small change in position, speed or numerical step can change the outcome. The flight loop spends up to 16 steps per frame resolving a pass. Slow down for small holes. Predicted contact times assume no thrust and ignore other bodies.
- **Near a black hole.** [Light bending, colour shifts and jets](https://science.nasa.gov/universe/black-holes/anatomy/) are visual approximations. Rapid, rotating inflow stands in for jet formation. There is no magnetic field or relativistic fluid calculation. The desktop bends the picture around the largest visible hole while preserving foreground surfaces. Other holes and headset views use a shaded ring. The model enlarges the shadow and compresses the disk for visibility.

Some things are tuned for looks. Outside experiments the light is equally bright everywhere. Thin rings are easier to see than in life, and clouds move in real seconds. When time runs fast, quick moons and spins lag behind so that they do not flicker. In the model, spacecraft are led around the enlarged planets rather than through them. They coast once JPL's predictions end, in 2029 for New Horizons and between 2048 and 2059 for the others.

## How it is built

TypeScript, three.js and plain DOM.

- `src/sim` knows where things are, in kilometres. It does not know it is being drawn.
- `src/view` draws that. `scale.ts` turns true distances into drawn ones, `lighting.ts` works in true ones, `headset.ts` stands in for the camera in VR, `paint.ts` turns light into colours, and `stage.ts` ties it together.
- `src/app.ts` decides where you go, what time does and how to start or leave an experiment. `src/ui` is the interface on top.
- `src/data` holds the catalogue: bodies, looks, notes, moments.
- `bun test/century.ts` runs the **Long orbits** solver from 2027 for a century, recording energy and angular momentum every six months. The one-planet control compares Mercury with a Kepler orbit from the same initial conditions. The other runs measure conservation and wall time with two to eight planets. The check excludes rendering and worker overhead.
- `tools` rebuilds the maps, orbits and catalogues. `tools/sources.tsv` lists the original files. Run `uv run tools/elevation.py` with those raw elevation files in the asset cache to rebuild the flight terrain.

## Licence

The code is under the [MIT licence](LICENSE). The maps, models and catalogues in `public` and `src/data`, and the typeface, were made by others and keep their own terms. Most come from NASA and its partners. The app names them all under View, then Credits. Some may not be used commercially without asking their owners, among them the Milky Way and several of Saturn's moons. [licences.txt](public/licences.txt) has the terms, [credits.ts](src/data/credits.ts) the credits, and [sources.tsv](tools/sources.tsv) the original files.
