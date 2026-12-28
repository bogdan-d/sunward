import { CylinderGeometry, DynamicDrawUsage, Group, InstancedMesh, Matrix3, Matrix4, Mesh, Quaternion, TorusGeometry, Vector3, type IUniform, type WebGLRenderer } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { AXLE, LOCK, RIM, TYRE, type Rover } from '../sim/rover.ts'
import { roverPanel } from './rover-panel.ts'
import { parts } from './hull.ts'
import { paint } from './paint.ts'
import lamps from './glsl/lamps.glsl?raw'

const rubber = 0x141b25, tread = 0x28313c, navy = 0x152438, steel = 0x708599, pearl = 0xdde8ec
const brass = 0xe9933e, copper = 0xbd5724, cyan = 0x48ceff, ember = 0xff9942, beam = 0xd7f0ff, tail = 0xfff3cf
const axle = new Vector3(1, 0, 0), up = new Vector3(0, 1, 0)
const a = new Vector3(), b = new Vector3(), delta = new Vector3(), size = new Vector3()
const transform = new Matrix4(), orient = new Quaternion(), spin = new Quaternion()

function workshop() {
  const p = parts()
  function shell(c: number, x: number, y: number, z: number, w: number, h: number, d: number, r: number, pitch = 0) {
    const g = new RoundedBoxGeometry(w, h, d, 1, r)
    // The other fittings in the merged hull are indexed.
    g.setIndex(Array.from({ length: g.attributes.position!.count }, (_, i) => i))
    p.add(g.rotateX(pitch).translate(x, y, z), c)
  }
  function tube(c: number, r: number, x: number, y: number, z: number, u: number, v: number, w: number) {
    a.set(x, y, z)
    b.set(u, v, w)
    delta.subVectors(b, a)
    const shape = new CylinderGeometry(r, r, delta.length(), 10)
    p.add(shape.applyQuaternion(orient.setFromUnitVectors(up, delta.normalize())).translate((x + u) / 2, (y + v) / 2, (z + w) / 2), c)
  }
  return { ...p, shell, tube }
}

/** Lynx, an open survey buggy. The seat, roll cage, panniers and instruments share one chassis. */
function chassis() {
  const { box, shell, tube, geometry } = workshop()
  shell(navy, 0, -0.15, 0, 1.52, 0.39, 3.9, 0.14)
  shell(steel, 0, -0.32, 0, 1.25, 0.14, 3.52, 0.06)
  shell(pearl, 0, 0.055, -1.35, 1.65, 0.38, 1.32, 0.14, -0.13)
  shell(navy, 0, 0.1, -1.99, 1.53, 0.21, 0.14, 0.07)
  box(cyan, 0, 0.105, -2.064, 0.62, 0.019, 0.012)
  for (let i = -3; i <= 3; i++) box(steel, i * 0.082, 0.228, -1.41, 0.047, 0.035, 0.41, 0, -0.13)
  // Recessed driving position, protective brow and curved equipment spine.
  shell(rubber, 0, 0.075, 0, 0.74, 0.24, 0.76, 0.09)
  shell(navy, 0, 0.52, 0.36, 0.72, 0.94, 0.22, 0.105, 0.17)
  shell(steel, 0, 0.95, 0.42, 0.43, 0.36, 0.18, 0.08)
  shell(navy, 0, 0.247, -1.109, 1.49, 0.4, 0.34, 0.085)
  shell(steel, 0, 0.409, -0.945, 1.391, 0.336, 0.114, 0.045, -0.44)
  shell(rubber, 0, 0.428, -0.908, 1.348, 0.297, 0.043, 0.019, -0.44)
  tube(rubber, 0.062, 0, 0.38, -0.946, 0, 0.54, -0.63)
  tube(steel, 0.041, 0, 0.408, -0.93, 0, 0.545, -0.623)
  for (const s of [-1, 1]) {
    shell(navy, s * 0.532, 0.241, -0.247, 0.204, 0.122, 0.839, 0.042, 0.12)
    for (let i = 0; i < 6; i++) {
      const z = -0.56 + i * 0.076
      box(i < 4 ? steel : copper, s * 0.533, 0.318 + (z + 0.24) * 0.12, z, 0.14, 0.036, 0.055, 0, 0.12)
      box(i < 4 ? cyan : ember, s * 0.54, 0.337 + (z + 0.24) * 0.12, z, 0.05, 0.004, 0.007, 0, 0.12)
    }
    tube(steel, 0.024, s * 0.554, 0.19, -0.46, s * 0.554, 0.028, -0.46)
    shell(steel, s * 0.33, 0.24, 0.031, 0.097, 0.237, 0.57, 0.041)
    for (let j = 0; j < 5; j++) box(rubber, s * 0.509, 0.219, -0.818 + j * 0.017, 0.246, 0.016, 0.01, 0, 0.64)
    tube(steel, 0.025, s * 0.637, 1.268, -0.336, s * 0.637, 1.268, 0.092)
    tube(brass, 0.018, s * 0.637, 1.276, -0.319, s * 0.637, 1.322, -0.319)
    tube(brass, 0.018, s * 0.637, 1.276, 0.075, s * 0.637, 1.322, 0.075)
  }
  box(steel, 0, 0.054, -0.57, 1.23, 0.035, 0.68)
  for (const x of [-0.19, 0.19]) {
    box(rubber, x, 0.124, -0.638, 0.19, 0.038, 0.285, 0, 0.4)
    for (let i = 0; i < 4; i++) box(steel, x, 0.115 + 0.022 * i, -0.55 - 0.05 * i, 0.145, 0.013, 0.025, 0, 0.4)
  }
  box(cyan, 0, 0.565, -0.955, 0.398, 0.008, 0.012, 0, -0.44)
  shell(pearl, 0, 1.38, -0.04, 1.7, 0.12, 1.48, 0.055)
  shell(navy, 0, 1.311, -0.055, 1.6, 0.045, 1.42, 0.022)
  box(copper, 0, 1.448, -0.03, 0.28, 0.02, 1.32)
  for (const x of [-0.47, 0.47]) {
    box(steel, x, 1.45, -0.04, 0.56, 0.025, 1.3)
    for (let i = 0; i < 6; i++) box(navy, x, 1.466, 0.49 - i * 0.21, 0.53, 0.009, 0.196)
    for (const dx of [-0.13, 0, 0.13]) box(steel, x + dx, 1.472, -0.04, 0.006, 0.004, 1.29)
  }
  shell(pearl, 0, 0.23, 1.24, 1.6, 0.68, 1.39, 0.13)
  shell(navy, 0, 0.35, 1.89, 1.47, 0.42, 0.22, 0.07)
  for (let i = -4; i <= 4; i++) box(steel, i * 0.083, 0.34, 2.01, 0.027, 0.22, 0.048)
  shell(steel, 0, -0.145, 1.935, 1.73, 0.128, 0.213, 0.05)
  box(rubber, 0, 0.059, 1.96, 1.4, 0.093, 0.038)
  box(cyan, 0, 0.06, 1.983, 0.525, 0.014, 0.012)
  for (let i = 0; i < 7; i++) box(navy, 0, 0.578, 0.83 + i * 0.137, 0.76, 0.035, 0.09)
  for (const s of [-1, 1]) {
    const x = s * 0.745
    tube(steel, 0.047, x, 0.32, -1.26, x, 1.34, -0.66)
    tube(navy, 0.069, x, 0.16, 0.84, x, 1.36, 0.5)
    tube(pearl, 0.05, x, 0.46, 1.68, x, 1.3, 0.48)
    tube(brass, 0.034, x, 0.3, -0.81, x, 0.3, 0.75)
    tube(steel, 0.043, x, -0.05, -0.86, x, -0.05, 0.87)
    tube(steel, 0.038, s * 0.29, -0.25, -2.03, s * 0.76, -0.22, -2.03)
    shell(brass, x, 0.163, -1.27, 0.165, 0.22, 0.88, 0.06, -0.13)
    shell(pearl, x, 0.065, 0, 0.16, 0.28, 1.24, 0.045)
    box(copper, s * 0.829, 0.056, 0.05, 0.009, 0.097, 0.99)
    box(cyan, s * 0.836, 0.056, -0.3, 0.012, 0.034, 0.22)
    for (let i = 0; i < 3; i++) box(brass, s * 0.837, 0.056, 0.24 + i * 0.081, 0.012, 0.094, 0.042, 0, -0.33)
    box(steel, s * 0.8, 0.287, 1.304, 0.024, 0.318, 0.814)
    for (let i = 0; i < 10; i++) box(navy, s * 0.817, 0.29, 0.976 + 0.072 * i, 0.028, 0.232, 0.046, 0, -0.22)
    for (const z of [0.815, 1.81]) box(copper, s * 0.803, 0.2, z, 0.038, 0.443, 0.048)
    tube(brass, 0.025, x, 0.68, 0.595, x, 1.02, 0.501)
    tube(steel, 0.031, x, 0.11, 1.98, x, 0.442, 1.98)
    tube(copper, 0.035, s * 0.61, -0.146, 2.032, s * 0.61, -0.26, 2.08)
    tube(brass, 0.035, s * 0.61, -0.26, 2.08, s * 0.435, -0.26, 2.08)
    tube(copper, 0.035, s * 0.435, -0.26, 2.08, s * 0.435, -0.146, 2.032)
    shell(brass, s * 0.597, 0.63, 1.27, 0.32, 0.4, 0.99, 0.064)
    for (const z of [0.98, 1.56]) box(navy, s * 0.597, 0.64, z, 0.339, 0.425, 0.065)
    shell(steel, s * 0.62, 0.125, -2.015, 0.41, 0.19, 0.133, 0.054)
    box(beam, s * 0.62, 0.134, -2.086, 0.313, 0.084, 0.016)
    box(ember, s * 0.851, 0.12, -1.96, 0.025, 0.061, 0.184)
    box(tail, s * 0.568, 0.36, 2.012, 0.229, 0.082, 0.024)
    box(cyan, s * 0.602, 1.378, -0.787, 0.266, 0.036, 0.016)
    for (const z of [-AXLE, 0, AXLE]) {
      shell(steel, s * 0.97, 0.169, z, 0.43, 0.084, 0.849, 0.04)
      box(pearl, s * 1.16, 0.186, z, 0.038, 0.057, 0.741)
      box(navy, s * 0.67, -0.245, z, 0.19, 0.27, 0.38)
      box(copper, s * 0.776, -0.2, z, 0.044, 0.13, 0.23)
    }
  }
  // Twin survey optics and a short whip aerial.
  tube(steel, 0.042, 0.54, 0.72, 1.3, 0.54, 1.62, 1.3)
  shell(navy, 0.54, 1.64, 1.3, 0.46, 0.19, 0.22, 0.06)
  for (const x of [0.415, 0.665]) {
    tube(steel, 0.07, x, 1.65, 1.2, x, 1.65, 1.12)
    tube(cyan, 0.043, x, 1.65, 1.12, x, 1.65, 1.11)
  }
  tube(navy, 0.013, -0.57, 0.72, 1.22, -0.57, 1.99, 1.31)
  tube(ember, 0.017, -0.57, 1.95, 1.31, -0.57, 2.01, 1.31)
  return geometry()
}

function steeringWheel() {
  const { add, box, geometry, shell } = workshop()
  add(new TorusGeometry(RIM, 0.018, 10, 56), rubber)
  add(new TorusGeometry(RIM - 0.017, 0.004, 6, 48), steel)
  for (const s of [-1, 1]) {
    box(steel, s * 0.105, 0.002, 0, 0.124, 0.041, 0.021, s * 0.08)
    shell(navy, s * 0.094, 0, 0.012, 0.064, 0.047, 0.024, 0.01)
    for (const y of [-0.009, 0.009]) box(y < 0 ? cyan : ember, s * 0.094, y, 0.024, 0.021, 0.004, 0.002)
    shell(navy, s * 0.166, 0, 0.002, 0.044, 0.109, 0.046, 0.022)
    for (let i = -3; i <= 3; i++) box(tread, s * 0.166, i * 0.011, 0.025, 0.024, 0.003, 0.002)
    box(steel, s * 0.043, -0.101, 0, 0.026, 0.129, 0.019, s * 0.29)
  }
  for (const [radius, z, color] of [[0.071, 0, rubber], [0.063, 0.018, steel], [0.057, 0.021, navy]] as const) {
    add(new CylinderGeometry(radius, radius, 0.022, 32).rotateX(Math.PI / 2).translate(0, 0, z), color)
  }
  for (const s of [-1, 1]) box(cyan, s * 0.013, 0.003, 0.033, 0.007, 0.05, 0.003, s * 0.51)
  box(ember, 0, -0.006, 0.033, 0.008, 0.008, 0.003)
  box(ember, 0, RIM, 0.001, 0.023, 0.038, 0.037)
  return geometry()
}

function tyre() {
  const { add, geometry, box } = parts()
  const drum = (c: number, r: number, w: number) => add(new CylinderGeometry(r, r, w, 28).rotateZ(Math.PI / 2), c)
  drum(rubber, TYRE - 0.03, 0.345)
  drum(steel, 0.281, 0.363)
  drum(navy, 0.242, 0.373)
  drum(brass, 0.124, 0.41)
  drum(steel, 0.087, 0.43)
  for (const s of [-1, 1]) {
    add(new TorusGeometry(0.35, 0.055, 6, 28).rotateY(Math.PI / 2).translate(0.129 * s, 0, 0), tread)
    for (let i = 0; i < 8; i++) {
      const t = i * Math.PI / 4
      box(pearl, s * 0.193, 0.182 * Math.cos(t), 0.182 * Math.sin(t), 0.018, 0.135, 0.043, 0, t)
    }
  }
  for (let i = 0; i < 24; i++) {
    const t = i * Math.PI / 12
    box(tread, 0, 0.424 * Math.cos(t), 0.424 * Math.sin(t), 0.359, 0.042, 0.062, 0, t)
  }
  return geometry()
}

function linkage() {
  const { add, geometry } = parts()
  add(new CylinderGeometry(0.046, 0.046, 1, 8).translate(0, 0.5, 0), steel)
  add(new CylinderGeometry(0.065, 0.065, 0.53, 8).translate(0, 0.27, 0), brass)
  return geometry()
}

export function roverUniforms() {
  return {
    uRover: { value: new Vector3() }, uRoverFrame: { value: new Matrix3() }, uDeployed: { value: false },
    uRoverLights: { value: false }, uBraking: { value: false },
  }
}

/** Wheels and shock absorbers move independently in two instanced draws. */
export function roverView(uniforms: Record<string, IUniform>, renderer: WebGLRenderer) {
  const root = new Group()
  root.scale.setScalar(0.001)
  const material = paint({
    uniforms,
    vertexShader: `
      attribute vec4 tint;
      varying vec4 coat;
      varying vec3 at, n;
      uniform vec3 uRover;
      uniform mat3 uRoverFrame;
      void main(){
        vec3 p = position, N = normal;
        #ifdef USE_INSTANCING
          p = (instanceMatrix * vec4(p,1.)).xyz;
          N = mat3(instanceMatrix) * N;
        #endif
        at = uRover + uRoverFrame * p * .001;
        n = uRoverFrame * N;
        coat = tint;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
      }`,
    fragmentShader: lamps + `
      varying vec4 coat;
      varying vec3 at, n;
      uniform vec3 uSun, uLight, uViewer, uHaze;
      uniform bool uBraking;
      uniform float uFog;
      void main(){
        vec3 N = normalize(n);
        vec3 view = uViewer-at;
        float diffuse = max(0.,dot(N,uSun));
        float fill = .54 + .46*dot(N,uRoverFrame[1]);
        vec3 light = vec3(.12,.18,.27)*fill + diffuse*uLight + lamps(at,N);
        vec3 h = normalize(uSun+normalize(view));
        float glint = pow(max(0.,dot(N,h)),32.);
        vec3 c = coat.rgb*light + (.035 + .22*coat.r) * uLight * diffuse * glint;
        if (coat.a > 2.5) c = uBraking ? vec3(6.,.062,.018) : vec3(.34,.009,.003);
        else if (coat.a > 1.5) c = coat.rgb * (uRoverLights ? 3. : .026);
        else if (coat.a > .5) c = coat.rgb;
        gl_FragColor = vec4(mix(c,uHaze,1.-exp(-uFog*length(view))),1.);
      }`,
  })
  const body = new Mesh(chassis(), material)
  const wheels = new InstancedMesh(tyre(), material, 6)
  const links = new InstancedMesh(linkage(), material, 12)
  for (const mesh of [wheels, links]) {
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.frustumCulled = false
  }
  const panel = roverPanel(renderer), column = new Group()
  column.position.set(0, 0.54, -0.63)
  column.rotation.x = -0.45
  const rim = new Mesh(steeringWheel(), material)
  column.add(rim)
  root.add(body, wheels, links, panel.mesh, column)

  function update(rover: Rover | undefined, anchor: Vector3, dt: number) {
    root.visible = !!rover
    if (!rover) return
    root.position.copy(rover.centre).multiplyScalar(0.001).sub(anchor)
    root.quaternion.copy(rover.attitude)
    rim.rotation.z = -rover.helm * LOCK
    panel.update(rover, dt)
    uniforms.uRover!.value.copy(root.position)
    uniforms.uRoverFrame!.value.setFromMatrix4(transform.makeRotationFromQuaternion(rover.attitude))
    let i = 0, j = 0
    for (const w of rover.wheels) {
      orient.setFromAxisAngle(up, w.turn).multiply(spin.setFromAxisAngle(axle, w.spin))
      b.set(w.x, w.y, w.z)
      wheels.setMatrixAt(i++, transform.compose(b, orient, size.setScalar(1)))
      for (const s of [-1, 1]) {
        a.set(Math.sign(w.x) * 0.63, -0.18, w.z + 0.27 * s)
        delta.subVectors(b, a)
        size.set(1, delta.length(), 1)
        orient.setFromUnitVectors(up, delta.normalize())
        links.setMatrixAt(j++, transform.compose(a, orient, size))
      }
    }
    wheels.instanceMatrix.needsUpdate = links.instanceMatrix.needsUpdate = true
  }
  return { root, update, column }
}
