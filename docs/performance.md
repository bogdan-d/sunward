# Flight performance audit

Phase 12A compares the same local build settings and camera poses with revision `5711e48`. These measurements use Chromium on a desktop GPU. The headset columns use IWER with two 1680 × 1760 eyes at fixed resolution. A headset recording is still needed for frame pacing, thermals and battery use.

## Starting Sunward

| Cold overview | Before | 12A | 12D |
| --- | ---: | ---: | ---: |
| Ready flag | 1,811 ms | 727 ms | 769 ms |
| First frame estimate | 1,977 ms | 785 ms | 829 ms |
| Compressed page JavaScript | 411 kB | 342 kB | 343 kB |
| Live JavaScript heap | 10.25 MB | 9.66 MB | 9.66 MB |
| Backing storage | 22.42 MB | 6.96 MB | 6.96 MB |

Medians of five fresh browser launches against `bun run preview` at 1280 × 800. The first frame estimate uses the second animation callback after `data-ready`. JavaScript bytes come from the page’s resource timing entries. Memory comes from Chrome’s `Runtime.getHeapUsage` after garbage collection 4.5 seconds later. Worker downloads, graphics memory and the cost of a physical display are outside these numbers.

Flight and headset controls load on entry. The opening shot waits for visible materials only. On browsers with parallel shader compilation, close-up materials warm up after the first frames. Check a first visit to Earth, the Moon, Mars and Phobos for stalls as maps and measured shapes arrive. On this run no frame in those transitions took 70 ms or longer.

## Continuous work

| Triangles per frame | Before | 12A | Draw calls in both |
| --- | ---: | ---: | ---: |
| Desktop overview | 51,632 | 27,312 | 65 |
| Desktop bridge | 32,562 | 23,468 | 31 |
| Stereo overview | 137,688 | 78,744 | 132 |
| Stereo bridge | 116,200 | 73,692 | 38 |

Use the development build with the overview paused at 9856.5 days since J2000, then enter Asteria from that overview and look straight ahead. Read `app.stage.renderer.info.render` after each camera settles. Both versions submit 85,229 points per eye, including the star catalogue and asteroid belt. Turning or leaning past the chair restores the aft geometry. The savings depend on where you look.

Rechecking the same view after 12D gives 23,948 triangles in 31 draws on desktop and 74,992 triangles in 44 draws in stereo. The physical console costs three draws per eye for its housing, screen and instanced switch caps. The moving vanes, warning lights and interior finishes reuse the cabin draw. These counts exclude optional lessons and open menus.

Starting **First flight** in the forward stereo view brings the total to 75,716 triangles in 48 draws. The instruction panel and the ring around the joystick each cost one draw per eye. Ending the lesson removes both from the draw list.

| CPU time per step | Before | 12A |
| --- | ---: | ---: |
| Paused overview | 38 µs | 1 µs |
| Running overview at 1× | 34 µs | 38 µs |
| Earth orbit at 1× | 89 µs | 74 µs |
| Earth orbit at 100× | 79 µs | 63 µs |

For CPU timing, pause automatic frames with `manual(true)`. Measure `app.advance(1 / 72)` in the overview and `app.ship.step(1 / 72)` in flight. Discard two warm-up batches and use the median of eleven batches of 140 steps. Resume with `manual(false)`. Small differences vary between runs. The paused shortcut applies only after visual lag has settled and never skips experiment updates. Flight still integrates all traffic and checks each swept path for collisions.

## Collision replay in stereo

For a repeatable breakup, pause at 9856.5 days since J2000. In the Quest 3 simulator with the Oculus Browser rendering profile, open **Experiment → Custom object → Plan impact**. Select Earth, **Head-on**, then **Double speed** once and **Launch → Find impact**. Inspect `app.stage.renderer.info` with the menu open at replay time 5 seconds.

The side view submitted 57,916 triangles in 48 draws for both eyes. **Near the Moon** submitted 66,876 triangles in 50 draws, including the foreground moon. Using the full globe geometry for all eight fragments had cost 110,396 triangles in that view. After each of three replays, returning to the experiment left 68 uploaded geometries and 59 textures in this run. Texture counts depend on the maps already loaded. These measurements cover scene complexity and resource reuse. Check frame pacing on a physical headset.

## Weather flights

With the same paused date and Quest 3 profile, enter Asteria from the overview. Open **Systems → Weather flights** on the wrist, select each route and measure after the jump with the menu closed. The storm measurements below are between lightning flashes.

| Forward cockpit view, both eyes | Draws | Triangles | Points |
| --- | ---: | ---: | ---: |
| Earth reentry at 61 km | 48 | 108,148 | 170,458 |
| Thunderheads | 38 | 121,400 | 0 |
| Ocean skim | 36 | 104,600 | 0 |
| Dust devils | 44 | 116,512 | 0 |
| Methane rain | 46 | 122,320 | 0 |
| Clouds of Venus | 54 | 92,700 | 170,458 |
| Great Red Spot | 42 | 184,720 | 170,458 |

An opaque daytime sky skips the star and asteroid catalogues, comet tails and distant markers. They return at altitude or at dusk. On the headset the cloud deck samples three depths per ray and the near rain field uses 4,200 instanced drops. Counts depend on viewing direction and terrain. Measure fill cost, resolution and frame pacing on a headset, especially over Jupiter and while flying through the cloud layer.

## Wormhole crossing

With the same stereo setup, choose **Systems → Wormholes → Earth to Saturn**. Keep the menu closed. These counts cover both eyes, starting after the jump to the entrance.

| Forward cockpit view | Draws | Triangles | Points |
| --- | ---: | ---: | ---: |
| Approach at 2.4 s | 32 | 46,624 | 170,460 |
| Tunnel at 8.5 s | 18 | 17,768 | 0 |
| Emerging at 12.1 s | 40 | 35,072 | 170,460 |
| Saturn orbit | 50 | 38,672 | 170,460 |

Each eye sees the opposite planet through a shell that reuses the loaded maps. The headset draws one layer of filaments. When the shell is opaque, the renderer skips the local sky, distant planets and asteroid belts. Full-screen shading still costs GPU time. Check frame pacing on a physical headset at the rim and when the destination reappears.

## Nightforge

These figures use the Quest 3 profile at fixed full resolution, both eyes, paused at each stage. GPU time is from a desktop GPU, so compare the columns with each other rather than with a headset’s 13.9 ms. **Without** hides the station, beam and debris in the same frame, measured back to back because the GPU clock drifts between scenes.

| Destroying Earth, forward cockpit view | Draws | Triangles | GPU | Without |
| --- | ---: | ---: | ---: | ---: |
| Earth orbit, for comparison | 44 | 74,992 | 1.33 ms | 1.33 ms |
| Station on post | 48 | 66,648 | 1.21 ms | 1.15 ms |
| Core heating | 54 | 76,996 | 1.97 ms | 1.86 ms |
| Breakup at 2.5 s | 52 | 55,600 | 1.99 ms | 1.68 ms |
| Debris at 6 s | 52 | 55,600 | 2.13 ms | 1.64 ms |
| Debris at 30 s | 48 | 51,436 | 1.79 ms | 1.64 ms |

The heaviest view found is the chase camera 2.2 radii from the breakup, at 1.75 ms against 1.63 ms for the Great Red Spot flight in the same run. The fire thins out as you fly into it, so it never fills both eyes.

The headset marches five steps through the fire instead of 18 and uses 96 pieces instead of 170. A worker cuts the crust. The gravity solver starts at the meltdown, not at the breakup, which keeps the longest flight step at the breakup near 2.6 ms on the desktop. Check frame pacing on a physical headset during the breakup and while flying through the debris.

## Weapons

Measured like Nightforge above: Quest 3 profile, fixed full resolution, both eyes, a squadron of three Shrikes over Earth. **Without** hides the opponents, shots and explosions in the same frame.

| View | Draws | GPU | Without |
| --- | ---: | ---: | ---: |
| Squadron on station, chase | 48 | 0.85 ms | 0.83 ms |
| Laser, chase | 48 | 0.86 ms | 0.83 ms |
| Railgun, chase | 52 | 0.85 ms | 0.84 ms |
| Missiles, chase | 46 | 0.89 ms | 0.83 ms |
| Missiles, cockpit | 56 | 1.31 ms | 1.24 ms |
| Three ships breaking up 1.4 km ahead | 52 | 1.71 ms | 1.51 ms |

Every beam, trail, spark and fireball is one instanced draw of up to 640 quads. A wreck reuses the ship’s own mesh, and the vertex shader moves each part, so a breakup needs no extra geometry on the processor. The shaders are compiled when a weapon is armed.

## The Climb

Measured like Nightforge above. **Without** hides the swarm and the collectors in the same frame. Of the flight views, only the one beside the ring takes longer than plain Earth orbit.

| View, both eyes | Draws | Triangles | GPU | Without |
| --- | ---: | ---: | ---: | ---: |
| First rings, 2062 | 130 | 134,232 | 1.44 ms | 1.30 ms |
| Half captured, 2086 | 122 | 131,988 | 1.52 ms | 1.32 ms |
| Closed, 2088 | 118 | 131,888 | 1.56 ms | 1.24 ms |
| Flying among the collectors | 32 | 156,188 | 1.17 ms | 0.61 ms |
| Earth by night, 2047 | 112 | 138,396 | 1.48 ms | 1.43 ms |
| The Moon, 2047 | 108 | 117,500 | 1.33 ms | 1.27 ms |
| Mercury, 2085 | 84 | 133,732 | 1.20 ms | 1.12 ms |
| Infrared, 2086 | 124 | 132,948 | 1.25 ms | 1.24 ms |
| Flying beside the ring, 2048 | 54 | 370,568 | 1.66 ms | 1.38 ms |

The galactic age was measured in the same way against the galactic collision, which it resembles.

| View, both eyes | Draws | Points | GPU |
| --- | ---: | ---: | ---: |
| Galactic collision, for comparison | 28 | 147,440 | 1.19 ms |
| Overview | 28 | 147,360 | 1.29 ms |
| From home | 28 | 147,360 | 1.31 ms |
| The centre | 28 | 147,360 | 1.33 ms |
| Infrared | 28 | 147,360 | 1.38 ms |
