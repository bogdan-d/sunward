uniform float uSpread, uRed, uPower;
varying vec3 vLocal;
varying float vCos;

void main() {
  vec3 n = normalize(vLocal);
  // The knots coast on the same rays as the plume expands.
  float relief = noise(3.9 * n);
  vec3 p = 11.0 * n + 2.2 * relief + 0.54 * sin(7.0 * n.zxy);
  float gas = fbm(p + 0.25 * uSpread, 3);
  float knot = smoothstep(-0.32, 0.39, relief + 1.1 * gas);
  float fibre = exp(-21.0 * abs(gas + 0.29 * relief));
  float rim = exp(-6.5 * abs(vCos));
  float polar = smoothstep(0.14, 0.88, abs(n.y) + 0.17 * relief);
  float cool = clamp(uRed + 0.54 * (1.0 - polar) * uSpread, 0.0, 1.0);
  vec3 blue = mix(vec3(0.08, 0.14, 1.0), vec3(0.39, 0.87, 1.0), knot);
  vec3 fire = mix(vec3(1.0, 0.016, 0.026), vec3(1.0, 0.42, 0.057), knot * knot);
  vec3 tint = mix(blue, fire, cool);
  float density = (0.043 + 0.40 * knot) * (0.29 + 1.3 * fibre) * (0.31 + 1.28 * rim);
  density += (0.15 + 0.77 * knot) * rim * rim;
  gl_FragColor = vec4(tint * (uPower * density), 1.0);
}
