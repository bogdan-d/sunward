varying vec3 vJet;
uniform float uTime, uJet;
void main() {
  float r = abs(vJet.y);
  float x = vJet.x + 0.07 * sin(r * 26.0 - 4.0 * uTime);
  float edge = exp(-5.0 * x * x), spine = exp(-75.0 * x * x);
  float knots = pow(0.5 + 0.5 * cos(63.0 * r - 9.0 * uTime), 6.0);
  float facing = sign(vJet.y) * vJet.z;
  float beam = 0.42 / pow(1.0 - 0.65 * facing, 3.0);
  float fade = smoothstep(0.02, 0.07, r) * (1.0 - smoothstep(0.18, 1.0, r));
  vec3 plasma = vec3(0.09, 0.32, 0.93) * edge + vec3(0.64, 0.92, 1.46) * spine;
  gl_FragColor = vec4(plasma * uJet * beam * fade * (1.0 + knots) / (0.25 + 2.5 * r), 1.0);
}
