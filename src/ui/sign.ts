import type { App } from '../app.ts'
import { guide as eventGuide } from './event.ts'
import { plot } from './burn.ts'
import { massLabel, relativeVelocity } from '../sim/experiment.ts'
import { distance, number } from './dom.ts'
import { readings, acceleration } from '../sim/observe.ts'
import { starTemperature } from '../sim/thermal.ts'
import { LANCE } from '../sim/weapons.ts'
import { terrain } from '../view/terrain.ts'
import { aftermath } from '../sim/aftermath.ts'
import { diskReadings } from './disk.ts'
import { blastReadings, stellarReadings } from './stellar.ts'
import { noteFor } from '../data/notes.ts'
import { Board, EMBER, INK, sidePanel, SOFT } from './board.ts'
import { orbitMonitor } from './timeline.ts'
import { flightControls } from './flight-controls.ts'

const MARGIN = 40

/** What someone with a headset can read beside the world in view, as in a museum: what it is, or, before the whole system, what their hands do. */
export function sign(app: App) {
  const { headset, renderer } = app.stage
  const board = new Board(renderer, 800, 900, 0.4)
  const forward = sidePanel(board, -0.91)
  headset.seat.home.add(board.mesh)
  let metrics: string[] = [], measured = -Infinity, last = app.focus
  let compared = -Infinity, comparisonKey = ''
  const monitor = orbitMonitor()
  let cue: Board | undefined

  return {
    tick(news: string, menu: boolean) {
      const guide = app.ship && app.stage.vessel?.guide
      if (cue) cue.mesh.visible = false
      if (guide?.text && !menu) {
        if (!cue) {
          cue = new Board(renderer, 1280, 152, 0.95)
          cue.mesh.position.set(0, 0.435, -1.02)
          cue.mesh.rotation.x = 0.4
          headset.seat.home.add(cue.mesh)
        }
        const strip = cue
        strip.mesh.visible = true
        strip.write(guide.heading + guide.text, c => {
          c.fillStyle = '#071320'
          c.fillRect(0, 0, strip.width, strip.height)
          strip.line(guide.heading, 32, 43, 38, '#8ee9ff', 900)
          strip.line(guide.text, 32, 103, 47, INK, 1216)
          for (let i = 0; i < guide.total; i++) {
            c.fillStyle = i < guide.index ? '#8ee9ff' : i === guide.index ? EMBER : '#375769'
            c.fillRect(1240 - 57 * (guide.total - i), 33, 48, 12)
          }
        })
      }
      board.mesh.visible = !app.ship || menu
      if (!board.mesh.visible) return
      const plan = app.ship?.planning
      forward(!!plan)
      if (plan) return board.write('burn ' + plan.host.body.id + plan.revision, c => plot(c, plan))
      const current = app.world.get(app.focus).body
      const sticks = [...renderer.xr.getSession()!.inputSources].some((s) => !s.hand)
      const { moment, aiming } = app, note = noteFor(app.focus, app.world)
      const event = eventGuide(app)
      const site = app.ship?.planner, atlas = app.ship?.atlas, golf = app.ship?.golf
      const visitor = app.ship?.interior
      const name = golf ? 'Gravity golf' : atlas ? 'Star map' : site ? 'Surface survey' : visitor ? visitor.eva ? 'Spacewalk' : 'Aboard Asteria' : app.ship?.walker ? 'Surface controls' : app.ship ? 'Flight controls' : app.encounter?.local.helm ? 'Asteria · Survey' : app.roaming ? 'Free roam' : aiming ? app.draft!.name : event?.title ?? moment?.title ?? (app.wide ? 'The solar system' : current.name)
      let text: string[] = []
      if (golf) text = [
        sticks ? 'Hold the trigger, pull back like a slingshot and let go. The further you pull, the harder the shot.' : 'Pinch, pull back like a slingshot and let go. The further you pull, the harder the shot.',
        ...(sticks ? ['The right stick aims finely, and a short press of the trigger then shoots. Hold the grip to turn the table.'] : []),
        'Every world pulls on the probe. The blue dots show the start of its path. Bring it into the green ring.',
        'Flight is on hold until you close the game.',
      ]
      else if (atlas) text = [
        sticks ? 'Every point is a real star. Point at one and pull the trigger. Pull it again to bring the star to the middle.' : 'Every point is a real star. Pinch one, and pinch it again to bring it to the middle.',
        sticks ? 'The right stick or the grip turns the map, and the left stick zooms.' : 'Pinch and drag to turn the map. Zoom from the panel on the left.',
        'The disc lies in the plane of the Milky Way. Each ring is a round number of light years from the middle.',
        'Flight is on hold until you close the map or jump.',
      ]
      else if (site) text = [
        sticks ? 'Use the trigger to select a point. Hold the grip over the globe or use the right stick to turn it.' : 'Touch the globe or pinch to select a point. Pinch and drag to turn it.',
        'Land here flies to the pin. Guide me leaves you in control. An amber diamond warns of an unsuitable site.',
        'Landing needs dry ground and a slope of 12° or less. Find level ground searches within 25 km.',
        'Flight is on hold until you close the survey.',
      ]
      else if (app.ship?.walker?.map) text = [
        'The map faces north. The white arrow shows your heading. Your ship is marked in cyan.',
        'Use the trigger or pinch to survey a point. Choose Save waypoint to follow the amber arrow.',
        'Plant beacon places a signal mast one step ahead. Markers stay on this world during this flight.',
        sticks ? 'Close the map or press B or Y to continue.' : 'Pinch Close map to continue.',
      ]
      else if (app.ship?.docking?.manual) text = [
        'Use the thrust stick for approach and sideways movement. Tilt the steering stick up or down for height.',
        'Move toward the amber ring on the left scope. It turns green when centred.',
        'Let go to match velocity. Approach slowly for automatic capture. Abort docking returns to free flight.',
      ]
      else if (visitor?.station.aboard && !sticks) text = [
        'Use controllers to move through the station.',
        'Pinch empty space to open the menu. Choose Return to ship to get back to the airlock.',
      ]
      else if (visitor?.station.aboard) text = [
        'Move with the left stick and turn with the right. Hold right grip to move faster.',
        visitor.station.floating ? 'Use the right stick to rise or descend and the left grip to brake.' : 'The transfer lift leads back to the docks.',
        'Move close to crew or step into the lift. Open the wrist menu with A or X to interact.',
      ]
      else if (visitor?.tools.active && visitor.suit.distance < 10) text = [
        'Turn to face the hatch. The rack is on the right, the service panel on the left.',
        sticks ? 'Point and trigger to take a tool. Aim it at the panel and trigger to work. Squeeze to carry a tool only while held.' :
          'Pinch a tool, then point it at the panel and pinch to work.',
        'Stow a tool to change it. Use the wrist menu for the same actions.',
      ]
      else if (visitor?.eva) text = sticks ? [
        'A or X closes the menu. Fly and strafe with the left stick. Turn, rise and descend with the right.',
        'Click and hold the right stick, then tilt to pitch or roll. Click the left stick for light.',
        visitor.ship.ice?.tracking ? 'Approach the pulse. Point and trigger within 3 m to inspect. A or X opens the actions.' :
        visitor.ship.visitor.locked ? 'Approach the surface. Set an anchor and take a sample from the wrist menu. Left grip brakes.' :
        visitor.boarding ? 'Grip a rail to stop. Point and trigger to inspect equipment. A or X opens the actions and Guide.' :
          'Grip a rail to pull. Away from rails, right grip boosts and left grip brakes. Mag boots attach to plating.',
        'Reel in or pay out the tether from the menu. B or Y guides you back to the hatch.',
      ] : [
        'Use controllers for free flight. Pinch empty space to show or hide the menu.',
        'Select Return to hatch to fly back. Wait for the chamber to refill.',
      ]
      else if (visitor) text = [
        sticks ? 'Use the left stick to walk and the right to turn. Hold the right grip to walk faster.' : 'Use controllers to walk. Pinch empty space to show or hide the menu.',
        visitor.station.linked ? 'Cycle out connects to the station. Walk through the pressurized link. Cycle in on return.' :
        visitor.location === 'Airlock' ? 'Cycle out to vent the chamber. Walk through the open hatch or choose Cycle in to stay aboard.' :
          'Take the aft lift to the airlock for a spacewalk. Asteria keeps flying while you explore.',
        ...(sticks ? [visitor.seatBlocked ? 'A or X toggles the menu. Seal the airlock before taking the helm.' : 'Press B or Y to return to the helm. A or X opens the menu.'] : []),
      ]
      else if (app.ship?.driving) text = [
        sticks ? 'Use the left stick to drive, reverse and steer. Squeeze the left grip to brake and the right for high speed.' : 'Use controllers to drive Lynx.',
        'In Grab wheel mode, squeeze near the rim and turn it. The left stick still drives. Left trigger brakes.',
        'Click the left stick for lights, the right for chase view. Level horizon keeps the view steady on slopes.',
        'A or X toggles the menu. Stop and press B or Y to step outside.',
      ]
      else if (app.ship?.walker?.lake) text = [
        sticks ? 'Use the left stick to drive into the lake. Turn with the right. Right trigger samples the air or lake.' : 'Use controllers to drive and the wrist menu to sample, dive or surface.',
        'Click the right stick to dive or surface. Tilt it up or down for depth. B or Y recalls the sub or boards Asteria.',
      ]
      else if (app.ship?.walker?.dive) text = [
        sticks ? 'Use the left stick to move, the right to turn and the trigger to interact.' : 'Use controllers to move. Pinch empty space to open the menu.',
        sticks ? 'In the sub, tilt the right stick up or down for depth. Click for the second action.' : 'Use the wrist menu for ballast and sonar.',
        sticks ? 'B or Y recalls the sub without its recording. On the ice it boards the ship.' : 'Use Recall sub or Board ship to leave.',
      ]
      else if (app.ship?.walker?.polar) text = sticks ? [
        'Walk with the left stick and turn with the right. Follow the marked survey arcs and set each geophone with the right trigger.',
        'Click the right stick for the second action. Click the left for light. B or Y to return.',
      ] : ['Use controllers to move. Pinch empty space to use the wrist menu for the instruments, light and return.']
      else if (app.ship?.walker?.scout) text = [
        sticks ? 'Fly with the left stick. Turn and change altitude with the right.' : 'Use controllers to fly. Pinch empty space to open the menu.',
        sticks ? 'Right trigger scans the cyan ring. B or Y recalls the drone.' : 'Use Scan ground and Recall drone in the wrist menu.',
      ]
      else if (app.ship?.walker?.rift?.drone) text = [
        'Left stick to fly. Right stick to turn and change altitude. Scan amber relays with the right trigger.',
        'B or Y recalls the scout. Launch again at the cave to resume.',
      ]
      else if (app.ship?.walker?.gallery) text = [
        sticks ? 'Use the left stick to walk and the right to turn. Click the left stick for light.' : 'Use controllers to move. Pinch empty space to open the menu.',
        sticks ? 'Approach amber lights. Use the right trigger to inspect.' : 'Choose the inspection in the wrist menu near amber lights.',
        sticks ? 'Press B or Y to return outside.' : 'Choose Return outside in the wrist menu.',
      ]
      else if (app.ship?.walker) text = [
        sticks ? 'Walk with the left stick. Turn with the right. Hold the right grip to run.' : 'Pinch empty space to show or hide the menu. Use controllers to move.',
        sticks ? 'Click the left stick for the flashlight and the right to jump.' : 'Select Flashlight and look where you want the light to fall.',
        sticks ? 'Right trigger to inspect or use binoculars. Open Field kit for science tools.' : 'Inspect sites and use Field kit in the wrist menu.',
        sticks ? 'In binoculars, tilt the right stick up or down to zoom.' : 'In binoculars, pinch left to zoom and right to exit.',
        sticks ? 'A or X toggles the menu. B or Y returns to the bridge.' : 'Choose Board ship to return to the bridge.',
      ]
      else if (app.ship?.weapons.selected === LANCE) text = [
        (sticks ? 'Right trigger fires the ship lance at ' : 'Pinch empty space with your right hand to fire the ship lance at ') + app.ship.target.body.name + '. ' + (sticks ? 'Pull it again to stop.' : 'Pinch again to stop.'),
        'It needs a clear line of sight and 18 seconds of steady burning. ' + (sticks ? 'Click the movement stick for the next target.' : 'Choose another target in Ops → Combat → Nightforge.'),
        sticks ? 'B switches weapons. X opens the menu.' : 'Pinch with your left hand to show or hide the menu.',
      ]
      else if (app.ship?.weapons.selected) text = [
        app.ship.chase ? sticks ? 'X opens the menu. Hold the left trigger to fly where you point. Right trigger fires along the bow. B switches weapons.'
          : 'Pinch and hold with your left hand to fly where you point. Pinch empty space with your right hand to fire.'
          : sticks ? 'X opens the menu. Right trigger fires along the bow. B switches weapons. Hold A to rise and left trigger to descend.'
          : 'Pinch empty space with your right hand to fire. Pinch with your left to show or hide the menu.',
        'Use Ops → Combat to lock a target or safe weapons. Green brackets guide missiles. Aim the railgun at the cyan diamond. Point the laser at a rocket to shoot it down.',
        ...(sticks ? ['In training, click the movement stick for the next target.' + (app.ship.manualArcade ? ' Click the steering stick to face it.' : '')] : []),
        ...(app.ship.manualArcade ? ['Tracking assist follows near the bow. Steer to take over.'] : []),
        'Pink diamonds are enemy shots. Strafe until the amber countdown clears. A red arc marks a hit.',
      ]
      else if (guide?.lesson) text = [
        guide.heading, guide.text, 'Hide the menu to use the cockpit controls. Choose Seat to skip a step, end a lesson or start a new one.',
      ]
      else if (app.ship?.chase && !app.ship.inspecting) text = [
        sticks ? 'Hold a trigger and point where you want to fly. Let go to ' + (app.ship.manualArcade ? 'stop.' : 'coast.') + ' Press lightly to fly slowly.'
          : 'Pinch and hold, then point where you want to fly. Let go to ' + (app.ship.manualArcade ? 'stop.' : 'coast.'),
        ...(sticks ? [
          app.stage.vessel!.inputs.settings.swapSticks ? 'Or move with the right stick and turn with the left.' : 'Or move with the left stick and turn with the right.',
          'Right grip boosts. Left grip brakes. A or X shows or hides this menu.',
          'Y switches between chase and cockpit view. B exits the ship.',
        ] : ['A quick pinch in empty space shows or hides this menu.', 'Choose Cockpit view in Flight to sit on the bridge.']),
        'To travel far, pick a target in the menu and choose Jump to target.',
      ]
      else if (app.ship && (!sticks || app.ship.controls && app.ship.chartClose)) text = [
        'Pinch or hold a trigger on the throttle or joystick, then move your hand. Release to ' + (app.ship.manualArcade ? 'slow down.' : 'coast.'),
        'Choose Chart on the right armrest to bring the planets closer. Touch or point to a planet to target it.',
        'Menu on the armrest opens or hides these panels. With bare hands, pinch empty space to do the same.',
        'Use Seat for flight lessons, turn speed or recentering.',
      ]
      else if (app.ship?.manualArcade && !app.ship.inspecting) text = [
        'Hide the menu with A or X to fly. In Ops → Combat, practise on drones or Shrikes, jump into an asteroid ambush or try survival.',
        app.stage.vessel!.inputs.settings.swapSticks ? 'Right stick moves. Left steers.' : 'Left stick moves. Right steers.',
        'Click the steering stick to face the target. Right trigger to rise, left to descend.',
        'Right grip boosts. Release to slow down or squeeze the left grip to stop.',
        'Y switches to chase view. Helm adjusts speed and levels the horizon. Seat has snap turns and comfort settings. B exits.',
      ]
      else if (app.ship) text = [
        app.ship.inspecting ? 'Use the steering stick to orbit and the thrust stick to zoom. Select Inspect hull again to fly.' : 'Use controllers for manual flight. Look freely around the bridge.',
        app.stage.vessel!.inputs.settings.swapSticks ? 'Right stick to thrust and strafe. Left stick to steer. Click and tilt it sideways to roll.' : 'Left stick to thrust and strafe. Right stick to steer. Click and tilt it sideways to roll.',
        app.ship.rockets ? 'Right grip for full thrust. Left grip to brake. Watch your fuel and use Plan burn for transfers.' : 'Right grip to boost. Left grip to brake. Click the thrust stick for warp and tilt to change speed.',
        'A or X hides the menu. With it hidden, left trigger lowers the ship and right raises it.',
        'Hold a trigger on a lever to grab it. Seat has lessons and comfort settings. Y switches the view. B exits the ship.',
      ]
      else if (app.encounter?.local.craft) text = [
        (sticks ? 'Hold a trigger and' : 'Pinch and hold, then') + ' point where you want to fly. Let go to stop.',
        ...(sticks ? [(flightControls().settings.swapSticks ? 'Or move with the right stick and turn with the left.' : 'Or move with the left stick and turn with the right.') + ' Right grip boosts.',
          'A or X shows or hides this menu. Y switches between chase and cockpit view. B exits the ship.']
          : ['A quick pinch in empty space shows or hides this menu. Choose Cockpit view in it to sit on the bridge.']),
        'You slow down near a world. Change flight speed in View.',
      ]
      else if (app.roaming) text = [
        ...(sticks
          ? ['Left stick to fly or strafe. Right stick to turn left or right, rise or descend.',
            'Hold either grip to drag the world. Release while moving to coast. Grip again to stop.',
            'Spread both grips to fly forward. Bring them together to back away.']
          : ['Pinch and pull to turn. Spread both hands apart to fly forward, or bring them together to back away.']),
        'You slow down near a world. Change flight speed in View.',
        app.encounter?.local.helm ? sticks ? 'Y switches to chase view. B exits the ship.' : 'Choose Chase view or Exit ship in the menu.' : app.encounter ? 'B or Y returns to your observation.' : 'Pick a world to follow it again.',
      ]
      else if (aiming && app.tool === 'move') text = ['Point to the destination and press the trigger or pinch to move there. Velocity stays the same.']
      else if (aiming && app.tool === 'push') text = ['Hold the trigger or pinch, then move your hand to add velocity in that direction. Release to apply.']
      else if (aiming) text = [
        sticks ? 'Hold the trigger where you want to start.' : 'Pinch where you want to start.',
        app.canAssist && app.aimAssist ? 'Aim the ray at a world to intercept it. Aim into open space to throw freely.'
          : 'Move the tip of the ray to aim. The farther you move it, the faster the throw.',
        'Let go to launch, or select Cancel throw with your other hand.',
      ]
      else if (event) {
        if (last !== app.focus || performance.now() - measured > 250) {
          last = app.focus
          measured = performance.now()
          metrics = event.reading().split('\n')
        }
        text = [event.date, ...metrics, ...(metrics.length > 4 ? [] : [event.description]), 'Open Discover for viewpoints and replay.']
      }
      else if (moment) text = [moment.text]
      else if (app.history?.comparison && app.stage.observations.comparison) {
        const { id, run, source, active, other, message } = app.stage.observations.comparison
        const key = [id, run, source, message].join('|')
        if (key === comparisonKey && performance.now() - compared < 250) return
        compared = performance.now()
        comparisonKey = key
        text = [`Run ${app.history.run} and ${app.history.comparisonName} · ${active?.body.name ?? other?.body.name ?? 'Earth'}`]
        if (message) text.push(message)
        if (active && other) {
          text.push(distance(active.position.distanceTo(other.position)) + ' apart',
            `Distance · ${distance(active.radius)} / ${distance(other.radius)}`,
            `Speed · ${number(active.speed)} / ${number(other.speed)} km/s`)
          if (active.temperature != null && other.temperature != null) text.push(`Temperature · ${number(active.temperature)} / ${number(other.temperature)} K`)
          text.push('Violet marks the comparison path.')
        }
      }
      else if (app.world.sandbox && !app.wide && (current.blast || current.id !== app.world.sandbox.holeId || app.world.sandbox.accreting(current.id))) {
        // Avoid uploading a whole sign every frame as the velocity changes.
        if (last !== app.focus || performance.now() - measured > 250) {
          last = app.focus
          measured = performance.now()
          const orbit = readings(app.world, current)
          const heat = app.world.sandbox.climate(current.id)
          const star = starTemperature(current)
          const surface = terrain(current).label
          const scar = aftermath(current, app.world.ut)
          metrics = [
            ...(heat ? [`${number(heat.kelvin - 273.15)} °C · ${heat.trend}`, `Equilibrium · ${number(heat.target - 273.15)} °C`]
              : star != null ? [`Surface · ${number(star)} K`] : []),
            ...(surface ? [surface] : []),
            ...(scar ? [scar.label + ' · ' + distance(scar.width) + ' across'] : []),
            `Speed · ${number(relativeVelocity(app.world, current).length())} km/s`,
            `Acceleration · ${number(acceleration(app.world, current).length() * 1000)} m/s²`,
          ]
          const disk = app.world.sandbox.accreting(current.id)
          const ring = app.world.sandbox.ringAt(current.id)
          if (ring) metrics.push(`Ring · ${distance(ring.outer - ring.inner)} wide · ${massLabel(ring.gm)}`)
          if (current.blast) metrics = blastReadings(current, app.world.ut).map(([label, value]) => label + ' · ' + value)
          else if (disk) metrics = diskReadings(disk).map(([label, value]) => label + ' · ' + value)
          else if (current.stellar) metrics.push(...stellarReadings(current, current.stellar).map(([label, value]) => label + ' · ' + value))
          else if (orbit) {
            metrics.push(`${orbit.bound ? 'Bound' : 'Unbound'} · e = ${+orbit.e.toPrecision(5)}`, `Closest · ${distance(orbit.near)}`,
              `Farthest · ${Number.isFinite(orbit.far) ? distance(orbit.far) : 'Open path'}`, `Escape · ${number(orbit.escape)} km/s`)
            if (orbit.limit) metrics.push(`Tidal limit · ${distance(Math.abs(orbit.margin))} ${orbit.margin < 0 ? 'inside' : 'outside'}`)
          }
        }
        text = [
          (app.world.sandbox.accreting(current.id) ? 'Total · ' : '') + massLabel(current.gm ?? 0), `Radius · ${number(current.radius)} km`,
          current.parent ? `Orbiting ${app.world.get(current.parent).body.name}` : 'Independent motion',
          ...metrics,
        ]
      }
      else if (!app.wide) text = [note.line, ...note.facts.slice(0, 3)]
      else if (news) text = [news]
      else if (app.world.sandbox?.baseline) text = ['Long orbits', ...monitor(app.world), 'Fractional changes since the start, including any interventions.']
      else if (app.world.sandbox?.blasts.length || app.world.sandbox?.binary) text = monitor(app.world)
      else if (app.world.sandbox?.formation) {
        const { count, largest } = app.world.sandbox.growth!
        text = ['Planet formation', `${count} ${count === 1 ? 'body' : 'bodies'} in the disk`]
        if (largest) text.push('Largest · ' + largest.name + ' · ' + massLabel(largest.gm))
      }
      const hints = sticks
        ? ['Trigger: go to what you point at', 'Grip: turn everything around', 'Both grips: larger, smaller', 'Left stick pans sideways and zooms', 'Right stick orbits and tilts', 'A or X: hide or show the menu', 'B or Y: the whole system']
        : ['Pinch: go to what you point at', 'Pinch and pull: turn everything around', 'Pull with both hands: larger, smaller']
      board.write([name, ...text, ...(text.length ? [] : hints)].join('\n'), () => {
        let y = board.paragraph(name, MARGIN, 30, 68, INK) + 14
        const [size, gap]: [number, number] = text.length > 12 ? [33, 10] : text.length > 10 ? [35, 13] : [38, 20]
        for (const [i, t] of text.entries()) y = board.paragraph(t, MARGIN, y, size, i ? SOFT : INK) + gap
        if (!text.length) for (const t of hints) y = board.paragraph(t, MARGIN, y, 40, t.startsWith('Trigger') || t.startsWith('Pinch: ') ? EMBER : SOFT) + 14
        board.ground(board.width, y + MARGIN - 14)
      })
    },
  }
}
