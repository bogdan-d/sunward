uniform float uLayer, uLight;
varying vec3 vGas, vNormal, vView;

void main() {
  // The lace stays on the same fluid parcels as the shell expands.
  vec3 n = normalize(vGas);
  vec3 q = n * vec3(3.1, 4.6, 3.1) + 7.3 * uLayer;
  float fold = noise(q);
  vec3 w = 3.6 * q + 1.7 * fold + 0.33 * sin(11.0 * n.zxy);
  float fibre = noise(w);
  float branch = noise(w * 2.71 + fibre);
  float grain = noise(6.7 * w + 1.3 * branch);
  #ifndef LEAN
    grain += 0.52 * noise(15.7 * w);
  #endif
  float field = fibre + 0.53 * branch + 0.23 * grain;
  float pixel = fwidth(field);
  float thread = exp(-abs(field + 0.37 * fold) / (0.045 + 0.46 * pixel)) / (1.0 + 7.0 * pixel);
  float window = smoothstep(-0.33, 0.29, fold + 0.52 * field);
  float rim = exp(-6.8 * abs(dot(normalize(vNormal), normalize(vView))));
  float arc = sin(44.0 * n.y + 3.8 * fold + 1.35 * field);
  float curl = exp(-6.0 * abs(arc)) * (0.45 + 0.55 * window);
  float tips = smoothstep(0.33, 0.97, abs(n.y) + 0.26 * fold);
  vec3 gas = mix(vec3(0.018, 0.87, 0.82), vec3(0.18, 0.16, 1.0), smoothstep(0.0, 1.0, uLayer));
  gas = mix(gas, vec3(0.12, 0.64, 1.0), max(uLayer - 1.0, 0.0));
  vec3 fringe = mix(vec3(0.15, 1.0, 0.83), vec3(1.0, 0.075, 0.36), tips);
  vec3 colour = mix(gas, fringe, 0.14 + 0.6 * rim + 0.23 * tips);
  float depth = (0.13 + 0.87 * window) * (0.21 + 1.58 * rim);
  vec3 filaments = colour * (0.21 + 0.91 * thread + 0.45 * curl);
  filaments += mix(vec3(0.13, 0.57, 0.79), vec3(1.0, 0.45, 0.21), tips) * thread * rim;
  float fade = smoothstep(0.0, 0.095, length(vView));
  gl_FragColor = vec4(uLight * depth * fade * filaments, 1.0);
}
