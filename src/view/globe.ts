import { Group, MathUtils, Mesh, PlaneGeometry, Quaternion, Ray, Sphere, SphereGeometry, Vector2, Vector3, type WebGLRenderer } from 'three'
import { LOOKS } from '../data/looks.ts'
import type { Ship } from '../sim/ship.ts'
import type { Site } from '../sim/site.ts'
import { Board, EMBER, INK, SOFT } from '../ui/board.ts'
import { paint } from './paint.ts'
import type { Textures } from './textures.ts'

const z = new Vector3(0, 0, 1), toEye = new Vector3(), point = new Vector3(), turn = new Quaternion()
const ray = new Ray(), sphere = new Sphere()
const { DEG2RAD, clamp } = MathUtils

/** A projection in front of the pilot. Only the globe rotates. Its backing and the pilot stay still. */
export class Globe {
  readonly root = new Group()
  // Offset the flat-screen projection instead of stretching a sphere at the edge of a wide field of view.
  private readonly offset = new Vector2()
  private readonly globe = new Mesh(new SphereGeometry(1, 96, 64), paint({
    uniforms: { uOffset: { value: this.offset }, uMap: { value: null }, uPin: { value: new Vector3() }, uSun: { value: new Vector3() }, uSafe: { value: false } },
    vertexShader: `
      uniform vec2 uOffset;
      varying vec3 vLocal, vNormal, vEye;
      varying vec2 vUv;
      void main(){
        vLocal = position;
        vUv = uv;
        vNormal = normalMatrix * normal;
        vec4 p = modelViewMatrix * vec4(position,1.);
        vEye = -p.xyz;
        gl_Position = projectionMatrix * p;
        gl_Position.xy += uOffset * gl_Position.w;
      }`,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform vec3 uPin, uSun;
      uniform bool uSafe;
      varying vec3 vLocal, vNormal, vEye;
      varying vec2 vUv;
      void main(){
        vec3 p = normalize(vLocal);
        float day = dot(uSun,uSun) > .5 ? dot(p,uSun) : -1.;
        float facing = max(0.,dot(normalize(vNormal),normalize(vEye)));
        vec3 map = texture2D(uMap,vUv).rgb;
        vec3 night = vec3(.12,.22,.35) * map + vec3(.005,.013,.028);
        vec3 c = mix(night, map * (.65 + .9 * max(0.,day)),smoothstep(-.05,.05,day));
        vec2 cells = vUv * vec2(24.,12.);
        vec2 lines = abs(fract(cells+.5)-.5) / max(fwidth(cells),vec2(.0001));
        float grid = 1.-smoothstep(.2,.9,min(lines.x,lines.y));
        c += vec3(.045,.15,.22) * grid * smoothstep(.08,.65,facing);
        c += vec3(.04,.31,.52) * pow(1.-facing,3.);
        float d = distance(p,uPin);
        float w = clamp(fwidth(d),.002,.014);
        float ring = min(d,abs(d-.048));
        float width = d < .024 ? .013 : .005;
        c *= .24 + .76*smoothstep(width,width+2.*w+.007,ring);
        vec3 marker = uSafe ? vec3(.14,1.3,.73) : vec3(1.7,.4,.05);
        c = mix(c,marker,1.-smoothstep(width,width+w,ring));
        gl_FragColor = vec4(c,1.);
      }`,
    depthTest: false, depthWrite: false, transparent: true,
  }))
  private readonly dial = new Mesh(new PlaneGeometry(3, 3), paint({
    uniforms: { uOffset: { value: this.offset }, uScreen: { value: 0 } },
    vertexShader: `
      varying vec2 p;
      uniform vec2 uOffset;
      uniform float uScreen;
      void main(){
        p = position.xy * (1. + 9. * uScreen);
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p,0.,1.);
        gl_Position.xy += uOffset * gl_Position.w;
      }`,
    fragmentShader: `
      varying vec2 p;
      uniform float uScreen;
      void main(){
        float d = length(p);
        if (d>1.46) { gl_FragColor=vec4(.002,.006,.014,.72*uScreen); return; }
        float w = fwidth(d);
        float edge = 1.-smoothstep(.0008,.0008+w,abs(d-1.11));
        float a = atan(p.y,p.x) * 5.729578;
        float tick = 1.-smoothstep(.008,.009+fwidth(a),abs(fract(a+.5)-.5));
        float outside = abs(fract(a/3.+.5)-.5)<.05 ? 1.16 : 1.135;
        float marks = tick*step(1.11,d)*step(d,outside);
        float glow = exp(-12.*abs(d-1.));
        vec3 c = vec3(.009,.028,.052)+vec3(.02,.23,.43)*glow;
        c += vec3(.3,.72,1.)*(edge*.3 + marks*.68);
        gl_FragColor = mix(vec4(c,.92), vec4(.002,.006,.014,.72*uScreen), smoothstep(1.17,1.46,d));
      }`,
    transparent: true, depthTest: false, depthWrite: false,
  }))
  private caption?: Board
  private host?: Site
  private screen = false
  private readonly pin = new Vector3()
  private readonly bounds = { x: 0, y: 0, radius: 0.3 }
  private longitude = 0
  private latitude = 0

  constructor(private readonly renderer: WebGLRenderer, private readonly textures: Textures) {
    this.root.add(this.dial, this.globe)
    this.root.visible = false
    this.dial.renderOrder = 45
    this.globe.renderOrder = 46
  }

  fit(frame: DOMRect) {
    const unit = 2 * Math.tan(34 * DEG2RAD) / innerHeight
    this.bounds.x = (frame.x + frame.width / 2 - innerWidth / 2) * unit
    this.bounds.y = (innerHeight / 2 - frame.y - frame.height / 2) * unit
    this.bounds.radius = Math.min(frame.width, frame.height) * 0.375 * unit
  }

  rotate(dx: number, dy: number) {
    this.longitude -= dx
    this.latitude = clamp(this.latitude + dy, -Math.PI / 2, Math.PI / 2)
    this.globe.rotation.set(this.latitude, -Math.PI / 2 - this.longitude, 0)
  }

  center() {
    if (!this.host) return
    this.pin.copy(this.host.local)
    this.latitude = this.host.latitude * DEG2RAD
    this.longitude = this.host.longitude * DEG2RAD
    this.rotate(0, 0)
  }

  /** Intersect the actual sphere in metres from the seat, on either screen or headset. */
  hit(at: Vector3, ahead: Vector3, touch?: Vector3) {
    if (!this.root.visible) return null
    sphere.set(this.root.position, this.root.scale.x)
    const direct = touch && Math.abs(touch.distanceTo(sphere.center) - sphere.radius) < 0.014
    if (direct) point.copy(touch)
    else {
      ray.set(at, ahead)
      if (this.screen) {
        ray.direction.x += ahead.z * this.bounds.x
        ray.direction.y += ahead.z * this.bounds.y
        ray.direction.normalize()
      }
      if (!ray.intersectSphere(sphere, point)) return null
    }
    return { point: point.clone(), direct: !!direct, range: direct ? 0 : at.distanceTo(point) }
  }

  /** What a pointer does to it, as with the star map. */
  tap(ship: Ship, { point }: { point: Vector3 }) {
    if (ship.planner) this.pick(ship.planner, point)
  }

  zoom(_factor: number) { /* A globe shows all of its world. */ }

  pick(site: Site, at: Vector3) {
    const local = point.subVectors(at, this.root.position).applyQuaternion(turn.copy(this.root.quaternion).invert())
    site.pick(local.applyQuaternion(turn.copy(this.globe.quaternion).invert()))
    this.pin.copy(site.local)
  }

  update(site: Site | null, vr: boolean) {
    this.root.visible = !!site
    if (!site) {
      this.host = undefined
      this.globe.material.uniforms.uMap!.value = null
      return
    }
    const { root, bounds } = this, u = this.globe.material.uniforms
    if (site !== this.host) {
      const look = LOOKS[site.host.body.template ?? site.host.body.id]!
      this.host = site
      this.pin.setScalar(0)
      u.uMap!.value = null
      void this.textures.lo(look.surface?.map ?? look.map, 'color').then(map => {
        if (this.host === site) u.uMap!.value = map
      }).catch(() => { /* Keep the coordinate grid when the map cannot be fetched. */ })
    }
    if (!this.pin.equals(site.local)) this.center()
    u.uPin!.value.copy(site.local)
    u.uSun!.value.copy(site.sun)
    u.uSafe!.value = !site.hazard
    this.screen = !vr
    this.dial.material.uniforms.uScreen!.value = vr ? 0 : 1
    if (vr) {
      this.offset.set(0, 0)
      root.position.set(0, 0.045, -0.67)
      root.scale.setScalar(0.18)
    } else {
      const f = Math.tan(34 * DEG2RAD)
      this.offset.set(bounds.x * innerHeight / innerWidth / f, bounds.y / f)
      root.position.set(0, 0, -0.68)
      root.scale.setScalar(bounds.radius * 0.68 / Math.hypot(1, bounds.radius))
    }
    this.dial.scale.setScalar(1 / Math.sqrt(1 - root.scale.x ** 2 / root.position.lengthSq()))
    root.quaternion.setFromUnitVectors(z, toEye.copy(root.position).negate().normalize())
    if (vr) {
      if (!this.caption) {
        this.caption = new Board(this.renderer, 960, 194, 2.98)
        this.caption.mesh.position.set(0, -1.57, 0)
        this.caption.mesh.renderOrder = 47
        root.add(this.caption.mesh)
      }
      const board = this.caption
      const title = (site.name || site.host.body.name) + '   /   ' + site.status
      const light = site.sun.lengthSq() ? 'Sun ' + Math.round(site.daylight) + '°' : 'No sunlight'
      const info = site.searching ? 'Loading regional elevation' : Math.round(site.elevation * 1000) + ' m    ·    ' + site.slope.toFixed(1) + '° slope    ·    ' + light
      const hands = this.renderer.xr.getSession()?.inputSources[0]?.hand
      const { alternative } = site
      const hint = alternative ? Math.round(alternative.distance * 1000).toLocaleString('en') + ' m from ' + alternative.from
        : (hands ? 'Pull to turn   ·   Pinch to pick' : 'Grip to turn   ·   Trigger to pick') + '   ·   Plans on the left'
      board.write(title + info + hint, () => {
        board.line(title, 30, 42, 48, site.hazard ? EMBER : '#86ffdd')
        board.line(info, 30, 103, 42, INK)
        board.line(hint, 30, 157, 36, SOFT)
        board.ground()
      })
    }
    if (this.caption) this.caption.mesh.visible = vr
  }
}
