import { Matrix4, PerspectiveCamera, Vector2, Vector3, type WebGLRenderer } from 'three'
import { calm } from './camera.ts'
import { Pace } from './pace.ts'
import { Seat } from './seat.ts'

/** Is this the browser of a Quest, a headset that is its own small computer? */
export const QUEST = navigator.userAgent.includes('OculusBrowser')

/** Frames a second to ask for. Quest would start at 90, which leaves less time for each. */
const RATE = 72
/** Nothing closer to the eyes than this is drawn, metres. */
const NEAR = 0.05
/** Seconds it takes to grow light again after a cut. */
const DAWN = 0.6

/** A headset, and the two eyes in it. While it is on, it decides where the scene is seen from. */
export class Headset {
  /** stands in for the rig's camera */
  readonly camera = new PerspectiveCamera(90, 1, NEAR, 1000)
  /** the point between the eyes, seen from the middle of the world in focus */
  readonly eye = new Vector3()
  readonly seat = new Seat()
  readonly pace = new Pace()
  /** size of the picture each eye gets, pixels */
  readonly full = new Vector2(1, 1)
  /** 1 just after a cut, when nothing can be seen yet, down to 0 */
  dark = 0
  /** called when it is put on, when it is taken off, and when it could not be put on, in which case it was never `worn` */
  onChange: (worn: boolean) => void = () => {}
  /** the head, in the headset's own space */
  private readonly head = new Matrix4()
  /** has yet to find out which way it faces */
  private lost = true

  constructor(private readonly renderer: WebGLRenderer) {
    const { xr } = renderer
    xr.enabled = true
    xr.setReferenceSpaceType('local')
    xr.setFoveation(0) // it would only blur the edges of a finished picture
    xr.addEventListener('sessionstart', () => this.start())
    xr.addEventListener('sessionend', () => this.end())
    this.seat.home.visible = false
  }

  /** Is it on? */
  get on() {
    return this.renderer.xr.isPresenting
  }

  get eyes() {
    return this.renderer.xr.getCamera().cameras
  }

  /** Put it on. Browsers only allow this right after a click. */
  async enter() {
    // some browsers leave out bare hands unless asked for them
    const session = await navigator.xr!.requestSession('immersive-vr', { optionalFeatures: ['layers', 'hand-tracking'] })
    try {
      await this.renderer.xr.setSession(session)
    } catch (e) {
      void session.end()
      throw e
    }
  }

  leave() {
    void this.renderer.xr.getSession()?.end()
  }

  private start() {
    const { xr } = this.renderer, session = xr.getSession()!
    if (session.supportedFrameRates?.includes(RATE)) session.updateTargetFrameRate(RATE).catch(() => {})
    xr.getReferenceSpace()!.addEventListener('reset', () => (this.lost = true))
    this.lost = true
    calm.headset = this.seat.home.visible = true
    this.onChange(true)
  }

  private end() {
    const worn = calm.headset
    calm.headset = this.seat.home.visible = false
    this.onChange(worn)
  }

  /** Begin a frame, `seconds` after the last. If the headset does not know where it is, there is none to draw. */
  begin(frame: XRFrame, seconds: number): boolean {
    const { session } = frame, pose = frame.getViewerPose(this.renderer.xr.getReferenceSpace()!)
    if (!pose) return false
    this.head.fromArray(pose.transform.matrix)
    // a long gap means that it was off for a while, or showing something else
    if (session.visibilityState === 'visible' && seconds < 1) this.pace.frame(seconds, session.frameRate ?? RATE)
    return true
  }

  /**
   * Take the eyes to their places for this frame. `from` is where the app would look from, `radius` how large it draws the
   * world in focus. After a `cut` that is another world, which appears before them wherever they are facing by now.
   */
  follow(from: Vector3, radius: number, cut: boolean, dt: number) {
    const { seat, pace, eyes } = this, { xr, capabilities } = this.renderer
    const dawn = this.dark > 0 && this.dark <= dt / DAWN
    this.dark = Math.max(0, this.dark - dt / DAWN)
    if (dawn) pace.restart() // in the dark, frames may have been late only because a new world was arriving
    if (cut || this.lost) {
      seat.settle(this.head)
      pace.restart()
      this.lost = false
      this.dark = 1
    }
    seat.stand(from, radius)

    const near = NEAR * seat.metre
    this.eye.set(0, 0, 0)
    for (const { matrix, projectionMatrix, projectionMatrixInverse, viewport } of eyes) {
      // three has just read these from the headset
      seat.place(matrix)
      this.eye.addScaledVector(V.setFromMatrixPosition(matrix), 1 / eyes.length)
      this.full.set(viewport.z, viewport.w)
      // depth comes in metres, only so far, and never reversed, which three r188 overlooks; we need it in scene units,
      // without end, and the way round that our own buffer has it
      projectionMatrix.elements[10] = capabilities.reversedDepthBuffer ? 0 : -1
      projectionMatrix.elements[14] = capabilities.reversedDepthBuffer ? near : -2 * near
      projectionMatrixInverse.copy(projectionMatrix).invert()
    }
    xr.getCamera().matrix.copy(eyes[0].matrix)
    xr.updateCamera(this.camera)
  }
}

const V = new Vector3()
