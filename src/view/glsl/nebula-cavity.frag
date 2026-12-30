uniform float uWind, uPhase;
varying vec3 vGas;
varying float vFacing;

void main() {
  float h = abs(vGas.y);
  vec3 p = vGas * vec3(9.0, 3.2, 9.0);
  p.y -= sign(vGas.y) * 1.6 * uPhase;
  float fold = noise(p);
  float fibre = noise(3.2 * p + fold);
  #ifndef LEAN
    fibre += 0.46 * noise(8.7 * p + 1.5 * fibre);
  #endif
  float thread = exp(-12.0 * abs(fibre + 0.4 * fold));
  float rim = exp(-6.0 * abs(abs(vFacing)-.14-.09*fold)) * smoothstep(.0,.19,abs(vFacing));
  float arc = exp(-5.0 * abs(sin(29.0 * h + 2.2 * fold - 13.0 * uPhase)));
  float end = h / max(sqrt(uWind), 0.001) + 0.14 * fold;
  float fade = uWind * smoothstep(0.0, 0.09, h) * (1.0 - smoothstep(0.53, 0.98, end));
  float light = (0.1 + 1.17 * rim) * (0.25 + thread + 0.63 * arc) * (0.75 + fold);
  vec3 tint = mix(vec3(1.0, 0.25, 0.048), vec3(0.078, 0.48, 1.0), smoothstep(0.13, 0.71, h + 0.18 * fibre));
  gl_FragColor = vec4(tint * light * fade, 1.0);
}
