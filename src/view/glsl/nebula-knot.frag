varying vec4 vTrail;
uniform float uLight;

void main() {
  float x = vTrail.x, t = vTrail.y;
  float head = exp(-5.0 * x * x - 178.0 * t * t);
  float tail = exp(-6.0 * x * x - 3.0 * t) * smoothstep(-0.1, 0.13, t) * (1.0 - smoothstep(0.58, 1.0, t));
  vec3 light = head * vec3(1.5, 0.53, 0.16) + tail * vec3(0.54, 0.05, 0.31);
  gl_FragColor = vec4(light * uLight * vTrail.w * (0.16 + 19.0 * vTrail.z), 1.0);
}
