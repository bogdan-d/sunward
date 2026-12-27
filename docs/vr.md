# VR on a Meta Quest 3

What it takes to run this app in VR. Researched in December 2026. The first of the steps below is built; how to use it is in the [README](../README.md#in-a-headset).

## In short

**Best way: give this app a VR mode with WebXR**, the web standard for headsets. The browser built into the Quest supports it. You open the same page in the headset, press "Enter VR", and the planets hang in front of you. The code, shaders, maps and orbits all stay.

Two things make it more than a switch:

- **Speed.** As it is, the picture is several times too heavy for the headset. The cuts I measured make it about 2.5 to 6 times lighter, which brings it within reach.
- **Interface.** A headset shows only the 3D picture, not the page's HTML. VR needs its own controls and a small panel.

If the headset proves too slow, the PC could draw the same VR mode at full quality and stream it over. That route is brand new on Linux.

## What I tried

Before building anything, I used a throwaway copy of the app, Meta's headset emulator ([IWER](https://github.com/meta-quest/immersive-web-emulation-runtime) 2.10) and this PC's graphics chip, a Radeon 8060S. None of this ran on a real headset.

### What breaks

Unchanged, the app does not work in VR. With a few dozen lines of corrections, the whole scene appeared correctly in both eyes.

| What goes wrong | Why | Fix |
| --- | --- | --- |
| VR refuses to start | The canvas is made with `depth: false`. On browsers with WebXR layers, such as Quest's, three.js r188 [then throws an error](https://github.com/mrdoob/three.js/blob/r188/src/renderers/webxr/WebXRManager.js). | Make it with `depth: true` |
| Each eye sees both pictures, squeezed together | The glow and finishing passes are drawn once per eye | Draw them outside VR mode, into the headset's own buffer, [as three.js does for reflections](https://github.com/mrdoob/three.js/blob/r188/examples/jsm/objects/Water.js) |
| Far things cover near ones | three.js stopped converting the headset's projection for `reversedDepthBuffer` [in r179](https://github.com/mrdoob/three.js/pull/31410). [Someone else has hit this too](https://discourse.threejs.org/t/90689). | Convert it ourselves, every frame. Ordinary depth would be good enough in VR too, but switching to it makes three.js compile the shaders again while someone is wearing the headset. |
| You stand inside Saturn | One scene unit becomes one metre, and the headset now moves the camera | Place the person in the scene, and scale the positions of their two eyes. Scaling the camera instead made comets glow far too large. |
| Air, rings and corona would not match between the eyes | They are worked out for one eye position per frame | Work them out for each eye |

### How heavy it is

Milliseconds of GPU time on this PC for **one** eye, at the [1680 × 1760 pixels](https://developers.meta.com/vr/llmstxt/documentation/native/android/os-render-scale.md) a Quest 3 uses by default:

| View | As it is | Without the glow passes | Also with cheaper air and noise |
| --- | --- | --- | --- |
| Whole system | 1.5 | 0.8 | 0.35 |
| Earth, 60° across | 2.0 | 1.4 | 0.7 |
| Earth, 100° across | 4.5 | 3.8 | 1.5 |
| Jupiter, 60° | 1.8 | 1.2 | 0.7 |
| Titan, 60° | 2.0 | 1.4 | 0.8 |
| Sun, 60° | 4.0 | 3.4 | 0.6 |

The headset draws two eyes, and on paper its GPU is 8 to 16 times slower than this one ([1.8](https://github.com/azhirnov/cpu-gpu-arch/blob/main/gpu/Adreno-700.md) against 14.8 to 29.7 trillion operations a second). At the kind end of that range, the first column becomes 24 to 72 ms per frame and the last 6 to 24 ms. At 72 frames per second there are [13.9 ms](https://developers.meta.com/vr/llmstxt/documentation/unity/po-perf-opt-mobile.md). So the slimmed-down picture is within reach, and a lower resolution, at the edges of the view and in the heaviest scenes, has to make up the rest. This is an estimate. I found no published timing for anything like these shaders on a Quest 3.

"Cheaper air and noise" means 8 steps through the atmosphere instead of 16 to 22, and noise read from a small texture instead of computed for every pixel. Side by side I could hardly see the difference, and it would make the normal app faster too. Losing the glow will show, mainly around the Sun, where a simple painted one can stand in.

Also worth knowing:

- The opening view draws about 640,000 triangles per eye and close-ups up to 1.1 million, mostly because every world with air gets a 65,000-triangle shell even when it is a few pixels wide. Meta advises [1.3 to 1.8 million per frame](https://developers.meta.com/vr/llmstxt/documentation/unity/unity-perf.md).
- The JavaScript takes 0.5 ms per frame here, which is no worry. Moving the scale slider (3 ms) and the gravity sandbox (1.3 ms) may stutter on the headset.
- One 8192 × 4096 map takes 171 MB of graphics memory. In VR the maps should stop at 4096 × 2048, a quarter of that. The app already did this on phones, but that check [misses the headset](https://github.com/bitmovin/bitmovin-player-web-samples/pull/96) while you hold the controllers, so a Quest is now recognised by name. Shrinking the maps froze the picture for up to 0.75 s at the headset's speed, and unpacking all four of Earth's at once took 512 MB, which is why a worker loads them now, one at a time.

## What to build, in order

1. **See it (built).** An "Enter VR" button, the corrections above, simple controls, and a sign that shows the frame rate and the resolution it manages. It asks for 72 frames per second, since the headset [starts at 90](https://github.com/google/xrblocks/pull/714), and lowers the resolution when frames run late. Trying it on the headset gives the one number nobody can look up: how fast it really runs.
2. **Slim it.** Draw straight into the headset's buffer, because by default the Quest only [saves work at the edges of the view](https://developers.meta.com/vr/llmstxt/documentation/web/webxr-ffr.md) there. Apply the cuts measured above.
3. **Use it.** Grab a world to turn it, point at one to go there, and a small panel for worlds, moments and time.
4. **Extras.** Any of the alternatives below that appeal.

### How it should feel

- **A model that stays put.** The world in focus floats about half a metre wide and a metre or so away. You walk around it, grab it to turn it, and pull with both hands to scale it, much like [Universe Sandbox in VR](https://universesandbox.com/vr/).
- **No flights.** Meta lists [scripted camera movement](https://developers.meta.com/vr/llmstxt/design/locomotion-comfort-usability.md) as a cause of motion sickness, so travel should be a short fade.
- **Hands do the work.** In time, trigger or pinch picks a world, grip grabs, the stick changes the pace of time, and a comet is thrown with a real throw.
- **One small panel**, [about a metre away](https://developers.meta.com/vr/llmstxt/design/display.md), with [large targets](https://developers.meta.com/vr/llmstxt/design/hands-ui-best-practices.md). It has to be drawn for VR. The two ways to show the page's own HTML there are not ready: Quest's browser [does not grant one](https://github.com/playcanvas/engine/pull/10388), and the other [freezes during a VR session](https://github.com/WICG/html-in-canvas/issues/158).

## Getting it onto the headset

WebXR only works [over `https` or on `localhost`](https://www.w3.org/TR/webxr/).

| Way | What it takes | Good for |
| --- | --- | --- |
| **Over your Wi-Fi** | `bun run vr` builds the app and serves it over `https` with a self-made certificate ([`@vitejs/plugin-basic-ssl`](https://github.com/vitejs/vite-plugin-basic-ssl)). Open port 5173 in this PC's firewall (`ufw` is on), and accept the warning in the headset, [as Meta's own guide does](https://developers.meta.com/vr/llmstxt/documentation/iwsdk/guides/02-testing-experience.md) | Trying it. No account, and nothing leaves the house. |
| **From a web host** | Cloudflare, Netlify or Vercel. Each can put the page behind a login. GitHub Pages [needs a paid plan](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) for a private repository, and the page itself would be public. | Using it anywhere, without the PC |
| **Over USB** | Developer mode, then [`adb reverse`](https://developers.meta.com/vr/llmstxt/documentation/web/browser-remote-debugging.md) | Measuring and debugging on the headset |

**Developer mode needs your personal details.** Meta wants [a verified developer account](https://developers.meta.com/vr/llmstxt/documentation/native/android/mobile-device-setup.md) and membership of a developer organisation. Its pages disagree on how to verify: phone number or payment card, or [also an authenticator app](https://developers.meta.com/vr/llmstxt/policy/developer-verification.md). Using VR mode does not need any of this. Exact GPU timings do, because the headset's browser [does not let a page measure them](https://github.com/VisIVOLab/VisIVOVisualAnalytics/issues/295). The sign in step 1 should be enough to do without.

## Alternatives

| Way | What you get | Catch | Worth it? |
| --- | --- | --- | --- |
| **The PC draws, the headset shows** | The same VR mode at full quality | Very new and unproven, see below. The PC must be on. | Yes, as a second way to run step 1 |
| **A 3D window** | The page stays a window in the headset with all its HTML, but the picture has [real depth that follows your head](https://github.com/immersive-web/webxr/issues/1455) | Experimental: needs `chrome://flags/#webxr-experiments` switched on in the headset, and the standard is still being written | Yes, as a small extra. It suits this app. |
| **A flat window** | The app as it is today | No depth | Works now |
| **Mixed reality** | The solar system floating in your living room | Showing the room [limits the headset's GPU](https://developers.meta.com/vr/llmstxt/documentation/native/android/os-cpu-gpu-levels.md) further | Later, once VR is fast enough |
| **An installed app** (PWA) | An icon that [starts straight in VR](https://developers.meta.com/vr/llmstxt/documentation/web/pwa-webxr.md) | Same engine, same speed. Needs a web host, and developer mode to install it. | Not for one person |
| **A native wrapper** ([`@iwer/native-metavr`](https://github.com/meta-quest/immersive-web-emulation-runtime/tree/main/packages/native-metavr)) | Meta's tool turns a three.js page into a native app | An early alpha. No HTML at all, trouble with AVIF maps like ours, and developer mode to install it. | Not yet |
| **Meta's Immersive Web SDK**, A-Frame, Babylon.js, React Three Fiber | Ready-made hands, grabbing and panels | They want to own the renderer and the frame loop. Meta recommends its own for all WebXR work, but it is built on [an older fork of three.js](https://raw.githubusercontent.com/facebook/immersive-web-sdk/main/packages/core/package.json). | No, though single packages could help |
| **three.js's newer WebGPU renderer** | Better VR support inside three.js | It [cannot run this app's shaders](https://github.com/mrdoob/three.js/blob/r188/manual/pages/webgpurenderer.html), so all of them would have to be rewritten | No |
| **A native rewrite** (Godot, Unity, Unreal, Meta Spatial SDK) | More control over the hardware | Throws away most of this app for little speed: in [Meta's own comparison](https://github.com/meta-quest/immersive-web-emulation-runtime/blob/main/packages/native/docs/spec/15-perf-budgets.md) the same scene took 9.9 ms of GPU time as a native app and 10.3 ms in the browser. Meta's [requirements](https://developers.meta.com/vr/llmstxt/essentials/quick-start.md) for Unity and Unreal leave out Linux. | No |

### Letting the PC draw

This became possible on Linux only this autumn, when Chromium 157 [gained VR support there](https://github.com/chromium/chromium/commit/71d17e1). It is still off by default: start Chromium with `--enable-features=OpenXR`. The similar-looking entry in `chrome://flags` is not enough on Linux.

A second program carries the picture to the headset. Both have their app in the Meta store and need no developer mode:

- **SteamVR with Steam Link** is better proven. [Valve has tested WebXR through it](https://github.com/flathub/org.chromium.Chromium/pull/637), and Steam is already on this PC. It has open bugs on [AMD graphics](https://github.com/ValveSoftware/SteamVR-for-Linux/issues/1083) and with [Quest 3](https://github.com/ValveSoftware/SteamVR-for-Linux/issues/1085).
- **[WiVRn](https://github.com/WiVRn/WiVRn)** is free, lighter and made for Linux (`wivrn-dashboard` in the AUR). Chromium [added support for it](https://github.com/utzcoz/chromium-webxr-linux) in version 159 of 17 December 2026, but I found nobody who reports using the two together.

Both eyes of the full picture took 3 to 9 ms here, and 90 frames per second allow 11. Streaming adds work for the same chip, so it should fit, but not by much.

## Also worth trying

- **The app, flat:** run `bun dev --host`, allow port 5173 in the firewall, and open `http://<this PC's address>:5173` in the headset's browser. This already shows whether the maps load and roughly how fast the headset is.
- **The 3D window idea:** switch on the flag above in the headset's browser and open the standards group's [sample page](https://immersive-web.github.io/webxr-samples/inline-stereo.html).

## What only the headset can tell

- How fast it really runs, and so how much has to be cut.
- Whether its memory copes with the maps.
- How it feels: size, distance, comfort.
