uniform float uTime, uLight, uTemperature;
varying vec3 vGas;
varying float vBeam;

vec2 turn(vec2 p, float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c) * p;
}

// Advect a patch at the local orbital rate, replacing it before shear stretches it into a fine line.
float eddies(vec2 d, float r, float t, float speed) {
  float age = fract(t) - 0.5;
  vec2 q = turn(d, speed * age + 11.0 * floor(t) - 6.0 * log(r + 0.16));
  vec3 at = vec3(q * 3.6, 18.0 * r + 0.3 * vGas.z);
  return noise(at) + 0.56 * noise(at * 2.7 + 4.1) + 0.28 * noise(at * 7.3);
}

void main() {
  float r = max(length(vGas.xy), 0.0001);
  vec2 d = vGas.xy / r;
  float t = uTime, speed = 0.92 / pow(0.20 + r, 1.5);
  float flow = t * 1.8;
  float gas = mix(eddies(d, r, flow, speed), eddies(d, r, flow + 0.5, speed), abs(2.0 * fract(flow) - 1.0));
  float spiral = turn(d, 1.25 * t - 8.0 * log(r + 0.20) + gas * 0.42).x;
  float heat = 0.78 * (1.0 - r) + 0.54 * uTemperature - 0.29 + 0.12 * gas;
  float band = 0.58 + 0.34 * spiral + 0.65 * gas;
  float density = 0.10 + max(band, 0.0) * max(band, 0.0);
  // A crescent at first. The inner orbits fill in ahead of the cooler outer gas.
  float fill = smoothstep(0.18, 0.56 + r * 2.4, t);
  float arc = smoothstep(-0.15, 0.18, turn(d, t * 3.6 - 4.0 * r).x + fill * 2.4 - 1.18);
  float edge = smoothstep(0.0, 0.095, r) * (1.0 - smoothstep(0.42, 0.99, r - 0.09 * gas));
  float light = arc * edge * uLight * density * (0.05 + 0.070 / (r * r + 0.065));
  vec3 color = mix(vec3(0.75, 0.038, 0.006), vec3(1.65, 0.54, 0.085), smoothstep(0.20, 0.74, heat));
  color = mix(color, vec3(1.15, 1.40, 2.20), smoothstep(0.73, 1.03, heat));
  // Faster inner orbits beam more strongly toward the observer.
  float beta = 0.48 / sqrt(1.0 + 5.0 * r);
  float doppler = sqrt(1.0 - beta * beta) / (1.0 - beta * vBeam);
  gl_FragColor = vec4(color * light * doppler * doppler * doppler, 1.0);
}
