uniform sampler2D uMap;
uniform vec3 uAnchor, uSun, uLight, uTile, uViewer, uTint, uHaze, uShip;
uniform mat3 uToHull;
uniform float uFade, uAir, uShadow;
varying vec3 vPosition, vNormal;

// Shadow of the forward deck, keel and twin engine booms cast onto the actual topography.
float silhouette(vec3 p) {
  vec3 light = uToHull * uSun;
  vec3 local = uToHull * (p - uShip) / .0175;
  vec2 q = local.xz - light.xz * (local.y / max(.06, light.y));
  float deck = length((q + vec2(0., .71)) * vec2(1., 1.14)) - .99;
  float keel = length(vec2(q.x, max(0., abs(q.y - .38) - .64))) - .28;
  vec2 foot = vec2(q.y < 0. ? .56 : .47, q.y < 0. ? -.85 : .665);
  vec2 footRay = light.xz / max(.06, light.y);
  vec2 pad = vec2(abs(local.x),local.z) - foot;
  float leg = length(pad) - .11;
  vec2 stretch = footRay * vec2(sign(local.x),1.);
  leg = min(leg,length(pad - stretch * clamp(dot(pad,stretch)/max(.001,dot(stretch,stretch)), -.57, 0.))-.037);
  float boom = max(abs(q.y - .54 - .36*abs(q.x)) - .13, abs(q.x) - .96);
  q += light.xz * .25 / max(.06, light.y);
  float pods = length(vec2(abs(q.x) - .88, max(0.,abs(q.y - .87) - .8))) - .16;
  float edge = min(min(boom,leg), min(deck, min(keel, pods)));
  float penumbra = max(.035, abs(local.y)*.038);
  return (1. - smoothstep(-penumbra, penumbra, edge)) * smoothstep(0., .1, light.y);
}

void main() {
  vec3 up = normalize(uAnchor + vPosition);
  vec2 uv = vec2(atan(-up.z, up.x) * .159154943 + .5, asin(clamp(up.y, -1., 1.)) * .318309886 + .5);
  vec3 albedo = texture2D(uMap, uv).rgb;
  vec3 view = vPosition - uViewer;
  float range = length(view);
  float close = 1. - smoothstep(0., 11., range);
  vec3 n = normalize(vNormal);
  float facing = dot(up,uSun);
  float sun = max(dot(n,uSun), 0.) * smoothstep(-.04, .025, facing);
  vec3 sand = mix(albedo, uTint, .47 * close);
  if (range > .06 && range < 420.) {
    // Break up the broad colour-map pixels between orbit and the first visible slopes.
    vec3 hills = (uAnchor + vPosition) * .17;
    float beds = noise(hills) + .47 * noise(hills*4. + 2.8);
    sand *= 1. + beds * .25 * smoothstep(.06,3.,range) * (1.-smoothstep(80.,420.,range));
  }
  if (range < 16.) {
    // Surface coordinates are in metres relative to a nearby origin to keep fine grain stable.
    vec3 p = vPosition * 1000. + uTile;
    float ridge = noise(p * .03125);
    float strata = noise(p * .25 + 4.1);
    float grit = noise(p * 2. + vec3(7., 13., .3));
    float speck = 0.;
    if (range < .36) {
      float pebble = abs(noise(p * 8.));
      speck = (pebble - .22) * (1. - smoothstep(.015,.14,range));
      if (range < .026) speck += noise(p * 64.) * .55 * (1. - smoothstep(.004,.026,range));
      speck += (smoothstep(.38, .68, pebble) - .13) * .47 * (1. - smoothstep(.012,.065,range));
    }
    sand *= 1. + close * (.28 * ridge + .29 * strata + .20 * grit + .46 * speck);
    sand *= 1. - .31 * smoothstep(.001,.036,1.-dot(n,up));
    if (uShadow > 0.) sun *= 1. - .91 * uShadow * silhouette(vPosition);
  }
  float day = smoothstep(-.24,.55,facing);
  vec3 indirect = mix(vec3(.045,.064,.11),vec3(.11,.12,.15),day);
  float contrast = .9 + .32 * (1. - clamp(-dot(n,normalize(view)),0.,1.));
  vec3 color = sand * (indirect + uLight * sun * contrast);
  // Fine dust reduces contrast toward the horizon, never in vacuum.
  float fog = (1. - exp(-range * .047)) * uAir;
  color = mix(color, uHaze * (.027 + .82 * day), .88 * fog);
  gl_FragColor = vec4(color, uFade);
}
