import { CylinderGeometry, Group, Mesh, Quaternion, RingGeometry, SRGBColorSpace, TorusGeometry, Vector3, type ShaderMaterial, type WebGLRenderer } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Interior } from '../sim/interior.ts'
import { sourcesAt } from '../sim/light.ts'
import { Board } from '../ui/board.ts'
import { FINGERS } from '../ui/dom.ts'
import { breathingPhase } from './audio.ts'
import { calm } from './camera.ts'
import type { Hand, Headset } from './headset.ts'
import { parts } from './hull.ts'
import { develops, paint } from './paint.ts'

const cloth = 0xe7e4d7, seam = 0x929eab, grip = 0x394656, seal = 0x152334
const alloy = 0x8499ab, copper = 0xdb672c, ice = 0x48ceff
const axis = new Vector3(0, 0, 1), forward = new Vector3(0, 0, -1)

/** Pattern in millimetres. Fingers point down -Z, with the back of the hand facing +Y. */
function glove(left: boolean, sun: Vector3) {
  const { add, box, geometry } = parts()
  const side = left ? 1 : -1
  function pad(color: number, x: number, y: number, z: number, w: number, h: number, d: number, r: number, pitch = 0, yaw = 0) {
    const g = new RoundedBoxGeometry(w, h, d, 1, r)
    g.setIndex(Array.from({ length: g.attributes.position!.count }, (_, i) => i))
    add(g.rotateX(pitch).rotateY(yaw).translate(x, y, z), color)
  }
  function cuff(color: number, z: number, length: number, r: number, end = r) {
    add(new CylinderGeometry(end, r, length, 28).rotateX(Math.PI / 2).translate(0, 0, z), color)
  }

  // Ribbed pressure sleeve, locking collar, index marks and twin latch guards.
  cuff(cloth, 120, 185, 51, 72)
  for (let i = 0; i < 7; i++)
    add(new TorusGeometry(51 + i * 2.6, 5, 6, 28).translate(0, 0, 52 + i * 23), i === 3 ? seam : cloth)
  cuff(seal, 19, 51, 51)
  cuff(alloy, 34, 13, 57)
  cuff(copper, 18, 15, 56)
  cuff(alloy, 6, 6, 54)
  for (const x of [-1, 1]) {
    pad(grip, x * 53, 0, 18, 14, 33, 39, 5)
    box(alloy, x * 60, 0, 19, 3, 19, 23)
    box(ice, x * 62, 0, 20, 2, 4, 14)
  }
  for (let i = -4; i <= 4; i++) {
    const a = i * .19
    box(i === 0 ? ice : seal, 56 * Math.sin(a), 56 * Math.cos(a), 18, i === 0 ? 6 : 2, 2, i % 2 ? 5 : 10, -a)
  }

  pad(cloth, 0, 0, -46, 105, 57, 110, 23)
  pad(grip, 0, -19, -59, 99, 28, 95, 14)
  pad(seam, 0, 25, -56, 88, 14, 61, 7)
  pad(cloth, 0, 30, -55, 81, 13, 55, 6)
  box(grip, 0, 37, -51, 51, 2, 15)
  for (let i = 0; i < 4; i++) box(i ? alloy : copper, side * (17 - 11 * i), 38, -51, 7, 2, 10)
  // Thumb saddle, flexible joint and grippy fingertip.
  pad(cloth, side * 48, -14, -47, 42, 42, 73, 20, -.45, -side * .68)
  pad(seal, side * 67, -33, -74, 34, 33, 36, 16, -.5)
  pad(cloth, side * 72, -43, -87, 34, 35, 43, 16, -.52, -side * .15)
  pad(grip, side * 72, -54, -104, 31, 32, 34, 14, -.6, side * .24)
  for (let i = 0; i < 4; i++) {
    const x = side * (37.5 - i * 25), start = i === 3 ? -85 : -92
    const length = [39, 44, 40, 31][i]!, bend = -.32 - .105 * i
    pad(seam, x, 12, start, 26, 30, 34, 12)
    pad(cloth, x, 18, start, 24, 25, 30, 11)
    pad(cloth, x, 5, start - length / 2, 24, 29, length + 8, 11, -.16)
    const z = start - length
    pad(seal, x, 1, z, 23, 26, 19, 9, bend)
    pad(cloth, x, 1 + 16 * Math.sin(bend), z - 16 * Math.cos(bend), 23, 26, 27, 11, bend)
    pad(grip, x, 1 + 37 * Math.sin(bend) - 4, z - 35 * Math.cos(bend), 22, 25, 30, 10, bend - .33)
  }

  const squeeze = { value: 0 }
  const mesh = new Mesh(geometry().scale(.001, .001, .001), paint({
    uniforms: { sun: { value: sun }, squeeze },
    vertexShader: `
      attribute vec4 tint;
      uniform float squeeze;
      varying vec4 coat;
      varying vec3 n, at, eye;
      void main() {
        coat = tint;
        at = position;
        vec3 p = position, N = normal;
        float a = squeeze * smoothstep(.092,.17,-p.z) * 1.22;
        mat2 curl = mat2(cos(a),-sin(a),sin(a),cos(a));
        vec2 hinge = vec2(-.008,-.099);
        p.yz = hinge + curl * (p.yz - hinge);
        N.yz = curl * N.yz;
        n = normalMatrix * N;
        vec4 v = modelViewMatrix * vec4(p,1.);
        eye = -v.xyz;
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: `
      uniform vec3 sun;
      varying vec4 coat;
      varying vec3 n, at, eye;
      void main() {
        vec3 N = normalize(n), V = normalize(eye), L = mat3(viewMatrix) * sun;
        float key = max(0.,dot(N,L));
        float edge = pow(1.-clamp(dot(N,V),0.,1.),3.);
        vec3 light = vec3(.12,.18,.28) * (.85 + .4*N.y) + vec3(1.,.88,.69)*key;
        float gloss = pow(max(0.,dot(reflect(-L,N),V)),26.);
        vec3 c = coat.rgb * light + vec3(.12,.21,.32)*edge;
        if (coat.r > .7 && coat.b > .5) {
          vec2 uv = (at.xy + at.z * vec2(.8,-.7))*280.;
          vec2 thread = sin(uv*6.283)*(1.-smoothstep(vec2(.12),vec2(.5),fwidth(uv)));
          c *= .98 + .038*(thread.x+thread.y);
        } else c += gloss * .24;
        gl_FragColor = vec4(coat.w > .5 ? coat.rgb : c,1.);
      }`,
  }))
  const roll = new Quaternion().setFromAxisAngle(axis, side * Math.PI / 2)
  const offset = new Vector3()
  function track(hand: Hand) {
    mesh.visible = true
    if (hand.grip) mesh.quaternion.copy(hand.grip)
    else mesh.quaternion.setFromUnitVectors(forward, hand.ahead)
    if (hand.wrist) {
      mesh.position.copy(hand.wrist)
      squeeze.value = Math.min(1, Math.max(0, (.17 - hand.touch.distanceTo(hand.wrist)) / .08))
    } else {
      mesh.quaternion.multiply(roll)
      mesh.position.copy(hand.touch).add(offset.set(0, .012, .065).applyQuaternion(mesh.quaternion))
      squeeze.value = .25 + .75 * (hand.source.gamepad?.buttons[1]?.value ?? 0)
    }
  }
  return { mesh, track, squeeze }
}

const cyan = '#7ce8ff', amber = '#ffb165', white = '#ebf8ff'

function instrument(renderer: WebGLRenderer, material: ShaderMaterial) {
  const board = new Board(renderer, 512, 352, .144)
  const { mesh } = board
  mesh.material.map!.colorSpace = SRGBColorSpace
  mesh.material.onBeforeCompile = develops
  mesh.material.transparent = false
  mesh.material.depthTest = mesh.material.depthWrite = true
  const { box, add, geometry } = parts()
  box(seal, 0, 0, 0, .159, .114, .017)
  box(alloy, 0, 0, -.009, .162, .108, .008)
  box(grip, 0, .014, -.046, .088, .042, .08)
  add(new CylinderGeometry(.015, .015, .108, 16).rotateZ(Math.PI / 2).translate(0, .017, -.034), alloy)
  for (const s of [-1, 1]) {
    box(copper, .081 * s, .022, 0, .005, .029, .01)
    for (const t of [-1, 1])
      add(new CylinderGeometry(.002, .002, .002, 8).rotateX(Math.PI / 2).translate(.075 * s, .052 * t, .009), alloy)
  }
  const casework = new Mesh(geometry(), material)
  mesh.position.z = .009
  casework.add(mesh)
  casework.position.set(0, .112, .081)
  casework.rotation.x = -.72

  function update(v: Interior) {
    const { suit: s } = v, limited = v.ship.systems.simulation
    const range = s.distance.toFixed(1), speed = s.velocity.length().toFixed(2)
    const line = s.cable.toFixed(0), taut = s.taut
    const mode = s.returning ? 'RETURN' : s.brake ? 'BRAKE' : taut ? 'TAUT' : s.holds.active ? 'GRIP' : v.anchored ? 'ANCHOR' : s.boots.active ? 'BOOTS' : s.drifting ? 'DRIFT' : s.stable ? 'STABLE' : 'FREE'
    const oxygen = Math.ceil(100*s.oxygen), fuel = Math.ceil(100*s.propellant), cell = Math.ceil(100*s.battery)
    board.write([range, speed, line, mode, limited, oxygen, fuel, cell, s.lamp].join('|'), c => {
      const label = (text: string, x: number, y: number, size: number, color: string, width: number) => {
        c.font = '600 ' + size + 'px system-ui, sans-serif'
        c.fillStyle = color
        c.fillText(text, x, y, width)
      }
      c.fillStyle = '#061425'
      c.fillRect(0, 0, 512, 352)
      c.fillStyle = '#102d40'
      c.fillRect(0, 0, 512, 60)
      label(mode, 18, 43, 36, s.returning || s.brake || taut ? amber : cyan, 156)
      label('LINE ' + line + ' m', 191, 42, 32, white, 174)
      label('LAMP', 386, 42, 32, s.lamp ? amber : '#628098', 108)
      label('HATCH', 18, 107, 34, cyan, 208)
      label('SPEED', 266, 107, 34, cyan, 208)
      label(range + ' m', 16, 173, 60, white, 225)
      label(speed + ' m/s', 264, 173, 60, white, 232)
      const reserve = (x: number, name: string, value: number) => {
        const color = limited && value <= 15 ? amber : cyan
        c.fillStyle = '#234053'
        c.fillRect(x, 202, 142, 14)
        c.fillStyle = color
        c.fillRect(x, 202, limited ? 1.42 * value : 142, 14)
        label(name, x, 263, 35, color, 142)
        label(limited ? value + '%' : '∞', x, 328, 56, white, 142)
      }
      reserve(18, 'O₂', oxygen)
      reserve(185, 'FUEL', fuel)
      reserve(352, 'CELL', cell)
    })
  }
  return { casework, update }
}

/** Shading only at the rim. Use one distant plane for both eyes and keep all lettering off the glass. */
function visor(sun: Vector3) {
  const mesh = new Mesh(new RingGeometry(.74, 1.8, 64), paint({
    uniforms: { sun: { value: sun }, breath: { value: 0 }, vr: { value: false } },
    vertexShader: `
      varying vec2 p;
      varying vec3 light;
      uniform vec3 sun;
      uniform bool vr;
      void main() {
        p = position.xy;
        light = mat3(viewMatrix)*sun;
        gl_Position = vr ? projectionMatrix*modelViewMatrix*vec4(position,1.) : vec4(p,0.,1.);
      }`,
    fragmentShader: `
      varying vec2 p;
      varying vec3 light;
      uniform float breath;
      uniform bool vr;
      void main() {
        float r = sqrt(length(p*p));
        float corner = smoothstep(.8,1.08,r);
        float arc = r + .042*p.x - .024*p.y;
        float glint = pow(max(0.,dot(vec3(.59*p,-.52),light)),2.);
        float gleam = glint * (1.-smoothstep(.0,.05,abs(arc-.94)));
        float marks = (1.-smoothstep(.0,.002,abs(arc-.893))) * smoothstep(.56,.93,p.y);
        marks += (1.-smoothstep(.0,.0018,abs(r-.90+.058*p.y))) * smoothstep(.66,.93,-p.x);
        float mist = smoothstep(.76,1.,-p.y) * (.28 + .72*breath)
          * (.62 + .25*sin(p.x*19.+p.y*7.) + .13*cos(p.x*38.-p.y*24.));
        vec3 glass = vec3(.36,.68,1.) * (gleam + .32*marks) + vec3(.52,.72,.84)*mist;
        float edge = vr ? .045*corner : .24*corner + .34*smoothstep(1.066,1.075,r);
        float alpha = edge + (vr ? .12 : .36)*(gleam + .21*marks + .45*mist);
        gl_FragColor = vec4(glass + vec3(.006,.019,.036),alpha);
      }`,
    depthTest: false, depthWrite: false, transparent: true,
  }))
  mesh.renderOrder = 89
  mesh.frustumCulled = false
  mesh.scale.setScalar(1.95)
  return mesh
}

export function evaGear(renderer: WebGLRenderer) {
  const root = new Group(), sun = new Vector3()
  const left = glove(true, sun), right = glove(false, sun)
  const watch = instrument(renderer, left.mesh.material), glass = visor(sun)
  const { domElement } = renderer
  left.mesh.add(watch.casework)
  const tube = parts()
  tube.box(grip, 0, .04, -.042, .049, .019, .089)
  for (const [radius, length, z, tint] of [
    [.019, .08, -.04, seal], [.022, .019, -.004, alloy], [.022, .017, -.08, copper],
    [.023, .004, -.07, ice], [.023, .004, -.016, ice],
  ] as const) tube.add(new CylinderGeometry(radius, radius, length, 16).rotateX(Math.PI / 2).translate(0, .058, z), tint)
  for (let i = 0; i < 6; i++) tube.box(i ? seam : ice, 0, .077, -.026 - .006 * i, i % 2 ? .009 : .016, .003, .002)
  const vial = new Mesh(tube.geometry(), right.mesh.material)
  right.mesh.add(vial)
  root.add(left.mesh, right.mesh, glass)
  let refreshed = -1

  function update(visitor: Interior, headset: Headset, time: number) {
    const { ship, suit } = visitor, vr = headset.on
    vial.visible = ship.samples.cargo?.in === 'Suit'
    root.position.copy(visitor.position)
    root.quaternion.setFromEuler(visitor.angles)
    const breath = .5 - .5 * Math.cos(breathingPhase() - 1.35)
    glass.visible = ship.suit.reflections
    glass.material.uniforms.vr!.value = vr
    glass.material.uniforms.breath!.value = ship.paused ? 0 : breath
    // On touchscreens the flight pad occupies the wrist area and the suit bar has the same readings.
    watch.casework.visible = vr || !FINGERS && domElement.width >= domElement.height
    if (vr) {
      glass.quaternion.copy(headset.orientation)
      glass.position.set(0, 0, -1.65).applyQuaternion(headset.orientation).add(headset.face)
      left.mesh.visible = right.mesh.visible = false
      for (let i = 0; i < headset.hands.length; i++) {
        const hand = headset.hands[i]!
        if (hand.source.handedness === 'left') left.track(hand)
        else if (hand.source.handedness === 'right') right.track(hand)
      }
    } else {
      const span = Math.min(1, domElement.width / domElement.height * .71)
      const sway = calm.matches || ship.paused ? 0 : .005 * (breath - .5)
      left.mesh.visible = right.mesh.visible = true
      left.mesh.position.set(-.3 * span, -.33 + sway, -.55)
      left.mesh.rotation.set(-.02, -.18*span, -.17, 'YXZ')
      right.mesh.position.set(.32 * span, -.317 - sway, -.444)
      right.mesh.rotation.set(-.08, .27*span, .89, 'YXZ')
      left.squeeze.value = right.squeeze.value = suit.brake ? .84 : .14 + sway * 20
      if (suit.holds.active) right.squeeze.value = 1
      if (visitor.tools.held) right.mesh.rotation.set(-.08, .24, -1.35, 'YXZ')
    }
    if (visitor.tools.held) {
      const carrying = vr && visitor.tools.hand === 'left' ? left : right
      carrying.squeeze.value = 1
    }
    if (time >= refreshed && time - refreshed < .1) return
    refreshed = time
    const light = sourcesAt(ship.world, ship.position)[0]
    if (light) sun.subVectors(light.source.position, ship.position).normalize()
    else sun.setScalar(0)
    if (left.mesh.visible && watch.casework.visible) watch.update(visitor)
  }
  return { root, update }
}
