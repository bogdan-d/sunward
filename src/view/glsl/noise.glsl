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

#ifdef LEAN
// a headset looks noise up, see tables.ts: that takes one step instead of some two hundred
uniform sampler3D uNoise, uSlopes;
const vec4 MOST = vec4(1.1, 4.0, 4.0, 4.0), ZERO = vec4(128.0 / 255.0);
vec3 inTable(vec3 p) { return p / 16.0 + 0.5 / 96.0; }
float noise(vec3 p) { return (texture(uNoise, inTable(p)).r - ZERO.x) * (255.0 / 127.0 * MOST.x); }
vec4 slopes(vec3 p) { return (texture(uSlopes, inTable(p)) - ZERO) * (255.0 / 127.0 * MOST); }
vec3 noises(vec3 p) { return slopes(p).yzw * 0.6; } // three at once
#else
// about -1..1
float noise(vec3 p, ivec3 origin) {
  ivec3 i = ivec3(floor(p)) + origin;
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
float noise(vec3 p) { return noise(p, ivec3(0)); }
#endif

float fbm(vec3 p, int octaves) {
  float sum = 0.0, amp = 0.5;
  for (int i = 0; i < octaves; i++) {
    sum += amp * noise(p);
    p = p * 2.03 + vec3(17.1, 9.2, 5.3);
    amp *= 0.5;
  }
  return sum;
}

// Fbm of four octaves for pixels that are so many cells wide, and by how much it changes a step of e further along each axis.
#ifdef LEAN
// it leaves out what is too fine for the pixels to show, which would only cost time and shimmer
float shows(float cells) { return 1.0 - smoothstep(0.3, 0.7, cells); }
vec4 hills(vec3 q, float e, float cells) {
  vec4 sum = vec4(0.0);
  float amp = 0.5;
  for (int i = 0; i < 4 && cells < 0.7; i++) {
    vec4 n = slopes(q);
    sum += amp * shows(cells) * vec4(n.x, n.yzw * min(e, 0.6)); // a longer step would only find another hill
    q = q * 2.03 + vec3(17.1, 9.2, 5.3);
    amp *= 0.5;
    e *= 2.03;
    cells *= 2.03;
  }
  return sum;
}
#else
vec4 hills(vec3 q, float e, float cells) {
  float h = fbm(q, 4);
  vec2 o = vec2(e, 0.0);
  return vec4(h, fbm(q + o.xyy, 4) - h, fbm(q + o.yxy, 4) - h, fbm(q + o.yyx, 4) - h);
}
#endif
// the same, without the steps
float wisps(vec3 q, float cells) {
#ifdef LEAN
  return hills(q, 0.0, cells).x;
#else
  return fbm(q, 4);
#endif
}
