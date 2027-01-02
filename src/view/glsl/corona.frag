// The Sun's outer atmosphere on a camera-facing sheet. Brightness depends on where the ray passes closest
// to the Sun, so streamers stay fixed in space as the camera moves around them.
uniform float uTime;
uniform float uCompact;
uniform vec3 uStar; // colour of the star
uniform float uWhite;

uniform vec3 uEye;
uniform mat3 uSpin;
uniform float uExtent;
uniform float uDim;
uniform vec4 uTide;
varying vec3 vRay;

vec3 tint(vec3 c) { return mix(c, vec3(dot(c, vec3(0.48, 0.38, 0.14))) * 1.25, uWhite) * uStar; }

void main() {
  vec3 d = normalize(vRay);
  vec3 nearest = uEye - d * dot(uEye, d);
  float r = length(nearest);
#ifdef LEAN
  if (r > 4.5) discard;
#endif
  if (r > uExtent) discard;
  if (uCompact > 0.99) {
    gl_FragColor = vec4(uStar * (0.14 * exp(-12.0 * abs(r - 1.0)) + 0.024 * exp(-2.8 * abs(r - 1.0))), 1.0);
    return;
  }
  vec3 q = transpose(uSpin) * (nearest / r);
  float t = uTime * 0.02, high = max(r - 1.0, 0.0);
  float belt = 1.0 - 0.45 * q.y * q.y;                                         // streamers favour the equator
#ifdef LEAN
  vec3 sway = noises(q * 2.0 + high * 0.5 + t);
#else
  vec3 sway = vec3(noise(q * 2.0 + high * 0.5 + t), noise(q * 2.0 + 11.0 - t), noise(q * 2.0 + high * 0.4 + 23.0));
#endif
  float rays = clamp(0.62 + mix(1.15, 0.7, uDim) * fbm(q * 2.7 + sway * 0.35, 3) + mix(0.38, 0.16, uDim) * noise(q * 8.0 + sway * 0.8), 0.0, 2.0);
  float glow = 0.50 * exp(-high * 7.5) + 0.21 * exp(-high * 2.3) * rays + 0.055 / (1.0 + 5.0 * high * high) * rays * belt;
  glow *= 1.0 - smoothstep(uExtent * 0.3, uExtent, r);
  vec3 color = mix(vec3(1.0, 0.36, 0.07), vec3(1.0, 0.80, 0.58), smoothstep(0.0, 0.55, high)) * glow;

  // flames along the edge
  if (r > 1.0 && high < 0.15) {
    float lick = fbm(q * 17.0 + vec3(0.0, 0.0, high * 9.0 - t * 5.0), 4) + 0.40 * noise(q * 5.0 + t);
    color += vec3(1.0, 0.22, 0.03) * smoothstep(0.05, 0.55, lick + 0.24 - high * 11.0) * 0.85;
  }
  color = mix(color, vec3(dot(color, vec3(0.42, 0.36, 0.22))) * vec3(1.15, 1.0, 0.80), 0.55 * uDim);
  color *= smoothstep(0.0, 0.5, -dot(normalize(uEye), d)); // from close by, let it end before the sheet does
  gl_FragColor = vec4(tint(color) * mix(0.9, 1.5, uDim) * (1.0 - smoothstep(0.0, 0.45, uTide.w)), 1.0);
}
