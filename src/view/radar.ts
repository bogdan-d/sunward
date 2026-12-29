import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Group, InstancedMesh, LineSegments,
  Matrix4, Mesh, PlaneGeometry, Quaternion, Vector3, Vector4,
} from 'three'
import { ROCKS } from '../sim/field.ts'
import { CAPACITY, SECTORS } from '../sim/shields.ts'
import type { Ship } from '../sim/ship.ts'
import { RANGE } from '../sim/weapons.ts'
import { paint } from './paint.ts'

const capacity = ROCKS + 40
const hostile = 0, friendly = 1, rock = 2, shot = 3
const point = new Vector3(), offset = new Vector3(), inverse = new Quaternion()
const matrix = new Matrix4(), data = new Color()
const extent = Math.log1p(10 * RANGE)
const radius = (km: number) => Math.log1p(10 * km) / extent

/** Ship coordinates with a compressed range. Forward is up the table, heights rise out of it. */
export class Radar {
  readonly root = new Group()
  private readonly table = new Mesh(new PlaneGeometry(2.26, 2.26), paint({
    transparent: true, depthWrite: false,
    uniforms: {
      inner: { value: radius(1) }, middle: { value: radius(10) }, time: { value: 0 },
      shields: { value: new Vector4() }, struck: { value: -1 }, flash: { value: 0 },
    },
    vertexShader: `
      varying vec2 p;
      void main(){
        p = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p.x, 0., -p.y, 1.);
      }`,
    fragmentShader: `
      varying vec2 p;
      uniform float inner, middle, time, flash;
      uniform vec4 shields;
      uniform int struck;
      void main(){
        float r = length(p), px = max(.001, fwidth(r));
        float a = atan(p.x,p.y);
        if (shields.x >= 0. && r > 1.) {
          // Clockwise from the bow. Shorten both ends so the remaining charge
          // stays centred on the bearing it protects, even in a steep view.
          float arc = mod(a * .63661977 + 4.5, 4.);
          int side = int(arc);
          float power = shields[side], u = abs(fract(arc) * 2. - 1.);
          float band = abs(r - 1.062);
          float mask = (1. - smoothstep(.037 - px, .037 + px, band)) * (1. - smoothstep(.91, .95, u));
          if (power == 0.) mask *= .16 + .84 * smoothstep(-.4,.15,cos(40.*a));
          float fill = 1. - smoothstep(.93 * power - px, .93 * power + px, u);
          vec3 lit = power > .5 ? vec3(.07,.96,1.45) : power > .25 ? vec3(1.6,.48,.06) : vec3(1.7,.06,.04);
          vec3 rail = power > 0. ? vec3(.028,.115,.19) : vec3(.57,.025,.02);
          vec3 color = mix(rail, lit, fill);
          if (side == struck) color = mix(color, flash < 0. ? vec3(2.,.09,.025) : vec3(1.4,1.8,2.), abs(flash));
          gl_FragColor = vec4(color, mask);
          return;
        }
        float rings = min(abs(r-inner),abs(r-middle));
        float axis = min(abs(p.x),abs(p.y));
        float edge = 1.-smoothstep(.2,1.3,abs(r-1.)/px);
        float grid = 1.-smoothstep(.15,1.,min(rings/px, axis/max(.001,fwidth(axis))));
        float ticks = step(.94,r) * step(.9,cos(40.*a));
        float echo = pow(max(0.,cos(a-time*.93)),18.);
        float bow = 1.-smoothstep(.004,.004+px,max(abs(abs(p.x)+p.y*.48-.056)-.012,abs(p.y-.035)-.085));
        vec3 tint = vec3(.005,.042,.083) + vec3(.036,.52,.76)*(.85*edge+.42*grid+.72*ticks+.19*echo);
        tint += vec3(.78,1.,1.)*bow;
        gl_FragColor = vec4(tint, .93*(1.-smoothstep(1.,1.+px*1.6,r)));
      }`,
  }))
  private readonly heights = new BufferAttribute(new Float32Array(12 * capacity), 3).setUsage(DynamicDrawUsage)
  private readonly stems = new LineSegments(new BufferGeometry().setAttribute('position', this.heights), paint({
    transparent: true, depthWrite: false,
    vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'void main(){gl_FragColor=vec4(.38,.86,1.,.88);}',
  }))
  private readonly contacts = new InstancedMesh(new PlaneGeometry(2, 2), paint({
    transparent: true, depthWrite: false,
    vertexShader: `
      varying vec2 p;
      varying vec3 state;
      void main(){
        state = instanceColor;
        p = position.xy;
        mat4 pose = modelViewMatrix * instanceMatrix;
        vec4 at = pose[3];
        at.xy += p * length(pose[0].xyz);
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `
      varying vec2 p;
      varying vec3 state;
      void main(){
        vec2 q = abs(p);
        float r = length(p), px = max(fwidth(p.x),fwidth(p.y));
        float d;
        vec3 tint;
        if(state.r < .5){
          d = max(q.x+.52*p.y-.32,-p.y-.39);
          tint = vec3(1.65,.085,.075);
        }else if(state.r < 1.5){
          d = abs(max(q.x,q.y)-.4)-.13;
          tint = vec3(.14,1.5,.57);
        }else if(state.r < 2.5){
          d = r-.43;
          tint = vec3(1.35,.63,.1);
        }else{
          d = q.x+q.y-.6;
          tint = vec3(2.,.09,1.);
        }
        float mark = 1.-smoothstep(.0,px,d);
        float pin = state.g*(1.-smoothstep(.02,.02+px,max(abs(max(q.x,q.y)-.8),.42-min(q.x,q.y))));
        vec3 light = tint*(mark+.24*(1.-smoothstep(.0,1.,r)))+vec3(.86,1.,1.)*pin;
        gl_FragColor = vec4(light,max(pin,1.-smoothstep(.0,.32+px,d)));
      }`,
  }), capacity)
  private count = 0
  private vertices = 0
  elevation = ''

  constructor() {
    this.table.renderOrder = 20
    this.stems.renderOrder = 21
    this.contacts.renderOrder = 22
    this.stems.frustumCulled = this.contacts.frustumCulled = false
    this.contacts.setColorAt(0, data)
    this.root.add(this.table, this.stems, this.contacts)
  }

  private plot(at: Vector3, kind: number, selected = false, ping = false) {
    const distance = at.length()
    if (this.count === capacity || distance > RANGE && kind !== hostile) return
    point.copy(at).applyQuaternion(inverse)
    if (selected && kind === hostile) {
      // Round the readout so small movements don't require another panel upload every tick.
      const metres = Math.round(point.y * 20) * 50
      this.elevation = !metres ? 'LEVEL' : (metres > 0 ? 'UP ' : 'DOWN ') + Math.abs(metres) + ' M'
    }
    point.setLength(Math.min(1, radius(distance)))
    point.y *= 0.56
    if ((kind !== rock || selected) && Math.abs(point.y) > 0.02) {
      const { x, y, z } = point
      this.heights.setXYZ(this.vertices++, x, y, z)
      this.heights.setXYZ(this.vertices++, x, 0, z)
      this.heights.setXYZ(this.vertices++, x - 0.024, 0, z)
      this.heights.setXYZ(this.vertices++, x + 0.024, 0, z)
    }
    const size = ping ? 0.145 : kind === rock && !selected ? 0.035 : selected ? 0.105 : 0.085
    this.contacts.setMatrixAt(this.count, matrix.makeScale(size, size, size).setPosition(point))
    this.contacts.setColorAt(this.count++, data.setRGB(kind, Number(selected), 0))
  }

  update(ship: Ship, chart: Group, compact: boolean, aspect: number) {
    const { root, contacts, stems } = this, guns = ship.weapons
    if (compact) {
      const r = Math.min(0.16, 0.21 * aspect)
      root.position.set(Math.min(0.8, 0.62 * aspect - r), 0.32, -1)
      root.rotation.set(0.83, -Math.atan(root.position.x), 0, 'YXZ')
      root.scale.setScalar(r)
    } else {
      root.position.copy(chart.position)
      root.quaternion.copy(chart.quaternion)
      root.scale.setScalar(0.133 * chart.scale.x)
    }
    const u = this.table.material.uniforms, shields = guns.shields
    u.time!.value = guns.time
    if (shields) {
      const { Fore, Starboard, Aft, Port } = shields.charge
      u.shields!.value.set(Fore, Starboard, Aft, Port).divideScalar(CAPACITY)
      u.struck!.value = shields.struck ? SECTORS.indexOf(shields.struck) : -1
      u.flash!.value = shields.breached ? -guns.hitFlash : guns.hitFlash
    } else u.shields!.value.x = -1
    inverse.copy(ship.attitude).invert()
    this.count = this.vertices = 0
    this.elevation = ''
    const field = ship.field
    if (field?.visible) {
      offset.subVectors(field.host.position, ship.position)
      for (const r of field.rocks) if (r.radius) this.plot(point.addVectors(offset, r.at), rock, r === guns.target)
    }
    for (let i = -1; i < ship.traffic.length; i++) {
      const craft = i < 0 ? ship.mothership : ship.traffic[i]
      if (craft && !craft.lost) this.plot(point.subVectors(craft.position, ship.position), friendly)
    }
    const ping = guns.countdown > 0 && guns.countdown % 1 > 0.5
    for (const enemy of guns.enemies) if (enemy.hull) this.plot(enemy.at, hostile, enemy === guns.target, ping)
    for (const b of guns.bolts) if (b.kind === 'Enemy torpedo' || b.kind === 'Return fire') this.plot(b.at, shot)
    contacts.count = this.count
    contacts.visible = this.count > 0
    if (this.count) contacts.instanceColor!.needsUpdate = contacts.instanceMatrix.needsUpdate = true
    stems.visible = this.vertices > 0
    if (this.vertices) {
      stems.geometry.setDrawRange(0, this.vertices)
      this.heights.needsUpdate = true
    }
  }
}
