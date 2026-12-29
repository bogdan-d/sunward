attribute vec4 aPopulation; // population, birth radius, seed, companion
uniform vec3 uFirst, uSecond;
uniform float uHeight, uGain, uLimit, uAge;
varying vec3 vLight;
varying float vCloud;

vec3 randoms(float seed) {
  vec3 p = fract(seed * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.xxy + p.yzz) * p.zyx);
}

void main() {
  float kind = aPopulation.x, radius = aPopulation.y, seed = aPopulation.z;
  float young = step(3.5, kind);
  vec3 at = position;
  vec3 scatter = randoms(seed * 1787.0 + float(gl_InstanceID) * 47.0);
  // One diffuse knot, a central cluster, and a handful of resolved stars.
  if (gl_InstanceID > 1) at += (scatter - 0.5) * mix(0.42, 0.16, young);
  vec4 view = modelViewMatrix * vec4(at, 1.0);
  gl_Position = projectionMatrix * view;
  float scale = length(modelMatrix[0].xyz);
  float depth = -view.z / scale;
  float pixels = 0.5 * uHeight * projectionMatrix[1][1] / max(0.01, depth);
  float clear = smoothstep(0.02, 0.24, depth);

#ifdef DUST
  // Only dust on the near side can silhouette the light of its own bulge.
  vec3 centre = mix(uFirst, uSecond, aPopulation.w);
  float front = (modelViewMatrix * vec4(at - centre, 0.0)).z / scale;
  gl_PointSize = clamp((0.5 + 0.52 * seed) * pixels, 1.0, uLimit);
  vCloud = clear * (0.08 + 0.30 * seed) * smoothstep(-1.6, 0.5, front) * (1.0 - 0.78 * uAge);
  vLight = vec3(0.013, 0.0045, 0.0025);
#else
  // Star formation is highlighted in the overlap, then fades as the remnant ages.
  float overlap = 1.0 - smoothstep(4.0, 11.0, max(distance(position, uFirst), distance(position, uSecond)));
  float ignite = young * (1.0 + 1.9 * overlap) * (1.0 - 0.85 * uAge);
  vec3 old = mix(vec3(1.0, 0.41, 0.14), vec3(1.0, 0.79, 0.52), seed);
  vec3 arm = mix(vec3(0.26, 0.54, 1.12), vec3(0.57, 0.42, 1.05), aPopulation.w);
  float blue = (kind < 0.5 ? 0.0 : kind < 1.5 ? 0.35 : 0.94) * smoothstep(0.01, 0.29, radius);
  vec3 tint = mix(old, arm, blue * (1.0 - 0.65 * uAge));
  float power = uGain * clear * mix(0.36, 1.0, smoothstep(0.0, 0.35, radius));
  vCloud = gl_InstanceID == 0 ? 1.0 : 0.0;
  if (gl_InstanceID == 0) {
    gl_PointSize = clamp(pixels * (0.66 + 0.69 * seed), 1.0, uLimit);
    vec3 hydrogen = vec3(1.0, 0.065, 0.24) * (0.035 + 0.061 * seed) * ignite;
    vLight = (tint * (0.005 + 0.009 * seed) + hydrogen) * power;
  } else {
    float bright = fract(dot(scatter, vec3(1.32, 7.61, 4.93)));
    float giant = pow(bright, 12.0);
    float knot = gl_InstanceID == 1 ? ignite : 0.0;
    float zoom = clamp(sqrt(pixels / 21.0), 0.8, 2.1);
    gl_PointSize = zoom * (2.5 + 1.2 * bright + 2.7 * giant + 2.2 * min(1.0, knot));
    vec3 star = mix(tint, vec3(1.0, 0.92, 0.83), 0.40 * scatter.x);
    vec3 cluster = vec3(0.25, 0.60, 1.45) * knot;
    float coverage = min(1.0, pixels / (21.0 * zoom));
    vLight = (star * (0.033 + 0.076 * bright + 0.54 * giant) + cluster) * power * coverage * coverage;
  }
#endif
}
