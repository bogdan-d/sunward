import { AdditiveBlending, CustomBlending, OneFactor, OneMinusDstColorFactor, ShaderMaterial, type IUniform, type Material, type ShaderMaterialParameters } from 'three'
import { noiseUniforms } from './noise.ts'

/**
 * How bright to make the picture, or below zero to leave light as it is, for `Post` to add its glow and develop. A headset
 * has no time for that, so there everything that is drawn comes out as the colours of a screen.
 */
export const exposure: IUniform<number> = { value: -1 }

/** Turns light into colours as film would, and those into the numbers a screen wants. */
export const FILM = `
  vec3 film(vec3 c) {
    // very bright colours bleach towards white
    float peak = max(c.r, max(c.g, c.b));
    c = mix(c, vec3(peak), smoothstep(1.5, 14.0, peak) * 0.55) * 0.86;
    return clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  }
  vec3 encode(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }`

/**
 * Colours do not add up as light does. So a veil that knows what is behind it takes up the difference, and any other lets
 * through what gives a sunlit surface the right brightness.
 */
const VEIL = `
    float ground = (behind < 0.0 ? 0.35 : max(behind, 0.0001)) * uExposure, clear = 1.0 - gl_FragColor.a;
    vec3 bare = encode(film(vec3(ground))), both = encode(film(light + ground * clear));
    float through = dot(behind < 0.0 ? both - shown : encode(film(vec3(ground * clear))), vec3(1.0)) / max(dot(bare, vec3(1.0)), 1e-5);
    if (behind >= 0.0) shown = both - through * bare;
    gl_FragColor.a = 1.0 - clamp(through, 0.0, 1.0);`

/**
 * Have a fragment shader develop what it draws, when asked to. A `veil`, such as air, lets part of what is behind it through.
 */
export const developed = (fragment: string, veil = false) => `
  float behind = -1.0; // how bright whatever is behind it is, for a veil that knows
  #define main picture
  ${fragment}
  #undef main
  uniform float uExposure;
  ${FILM}
  void main() {
    picture();
    if (uExposure < 0.0) return;
    // a breath of grain hides banding in the dark gradients
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
    vec3 light = gl_FragColor.rgb * uExposure, shown = encode(film(light));
    ${veil ? VEIL : ''}
    gl_FragColor.rgb = shown + grain / 255.0;
  }`

/** The same for one of three's own materials. */
export const develops: Material['onBeforeCompile'] = (shader) => {
  shader.uniforms.uExposure = exposure
  shader.fragmentShader = developed(shader.fragmentShader)
}

/** A material for something in the scene. */
export const paint = ({ uniforms, fragmentShader, ...rest }: ShaderMaterialParameters & { fragmentShader: string }) =>
  new ShaderMaterial({ ...rest, uniforms: { ...uniforms, ...noiseUniforms, uExposure: exposure }, fragmentShader: developed(fragmentShader, rest.blending === CustomBlending) })

/** For things that only add light. */
export const additive = { blending: AdditiveBlending, depthWrite: false, transparent: true } as const

/** Light adds up, but the colours of a screen must not, or they would soon be white. */
export function blend(m: Material, screen: boolean) {
  if (screen && m.blending === AdditiveBlending) Object.assign(m, { blending: CustomBlending, blendSrc: OneMinusDstColorFactor, blendDst: OneFactor })
  else if (!screen && m.blending === CustomBlending && m.blendSrc === OneMinusDstColorFactor) m.blending = AdditiveBlending
}
