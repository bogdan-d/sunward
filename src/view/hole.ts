import { CustomBlending, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, Vector3 } from 'three'
import { paint } from './paint.ts'

/** A black hole for a headset, which has no time to bend the light around it as `Post` does: its shadow, and the ring of light that got away. */
export const hole = () => {
  const m = new Mesh(new PlaneGeometry(4, 4), paint({
    uniforms: { uPole: { value: new Vector3() }, uGas: { value: 0 } },
    vertexShader: `
      uniform vec3 uPole;
      varying vec2 vAt, vPole;
      void main() {
        vAt = position.xy;
        vPole = (mat3(viewMatrix) * uPole).xy;
        gl_Position = projectionMatrix * (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0) + vec4(position.xy * length(modelMatrix[0].xyz), 0.0, 0.0));
      }`,
    fragmentShader: `
      varying vec2 vAt, vPole;
      uniform float uGas;
      float bell(float x, float at, float width) { float d = (x - at) / width; return exp(-d * d); }
      void main() {
        float b = length(vAt), w = fwidth(b);
        float approach = dot(vAt, vec2(-vPole.y, vPole.x)) / max(b, 1e-5);
        vec3 tint = mix(vec3(1.0, 0.54, 0.21), vec3(0.72, 0.9, 1.35), 0.5 + 0.5 * approach);
        float beam = (0.12 + uGas) / pow(1.0 - 0.43 * approach, 3.0);
        vec3 light = tint * beam * (0.84 * bell(b, 1.04, 0.02 + w) + 0.17 * bell(b, 1.1, 0.074 + w) + 0.045 * bell(b, 1.18, 0.26));
        gl_FragColor = vec4(light, 1.0 - smoothstep(1.0 - w, 1.0 + w, b));
      }`,
    transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  }))
  m.frustumCulled = m.visible = false
  m.renderOrder = 9
  return m
}
