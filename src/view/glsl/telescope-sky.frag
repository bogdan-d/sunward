varying vec3 vRay;
uniform int uMode;
uniform vec3 uTarget, uOther; // centre and radius on the eyepiece plane
uniform mat3 uToJupiter, uToSaturn;
uniform sampler2D uJupiter, uSaturn;
uniform vec4 uMoons[4]; // w is one on the near side of Jupiter

const float FIELD = .78;
const vec3 DARK = vec3(.00065, .0011, .0021);

float inside(float distance, float aa) {
  return 1. - smoothstep(-aa, aa, distance);
}

// Fixed field stop with a soft bevel and an engraved scale, outside the image.
vec3 rim(vec2 p, float h, float aa) {
  float side = .58 + .36 * (p.y - p.x);
  float lip = exp(-260. * abs(h - .006)) + .46 * exp(-220. * abs(h - .061));
  vec3 metal = vec3(.020, .032, .046) * (.44 + .56 * smoothstep(.009, .021, h));
  metal += vec3(.10, .145, .18) * lip;
  float angle = atan(p.y, p.x) / 6.2831853;
  float fine = abs(fract(72. * angle + .5) - .5) * .071;
  float bold = abs(fract(12. * angle + .5) - .5) * .426;
  float mark = min(max(fine - .0013, abs(h - .031) - .006), max(bold - .002, abs(h - .036) - .012));
  metal += vec3(.22, .17, .095) * inside(mark, aa);
  return mix(metal * side, DARK, smoothstep(.063, .095, h));
}

// Stray sunlight in the camera optics. The unresolved Earth gets a small blue image even at subpixel scale.
vec3 voyager(vec2 p, float aa) {
  float s = dot(p, vec2(.81, .58) + .035 * clamp(uOther.yx, -2., 2.));
  float beam = exp(-104. * square(s)) + .32 * exp(-950. * square(s - .041));
  vec3 light = vec3(.037, .017, .008) * beam;
  light += vec3(.006, .011, .015) * exp(-38. * square(s + .35));
  light += vec3(.016, .009, .006) * exp(-160. * square(s - .44));
  light += vec3(.005, .006, .008) * exp(-720. * square(s + .18));
  vec3 sky = DARK + light * clamp(67. * uOther.z, .35, 1.35) * (.95 + .4 * p.y);
  float size = clamp(sqrt(.26 * uTarget.z), .0045, .012);
  float d = length(p) / size;
  sky += vec3(.014, .094, .26) / (1. + .36 * d*d);
  return sky + vec3(.35, .63, .97) * inside(d - 1., .32 + aa / size);
}

vec3 transit(vec2 p, float aa) {
  vec2 q = p / uTarget.z;
  float r = length(q), h = (r - 1.) * uTarget.z, disc = inside(h, aa);
  vec3 sky = DARK + vec3(.087, .026, .004) * (exp(-19. * abs(h)) + .55 * exp(-85. * abs(h)));
  if (disc > 0.) {
    float limb = sqrt(max(0., 1. - r*r));
    vec3 n = vec3(q, limb);
    float grain = .057 * noise(13. * n) + .13 * noise(86. * n);
    vec3 sun = mix(vec3(.38, .069, .006), vec3(1.18, .52, .115), limb);
    sky = mix(sky, sun * (1. + grain), disc);
  }
  if (uOther.z > 0.) {
    float edge = length(p - uOther.xy) - uOther.z;
    // A thin arc of light against the dark sky at ingress and egress.
    sky += vec3(.24, .12, .035) * (1. - disc) * exp(-600. * abs(edge) - 48. * abs(h));
    sky = mix(sky, vec3(.0002, .0003, .0006), inside(edge, aa));
  }
  return sky;
}

vec3 giant(vec3 sky, vec2 p, float aa, mat3 toBody, sampler2D clouds, bool saturn) {
  float r2 = dot(p, p);
  sky += vec3(.033, .023, .013) / (1. + .55 * r2);
  if (r2 > (saturn ? 6.25 : 1.44)) return sky;
  vec3 pole = vec3(toBody[0].y, toBody[1].y, toBody[2].y);
  vec2 north = normalize(pole.xy);
  float y = dot(p, north);
  vec2 disc = p + north * y * (saturn ? .109 : .069);
  float r = length(disc), cover = inside(r - 1., aa);
  if (cover > 0.) {
    float limb = sqrt(max(0., 1. - r*r));
    vec3 n = toBody * vec3(disc, limb);
    vec2 uv = vec2(atan(-n.z, n.x) * .15915494, asin(clamp(n.y, -1., 1.)) * .31830989) + .5;
    float belt = 1. - smoothstep(.05, .13, abs(abs(n.y) - .26));
    vec3 gas = mix(vec3(.79, .64, .46), vec3(.44, .18, .068), belt * (saturn ? .22 : 1.));
    if (textureSize(clouds, 0).x > 1) gas = textureLod(clouds, uv, max(0., log2(132. * aa))).rgb;
    if (saturn) gas *= vec3(1., .86, .66);
    sky = mix(sky, gas * (.23 + 1.05 * limb), cover);
  }
  if (saturn) {
    // Deproject the rings along the apparent pole. The far arc passes behind the globe.
    float opening = max(.01, abs(pole.z));
    float ring = length(vec2(dot(p, vec2(north.y, -north.x)), y / opening));
    float width = aa * mix(1., 1. / opening, min(1., abs(y) / (1.8 * opening)));
    float dust = inside(abs(ring - 1.38) - .14, width);
    float inner = inside(abs(ring - 1.72) - .21, width);
    float outer = inside(abs(ring - 2.15) - .12, width);
    float opacity = min(1., .24 * dust + inner + .83 * outer);
    if (y * pole.z > 0.) opacity *= 1. - cover;
    sky = mix(sky, vec3(.53, .42, .29) * (.72 + .52 * inner), opacity);
  }
  return sky;
}

vec3 conjunction(vec2 p, float aa) {
  // A sparse illustrative field, fixed in the glass. Only the planets and moons move.
  vec2 cell = p * 11.;
  vec3 seed = random3(ivec3(ivec2(floor(cell)), 53));
  float star = length(fract(cell) - .5 - .38 * seed.xy) / 11.;
  vec3 sky = DARK + vec3(.063, .083, .115) * square(max(0., seed.z)) * inside(star - .0014, aa);
  vec2 j = (p - uTarget.xy) / uTarget.z, s = (p - uOther.xy) / uOther.z;
  sky = giant(sky, s, aa / uOther.z, uToSaturn, uSaturn, true);
  sky = giant(sky, j, aa / uTarget.z, uToJupiter, uJupiter, false);
  if (abs(p.y - uTarget.y) < .16) {
    for (int i = 0; i < 4; i++) {
      vec4 moon = uMoons[i];
      vec2 d = p - moon.xy;
      float r2 = dot(d, d);
      if (r2 > .0004) continue;
      float show = moon.w > .5 ? 1. : smoothstep(1. - aa/uTarget.z, 1. + aa/uTarget.z, length(j));
      float size = .00135 + 1.5 * moon.z;
      vec3 tint = i == 0 ? vec3(1., .76, .35) : vec3(.82, .76, .68);
      sky += tint * show * (.13 / (1. + r2 / (size * size)) + .87 * inside(sqrt(r2) - size, aa));
    }
  }
  return sky;
}

void main() {
  vec2 p = vRay.xy / max(.5, -vRay.z);
  float h = length(p) - FIELD;
  if (vRay.z > -.5 || h > .095) {
    gl_FragColor = vec4(DARK, 1.);
    return;
  }
  float aa = max(.0001, .62 * max(length(dFdx(p)), length(dFdy(p))));
  vec3 colour = DARK;
  if (h < aa) {
    if (uMode == 0) colour = voyager(p, aa);
    else if (uMode == 1) colour = transit(p, aa);
    else colour = conjunction(p, aa);
    colour *= 1. - .82 * smoothstep(-.16, 0., h);
  }
  if (h > -aa) colour = mix(colour, rim(p, h, aa), smoothstep(-aa, aa, h));
  gl_FragColor = vec4(colour, 1.);
}
