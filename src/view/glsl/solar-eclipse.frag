varying vec3 vRay;
uniform vec3 uSun, uRight, uMoon;
uniform float uRadius, uLight, uCorona, uFlash, uRoll;
uniform vec2 uFlow;
uniform sampler2D uShore;
uniform int uSite;
const int NILE = 1, DALLAS = 2, BURGOS = 3;

float hash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float ripple(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x),
             mix(hash(i + vec2(0., 1.)), hash(i + 1.), f.x), f.y);
}

// The distant sunlit atmosphere leaves a warm band all around the horizon in the umbra.
vec3 air(float h, float facing) {
  vec3 dusk = vec3(.004, .011, .026) + vec3(.022, .047, .073) * exp(-5. * h);
  dusk += vec3(.38, .069, .008) * exp(-16. * h) + vec3(.56, .22, .066) * exp(-40. * h);
  vec3 noon = mix(vec3(.018, .15, .45), vec3(.87, .71, .51), exp(-8. * h));
  noon += vec3(.34, .27, .16) * (.009 / (.01 + 1. - facing));
  if (uSite == BURGOS) {
    // At sunset the warm western sky remains bright below the Moon's shadow.
    float west = max(0., facing);
    float low = 1. - smoothstep(.02, .32, uSun.y);
    noon = mix(noon, mix(vec3(.075, .12, .32), vec3(1.6, .36, .053), exp(-4. * h))
      + vec3(1.25, .6, .13) * (.014 / (.014 + 1. - facing)), low);
    dusk += vec3(.36, .069, .045) * exp(-10. * h) * west;
  }
  return mix(dusk, noon, uLight);
}

// Streamers and pink prominences are illustrative. No particular coronal structure is predicted.
// https://science.nasa.gov/science-research/heliophysics/2017-total-solar-eclipse-news/
vec3 corona(vec2 p, float r) {
  float h = max(0., r - 1.), a = atan(p.y, p.x) + uRoll;
  float bent = a + .15 * sin(2. * a + .35) * (1. - exp(-h));
  float wave = 7. * bent + 1.25 * sin(3. * bent) + .51 * sin(13. * bent + .8);
  float plumes = pow(.5 + .5 * cos(wave), 3.);
  float wings = pow(abs(cos(bent + .19)), 4.);
  float strands = .15 * sin(51. * bent + 3. * sin(18. * bent)) + .09 * cos(117. * bent + wave) + .06 * sin(216. * bent);
  float veil = (1. + strands) * exp(-h * (3.1 - 1.25 * wings - .83 * plumes));
  float light = 2.5 * exp(-17. * h) + (.44 + .53 * plumes + .15 * wings) * veil;
  float knots = pow(.5 + .5 * sin(9. * a + 1.4 * cos(5. * a)), 60.);
  float hydrogen = knots * exp(-abs(h - .093) * 30.) * (.75 + .25 * cos(185. * a));
  return vec3(.83, .91, 1.) * light + vec3(3.7, .07, .16) * hydrogen;
}

vec3 eclipse(vec3 sky, vec2 p) {
  float r = length(p), d = length(p - uMoon.xy), sep = length(uMoon.xy);
  float aa = max(.0001, .6 * fwidth(r)), edge = max(.0001, .6 * fwidth(d));
  float moon = 1. - smoothstep(uMoon.z - edge, uMoon.z + edge, d);
  float disc = 1. - smoothstep(1. - aa, 1. + aa, r);
  float limb = sqrt(max(0., 1. - r * r));
  vec3 sun = mix(vec3(2.45, .74, .11), vec3(4.5, 2.45, .84), limb);
  // Daylight scattered in front of the Moon keeps it close to the colour of the sky before totality.
  float silhouette = (1. - smoothstep(1.5, 2.6, sep)) * (1. - .82 * uLight);
  sky += vec3(.55, .35, .18) * uLight * exp(-3.3 * abs(r - 1.)) * (1. - moon);
  sky = mix(sky, vec3(.001, .002, .004), silhouette * moon);
  sky += sun * max(0., disc - moon);
  if (uCorona > .001 && r > .7 && r < 5.) {
    sky += uCorona * (1. - moon) * corona(p, r) * (1. - smoothstep(3., 5., r));
  }
  if (uFlash > .001) {
    // At tangency the last or first glint lies on the solar limb opposite the lunar centre.
    vec2 q = p + uMoon.xy / max(.00001, sep);
    float streak = exp(-abs(q.y + .26 * q.x) * 76. - abs(q.x) * 4.);
    float diamond = .021 / (.0008 + dot(q, q)) + 2.2 * streak;
    sky += vec3(1., .87, .69) * uFlash * diamond;
  }
  return sky;
}

vec4 shore(float u, float degreesUp, float lod) {
  vec4 land = textureLod(uShore, vec2(u, (degreesUp + 4.) / 24.), lod);
  land.rgb *= land.rgb * mix(vec3(.063, .089, .138), vec3(.89, .78, .68), uLight);
  return land;
}

vec3 landscape(vec3 ray, float facing, vec3 sky, float lod) {
  float angle = degrees(asin(clamp(ray.y, -1., 1.)));
  float u = .5 + atan(ray.x, -ray.z) / 6.2831853;
  if (angle < -.65) {
    vec2 ground = ray.xz / -ray.y;
    float bank = length(ground);
    if (uSite == NILE && bank > 3.6) {
      vec2 at = vec2(u * 290., log(bank) * 52.);
      float wave = ripple(at + uFlow) * .66 + ripple(at * 2.8 - uFlow) * .34;
      float mirror = max(0., -angle - 1.5 + (wave - .5) * 4.);
      vec4 image = shore(u + (wave - .5) * .0035, mirror, lod + 1.);
      float reflected = facing - 2. * ray.y * uSun.y;
      vec3 reflection = mix(air(-ray.y, reflected), image.rgb, image.a);
      sky = mix(vec3(.012, .038, .049) * (.24 + uLight), reflection, .28 + wave * .34);
      float glitter = smoothstep(.58, .92, wave) * exp(-65. * (1. - reflected));
      sky += mix(vec3(.13, .17, .24), vec3(2.6, 1.8, .87), uLight) * glitter;
    } else if (uSite == DALLAS || uSite == BURGOS) {
      vec3 field = uSite == DALLAS ? vec3(.115, .165, .042) : vec3(.43, .18, .044);
      float furrows = ripple(ground * vec2(.8, 3.));
      float grass = ripple(ground * 14.);
      float detail = 1. - smoothstep(5., 28., bank);
      sky = mix(vec3(.007, .01, .012), field, uLight) * (.9 + (.55 * furrows + .42 * grass - .4) * detail);
    } else {
      vec2 stone = ground * 1.8;
      stone.x += .5 * mod(floor(stone.y), 2.);
      vec2 edge = abs(fract(stone) - .5);
      float joint = smoothstep(.479, .5, max(edge.x, edge.y));
      float sand = .75 + .19 * hash(floor(stone)) + .14 * ripple(ground * 38.) - .39 * joint;
      if (uSite == NILE) sand *= 1. - .32 * smoothstep(3.49, 3.6, bank);
      else sand = .68 + .23 * ripple(ground * 3.);
      sky = sand * mix(vec3(.012, .009, .011), vec3(.48, .27, .135), uLight);
    }
  }
  if (angle > -4.) {
    vec4 land = shore(u, angle, lod);
    sky = mix(sky, land.rgb, land.a);
  }
  return sky;
}

void main() {
  vec3 ray = normalize(vRay);
  float facing = dot(ray, uSun);
  vec3 sky = air(max(0., ray.y), facing);
  if (facing > .65) {
    vec2 p = vec2(dot(ray, uRight), dot(ray, cross(uRight, uSun))) / (uRadius * facing);
    sky = eclipse(sky, p);
  }
  // Compute derivatives before the horizon test so a pixel quad straddling it uses a consistent mip level.
  float lod = max(0., log2(500. * length(fwidth(ray))));
  if (ray.y < .343) sky = landscape(ray, facing, sky, lod);
  gl_FragColor = vec4(sky * mix(vec3(.025, .09, .18), vec3(1.), smoothstep(-.22, -.02, uSun.y)), 1.);
}
