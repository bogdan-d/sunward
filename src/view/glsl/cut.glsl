// An eighth cut out of a world, from the equator up, with the innermost layer left whole.
#define MAX_LAYERS 6
uniform float uCut;             // 0 closed, 1 open
uniform mat3 uCutFrame;         // columns: right, up and out of the cut, in scene axes
uniform int uLayerCount;
uniform vec4 uLayers[MAX_LAYERS]; // colour, and outer radius
uniform float uGlows[MAX_LAYERS];
const float CUT_HALF = 0.82;    // half the width of the opening, radians

bool inWedge(vec3 p) {
  return uCut > 0.0 && dot(p, uCutFrame[1]) > 0.0 && atan(abs(dot(p, uCutFrame[0])), dot(p, uCutFrame[2])) < uCut * CUT_HALF;
}

vec3 layerColor(vec3 q, float shade, float time) {
  float r = length(q);
  int k = uLayerCount - 1;
  for (int i = uLayerCount - 2; i >= 0; i--) if (r <= uLayers[i].w) k = i;
  float inner = k > 0 ? uLayers[k - 1].w : 0.0, s = clamp((r - inner) / (uLayers[k].w - inner), 0.0, 1.0);
  float churn = fbm(q * 8.0 + 0.8 * noise(q * 3.5 + time * 0.03) + vec3(0.0, time * 0.02, 0.0), 5);
  float strata = noise(vec3(r * 46.0 + churn * 2.0, float(k) * 7.0, 0.0));
  vec3 c = uLayers[k].rgb * (1.0 + 0.62 * churn + 0.07 * strata) * mix(1.25, 0.72, s);
  c *= 1.0 - 0.55 * (1.0 - smoothstep(0.0, 0.012, r - inner)) * step(0.5, float(k));
  c *= mix(shade, 1.0, min(uGlows[k] * 0.55, 1.0)) * (0.30 + 0.62 * uGlows[k]);
  // light from the heart of it falls on the cut faces around it
  return c + uLayers[0].rgb * uLayers[k].rgb * uGlows[0] * 0.42 * exp(-max(r - uLayers[0].w, 0.0) * 5.0);
}

// What is seen through the opening along the ray from `eye` through `p`. Alpha is 0 where it passes right through.
vec4 inside(vec3 eye, vec3 p, float time) {
  vec3 d = normalize(p - eye), right = uCutFrame[0], up = uCutFrame[1], out3 = uCutFrame[2];
  float wide = uCut * CUT_HALF, best = 1e9;
  vec4 seen = vec4(0.0);
  float core = uLayers[0].w, b = dot(p, d), disc = b * b - dot(p, p) + core * core;
  if (disc > 0.0 && -b - sqrt(disc) > 0.0) {
    best = -b - sqrt(disc);
    vec3 q = p + d * best, n = q / core;
    float facing = max(dot(n, -d), 0.0);
    seen = vec4(layerColor(q * 0.96, 1.0, time) * (0.34 + 0.80 * facing * sqrt(facing)), 1.0);
  }
  for (int side = -1; side <= 1; side += 2) {
    vec3 edge = out3 * cos(wide) + right * sin(wide) * float(side), n = cross(up, edge);
    float t = -dot(p, n) / dot(d, n);
    if (t <= 0.0 || t >= best) continue;
    vec3 q = p + d * t;
    if (dot(q, edge) < 0.0 || dot(q, up) < 0.0 || dot(q, q) > 1.0) continue;
    best = t;
    float corner = 0.72 + 0.28 * smoothstep(0.0, 0.10, min(dot(q, up), dot(q, edge)));
    seen = vec4(layerColor(q, side < 0 ? 0.74 : 0.50, time) * corner, 1.0);
  }
  float t = -dot(p, up) / dot(d, up);
  if (t > 0.0 && t < best) {
    vec3 q = p + d * t;
    float a = atan(abs(dot(q, right)), dot(q, out3));
    if (a < wide && dot(q, q) < 1.0) seen = vec4(layerColor(q, 1.0, time) * (0.72 + 0.28 * smoothstep(0.0, 0.12, (wide - a) * length(q))), 1.0);
  }
  return seen;
}
