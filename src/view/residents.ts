import { BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, Group, MathUtils, Mesh, PlaneGeometry, Quaternion, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector3, type WebGLRenderer } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Interior } from '../sim/interior.ts'
import { CREW } from '../sim/station.ts'
import type { Crisis } from './faraday.ts'
import { paint } from './paint.ts'

type Resident = typeof CREW[number]
type Job = Resident['id']
const uniforms = {
  fuel:     { scale: .98, skin: 0xb9724a, hair: 0x301f25, iris: '#854520', coat: 0xbc4922, stripe: 0xffb03e },
  engineer: { scale: 1.05, skin: 0xe7a475, hair: 0x733622, iris: '#38635d', coat: 0xb47520, stripe: 0xffdc7a },
  stores:   { scale: .96, skin: 0x874631, hair: 0x251e25, iris: '#5d341e', coat: 0x187769, stripe: 0x5de6ae },
  science:  { scale: 1, skin: 0xe6ae89, hair: 0x211d2b, iris: '#493230', coat: 0xb4ccd6, stripe: 0x48ceff },
  watch:    { scale: 1.03, skin: 0xb57756, hair: 0xaaa7a2, iris: '#3e5960', coat: 0x304777, stripe: 0xf2bc68 },
}
const soot = 0x151d2b, blue = 0x293950, slate = 0x435369, steel = 0x99acbe, milk = 0xf0edde, ice = 0x61e3ff
const sides = [-1, 1]
const css = (hex: number) => '#' + hex.toString(16).padStart(6, '0')

/** The eyes open and shut on two copies of the same portrait. Coordinates measure mm from the bridge of the nose. */
function portrait(c: CanvasRenderingContext2D, id: Job, shut: boolean) {
  const { hair, iris } = uniforms[id]
  c.save()
  c.translate(256, shut ? 608 : 288)
  c.scale(1.16, 1.16)
  c.lineCap = 'round'
  const oval = (paint: string, x: number, y: number, w: number, h: number) => {
    c.fillStyle = paint
    c.beginPath()
    c.ellipse(x, y, w, h, 0, 0, 2 * Math.PI)
    c.fill()
  }
  function arc(color: string, width: number, x: number, y: number, u: number, v: number, a: number, b: number) {
    c.strokeStyle = color
    c.lineWidth = width
    c.beginPath()
    c.moveTo(x, y)
    c.quadraticCurveTo(u, v, a, b)
    c.stroke()
  }
  if (id === 'engineer') {
    c.fillStyle = css(hair)
    c.beginPath()
    c.moveTo(-145, -53)
    c.bezierCurveTo(-68, -26, -100, 84, 0, 77)
    c.bezierCurveTo(100, 84, 68, -26, 145, -53)
    c.lineTo(145, 131)
    c.lineTo(-145, 131)
    c.fill()
  }
  for (const s of sides) {
    const blush = c.createRadialGradient(s * 49, 28, 1, s * 49, 28, 34)
    blush.addColorStop(0, '#d4483548')
    blush.addColorStop(1, '#d4483500')
    c.fillStyle = blush
    c.fillRect(s * 49 - 34, -6, 68, 68)
    if (id === 'fuel' || id === 'engineer') for (let i = 0; i < 10; i++)
      oval('#612b1966', s * (27 + i * 4), 22 + i * 7 % 13, 1.2, 1.2)
    oval('#522224ac', s * 8, 36, 3.8, 1.8)
    arc('#4a201834', 6, s * 16, -14, s * 37, -22, s * 54, -10)
    arc(id === 'watch' ? '#504348' : css(hair), id === 'engineer' ? 8 : 5, s * 14, -21, s * 35, -31, s * 56, -19 + 3 * s)
    if (shut) arc('#331e21', 3, s * 18, 2, s * 34, 8, s * 52, 1)
    else {
      const x = s * 34
      oval('#f8dfcd', x, 1, 16, 8)
      oval('#281d23', x - s, .4, 8.6, 8.6)
      oval(iris, x - s, 1, 7.4, 7.4)
      oval('#130f19', x - s, 0, 4.7, 5)
      oval('#fff9ec', x - 3, -3, 2.2, 2.2)
      arc('#311d1e', 3, s * 18, 1, s * 33, -15, s * 52, 0)
    }
    if (id === 'watch') arc('#612b1948', 1.6, s * 42, 12, s * 52, 11, s * 57, 7)
  }
  arc('#bd544c99', 7, -20, 64, 0, 77, 21, 64)
  arc('#59262a', 3.6, -26, 59, 0, 74, 26, 58)
  if (id === 'stores' || id === 'fuel') arc('#fff0d6', 3, -16, 64, 0, 70, 16, 63)
  c.restore()
}

function atlas(renderer: WebGLRenderer, { id, name, role }: Resident) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 768
  const c = canvas.getContext('2d')!, { skin, stripe } = uniforms[id]
  c.fillStyle = css(skin)
  c.fillRect(0, 0, 512, 768)
  portrait(c, id, false)
  portrait(c, id, true)
  c.fillStyle = '#0f1d2c'
  c.fillRect(0, 0, 512, 128)
  c.textAlign = 'center'
  c.fillStyle = '#fff4df'
  c.font = 'bold 51px "Ysabeau Office Variable", sans-serif'
  c.fillText(name, 256, 57, 438)
  c.fillStyle = css(stripe)
  c.font = 'bold 34px sans-serif'
  c.fillText(role.toUpperCase(), 256, 104, 438)
  for (const x of [10, 494]) c.fillRect(x, 15, 8, 98)
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  renderer.initTexture(map)
  return map
}

// Work in millimetres, facing +Z. Each row gives height, half width, half depth and an optional horizontal offset.
type Row = [y: number, w: number, d: number, z?: number, x?: number]
function loft(rows: Row[], face = false) {
  const xyz: number[] = [], uv: number[] = [], index: number[] = [], n = face ? 48 : 12
  for (const [j, [y, w, d, z = 0, x = 0]] of rows.entries()) {
    for (let i = 0; i < n; i++) {
      // Pack more samples around the nose. The seam runs down the back of the skull.
      const t = i * 2 / n - 1, a = Math.PI * t * (face ? .48 + .52 * t * t : 1)
      const u = a * 90
      xyz.push(x + Math.sin(a) * w, y, z + Math.cos(a) * d + (face ? relief(u, y) : 0))
      uv.push(.5 + MathUtils.clamp(u * 1.16 / 512, -.48, .48), 1 - (288 - y * 1.16) / 768)
      if (j) {
        const p = j * n + i, q = j * n + (i + 1) % n
        index.push(p - n, q - n, p, p, q - n, q)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(xyz), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

function relief(x: number, y: number) {
  const bell = (u: number) => Math.exp(-u * u)
  const sockets = bell((Math.abs(x) - 34) / 20) * bell(y / 16)
  const nose = bell(x / 11) * (18 * bell((y + 28) / 11) + 9 * bell((y + 7) / 23))
  return nose - 5 * sockets
}

function tailor() {
  const pieces: BufferGeometry[] = []
  const up = new Vector3(0, 1, 0), turn = new Quaternion()
  const joint = { part: 0 }
  function add(g: BufferGeometry, color: number, part = joint.part) {
    const c = new Color(color), count = g.getAttribute('position').count
    const tint = new BufferAttribute(new Float32Array(count * 4), 4)
    for (let i = 0; i < count; i++) tint.setXYZW(i, c.r, c.g, c.b, part)
    g.setAttribute('tint', tint)
    pieces.push(g)
  }
  const box = (c: number, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0, pitch = 0) =>
    add(new BoxGeometry(w, h, d).rotateZ(roll).rotateX(pitch).translate(x, y, z), c)
  const oval = (c: number, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0, n = 10) =>
    add(new SphereGeometry(1, n, Math.ceil(n / 2)).scale(w, h, d).rotateZ(roll).translate(x, y, z), c)
  function rod(c: number, x: number, y: number, z: number, X: number, Y: number, Z: number, r: number, end = r) {
    const v = new Vector3(X - x, Y - y, Z - z)
    add(new CylinderGeometry(end, r, v.length(), 10).applyQuaternion(turn.setFromUnitVectors(up, v.normalize()))
      .translate((x + X) / 2, (y + Y) / 2, (z + Z) / 2), c)
  }
  return { pieces, joint, add, box, oval, rod }
}
type Kit = ReturnType<typeof tailor>

function head({ add, oval, rod, box, joint }: Kit, id: Job) {
  const { hair, skin, stripe } = uniforms[id], broad = id === 'engineer' || id === 'watch' ? 5 : 0
  joint.part = 2
  add(loft([
    [-113, 1, 1, 55], [-110, 30, 30, 49], [-99, 51, 56, 33], [-79, 68 + broad, 77, 14],
    [-60, 74 + broad, 89, 5], [-44, 80 + broad, 94, 1], [-38, 82 + broad, 95], [-32, 84 + broad, 96],
    [-26, 85 + broad, 96], [-20, 86 + broad, 96], [-12, 86 + broad, 97], [0, 86 + broad, 98],
    [12, 87 + broad, 99], [25, 88 + broad, 100], [48, 86, 97], [74, 79, 89], [104, 57, 68], [120, 1, 1],
  ], true), milk, 3)
  oval(hair, 0, 45, -28, 99, 93, 93, 0, 18)
  oval(hair, 0, -2, -59, 86, 81, 57, 0, 14)
  for (const s of sides) {
    oval(skin, s * 88, -15, 0, 14, 28, 17, -s * .16)
    oval(0x9b5042, s * 97, -15, 6, 6, 17, 9)
    oval(hair, s * 78, 40, 23, 16, 51, 39, s * .18)
  }
  if (id === 'stores') {
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6
      oval(hair, 72 * Math.sin(a), 86 + 15 * Math.cos(a), 83 * Math.cos(a) - 6, 43, 53 + i % 4 * 3, 43)
    }
    for (const s of sides) add(new TorusGeometry(12, 2.5, 5, 14).translate(93 * s, -47, 6), stripe)
  } else if (id === 'fuel') {
    oval(hair, 0, 68, 0, 96, 65, 103, 0, 18)
    oval(stripe, 0, 103, -72, 50, 37, 46)
    oval(hair, 0, 130, -95, 61, 58, 60, 0, 16)
    for (const s of sides) {
      rod(soot, 84 * s, -10, 0, 110 * s, -10, 0, 36)
      rod(stripe, 110 * s, -10, 0, 116 * s, -10, 0, 23)
    }
    rod(steel, -113, -10, 0, -77, -50, 94, 4)
    rod(steel, -77, -50, 94, -43, -54, 110, 4)
    oval(soot, -43, -54, 110, 15, 9, 9)
  } else {
    oval(hair, -24, 86, 57, 77, 38, 56, .28, 16)
    oval(hair, 57, 74, 51, 44, 32, 44, -.6, 14)
    if (id === 'science') oval(hair, 0, -11, -68, 105, 117, 69, 0, 16)
    if (id !== 'watch') {
      const goggles = id === 'engineer', y = goggles ? 62 : 0
      box(soot, 0, y, 108, 24, 5, 6)
      for (const s of sides) {
        rod(soot, 61 * s, y, 103, 94 * s, y + 5, 0, goggles ? 10 : 2)
        if (goggles) rod(blue, 36 * s, y, 86, 36 * s, y, 109, 29)
        add(new TorusGeometry(27, goggles ? 6 : 2.6, 5, 24).translate(36 * s, y, 107), goggles ? stripe : soot)
      }
    }
  }
}

function suit({ add, oval, rod, box }: Kit, id: Job) {
  const { skin, coat, stripe } = uniforms[id], step = id === 'fuel' || id === 'watch' ? -1 : 1
  for (const s of sides) {
    const x = s * 135, z = step * s * 48, hip = 94 * s, knee = 114 * s
    add(loft([
      [99, 55, 60, z, x], [236, 68, 77, z - 10, x], [362, 78, 86, z * .7, x], [476, 74, 83, 24 + z / 2, knee],
      [516, 81, 93, 19 + z / 2, knee], [579, 79, 86, z / 2, knee], [735, 91, 104, z / 3, hip], [900, 98, 115, 0, hip],
    ]), blue)
    oval(slate, knee, 492, 89 + z / 2, 65, 90, 38)
    box(soot, s * 181, 714, z / 3, 47, 134, 128)
    box(slate, s * 187, 752, z / 3, 48, 46, 137)
    box(stripe, s * 212, 747, z / 3, 5, 14, 46)
    add(loft([
      [0, 66, 135, z + 50, x], [32, 71, 140, z + 50, x], [75, 68, 134, z + 48, x],
      [106, 65, 105, z + 23, x], [147, 70, 80, z, x], [207, 72, 80, z, x],
    ]), soot)
    oval(slate, x, 66, z + 117, 67, 38, 75)
    for (const y of [125, 172]) box(steel, x, y, z + 75, 93, 17, 24)
    rod(stripe, x, 194, z, x, 208, z, 82)
  }
  oval(blue, 0, 887, -10, 190, 129, 128, 0, 16)
  add(loft([
    [917, 178, 122], [1015, 150, 114], [1127, 151, 110], [1255, 188, 133, 5],
    [1340, 206, 126], [1402, 207, 103], [1437, 155, 83], [1461, 55, 60],
  ]), coat)
  add(loft([[941, 179, 125], [996, 164, 121]]), soot)
  box(steel, 0, 967, 125, 81, 47, 14)
  box(blue, 0, 967, 133, 45, 28, 5)
  rod(soot, 0, 998, 114, 0, 1255, 138, 6)
  rod(soot, 0, 1255, 138, 0, 1437, 85, 6)
  rod(skin, 0, 1420, 0, 0, 1560, 0, 58, 62)
  rod(blue, 0, 1428, 0, 0, 1483, 0, 111, 84)
  rod(stripe, 0, 1473, 0, 0, 1486, 0, 91, 85)
  for (const s of sides) {
    box(blue, 94 * s, 966, 109, 76, 80, 65)
    box(slate, 94 * s, 988, 143, 78, 31, 11)
    rod(stripe, s * 35, 1366, 119, s * 192, 1393, 61, 12)
    if (id === 'watch') for (let i = 0; i < 3; i++)
      box(stripe, s * (148 + i * 19), 1438 - i * 6, 3, 12, 13, 106, -s * .28)
  }
  box(blue, 85, 1277, 125, 91, 76, 29)
  box(milk, 85, 1281, 141, 78, 54, 5)
  box(stripe, 62, 1281, 145, 24, 54, 4)
  for (const y of [1276, 1290]) box(blue, 98, y, 145, 31, 6, 4)
  rod(soot, -87, 1284, 113, -87, 1284, 143, 43)
  rod(stripe, -87, 1284, 143, -87, 1284, 147, 34)
  box(milk, -87, 1284, 149, 15, 49, 5, -.59)
}

function arms({ rod, oval, box, joint }: Kit, id: Job) {
  const { coat, stripe, skin } = uniforms[id], glove = id === 'engineer' ? slate : skin
  for (const s of sides) {
    oval(coat, s * 201, 1358, 0, 79, 83, 91)
    rod(coat, s * 203, 1363, 0, s * 270, 1100, 12, 77, 60)
    rod(stripe, s * 220, 1296, 3, s * 226, 1272, 4, 76, 75)
    oval(blue, s * 270, 1100, 12, 63, 65, 65)
  }
  // The left hand supports a manifest, a sample tube or a ratchet. The officers rest it at the belt.
  const pad = id === 'stores' || id === 'fuel', tool = id === 'science' || id === 'engineer'
  const x = pad ? 132 : tool ? 245 : 103, y = pad ? 1138 : tool ? 1164 : 1026, z = pad ? 264 : tool ? 290 : 193
  rod(coat, 270, 1100, 12, x, y, z, 63, 42)
  oval(blue, x + 23, y, z - 31, 51, 53, 48)
  oval(glove, x, y, z, 51, 48, 41)
  if (pad) {
    box(soot, x - 112, y + 49, z, 240, 171, 19, 0, -.36)
    box(steel, x - 112, y + 49, z + 10, 209, 147, 6, 0, -.36)
    box(blue, x - 112, y + 49, z - 11, 219, 149, 6, 0, -.36)
    box(ice, x - 112, y + 49, z + 15, 54, 9, 5)
    for (let i = 0; i < 4; i++) oval(glove, x - 26, y + i * 18 - 24, z + 34 - i * 4, 33, 10, 12)
  } else if (tool) {
    rod(soot, x, y - 93, z, x, y + 95, z, 21)
    if (id === 'science') {
      rod(ice, x, y + 58, z, x, y + 173, z, 31)
      rod(steel, x, y + 161, z, x, y + 190, z, 34)
      rod(stripe, x, y + 54, z, x, y + 69, z, 34)
      for (let i = 0; i < 4; i++) box(blue, x, y + 86 + i * 16, z + 31, 19, 5, 3)
    } else {
      rod(steel, x, y + 81, z, x, y + 166, z, 14)
      rod(steel, x, y + 169, z - 21, x, y + 169, z + 22, 38)
      rod(soot, x, y + 169, z + 23, x, y + 169, z + 39, 19)
    }
    for (let i = 0; i < 4; i++) oval(glove, x - 14, y + i * 19 - 29, z + 30, 30, 11, 13)
  } else {
    for (let i = 0; i < 4; i++) oval(glove, x - 38, y + i * 18 - 32, z - 4, 47, 10, 14, .16)
  }
  joint.part = 1
  rod(coat, -270, 1100, 12, -270, 862, 12, 62, 42)
  rod(blue, -270, 890, 12, -270, 851, 12, 49, 44)
  rod(stripe, -270, 886, 12, -270, 877, 12, 50)
  box(soot, -270, 861, 55, 55, 42, 16)
  box(ice, -270, 861, 64, 34, 15, 4)
  oval(glove, -270, 809, 12, 43, 61, 24)
  oval(glove, -229, 801, 3, 14, 43, 15, .55)
  for (let i = 0; i < 4; i++) oval(glove, -270 + (i - 1.5) * 21, i === 0 ? 749 : 737, 12, 11, 45, 12, (i - 1.5) * .09)
}

/** The forearm turns at the elbow, the head at the neck. Boots stay planted through the turn. */
function resident(renderer: WebGLRenderer, person: Resident, kit: Kit, phase: number, crisis: Crisis) {
  const { id, x, z } = person, scale = uniforms[id].scale
  kit.add(new PlaneGeometry(820, 192).translate(0, 2050, 0), milk, 4)
  const pose = { value: new Vector3() }, gaze = { value: new Vector3() }, sign = { value: 0 }, shade = { value: new Color(1, 1, 1) }
  const material = paint({
    uniforms: { atlas: { value: atlas(renderer, person) }, pose, gaze, signYaw: sign, shade },
    vertexShader: `
      attribute vec4 tint;
      uniform vec3 pose, gaze, shade;
      uniform float signYaw;
      varying vec3 dye;
      varying vec2 printUV;
      varying float part;
      mat2 turn(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }
      void main() {
        vec3 p = position, n = normal;
        part = tint.w;
        printUV = uv;
        if (part == 4.) {
          p.xz = turn(-signYaw) * p.xz;
          printUV.y = 1. - (123. - uv.y * 118.) / 768.;
        } else {
          if (part == 1.) {
            p -= vec3(-270., 1100., 12.);
            mat2 lift = turn(-pose.y), wave = turn(pose.z);
            p.yz = lift * p.yz;
            p.xy = wave * p.xy;
            n.yz = lift * n.yz;
            n.xy = wave * n.xy;
            p += vec3(-270., 1100., 12.);
          } else if (part >= 2.) {
            mat2 pitch = turn(gaze.y), yaw = turn(-gaze.x);
            p.y += 85.;
            p.yz = pitch * p.yz;
            p.xz = yaw * p.xz;
            n.yz = pitch * n.yz;
            n.xz = yaw * n.xz;
            p += vec3(0., 1525., 12.);
            printUV.y -= gaze.z * 320. / 768.;
          }
          float weight = part > 0. ? 1. : smoothstep(980., 1120., p.y);
          mat2 swivel = turn(-.32 * gaze.x * weight);
          p.xz = swivel * p.xz;
          n.xz = swivel * n.xz;
          p.y += weight * pose.x;
        }
        float key = max(dot(n, vec3(-.44, .68, .58)), 0.);
        float rim = max(dot(n, vec3(.79, .37, -.48)), 0.);
        vec3 light = vec3(.35,.39,.47) + vec3(.85,.76,.61) * key + vec3(.18,.38,.56) * rim;
        dye = light * shade * (part == 3. ? vec3(1.) : tint.rgb) * (.6 + .4 * smoothstep(0., 1180., p.y));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: `
      uniform sampler2D atlas;
      varying vec3 dye;
      varying vec2 printUV;
      varying float part;
      void main() {
        vec3 c = dye;
        if (part > 2.5) c = texture2D(atlas, printUV).rgb * (part > 3.5 ? vec3(1.15) : dye);
        gl_FragColor = vec4(c, 1.);
      }`,
  })
  const mesh = new Mesh(mergeGeometries(kit.pieces), material)
  const facing = -Math.sign(x)
  mesh.scale.setScalar(scale / 1000)
  mesh.position.set(x, -1.28, z)
  mesh.rotation.y = facing * Math.PI / 2
  let greeted = -Infinity, close = false, last = 0
  return { mesh, update(v: Interior, time: number, near: Resident | undefined) {
    mesh.visible = v.station.habitat === person.habitat && !(crisis.active && v.ship.missions.light.departed(id))
    const here = near === person
    if (here && !close) greeted = time
    close = here
    if (!mesh.visible) return
    crisis.shade(id, shade.value)
    const dt = MathUtils.clamp(time - last, 0, .1), t = time + phase, age = time - greeted
    last = time
    const dx = (v.position.x - x) * facing, dz = v.position.z - z
    const yaw = Math.atan2(-facing * dz, Math.max(.1, dx))
    sign.value = yaw
    const turn = here ? MathUtils.clamp(yaw * .76, -.86, .86) : .14 * Math.sin(.63 * t)
    const pitch = here ? Math.atan2(1.61 * scale - 1.28 - v.position.y, Math.hypot(dx, dz)) : 0
    const nod = age < .625 ? .12 * Math.sin(Math.PI * age * 1.6) : 0
    gaze.value.x = MathUtils.damp(gaze.value.x, turn, 6, dt)
    gaze.value.y = MathUtils.damp(gaze.value.y, MathUtils.clamp(pitch, -.37, .4) + nod + .034 * Math.sin(t * 1.7), 8, dt)
    gaze.value.z = t % (4 + phase * .11) < .13 ? 1 : 0
    const wave = age < 2 ? MathUtils.smoothstep(age, 0, .55) * (1 - MathUtils.smoothstep(age, 1.28, 2)) : 0
    const rest = .23 + .08 * Math.sin(phase) + .05 * Math.sin(t)
    pose.value.set(4 * Math.sin(2.1 * t), MathUtils.lerp(rest, 2.85, wave), wave ? wave * (.08 + .13 * Math.sin(age * 14)) : 0)
  } }
}

export function* residents(renderer: WebGLRenderer, crisis: Crisis) {
  const root = new Group(), crew: ReturnType<typeof resident>[] = []
  for (const [i, person] of CREW.entries()) {
    const kit = tailor()
    suit(kit, person.id)
    yield
    arms(kit, person.id)
    head(kit, person.id)
    yield
    const member = resident(renderer, person, kit, i * 1.83, crisis)
    root.add(member.mesh)
    crew.push(member)
    yield
  }
  return { root, update(v: Interior, time: number) {
    const near = v.station.near
    for (const member of crew) member.update(v, time, near)
  } }
}
