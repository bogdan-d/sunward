import { CanvasTexture, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, PlaneGeometry, type WebGLRenderer } from 'three'
import { h } from './dom.ts'

export const INK = '#f5f2ee', SOFT = '#c9c4bd', EMBER = '#ffc287'

/** Bring the pair together while adjusting an orbit so both eyes can compare inputs and results. */
export function sidePanel(board: Board, angle: number) {
  const mesh = board.mesh
  let front = false
  function place() {
    const yaw = front ? Math.sign(angle) * (angle > 0 ? 0.335 : 0.30) : angle
    const polar = front ? 1.63 : 1.72
    mesh.position.setFromSphericalCoords(front && angle < 0 ? 0.73 : 0.85, polar, Math.PI + yaw)
    mesh.rotation.set(Math.PI / 2 - polar, yaw, 0, 'YXZ')
    mesh.scale.setScalar(1)
  }
  place()
  return (on: boolean, restore = false) => {
    if (on === front && !restore) return
    front = on
    place()
  }
}

/** Something with writing on it that hangs in the scene of a headset, over everything else. */
export class Board {
  readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>
  readonly ink: CanvasRenderingContext2D
  private readonly map: CanvasTexture
  private shown = ''

  /** `width` and `height` in pixels, `wide` in metres. */
  constructor(private readonly renderer: WebGLRenderer, readonly width: number, readonly height: number, wide: number,
    private readonly background = 'rgb(8 8 10 / 0.82)') {
    const canvas = h('canvas', { width, height })
    this.ink = canvas.getContext('2d')!
    this.map = new CanvasTexture(canvas) // as it is: a headset gets the colours of a screen
    this.map.minFilter = LinearMipmapLinearFilter
    this.map.generateMipmaps = true
    this.map.anisotropy = 4
    this.mesh = new Mesh(new PlaneGeometry(wide, (wide * height) / width), new MeshBasicMaterial({ map: this.map, transparent: true, depthTest: false, depthWrite: false }))
    this.mesh.renderOrder = 100
  }

  /** Draw it anew if `text`, which sums up all there is on it, has changed. */
  write(text: string, draw: (ink: CanvasRenderingContext2D) => void) {
    if (text === this.shown) return
    this.shown = text
    this.ink.clearRect(0, 0, this.width, this.height)
    draw(this.ink)
    this.map.needsUpdate = true
    this.renderer.initTexture(this.map) // now, not in the middle of the picture
  }

  /** A dark ground behind what is written so far, so that it can be read whatever is behind the board. */
  ground(width = this.width, height = this.height, radius = 36) {
    const { ink } = this
    ink.globalCompositeOperation = 'destination-over'
    ink.fillStyle = this.background
    ink.beginPath()
    ink.roundRect(0, 0, width, height, radius)
    ink.fill()
    ink.globalCompositeOperation = 'source-over'
  }

  /** Write a line with its middle at this height. */
  line(text: string, x: number, y: number, size: number, color: string, room = this.width - x) {
    const { ink } = this
    ink.font = `500 ${size}px 'Ysabeau Office Variable', sans-serif`
    ink.textBaseline = 'middle'
    ink.fillStyle = color
    ink.fillText(text, x, y, room)
  }

  /** Write as many lines as it takes, from this height down. Returns where it ends. */
  paragraph(text: string, x: number, y: number, size: number, color: string, room = this.width - 2 * x): number {
    const { ink } = this
    let row = ''
    const put = () => this.line(row, x, (y += size * 1.24) - size * 0.62, size, color)
    ink.font = `500 ${size}px 'Ysabeau Office Variable', sans-serif`
    for (const word of text.split(' ')) {
      const longer = row ? `${row} ${word}` : word
      if (row && ink.measureText(longer).width > room) {
        put()
        row = word
      } else row = longer
    }
    put()
    return y
  }
}
