uniform sampler2D uMap, uLayer;
uniform samplerCube uSky;
uniform vec3 uPortal, uSun, uCentre;
uniform mat3 uSpace, uFar, uPlanet;
uniform bool uSaturn;
uniform float uTime, uTravel, uMotion, uRadius;
uniform float uCloudTurn, uCloudCover;
varying vec3 vRay, vOffset;

const float PI = 3.14159265;
const vec3 ice = vec3(.14,.64,1.);
const vec3 ember = vec3(1.,.345,.077);

mat2 rotate(float a) { return mat2(cos(a),sin(a),-sin(a),cos(a)); }

// The same galactic panorama as the sky outside the opening.
vec3 sky(vec3 d) {
  const float c = .917482, s = .397777;
  vec3 eq = vec3(d.x, d.y*c-d.z*s, d.z*c+d.y*s);
  vec3 cloud = pow(textureCube(uSky,eq).rgb,vec3(2.4));
  vec3 p = d * 114.;
  vec3 seed = random3(ivec3(floor(p)));
  vec3 dist = fract(p) - .5 - .32 * seed;
  float point = exp(-150. * dot(dist,dist));
  return .72 * cloud + vec3(.001,.002,.006) + point * mix(ice,vec3(1.),.6+seed.z*.5);
}

// Intersect the other planet in its own equatorial frame, including the
// flattening of Saturn and front/back occlusion of its measured ring profile.
vec3 destination(vec3 ray) {
  vec3 d = uPlanet * ray, o = uCentre;
  vec3 axes = uSaturn ? vec3(1.,1.1086,1.) : vec3(1.);
  vec3 a = o * axes, b = d * axes;
  float v = dot(a,b), k = dot(b,b), det = v*v - k*(dot(a,a)-1.);
  float t = v < 0. && det > 0. ? (-v - sqrt(det)) / k : 1e4;
  vec3 light;
  if (t < 1e4) {
    vec3 n = normalize((o + t*d) * axes);
    vec2 uv = vec2(atan(-n.z,n.x) * .15915494, asin(clamp(n.y,-1.,1.)) * .31830989) + .5;
    float day = dot(n,uSun);
    // Remove the full turn at the longitude seam before selecting a mip level.
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    dx.x -= round(dx.x);
    dy.x -= round(dy.x);
    vec3 albedo = textureGrad(uMap,uv,dx,dy).rgb;
    if (uSaturn) albedo *= vec3(1.05,.92,.75);
    else {
      float clouds = textureGrad(uLayer,uv + vec2(uCloudTurn,0.),dx,dy).r;
      albedo = mix(albedo,vec3(.88,.96,1.),.85 * clouds * uCloudCover);
    }
    float limb = pow(1.-clamp(-dot(d,n),0.,1.),3.);
    vec3 air = uSaturn ? vec3(.9,.6,.26) : vec3(.08,.38,1.);
    light = albedo * (1.72 * max(day,0.) + .009) + air * (.033+limb*.57) * smoothstep(-.23,.66,day);
  } else {
    light = sky(uFar * ray);
    if (v < 0. && !uSaturn) light += vec3(.08,.42,1.) * exp(max(-40.,13.*det)) * .42;
  }
  if (uSaturn && abs(d.y) > 1e-4) {
    float hit = -o.y / d.y;
    vec3 point = o + hit*d;
    float r = length(point);
    if (hit > 0. && hit < t && r > 1.11 && r < 2.34) {
      vec4 band = texture2D(uLayer, vec2((r-1.11)/1.23,.5));
      float shade = smoothstep(.96,1.05,length(point - min(0.,dot(point,uSun))*uSun));
      light = light * (1.-band.a) + pow(band.rgb,vec3(2.2)) * (shade+.05);
    }
  }
  return light;
}

vec3 lip(float x, vec2 unit, float t, float aa) {
  float delta = x - 1.;
  float n = noise(vec3(unit*4.4,t*.34));
  float wake = noise(vec3(unit * 9. - 2.*n,22.*delta-t*.26));
  float filaments = sin(149.*delta + 12.*wake + n*5.);
  vec3 tint = mix(ice,ember,smoothstep(-.22,.31,n + .56*unit.y));
  float halo = .22*exp(-abs(delta)*8.) + .94*exp(-abs(delta)*42.);
  float width = .003 + .48 * aa;
  float spine = 2.9*exp(-abs(delta)/width)*(.004/width);
  return tint * halo * (.92+.49*filaments) * exp2(2.4*wake) + (.52+tint)*spine;
}

// A cylindrical sheet of filaments. Rays meet different depths depending on
// angle and eye separation. Two walls slip past at different speeds.
vec3 currents(vec3 ray, float radius, float t, float warmth) {
  vec2 eye = .032 * vOffset.xy;
  float inv = 1. / max(.002,dot(ray.xy,ray.xy));
  float h = dot(eye,ray.xy);
  float q = (-h + sqrt(max(0.,h*h + (radius*radius-dot(eye,eye))/inv))) * inv;
  vec2 unit = (eye + q*ray.xy) / radius;
  float depth = -q * ray.z - .032*vOffset.z;
  float z = depth + t + 21.*radius;
  float wrap = .24*z + .25*sin(.39*z);
  vec2 v = rotate(wrap) * unit;
  float fold = noise(vec3(v * 2.7,.45*z));
  float swirl = noise(vec3(v * 6.8 + fold, .68*z));
  vec2 strands = rotate(.21*swirl + .47*fold) * v;
  float s = 2.7*strands.x + 1.45*strands.y + fold + .24*swirl;
  float ridge = abs(sin(PI*s));
  float mist = .24 + .42*fold + .6*swirl;
  float fine = noise(vec3(strands * 22.,1.8*z));
  float line = exp(-ridge * (13. + 8.*fine)) + .18*exp(-3.*ridge);
  float energy = exp2(4.*mist+1.6*fine);
  vec3 dye = mix(vec3(.026,.13,.52),vec3(.045,.76,1.),smoothstep(-.4,.75,swirl));
  dye = mix(dye,ember,smoothstep(.22,.85,fold + .32 * strands.y + warmth));
  vec3 colour = dye * energy * (.032 + line*.4);
  colour += vec3(.22,.036,.37) * exp2(4.*fold + 2.2*fine) * .058;
  return colour * (1.-smoothstep(6.5,15.,abs(depth)));
}

// A sparse foreground of dust crossing the sightline. Each angular lane
// drifts along the passage at its own rate with a different streak length.
vec3 sparks(vec3 ray, float t) {
  float lane = atan(ray.y,ray.x) * (480./PI);
  float z = -ray.z / max(.03,length(ray.xy));
  float speed = random1(vec3(floor(lane),2.,6.));
  float depth = z * .61 + t * (.45 + speed);
  vec3 seed = random3(ivec3(floor(lane),floor(depth),0));
  vec2 p = fract(vec2(lane,depth)) - .5 - .32 * seed.xy;
  float streak = exp(-abs(p.x)*8. - abs(p.y)*(14.+30.*speed));
  return mix(ice,ember,speed) * streak * smoothstep(.38,1.,seed.z) * 2.4;
}

void main() {
  vec3 ray = normalize(vRay);
  float p = uTravel, t = uTime * uMotion;
  vec3 forward = vec3(0.,0.,-1.);
  vec3 centre = uPortal - vOffset/uRadius;
  float range = max(1.,length(centre));
  vec3 axis = dot(centre,centre) < 1.e-10 ? forward : normalize(centre);
  float size = sqrt(2.-2.*sqrt(1.-1./(range*range)));
  float chord = length(axis-ray);
  float x = chord / max(.0001,size);
  float aa = min(.05,fwidth(x));
  float entering = smoothstep(0.,.16,p);
  vec3 colour = vec3(0.);
  float opacity = 0.;

  if (p < .16 && x < 1.8 && (p == 0. || x > .85)) {
    vec3 right = normalize(cross(axis,abs(axis.y) > .98 ? vec3(1.,0.,0.) : vec3(0.,1.,0.)));
    vec3 up = cross(right,axis);
    vec2 uv = vec2(dot(ray,right),dot(ray,up));
    vec2 unit = uv / max(length(uv),1.e-6);
    // Fold rays from each side of the critical circle into successively
    // narrower images. The opposite world stays visible at the centre.
    float curve = .69 * x - .26 * log(max(.0006, abs(1.-x)));
    if (x < 1.) {
      colour = destination(vec3(unit*sin(curve),-cos(curve)));
      opacity = 1.;
    } else {
      vec3 along = unit.x*right + unit.y*up;
      float angle = 2.*asin(min(1.,chord*.5)) - curve * (1.-smoothstep(1.,1.66,x));
      colour = sky(uSpace * (axis*cos(angle)+along*sin(angle)));
      opacity = 1.-smoothstep(1.2,1.68,x);
    }
    colour += lip(x,unit,t,aa);
  }

  if (p > 0.) {
    // The opening drifts slightly as the tunnel bends. No roll is applied
    // to the camera, including in the headset.
    float bend = sin(PI*p) * uMotion * (1.-smoothstep(.42,.69,p));
    vec2 drift = vec2(.15*sin(p*8.), .079*cos(p*11.)) * bend;
    vec3 d = normalize(ray - vec3(drift,0.) * smoothstep(-.1,1.,-ray.z));
    if (p < .16) {
      vec3 aim = normalize(mix(axis,forward,entering)+vec3(0.,.00001,0.));
      vec3 right = normalize(cross(aim,abs(aim.y) > .98 ? vec3(1.,0.,0.) : vec3(0.,1.,0.)));
      d = vec3(dot(d,right),dot(d,cross(right,aim)),-dot(d,aim));
    }
    float l = length(d-forward);
    // Contract the same view into the throat. Cross-fading two independent
    // projections here would double the planet as the lip passes the eye.
    float hole = mix(size,.103,smoothstep(0.,.23,p)) + 2.25 * pow(smoothstep(.49,1.055,p),3.);
    float edge = l/hole;
    float pixel = min(.05,fwidth(edge));
    vec2 dir = d.xy / max(.00001,length(d.xy));
    float reveal = smoothstep(.69,.8,p);
    float side = smoothstep(.94,1.045,edge);
    float alpha = mix(1.-reveal,1.,side);
    vec3 tunnel = vec3(.001,.003,.016);
    if (side > .0) {
      float march = 17.*uMotion*p;
      tunnel += currents(d,1.,march,p*.47-.16);
      #ifndef LEAN
        tunnel += .52 * currents(d,.58,march*1.36,.1);
      #endif
      tunnel += uMotion * sparks(d,march);
      tunnel += mix(ice,ember,p) * (.023+.15*exp(-l*3.));
    }
    if (side < 1. && reveal < 1.) {
      float phi = edge * .69 - .26*log(max(.005,1.-edge));
      vec3 view = normalize(mix(vec3(dir*sin(phi),-cos(phi)),ray,smoothstep(.49,.69,p)));
      tunnel = mix(destination(view),tunnel,side);
    }
    if (abs(edge-1.) < .55) tunnel += lip(edge,dir,t,pixel);
    tunnel += mix(ice,ember,p) * .24 * exp(-abs(l-hole)*7.) * entering;
    float inside = mix(1.-smoothstep(.85,1.,x),1.,entering);
    colour = mix(colour,tunnel,inside);
    opacity = mix(opacity,alpha,inside);
  }
  if (opacity < .001) discard;
  gl_FragColor = vec4(colour,opacity);
}
