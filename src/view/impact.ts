import { BufferAttribute, BufferGeometry, DoubleSide, Group, IcosahedronGeometry, InstancedMesh, LineSegments, MathUtils, Matrix4, Mesh, PlaneGeometry, Points, type Scene, SphereGeometry, Vector3 } from 'three'
import { impactRecord, type ImpactBody, type ImpactRecord } from '../sim/impact-record.ts'
import { impactSite } from '../sim/aftermath.ts'
import { ImpactEntry } from './impact-entry.ts'
import { ImpactSurface } from './impact-surface.ts'
import type { Textures } from './textures.ts'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import type { Stage } from './stage.ts'
import type { Stream } from '../sim/debris.ts'
import { SECONDS_PER_DAY, type World } from '../sim/world.ts'
import { additive, blend, disposeModel, paint } from './paint.ts'

// One deterministic ejection field for the live view and the local replay.
// The impact normal is +X, tangential motion is +Y. Age is reversible.
const launch = `
  uniform float age, glance, energy;
  vec3 plume(vec3 seed, float t) {
    float a = seed.x * 6.2831853;
    float speed = (.15 + 1.7 * seed.z * seed.z) * (.42 + .65 * energy);
    // Fans of fast material skim the limb, with slower matter falling back.
    float axial = seed.y * 1.5 - .62 + .18 * sin(7. * a);
    vec3 dir = normalize(vec3(axial, cos(a) + 1.4 * glance, sin(a)));
    float distance = speed * t * (1. + 2. * exp(-2. * t));
    float pull = .042 * t * t / (.4 + speed + .38 * t);
    return dir * distance - vec3(pull, 0., 0.);
  }
  vec3 ember(float temperature) {
    float t = clamp(temperature, 0., 1.);
    return vec3(1., .055 + .64 * t * t, .012 + .36 * pow(t, 5.)) * t * t;
  }`

class ImpactPlume {
  readonly group = new Group()
  private readonly age = { value: 0 }
  private readonly energy = { value: 0 }
  private readonly glance = { value: 0 }
  private readonly shell: Mesh
  private readonly curtain: Mesh
  private readonly basis = new Matrix4()
  private readonly z = new Vector3()

  constructor(light: Vector3) {
    const uniforms = { age: this.age, glance: this.glance, energy: this.energy }
    let seed = 3559
    const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296
    // A turbulent, cooling sheet of vapour. Normal and ejecta directions
    // expand at different speeds, keeping a head-on blast close to the seam.
    this.shell = new Mesh(new SphereGeometry(1, QUEST ? 42 : 80, QUEST ? 26 : 48), paint({
      uniforms, ...additive,
      vertexShader: `
        varying vec3 vLocal, vNormal, vEye;
        uniform float age;
        void main() {
          vLocal = position;
          vNormal = normalMatrix * normal;
          float wrinkle = sin(11. * position.y + 3. * position.x) * cos(13. * position.z - age);
          vec3 q = position * (1. + .11 * wrinkle);
          vec4 p = modelViewMatrix * vec4(q, 1.);
          vEye = -p.xyz;
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: noiseGlsl + `
        varying vec3 vLocal, vNormal, vEye;
        uniform float age, energy;
        void main() {
          float limb = abs(dot(normalize(vNormal), normalize(vEye)));
          vec3 p = vLocal * (2.6 + .5 * age);
          float billow = fbm(p + .34 * age, 4);
          float detail = fbm(4. * p + 3.3 * billow, 3);
          float heat = 1. - smoothstep(.08, 3.5, age);
          float density = smoothstep(-.16, .44, billow + .83 * detail + .16 * heat);
          float rim = exp(-7. * limb);
          float intensity = (1.33 * heat * heat + .72 * rim + .08) * density;
          vec3 flame = mix(vec3(1.,.095,.018), vec3(1.,.75,.39), heat * density * .87);
          gl_FragColor = vec4(flame * intensity * (.24 + energy) * (1. - smoothstep(.2, 4.7, age)), 1.);
        }`,
    }))
    this.shell.renderOrder = 5
    this.group.add(this.shell)

    // A continuous skirt of ejecta beneath the individual ballistic chips.
    // The thin leading edge outruns the foot and rolls back under gravity.
    this.curtain = new Mesh(new PlaneGeometry(1, 1, QUEST ? 72 : 136, QUEST ? 9 : 16), paint({
      uniforms: { ...uniforms, lightDir: { value: light } },
      transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true,
      vertexShader: `
        uniform float age, glance, energy;
        uniform vec3 lightDir;
        varying vec3 vFan;
        varying float vSun;
        void main() {
          float a = uv.x * 6.2831853;
          vec2 dir = vec2(cos(a), sin(a));
          float t = uv.y;
          float ridge = .16 * sin(11. * a + t) + .11 * cos(23. * a - 2. * t);
          float lobes = 1. + ridge + .22 * dir.x * glance;
          float growth = (.52 + energy * .41) * (1. - exp(-2. * age));
          float spread = .45 + t * (.45 + age * .44) * lobes;
          float lift = age * (.94 + .38 * energy - .34 * age);
          float height = lift * lobes * t * (1.45 - .62 * t) - .11;
          vec3 q = vec3(height, dir * spread) * growth;
          q.y += .48 * age * glance * t;
          vec3 n = normalize(normalMatrix * vec3(-.72, dir));
          vSun = .44 + .56 * dot(n, (viewMatrix * vec4(lightDir, 0.)).xyz);
          vFan = vec3(dir, t);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.);
        }`,
      fragmentShader: noiseGlsl + `
        varying vec3 vFan;
        varying float vSun;
        uniform float age, energy;
        void main() {
          float t = vFan.z;
          vec3 flow = vFan * vec3(8., 8., 3.) - vec3(0., 0., age);
          float fold = fbm(flow, 3) + .42 * noise(flow * vec3(4.,4.,2.));
          float billow = smoothstep(-.28, .23, fold + .15 - .27 * t);
          float veil = smoothstep(0.,.16,t) * (1. - smoothstep(.66,1.,t));
          float density = veil * billow * smoothstep(.02,.38,age) * (1. - smoothstep(1.25,3.55,age));
          vec3 ash = vec3(.34,.21,.13) * (.13 + max(0., vSun));
          float glow = (1. + energy) * exp(-age * 1.4) * max(0., 1.4 - t + fold);
          gl_FragColor = vec4(ash + vec3(1.,.28,.046) * glow, .68 * density);
        }`,
    }))
    this.curtain.frustumCulled = false
    this.curtain.renderOrder = 4
    this.group.add(this.curtain)

    const dust = new Float32Array((QUEST ? 1350 : 4250) * 3)
    const streaks = new Float32Array((QUEST ? 105 : 280) * 6)
    for (let i = 0; i < dust.length; i++) dust[i] = random()
    for (let i = 0; i < streaks.length; i += 6) {
      // A negative seed is the trailing end.
      streaks[i] = streaks[i + 3] = random()
      streaks[i + 1] = streaks[i + 4] = random()
      streaks[i + 2] = .25 + .75 * random()
      streaks[i + 5] = -streaks[i + 2]!
    }
    const motes = (data: Float32Array) => new BufferGeometry().setAttribute('position', new BufferAttribute(data, 3))
    const sparks = new Points(motes(dust), paint({
      uniforms, ...additive,
      vertexShader: launch + `
        varying vec3 fire;
        void main() {
          float t = age - .48 * position.y * position.y;
          float size = pow(fract(position.x * 713.), 5.);
          vec3 q = plume(position, max(0., t));
          vec4 p = modelViewMatrix * vec4(q, 1.);
          gl_Position = projectionMatrix * p;
          float screen = length(modelViewMatrix[1].xyz) * projectionMatrix[1].y / max(.05, -p.z);
          gl_PointSize = clamp((1.6 + 9. * size) * screen, 1., 13.);
          float temp = exp(-max(0.,t) * (.15 + position.z * .3));
          fire = ember(temp) * (.36 + 2.6 * size) * min(1., screen * 5.)
            * smoothstep(.0,.16,t) * (1. - smoothstep(8.,12.,age));
        }`,
      fragmentShader: `varying vec3 fire;
        void main(){ vec2 p = gl_PointCoord * 2. - 1.; gl_FragColor = vec4(fire * exp(-3.6 * dot(p,p)), 1.); }`,
    }))
    const trails = new LineSegments(motes(streaks), paint({
      uniforms, ...additive,
      vertexShader: launch + `
        varying vec3 fire;
        void main() {
          float head = step(0., position.z);
          float t = age - .16 * position.y;
          vec3 q = plume(abs(position), max(0., t - (1. - head) * min(.24, t * .38)));
          fire = ember(exp(-max(0.,t) * .55)) * head * smoothstep(.0,.12,t) * 1.2;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.);
        }`,
      fragmentShader: 'varying vec3 fire; void main(){ gl_FragColor = vec4(fire, 1.); }',
    }))
    // Tumbling, opaque pieces give the spray depth and a dark leading face.
    const chips = new InstancedMesh(new IcosahedronGeometry(1), paint({
      uniforms,
      vertexShader: launch + `
        varying vec3 shade;
        float random(float n) { return fract(sin(n * 8.29 + .48) * 1825.44); }
        void main() {
          float i = float(gl_InstanceID);
          vec3 seed = vec3(random(i), random(i+64.), random(i+309.));
          float t = max(0., age - .6 * random(i+83.));
          float size = (.004 + .027 * pow(random(i+32.), 4.)) * smoothstep(0.,.45,t) * (1. - smoothstep(9.,12.,age));
          float turn = i + (2. * seed.y - 1.) * 4. * t;
          mat2 rot = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
          vec3 rock = position * vec3(1.45,.78,.62 + seed.x);
          rock.xy = rot * rock.xy;
          rock.zy = rot * rock.zy;
          vec3 centre = plume(seed, .66 * t);
          vec3 q = centre + size * rock;
          float face = .5 - .5 * dot(normalize(rock), normalize(centre + vec3(.0001)));
          shade = vec3(.022,.016,.013) + ember(exp(-t * .22)) * (.06 + 2.6 * face * face);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.);
        }`,
      fragmentShader: 'varying vec3 shade; void main(){ gl_FragColor = vec4(shade, 1.); }',
    }), QUEST ? 52 : 140)
    sparks.frustumCulled = trails.frustumCulled = chips.frustumCulled = false
    this.group.add(sparks, trails, chips)
    this.group.visible = false
  }

  update(age: number, axis: Vector3, tangent: Vector3, glance: number, energy: number, size: number, headset: boolean) {
    this.group.visible = age >= 0 && age < 12
    if (!this.group.visible) return
    this.age.value = age
    this.glance.value = glance
    this.energy.value = energy
    this.group.quaternion.setFromRotationMatrix(this.basis.makeBasis(axis, tangent, this.z.crossVectors(axis, tangent)))
    this.group.scale.setScalar(size)
    const extent = .05 + (.48 + energy * .5) * Math.pow(age, .67)
    this.curtain.visible = age > .02 && age < 3.55
    this.shell.visible = age < 4.7
    this.shell.scale.set(extent * .66, extent, extent)
    this.shell.position.y = age * glance * .52
    for (const o of this.group.children) if (o instanceof Mesh || o instanceof Points || o instanceof LineSegments) blend(o.material, headset)
  }
}

/** In a local, non-rotating centre-of-mass frame. Both the regular camera
 * and the replay supply the centres and sizes of the outgoing masses. */
export class ImpactScene {
  readonly group = new Group()
  readonly incoming: Vector3[]
  readonly radii: number[]
  readonly targets: { p: Vector3; radius: number }[]
  private readonly surfaces: ImpactSurface[]
  private readonly plume: ImpactPlume
  private readonly entry: ImpactEntry
  private readonly toward = new Vector3()
  private readonly reverse: Vector3
  private readonly power: number
  private readonly site = new Vector3()

  constructor(textures: Textures, readonly hit: ImpactRecord, light: Vector3) {
    const { a, b, axis, parts, unit } = hit
    this.reverse = axis.clone().negate()
    this.power = Math.min(1, .14 + 1.28 * Math.cbrt(hit.severity))
    this.incoming = [a.p.clone(), b.p.clone()]
    this.radii = [a.radius / unit, b.radius / unit]
    this.targets = parts.map(m => ({ p: m.p.clone(), radius: m.radius / unit }))
    this.entry = new ImpactEntry(hit)
    this.plume = new ImpactPlume(light)
    // A small fast stone can melt its landing site without disrupting a
    // measurable fraction of the planet. Limit that heat to a local basin.
    const site = impactSite(a, b, hit.speed, hit.glance, hit.severity)
    const basin = Math.max(.001, site.radius * a.radius / unit)
    const heating = MathUtils.smoothstep(site.ground, .5, 6) * (.72 + .42 * this.power)
    const surface = (m: ImpactBody) => new ImpactSurface(textures, m, this.power, light,
      Math.min(1, basin * unit / m.radius), heating, parts.find(p => p.id === m.id))
    this.surfaces = [surface(a), surface(b)]
    for (const part of parts) if (part.id !== a.id && part.id !== b.id) this.surfaces.push(surface(part))
    for (const s of this.surfaces) this.group.add(s.mesh)
    this.group.add(this.plume.group, this.entry.group)
  }

  update(age: number, elapsed: number, headset: boolean, settled = 0) {
    const { a, b, axis, tangent, glance, parts, direction } = this.hit
    const compressed = MathUtils.smoothstep(age, 0, 1.85)
    const broken = MathUtils.smoothstep(age, .26, 2.15)
    const spin = elapsed * direction
    const entry = this.entry.update(age, this.incoming, this.radii, headset)
    this.site.copy(this.incoming[0]!).addScaledVector(axis, this.radii[0]!)
    for (const [i, surface] of this.surfaces.entries()) {
      if (settled >= 1) { surface.mesh.visible = false; continue }
      const centre = surface.mesh.position
      const target = this.targets[parts.findIndex(m => m.id === surface.body.id)]
      if (i < 2) {
        const normal = i ? this.reverse : axis
        const radius = this.radii[i]!
        centre.copy(this.incoming[i]!)
        if (entry) this.toward.subVectors(this.incoming[1 - i]!, centre).normalize()
        if (target) {
          centre.lerp(target.p, compressed)
          const fractured = this.hit.outcome === 'Shattering' && surface.body.remnant !== 'fragment'
          surface.update(age, MathUtils.lerp(radius, target.radius, compressed), spin, normal, fractured ? .82 * broken : 0, entry, this.toward)
        } else {
          // Carry a disrupted body into the other surface before it breaks up.
          centre.addScaledVector(normal, .86 * radius * compressed)
          centre.addScaledVector(tangent, .55 * radius * glance * compressed * (i ? 1 : -1))
          surface.update(age, radius * (1 - broken), spin, normal, broken, entry, this.toward)
        }
      } else {
        centre.lerpVectors(this.site, target!.p, broken)
        const inward = this.toward.copy(surface.body.p).negate().normalize()
        surface.update(age, target!.radius * Math.cbrt(broken), spin, inward.lengthSq() ? inward : this.reverse)
      }
      if (settled) surface.mesh.scale.multiplyScalar(1 - .25 * settled)
    }
    const size = Math.sqrt(Math.min(a.radius, b.radius) / this.hit.unit)
    this.plume.group.position.copy(this.site)
    this.plume.update(age, axis, tangent, glance, this.power, size, headset)
  }
}

/** One short-lived effect, anchored to the drawn centre of mass so it also
 * fits Model scale and does not drift as the camera follows the survivor. */
export class LiveImpact {
  private stream?: Stream
  private hit?: ImpactRecord
  private model?: ImpactScene

  update(stage: Stage, world: World, scene: Scene) {
    if (this.model) this.model.group.visible = false
    const sim = world.sandbox, history = sim?.recording
    const stream = history && sim?.streams.findLast(s => s.plume != null)
    if (this.stream !== stream) this.clear()
    if (!stream || !history) return
    const elapsed = (world.ut - stream.ut) * stream.direction * SECONDS_PER_DAY
    const host = stage.get(stream.host)
    if (elapsed < 0 || host.pixels < 2) return
    // A plume can stay in the recording long after the flash has faded.
    // Cache even a missing contact (older saves) and build meshes only on demand.
    if (this.stream !== stream) {
      this.stream = stream
      let i = history.cursor
      while (i > 0) {
        const f = history.frames[i]!
        if (f.ut === stream.ut && f.events.some(e => e.contact && e.focus === stream.host)) break
        if ((f.ut - stream.ut) * stream.direction < 0) return
        i--
      }
      this.hit = impactRecord(history.frames, i)
    }
    const hit = this.hit
    if (!hit) return
    const age = elapsed / (.36 * hit.crossing)
    if (age >= 12) return
    if (!this.model) {
      this.model = new ImpactScene(stage.textures, hit, hit.light)
      scene.add(this.model.group)
    }
    const model = this.model
    const { group, targets } = model
    const { parts, a, b, axis, share } = hit
    const origin = group.position.setScalar(0)
    for (const m of parts) {
      if (!world.get(m.id).exists) return
      origin.addScaledVector(stage.get(m.id).rel, m.gm / (a.gm + b.gm))
    }
    const sizeA = stage.scale.radius(a), sizeB = stage.scale.radius(b)
    const size = Math.max(sizeA, sizeB)
    group.scale.setScalar(size)
    model.radii[0] = sizeA / size
    model.radii[1] = sizeB / size
    const separation = (sizeA + sizeB) / size
    model.incoming[0]!.copy(axis).multiplyScalar(-share * separation)
    model.incoming[1]!.copy(axis).multiplyScalar((1 - share) * separation)
    const settled = MathUtils.smoothstep(age, 2.15, 3.65)
    parts.forEach((m, i) => {
      const d = stage.get(m.id), view = stage.planets.get(m.id)
      targets[i]!.p.subVectors(d.rel, origin).divideScalar(size)
      targets[i]!.radius = d.size / size
      if (view && settled < 1) {
        if (!settled) view.group.visible = false
        else view.group.scale.multiplyScalar(.72 + .28 * settled)
      }
    })
    group.visible = true
    model.update(age, elapsed, stage.headset.on, settled)
  }

  private clear() {
    this.stream = undefined
    this.hit = undefined
    if (this.model) {
      this.model.group.removeFromParent()
      disposeModel(this.model.group)
      this.model = undefined
    }
  }
}
