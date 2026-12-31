import { BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, PlaneGeometry, SRGBColorSpace, TorusGeometry, type WebGLRenderer } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Interior } from '../sim/interior.ts'
import { belongings, cover, SUPPLY, wheelDamage, type Crisis } from './faraday.ts'
import { parts } from './hull.ts'
import { additive, paint } from './paint.ts'

type Kit = ReturnType<typeof parts>

const ink = 0x112339, slate = 0x354858, steel = 0x83949a, enamel = 0xe9e1d0, trim = 0xb9b9ac
const brass = 0xd4914c, cedar = 0x995534, teal = 0x157578, jade = 0x379b90, clay = 0xc36a43
// Finishes tagged by parts: deck inlay, upholstery, and lamps.
const deck = 0x647987, fabric = 0x283646, warm = 0xfff0ce, amber = 0xff9942, cool = 0x3fe3ff
const centre = -30.5, quarter = Math.PI / 2

function disc({ add }: Kit, c: number, x: number, y: number, z: number, r: number, h: number, sides = 20) {
  add(new CylinderGeometry(r, r, h, sides).translate(x, y, z), c)
}

/** Cushions with rolled edges, keeping the large flat faces unsegmented. */
function cushion({ add }: Kit, c: number, x: number, y: number, z: number, w: number, h: number, d: number, roll = 0) {
  const g = new BoxGeometry(1, 1, 1, 3, 3, 3), p = g.attributes.position!, n = g.attributes.normal!
  const r = Math.min(.065, .42 * Math.min(w, h, d))
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i), b = p.getY(i), e = p.getZ(i)
    const u = Math.abs(a) > .4 ? a : 0, v = Math.abs(b) > .4 ? b : 0, t = Math.abs(e) > .4 ? e : 0
    const l = Math.hypot(u, v, t)
    n.setXYZ(i, u / l, v / l, t / l)
    p.setXYZ(i, Math.sign(a) * (w / 2 - r) + r * u / l, Math.sign(b) * (h / 2 - r) + r * v / l, Math.sign(e) * (d / 2 - r) + r * t / l)
  }
  add(g.rotateZ(roll).translate(x, y, z), c)
}

function lounge(kit: Kit) {
  const { box, add } = kit
  box(deck, 0, -1.33, centre, 11.6, .1, 12)
  box(slate, 0, 2.67, centre, 11.6, .14, 12)
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) {
      const z = centre + t * 3.825
      box(ink, s * 5.86, .66, z, .12, 3.92, 4.35)
      box(enamel, s * 5.74, .44, z, .16, 3.45, 4.29)
      box(slate, s * 5.63, .49, z, .1, 2.37, 3.83)
      for (let i = -10; i <= 10; i++)
        box(i % 3 ? cedar : 0xaf6941, s * 5.55, .49, z + .18 * i, .09, 2.3, .144)
      box(brass, s * 5.48, 1.59, z, .09, .11, 3.9)
      box(warm, s * 5.46, 1.52, z, .04, .035, 3.74)
      box(trim, s * 5.33, 2.21, z, 1.26, .18, 4.32, -s * .68)
      box(enamel, s * 5.42, -1.07, z, .78, .42, 4.31)
      box(ink, s * 5.45, .6, z - t * 2.09, .74, 3.8, .16)
      box(t < 0 ? warm : amber, s * 5.07, .42, z - t * 2.09, .025, 2.7, .042)
    }
    for (let i = 0; i < 6; i++) {
      const z = -25.5 - 2 * i
      box(trim, 2.9 * s, 2.58, z, 5.78, .07, 1.97)
      box(enamel, 3.72 * s, 2.51, z, 1.73, .14, 1.94)
      box(ink, 3.51 * s, 2.43, z, .42, .05, 1.92)
      box(warm, 3.51 * s, 2.4, z, .24, .025, 1.69)
      box(cedar, 4.72 * s, 2.46, z, .27, .19, 1.99)
    }
    box(ink, s * 1.27, 2.53, centre, .24, .06, 12)
    box(amber, s * 1.27, 2.49, centre, .032, .025, 12)
  }
  // Concentric acoustic baffles above the intersection, echoed in the deck.
  for (const [r, y, h, c] of [[2.34, 2.48, .16, ink], [2.28, 2.408, .045, brass], [2.2, 2.38, .04, warm],
    [2.1, 2.35, .036, slate], [1.97, 2.325, .036, teal], [1.8, 2.299, .034, ink], [1.76, 2.28, .026, enamel],
    [1.44, 2.26, .028, trim], [1.38, 2.24, .028, warm]] as const) disc(kit, c, 0, y, centre, r, h, 64)

  // A continuous low sill, with no central bar across the planet.
  const z = -36.41
  box(ink, 0, -1.06, z, 11.6, .48, .26)
  box(slate, 0, 2.37, z, 11.6, .5, .26)
  for (const s of [-1, 1]) {
    box(ink, 5.53 * s, .65, z, .56, 3.32, .24)
    for (const t of [-1, 1]) {
      box(slate, s * 5.21, .65 + t * 1.43, z, .97, .68, .28, -s * t * Math.PI / 4)
      box(trim, s * 5.21, .65 + t * 1.43, z + .16, .95, .63, .055, -s * t * Math.PI / 4)
    }
    box(ink, s * 2.94, .65, z, .12, 3.13, .22)
    box(steel, s * 2.94, .65, z + .12, .074, 3.12, .056)
    for (const y of [-.79, 2.09]) box(brass, s * 2.94, y, z + .14, .19, .23, .065)
  }
  box(enamel, 0, 2.23, z + .18, 10.37, .27, .19)
  box(ink, 0, 2.29, z + .28, 9.91, .062, .045)
  box(cedar, 0, -.825, z + .14, 10.35, .09, .41)
  box(amber, 0, -.893, z + .32, 10.22, .025, .04)
  add(new CylinderGeometry(.027, .027, 10.53, 12).rotateZ(quarter).translate(0, -.59, z + .2), brass)
  for (const x of [-5.16, -2.94, 2.94, 5.16]) box(slate, x, -.69, z + .2, .04, .22, .052)
}

function garden(kit: Kit, x: number, z: number, height: number) {
  const { add } = kit
  disc(kit, slate, x, -1.19, z, .34, .18)
  add(new CylinderGeometry(.46, .36, .51, 24).translate(x, -.89, z), enamel)
  disc(kit, brass, x, -.66, z, .464, .046)
  disc(kit, ink, x, -.631, z, .422, .019)
  // Curled blades with a central crease. The outer leaves fold back over the pot.
  for (let i = 0; i < 22; i++) {
    const g = new PlaneGeometry(1, 1, 2, 5), p = g.attributes.position!
    const a = i * 2.4 + z, spread = .12 + i * .021
    for (let j = 0; j < p.count; j++) {
      const t = Math.floor(j / 3) / 5, edge = j % 3 - 1
      const w = Math.sin(t * Math.PI) * .112
      p.setXYZ(j, w * edge, height * t * (1.34 - .08 * Math.cos(i * 6.9) - (.26 + .043 * i) * t) + w * Math.abs(edge) * .38,
        spread * (.24 + .76 * t * t))
    }
    g.computeVertexNormals()
    const ids = Array.from(g.index!.array)
    g.setIndex(ids.concat([...ids].reverse()))
    add(g.rotateY(a).translate(x, -.63, z), [0x519356, 0x106654, 0xa2bd57, 0x338462, 0x286955][i % 5]!)
  }
}

function seating(kit: Kit, s: number, z: number) {
  const { box, add } = kit
  box(ink, 4.94 * s, -1.09, z, 1.06, .37, 2.07)
  box(brass, 4.405 * s, -.95, z, .034, .062, 2.04)
  for (let i = -1; i <= 1; i++) {
    cushion(kit, teal, 4.82 * s, -.825, z + .633 * i, .99, .195, .62)
    cushion(kit, jade, 5.19 * s, -.408, z + .633 * i, .23, .72, .62, -s * .17)
  }
  for (const t of [-1, 1]) cushion(kit, fabric, 4.89 * s, -.73, z + 1.01 * t, 1.05, .49, .15)
  cushion(kit, clay, 4.96 * s, -.492, z + .64, .23, .5, .47, -s * .45)
  const x = s * 4.016
  disc(kit, slate, x, -1.247, z, .29, .066)
  disc(kit, brass, x, -.925, z, .048, .63)
  disc(kit, cedar, x, -.587, z, .341, .06, 32)
  box(enamel, x, -.537, z - .084, .27, .037, .18, 0, 0, .23)
  box(s < 0 ? clay : teal, x, -.514, z - .084, .278, .01, .19, 0, 0, .23)
  disc(kit, enamel, x, -.49, z + .14, .052, .134)
  disc(kit, 0x582e1d, x, -.422, z + .14, .044, .003)
  add(new TorusGeometry(.033, .008, 5, 12).translate(x + .055, -.49, z + .14), enamel)
}

function wing(kit: Kit, s: number) {
  const { box } = kit
  const light = s < 0 ? amber : cool, accent = s < 0 ? clay : teal
  box(deck, 6.4 * s, -1.33, centre, 1.2, .1, 3.3)
  box(slate, 6.4 * s, 2.01, centre, 1.2, 1.2, 3.3)
  box(warm, 6.4 * s, 1.408, centre, .46, .04, 2.98)
  box(deck, 10.5 * s, -1.33, centre, 7, .1, 8)
  box(slate, 10.5 * s, 2.66, centre, 7, .12, 8)
  box(slate, 14.06 * s, .66, centre, .12, 3.91, 8)
  box(ink, 13.95 * s, .31, centre, .15, 3.18, 3.34)
  for (const t of [-1, 1]) {
    const z = centre + 1.65 * t
    box(teal, 6.4 * s, .66, z + .06 * t, 1.2, 3.91, .12)
    box(enamel, 6.94 * s, .66, centre + 2.825 * t, .12, 3.91, 2.35)
    for (const x of [5.77, 7.03]) {
      box(accent, x * s, .1, z + t * .06, .25, 2.76, .2)
      box(light, x * s, .1, z - t * .055, .074, 2.49, .03)
      box(steel, x * s, 1.26, z - t * .12, .26, .12, .54, 0, t * .78)
    }
    const edge = centre + 4 * t
    box(trim, 10.5 * s, .66, edge + .06 * t, 7.1, 3.91, .12)
    box(ink, 10.5 * s, 2.01, edge - .34 * t, 7, .81, .68)
    box(accent, 10.5 * s, 1.75, edge - .68 * t, 7, .17, .05)
    box(warm, 10.5 * s, 1.598, edge - .52 * t, 6.81, .03, .14)
    box(enamel, 13.88 * s, .37, centre + 2.79 * t, .24, 3.29, 2.24)
    box(light, 13.8 * s, .35, centre + 1.61 * t, .065, 2.93, .046)
    for (let i = 0; i < 4; i++) {
      const col = centre + t * (2.03 + i * .47)
      box(i % 2 ? trim : steel, 13.67 * s, .22, col, .23, 2.91, .452)
      box(slate, 13.54 * s, .09, col, .036, .38, .082)
      box(brass, 13.515 * s, .09, col, .03, .24, .034)
      for (let j = 0; j < 3; j++) box(ink, 13.548 * s, 1.29 + .06 * j, col, .024, .023, .26)
    }
    for (let i = 0; i < 5; i++) {
      const x = (7.7 + 1.4 * i) * s
      box(enamel, x, 2.54, centre + 1.99 * t, 1.37, .13, 3.95)
      box(slate, x, 2.45, centre + 1.57 * t, 1.38, .081, .79)
      box(s < 0 ? warm : 0xd7f0ff, x, 2.398, centre + 1.57 * t, 1.22, .028, .51)
    }
  }
}

function quarters(kit: Kit) {
  const { add, box } = kit
  // Four berths. Privacy screens bunch up at the foot of the occupied bunks.
  for (const x of [-11.47, -8.93]) {
    box(ink, x, .14, -34.42, 2.5, 2.84, .16)
    for (const s of [-1, 1]) box(trim, x + s * 1.21, .14, -33.96, .09, 2.84, 1.08)
    for (const y of [-1.02, .22]) {
      box(cedar, x, y, -33.96, 2.39, .14, 1.05)
      box(brass, x, y, -33.43, 2.29, .029, .028)
      cushion(kit, enamel, x, y + .15, -33.93, 2.27, .16, .88)
      cushion(kit, 0xf0d4ad, x - .8, y + .29, -33.94, .46, .15, .66, -.14)
      cushion(kit, y < 0 ? jade : clay, x + .21, y + .23, -33.936, 1.49, .13, .92)
      box(warm, x - .74, y + .72, -34.299, .57, .07, .08)
      const width = x < -10 && y > 0 ? 2.21 : .52
      for (let i = 0; i < 10; i++) {
        const d = width / 10
        box(i % 2 ? teal : 0x20676c, x + 1.14 - (i + .5) * d, y + .642, -33.389, d + .023, 1.1, .045, 0, 0, (i % 2 ? .18 : -.18))
      }
    }
    box(enamel, x, 1.505, -33.96, 2.43, .14, 1.05)
    for (let j = 0; j < 2; j++) {
      const at = x - .57 + j * 1.14
      box(slate, at, -.743, -26.96, 1.1, 1.07, .86)
      for (let i = 0; i < 3; i++) {
        const y = -1.016 + i * .32
        box(trim, at, y, -27.407, 1.06, .29, .081)
        box(ink, at, y, -27.455, .34, .058, .042)
      }
      for (let i = 0; i < 2; i++) {
        const y = .098 + i * .73
        box(i === j ? clay : enamel, at, y, -26.926, .93, .47, .64)
        for (const t of [-1, 1]) box(slate, at + t * .33, y, -26.926, .067, .486, .66)
        box(ink, at, y, -27.257, .25, .138, .031)
        box(amber, at, y, -27.275, .17, .025, .017)
      }
    }
    for (const y of [-.18, .55]) box(cedar, x, y, -26.97, 2.53, .071, .94)
  }
  for (const x of [-10.37, -10.03]) disc(kit, steel, x, -.28, -33.308, .03, 2)
  for (let i = 0; i < 6; i++)
    add(new CylinderGeometry(.024, .024, .36, 8).rotateZ(quarter).translate(-10.2, -1.07 + .32 * i, -33.308), brass)
}

function lab(kit: Kit) {
  const { box, add } = kit
  for (const t of [-1, 1]) {
    const z = centre + 3.445 * t
    box(slate, 10.4, -.746, z, 5.94, 1.068, 1)
    box(enamel, 10.4, -.22, z, 6.01, .1, 1.113)
    box(teal, 10.4, -.272, z - t * .547, 6, .045, .046)
    box(ink, 10.4, .72, z + .51 * t, 5.94, 1.73, .072)
    for (let i = 0; i < 6; i++) {
      const x = 7.95 + .98 * i
      box(trim, x, -.744, z - .502 * t, .943, .84, .07)
      box(slate, x, -.445, z - .55 * t, .43, .044, .049)
      box(i % 2 ? cool : amber, x + .335, -.445, z - .548 * t, .06, .044, .043)
      if (t < 0) {
        // Field cores in the cartridge rack, colour coded by depth.
        box(steel, x, .756, z + .31 * t, .905, 1.34, .24)
        for (let j = -1; j <= 1; j++) {
          const at = x + j * .25
          disc(kit, [brass, trim, clay, steel][(i + j + 1) % 4]!, at, .68, z, .093, 1.09, 12)
          for (const y of [.15, .89, 1.19]) disc(kit, y < .8 ? ink : enamel, at, y, z, .11, .073, 12)
        }
        box(slate, x, .38, z + .11, .93, .085, .08)
        box(cool, x, 1.36, z, .71, .034, .1)
      } else {
        const rock = [0x568b8b, 0xbf7945, 0x7488ae][i % 3]!
        disc(kit, steel, x, -.056, z, .415, .228)
        disc(kit, cool, x, .063, z, .356, .036)
        disc(kit, slate, x, .117, z, .32, .09)
        disc(kit, teal, x, 1.011, z, .397, .169)
        disc(kit, warm, x, .915, z, .314, .034)
        box(steel, x, 1.266, z, .22, .622, .23)
        for (const dir of [-1, 1]) disc(kit, steel, x + dir * .31, .54, z + .22, .037, .818, 8)
        for (let j = -1; j <= 1; j++) {
          const h = .32 + .19 * Math.cos(5 * i + j)
          add(new CylinderGeometry(.073, .116, h, 5).rotateZ(-j * .33).translate(x + .116 * j, .157 + h / 2, z), rock)
          add(new CylinderGeometry(.002, .074, .1, 5).rotateZ(-j * .33).translate(x + j * (.135 + .16 * h), .201 + h, z), i % 2 ? brass : jade)
        }
        add(new TorusGeometry(.334, .01, 4, 24).rotateX(quarter).translate(x, .41, z), cool)
      }
    }
  }
}

const ports = ['Aurora', 'Selene', 'Meridian', 'Borealis']

/** One sheet for the whole wheel. The station name changes by selecting a row, with no texture upload on arrival. */
function artwork(renderer: WebGLRenderer, faraday = false) {
  const page = document.createElement('canvas')
  page.width = page.height = 1024
  const c = page.getContext('2d')!
  c.fillStyle = '#091929'
  c.fillRect(0, 0, 1024, 1024)
  c.textAlign = 'center'
  const title = (row: number, name: string, sub: string, color: string) => {
    const y = row * 128
    c.fillStyle = '#fffaee'
    c.font = 'bold 57px sans-serif'
    c.fillText(name, 256, y + 67, 453)
    c.fillStyle = color
    c.font = 'bold 29px sans-serif'
    c.fillText(sub, 256, y + 106, 440)
    c.fillRect(9, y + 18, 6, 92)
    c.fillRect(497, y + 18, 6, 92)
  }
  if (faraday) title(0, 'FARADAY', 'JUPITER   /   ORBITAL STATION', '#ffe6ad')
  else ports.forEach((name, i) => title(i, name.toUpperCase(), ['EARTH', 'MOON', 'MARS', 'EUROPA'][i]! + '   /   ORBITAL STATION', '#ffe6ad'))
  title(4, 'Crew quarters', faraday ? 'MUSTER A' : 'RESUPPLY', '#ffb361')
  title(5, 'Research lab', faraday ? 'MUSTER B' : 'EXPEDITIONS', '#59edee')
  title(6, 'Docking spine', 'TRANSFER LIFT', '#ffcf7e')
  title(7, 'Observation', faraday ? 'CONTROL' : 'LOUNGE', '#59edee')

  // Sunset print by the bunks and a polar plot behind the research lead.
  c.translate(512, 0)
  const sky = c.createLinearGradient(0, 0, 0, 365)
  sky.addColorStop(0, '#154159')
  sky.addColorStop(.55, '#dc755a')
  sky.addColorStop(1, '#ffc86d')
  c.fillStyle = sky
  c.fillRect(0, 0, 512, 512)
  c.fillStyle = '#ffdea3'
  c.beginPath()
  c.arc(328, 191, 94, 0, Math.PI * 2)
  c.fill()
  for (const [i, color] of ['#b65e44', '#733d41', '#423342', '#15293a'].entries()) {
    c.fillStyle = color
    c.beginPath()
    c.moveTo(0, 512)
    for (let x = 0; x <= 512; x += 8)
      c.lineTo(x, 227 + 60 * i + 37 * Math.sin(x * .016 + i * 4) + 10 * Math.cos(x * .047 + i) + 5 * Math.sin(x * .33))
    c.lineTo(512, 512)
    c.fill()
  }
  c.translate(256, 768)
  c.lineWidth = 2
  for (let i = 1; i <= 8; i++) {
    c.strokeStyle = '#34586e'
    c.beginPath()
    c.arc(0, 0, 28 * i, 0, 2 * Math.PI)
    c.stroke()
  }
  for (let i = 0; i < 72; i++) {
    c.rotate(Math.PI / 36)
    c.fillStyle = i % 6 ? '#72a6ae' : '#f8aa49'
    c.fillRect(-1, 200, 2, i % 6 ? 8 : 32)
  }
  for (const s of [-1, 1]) {
    c.strokeStyle = s < 0 ? '#fea543' : '#6cfdf0'
    c.lineWidth = 4
    c.beginPath()
    c.ellipse(0, 0, 213, 78, s * .55, 0, Math.PI * 2)
    c.stroke()
    c.fillStyle = c.strokeStyle
    c.beginPath()
    c.arc(182 * s, 111, 11, 0, Math.PI * 2)
    c.fill()
  }
  if (faraday) {
    // Cracked faces: a few dead strips and splintered corners, clear of the words that show the way
    c.setTransform(1, 0, 0, 1, 0, 0)
    for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) {
      const side = (i + j) % 2, x = side ? 505 : 7, y = i * 128 + 14 + 42 * j, reach = (side ? -1 : 1) * (26 + 19 * ((i * 5 + j * 3) % 4))
      c.fillStyle = '#04080d'
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(x + reach, y + 7 + 5 * j)
      c.lineTo(x + reach * .4, y + 13)
      c.lineTo(x, y + 27)
      c.fill()
    }
  }
  const map = new CanvasTexture(page)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  renderer.initTexture(map)
  return map
}

function directory(map: CanvasTexture, { box }: Kit) {
  const panels: PlaneGeometry[] = []
  function sign(row: number, x: number, y: number, z: number, w: number, h: number, yaw: number) {
    const g = new PlaneGeometry(w, h).rotateY(yaw).translate(x, y, z)
    const uv = g.attributes.uv!, art = row >= 8, size = art ? 512 : 128
    for (let i = 0; i < uv.count; i++) uv.setXY(i, ((art ? 512 : 0) + 4 + 504 * uv.getX(i)) / 1024,
      1 - ((row % 8) * size + 4 + (size - 8) * (1 - uv.getY(i))) / 1024)
    panels.push(g)
  }
  // Wayfinding is hung on the lift side of the junction. Read it from either direction.
  const z = -28.02
  box(ink, 0, 1.825, z, 6.56, .61, .14)
  box(brass, 0, 1.518, z, 6.53, .028, .12)
  sign(0, 0, 1.825, z + .074, 2.15, .54, 0)
  sign(6, 0, 1.825, z - .074, 2.15, .54, Math.PI)
  for (const s of [-1, 1]) {
    box(steel, s * 2.59, 2.3, z, .045, .43, .056)
    const room = s < 0 ? 4 : 5
    for (const t of [-1, 1]) {
      sign(room, s * 2.07, 1.825, z + t * .074, 1.88, .478, t < 0 ? Math.PI : 0)
      box(s < 0 ? amber : cool, s * 3.147, 1.825 + t * .063, z, .193, .042, .16, -s * t * .76)
    }
    sign(room, 5.79 * s, 1.935, centre, 2.95, .741, -s * quarter)
    sign(7, 7.01 * s, 1.935, centre, 2.95, .741, s * quarter)
    sign(room, 13.86 * s, 1.47, centre, 2.43, .61, -s * quarter)
    sign(s < 0 ? 8 : 9, 13.86 * s, -.02, centre, 3.08, 2.22, -s * quarter)
  }
  // The watch officer's reference display.
  box(ink, 5.26, .31, -34, .49, 1.29, 1.64)
  box(steel, 5.015, .31, -34, .075, 1.2, 1.47)
  sign(9, 4.971, .31, -34, 1.33, 1.07, -quarter)
  for (let i = 0; i < 7; i++) box(i < 4 ? cool : amber, 4.96, -.272, -34.42 + i * .14, .048, .036, .081)

  return new Mesh(mergeGeometries(panels), paint({
    uniforms: { sheet: { value: map }, row: { value: 0 }, level: { value: 1 } },
    vertexShader: `
      uniform float row;
      varying vec2 st;
      void main() {
        st = uv;
        if (uv.x < .5 && uv.y > .875) st.y -= row * .125;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      uniform sampler2D sheet;
      uniform float level;
      varying vec2 st;
      void main() {
        gl_FragColor = vec4(texture2D(sheet,st).rgb * (st.x < .5 ? 1.65 : .79) * level,1.);
      }`,
  }))
}

const eye = `
  mat4 m = modelViewMatrix;
  vec3 eye = -(m[3].xyz * mat3(m)) / dot(m[0].xyz,m[0].xyz);
  ray = at - eye;
  gl_Position = projectionMatrix * m * vec4(at,1.);`

/** Faraday compiles its emergency lighting into copies of these. Every other station keeps the plain program. */
function finish(crisis?: Crisis) {
  return paint({
    uniforms: { time: { value: 0 }, ...crisis?.uniforms }, ...(crisis && { defines: { FARADAY: '' } }),
    vertexShader: `
      #ifdef FARADAY
      uniform vec4 harm;
      attribute vec3 pivot;
      #endif
      attribute vec4 tint;
      varying vec4 coat;
      varying vec3 at, n, ray;
      varying vec2 st;
      uniform float time;
      void main() {
        at = position;
        coat = tint;
        n = normal;
        st = uv;
        // The six optical heads run in sequence.
        if (tint.w == 5. && position.x > 7. && abs(position.y-.41) < .02)
          at.y += .182 * sin(time * 1.7 + floor(position.x - .4));
        #ifdef FARADAY
        if (tint.w < -2.5 && harm.w > 0.) {
          // Loose things leave the furniture as the spin runs down.
          float t = time * .3 + pivot.x * 5., a = harm.w * 1.3 * sin(t), b = harm.w * .8 * sin(t * .7 + pivot.z);
          mat2 yaw = mat2(cos(a),sin(a),-sin(a),cos(a)), roll = mat2(cos(b),sin(b),-sin(b),cos(b));
          vec3 q = position - pivot;
          q.xz = yaw * q.xz;
          q.xy = roll * q.xy;
          n.xz = yaw * n.xz;
          n.xy = roll * n.xy;
          at = pivot + q + harm.w * vec3(.1*sin(t*.8),.5+.22*sin(t*.6+pivot.z),.1*cos(t*.9));
        }
        #endif
        ${eye}
      }`,
    fragmentShader: `
      varying vec4 coat;
      varying vec3 at, n, ray;
      varying vec2 st;

      #ifdef FARADAY
      ${SUPPLY}
      float beam(vec3 to, vec3 N, float soft) {
        float d = dot(to,to);
        return (.14+max(0.,dot(N,to))/sqrt(d+.01))/(soft+d);
      }
      /** The ring over the junction, the two passages and the muster points run on batteries. Jupiter does the rest. */
      vec3 emergency(vec3 p, vec3 N, float wing) {
        vec3 light = vec3(.045,.09,.2)*(.5+.6*N.y*N.y+.3*N.y), q = vec3(abs(p.x),p.y,p.z), M = vec3(N.x*sign(p.x),N.yz);
        light += RED*mood.x*((1.-wing)*3.6*beam(vec3(0.,2.1,0.)-p,N,1.6) + 1.3*beam(vec3(6.4,1.25,0.)-q,M,.5));
        light += GO*.95*wing*beam(vec3(11.7,1.75,0.)-q,M,.9);
        float d = p.z+5.9;
        light += TEA*mood.z*(1.-wing)*(.11+1.2*max(0.,dot(N,vec3(0.,-.42,-.907))))/(1.+.05*d*d);
        return light;
      }
      #endif
      float stripe(float d, float halfWidth, float aa) {
        return 1. - smoothstep(halfWidth-aa,halfWidth+aa,abs(d));
      }
      vec3 floorLight(vec2 p, vec3 view) {
        vec2 a = abs(p);
        vec2 grid = abs(fract(p / 1.5 + .5) - .5) * 1.5;
        float r = length(p), aa = .001 + .6 * fwidth(r);
        float joint = stripe(min(grid.x,grid.y),.009,aa);
        vec3 rail = p.x < 0. ? vec3(.91,.42,.12) : vec3(.04,.62,.65);
        vec3 base = vec3(.105,.142,.17);
        float edge = min(a.x, a.y);
        float lane = stripe(edge-1.11,.029,aa) * smoothstep(2.35,2.44,r);
        if (a.x > 7.) {
          base *= p.x < 0. ? vec3(1.7,1.02,.68) : vec3(1.1,1.43,1.53);
          base *= 1. - .43*smoothstep(2.42,3.,a.y) - .32*smoothstep(12.6,13.8,a.x);
          lane *= 1. - smoothstep(11.9,12.12,a.x);
        } else {
          base *= 1. - .46*smoothstep(3.43,4.52,a.x)*smoothstep(1.54,2.8,a.y);
          base *= 1. - .37*smoothstep(5.52,6.,a.y);
        }
        base *= 1. - .53*joint;
        base = mix(base,vec3(.034,.061,.084),stripe(r-2.17,.23,aa));
        base = mix(base,rail,.81 * max(lane,stripe(r-2.31,.024,aa)));
        base += vec3(.41,.25,.114) * stripe(r-2.04,.015,aa);
        vec3 ring = vec3(1.,.79,.52), pane = vec3(.08,.14,.18);
        #ifdef FARADAY
        float on = wheel(vec2(p.x,p.y-30.5)), wing = smoothstep(5.8,7.2,a.x);
        base = mix(base*emergency(vec3(p.x,-1.28,p.y),vec3(0.,1.,0.),wing)*1.7,base,on);
        // Chevrons glow in the floor. They lead out to the posts, and back to the lift once the order is given.
        bool wide = a.x > 2.55 && a.y < .6;
        if (supply.z < 1. && (wide || a.y > 2.55 && a.x < .6)) {
          float way = supply.w > .5 ? -1. : 1., s = (wide ? a.x : -p.y)*way, side = wide ? a.y : a.x;
          float mark = (s+side*.8)/.78, soft = .004+.7*fwidth(mark);
          float chevron = stripe(fract(mark)-.5,.13,soft)*(1.-smoothstep(.34,.36,side))*(1.-smoothstep(.12,.5,soft));
          chevron *= abs(1.-2.*supply.w)*(1.-supply.z)*(.22+.78*pow(.5+.5*sin(s*1.5-mood.y),3.));
          base += mix(vec3(.62,.27,.06),GO*.8,supply.w)*chevron*(wide ? 1.-smoothstep(11.6,12.1,a.x) : 1.);
        }
        ring = mix(RED*1.5*mood.x,ring,on);
        pane = mix(TEA*.27*mood.z,pane,on);
        #endif
        // Blurred reflection of the diffuser and the illuminated window on the satin floor.
        vec2 reflected = p - view.xz * (3.53 / max(.06,view.y));
        float d = length(reflected);
        float light = .12/(1.+8.*(d-2.2)*(d-2.2)) + .065/(1.+.65*d*d);
        base += light * ring;
        float window = 1. - smoothstep(4.5,6.6,abs(reflected.x));
        base += pane * window * (1.-smoothstep(-8.,-4.,reflected.y));
        return base;
      }
      void main() {
        vec3 V = -normalize(ray);
        if (coat.w < -.5 && coat.w > -1.5) {
          gl_FragColor = vec4(floorLight(at.xz + vec2(0.,30.5),V),1.);
          return;
        }
        #ifdef FARADAY
        float on = wheel(at.xz);
        #else
        const float on = 1.;
        #endif
        if (coat.w > .5) {
          vec3 lamp = coat.rgb;
          #ifdef FARADAY
          // White lamps go out, except the ring and the strips in the passages. Accents stay on the battery.
          vec2 q = vec2(abs(at.x),at.z+30.5);
          bool white = min(lamp.r,min(lamp.g,lamp.b)) > .4, spare = q.x < 2.4 && abs(q.y) < 2.4 && at.y > 2.2 || q.x > 6.1 && q.x < 6.7 && at.y > 1.3;
          // The middle of the ring only smoulders.
          float heart = q.x < 2.4 ? mix(.1,1.,smoothstep(.75,1.5,length(q))) : 1.;
          lamp = mix(white ? spare ? RED*1.25*mood.x*heart : lamp*.012 : lamp*.3,lamp,spare ? smoothstep(.14,1.,on) : on);
          #endif
          gl_FragColor = vec4(lamp,1.);
          return;
        }
        vec3 N = normalize(n);
        float x = abs(at.x), z = abs(at.z+30.5);
        float wing = smoothstep(5.8,7.2,x);
        vec3 hue = mix(vec3(1.,.79,.55),vec3(.63,.89,1.),smoothstep(5.8,7.2,at.x));
        vec3 ceiling = vec3(mix(-at.x,0.,wing),2.42-at.y,-(at.z+30.5)*(1.-.64*wing));
        float key = max(0.,dot(N,normalize(ceiling+vec3(0.,.01,0.))));
        float up = .5+.5*N.y;
        vec3 light = vec3(.34,.44,.55)*(.42+.51*up) + hue*(.17+.54*key+.18*up);
        // Spill from the window and from recessed strips above the benches.
        float daylight = (1.-wing)*(1.-smoothstep(-36.5,-30.,at.z));
        light += vec3(.38,.6,.84)*daylight*(.21+max(0.,-N.z));
        float wall = mix(smoothstep(4.4,5.55,x),smoothstep(2.37,3.8,z),wing);
        float dy = at.y - 1.48;
        light += hue * wall * (.12+.82/(1.+8.*dy*dy));
        #ifdef FARADAY
        light = mix(emergency(vec3(at.x,at.y,at.z+30.5),N,wing),light,on);
        #endif
        float falloff = .58+.42*smoothstep(-1.32,-.27,at.y);
        vec3 color = coat.rgb * light * falloff;
        vec2 edge = min(st,1.-st)/max(fwidth(st),vec2(.0001));
        float bevel = 1.-smoothstep(.0,1.33,min(edge.x,edge.y));
        color += (.009+.052*coat.rgb)*bevel*(.3+up)*(.3+.7*on);
        float grazing = 1.-abs(dot(V,N));
        color += vec3(.038,.054,.064) * grazing*grazing * (.44+up)*(.22+.78*on);
        gl_FragColor = vec4(color,1.);
      }`,
  })
}

/** Only the reflected light is drawn here. The view through the pane belongs to the sky. */
const glass = (crisis?: Crisis) => paint({
  ...additive,
  uniforms: { time: { value: 0 }, ...crisis?.uniforms }, ...(crisis && { defines: { FARADAY: '' } }),
  vertexShader: `
    varying vec3 ray, at;
    void main() {
      at = position;
      ${eye}
    }`,
  fragmentShader: `
    varying vec3 ray, at;
    #ifdef FARADAY
    uniform float time;
    ${SUPPLY}
    float hash(vec2 q) { return fract(sin(dot(q,vec2(43.7,67.3)))*934.83); }
    float grain(vec2 q) {
      vec2 i = floor(q), f = fract(q);
      f *= f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
    }
    /** Hairlines run out from a strike in the corner of the outer pane. */
    float cracks(vec2 q) {
      float r = length(q);
      if (r > 1.15) return 0.;
      float a = atan(q.y,q.x)*1.7507+.05*sin(r*9.)+.03*sin(r*37.), id = floor(a), reach = .35+.8*hash(vec2(id,3.));
      float soft = fwidth(r)+.0015, across = abs(fract(a)-.5)*r/1.7507;
      float line = (1.-smoothstep(.0012,.0012+soft,across))*(1.-smoothstep(reach*.75,reach,r))*smoothstep(.012,.05,r);
      float band = abs(r-.13-.2*hash(vec2(id,8.))-.03*fract(a));
      line = max(line,.6*(1.-smoothstep(.001,.001+soft,band)));
      return min(line,.0045/soft)+.35*exp(-30.*r);
    }
    #endif
    void main() {
      vec3 r = normalize(ray);
      float edge = 1.-smoothstep(1.05,1.51,abs(at.y-.65));
      float silver = (1.-edge)*.034+.046*pow(1.-abs(r.z),3.);
      vec3 glass = vec3(.57,.84,1.)*silver;
      if (r.y > .025) {
        vec2 light = at.xz + vec2(r.x,-r.z) * ((2.42-at.y)/r.y);
        float lamp = abs(abs(light.x)-3.51);
        float span = smoothstep(-36.5,-36.1,light.y)*(1.-smoothstep(-25.,-24.5,light.y));
        #ifdef FARADAY
        float on = wheel(vec2(0.,-34.));
        span *= on;
        float ring = abs(length(light+vec2(0.,30.5))-2.2);
        glass += RED*.05*mood.x*(1.-on)*(1.-smoothstep(.04,.3,ring));
        #endif
        glass += vec3(.043,.033,.019) * span * (1.-smoothstep(.05,.24,lamp));
      }
      #ifdef FARADAY
      glass += vec3(.75,.68,.55)*cracks(at.xy-vec2(-4.15,1.42))*(.12+.3*mood.z);
      if (mood.w > .001) {
        // The first thin air glows as it sweeps up past the window.
        vec2 q = vec2(at.x*.8,at.y*.34-time*.75);
        float n = .62*grain(q)+.38*grain(q*vec2(2.7,1.9)+4.), low = 1.-clamp((at.y+.84)/2.98,0.,1.);
        glass += mix(vec3(1.,.27,.09),vec3(.85,.42,.62),n)*mood.w*mood.w*edge*(.05+.36*n*n*(.35+.65*low));
      }
      #endif
      gl_FragColor = vec4(glass,1.);
    }`,
})

/** The lift, crew and sky are separate. All coordinates here stay fixed in the wheel. */
export function* habitat(renderer: WebGLRenderer, crisis: Crisis) {
  const root = new Group(), kit = parts()
  lounge(kit)
  yield
  for (const s of [-1, 1]) {
    wing(kit, s)
    seating(kit, s, -26.69)
    garden(kit, 4.54 * s, -28.26, 1.59)
    garden(kit, 4.54 * s, -25.12, 1.14)
    yield
    if (s < 0) seating(kit, s, -34.29)
    garden(kit, 4.54 * s, -35.86, 1.76)
    garden(kit, 4.54 * s, -32.72, 1.34)
    yield
  }
  quarters(kit)
  yield
  lab(kit)
  yield
  const page = artwork(renderer), signs = directory(page, kit)
  yield
  const material = finish(), clear = glass()
  const rooms = new Mesh(kit.geometry(), material), pane = new Mesh(new PlaneGeometry(10.52, 2.98).translate(0, .65, -36.49), clear)
  root.add(rooms, signs, pane)
  let refit: ((v: Interior, time: number) => void) | undefined

  /** Faraday's damage, its own signs and its darker copies of the materials. */
  function* damage() {
    const walls = finish(crisis), cracked = glass(crisis), sheet = artwork(renderer, true)
    yield
    const kit = parts()
    wheelDamage(kit)
    const wreckage = new Mesh(kit.geometry(), walls), loose = new Mesh(belongings(parts), walls)
    yield
    const shield = parts()
    cover(shield)
    const patch = parts()
    cover(patch, true)
    const plate = shield.geometry(), tape = patch.geometry()
    const lid = new Mesh(plate, walls), extra = new Group()
    loose.frustumCulled = false
    extra.add(wreckage, loose, lid)
    root.add(extra)
    refit = (v, time) => {
      const { active, settled, uniforms: { supply: { value: supply } } } = crisis, { light } = v.ship.missions
      extra.visible = active
      signs.material.uniforms.sheet!.value = active ? sheet : page
      signs.material.uniforms.level!.value = active ? .62 + .38 * Math.max(.3 * supply.y, supply.z) : 1
      rooms.material = active && !settled ? walls : material
      pane.material = active ? cracked : clear
      lid.visible = light.power && !light.leaking
      lid.geometry = light.patched ? tape : plate
      walls.uniforms.time!.value = cracked.uniforms.time!.value = time
    }
    return [walls, cracked]
  }

  return { root, damage, update(v: Interior, time: number) {
    signs.material.uniforms.row!.value = Math.max(0, ports.indexOf(v.ship.moored!.name))
    material.uniforms.time!.value = time
    refit?.(v, time)
  } }
}
