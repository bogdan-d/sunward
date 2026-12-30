varying vec3 vExit, vRay;
uniform float uFall, uTurn, uLight, uWind, uDisk;

// Estimate the column through a contracting ellipsoid and the gas left outside
// it. Sampling the closest approach keeps a thin, tilted waist visible edge on.
void main() {
  float range = max(length(vRay), 1e-6);
  vec3 ray = vRay / range;
  float path = min(range, 2.0 * max(0.0, dot(vExit, ray)));
  vec3 outer = vExit - 0.5 * path * ray;
  vec3 scale = mix(vec3(1.0), vec3(uDisk + 0.14, 0.135, uDisk + 0.14), uFall);
  vec3 d = ray / scale;
  vec3 foot = vExit / scale;
  foot -= d * clamp(dot(foot, d) / dot(d, d), 0.0, path);
  float r = length(foot);
  float core = 1.0 - smoothstep(0.05, 1.15, r);
  vec3 p = mix(outer, foot, core);
  float angle = uTurn * (1.0 + 1.4 * core);
  p.xz = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * p.xz;
  float fold = noise(2.6 * p + 1.3);
  vec3 q = 6.7 * p + 1.7 * fold;
  float field = noise(q) + 0.5 * noise(2.6 * q + fold);
  #ifndef LEAN
    field += 0.25 * noise(6.7 * q + field) + 0.12 * noise(16.0 * q);
  #endif
  float mist = fold + 0.52 * field;
  float thread = exp(-12.0 * abs(field + 0.42 * fold));
  float column = 1.0 - r + 0.35 * mist;
  float dense = smoothstep(-0.15, 0.53, column);
  float rim = exp(-6.0 * abs(column - 0.21));
  float veil = (1.0 - dot(outer, outer)) * (0.25 + 0.20 * mist);
  // Excavate the same flared channel as the two illuminated cavity walls.
  float h = abs(outer.y);
  float channel = length(outer.xz) - 0.6 * uWind * sqrt(h * (h + 0.22));
  float open = smoothstep(-0.04, 0.04, -channel) * (1.0 - smoothstep(0.72, 1.0, h + 1.0 - sqrt(uWind)));
  float edge = smoothstep(0.0, 0.82, path);
  float opacity = (dense * (0.96 - 0.75 * uLight) + veil) * (1.0 - open);
  vec3 cold = mix(vec3(0.035, 0.11, 0.27), vec3(0.76, 0.27, 0.085), smoothstep(-0.7, 0.7, p.x - p.y + mist));
  vec3 gas = cold * (0.05 + 0.58 * rim + 0.23 * thread) * (1.1 - 0.95 * dense);
  float warm = uFall * uFall * exp(-4.0 * r);
  gas += vec3(1.0, 0.23, 0.034) * warm * (0.45 + thread + 0.4 * mist);
  gl_FragColor = vec4(gas, edge * clamp(opacity, 0.0, 0.98));
}
