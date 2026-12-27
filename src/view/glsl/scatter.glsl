// What the air adds to a view through it: single scattering marched along the ray, plus a cheap stand-in for light that has
// bounced more than once.
uniform float uTop;
uniform vec3 uAxes;
uniform mat3 uSpin;
uniform float uForward;  // how strongly haze throws light forwards
uniform float uBounce;
uniform float uDry;

// Along the ray from o + d * t0 to o + d * t1, in a frame where the planet is a unit sphere; does it end on the ground?
// Returns premultiplied colour and how much of the view it blocks.
vec4 scatterFrom(vec3 o, vec3 d, float t0, float t1, bool ground, int star, int steps) {
  vec3 sun = normalize(transpose(uSpin) * uDirection[star] / uAxes);
  vec3 depth = vec3(0.0), single = vec3(0.0), singleMie = vec3(0.0), many = vec3(0.0);
  float last = t0;
  for (int i = 1; i <= steps; i++) {
    // put the samples where the air is densest: by the ground, or at the ray's lowest point
    float s = float(i) / float(steps), x = 2.0 * s - 1.0;
    s = ground ? 1.0 - (1.0 - s) * (1.0 - s) : 0.5 + 0.5 * sign(x) * pow(abs(x), 1.6);
    float t = t0 + (t1 - t0) * s, dt = (t - last) * uAirScale;
    vec3 p = o + d * (last + 0.5 * dt);
    last = t;
    float r = length(p), h = max(r - 1.0, 0.0), c = dot(p, sun) / r;
    float gas = exp(-h / uRayleighHeight) * dt / uRayleighHeight;
    float haze = exp(-h / uMieHeight) * dt / uMieHeight;
    float ozone = h > 0.0024 && h < 0.0055 ? dt / 0.0031 : 0.0;
    vec3 slab = uRayleigh * gas + (uMie + uMieAbsorb) * haze + uOzone * ozone;
    vec3 here = exp(-(depth + 0.5 * slab));
    float horizon = -sqrt(max(0.0, 1.0 - 1.0 / (r * r)));
    vec3 lit = here * sunThroughAir(h, max(c, horizon)) * smoothstep(horizon - 0.012, horizon + 0.012, c);
    single += lit * gas;
    singleMie += lit * haze;
    many += here * (uRayleigh * gas + uMie * haze) * smoothstep(-0.28, 0.35, c) * sqrt(sqrt(sunThroughAir(h, max(c, 0.05))));
    depth += slab;
  }
  float cosine = dot(d, sun), g = uForward;
  float rayleigh = 0.0596831 * (1.0 + cosine * cosine);
  float mie = 0.1193662 * (1.0 - g * g) * (1.0 + cosine * cosine) / ((2.0 + g * g) * pow(max(1.0 + g * g - 2.0 * g * cosine, 1e-4), 1.5));
  vec3 middle = uSpin * ((o + d * mix(t0, t1, ground ? 1.0 : 0.5)) * uAxes);
  vec3 color = (single * uRayleigh * rayleigh + singleMie * uMie * mie + many * uBounce * 0.0795775) * 4.24 * sunlight(middle, star);
  return vec4(color, 1.0 - dot(exp(-depth), vec3(0.3333)));
}

vec4 scatter(vec3 o, vec3 d, float t0, float t1, bool ground, int steps) {
  if (uStarCount == 0) return vec4(0.0);
  vec4 seen = scatterFrom(o, d, t0, t1, ground, 0, steps);
  // Air blocks the view only once, regardless of how many sources illuminate it.
  if (uStarCount > 1) seen.rgb += scatterFrom(o, d, t0, t1, ground, 1, steps).rgb;
  // Steam whitens Earth's blue limb, then dust tints the remaining haze.
  if (uDry > 0.0) {
    vec3 haze = mix(vec3(1.0), vec3(1.5, 0.74, 0.32), uDry);
    seen.rgb = mix(seen.rgb, dot(seen.rgb, vec3(0.3333)) * haze, smoothstep(0.0, 0.5, uDry));
  }
  return seen;
}
