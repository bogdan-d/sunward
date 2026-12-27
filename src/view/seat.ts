import { Group, MathUtils, Matrix4, Vector3 } from 'three'

/** Metres from someone's head to the middle of the world in focus, and at least to the surface of a round one, until they lean in. */
const AWAY = 1.2, CLEAR = 0.6
/** How far below eye level it hangs, radians: at least, and at most. Anything else would be hard on the neck. */
const LEAST = 0.1, MOST = 0.5

const UP = new Vector3(0, 1, 0), SIZE = new Vector3()

/** Where someone with a headset is: where the app would look from, but upright, and before a model small enough to reach. */
export class Seat {
  /** where their head was when the world in focus appeared, facing it; measured in metres, for things that hang before them */
  readonly home = new Group()
  /** from the headset's own space to there */
  private readonly toHome = new Matrix4()

  /** Scene units in a metre. */
  get metre() {
    return this.home.scale.x
  }

  /** From now on the front is wherever this head is facing. Its pose is in the headset's own space. */
  settle(head: Matrix4) {
    const e = head.elements
    this.toHome.makeRotationY(Math.atan2(e[8]!, e[10]!)).setPosition(e[12]!, e[13]!, e[14]!).invert()
  }

  /** Stand where the app would look from: at `eye`, seen from the middle of the world in focus, which is drawn with this radius. */
  stand(eye: Vector3, radius: number) {
    const { home } = this, reach = eye.length(), yaw = Math.atan2(eye.x, eye.z)
    const below = MathUtils.clamp(Math.asin(eye.y / reach), LEAST, MOST)
    home.position.setFromSphericalCoords(reach, Math.PI / 2 - below, yaw)
    home.quaternion.setFromAxisAngle(UP, yaw)
    home.scale.setScalar(Math.min(reach / AWAY, (reach - radius) / CLEAR))
    home.updateMatrixWorld()
  }

  /** Turn the pose of an eye, in the headset's own space, into its place in the scene. */
  place(eye: Matrix4): Matrix4 {
    // it moves in metres but keeps its own size, or everything drawn to face it would grow with the metre
    return eye.premultiply(this.toHome).premultiply(this.home.matrixWorld).scale(SIZE.setScalar(1 / this.metre))
  }
}
