import { Quaternion } from 'three'
import type { Ship } from '../sim/ship.ts'
import type { Control } from '../view/armrests.ts'
import type { FlightControls } from './flight-controls.ts'

export const lessons = [
  { title: 'First flight', detail: 'Steer, accelerate, coast and brake.' },
  { title: 'Navigation', detail: 'Pick a world, track it and take back the helm.' },
  { title: 'Landing', detail: 'Fly an assisted descent and lift off again.' },
] as const
export type Lesson = typeof lessons[number]['title']
export type Device = 'keyboard' | 'touch' | 'controller' | 'hand'

const steps = {
  'First flight': ['Steer', 'Thrust', 'Coast', 'Brake', 'Release'],
  Navigation: ['Choose a target', 'Face target', 'Track', 'Take control'],
  Landing: ['Choose a world', 'Land', 'Touch down', 'Lift off'],
} as const

/** Watches the current flight. A lesson never issues an order, changes time or resets the trajectory. */
export class FlightGuide {
  lesson: Lesson | null = null
  index = 0
  cue: Control | null = null
  text = ''
  private readonly startPose = new Quaternion()
  private initialTarget = ''
  private elapsed = 0
  private context = ''
  private timeLeft = 0

  constructor(private readonly inputs: FlightControls) {}

  get total() { return this.lesson ? steps[this.lesson].length : 0 }
  get complete() { return !!this.lesson && this.index === this.total }
  get canSkip() { return this.lesson !== 'Landing' && this.index + 1 < this.total }
  get heading() {
    if (!this.lesson) return 'Flight tip'
    if (this.complete) return this.lesson + ' complete'
    return this.lesson + '   ' + (this.index + 1) + '/' + this.total + '   ·   ' + steps[this.lesson][this.index]
  }

  start(lesson: Lesson, ship: Ship) {
    this.stop()
    this.lesson = lesson
    this.initialTarget = ship.target.body.id
    this.startPose.copy(ship.attitude)
  }

  stop() {
    this.lesson = this.cue = null
    this.text = this.context = ''
    this.index = this.elapsed = this.timeLeft = 0
  }

  skip() {
    if (!this.canSkip) return
    this.index++
    this.elapsed = 0
  }

  tick(ship: Ship, dt: number, device: Device) {
    this.cue = null
    if (ship.interior || ship.walker || ship.planning || ship.surveying) {
      this.text = ''
      return
    }
    const vr = device === 'controller' || device === 'hand'
    if (!this.lesson) {
      const tip = this.inputs.settings.tips ? this.tip(ship, device) : ''
      if (tip !== this.context) {
        this.context = tip
        this.timeLeft = 8
      }
      this.text = (this.timeLeft -= dt) > 0 ? tip : ''
      return
    }
    if (this.complete) {
      if ((this.elapsed += dt) >= 6) this.stop()
      return
    }
    const order = ship.autopilot?.command, phase = ship.autopilot?.phase
    const blocked = ship.paused ? 'Resume flight to continue.' : ship.jumpTime ? 'Wait for the jump to finish.'
      : ship.impact || ship.systems.lost ? ship.rockets ? 'Reset flight in Lab to recover.' : 'Jump to recover the ship.'
      : ship.moored ? 'Undock in Ops to continue.' : ship.systems.offline ? ship.systems.status
      : ship.inspecting ? 'Leave hull inspection to fly.'
      : device === 'touch' && ship.external && this.lesson === 'First flight' ? 'Switch to Cockpit to steer by dragging.'
      : device === 'hand' && !ship.controls && !ship.external ? 'Use chase view, or enable armrest controls in Seat.'
      : ship.drive.active && !ship.autopilot ? 'Drop warp to continue.' : ''
    if (blocked) {
      if (ship.jumpTime) this.startPose.copy(ship.attitude)
      this.text = blocked
      return
    }

    // Taking the helm or facing a target cuts the lift holding a hover.
    if (this.lesson !== 'Landing' && (ship.landed || ship.hovering || order === 'Land' || order === 'Lift off')) {
      this.cue = ship.canJump ? 'Jump' : null
      this.text = ship.canJump ? 'Use Jump to return to orbit before this lesson.' : 'Return to orbit before this lesson.'
      return
    }
    const keys = this.inputs, reversed = keys.settings.swapSticks
    const physical = vr && ship.controls && !ship.external
    const pointing = vr && ship.external
    const choose = device === 'keyboard' ? 'Press [ or ]' : device === 'touch' ? 'Use the target list'
      : physical ? 'Tap a target arrow on the console' : 'Use Next target in Flight'
    const manual = physical ? 'Tap Cut on the console.' : 'Choose Take control in Autopilot.'
    const brake = device === 'hand' ? 'Brake on the console' : device === 'controller' ? 'the left grip'
      : device === 'touch' ? 'Brake' : keys.label(ship.manualArcade ? 'x' : ' ')
    let done = false
    if (this.lesson === 'First flight') {
      if (order || ship.docking || ship.burn) {
        this.cue = 'Take control'
        this.text = 'Switch to manual flight. ' + manual
        this.startPose.copy(ship.attitude)
        return
      }
      switch (this.index) {
        case 0:
          this.cue = 'Joystick'
          this.text = pointing ? (device === 'hand' ? 'Pinch and hold' : 'Hold a trigger') + ', then point where you want to fly.'
            : device === 'hand' ? 'Pinch the right joystick and move it sideways.'
            : device === 'controller' ? 'Turn with the ' + (reversed ? 'left' : 'right') + ' stick' + (physical ? ' or grab the joystick.' : '.')
            : device === 'touch' ? 'Drag the sky to turn the ship a few degrees.'
            : ship.manualArcade ? 'Click the sky and move your mouse to steer. Esc releases the mouse.'
            : 'Drag the sky or steer with ' + keys.label('arrowleft') + ' and ' + keys.label('arrowright') + '.'
          done = this.startPose.angleTo(ship.attitude) > 0.075
          break
        case 1:
          this.cue = 'Throttle'
          this.text = !ship.manualArcade && !ship.power ? 'Raise engine power in Helm.'
            : pointing ? (device === 'hand' ? 'Pinch and hold' : 'Hold a trigger') + ', and point straight ahead.'
            : device === 'hand' ? 'Pinch the left throttle and push it forward.'
            : device === 'controller' ? 'Push the ' + (reversed ? 'right' : 'left') + ' stick forward.'
            : 'Hold ' + (device === 'touch' ? 'Thrust' : keys.label('w')) + ' for a short forward burn.'
          this.elapsed = ship.thrust.z < -0.15 && (ship.output || ship.arcade.load) && !ship.brake ? this.elapsed + dt : 0
          done = this.elapsed >= 0.35
          break
        case 2:
          this.text = ship.manualArcade ? 'Let go of thrust and boost. The ship slows down automatically.'
            : ship.assist !== 'coast' ? 'Choose Coast in Helm and let go of thrust.' : 'Release thrust. Watch your speed as you coast.'
          this.elapsed = !ship.thrust.lengthSq() && !ship.brake && !ship.boost && ship.assist === 'coast' ? this.elapsed + dt : 0
          done = this.elapsed >= 0.8
          break
        case 3:
          this.cue = 'Brake'
          this.text = 'Hold ' + brake + ' briefly to slow down.'
          // a hand that points has only to let go
          done = ship.brake || pointing && device === 'hand'
          break
        case 4:
          this.text = ship.manualArcade ? 'Release the brake to fly again.' : 'Release the brake to coast again.'
          done = !ship.brake
      }
    } else if (this.lesson === 'Navigation') {
      switch (this.index) {
        case 0:
          this.cue = 'Next target'
          this.text = choose + ' to select another world.'
          done = ship.target.body.id !== this.initialTarget
          break
        case 1: case 2:
          this.cue = 'Face target'
          this.text = order === 'Face target' ? 'Watch the amber marker move to the nose.'
            : physical ? 'Tap Face on the console.' : 'Open Autopilot and choose Face target.'
          done = order === 'Face target' && (this.index === 1 || phase === 'Track')
          break
        case 3:
          this.cue = 'Take control'
          this.text = manual
          done = !order && !ship.docking && !ship.burn && ship.assist === 'coast'
      }
    } else {
      // Join a descent in progress, and offer Land again if the pilot interrupts it.
      if (ship.landed || order === 'Lift off' || this.index === 3 && ship.hovering && !order) this.index = 3
      else this.index = order === 'Land' ? 2 : ship.available('Land') ? 1 : 0
      switch (this.index) {
        case 0:
          this.cue = 'Next target'
          this.text = ship.site?.hazard ? 'Choose a safe landing site in Autopilot.'
            : ship.rockets ? 'Select the solid world you are orbiting.' : choose + ' to find a solid world.'
          break
        case 1:
          this.cue = 'Land'
          this.text = physical ? 'Tap Land on the console.' : 'Choose Land in Autopilot.'
          break
        case 2:
          this.text = ship.gear ? 'Gear down. Watch the descent rate and clearance.'
            : ship.rate < 100 && !ship.drive.active ? 'Descent is automatic. You can speed up flight time.' : 'Watch the descent. The gear lowers automatically.'
          break
        case 3:
          this.cue = ship.landed ? 'Land' : null
          this.text = !ship.landed ? 'Watch the clearance increase until you hover.'
            : physical ? 'Touchdown. Tap Lift to climb into a hover.' : 'Touchdown. Choose Lift off to hover.'
          done = !ship.landed && !order && ship.hovering
      }
    }
    if (done) {
      this.index++
      this.elapsed = 0
      if (this.complete) {
        this.cue = null
        this.text = this.lesson === 'First flight' ? 'You can now steer and control your speed.'
          : this.lesson === 'Landing' ? 'Hover established. Watch the ground clearance.' : 'You have the helm again.'
      } else this.tick(ship, 0, device)
    }
  }

  private tip(ship: Ship, device: Device) {
    if (ship.paused || ship.jumpTime || ship.impact || ship.systems.offline || ship.docking || ship.burn || ship.moored) return ''
    const alert = ship.alert
    if (ship.ice?.warning) return 'Brake or steer clear of the ice.'
    if (alert === 'collision') return 'Check the impact countdown and turn clear.'
    if (alert === 'heat') return 'Reduce engine power and turn cooling on in Systems.'
    if (alert === 'power') return 'Coast to let the power plant recharge.'
    if (ship.ice?.tracking && !ship.echoes.choice) return ship.echoes.inspected ? 'Open Ops → Signal → Echoes of Saturn.'
      : ship.arcade.leg ? 'Brake to stop the approach.' : ship.ice.rangeToSignal < 90 ? 'Face the signal and brake for a spacewalk.'
      : 'Steer between the ice. Ops → Signal → Echoes of Saturn offers guidance.'
    if (ship.landed) return 'Walk outside or lift off to hover.'
    if (ship.hovering) return device === 'keyboard' ? 'Use ' + this.inputs.label('q') + ' and ' + this.inputs.label('e') + ' to descend or rise.'
      : device !== 'touch' && ship.external ? 'Point up or down to rise or descend.' : device === 'controller' ? 'Use the triggers to descend or rise.' : device === 'hand' ? 'Move the throttle vertically to descend or rise.' : 'Release thrust to hold your hover.'
    if (ship.autopilot?.command === 'Land') return 'Leave the controls free for automatic descent.'
    if (ship.autopilot?.command === 'Lift off') return 'The ship will settle into a hover.'
    if (ship.autopilot) return 'Steer or brake to take back manual control.'
    if (ship.drive.active) return device === 'keyboard' ? 'Use ' + this.inputs.label('w') + ' and ' + this.inputs.label('s') + ' to change warp speed.'
      : device === 'touch' ? 'Adjust warp speed in Helm.' : 'Move the throttle to adjust warp speed.'
    if (ship.assist === 'damp') return 'Dampeners slow the ship when you release thrust.'
    if (ship.assist === 'orbit') return 'Orbit assist is circularizing your path.'
    return ''
  }
}
