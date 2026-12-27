import { CustomBlending, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry } from 'three'
import { paint } from './paint.ts'

/** A black hole for a headset, which has no time to bend the light around it as `Post` does: its shadow, and the ring of light that got away. */
export const hole = () => {
  const m = new Mesh(new PlaneGeometry(4, 4), paint({
    vertexShader: 'varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0) + vec4(position.xy * length(modelMatrix[0].xyz), 0.0, 0.0)); }',
    fragmentShader: `
      varying vec2 vAt;
      float bell(float x, float at, float width) { float d = (x - at) / width; return exp(-d * d); }
      void main() {
        float b = length(vAt), w = fwidth(b), swirl = 0.45 + 0.55 * vAt.x / max(b, 1e-5);
        vec3 light = vec3(1.0, 0.70, 0.42) * (0.25 + 1.5 * swirl * swirl) * (0.9 * bell(b, 1.04, 0.02 + w) + 0.16 * bell(b, 1.12, 0.09 + w) + 0.030 * bell(b, 1.24, 0.28));
        gl_FragColor = vec4(light, 1.0 - smoothstep(1.0 - w, 1.0 + w, b));
      }`,
    transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
  }))
  m.frustumCulled = m.visible = false
  m.renderOrder = 9
  return m
}
