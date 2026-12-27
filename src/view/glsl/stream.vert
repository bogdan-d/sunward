uniform float uTime, uSpin, uTail;
varying vec3 vAt;
varying float vGlow;

void main() {
  float s = position.x, seed = position.z;
  vec3 jitter = fract((seed + 1.0) * vec3(0.618034, 0.754878, 0.569840)) - 0.5;
  float t = uTime, fall = 1.0 - s;
  // The returning end winds up first. The far end fans out and trails behind.
  float r = 0.10 + uTail * (1.0 + 0.44 * jitter.x) * fall * fall;
  float wrap = 0.28 + uSpin * 1.32 + t * (1.1 + uSpin * 1.4);
  float phase = wrap * (s * s * s * 2.8 + s * 0.17) - min(t, 3.0) * 0.28;
  float wave = 0.65 * sin(1.7 * seed + 13.0 * s - t * 5.0) + 0.35 * sin(31.0 * s + t * 3.0 + seed);
  float spread = 0.16 + 0.28 * s + 0.10 * wave;
  phase += jitter.y * spread * (1.0 + 2.0 * s) + 0.025 * wave;
  vec2 dir = vec2(cos(phase), sin(phase)), across = vec2(-dir.y, dir.x);
  float z = (jitter.z * spread * 0.62 + 0.035 * wave) * (0.25 + 1.1 * r);
  vec3 p = vec3(dir * r, z);
  vec3 tangent = vec3(-2.0 * uTail * fall * dir + r * wrap * (8.4 * s * s + 0.17) * across, 0.0);
  vec4 seen = modelViewMatrix * vec4(p, 1.0);
  vec3 side = normalize(cross(mat3(modelViewMatrix) * tangent, -seen.xyz));
  bool haze = mod(seed, 6.0) < 1.0;
  float width = haze ? 0.18 : 0.003 + 0.020 * (0.5 + jitter.x);
  seen.xyz += side * width * position.y * (0.4 + 0.8 * r) * (0.9 + wave * 0.25) * length(modelMatrix[0].xyz);
  vGlow = (haze ? 0.017 : 0.115) * (1.0 + jitter.z);
  vAt = vec3(s, position.y, wave);
  gl_Position = projectionMatrix * seen;
}
