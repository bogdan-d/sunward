varying vec3 vRay;
uniform bool uRise;
uniform vec2 uEarth; // centre height and radius in the window
uniform mat3 uToEarth, uToMoon;
uniform vec3 uSun, uMoonSun, uTransit;
uniform float uDip, uLight, uFlash;
uniform sampler2D uDay, uClouds, uNight, uRelief, uStrip;

vec2 globe(vec3 n) {
  return vec2(atan(-n.z, n.x) * .15915494, asin(clamp(n.y, -1., 1.)) * .31830989) + .5;
}

vec3 daylight(vec2 p, float r, float aa) {
  if (r > 1.13) return vec3(0.);
  vec3 n = normalize(vec3(p, sqrt(max(0., 1. - r*r))));
  vec2 uv = globe(uToEarth * n);
  float light = dot(n, uSun), day = smoothstep(-.05, .28, light);
  vec3 ground = texture2D(uDay, uv).rgb;
  float clouds = texture2D(uClouds, uv).r;
  vec3 blue = vec3(.016, .088, .285);
  vec3 sea = ground * 1.18 + blue * (.35 + .62 * (1. - n.z));
  vec3 lit = mix(sea, vec3(1.34, 1.4, 1.46), clouds * .93) * (.19 + .93 * max(0., light));
  float limb = exp(-abs(r - 1.) * 53.);
  vec3 earth = mix(vec3(.0006, .0011, .0026), lit, day);
  return earth * (1. - smoothstep(1. - aa, 1. + aa, r)) + day * limb * vec3(.13, .39, .87);
}

// LOLA heights in the blue channel span about 16 km. Twice the height in lunar
// radii is the first-order change in the ray/sphere discriminant.
float relief(vec3 pos) {
  return .0184 * (textureLod(uRelief, globe(normalize(pos)), 0.).b - .476);
}

vec3 highlands(vec2 window, vec3 sky, float pixel) {
  // The central ray at y = 0 grazes the datum. The observer is 110 km above it.
  vec3 eye = vec3(0., 1., uDip), ray = normalize(vec3(window, -5.));
  float t = -dot(eye, ray), k = t*t - uDip*uDip;
  if (k < -.011) return sky;
  vec3 d = uToMoon * ray, closest = uToMoon * (eye + ray * t);
  bool mapped = textureSize(uRelief, 0).x > 1;
  if (mapped && abs(k) < .011) {
    // Sample the tangent ridge and its neighbours, allowing for lunar curvature.
    float ridge = max(relief(closest), max(relief(closest - .025*d), relief(closest + .025*d)) - .000625);
    k += ridge * (1. - smoothstep(.004, .011, abs(k)));
  }
  float aa = max(.00001, .1 * pixel);
  if (k < -aa) return sky;
  vec3 n = normalize(closest - d * sqrt(max(0., k)));
  vec2 uv = globe(n);
  vec3 large = texture2D(uRelief, uv).rgb;
  vec2 strip = (uv - vec2(.71875, .375)) * 8.;
  if (textureSize(uStrip, 0).x > 1 && all(lessThan(abs(strip - .5), vec2(.5)))) large = texture2D(uStrip, strip).rgb;
  // Reuse smaller patches of the same highlands for unresolved crater detail.
  vec2 local = uv - vec2(.787, .441);
  vec3 small = texture2D(uRelief, local * 6.7 + vec2(.81, .49)).rgb;
  vec3 grit = texture2D(uRelief, local * 29. + vec2(.72, .53)).rgb;
  vec2 slope = 2. * (large.rg - .5) + 1.36 * (small.rg - .5) + .95 * (grit.rg - .5);
  vec3 east = normalize(vec3(n.z, 0., -n.x)), north = cross(n, east);
  vec3 normal = normalize(n + 1.45 * (east * slope.x + north * slope.y));
  float lit = max(dot(normal, uMoonSun), 0.);
  float dust = .69 + .33 * small.b + .21 * grit.b;
  float shade = mapped ? dust * (.05 + .95 * lit * lit) : .74;
  return mix(sky, vec3(.275, .264, .25) * shade, smoothstep(-aa, aa, k));
}

// A stylised, stationary hatch surround. The actual crew changed windows during the roll.
vec3 hatch(vec2 p, float radius) {
  if (radius > .79) return vec3(.003, .0034, .004);
  float h = radius - .67, side = -.63 * p.x - p.y;
  vec3 metal = vec3(.085, .052, .025) * (.57 + .48 * side);
  float lip = exp(-abs(h - .004) * 370.) + .42 * exp(-abs(h - .029) * 225.);
  vec3 trim = metal * (.16 + .84 * smoothstep(.021, .03, h)) + vec3(.30, .23, .15) * lip;
  vec2 bolt = vec2((fract(atan(p.y, p.x) * 5.72958 + .5) - .5) * .13, h - .086);
  float screw = 1. - smoothstep(.009, .011, length(bolt));
  float slot = smoothstep(.0006, .0022, min(abs(bolt.x), abs(bolt.y)));
  trim = mix(trim, vec3(.093, .093, .087) * slot * clamp(.5 - bolt.y * 45., .08, 1.), screw);
  return mix(trim, vec3(.003, .0034, .004), smoothstep(.109, .114, h));
}

// Refracted sunlight is strongest along the limb nearest the hidden Sun.
// The width, colour and cloud attenuation of the sunset band are illustrative.
vec3 eclipse(vec2 p, float r, float aa) {
  float h = r - 1., sun = length(p - uTransit.xy) / uTransit.z;
  float edge = 1. - smoothstep(-aa, aa, h);
  float disc = 1. - smoothstep(1. - aa/uTransit.z, 1. + aa/uTransit.z, sun);
  float limb = sqrt(max(0., 1. - sun*sun));
  vec3 colour = mix(vec3(2.8, 1.1, .32), vec3(7.5, 5.6, 3.2), limb) * max(0., disc - edge);
  colour += vec3(1., .69, .34) * uLight * (.27 * exp(-1.9 * abs(sun - 1.)) + .042 / (.12 + sun*sun));
  if (r < 1. + aa) {
    vec3 n = normalize(vec3(p, sqrt(max(0., 1. - r*r))));
    vec2 uv = globe(uToEarth * n);
    float towns = texture2D(uNight, uv).r;
    float cloud = texture2D(uClouds, uv).r;
    colour += edge * (1. - uLight) * (vec3(.001, .0016, .003) + vec3(.24, .12, .039) * towns * towns * (1. - .82 * cloud));
  }
  if (abs(h) < .6) {
    vec2 radial = p / r;
    float distance = length(radial - uTransit.xy);
    float fire = exp(-2.8 * max(0., distance - uTransit.z));
    float clouds = textureLod(uClouds, globe(uToEarth * vec3(radial, 0.)), 1.).r;
    float strength = (.047 + 1.95 * fire) * (1. - .83 * uLight);
    float thin = max(.006, aa);
    float core = exp(-abs(h - .004) / thin) * (.006 / thin) * (1. - .77 * clouds);
    float air = exp(-abs(h - .008) * 48.) + .15 * exp(-abs(h) * 10.);
    colour += strength * (vec3(3.9, .51, .045) * core + vec3(.65, .041, .005) * air);
    colour += vec3(.33, .009, .001) * (1. - uLight) * exp(-abs(h) * 24.);
    if (uFlash > .001) {
      vec2 glint = p - normalize(uTransit.xy);
      colour += vec3(1., .66, .29) * uFlash * .003 / (.00015 + dot(glint, glint));
    }
  }
  return colour;
}

void main() {
  if (vRay.z >= -.001) {
    gl_FragColor = vec4(uRise ? vec3(.003, .0034, .004) : vec3(0.), 1.);
    return;
  }
  vec2 plane = vRay.xy / -vRay.z;
  vec2 p = (plane - vec2(0., uEarth.x)) / uEarth.y;
  float r = length(p), pixel = max(.0001, max(length(dFdx(plane)), length(dFdy(plane))));
  float aa = .64 * pixel / uEarth.y;
  vec3 colour;
  if (uRise) {
    float radius = length(plane);
    colour = vec3(0.);
    if (radius < .67 + pixel) {
      colour = daylight(p, r, aa);
      colour = highlands(plane + vec2(0., .12), colour, pixel);
    }
    if (radius > .67 - pixel) colour = mix(colour, hatch(plane, radius), smoothstep(.67 - pixel, .67 + pixel, radius));
  } else {
    colour = eclipse(p, r, aa);
  }
  gl_FragColor = vec4(colour, 1.);
}
