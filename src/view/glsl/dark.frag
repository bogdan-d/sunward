uniform sampler2D uRays;
uniform float uTime;
uniform int uOptics;
uniform bool uMixed;
varying vec3 vEye, vRay;
const float PI = 3.14159265;
vec3 base, tangent;
float row, start, turn, impact, observer, angular;
bool inbound;

vec3 path(float x) {
  return texture2D(uRays, vec2((clamp(x,0.,1.) * float(ANGLES-1) + .5) / float(ANGLES), row)).rgb;
}

float radiusAt(float phi) {
  float angle = start + (inbound ? phi : -phi);
  // The straight-ray comparison still has an opaque sphere at the horizon.
  if (uOptics == 2 && inbound && impact < 1. && angle > .5 * PI) return 1e4;
  angle = min(angle, 2. * turn - angle);
  if (angle < 0.) return 1e4;
  if (uOptics == 2) return impact / max(.00001, sin(angle));
  return 1. / max(.0001, path(angle / (3. * PI)).r);
}

vec3 at(float phi) { return base * cos(phi) + tangent * sin(phi); }

// Warm filaments ride a differential flow. Cross-fade two shearing patterns before they wind too tightly.
float eddy(vec2 azimuth, float r, float phase) {
  float a = (phase - .5) * 55. / (r * sqrt(r)) + 1.9 * log(r);
  vec2 rot = mat2(cos(a), -sin(a), sin(a), cos(a)) * azimuth;
  vec3 p = vec3(rot * 3.8, r * 2.7);
  float warp = noise(p * .45);
  return fbm(vec3(p.xy, p.z + warp * 1.6), 4) + .22 * noise(vec3(rot * 2., r * 23. + warp * 4.));
}

vec4 plasma(float phi) {
  float r = radiusAt(phi);
  if (r <= 3. || r >= 14.) return vec4(0.);
  vec2 az = normalize(at(phi).xz);
  float phase = fract(uTime / 16.);
  float clouds = mix(eddy(az,r,phase), eddy(az,r,fract(phase+.5)), .5 + .5 * cos(2. * PI * phase));
  float hot = exp(-.32 * (r - 3.));
  // Circular emitter, static observer. The signed angular momentum of the
  // incoming photon distinguishes the direct and the bent images of a patch.
  float shift = uOptics == 0 ? sqrt(1. - 1.5 / r) / (observer * (1. - angular / (r * sqrt(2. * r)))) : 1.;
  float depth = smoothstep(3.,3.35,r) * (1. - smoothstep(7.,14.,r)) * clamp(.82 + clouds, .08, 1.);
  vec3 tint = mix(vec3(1.,.136,.032), vec3(1.,.71,.39), min(1.,hot * shift * 1.21));
  tint = mix(tint, vec3(.71,.91,1.), smoothstep(1.02,1.48,shift));
  float light = (.15 + 3.1 * hot) * square(square(shift)) * exp2(3.2 * clouds);
  return vec4(tint * light * depth, depth);
}

// Sample the outflow at the closest angular passage to either pole, in the same orbital plane.
vec3 jet(float phi) {
  float r = radiusAt(phi);
  if (r < 2.1 || r > 20.) return vec3(0.);
  vec3 p = at(phi) * r;
  float d = length(p.xz) / (.21 + .083 * r);
  if (d > 3.5) return vec3(0.);
  float knot = .77 + .23 * cos(2.3 * r - uTime * PI);
  float extent = smoothstep(2.1,3.8,r) * (1. - smoothstep(6.,20.,r));
  return vec3(.16,.42,1.) * extent * knot * (3.4 * exp(-d * d * 3.) + .19 * exp(-d * d * .48));
}

void main() {
  vec3 ray = normalize(vRay);
  float distanceToHole = max(1.55, length(vEye));
  base = normalize(vEye);
  float mu = clamp(-dot(base,ray),-1.,1.);
  inbound = mu > 0.;
  bool straight = uOptics == 2;
  observer = straight ? 1. : sqrt(1. - 1. / distanceToHole);
  float b = length(cross(base,ray)) * distanceToHole / observer;
  impact = b;
  if (b > 22. || (!inbound && distanceToHole > 20.)) discard;
  float diff = b - (straight ? 1. : CRITICAL);
  start = acos(abs(mu));
  turn = .5 * PI;
  if (!straight) {
    row = ((sign(diff) * log(1. + abs(diff) * 200.) + 7.) / 21. * float(RAYS-1) + .5) / float(RAYS);
    vec3 orbit = path(start * (2. / PI));
    start = orbit.g;
    turn = orbit.b;
  }
  tangent = normalize(ray + mu * base + vec3(1e-8,0.,0.));
  angular = b * cross(base,tangent).y;

  float phi = mod(atan(-base.y,tangent.y) + PI, PI);
  float pole = mod(atan(tangent.y,base.y) + PI, PI);
  vec4 disk = plasma(phi);
  if (!straight && inbound && b < 9.) {
    disk += (1. - disk.a) * plasma(phi + PI);
    if (b < 3.12) disk += (1. - disk.a) * plasma(phi + 2. * PI);
  }
  vec3 light = disk.rgb + jet(pole) * (pole > phi ? 1. - disk.a : 1.);
  if (!straight && inbound && b < 6.) light += jet(pole + PI) * (1. - disk.a);
  if (!straight && inbound) {
    float x = abs(diff);
    light += (1. - disk.a) * vec3(1.,.64,.31) * (.85 * exp(-x * 93.) + .06 * exp(-x * 5.));
  }
  if (!(inbound && diff < 0.) && disk.a == 0. && max(light.r,light.b) < .001) discard;
  float opacity = (inbound && diff < 0.) ? 1. : smoothstep(0.,.48,disk.a);
  if (uMixed) opacity = max(opacity,min(1.,max(light.r,light.b)));
  gl_FragColor = vec4(light,opacity);
}
