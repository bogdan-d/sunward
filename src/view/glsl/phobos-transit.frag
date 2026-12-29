varying vec3 vRay;
uniform sampler2D uMask, uJezero;
uniform vec2 uOffset;

// Compress the observed 37.6° elevation to 15° and enlarge both bodies together to an 8° solar radius.
const vec3 SUN = vec3(0., .258819, -.965926);

float spot(vec2 p) {
  return 1. / (1. + 2700. * dot(p, p));
}

void main() {
  vec3 ray = normalize(vRay);
  float facing = dot(ray, SUN);
  // Dust leaves a cooler aureole around the Sun in an ochre sky.
  vec3 sky = mix(vec3(.20, .105, .078), vec3(.99, .50, .265), exp(-3.9 * max(0., ray.y)));
  sky = mix(sky, vec3(.39, .55, .74), .86 * exp(-16. * (1. - facing)));
  float lod = max(0., log2(500. * length(fwidth(ray))));
  if (ray.y < .14) {
    float angle = degrees(asin(clamp(ray.y, -1., 1.)));
    float u = .5 + atan(ray.x, -ray.z) / 6.2831853;
    vec4 land = textureLod(uJezero, vec2(u, (angle + 16.) / 24.), lod);
    vec3 ground = mix(vec3(.53, .163, .067), land.rgb * land.rgb * vec3(.87, .74, .67), smoothstep(-16., -13., angle));
    sky = mix(sky, ground, land.a);
  }
  // At most about 22% of the photosphere is hidden. There is no totality.
  sky *= .78 + .22 * smoothstep(.5, 1.5, length(uOffset));
  if (facing > .94) {
    vec2 p = vec2(ray.x, dot(ray.yz, vec2(-SUN.z, SUN.y))) / (tan(radians(8.)) * facing);
    float r = length(p), aa = max(.0001, .6 * fwidth(r));
    float disc = 1. - smoothstep(1. - aa, 1. + aa, r);
    float moon = texture(uMask, .5 + (p - uOffset) / 1.2).a;
    float limb = sqrt(max(0., 1. - r * r));
    vec3 sun = mix(vec3(1.33, .39, .065), vec3(3.2, 1.64, .48), limb);
    // Approximate sunspot groups visible in the first and last Mastcam-Z frames.
    sun *= 1. - .68 * spot(p + vec2(.35, .52)) - .38 * spot(p + vec2(.33, .36)) - .36 * spot(p - vec2(.53, .38));
    sky += vec3(.34, .31, .23) * exp(-5. * abs(r - 1.)) * (1. - moon);
    sky = mix(sky, mix(sun, vec3(.005, .003, .003), moon), disc);
  }
  gl_FragColor = vec4(sky, 1.);
}
