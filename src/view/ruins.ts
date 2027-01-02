import { BoxGeometry, type BufferGeometry, CylinderGeometry, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, type IUniform, Matrix4, Quaternion, SphereGeometry, Vector3 } from 'three'
import { markerSpot } from '../sim/discoveries.ts'
import { axes, type Piece, ruinsOf } from '../sim/ruins.ts'
import type { Surface } from '../sim/surface.ts'
import { paint } from './paint.ts'

const UP = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0), Q = new Quaternion(), R = new Quaternion(), M = new Matrix4(), P = new Vector3(), S = new Vector3(), east = new Vector3(), north = new Vector3()

/** What is left of those who set up the stones. */
export function ruins(uniforms: Record<string, IUniform>) {
  const root = new Group(), most = 420
  const shapes: BufferGeometry[] = [new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new CylinderGeometry(0.42, 0.5, 1, 9).translate(0, 0.5, 0), new SphereGeometry(1, 22, 9, 0, 2 * Math.PI, 0, Math.PI / 2)]
  const meshes = shapes.map((shape, which) => {
    const mesh = new InstancedMesh(shape, paint({
      uniforms: { ...uniforms, uWhich: { value: which } },
      vertexShader: `
        varying vec3 vPoint, vNormal, vLocal, vSize; varying float vKind, vSeed;
        void main() {
          vSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)) * 1000.;
          vKind = instanceColor.x; vSeed = instanceColor.y;
          vLocal = position;
          vPoint = (instanceMatrix * vec4(position, 1.)).xyz;
          vNormal = normalize(mat3(instanceMatrix) * (normal / (vSize * vSize)));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(vPoint, 1.);
        }`,
      fragmentShader: `
        uniform vec3 uSun, uLight, uHaze, uViewer, uAnchor, uTint; uniform float uTime, uFog, uAir; uniform int uWhich;
        varying vec3 vPoint, vNormal, vLocal, vSize; varying float vKind, vSeed;
        float edge(float d, float w) { return 1. - smoothstep(w, w + fwidth(d) * 1.5, d); }
        void main() {
          vec3 p = vLocal * vSize, n = normalize(vNormal), glow = vec3(0.);
          if (!gl_FrontFacing) n = -n;
          vec3 stone = mix(vec3(.34, .31, .27), uTint * 1.5, .45) * (.75 + .4 * vSeed);
          if (vKind < .5) {
            // Broken off along a slant, with rows of openings
            float top = vSize.y * (1. - .28 * fract(vSeed * 7.)) + .22 * p.x * sin(vSeed * 40.) + .18 * p.z * cos(vSeed * 31.) + .7 * sin(p.x * 1.9 + p.z * 2.3);
            if (p.y > top && vSize.y > 5.) discard;
            vec2 cell = fract(vec2((abs(n.x) > .5 ? p.z : p.x) / 2.6 + .5, p.y / 3.4)) - .5;
            float hole = step(abs(cell.x), .23) * step(abs(cell.y), .30) * step(2., p.y) * step(7., vSize.y) * step(abs(dot(n, normalize(uAnchor))), .6);
            stone *= mix(1., .10, hole) * (.86 + .14 * step(.06, fract(p.y / 1.7)));
          } else if (vKind < 1.5) {
            if (uWhich == 2) {
              // Only the ribs and a few panes are left.
              float a = atan(vLocal.z, vLocal.x) * 3.8197, b = asin(clamp(vLocal.y, 0., 1.)) * 5.73;
              vec2 g = abs(fract(vec2(a + .5 * mod(floor(b), 2.), b)) - .5);
              float rib = step(.44, max(g.x, g.y)), pane = step(.72, fract(sin(dot(floor(vec2(a + .5 * mod(floor(b), 2.), b)), vec2(12.9, 78.2)) + vSeed) * 437.5));
              if (rib < .5 && pane < .5) discard;
              stone = mix(vec3(.05, .09, .11), vec3(.42, .44, .46), rib);
            } else stone = vec3(.36, .37, .39) * (.8 + .3 * vSeed);
          } else if (vKind < 2.5) {
            stone = vec3(.10, .115, .135);
            float line = edge(abs(p.x - .25 * sin(p.y * .8)), .05) * step(.5, abs(dot(n, vec3(0., 0., 1.))) + 1.);
            glow = line * vec3(.10, .62, .74) * (.55 + .45 * sin(uTime * .9 - p.y * .3)) * step(.45, abs(vLocal.z) + abs(vLocal.x) * .01);
          } else if (vKind < 3.5) {
            // Seeds, asleep
            stone = vec3(.16, .19, .22);
            float band = smoothstep(.30, .36, vLocal.y) * smoothstep(.84, .78, vLocal.y);
            glow = band * vec3(.10, .55, .32) * (.35 + .25 * sin(uTime * .7 + vSeed * 30.));
          } else {
            stone = vec3(.09, .10, .12);
            vec2 q = vec2(p.x, p.y - 21.) / 12.;
            float r = length(q), ring = edge(abs(r - 1.), .018) + edge(abs(r - .62), .012), seam = edge(abs(q.x), .010) * step(r, 1.);
            for (int i = 0; i < 7; i++) { float a = float(i) * .8976 + .3; ring += edge(abs(length(q - .81 * vec2(cos(a), sin(a))) - .075), .01); }
            glow = (ring + seam) * vec3(.22, 1.3, 1.5) * (.6 + .3 * sin(uTime * .8)) * step(0., dot(vPoint - uViewer, n) * -1.);
          }
          float day = smoothstep(-.04, .03, dot(normalize(uAnchor), uSun));
          vec3 ambient = vec3(.030, .036, .048) + .22 * uHaze * uAir;
          vec3 c = stone * (ambient * (.5 + .5 * smoothstep(0., 6., p.y)) + uLight * max(dot(n, uSun), 0.) * day) + glow;
          gl_FragColor = vec4(mix(c, uHaze, 1. - exp(-uFog * distance(vPoint, uViewer))), 1.);
        }`,
      side: which === 2 ? 2 : 0,
    }), most)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(3 * most), 3)
    mesh.frustumCulled = false
    root.add(mesh)
    return mesh
  })
  root.visible = false
  let built: unknown, pieces: Piece[] = [], spot: Vector3 | undefined
  const last = new Vector3()
  return {
    root,
    update(ground: Surface, anchor: Vector3, eye: Vector3) {
      const { body } = ground.host, { world } = body, plan = world && ruinsOf(world)
      root.visible = false
      if (!plan || !world) { built = undefined; return }
      if (!spot || built !== world) { spot = markerSpot(world); pieces = plan }
      const far = eye.distanceTo(P.copy(spot).multiplyScalar(body.radius))
      if (far > 60) return
      root.visible = true
      if (built === world && last.equals(anchor)) return
      built = world
      last.copy(anchor)
      axes(spot, east, north)
      const count = [0, 0, 0]
      pieces.forEach((piece, k) => {
        const at = P.copy(spot!).addScaledVector(east, piece.x / 1000 / body.radius).addScaledVector(north, piece.z / 1000 / body.radius).normalize(), r = ground.radius(at)
        Q.setFromUnitVectors(UP, at)
        // Turn the plan to face the same way wherever it stands.
        R.setFromAxisAngle(UP, -Math.atan2(X.set(1, 0, 0).applyQuaternion(Q).dot(north), X.dot(east)) + piece.turn)
        Q.multiply(R).multiply(R.setFromAxisAngle(X.set(1, 0, 0), piece.lean))
        const mesh = meshes[piece.shape]!, i = count[piece.shape]!++, sunk = piece.shape === 2 ? 0 : Math.min(2, piece.tall * 0.1)
        at.multiplyScalar(r - sunk / 1000).sub(anchor)
        mesh.setMatrixAt(i, M.compose(at, Q, S.set(piece.wide, piece.tall + sunk, piece.deep).multiplyScalar(0.001)))
        mesh.instanceColor!.setXYZ(i, piece.kind, k * 0.618 % 1, 0)
      })
      meshes.forEach((mesh, i) => {
        mesh.count = count[i]!
        mesh.visible = mesh.count > 0
        mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true
      })
    },
  }
}
