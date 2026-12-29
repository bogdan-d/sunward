import { BackSide, DoubleSide, Group, Mesh, PlaneGeometry, SphereGeometry, type Vector3 } from 'three'
import { QUEST } from '../headset.ts'
import { additive, paint } from '../paint.ts'
import { noiseGlsl } from '../noise.ts'
import crust from '../glsl/orphan.frag?raw'

const surface = `
  varying vec3 vNormal, vEye;
  void main() {
    vec4 p = modelViewMatrix * vec4(position,1.);
    vNormal = normal;
    vEye = -p.xyz * mat3(modelViewMatrix);
    gl_Position = projectionMatrix * p;
  }`

/** Two tilted magnetic ovals, each a pleated sheet of gas lit along the field. */
function aurora(pole: number, phase: { value: number }) {
  const mesh = new Mesh(new PlaneGeometry(1,1, QUEST ? 224 : 360, QUEST ? 6 : 12), paint({
    ...additive, side: DoubleSide, forceSinglePass: true,
    uniforms: { uPole: { value: pole }, uPhase: phase },
    vertexShader: `
      uniform float uPole, uPhase;
      varying vec3 vRibbon;
      void main() {
        float a = uv.x * 6.2831853;
        float t = a - uPhase, h = uv.y;
        float folds = sin(7.*t + sin(5.*a + uPhase)) + .44 * sin(18.*a - 3.*uPhase);
        float b = 1.04 + .058 * folds + .1 * sin(3.*a + uPhase) + .09 * h;
        vec3 p = vec3(cos(b)*sin(a),uPole*sin(b),cos(b)*cos(a));
        p.yz = mat2(.943,.333,-.333,.943) * p.yz;
        p *= 1.013 + h * (.144 + .02 * folds);
        vRibbon = vec3(a,h,folds);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
      }`,
    fragmentShader: `
      uniform float uPhase;
      varying vec3 vRibbon;
      void main() {
        float a = vRibbon.x, h = vRibbon.y;
        float t = a + .012 * sin(h*4. + a*10. + uPhase) - .019 * vRibbon.z;
        float folds = .5 + .5 * sin(69.*t - 9.*uPhase + 2. * sin(7.*t));
        float lines = .5 + .5 * sin(203.*t + 13.*uPhase);
        float curtain = (.23 + .66 * folds + .25 * lines) * (.58 + .36 * sin(5.*a - 2.*uPhase));
        float low = smoothstep(0.,.17,h) * (1.-smoothstep(.17,.95,h));
        vec3 light = mix(vec3(.042,1.,.51), vec3(.24,.26,1.), smoothstep(.16,.66,h));
        light = mix(light,vec3(.99,.16,.52),smoothstep(.55,.95,h));
        gl_FragColor = vec4(light * low * curtain * .95,1.);
      }`,
  }))
  mesh.frustumCulled = false
  return mesh
}

export function orphan() {
  const group = new Group(), phase = { value: 0 }
  const geo = new SphereGeometry(1, QUEST ? 80 : 128, QUEST ? 48 : 80)
  const globe = new Mesh(geo, paint({
    uniforms: { uPhase: phase }, vertexShader: surface, fragmentShader: noiseGlsl + crust,
  }))
  const air = new Mesh(geo, paint({
    ...additive, side: BackSide, vertexShader: surface, fragmentShader: `
      varying vec3 vNormal, vEye;
      void main() {
        float d = abs(dot(normalize(vEye), normalize(vNormal)));
        gl_FragColor = vec4(vec3(.058,.21,.53) * smoothstep(.09,.29,d) * .32,1.);
      }`,
  }))
  air.scale.setScalar(1.043)
  group.add(globe,air,aurora(1,phase),aurora(-1,phase))
  return {
    group,
    update(seconds: number) {
      phase.value = seconds * Math.PI / 24
      group.rotation.y = phase.value
    },
    reading(_seconds: number, eye: Vector3) {
      const km = Math.max(0, Math.round((eye.length() - 1) * 6371))
      return `No parent star · Earth-sized\nAltitude · ${km.toLocaleString('en-GB')} km\nAuroras · above 80 km`
    },
  }
}
