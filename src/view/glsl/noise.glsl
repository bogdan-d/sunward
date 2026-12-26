// Gradient noise on an integer hash, so it looks the same on every GPU.
uvec3 scramble(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
vec3 random3(ivec3 p) { return vec3(scramble(uvec3(p + 32768))) * (2.0 / 4294967295.0) - 1.0; }
float square(float x) { return x * x; }
float random1(vec3 p) { return 0.5 + 0.5 * random3(ivec3(floor(p))).x; }

// about -1..1
float noise(vec3 p) {
  ivec3 i = ivec3(floor(p));
  vec3 f = fract(p);
  vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  const ivec2 o = ivec2(0, 1);
  return 1.15 * mix(
    mix(mix(dot(random3(i + o.xxx), f - vec3(0, 0, 0)), dot(random3(i + o.yxx), f - vec3(1, 0, 0)), u.x),
        mix(dot(random3(i + o.xyx), f - vec3(0, 1, 0)), dot(random3(i + o.yyx), f - vec3(1, 1, 0)), u.x), u.y),
    mix(mix(dot(random3(i + o.xxy), f - vec3(0, 0, 1)), dot(random3(i + o.yxy), f - vec3(1, 0, 1)), u.x),
        mix(dot(random3(i + o.xyy), f - vec3(0, 1, 1)), dot(random3(i + o.yyy), f - vec3(1, 1, 1)), u.x), u.y),
    u.z);
}

float fbm(vec3 p, int octaves) {
  float sum = 0.0, amp = 0.5;
  for (int i = 0; i < octaves; i++) {
    sum += amp * noise(p);
    p = p * 2.03 + vec3(17.1, 9.2, 5.3);
    amp *= 0.5;
  }
  return sum;
}
