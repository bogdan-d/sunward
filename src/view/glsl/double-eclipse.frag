varying vec3 vRay;
uniform vec3 uSun, uNear, uFar;
uniform float uRadius, uLight;
uniform vec2 uFlow;

vec3 air(float height, float facing) {
  vec3 horizon = mix(vec3(.33, .083, .027), vec3(.91, .78, .61), uLight);
  vec3 zenith = mix(vec3(.002, .007, .019), vec3(.018, .15, .41), uLight);
  vec3 sky = mix(zenith, horizon, exp(-height * mix(18., 6., uLight)));
  return sky + vec3(.44, .29, .16) * uLight * (.015 / (.015 + 1. - facing));
}

// A faded edge outside the magnified patch lets a departing new moon disappear into daylight.
float silhouette(vec2 p, vec3 moon, float aa) {
  float mask = 1. - smoothstep(-aa, aa, length(p - moon.xy) - moon.z);
  return moon.z > 0. ? mask * (1. - smoothstep(1., 2.5, length(moon.xy) - moon.z)) : 0.;
}

vec3 crossing(vec3 sky, vec2 p, float aa) {
  float r = length(p);
  float front = silhouette(p, uNear, aa), back = silhouette(p, uFar, aa);
  float disc = 1. - smoothstep(1. - aa, 1. + aa, r);
  float limb = sqrt(max(0., 1. - r*r));
  vec3 sun = mix(vec3(2.42, .74, .11), vec3(4.5, 2.48, .85), limb);
  sky += vec3(.62, .35, .15) * uLight * exp(-3.3 * abs(r - 1.));
  // Slightly different earthshine keeps the nearer limb legible at conjunction.
  vec3 shadow = mix(vec3(.012, .023, .045), vec3(.002, .004, .011), front) * (.32 + uLight);
  float mask = max(front, back);
  return mix(sky, shadow, mask) + sun * max(0., disc - mask);
}

vec3 sea(vec3 ray, float pixel) {
  float h = max(0., -ray.y), range = 1. / (.035 + h);
  vec2 p = ray.xz * range;
  // Fade subpixel waves before the grazing projection makes them shimmer.
  float footprint = pixel * range * range;
  float swell = noise(vec3(p * vec2(.64, 1.8) + uFlow, .4)) * (1. - smoothstep(.12, .43, footprint));
  float ripple = noise(vec3(p * vec2(3.2, 8.) - uFlow, swell)) * (1. - smoothstep(.025, .09, footprint));
  float crest = .65 * swell + .35 * ripple;
  vec3 reflected = normalize(vec3(ray.x + .061 * ripple, h + .29 * crest, ray.z));
  float facing = dot(reflected, uSun);
  vec3 water = vec3(.004, .062, .089) * (1. + .53 * crest) * (.12 + uLight);
  vec3 sky = air(max(0., reflected.y), facing);
  water = mix(water, sky, .13 + .32 * exp(-8. * h));
  float glitter = exp(-410. * (1. - facing)) * smoothstep(-.28, .34, crest);
  return water + vec3(2.8, 1.73, .71) * glitter * uLight;
}

void main() {
  vec3 ray = normalize(vRay);
  float facing = dot(ray, uSun), pixel = max(.00001, .5 * length(fwidth(ray)));
  vec3 sky = air(max(0., ray.y), facing);
  if (facing > .65 && uRadius > 0.) {
    vec2 p = vec2(ray.x, dot(ray.yz, vec2(-uSun.z, uSun.y))) / (uRadius * facing);
    sky = crossing(sky, p, pixel / uRadius);
  }
  if (ray.y < pixel) sky = mix(sea(ray, pixel), sky, smoothstep(-pixel, pixel, ray.y));
  gl_FragColor = vec4(sky * mix(.015, 1., smoothstep(-.24, -.01, uSun.y)), 1.);
}
