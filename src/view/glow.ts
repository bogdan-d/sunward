import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, type IUniform, type Vector3 } from 'three'
import { QUEST } from './headset.ts'
import { noiseGlsl } from './noise.ts'
import { additive, paint } from './paint.ts'

type Uniforms = Record<string, IUniform>

/** Curtains of light standing on the ovals around Earth's magnetic poles, seen only against the night. */
export function aurora(shared: Uniforms): Mesh {
  const g = new BufferGeometry()
  const turn = 540, layers = 3, position: number[] = [], index: number[] = []
  for (const pole of [1, -1])
    for (let layer = 0; layer < layers; layer++)
      for (let i = 0; i <= turn; i++) {
        const n = position.length / 3
        for (const up of [0, 1]) position.push((i / turn) * 2 * Math.PI, up, pole * (layer + 1))
        if (i < turn) index.push(n, n + 1, n + 2, n + 1, n + 3, n + 2)
      }
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setIndex(index)
  const m = new Mesh(g, paint({
    uniforms: shared,
    vertexShader: noiseGlsl + `
      uniform mat3 uSpin, uCutFrame; uniform float uTime, uCut; uniform vec3 uSunDir;
      varying vec3 vAt; varying float vNight;
      void main() {
        float lon = position.x, side = sign(position.z), layer = abs(position.z) - 1.0;
        vec3 w = vec3(cos(lon), sin(lon), side * 3.0 + layer);
        float t = uTime * 0.035;
        // the oval hangs lower over the night side, and every sheet folds on its own
        float colat = 0.33 + layer * 0.024 + 0.030 * noise(w * 1.6 + t) + 0.012 * noise(w * vec3(5.0, 5.0, 1.0) - t * 1.7) + 0.004 * noise(w * vec3(17.0, 17.0, 1.0) + t * 3.0);
        // geomagnetic poles stand about ten degrees off the axis
        vec3 d = vec3(sin(colat) * cos(lon), cos(colat), sin(colat) * sin(lon));
        float tilt = 0.17;
        d = vec3(cos(tilt) * d.x + sin(tilt) * d.y, -sin(tilt) * d.x + cos(tilt) * d.y, d.z);
        d = mat3(0.31, 0.0, 0.95, 0.0, 1.0, 0.0, -0.95, 0.0, 0.31) * d * side;
        vNight = (1.0 - smoothstep(-0.22, 0.08, dot(uSpin * d, uSunDir)));
        vec3 at = uSpin * d;
        if (uCut > 0.0 && dot(at, uCutFrame[1]) > 0.0 && atan(abs(dot(at, uCutFrame[0])), dot(at, uCutFrame[2])) < uCut * 0.9) vNight = 0.0;
        vAt = vec3(lon, position.y, position.z);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(at * (1.012 + 0.040 * position.y), 1.0);
      }`,
    fragmentShader: noiseGlsl + `
      uniform float uTime; varying vec3 vAt; varying float vNight;
      void main() {
        if (vNight < 0.01) discard;
        float t = uTime, up = vAt.y;
        vec3 w = vec3(cos(vAt.x), sin(vAt.x), vAt.z);
        float rays = 0.5 + 0.5 * noise(w * vec3(150.0, 150.0, 3.0) + vec3(0.0, 0.0, t * 0.25));
        float patches = smoothstep(-0.25, 0.45, noise(w * vec3(2.4, 2.4, 2.0) + vec3(t * 0.03, 0.0, 0.0)));
        float body = smoothstep(0.0, 0.06, up) * pow(max(1.0 - up, 0.0), 2.2) * (0.35 + rays * 0.9) * patches;
        vec3 color = mix(vec3(0.10, 1.0, 0.42), vec3(0.62, 0.16, 0.85), smoothstep(0.18, 0.85, up));
        gl_FragColor = vec4(color * body * vNight * 0.20, 1.0);
      }`,
    side: DoubleSide, ...additive,
  }))
  m.renderOrder = 3
  m.frustumCulled = false
  return m
}

/** Enceladus sprays its ocean out of cracks at the south pole; sunlight catches the ice from behind. */
export function geysers(shared: Uniforms): Mesh {
  const jets = 14, g = new BufferGeometry(), position: number[] = [], jet: number[] = [], index: number[] = []
  for (let j = 0; j < jets; j++) {
    const crack = Math.floor(j / 4) - 1.5, along = ((j % 4) - 1.5) * 0.06
    const [x, z] = [crack * 0.055 + 0.012 * Math.sin(j * 7.1), along + 0.015 * Math.cos(j * 5.3)]
    for (let i = 0; i <= 20; i++) {
      const n = position.length / 3
      for (const s of [-1, 1]) {
        position.push(i / 20, s, j)
        jet.push(x, z)
      }
      if (i < 20) index.push(n, n + 1, n + 2, n + 1, n + 3, n + 2)
    }
  }
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setAttribute('aVent', new BufferAttribute(new Float32Array(jet), 2))
  g.setIndex(index)
  const m = new Mesh(g, paint({
    uniforms: shared,
    vertexShader: `
      attribute vec2 aVent; uniform mat3 uSpin; uniform vec3 uEye; varying vec3 vAt;
      void main() {
        vec3 base = vec3(aVent.x, -sqrt(1.0 - dot(aVent, aVent)), aVent.y), dir = normalize(base + vec3(aVent.x, 0.0, aVent.y) * 1.6);
        float s = position.x;
        vec3 p = uSpin * (base + dir * s * 1.15), side = normalize(cross(uSpin * dir, uEye - p));
        vAt = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p + side * position.y * (0.010 + 0.17 * s), 1.0);
      }`,
    fragmentShader: noiseGlsl + `
      uniform float uTime; uniform vec3 uSunDir, uEye; varying vec3 vAt;
      void main() {
        float s = vAt.x, across = max(1.0 - vAt.y * vAt.y, 0.0);
        float puffs = 0.65 + 0.6 * noise(vec3(s * 7.0 - uTime * 0.5, vAt.y * 1.5, vAt.z * 3.7));
        float backlit = pow(max(1.36 - 1.2 * dot(normalize(uEye), -uSunDir), 0.05), -1.5);
        gl_FragColor = vec4(vec3(0.80, 0.90, 1.0) * across * across * exp(-s * 3.6) * (1.0 - smoothstep(0.6, 1.0, s)) * puffs * min(backlit, 6.0) * 0.085, 1.0);
      }`,
    side: DoubleSide, ...additive,
  }))
  m.renderOrder = 3
  m.frustumCulled = false
  return m
}

/** Pele on Io: a canopy of ash and gas 300 km high that rains down in a wide ring, and the jet that feeds it. */
export function eruption(shared: Uniforms, vent: Vector3): Mesh {
  const around = QUEST ? 48 : 72, rows = 14, position: number[] = [], index: number[] = []
  // The canopy, and then the jet as a narrow cone. The third number tells them apart.
  for (const part of [0, 1]) {
    const first = position.length / 3
    for (let i = 0; i <= rows; i++) for (let k = 0; k <= around; k++) position.push(i / rows, k / around * 2 * Math.PI, part)
    for (let i = 0; i < rows; i++) for (let k = 0; k < around; k++) { const n = first + i * (around + 1) + k; index.push(n, n + 1, n + around + 1, n + 1, n + around + 2, n + around + 1) }
  }
  const m = new Mesh(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(position), 3)), paint({
    uniforms: { ...shared, uVent: { value: vent } },
    vertexShader: `
      uniform mat3 uSpin; uniform vec3 uEye, uVent; varying vec3 vAt; varying float vEdge;
      void main() {
        vec3 a = normalize(cross(uVent, vec3(0.0, 1.0, 0.0))), b = cross(a, uVent), r = a * cos(position.y) + b * sin(position.y);
        float s = position.x, u = s * 1.25;
        vec3 p = uVent * (1.0 + 0.165 * (1.0 - u * u)) + r * 0.33 * u, n = normalize(uVent + r * u);
        if (position.z > 0.5) { p = uVent * (1.0 + 0.15 * s) + r * (0.006 + 0.05 * s * s); n = r; }
        p = uSpin * p;
        vAt = position;
        vEdge = 1.0 - abs(dot(uSpin * n, normalize(uEye - p)));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: noiseGlsl + `
      uniform float uTime; uniform mat3 uSpin; uniform vec3 uSunDir, uEye, uVent; varying vec3 vAt; varying float vEdge;
      void main() {
        float s = vAt.x, e = clamp(vEdge, 0.0, 1.0), jet = step(0.5, vAt.z);
        // Ash rises in the jet, turns over and falls in curtains.
        vec2 round = vec2(cos(vAt.y), sin(vAt.y));
        float curtain = 0.55 + 0.55 * noise(vec3(round * 9.0, s * 3.2 - uTime * (0.10 + 0.25 * jet))) + 0.25 * noise(vec3(round * 31.0, s * 6.0 - uTime * 0.3));
        float canopy = (0.10 + 0.9 * e * e * e) * smoothstep(1.0, 0.72, s), column = (1.0 - e * e) * exp(-s * 2.2) * 1.4;
        float lit = smoothstep(-0.38, 0.05, dot(uSpin * uVent, uSunDir)), backlit = pow(max(1.36 - 1.2 * dot(normalize(uEye), -uSunDir), 0.05), -1.5);
        vec3 color = mix(vec3(0.62, 0.66, 0.95), vec3(1.0, 0.82, 0.55), smoothstep(0.35, 1.0, s)) * lit * min(backlit, 4.0);
        color = mix(color, color + vec3(1.3, 0.34, 0.05) * exp(-s * 9.0), jet);
        gl_FragColor = vec4(color * max(curtain, 0.0) * mix(canopy, column, jet) * 0.20, 1.0);
      }`,
    side: DoubleSide, ...additive,
  }))
  m.geometry.setIndex(index)
  m.renderOrder = 3
  m.frustumCulled = false
  return m
}
