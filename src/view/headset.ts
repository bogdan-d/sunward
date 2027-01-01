import { Matrix4, PerspectiveCamera, Vector2, Vector3, Quaternion, type WebGLRenderer } from 'three'
import { calm } from './camera.ts'
import { Pace } from './pace.ts'
import { Recorder, type Recording } from './recorder.ts'
import { Seat } from './seat.ts'

/** Is this the browser of a Quest, a headset that is its own small computer? */
export const QUEST = navigator.userAgent.includes('OculusBrowser')
export type HeadsetMode = 'immersive-vr' | 'immersive-ar'

/** Frames a second to ask for. Quest would start at 90, which leaves less time for each. */
const RATE = 72
/** Nothing closer to the eyes than this is drawn, metres. */
const NEAR = 0.05
/** How much coarser to draw towards the edges of the view, 0 to 1: as long as there is time enough, and in a view for which there is not. */
const CALM = 0.5, PRESSED = 1
/** Seconds it takes to grow light again after a cut. */
const DAWN = 0.6

/** A controller or a bare hand: where it is and which way it points, in metres from where the head was when the world in focus appeared. */
export interface Hand {
  source: XRInputSource
  at: Vector3
  ahead: Vector3
  /** Fingertip or controller grip in the seated frame. */
  touch: Vector3
  /** Closing a pinch moves the fingertip even when the wrist stays still. */
  wrist?: Vector3
  /** Wrist or grip orientation relative to the seat, when tracked. */
  grip?: Quaternion
}

/** A headset, and the two eyes in it. While it is on, it decides where the scene is seen from. */
export class Headset {
  /** stands in for the rig's camera */
  readonly camera = new PerspectiveCamera(90, 1, NEAR, 1000)
  /** the point between the eyes, seen from the middle of the world in focus */
  readonly eye = new Vector3()
  readonly seat = new Seat()
  readonly pace = new Pace()
  readonly recorder = new Recorder()
  /** size of the finest picture an eye can get, pixels, and the share of its width and height that is drawn */
  readonly full = new Vector2(1, 1)
  share = 1
  /** whatever it knows the place of right now */
  hands: Hand[] = []
  /** where the head is, in the same measure */
  readonly face = new Vector3()
  readonly orientation = new Quaternion()
  get visible() { return this.renderer.xr.getSession()?.visibilityState === 'visible' }
  get aligning() { return this.lost }
  /** Someone is only to look, so that nothing but the menu answers to their hands. */
  watching = false
  /** frames drawn in the last whole second */
  rate = 0
  private counted = { frames: 0, seconds: 0 }
  /** milliseconds the page takes to work out and hand over a frame, evened out */
  work = 0
  /** 1 just after a cut, when nothing can be seen yet, down to 0 */
  dark = 0
  /** called when it is put on, when it is taken off, and when it could not be put on, in which case it was never `worn` */
  onChange: (worn: boolean, report?: Recording) => void = () => {}
  /** the head, in the headset's own space */
  private readonly head = new Matrix4()
  /** how finely the frame before this one was drawn */
  private before = 1
  /** has yet to find out which way it faces */
  private lost = true

  constructor(private readonly renderer: WebGLRenderer) {
    const { xr } = renderer
    xr.enabled = true
    xr.setReferenceSpaceType('local')
    xr.setFoveation(CALM)
    xr.addEventListener('sessionstart', () => this.start())
    xr.addEventListener('sessionend', () => this.end())
    this.seat.home.visible = false
  }

  /** Is it on? */
  get on() {
    return this.renderer.xr.isPresenting
  }

  get mixed() {
    const mode = this.renderer.xr.getEnvironmentBlendMode()
    return mode === 'alpha-blend' || mode === 'additive'
  }

  get eyes() {
    return this.renderer.xr.getCamera().cameras
  }

  /** Install controls before the first sessionstart, without delaying the browser's permission request. */
  prepare?: () => Promise<void>

  /** Put it on. Browsers only allow this right after a click. */
  async enter(mode: HeadsetMode) {
    // some browsers leave out bare hands unless asked for them
    const session = await navigator.xr!.requestSession(mode, { optionalFeatures: ['layers', 'hand-tracking'] })
    try {
      if (mode === 'immersive-ar' && session.environmentBlendMode === 'opaque') throw new Error('The headset did not provide a view of the room.')
      await this.prepare?.()
      await this.renderer.xr.setSession(session)
    } catch (e) {
      void session.end()
      throw e
    }
  }

  leave() {
    void this.renderer.xr.getSession()?.end()
  }

  recenter() {
    this.lost = true
  }

  private start() {
    const { xr } = this.renderer, session = xr.getSession()!
    if (session.supportedFrameRates?.includes(RATE)) session.updateTargetFrameRate(RATE).catch(() => {})
    xr.getReferenceSpace()!.addEventListener('reset', () => (this.lost = true))
    this.lost = true
    this.full.set(1, 1)
    if (this.recorder.armed) {
      this.recorder.armed = false
      this.recorder.toggle(this.mixed)
    }
    session.addEventListener('visibilitychange', () => this.recorder.interrupt())
    calm.headset = this.seat.home.visible = true
    this.onChange(true)
  }

  private end() {
    const worn = calm.headset
    calm.headset = this.seat.home.visible = false
    this.onChange(worn, this.recorder.finish())
  }

  /** Begin a frame, `seconds` after the last. If the headset does not know where it is, there is none to draw. */
  begin(frame: XRFrame, seconds: number): boolean {
    const { session } = frame, { seat } = this, space = this.renderer.xr.getReferenceSpace()!, pose = frame.getViewerPose(space)
    if (!pose) { this.recorder.interrupt(); return false }
    this.head.fromArray(pose.transform.matrix)
    this.face.setFromMatrixPosition(seat.from(M.copy(this.head)))
    this.orientation.setFromRotationMatrix(M)
    this.hands = [...session.inputSources].flatMap((source) => {
      const ray = source.targetRayMode === 'tracked-pointer' && frame.getPose(source.targetRaySpace, space)
      if (!ray) return []
      seat.from(M.fromArray(ray.transform.matrix))
      const at = new Vector3().setFromMatrixPosition(M), ahead = new Vector3(0, 0, -1).transformDirection(M)
      const finger = source.hand?.get('index-finger-tip')
      const contact = finger ? frame.getJointPose?.(finger, space) : source.gripSpace && frame.getPose(source.gripSpace, space)
      if ((finger || source.gripSpace) && !contact) return []
      const touch = contact ? new Vector3().setFromMatrixPosition(seat.from(M.fromArray(contact.transform.matrix))) : at
      const joint = source.hand?.get('wrist')
      const grip = joint ? frame.getJointPose?.(joint, space) : contact
      if (joint && !grip) return []
      if (joint && grip) seat.from(M.fromArray(grip.transform.matrix))
      const wrist = joint ? new Vector3().setFromMatrixPosition(M) : undefined
      return { source, at, ahead, touch, wrist, grip: grip ? new Quaternion().setFromRotationMatrix(M) : undefined }
    })
    for (const view of pose.views) view.requestViewportScale?.(this.pace.quality) // from the next frame on
    const { counted } = this
    counted.frames++
    if ((counted.seconds += seconds) >= 1) {
      this.rate = Math.round(counted.frames / counted.seconds)
      counted.frames = counted.seconds = 0
    }
    // a long gap means that it was off for a while, or showing something else
    if (session.visibilityState === 'visible' && seconds < 1) this.pace.frame(seconds, session.frameRate ?? RATE)
    return true
  }

  /**
   * Take the eyes to their places for this frame. `from` is where the app would look from, `radius` how large it draws the
   * world in focus. After a `cut` that is another world. It appears where the last one was, or before them if they have turned away from there.
   */
  follow(from: Vector3, radius: number, cut: boolean, dt: number, helm?: Quaternion, magnification = 1, metre = from.length()) {
    const { seat, pace, eyes } = this, { xr, capabilities } = this.renderer
    const dawn = this.dark > 0 && this.dark <= dt / DAWN
    this.dark = Math.max(0, this.dark - dt / DAWN)
    if (pace.quality < this.before) xr.setFoveation(PRESSED)
    this.before = pace.quality
    if (dawn) {
      // in the dark, frames may have been late only because a new world was arriving
      pace.restart()
      xr.setFoveation(CALM)
    }
    if (cut || this.lost) {
      if (helm || this.lost || seat.strayed(this.head)) seat.settle(this.head)
      pace.restart()
      xr.setFoveation(CALM)
      this.lost = false
      this.dark = 1
    }
    if (helm) {
      seat.home.position.copy(from)
      seat.home.quaternion.copy(helm)
      seat.home.scale.setScalar(metre)
      seat.home.updateMatrixWorld()
    } else seat.stand(from, radius)

    const near = NEAR * seat.metre
    this.eye.set(0, 0, 0)
    for (const { matrix, projectionMatrix, projectionMatrixInverse, viewport } of eyes) {
      // three has just read these from the headset
      seat.place(matrix)
      this.eye.addScaledVector(V.setFromMatrixPosition(matrix), 1 / eyes.length)
      this.full.set(Math.max(this.full.x, viewport.z), Math.max(this.full.y, viewport.w))
      this.share = viewport.w / this.full.y
      // depth comes in metres, only so far, and never reversed, which three r188 overlooks; we need it in scene units,
      // without end, and the way round that our own buffer has it
      projectionMatrix.elements[10] = capabilities.reversedDepthBuffer ? 0 : -1
      projectionMatrix.elements[14] = capabilities.reversedDepthBuffer ? near : -2 * near
      // Narrow the fresh per-eye frusta about their own optical axes. Retain the headset's asymmetry.
      projectionMatrix.elements[0] *= magnification
      projectionMatrix.elements[5] *= magnification
      projectionMatrixInverse.copy(projectionMatrix).invert()
    }
    // Keep the disparity of nearby terrain and the head-locked reticle from multiplying with zoom.
    if (magnification > 1) for (const { matrix } of eyes) {
      matrix.setPosition(V.setFromMatrixPosition(matrix).lerp(this.eye, 1 - 1 / magnification))
    }
    xr.getCamera().matrix.copy(eyes[0].matrix)
    xr.updateCamera(this.camera)
  }
}

const V = new Vector3(), M = new Matrix4()
