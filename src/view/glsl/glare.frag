// Glare inside the camera's own optics: always the same size on screen, however far away the Sun is.
uniform float uStrength;
uniform vec3 uStar;
varying vec2 vUv;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float a = atan(p.y, p.x);
  float core = 0.0022 / (r * r + 0.0009);
  float halo = 0.055 * exp(-r * 5.0);
  float spokes = pow(abs(cos(a * 3.0 + 0.3)), 90.0) * 0.6 + pow(abs(cos(a * 3.0 + 0.82)), 160.0) * 0.3;
  float light = core + halo + spokes * 0.05 * exp(-r * 7.0) / (r * 6.0 + 0.12);
  light *= (1.0 - smoothstep(0.55, 1.0, r));
  gl_FragColor = vec4(mix(vec3(1.0, 0.74, 0.46), vec3(1.0, 0.95, 0.88), exp(-r * 9.0)) * light * uStrength * uStar, 1.0);
}
