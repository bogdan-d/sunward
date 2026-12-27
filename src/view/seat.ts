import { Group, MathUtils, Matrix4, Quaternion, Vector3 } from 'three'

/** Metres from someone's head to the middle of the world in focus, and at least to the surface of a round one, until they lean in. */
const AWAY = 1.2, CLEAR = 0.6
/** How far below eye level it hangs, radians: at least, and at most. Anything else would be hard on the neck. */
const LEAST = 0.1, MOST = 0.5
/** A height above the orbit plane, radians, from which that plane is level. */
export const level = (pitch: number) => MathUtils.clamp(pitch, LEAST, MOST)

const UP = new Vector3(0, 1, 0), ACROSS = new Vector3(1, 0, 0), LEAN = new Quaternion(), SIZE = new Vector3()

/** Where someone with a headset is: where the app would look from, before a model small enough to reach. */
export class Seat {
  /** where their head was when the world in focus appeared, facing it; measured in metres, for things that hang before them */
  readonly home = new Group()
  /** from the headset's own space to there */
  private readonly toHome = new Matrix4()

  /** Scene units in a metre. */
  get metre() {
    return this.home.scale.x
  }

  /** Has this head walked off or turned its back since? A glance to the side does not count. */
  strayed(head: Matrix4): boolean {
    const e = this.from(head.clone()).elements
    return Math.hypot(e[12]!, e[14]!) > 0.8 || Math.abs(Math.atan2(e[8]!, e[10]!)) > 1.4
  }

  /** From now on the front is wherever this head is facing. Its pose is in the headset's own space. */
  settle(head: Matrix4) {
    const e = head.elements
    this.toHome.makeRotationY(Math.atan2(e[8]!, e[10]!)).setPosition(e[12]!, e[13]!, e[14]!).invert()
  }

  /** Stand where the app would look from: at `eye`, seen from the middle of the world in focus, which is drawn with this radius. */
  stand(eye: Vector3, radius: number) {
    const { home } = this, reach = eye.length(), pitch = Math.asin(MathUtils.clamp(eye.y / reach, -1, 1))
    home.position.copy(eye)
    // from higher up or lower down, it is the model that leans, not their neck
    home.quaternion.setFromAxisAngle(UP, Math.atan2(eye.x, eye.z)).multiply(LEAN.setFromAxisAngle(ACROSS, level(pitch) - pitch))
    home.scale.setScalar(Math.min(reach / AWAY, (reach - radius) / CLEAR))
    home.updateMatrixWorld()
  }

  /** Turn a pose in the headset's own space into one in metres from `home`. */
  from(pose: Matrix4): Matrix4 {
    return pose.premultiply(this.toHome)
  }

  /** Turn the pose of an eye, in the headset's own space, into its place in the scene. */
  place(eye: Matrix4): Matrix4 {
    // it moves in metres but keeps its own size, or everything drawn to face it would grow with the metre
    return this.from(eye).premultiply(this.home.matrixWorld).scale(SIZE.setScalar(1 / this.metre))
  }
}
