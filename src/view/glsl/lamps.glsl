// Use hull coordinates in metres, so the beams follow attitude on both the ground and the loose stones.
uniform mat3 uToHull;
uniform vec3 uShip;
uniform float uHullScale;
uniform bool uHeadlights, uLandingLights;
uniform vec3 uLampEye, uLampAim;
uniform bool uFlashlight;
uniform vec3 uRover;
uniform mat3 uRoverFrame;
uniform bool uRoverLights;

float beam(vec3 fromLamp, vec3 axis, vec3 n, float outer, float inner, float falloff) {
  float d2 = dot(fromLamp,fromLamp);
  vec3 ray = fromLamp * inversesqrt(max(.01,d2));
  float cone = smoothstep(outer,inner,dot(axis,ray));
  return cone * max(0.,-dot(ray,n)) / (1. + d2 * falloff);
}

vec3 flashlight(vec3 p, vec3 n) {
  vec3 ray = p-uLampEye;
  float light = beam(ray,uLampAim,n,.894,.985,.008);
  return vec3(4.8,5.4,6.) * light * (1.-smoothstep(45.,85.,length(ray)));
}

vec3 lamps(vec3 at, vec3 normal) {
  if (!uHeadlights && !uLandingLights && !uFlashlight && !uRoverLights) return vec3(0.);
  vec3 p = uToHull * (at-uShip) * 1000.;
  vec3 n = uToHull * normal;
  vec3 suit = uFlashlight ? flashlight(p,n) : vec3(0.);
  if (uRoverLights && distance(at,uRover) < .105) {
    vec3 local = (at-uRover) * uRoverFrame * 1000.;
    vec3 axis = vec3(0.,-.13,-.9915), face = normal * uRoverFrame;
    float left = beam(local-vec3(-.62,.134,-2.086),axis,face,.855,.977,.004);
    float right = beam(local-vec3(.62,.134,-2.086),axis,face,.855,.977,.004);
    suit += vec3(4.6,5.2,6.) * (left+right) * (1.-smoothstep(68.,105.,length(local)));
  }
  if (dot(p,p) > 360000.) return suit;
  vec3 glow = vec3(0.);
  if (uHeadlights && p.z < -26. * uHullScale) {
    vec3 axis = vec3(0.,-.225,-.97436);
    vec3 from = uHullScale < 1. ? vec3(.54,-.05,-3.98) : vec3(8.,-.94,-26.4);
    float left = beam(p-from*vec3(-1.,1.,1.), axis, n, .946, .99, .00042);
    float right = beam(p-from, axis, n, .946, .99, .00042);
    glow += vec3(7.8,9.3,11.) * (left+right);
  }
  if (uLandingLights && p.y < -1. * uHullScale) {
    // Fold into the nearest quadrant. Four wide pools angle out beyond the landing pads.
    vec3 side = vec3(sign(p.x),1.,sign(p.z));
    vec3 foot = vec3(p.z<0. ? 11.0 : 9.4, -2.17, p.z<0. ? 14.9 : 11.6);
    float pool = beam(p*side-foot*uHullScale,vec3(.39,-.853,.35),n*side,.51,.89,.006/uHullScale);
    glow += vec3(5.,4.7,3.8)*pool;
  }
  return suit + glow * (1.-smoothstep(300.,600.,length(p)));
}
