uniform float uLight, uSpread, uLayer;
varying vec3 vLocal;
varying float vCos;

void main() {
  vec3 p = normalize(vLocal);
  // Features stay on the same rays as the ejecta coast away from the core.
  vec3 q = p * 3.3 + 2.4 * uLayer + uSpread * 0.15;
  float folds = noise(q);
  vec3 w = 3.5 * q + 2.7 * folds + 0.43 * sin(7.0 * p.yzx);
  float veins = fbm(w, 4);
  float knots = smoothstep(-0.15, 0.35, folds + 0.7 * veins);
  float strand = exp(-24.0 * abs(veins + 0.3 * folds));
  float rim = exp(-6.0 * abs(vCos));
  vec3 shock = vec3(0.15, 0.43, 1.0);
  vec3 gas = mix(vec3(0.74, 0.055, 0.085), vec3(1.0, 0.5, 0.11), smoothstep(-0.08, 0.35, folds));
  vec3 colour = mix(shock, gas, 0.18 + 0.8 * uLayer);
  #ifdef LEAN
    colour = mix(shock, gas, knots);
  #endif
  float density = (0.014 + 0.2 * knots) * (0.22 + 1.8 * strand) * (0.25 + 2.4 * rim);
  density += (0.03 + 0.8 * knots) * rim * rim * (0.25 + strand);
  colour = mix(vec3(0.78, 0.89, 1.0), colour, 0.48 + 0.52 * uSpread);
  gl_FragColor = vec4(uLight * colour * density, 1.0);
}
