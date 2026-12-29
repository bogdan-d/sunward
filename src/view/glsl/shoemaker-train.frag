varying vec3 vAt, vLight;

void main() {
  float r2 = dot(vAt.xy, vAt.xy), s = vAt.z;
  float core = 5.2 * exp(-300.0 * r2);
  float coma = 0.42 * exp(-23.0 * r2) + 0.042 * exp(-5.0 * r2);
  float y = vAt.y / (0.09 + 0.49 * s);
  float dust = exp(-2.7 * y * y - 3.8 * s) * smoothstep(0.0, 0.04, s) * (1.0 - smoothstep(0.68, 1.0, s));
  dust *= 0.31 + 0.22 * noise(vec3(y * 5.0, s * 3.0, 8.0));
  vec3 tint = mix(vec3(0.38, 0.78, 1.0), vec3(1.0, 0.80, 0.54), s);
  vec3 cold = core * vec3(0.98, 0.96, 0.88) + (coma + dust) * tint;
  vec3 entry = (core * 2.0 + coma * 4.0 + dust * 2.0) * vec3(1.0, 0.39, 0.08);
  gl_FragColor = vec4(vLight.x * (cold * mix(0.17, 1.0, vLight.y) + entry * vLight.z), 1.0);
}
