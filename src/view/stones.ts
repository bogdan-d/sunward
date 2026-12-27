import { IcosahedronGeometry, InstancedMesh, PlaneGeometry, type IUniform } from 'three'
import { noiseGlsl } from './noise.ts'
import { paint } from './paint.ts'
import lamps from './glsl/lamps.glsl?raw'

/** One shared set of transforms for the stones and their soft contact shadows. */
export function stones(uniforms: Record<string, IUniform>) {
  const capacity = 3 * 27 ** 2
  const mesh = new InstancedMesh(new IcosahedronGeometry(1, 0), paint({
    uniforms,
    vertexShader: `
      varying vec3 vPoint, vLocal;
      varying float vTint;
      void main() {
        vec3 base = instanceMatrix[0].xyz;
        float seed = dot(normalize(base),vec3(3.,7.,13.));
        vTint = fract(seed);
        vLocal = position + seed;
        float chip = sin(dot(position,vec3(7.,11.,5.)) + seed);
        vPoint = (instanceMatrix * vec4(position * (1. + chip*.19),1.)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(vPoint,1.);
      }`,
    fragmentShader: noiseGlsl + lamps + `
      uniform vec3 uSun, uLight, uTint, uAnchor, uHaze, uViewer;
      uniform float uFog, uAir;
      uniform bool uIce, uVolcanic;
      varying vec3 vPoint, vLocal;
      varying float vTint;
      void main() {
        vec3 n = normalize(cross(dFdx(vPoint),dFdy(vPoint)));
        float day = smoothstep(-.04,.025,dot(normalize(uAnchor),uSun));
        float grit = noise(vLocal*3.)*.52 + noise(vLocal*24.)*.37;
        vec3 stone = uTint * (.33 + vTint*.53) * (1.+grit);
        if (uIce) stone = stone*vec3(.7,.9,1.1) + vec3(.034,.063,.078);
        if (uVolcanic) stone *= vec3(.31,.28,.33);
        vec3 ambient = vec3(.04,.055,.08)+.19*uHaze*uAir;
        vec3 color = stone * (ambient + uLight * max(0.,dot(n,uSun))*day + lamps(vPoint,n));
        gl_FragColor = vec4(mix(color,uHaze,1.-exp(-uFog*distance(vPoint,uViewer))),1.);
      }`,
  }), capacity)
  const shadows = new InstancedMesh(new PlaneGeometry(2, 2), paint({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: `
      uniform vec3 uSun;
      varying vec2 vUV;
      void main() {
        vUV = position.xy;
        vec3 x = instanceMatrix[0].xyz, y = instanceMatrix[1].xyz, z = instanceMatrix[2].xyz;
        vec3 up = normalize(y);
        float angle = dot(uSun,up);
        vec3 slant = (uSun - up*angle) * length(y) * .52 / max(.3, angle);
        vec3 along = 1.14 * (x * vUV.x - z * vUV.y);
        vec3 p = instanceMatrix[3].xyz + y*.045 + along - slant * (1. - dot(normalize(slant+1e-10),normalize(along))*.8);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p,1.);
      }`,
    fragmentShader: `
      varying vec2 vUV;
      void main(){ gl_FragColor = vec4(.006,.009,.014, .64*(1.-smoothstep(.72,1.05,length(vUV)))); }`,
  }), 0)
  mesh.frustumCulled = shadows.frustumCulled = false
  shadows.renderOrder = -3
  shadows.instanceMatrix = mesh.instanceMatrix
  function update(data: Float32Array) {
    shadows.visible = mesh.visible = data.length > 0
    if (!mesh.visible) return
    mesh.count = shadows.count = data.length / 16
    mesh.instanceMatrix.array.set(data)
    mesh.instanceMatrix.needsUpdate = true
  }
  return { mesh, shadows, update }
}
