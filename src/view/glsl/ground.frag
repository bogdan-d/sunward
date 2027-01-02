uniform sampler2D uMap;
uniform sampler2D uOceanMap;
uniform vec3 uZenith;
uniform float uOcean, uWaveBlur, uStorm, uFlash;
uniform vec3 uAnchor, uSun, uLight, uViewer, uTint, uHaze;
uniform vec4 uTile;
uniform float uFade, uShadow, uAir, uFog, uDust, uTime;
uniform bool uIce, uVolcanic, uLava, uSigned;
uniform vec3 uDeep, uShallow;
uniform vec3 uGlow; // the light of what lives in the sea
uniform float uMolten; // 1 where rock runs in rivers
uniform float uSand; // 1 where wind draws ripples
varying vec3 vPosition, vNormal;
uniform sampler2D uTracks;
uniform vec3 uTrackCentre, uTrackX, uTrackY;
uniform bool uTracked;
uniform bool uDeployed;

// Project the chassis and wheel pairs onto the rolling ground at the solar angle.
float roverShade(vec3 p) {
  vec3 local = (p-uRover) * uRoverFrame * 1000.;
  vec3 light = uSun * uRoverFrame;
  vec2 slope = light.xz/max(.09,light.y);
  vec2 q = local.xz - slope*local.y;
  float frame = max(abs(q.x)-.81,abs(q.y)-1.96);
  vec2 tread = abs(local.xz - slope*(local.y+.5));
  float wheels = max(abs(tread.x-1.08)-.21, min(tread.y,abs(tread.y-1.52))-.42);
  float edge = min(frame,wheels);
  float penumbra = max(.055,abs(local.y)*.055);
  return (1.-smoothstep(-penumbra,penumbra,edge)) * smoothstep(0.,.1,light.y);
}

// Split planetary coordinates into exact whole cells and a nearby offset in metres.
// Each 4096 m tile spans a multiple of the headset noise texture's 16-cell period.
float surfaceNoise(vec3 p, float frequency) {
#ifdef LEAN
  return noise(p*frequency);
#else
  ivec3 tile = ivec3(round((1000.*uAnchor-uTile.xyz)/4096.));
  return noise(p*frequency, tile * int(4096.*frequency));
#endif
}

// Wind bends each train into short ridges. The axes give whole cycles across a 4096 m
// tile, so replacing the mesh changes neither phase nor the noise breaking up the crests.
vec4 wave(vec3 p, float pixel, vec3 axis, float frequency, float rate) {
  float cells = pixel * frequency;
  if (cells >= .24) return vec4(0.);
  vec3 direction = normalize(axis);
  float drift = rate * uTime;
  float gust = surfaceNoise(p - direction * (.09 * drift / frequency), frequency);
  float phase = 6.2831853 * fract(dot(p,axis)*frequency) - drift + 3.2*gust;
  float crest = sin(phase);
  vec3 slope = direction * cos(phase) * (1. + .42*crest);
  return vec4(slope, crest) * (1.-smoothstep(.055,.24,cells));
}

// Sum slopes instead of displacing the surface. Radar and the landing gear still meet sea level.
vec4 swells(vec3 p, float pixel) {
  vec4 sea = wave(p,pixel,vec3(.875,.25,-.375),1./128.,.69);
  sea += .78 * wave(p,pixel,vec3(.25,-.625,-.75),1./32.,1.38);
  sea += .67 * wave(p,pixel,vec3(.75,.625,-.125),1./8.,2.74);
  sea += .51 * wave(p,pixel,vec3(.625,-.125,-.75),.5,5.48);
  sea += .39 * wave(p,pixel,vec3(-.25,.875,-.5),2.,11.);
#ifndef LEAN
  sea += .26 * wave(p,pixel,vec3(.875,.125,.5),8.,22.);
#endif
  return sea;
}

// Shadow of the forward deck, keel and twin engine booms cast onto the actual topography.
float silhouette(vec3 p) {
  vec3 light = uToHull * uSun;
  vec3 local = uToHull * (p - uShip) / (.0175 * uHullScale);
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
  if (uHullScale < 1.) {
    deck = length(q * vec2(1.,.4)) - .64;
    boom = max(abs(q.y - .38 - .6*(abs(q.x)-.68)) - .52, abs(q.x) - 1.33);
  }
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
  float water = 0., depth = 1., shore = 0.;
  if (uOcean > 0. && range < 36.) {
    // Heights.at starts cells at sample centres, north first. Never filter into a land cell.
    vec2 size = vec2(textureSize(uOceanMap,0)), cell = vec2(uv.x,1.-uv.y) - .5/size;
    if (uSigned) {
      // The same heights that the landing gear meets, below zero under water
      vec2 f = fract(cell*size);
      ivec2 i = ivec2(floor(cell*size)), s = ivec2(size), j = ivec2((i.x+1+s.x)%s.x,min(i.y+1,s.y-1));
      i = ivec2((i.x+s.x)%s.x,max(i.y,0));
      float h = mix(mix(texelFetch(uOceanMap,i,0).r,texelFetch(uOceanMap,ivec2(j.x,i.y),0).r,f.x),mix(texelFetch(uOceanMap,ivec2(i.x,j.y),0).r,texelFetch(uOceanMap,j,0).r,f.x),f.y);
      water = smoothstep(.0008,-.0008,h);
      depth = max(0.,-h);
      shore = smoothstep(.014,.001,h);
      // The map can still show sea where these coarser heights have land.
      albedo = mix(uTint*1.55,albedo,max(smoothstep(.02,.38,h),smoothstep(14.,36.,range)));
    } else water = textureLod(uOceanMap,cell,0.).r;
    water *= uOcean * (1.-smoothstep(14.,36.,range));
  }
  float close = 1. - smoothstep(0., 11., range);
  vec3 n = normalize(vNormal);
  float facing = dot(up,uSun);
  float slope = 1. - clamp(dot(n,up),0.,1.);
  vec3 sand = mix(albedo, uTint, .48 * close);
  vec3 emission = vec3(0.);
  if (water < 1. && range > .06 && range < 420.) {
    vec3 hills = (uAnchor + vPosition) * .17;
    float beds = noise(hills) + .47 * noise(hills*4. + 2.8);
    sand *= 1. + beds * .25 * smoothstep(.06,3.,range) * (1.-smoothstep(80.,420.,range));
  }
  sand = mix(sand,sand*vec3(.62,.58,.52),shore*.55*(1.-water)*(1.-smoothstep(14.,36.,range)));
  // Measure the footprint before branching at a shoreline. Offsets are in metres.
  vec3 p = vPosition * 1000. + uTile.xyz;
  vec3 dx = dFdx(vPosition)*1000., dy = dFdy(vPosition)*1000.;
  float pixel = max(length(dx),length(dy));
  if (water < 1. && range < 16.) {
    float ridge = surfaceNoise(p, 1./32.) * (1.-smoothstep(8.,30.,pixel));
    float strata = pixel<3. ? surfaceNoise(p + 16.4, .25) * (1.-smoothstep(.65,3.,pixel)) : 0.;
    float grit = pixel<.4 ? surfaceNoise(p + vec3(3.5,6.5,.15), 2.) * (1.-smoothstep(.08,.4,pixel)) : 0.;
    float speck = 0.;
    if (pixel < .1) {
      float pebble = abs(surfaceNoise(p, 8.));
      speck = (pebble - .22 + (smoothstep(.38,.68,pebble)-.13)*.47) * (1.-smoothstep(.023,.1,pixel));
      if (pixel<.014) speck += surfaceNoise(p, 64.) * .55 * (1.-smoothstep(.004,.014,pixel));
    }
    if (uSand > 0. && pixel < .12) {
      // Wind ripples, a hand wide
      float line = sin(38.*dot(p,normalize(vec3(.6,.35,-.72))) + 4.*surfaceNoise(p,.5) + 2.*surfaceNoise(p,2.));
      speck = mix(speck*.35,line*.16,uSand*(1.-smoothstep(.03,.12,pixel)));
    }
    float grain = strata*.27 + grit*.23 + speck*.49;
    float resolved = close*(1.-smoothstep(5.,22.,pixel));
    sand *= max(.19,1.+close*(.33*ridge+grain));
    float rock = smoothstep(.006,.078,slope);
    float relief = ridge*.45 + strata*.052 + grit*.006 + speck*.0023;
    if (uIce || uVolcanic) {
      float fissure = abs(ridge + strata*.13 + grit*.018);
      float vein = (1.-smoothstep(.008,.047,fissure))*resolved;
      relief -= .032 * vein;
      if (uIce) {
        float frost = smoothstep(-.4,.32,strata+.36*ridge);
        sand = mix(sand, sand*vec3(.62,.85,1.08)+vec3(.045,.1,.13)*frost, close);
        sand *= 1.-vec3(.8,.57,.32)*vein;
        sand *= 1.-.24*rock*close;
      } else {
        float flow = smoothstep(-.3,.27,strata+ridge*.6);
        sand *= mix(vec3(1.),mix(vec3(.12,.115,.15),vec3(.78,.59,.42),flow),close);
        if (uLava && resolved>.01) {
          float fissile = smoothstep(.05,.46,surfaceNoise(p+608.,3./256.));
          float hot = vein*vein*fissile;
          emission = hot*vec3(3.2,.23+.5*hot,.016);
        }
      }
    } else {
      float layers = sin(uTile.w + dot(vPosition,up)*2100. + ridge*4.+strata*1.6) * (1.-smoothstep(.44,2.,pixel));
      sand *= 1.-rock*close*(.38+.16*layers);
    }
    // A height derivative gives the grit real grazing-light highlights without three extra noise samples per pixel.
    vec3 tx = cross(dy,n), ty = cross(n,dx);
    float det = dot(dx,tx);
    vec3 gradient = (dFdx(relief)*tx+dFdy(relief)*ty) * sign(det) / max(.0000001,abs(det));
    n = normalize(n-clamp(gradient,vec3(-.44),vec3(.44))*(1.-smoothstep(.5,4.,pixel)));
  }
  float molten = uMolten*(1.-smoothstep(12.,80.,range));
  // Where rivers can no longer be told apart, the ground keeps their faint glow, and loses that too before the map takes over.
  emission += (uMolten*(1.-smoothstep(120.,500.,range))-molten)*vec3(.075,.0125,.0009);
  if (molten > 0.) {
    // Rivers of rock between plates that have cooled, with crusts drifting on them. Far away only the great ones can be told apart.
    float bend = surfaceNoise(p,1./128.), plates = abs(surfaceNoise(p+bend*30.,1./256.)+.34*bend), near = 1.-smoothstep(2.,9.,pixel);
    float river = near*(1.-smoothstep(.016,.035+.004*pixel,plates)), rim = near*(1.-smoothstep(.035,.11,plates));
    vec3 wide = (uAnchor+vPosition)*.62;
    float turn = noise(wide*2.3), great = 1.-smoothstep(.010,.022+.0009*pixel,abs(noise(wide+.25*turn)+.2*turn));
    float crust = pixel<12. ? surfaceNoise(p+vec3(uTime*.35),1./8.) : 0.;
    great *= smoothstep(-.05,.3,turn);
    river = max(river,great);
    float hot = river*(.75-.9*smoothstep(-.1,.45,crust)*near);
    sand *= 1.-.72*molten*max(rim,great);
    emission += molten*(max(hot,0.)*vec3(2.5,.42,.03)+river*vec3(.55,.06,.004)+rim*(1.-river)*vec3(.10,.012,.001)+(1.-near)*vec3(.05,.007,.0006));
  }
  float foam = 0.;
  if (water > 0.) {
    pixel = max(pixel,uWaveBlur);
    vec4 sea = swells(p,pixel);
    vec3 tilt = sea.xyz - up*dot(up,sea.xyz);
    n = normalize(mix(n,up - tilt*(.088+.087*uStorm),water));
    foam = smoothstep(2.42-.7*uStorm,3.2-.55*uStorm,sea.w);
    vec3 deep = mix(uShallow*.62,uDeep,1.-exp(-depth*34.)) * (1.+.14*sea.w);
    sand = mix(sand,mix(deep,vec3(.65,.8,.82),foam),water);
    emission += uGlow*water*(1.-smoothstep(-.14,.06,facing))*(.05+.55*smoothstep(.3,2.4,sea.w)+.3*foam);
  }
  float lit = smoothstep(-.04,.025,facing);
  float sun = max(dot(n,uSun), 0.) * lit;
  if (uShadow > 0. && range < 16.) sun *= 1. - .94*uShadow*silhouette(vPosition);
  if (uDeployed && distance(vPosition,uRover) < .045) {
    sun *= 1. - .91*roverShade(vPosition);
    vec3 local = abs((vPosition-uRover) * uRoverFrame * 1000.);
    vec2 gap = vec2(local.x-1.08,min(local.z,abs(local.z-1.52)));
    float contact = 1.-smoothstep(.15,.55,length(gap));
    float belly = 1.-smoothstep(.7,1.42,length(vec2(local.x,max(0.,local.z-1.15))));
    sand *= 1.-(.78*contact+.49*belly)*(1.-smoothstep(1.09,1.6,local.y));
  }
  if (uTracked) {
    vec3 offset = vPosition - uTrackCentre;
    vec2 uv = vec2(dot(offset,uTrackX),dot(offset,uTrackY));
    float strength = 1.-smoothstep(.41,.5,max(abs(uv.x),abs(uv.y)));
    if (strength > 0.) sand *= 1.-.62*strength*texture2D(uTracks,.5+uv).r;
  }
  float day = smoothstep(-.19,.32,facing);
  vec3 ambient = mix(vec3(.022,.032,.056),vec3(.078,.088,.11),day);
  ambient += uHaze * uAir * (.15+.27*uDust) + uMolten*vec3(.13,.036,.010);
  float contrast = .99 + .34 * (1. - clamp(-dot(n,normalize(view)),0.,1.));
  vec3 color = emission + sand*(ambient + uLight*sun*contrast + lamps(vPosition,n));
  if (water > 0.) {
    vec3 ray = normalize(view);
    vec3 reflected = reflect(ray,n);
    float mu = clamp(-dot(n,ray),0.,1.);
    float fresnel = .022 + .89*pow(1.-mu,5.);
    float h = max(0.,dot(reflected,up));
    vec3 sky = mix(uZenith,uHaze,exp(-4.2*h)) * uAir;
    sky += vec3(.56,.71,1.) * uFlash;
    // Broaden the solar reflection as chop falls below the pixel footprint.
    float gloss = mix(920.,230.,smoothstep(.03,2.,pixel)) / (1.+1.8*uStorm);
    float glitter = pow(clamp(dot(reflected,uSun),0.,1.),gloss);
    float clear = water * (1.-foam);
    color = mix(color,sky,fresnel*clear);
    color += uLight * sun * glitter * clear * (.24+.0026*gloss) * (1.+5.*fresnel);
  }
  if (uIce && lit>0.) {
    vec3 reflected = reflect(normalize(view),n);
    color += uLight * (.32*pow(max(0.,dot(reflected,uSun)),38.)+.08*pow(1.-clamp(-dot(n,normalize(view)),0.,1.),4.)) * sun;
  }
  float fog = range*uFog;
  if (uDust>.001) {
    vec3 swept = (vPosition+uAnchor)*vec3(9.,11.,7.) + uTime*vec3(-.131,.025,.048);
    fog *= 1.+.67*noise(swept)*uDust;
  }
  gl_FragColor = vec4(mix(color,uHaze,1.-exp(-fog)),uFade);
}
