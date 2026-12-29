uniform float uTime;

// The wind pattern repeats after three sweeps of the magnetic poles.
void main() {
  float id = float(gl_InstanceID), k = mod(id, 6.0);
  float age = fract(uTime / 8.0 + floor(id / 6.0) / 3.0);
  float a = uv.y * 6.2831853;
  float phase = 2.0 * a + age * 5.0 - uTime * 0.26179939;
  float ripple = sin(phase + 0.33 * cos(5.0 * a + age * 6.0));
  float fine = sin(7.0 * a + k + ripple * 2.0);
  float r = 1.16 + age * 4.5 + 0.15 * ripple + 0.063 * (k - 2.0) + 0.023 * fine;
  vec3 radial = vec3(cos(a), 0.0, sin(a));
  vec3 at = radial * r;
  at.y = (0.055 * ripple + 0.017 * fine) * r;
  float light = smoothstep(0.0, 0.19, age) * (1.0 - smoothstep(0.35, 1.0, age));
  light *= 0.56 + 0.31 * ripple + 0.13 * fine;
  vec3 tint = mix(vec3(0.44, 0.13, 1.0), vec3(0.08, 0.70, 1.0), 0.5 + 0.5 * ripple);
  bool cloud = k == 0.0;
  float width = cloud ? 0.40 : 0.056 + 0.025 * fine;
  ribbon(at, vec3(-radial.z, 0.0, radial.x), 2.0 * uv.x - 1.0, width,
         tint * light * (cloud ? 0.069 : 0.21), cloud ? 0.0 : 0.85);
}
