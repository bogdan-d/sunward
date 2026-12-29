// Sunlight, always worked out in true proportions: lengths are in radii of the body being shaded,
// directions are along the scene axes. Eclipses are therefore exact even in the enlarged model.
#define MAX_OCCLUDERS 4
uniform int uStarCount;
uniform vec3 uDirection[2];
uniform vec3 uIntensity[2];
uniform float uStarSize[2];
uniform float uStarParallax[2];       // receiver radius / centre-to-star distance
uniform vec4 uOccluders[2 * MAX_OCCLUDERS];
uniform int uOccluderCount[2];
uniform vec3 uRefracted;               // light bent into the shadow by the blocking planet's air

const float PI = 3.14159265358979;

#if defined(DEBRIS) || defined(DEBRIS_SHADOW)
uniform vec4 uDebris;  // inner and outer radii, face-on opacity, fraction of an orbit filled
uniform mat3 uDebrisFrame;
uniform vec4 uWake; // disturbed radius, half-width, remaining contrast and orbital phase

// Keep the shadow aligned with the growing arc, including the gaps between strands.
float debrisOpacity(vec2 p) {
  float radius = length(p);
  if (radius <= uDebris.x || radius >= uDebris.y) return 0.0;
  float x = (radius - uDebris.x) / (uDebris.y - uDebris.x);
  float strands = 0.56 + 0.18 * sin(24.0 * x + 1.4 * sin(12.0 * x)) + 0.12 * sin(87.0 * x) + 0.08 * sin(163.0 * x);
  float opacity = uDebris.z * strands * smoothstep(0.0, 0.15, x) * smoothstep(0.0, 0.23, 1.0 - x);
  opacity *= 0.06 + 0.94 * smoothstep(0.008, 0.045, abs(x - 0.65));
  opacity *= 0.28 + 0.72 * smoothstep(0.0, 0.017, abs(x - 0.35));
  if (uWake.z > 0.001) {
    float wave = sin(6.0 * atan(p.y, p.x) + 2.0 * uWake.w + 45.0 * x);
    float gap = abs(radius - uWake.x - 0.25 * uWake.y * wave * uWake.z);
    opacity *= 1.0 - 0.98 * uWake.z * (1.0 - smoothstep(0.35 * uWake.y, uWake.y, gap));
  }
  if (uDebris.w < 1.0) {
    float shear = (x - 0.5) * uDebris.w * 4.0;
    float angle = acos(clamp(dot(p / radius, vec2(cos(shear), sin(shear))), -1.0, 1.0));
    opacity *= 1.0 - smoothstep(PI * uDebris.w, PI * uDebris.w + 0.18, angle);
  }
  return opacity;
}
#endif

// Share of a disc of radius 1 still visible behind a disc of radius b whose centre is d away.
float uncovered(float b, float d) {
  if (d >= 1.0 + b) return 1.0;
  if (d <= b - 1.0) return 0.0;
  if (d <= 1.0 - b) return 1.0 - b * b;
  if (b > 20.0) return smoothstep(-1.0, 1.0, d - b);
  float x = (d * d + 1.0 - b * b) / (2.0 * d);
  float lens = acos(clamp(x, -1.0, 1.0)) + b * b * acos(clamp((d - x) / b, -1.0, 1.0)) - d * sqrt(max(0.0, 1.0 - x * x));
  return clamp(1.0 - lens / PI, 0.0, 1.0);
}

// The common part of two silhouettes, clipped to the solar disc. See sharedCoverage in shadow.ts.
float sharedCoverage(float a, float b, float da, float db, float d, float fa, float fb) {
  if (d >= a + b) return 0.0;
  if (d <= abs(a - b)) return min(fa, fb);
  float aa = a * a, bb = b * b;
  float lens = aa * (1.0 - uncovered(b / a, d / a));
  float upper = min(min(fa, fb), lens);
  if (da + a <= 1.0 || db + b <= 1.0) return upper;

  // Only here do both silhouettes cut the solar limb. Classify their common chords.
  float xx = da * da, yy = db * db, xy = (xx + yy - d * d) * 0.5;
  float det = max(0.0, xx * yy - xy * xy);
  float x = xx + 1.0 - aa, y = yy + 1.0 - bb;
  float u = x * yy - y * xy, v = y * xx - x * xy, w = 2.0 * det - u - v;
  float lower = clamp(max(fa + fb - 1.0, max(fa - aa, fb - bb) + lens), 0.0, upper);
  if (det == 0.0 || x * u + y * v >= 4.0 * det) return u * v * w <= 0.0 ? upper : lower;
  float atSun = acos(clamp(xy / (da * db), -1.0, 1.0));
  float atA = acos(clamp((xx - xy) / (da * d), -1.0, 1.0));
  float sectors = atSun + aa * atA + bb * (PI - atSun - atA);
  return clamp(0.5 * (fa + fb + lens + (sqrt(det) - sectors) / PI), lower, upper);
}

float visibleSun(vec3 p, int star) {
  // All discs shift across the sky as we move from the subsolar point to the limb.
  vec3 localSun = uDirection[star] - p * uStarParallax[star];
  float solarRange = length(localSun);
  vec3 sun = localSun / solarRange;
  float size = asin(min(uStarSize[star] / solarRange, 1.0));
  int count = uOccluderCount[star];
  vec3 first = vec3(0.0);
  float a = 0.0, da = 0.0, hidden = 0.0;
  for (int i = 0; i < count; i++) {
    vec4 body = uOccluders[star * MAX_OCCLUDERS + i];
    vec3 to = body.xyz - p;
    float range = length(to);
    vec3 dir = to / range;
    if (dot(dir, sun) <= 0.0) continue;
    float b = asin(min(body.w / range, 1.0)) / size;
    float db = 2.0 * asin(clamp(0.5 * length(dir - sun), 0.0, 1.0)) / size;
    float seen = uncovered(b, db);
    if (count == 1 || seen == 0.0) return seen;
    if (seen == 1.0) continue;
    if (hidden == 0.0) {
      first = dir;
      a = b;
      da = db;
      hidden = 1.0 - seen;
    } else if (a > 0.0) {
      float d = 2.0 * asin(clamp(0.5 * length(dir - first), 0.0, 1.0)) / size;
      hidden += 1.0 - seen - sharedCoverage(a, b, da, db, d, hidden, 1.0 - seen);
      a = 0.0;
    } else {
      // Approximate any further simultaneous transits independently.
      hidden += (1.0 - hidden) * (1.0 - seen);
    }
  }
  return max(0.0, 1.0 - hidden);
}

// Sunlight reaching point p, 0 in full eclipse.
vec3 sunlight(vec3 p, int star) {
  vec3 light = uIntensity[star];
  if (uOccluderCount[star] > 0) light *= mix(uRefracted, vec3(1.0), visibleSun(p, star));
  #ifdef DEBRIS_SHADOW
  float up = dot(uDirection[star], uDebrisFrame[1]);
  if (uDebris.z > 0.0 && abs(up) > 0.001) {
    float t = -dot(p, uDebrisFrame[1]) / up;
    if (t > 0.0) {
      vec3 hit = transpose(uDebrisFrame) * (p + t * uDirection[star]);
      light *= pow(1.0 - debrisOpacity(hit.xz), 1.0 / max(abs(up), 0.08));
    }
  }
  #endif
  return light;
}
