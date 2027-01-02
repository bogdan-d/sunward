import { BoxGeometry, BufferAttribute, type BufferGeometry, CylinderGeometry, Group, Mesh, type IUniform, Quaternion, Vector3 } from 'three'
import { discoveries, markerSpot, noteHere } from '../sim/discoveries.ts'
import type { Ship } from '../sim/ship.ts'
import type { Surface } from '../sim/surface.ts'
import { additive, blend, paint } from './paint.ts'

const UP = new Vector3(0, 1, 0), turn = new Quaternion()
/** Metres: it is taller than the ship is long. */
const WIDE = 9, TALL = 57, DEEP = 2.6

/** The tall stone that somebody left on a few worlds. Its lines wake when a visitor comes close. */
export function monument(uniforms: Record<string, IUniform>) {
  const root = new Group(), wake = { value: 0 }, shine = { value: 0 }
  const box = new BoxGeometry(WIDE, TALL + 6, DEEP).translate(0, TALL / 2 - 3, 0) as BufferGeometry
  box.setAttribute('aFace', new BufferAttribute(new Float32Array(Array.from({ length: box.attributes.position!.count }, (_, i) => +(Math.abs(box.attributes.normal!.getZ(i)) > 0.5))), 1))
  const stone = new Mesh(box, paint({
    uniforms: { ...uniforms, uWake: wake, uPlace: { value: root.matrix } },
    vertexShader: `
      attribute float aFace;
      uniform mat4 uPlace;
      varying vec3 vPoint, vNormal, vLocal;
      varying float vFace;
      void main() {
        vLocal = position; vFace = aFace;
        vNormal = mat3(uPlace) * normal;
        vPoint = (uPlace * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform vec3 uSun, uLight, uHaze, uUp, uViewer;
      uniform float uTime, uFog, uWake, uAir;
      varying vec3 vPoint, vNormal, vLocal;
      varying float vFace;
      float line(float d, float w) { return 1. - smoothstep(w, w + fwidth(d) * 1.5, abs(d)); }
      void main() {
        vec3 n = normalize(vNormal), ray = normalize(vPoint - uViewer);
        float sun = max(dot(n, uSun), 0.) * smoothstep(-.04, .03, dot(uUp, uSun));
        vec3 c = vec3(.010, .011, .014) * (.5 + uLight * sun * 2.5 + uHaze * uAir);
        // It is polished like glass, so the sky shows in it at a shallow angle.
        float facing = abs(dot(n, ray));
        c += uHaze * uAir * .35 * pow(1. - facing, 3.);
        // A chart: seven discs on a winding path, and the path itself
        vec2 p = vec2(vLocal.x / ${(WIDE / 2).toFixed(1)}, vLocal.y / ${(WIDE / 2).toFixed(1)});
        float path = .55 * sin(p.y * .9) * cos(p.y * .37), glyph = line(p.x - path, .008), rise = mix(-1., 14., uWake);
        for (int i = 0; i < 7; i++) {
          vec2 at = vec2(0., 1. + float(i) * 1.62);
          at.x = .55 * sin(at.y * .9) * cos(at.y * .37);
          float d = length(p - at), size = .14 + .10 * fract(float(i) * .618);
          glyph = max(glyph * step(size, d), max(line(d - size, .012), line(d - size * .45, .01) * step(3.5, mod(float(i) * 2., 7.))));
        }
        float beat = .75 + .25 * sin(uTime * 1.7 - p.y * .8);
        c += vFace * glyph * (vec3(.05, .32, .36) * .35 + vec3(.35, 2.1, 2.3) * beat * smoothstep(rise + .6, rise - .6, p.y));
        gl_FragColor = vec4(mix(c, uHaze, 1. - exp(-uFog * distance(vPoint, uViewer))), 1.);
      }`,
  }))
  const beam = new Mesh(new CylinderGeometry(1.2, 2.2, 1500, 10, 1, true).translate(0, 750 + TALL, 0), paint({
    uniforms: { ...uniforms, uShine: shine },
    vertexShader: 'varying float vHigh; void main() { vHigh = position.y / 1500.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform float uShine, uTime; varying float vHigh; void main() { gl_FragColor = vec4(vec3(.10, .55, .62) * uShine * pow(max(0., 1. - vHigh), 2.) * (.7 + .3 * sin(uTime * 2. - vHigh * 40.)), 1.); }',
    ...additive, side: 2,
  }))
  beam.renderOrder = 6
  root.add(stone, beam)
  root.visible = false
  root.traverse((o) => (o.frustumCulled = false))
  return {
    root,
    update(ship: Ship, ground: Surface, anchor: Vector3, eye: Vector3, dt: number, headset: boolean) {
      const { body } = ground.host, { world } = body
      const small = world?.wonder === 'ruins'
      root.visible = !!world && (small || world.wonder === 'marker') && discoveries.hears(world)
      if (!root.visible) return
      const spot = markerSpot(world!), at = spot.clone().multiplyScalar(ground.radius(spot)), away = at.distanceTo(eye)
      root.visible = away < 40
      if (!root.visible) return
      root.position.copy(at).sub(anchor)
      // Among the ruins stands a small one.
      root.scale.setScalar(small ? 0.00008 : 0.001)
      // It faces east and west, wherever it stands.
      root.quaternion.setFromUnitVectors(UP, spot).multiply(turn.setFromAxisAngle(UP, 0.5))
      root.updateMatrix()
      const read = small ? away < 0.011 : noteHere(ship.world, body)?.read && discoveries.story.end !== 'rest'
      wake.value += ((read ? 1 : Math.max(0, 1 - away / 0.12) * 0.25) - wake.value) * (1 - Math.exp(-dt * 0.9))
      shine.value = read || small || discoveries.story.end === 'rest' ? 0 : Math.min(1, away / 0.3)
      beam.visible = shine.value > 0.01
      blend(beam.material, headset)
    },
  }
}
