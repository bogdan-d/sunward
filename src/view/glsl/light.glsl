// Sunlight, always worked out in true proportions: lengths are in radii of the body being shaded,
// directions are along the scene axes. Eclipses are therefore exact even in the enlarged model.
#define MAX_OCCLUDERS 4
uniform vec3 uSunDir;                  // from the body's centre to the Sun
uniform float uSunlight;               // fades with the disk after a disruption
uniform float uSunSize;                // angular radius of the Sun seen from here
uniform vec4 uOccluders[MAX_OCCLUDERS]; // centre and radius of bodies that may block it
uniform int uOccluderCount;
uniform vec3 uRefracted;               // light bent into the shadow by the blocking planet's air

const float PI = 3.14159265358979;

// Share of a disc of radius 1 still visible behind a disc of radius b whose centre is d away.
float uncovered(float b, float d) {
  if (d >= 1.0 + b) return 1.0;
  if (d <= b - 1.0) return 0.0;
  if (d <= 1.0 - b) return 1.0 - b * b;
  if (b > 20.0) return smoothstep(-1.0, 1.0, d - b);
  float x = (d * d + 1.0 - b * b) / (2.0 * d);
  float lens = acos(clamp(x, -1.0, 1.0)) + b * b * acos(clamp((d - x) / b, -1.0, 1.0)) - d * sqrt(max(0.0, 1.0 - x * x));
  return 1.0 - lens / PI;
}

// Sunlight reaching point p, 0 in full eclipse.
vec3 sunlight(vec3 p) {
  vec3 light = vec3(uSunlight);
  for (int i = 0; i < uOccluderCount; i++) {
    vec3 to = uOccluders[i].xyz - p;
    float range = length(to);
    vec3 dir = to / range;
    if (dot(dir, uSunDir) <= 0.0) continue;
    float apart = 2.0 * asin(clamp(0.5 * length(dir - uSunDir), 0.0, 1.0));
    float seen = uncovered(asin(min(uOccluders[i].w / range, 1.0)) / uSunSize, apart / uSunSize);
    light *= mix(uRefracted, vec3(1.0), seen);
  }
  return light;
}
