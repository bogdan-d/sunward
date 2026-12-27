uniform float uTime, uFeed;
varying vec3 vAt;
varying float vGlow;

void main() {
  float s = vAt.x, edge = max(0.0, 1.0 - vAt.y * vAt.y);
  float clumps = 0.74 + 0.53 * vAt.z + 0.26 * sin(88.0 * s + 3.0 * vAt.z - uTime * 28.0);
  float curl = 4.0 * vAt.z + 5.0 * vAt.y + 0.7 * sin(39.0 * s - uTime * 8.0);
  clumps *= 0.88 + 0.35 * sin(3.0 * curl + s * 74.0 - uTime * 24.0) + 0.22 * sin(7.0 * curl - s * 163.0 + uTime * 51.0);
  float light = uFeed * vGlow * clumps * clumps * edge * edge * smoothstep(0.0, 0.22, s) * (1.0 - smoothstep(0.54, 0.96, s));
  vec3 hot = mix(vec3(1.0, 0.10, 0.012), vec3(1.8, 0.83, 0.18), smoothstep(0.08, 0.60, s));
  gl_FragColor = vec4(mix(hot, vec3(2.1, 2.3, 3.4), smoothstep(0.55, 0.93, s)) * light, 1.0);
}
